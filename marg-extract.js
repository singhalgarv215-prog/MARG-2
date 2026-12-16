/* Bounded text extraction for DOCX and text-based PDF files. Runs in the user's
 * own browser (or Node), makes no network calls, and returns plain text only.
 * Extracted text is untrusted evidence: it goes through the same knowledge
 * boundary as any other file. PDF extraction is best effort and fails closed. */
(function (root) {
  'use strict';
  var MAX_FILE = 5 * 1024 * 1024, MAX_DOC_XML = 10 * 1024 * 1024, MAX_ENTRIES = 300, MAX_STREAMS = 200, MAX_CANDIDATES = 5000, MAX_STREAM_OUT = 5 * 1024 * 1024, MAX_TOTAL_OUT = 20 * 1024 * 1024, MAX_TEXT = 1000000;
  var nodeZlib = null;
  try { if (typeof module !== 'undefined' && typeof require === 'function') nodeZlib = require('zlib'); } catch (_e) { nodeZlib = null; }

  function fail(error) { return { ok:false, error:error }; }
  function kindOf(name, mime) {
    name = String(name || '').toLowerCase(); mime = String(mime || '').toLowerCase();
    if (/\.docx$/.test(name) || mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return 'docx';
    if (/\.pdf$/.test(name) || mime === 'application/pdf') return 'pdf';
    return '';
  }
  async function inflate(bytes, format, cap) {
    if (nodeZlib) {
      try { var buf = Buffer.from(bytes); return new Uint8Array(format === 'raw' ? nodeZlib.inflateRawSync(buf, { maxOutputLength:cap }) : nodeZlib.inflateSync(buf, { maxOutputLength:cap })); }
      catch (error) { var e = new Error('inflate'); e.code = error && (error.code === 'ERR_BUFFER_TOO_LARGE' || error instanceof RangeError) ? 'too_large' : 'bad_data'; throw e; }
    }
    if (typeof DecompressionStream !== 'function') { var unsupported = new Error('inflate'); unsupported.code = 'bad_data'; throw unsupported; }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format === 'raw' ? 'deflate-raw' : 'deflate')), reader = stream.getReader(), parts = [], total = 0;
    for (;;) {
      var step = await reader.read(); if (step.done) break;
      total += step.value.length; if (total > cap) { try { await reader.cancel(); } catch (_c) {} var big = new Error('inflate'); big.code = 'too_large'; throw big; }
      parts.push(step.value);
    }
    var out = new Uint8Array(total), at = 0; parts.forEach(function (p) { out.set(p, at); at += p.length; });
    return out;
  }
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
  function latin1(bytes) { var s = '', i = 0; for (; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, Math.min(bytes.length, i + 8192))); return s; }
  function utf8(bytes) { return new TextDecoder('utf-8').decode(bytes); }

  function readZipEntries(bytes) {
    var end = -1, floor = Math.max(0, bytes.length - 66000);
    for (var i = bytes.length - 22; i >= floor; i--) if (u32(bytes, i) === 0x06054b50) { end = i; break; }
    if (end < 0) return null;
    var count = u16(bytes, end + 10), cdOffset = u32(bytes, end + 16), entries = {}, pos = cdOffset;
    if (count > MAX_ENTRIES || cdOffset >= bytes.length) return null;
    for (var n = 0; n < count; n++) {
      if (pos + 46 > bytes.length || u32(bytes, pos) !== 0x02014b50) return null;
      var nameLen = u16(bytes, pos + 28), extraLen = u16(bytes, pos + 30), commentLen = u16(bytes, pos + 32);
      var name = latin1(bytes.subarray(pos + 46, pos + 46 + nameLen));
      entries[name] = { flags:u16(bytes, pos + 8), method:u16(bytes, pos + 10), comp:u32(bytes, pos + 20), size:u32(bytes, pos + 24), offset:u32(bytes, pos + 42) };
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }
  async function readEntry(bytes, entry) {
    if (entry.comp === 0xffffffff || entry.size === 0xffffffff || entry.offset === 0xffffffff) return { error:'unreadable_document' };
    if (entry.size > MAX_DOC_XML) return { error:'document_too_large' };
    var o = entry.offset; if (o + 30 > bytes.length || u32(bytes, o) !== 0x04034b50) return { error:'unreadable_document' };
    var start = o + 30 + u16(bytes, o + 26) + u16(bytes, o + 28), data = bytes.subarray(start, start + entry.comp);
    if (data.length !== entry.comp) return { error:'unreadable_document' };
    if (entry.method === 0) return entry.comp === entry.size ? { data:data } : { error:'unsafe_document' };
    if (entry.method !== 8) return { error:'unreadable_document' };
    try { var out = await inflate(data, 'raw', entry.size + 1); if (out.length !== entry.size) return { error:'unsafe_document' }; return { data:out }; }
    catch (error) { return { error:error && error.code === 'too_large' ? 'unsafe_document' : 'unreadable_document' }; }
  }
  function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, function (m, code) {
      var c = code.toLowerCase(); if (c === 'amp') return '&'; if (c === 'lt') return '<'; if (c === 'gt') return '>'; if (c === 'quot') return '"'; if (c === 'apos') return "'";
      var cp = c.charAt(1) === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10);
      return cp > 0 && cp < 0x110000 && !(cp >= 0xd800 && cp <= 0xdfff) ? String.fromCodePoint(cp) : '';
    });
  }
  /* Linear-time scanners. Hostile files must never trigger regex backtracking,
   * so nothing below uses a lazy or tempered pattern over document-sized input. */
  function tagNameAt(xml, at, name) {
    if (xml.substr(at, name.length + 1) !== '<' + name) return false;
    var c = xml.charAt(at + name.length + 1);
    return c === '>' || c === ' ' || c === '/' || c === '\t' || c === '\n' || c === '\r';
  }
  function dropElements(xml, name) {
    var open = '<' + name, close = '</' + name + '>', out = '', pos = 0;
    for (;;) {
      var at = xml.indexOf(open, pos);
      while (at >= 0 && !tagNameAt(xml, at, name)) at = xml.indexOf(open, at + 1);
      if (at < 0) break;
      var end = xml.indexOf(close, at);
      if (end < 0) break;
      out += xml.slice(pos, at); pos = end + close.length;
    }
    return out + xml.slice(pos);
  }
  function runIsHidden(run) {
    var at = run.indexOf('<w:vanish');
    while (at >= 0) {
      var c = run.charAt(at + 9);
      if (c === '/' || c === '>' || c === ' ') {
        var gt = run.indexOf('>', at), tag = gt < 0 ? run.slice(at) : run.slice(at, gt + 1);
        if (!/w:val="(?:0|false)"/.test(tag)) return true;
      }
      at = run.indexOf('<w:vanish', at + 1);
    }
    return false;
  }
  function dropHiddenRuns(xml) {
    var out = '', pos = 0;
    for (;;) {
      var at = xml.indexOf('<w:r', pos);
      while (at >= 0 && !tagNameAt(xml, at, 'w:r')) at = xml.indexOf('<w:r', at + 1);
      if (at < 0) break;
      var end = xml.indexOf('</w:r>', at);
      if (end < 0) break;
      end += 6;
      out += runIsHidden(xml.slice(at, end)) ? xml.slice(pos, at) : xml.slice(pos, end); pos = end;
    }
    return out + xml.slice(pos);
  }
  function xmlToText(xml) {
    var out = '', pos = 0;
    for (;;) {
      var lt = xml.indexOf('<', pos);
      if (lt < 0) break;
      var gt = xml.indexOf('>', lt + 1);
      if (gt < 0) break;
      out += xml.slice(pos, lt);
      var tag = xml.slice(lt, gt + 1);
      if (tag === '</w:p>' || /^<w:br\b[^>]*\/>$/.test(tag)) out += '\n';
      else if (/^<w:tab\s*\/>$/.test(tag)) out += '\t';
      pos = gt + 1;
    }
    return out + xml.slice(pos);
  }
  function trimLineEnds(text) {
    var lines = text.split('\n');
    for (var i = 0; i < lines.length; i++) {
      var l = lines[i], n = l.length;
      while (n > 0 && (l.charCodeAt(n - 1) === 32 || l.charCodeAt(n - 1) === 160)) n--;
      if (n !== l.length) lines[i] = l.slice(0, n);
    }
    return lines.join('\n');
  }
  function docxPlainText(xml) {
    xml = dropHiddenRuns(dropElements(dropElements(xml, 'w:del'), 'w:instrText'));
    return trimLineEnds(decodeEntities(xmlToText(xml))).replace(/\n{3,}/g, '\n\n').trim();
  }
  async function extractDocx(bytes) {
    var entries = readZipEntries(bytes);
    if (!entries || !entries['[Content_Types].xml'] || !entries['word/document.xml']) return fail('unreadable_document');
    if ((entries['word/document.xml'].flags & 1) || (entries['[Content_Types].xml'].flags & 1)) return fail('encrypted_document');
    var read = await readEntry(bytes, entries['word/document.xml']); if (read.error) return fail(read.error);
    var xml = utf8(read.data);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return fail('unsafe_document');
    var text = docxPlainText(xml);
    if (!text) return fail('empty_document');
    if (text.length > MAX_TEXT) return fail('document_too_large');
    return { ok:true, kind:'docx', text:text, warnings:[] };
  }

  function unescapePdf(body) {
    return body.replace(/\\(\r\n|\n|\r)|\\([nrtbf()\\])|\\([0-7]{1,3})/g, function (m, nl, ch, oct) {
      if (nl) return ''; if (oct) return String.fromCharCode(parseInt(oct, 8) & 255);
      return { n:'\n', r:'\r', t:'\t', b:'\b', f:'\f', '(':'(', ')':')', '\\':'\\' }[ch];
    });
  }
  function pdfString(token) {
    if (token.charAt(0) === '(') return unescapePdf(token.slice(1, -1));
    var hex = token.slice(1, -1).replace(/\s+/g, ''); if (hex.length % 2) hex += '0';
    var out = ''; for (var i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.substr(i, 2), 16));
    return out;
  }
  function isWordChar(c) { return /[A-Za-z0-9]/.test(c); }
  function findWord(s, word, from) {
    var at = s.indexOf(word, from);
    while (at >= 0) {
      if (!isWordChar(at > 0 ? s.charAt(at - 1) : ' ') && !isWordChar(s.charAt(at + word.length) || ' ')) return at;
      at = s.indexOf(word, at + 1);
    }
    return -1;
  }
  function readLiteral(s, i) {
    var depth = 0, j = i;
    for (; j < s.length; j++) {
      var c = s.charAt(j);
      if (c === '\\') { j++; continue; }
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) return { str:unescapePdf(s.slice(i + 1, j)), end:j + 1 }; }
    }
    return null;
  }
  function readHex(s, i) {
    var j = i + 1;
    for (; j < s.length; j++) { var c = s.charAt(j); if (c === '>') return { str:pdfString(s.slice(i, j + 1)), end:j + 1 }; if (!/[0-9A-Fa-f\s]/.test(c)) return null; }
    return null;
  }
  function skipSpace(s, j) { while (j < s.length && /\s/.test(s.charAt(j))) j++; return j; }
  function pdfBlockText(s) {
    var out = '', i = 0, n = s.length;
    while (i < n) {
      var c = s.charAt(i);
      if (c === '(') {
        var lit = readLiteral(s, i); if (!lit) break;
        var j = skipSpace(s, lit.end), op = s.charAt(j);
        if (s.substr(j, 2) === 'Tj') { out += lit.str; i = j + 2; } else if (op === "'" || op === '"') { out += lit.str; i = j + 1; } else i = lit.end;
      } else if (c === '[') {
        var k = i + 1, parts = '', closed = false;
        while (k < n) {
          var d = s.charAt(k);
          if (d === ']') { closed = true; k++; break; }
          if (d === '(') { var l2 = readLiteral(s, k); if (!l2) { k = n; break; } parts += l2.str; k = l2.end; }
          else if (d === '<') { var h2 = readHex(s, k); if (h2) { parts += h2.str; k = h2.end; } else k++; }
          else if (d === '-' || (d >= '0' && d <= '9')) {
            var e = k + 1; while (e < n && /[0-9.]/.test(s.charAt(e))) e++;
            if (parseFloat(s.slice(k, e)) < -200) parts += ' '; k = e;
          } else k++;
        }
        if (!closed) break;
        var j2 = skipSpace(s, k);
        if (s.substr(j2, 2) === 'TJ') { out += parts; i = j2 + 2; } else i = k;
      } else if (c === '<') {
        if (s.charAt(i + 1) === '<') { i += 2; continue; }
        var hx = readHex(s, i);
        if (!hx) { i++; continue; }
        var j3 = skipSpace(s, hx.end), op3 = s.charAt(j3);
        if (s.substr(j3, 2) === 'Tj') { out += hx.str; i = j3 + 2; } else if (op3 === "'" || op3 === '"') { out += hx.str; i = j3 + 1; } else i = hx.end;
      } else if (c === 'T' && (s.charAt(i + 1) === '*' || s.charAt(i + 1) === 'D' || s.charAt(i + 1) === 'd') && !isWordChar(i > 0 ? s.charAt(i - 1) : ' ') && !isWordChar(s.charAt(i + 2) || ' ')) {
        out += '\n'; i += 2;
      } else i++;
    }
    return out;
  }
  function pdfContentText(content) {
    var out = '', from = 0;
    for (;;) {
      var bt = findWord(content, 'BT', from); if (bt < 0) break;
      var et = findWord(content, 'ET', bt + 2); if (et < 0) break;
      out += pdfBlockText(content.slice(bt + 2, et)) + '\n'; from = et + 2;
    }
    return out;
  }
  async function extractPdf(bytes) {
    var raw = latin1(bytes);
    if (raw.slice(0, 1024).indexOf('%PDF-') === -1) return fail('unreadable_document');
    if (/\/Encrypt\b/.test(raw)) return fail('encrypted_document');
    var total = 0, count = 0, candidates = 0, text = '', pos = 0, prevEnd = 0;
    for (;;) {
      var at = raw.indexOf('stream', pos); if (at < 0) break;
      pos = at + 6;
      if (at >= 3 && raw.substr(at - 3, 3) === 'end') continue;
      var back = at - 1; while (back >= 0 && at - back < 12 && /\s/.test(raw.charAt(back))) back--;
      if (back < 1 || raw.charAt(back) !== '>' || raw.charAt(back - 1) !== '>') continue;
      var after = raw.charAt(pos) === '\r' && raw.charAt(pos + 1) === '\n' ? pos + 2 : (raw.charAt(pos) === '\n' ? pos + 1 : -1);
      if (after < 0) continue;
      if (++candidates > MAX_CANDIDATES) return fail('document_too_large');
      var winStart = Math.max(prevEnd, back - 2048), win = raw.slice(winStart, back + 1), objAt = win.lastIndexOf('obj');
      var dict = objAt >= 0 ? win.slice(objAt) : win, from = after, to = raw.indexOf('endstream', from);
      if (to < 0) break;
      pos = to + 9; prevEnd = pos;
      if (/\/Subtype\s*\/Image|\/XObject|\/FontFile|\/Type\s*\/ObjStm|\/Type\s*\/XRef/.test(dict)) continue;
      if (++count > MAX_STREAMS) return fail('document_too_large');
      var data = bytes.subarray(from, to), content;
      if (/\/FlateDecode/.test(dict)) {
        try { var out = await inflate(data, 'zlib', MAX_STREAM_OUT); total += out.length; if (total > MAX_TOTAL_OUT) return fail('document_too_large'); content = latin1(out); }
        catch (error) { if (error && error.code === 'too_large') return fail('document_too_large'); continue; }
      } else if (!/\/Filter/.test(dict)) content = latin1(data); else continue;
      text += pdfContentText(content);
    }
    text = text.replace(/[ \t]{2,}/g, ' ').split('\n').map(function (l) { return l.trim(); }).join('\n').replace(/\n{3,}/g, '\n\n').trim();
    var visible = text.replace(/\s/g, ''), printable = visible.replace(/[^\x21-\x7e¡-ÿ]/g, ''), letters = visible.replace(/[^A-Za-z]/g, '');
    if (text.length < 20 || printable.length / Math.max(1, text.replace(/\n/g, '').length) < 0.8 || letters.length / Math.max(1, visible.length) < 0.5) return fail('extraction_unreliable');
    if (text.length > MAX_TEXT) return fail('document_too_large');
    return { ok:true, kind:'pdf', text:text, warnings:['best_effort_pdf'] };
  }

  async function extractText(input) {
    input = input || {}; var bytes = input.bytes, kind = kindOf(input.name, input.mimeType);
    if (!kind) return fail('unsupported_type');
    if (!(bytes instanceof Uint8Array) || !bytes.length) return fail('unreadable_document');
    if (bytes.length > MAX_FILE) return fail('file_too_large');
    try { return kind === 'docx' ? await extractDocx(bytes) : await extractPdf(bytes); }
    catch (_error) { return fail('unreadable_document'); }
  }
  /* Reads named entries from a zip (used by the spreadsheet reader). Same size and ratio guards as DOCX reading. */
  async function readZip(bytes, wanted) {
    if (!(bytes instanceof Uint8Array) || !bytes.length) return fail('unreadable_document');
    if (bytes.length > MAX_FILE) return fail('file_too_large');
    var entries = readZipEntries(bytes); if (!entries) return fail('unreadable_document');
    var files = {}, total = 0;
    for (var i = 0; i < wanted.length; i++) {
      var entry = entries[wanted[i]]; if (!entry) continue;
      var result = await readEntry(bytes, entry); if (result.error) return fail(result.error);
      total += result.data.length; if (total > MAX_TOTAL_OUT) return fail('document_too_large');
      files[wanted[i]] = result.data;
    }
    return { ok:true, files:files, names:Object.keys(entries) };
  }
  var api = { kindOf:kindOf, extractText:extractText, readZip:readZip, limits:{ maxFileBytes:MAX_FILE, maxEntries:MAX_ENTRIES, maxStreams:MAX_STREAMS } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MargExtract = api;
})(typeof window !== 'undefined' ? window : globalThis);

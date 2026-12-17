import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('./marg-canvas.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };

// ---------- tiny real image builders ----------
const crcTable = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
const png = (w = 40, h = 20, padTo = 0) => {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h, 120);
  const parts = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw))];
  const base = Buffer.concat(parts.concat([chunk('IEND', Buffer.alloc(0))]));
  if (padTo > base.length) { const padLen = padTo - base.length - 12; return new Uint8Array(Buffer.concat(parts.concat([chunk('tEXt', Buffer.alloc(padLen, 65)), chunk('IEND', Buffer.alloc(0))]))); }
  return new Uint8Array(base);
};
const jpeg = (w = 30, h = 60, padTo = 0) => {
  const head = [0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xda, 0x00, 0x0c, 0x03, 0x01, 0x00, 0x02, 0x11, 0x03, 0x11, 0x00, 0x3f, 0x00];
  const body = new Array(Math.max(8, padTo - head.length - 2)).fill(0x11);
  return new Uint8Array([...head, ...body, 0xff, 0xd9]);
};
const b64 = (u8) => Buffer.from(u8).toString('base64');
const u8eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

let owner = 'user-a';
C.configure({ getOwnerId: () => owner });
let convN = 0;
const freshConv = () => 'img-conv-' + (++convN);

const slide = (n, extra) => ({ layout: 'image', title: 'Slide ' + n, image: { source: 'attachment', id: 'photo-1', alt_text: 'A desk with a notebook' }, ...(extra || {}) });
const deck = (slides) => ({ kind: 'deck', slides: slides || [{ layout: 'title', title: 'My deck' }, slide(2)], assumptions: [] });
const imgs = (map) => map || { 'photo-1': { mime: 'image/png', bytes: png(), origin: 'attachment' } };
const attachedDeckContent = () => ({ kind: 'deck', slides: [{ layout: 'title', title: 'T' }, { layout: 'image', title: 'S', image: { source: 'attachment', id: 'photo-1', alt_text: 'A tidy desk' } }], assumptions: [] });
const gen = (content, images, format = 'pptx') => C.generate({ format, title: 'Photo deck', content, images });
const bad = (content, images, code, re, msg) => { let r; try { r = gen(content, images); } catch (e) { r = { ok: false, code: 'THREW', message: String(e) }; } check(r.ok === false && r.code === code && (!re || re.test(r.message)), msg + ' [' + r.code + ': ' + (r.message || '').slice(0, 150) + ']'); };

// ---------- the registry ----------
{
  const c = freshConv();
  const a = C.registerPhoto(c, { data: b64(png(40, 20)) });
  check(a.ok && a.id === 'photo-1' && a.mime === 'image/png' && a.width === 40 && a.height === 20, 'a PNG registers as photo-1 with its real size');
  const b = C.registerPhoto(c, { data: 'data:image/jpeg;base64,' + b64(jpeg(30, 60)) });
  check(b.ok && b.id === 'photo-2' && b.mime === 'image/jpeg' && b.width === 30 && b.height === 60, 'a JPEG registers (a data URL prefix is accepted) with its real size');
  eq(C.listPhotos(c).map((p) => p.id + ':' + p.origin), ['photo-1:attachment', 'photo-2:attachment'], 'both are listed in the order added');
  check(!('bytes' in C.listPhotos(c)[0]), 'the list never exposes the bytes');
  const gif = C.registerPhoto(c, { data: b64(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, ...new Array(40).fill(1)])) });
  check(gif.ok === false && gif.code === 'photo_type', 'a GIF is refused');
  const webp = C.registerPhoto(c, { data: b64(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, ...new Array(40).fill(1)])) });
  check(webp.ok === false && webp.code === 'photo_type', 'a WebP is refused');
  const heic = C.registerPhoto(c, { data: b64(new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, ...new Array(40).fill(1)])) });
  check(heic.ok === false && heic.code === 'photo_type', 'a HEIC is refused');
  const cut = png(); const trunc = C.registerPhoto(c, { data: b64(cut.slice(0, cut.length - 20)) });
  check(trunc.ok === false && trunc.code === 'photo_type', 'a truncated PNG is refused');
  const jcut = jpeg(); const jtrunc = C.registerPhoto(c, { data: b64(jcut.slice(0, jcut.length - 2)) });
  check(jtrunc.ok === false && jtrunc.code === 'photo_type', 'a truncated JPEG is refused');
  check(C.registerPhoto(c, { data: '!!!not base64!!!' }).code === 'photo_unreadable' && C.registerPhoto(c, { data: '' }).code === 'photo_unreadable' && C.registerPhoto(c, {}).code === 'photo_unreadable' && C.registerPhoto(c).code === 'photo_unreadable', 'garbage, empty and missing data are unreadable');
  const text = C.registerPhoto(c, { data: b64(new TextEncoder().encode('<html>a picture</html>' + 'x'.repeat(50))) });
  check(text.ok === false, 'text pretending to be an image is refused (the declared type is never trusted)');
  const lying = C.registerPhoto(c, { mimeType: 'image/png', data: b64(jpeg()) });
  check(lying.ok && lying.mime === 'image/jpeg', 'the real signature decides the type, not the declared type');
  const zeroSide = png(1, 1); zeroSide[19] = 0;
  check(C.registerPhoto(c, { data: b64(zeroSide) }).ok === false, 'a zero-width image is refused');
  const huge = png(20000, 20000); check(C.registerPhoto(c, { data: b64(huge) }).ok === false, 'an absurd pixel size is refused');
  const exact = C.registerPhoto(c, { data: b64(png(40, 20, 3 * 1024 * 1024)) });
  check(exact.ok, 'a PNG of exactly 3 MB is accepted');
  const over = C.registerPhoto(c, { data: b64(png(40, 20, 3 * 1024 * 1024 + 1)) });
  check(over.ok === false && over.code === 'photo_too_large', 'a PNG one byte over 3 MB is refused');
  const before = C.listPhotos(c).length; C.registerPhoto(c, { data: '!!' }); eq(C.listPhotos(c).length, before, 'a refused photo is never registered');
  const gcv = freshConv(); const g = C.registerPhoto(gcv, { data: b64(png()), origin: 'generated' });
  check(g.ok && C.listPhotos(gcv)[0].origin === 'generated', 'a generated picture is registered with its origin');
  const weird = C.registerPhoto(freshConv(), { data: b64(png()), origin: 'x; DROP' });
  check(weird.ok, 'an unknown origin is treated as an attachment, not trusted');
  const cc = freshConv(); for (let i = 0; i < 26; i++) C.registerPhoto(cc, { data: b64(png(10 + i, 10)) });
  const list = C.listPhotos(cc);
  check(list.length === 24 && list[0].id === 'photo-3' && list[23].id === 'photo-26', 'a chat keeps at most 24 photos and ids are never reused');
  owner = 'user-b'; eq(C.listPhotos(c), [], 'another account sees none of the first account’s photos'); owner = 'user-a';
  check(C.listPhotos(c).length > 0, 'the first account still has them');
  C.clearPhotos(c); eq(C.listPhotos(c), [], 'clearPhotos empties the chat');
  eq(C.listPhotos('never-used'), [], 'an unknown chat has no photos');
}

// ---------- a deck with a photo: the package ----------
{
  const m = gen(deck(), imgs());
  check(m.ok && m.type === 'deck', 'a deck with one photo generates: ' + (m.message || ''));
  const files = C._unzipOwn(m.bytes);
  const names = Object.keys(files);
  check(names.includes('ppt/media/image1.png') && u8eq(files['ppt/media/image1.png'], imgs()['photo-1'].bytes), 'the photo is written into ppt/media byte for byte');
  const slide2 = Buffer.from(files['ppt/slides/slide2.xml']).toString('utf8');
  check(/<p:pic>/.test(slide2) && /descr="A desk with a notebook"/.test(slide2) && /<a:blip r:embed="rId3"\/>/.test(slide2), 'slide 2 has a picture with alt text and a relationship');
  const rels = Buffer.from(files['ppt/slides/_rels/slide2.xml.rels']).toString('utf8');
  check(/Id="rId3"[^>]*Target="\.\.\/media\/image1\.png"/.test(rels) && /relationships\/image"/.test(rels), 'the slide relationship points at the media part');
  check(!/TargetMode|https?:\/\/(?!schemas\.openxmlformats\.org|purl\.org)/.test(rels), 'the relationships contain no external targets');
  const ct = Buffer.from(files['[Content_Types].xml']).toString('utf8');
  check(/<Default Extension="png" ContentType="image\/png"\/>/.test(ct) && !/Extension="jpeg"/.test(ct), 'the content types declare png only');
  check(C._strictXmlCheck(slide2).ok && C._strictXmlCheck(rels).ok && C._strictXmlCheck(ct).ok, 'the slide, relationships and content types are well-formed XML');
  const verdict = m.verification.find((v) => v.id === 'deck_images');
  check(verdict && verdict.status === 'pass' && /Photos embedded: 1 slide, each with alt text/.test(verdict.label) && /Nothing was fetched from the web/.test(verdict.detail) && /written by Marg/.test(verdict.detail), 'the card reports the embedded photo and that the alt text is Marg’s');
  check(m.verification.every((v) => v.status !== 'fail'), 'no failed checks');
  const unchecked = m.verification.find((v) => v.id === 'deck_unchecked');
  check(/What the photos actually show/.test(unchecked.detail) && /right to use them/.test(unchecked.detail), 'the card says photo content and rights were not checked');
  const limits = m.verification.find((v) => v.id === 'deck_limits');
  check(/only pictures a deck can hold are photos you attached/.test(limits.detail) && !/seven/.test(limits.detail), 'the limits line is honest about pictures');
  const re = C.reopen('pptx', m.bytes);
  check(re.ok && re.content.slides.length === 2 && re.content.slides[1].layout === 'image' && re.content.slides[1].texts.join('|') === 'Slide 2', 'the deck reopens with the image slide intact');
  check(C.equivalent('pptx', re.content, deck()), 'reopened content matches what was requested');
  const plain = gen({ kind: 'deck', slides: [{ layout: 'title', title: 'No photos' }] });
  check(plain.ok && !Object.keys(C._unzipOwn(plain.bytes)).some((n) => /media/.test(n)) && !/Extension="png"|Extension="jpeg"/.test(Buffer.from(C._unzipOwn(plain.bytes)['[Content_Types].xml']).toString('utf8')) && !plain.verification.some((v) => v.id === 'deck_images'), 'a deck without photos has no media, no image content types and no photo line');
  check(!/the photos actually show/.test(plain.verification.find((v) => v.id === 'deck_unchecked').detail), 'a deck without photos does not mention photos as unchecked');
}

// ---------- placement keeps the shape of the picture ----------
{
  const place = (w, h, withCaption) => {
    const m = gen(deck([{ layout: 'title', title: 'T' }, slide(2, withCaption ? { caption: 'A caption' } : {})]), { 'photo-1': { mime: 'image/png', bytes: png(w, h), origin: 'attachment' } });
    const x = Buffer.from(C._unzipOwn(m.bytes)['ppt/slides/slide2.xml']).toString('utf8');
    const e = /<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(x);
    return { x: +e[1], y: +e[2], cx: +e[3], cy: +e[4] };
  };
  const wide = place(400, 100), tall = place(100, 400), square = place(200, 200), capt = place(200, 200, true);
  check(Math.abs(wide.cx / wide.cy - 4) < 0.01 && wide.cx <= 11094720, 'a wide picture keeps a 4:1 shape and fits the width');
  check(Math.abs(tall.cx / tall.cy - 0.25) < 0.01 && tall.cy <= 4572000, 'a tall picture keeps a 1:4 shape and fits the height');
  check(Math.abs(square.cx / square.cy - 1) < 0.01, 'a square picture stays square');
  check(capt.cy <= 3840480 && capt.y + capt.cy <= 5486400, 'with a caption the picture leaves room for it');
  check(wide.x >= 548640 && wide.x + wide.cx <= 548640 + 11094720 && tall.x + tall.cx <= 12192000 && tall.y + tall.cy <= 6858000, 'pictures stay inside the slide');
  const m = gen(deck([{ layout: 'title', title: 'T' }, slide(2, { caption: 'Under the desk' })]), imgs());
  const x = Buffer.from(C._unzipOwn(m.bytes)['ppt/slides/slide2.xml']).toString('utf8');
  check(x.indexOf('Slide 2') < x.indexOf('Under the desk') && /name="Caption"/.test(x), 'the caption follows the title in the slide');
  check(C.reopen('pptx', m.bytes).content.slides[1].texts.join('|') === 'Slide 2|Under the desk', 'the caption reopens as text');
}

// ---------- reuse and mixed types ----------
{
  const both = { 'photo-1': { mime: 'image/png', bytes: png(), origin: 'attachment' }, 'photo-2': { mime: 'image/jpeg', bytes: jpeg(), origin: 'attachment' } };
  const two = gen(deck([{ layout: 'title', title: 'T' }, slide(2), slide(3, { image: { source: 'attachment', id: 'photo-2', alt_text: 'A tall photo' } }), slide(4)]), both);
  check(two.ok, 'a deck with two photos on three slides generates: ' + (two.message || ''));
  const f = C._unzipOwn(two.bytes);
  const media = Object.keys(f).filter((n) => /^ppt\/media\//.test(n)).sort();
  eq(media, ['ppt/media/image1.png', 'ppt/media/image2.jpeg'], 'a photo used twice is stored once');
  const ct = Buffer.from(f['[Content_Types].xml']).toString('utf8');
  check(/Extension="png" ContentType="image\/png"/.test(ct) && /Extension="jpeg" ContentType="image\/jpeg"/.test(ct), 'both image types are declared');
  check(/image1\.png/.test(Buffer.from(f['ppt/slides/_rels/slide4.xml.rels']).toString('utf8')), 'the reused photo is referenced from its second slide too');
  check(two.verification.find((v) => v.id === 'deck_images').label.includes('3 slides'), 'the card counts slides, not files');
  const withNotes = gen(deck([{ layout: 'title', title: 'T' }, slide(2, { notes: 'Say hello' })]), imgs());
  const nf = C._unzipOwn(withNotes.bytes);
  check(withNotes.ok && /rId2[^>]*notesSlide/.test(Buffer.from(nf['ppt/slides/_rels/slide2.xml.rels']).toString('utf8')) && /Target="\.\.\/media\/image1\.png"/.test(Buffer.from(nf['ppt/slides/_rels/slide2.xml.rels']).toString('utf8')), 'notes and a photo can share a slide');
  check(C.reopen('pptx', withNotes.bytes).content.slides[1].notes === 'Say hello', 'the notes still reopen');
}

// ---------- limits and refusals ----------
{
  const many = (n) => deck(Array.from({ length: n }, (_, i) => slide(i + 1)));
  check(gen(many(12), imgs()).ok, 'twelve image slides are accepted');
  bad(many(13), imgs(), 'image_limit', /more than 12/, 'thirteen image slides are refused');
  bad(deck(), undefined, 'image_missing', /photo-1, but that photo is not attached in this chat/, 'an image slide with no photos attached is refused');
  bad(deck(), {}, 'image_missing', /not attached/, 'an empty photo list is refused');
  bad(deck([{ layout: 'title', title: 'T' }, slide(2, { image: { source: 'attachment', id: 'photo-9', alt_text: 'x' } })]), imgs(), 'image_missing', /photo-9/, 'a photo id that was never attached is refused (the model cannot invent one)');
  bad(deck([slide(1, { image: { source: 'url', id: 'photo-1', alt_text: 'x' } })]), imgs(), 'image_source', /web addresses and file paths/, 'a url source is refused');
  bad(deck([slide(1, { image: { source: 'attachment', id: 'https://example.com/a.png', alt_text: 'x' } })]), imgs(), 'image_source', /not valid/, 'a web address as an id is refused');
  for (const id of ['photo-0', 'photo-01', '../photo-1', 'photo-1/../../x', 'photo-', 'PHOTO-1', 'photo-1 ', 'photo-12345', '__proto__', 'constructor', '']) bad(deck([slide(1, { image: { source: 'attachment', id, alt_text: 'x' } })]), imgs(), 'image_source', null, 'a bad photo id is refused: ' + JSON.stringify(id));
  bad(deck([slide(1, { image: 'photo-1' })]), imgs(), 'image_source', /needs a photo/, 'a string in place of the photo object is refused');
  bad(deck([slide(1, { image: null })]), imgs(), 'image_source', /needs a photo/, 'a missing photo object is refused');
  bad(deck([slide(1, { image: ['photo-1'] })]), imgs(), 'image_source', /needs a photo/, 'an array in place of the photo object is refused');
  bad(deck([slide(1, { image: { source: 'attachment', id: 'photo-1', alt_text: 'x', url: 'http://x.com/a.png' } })]), imgs(), 'image_source', /"url"/, 'a stray key inside the photo is refused');
  bad(deck([slide(1, { image: { source: 'attachment', id: 'photo-1' } })]), imgs(), 'image_alt', /alt text/, 'missing alt text is refused');
  bad(deck([slide(1, { image: { source: 'attachment', id: 'photo-1', alt_text: '   ' } })]), imgs(), 'image_alt', /alt text/, 'blank alt text is refused');
  bad(deck([slide(1, { image: { source: 'attachment', id: 'photo-1', alt_text: 5 } })]), imgs(), 'image_alt', /alt text/, 'non-text alt text is refused');
  check(gen(deck([slide(1, { image: { source: 'attachment', id: 'photo-1', alt_text: 'a'.repeat(140) } })]), imgs()).ok, 'alt text of 140 characters is accepted');
  bad(deck([slide(1, { image: { source: 'attachment', id: 'photo-1', alt_text: 'a'.repeat(141) } })]), imgs(), 'image_alt', /over 140/, 'alt text of 141 characters is refused');
  bad(deck([slide(1, { caption: 'c'.repeat(141) })]), imgs(), 'invalid_slide', /caption over 140/, 'a caption over 140 characters is refused');
  bad(deck([slide(1, { caption: 'word '.repeat(60).trim() })]), imgs(), 'invalid_slide', null, 'an over-long caption is refused somewhere (length or fit)');
  bad(deck([slide(1, { caption: 7 })]), imgs(), 'invalid_slide', /not text/, 'a numeric caption is refused');
  bad(deck([slide(1, { title: '' })]), imgs(), 'invalid_slide', /needs a title/, 'an image slide needs a title');
  bad(deck([slide(1, { bullets: ['x'] })]), imgs(), 'invalid_slide', /"bullets"/, 'bullets are not part of the image layout');
  bad(deck([{ layout: 'bullets', title: 'T', bullets: ['x'], image: { source: 'attachment', id: 'photo-1', alt_text: 'x' } }]), imgs(), 'invalid_slide', /"image", which the bullets layout does not use/, 'other layouts cannot carry a photo');
  bad(deck([{ layout: 'title', title: 'T', caption: 'x' }]), imgs(), 'invalid_slide', /"caption"/, 'other layouts cannot carry a caption');
  bad(deck([slide(1, { image: { source: 'generated', id: 'photo-1', alt_text: 'x' } })]), imgs(), 'image_source', /not/, 'a photo cannot be called AI-generated when it was attached');
  bad(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: png(), origin: 'generated' } }, 'image_source', /not/, 'an AI-generated picture cannot be called an attachment');
  bad(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: jpeg(), origin: 'attachment' } }, 'image_invalid', /does not look like a PNG or JPEG/, 'a declared type that does not match the real bytes is refused');
  bad(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: new Uint8Array(100), origin: 'attachment' } }, 'image_invalid', /does not look like a PNG or JPEG/, 'bytes that are not an image are refused');
  const cut = png(); bad(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: cut.slice(0, cut.length - 30), origin: 'attachment' } }, 'image_invalid', /does not look like a PNG or JPEG/, 'a truncated image is refused at generation time');
  bad(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: 'iVBORw0KGgo=', origin: 'attachment' } }, 'image_invalid', /does not look like a PNG or JPEG/, 'a string in place of bytes is refused');
  bad(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: png(40, 20, 3 * 1024 * 1024 + 1), origin: 'attachment' } }, 'image_invalid', /3 MB/, 'a photo over 3 MB is refused at generation time');
  check(gen(deck([slide(1)]), { 'photo-1': { mime: 'image/png', bytes: png(40, 20, 3 * 1024 * 1024), origin: 'attachment' } }).ok, 'a photo of exactly 3 MB is accepted at generation time');
  const four = {}; for (let i = 1; i <= 4; i++) four['photo-' + i] = { mime: 'image/png', bytes: png(40 + i, 20, 3 * 1024 * 1024), origin: 'attachment' };
  const bigDeck = deck([1, 2, 3, 4].map((i) => slide(i, { image: { source: 'attachment', id: 'photo-' + i, alt_text: 'Photo ' + i } })));
  const big = gen(bigDeck, four); check(big.ok === false && big.code === 'byte_limit', 'four 3 MB photos exceed the 10 MiB file limit and are refused cleanly [' + big.code + ']');
  const inherited = Object.create({ 'photo-1': { mime: 'image/png', bytes: png(), origin: 'attachment' } });
  bad(deck([slide(1)]), inherited, 'image_missing', null, 'photos inherited from a prototype are not accepted');
  check(gen(deck([slide(1)]), imgs(), 'json').ok, 'the json copy of a photo deck is accepted (references only)');
  const json = gen(deck([slide(1)]), imgs(), 'json'); check(!/iVBOR|base64/.test(Buffer.from(json.bytes).toString('utf8')), 'the json copy never contains image bytes');
}

// ---------- captions at the edge ----------
{
  check(gen(deck([slide(1, { caption: 'c'.repeat(100) })]), imgs()).ok, 'a 100-character caption is accepted');
  check(gen(deck([slide(1, { caption: 'Short' })]), imgs()).ok && gen(deck([slide(1, { caption: '' })]), imgs()).ok && gen(deck([slide(1, { caption: undefined })]), imgs()).ok, 'a caption is optional and may be empty');
}

// ---------- AI-generated pictures are labelled ----------
{
  const g = { 'photo-1': { mime: 'image/png', bytes: png(), origin: 'generated' } };
  const m = gen(deck([{ layout: 'title', title: 'T' }, slide(2, { image: { source: 'generated', id: 'photo-1', alt_text: 'A friendly robot' } })]), g);
  check(m.ok, 'a deck with an AI-generated picture generates: ' + (m.message || ''));
  const x = Buffer.from(C._unzipOwn(m.bytes)['ppt/slides/slide2.xml']).toString('utf8');
  check(/descr="AI-generated image\. A friendly robot"/.test(x), 'the alt text says the picture is AI-generated');
  check(/AI-generated/.test(m.verification.find((v) => v.id === 'deck_images').detail) && /wrong details/.test(m.verification.find((v) => v.id === 'deck_images').detail), 'the card says AI pictures can be wrong');
  const attached = gen(deck(), imgs());
  check(!/AI-generated/.test(Buffer.from(C._unzipOwn(attached.bytes)['ppt/slides/slide2.xml']).toString('utf8')) && !/AI-generated/.test(attached.verification.find((v) => v.id === 'deck_images').detail), 'an attached photo is never labelled AI-generated');
  check(/AI-generated/.test(C.previewText(m.content)) === false, 'plain preview text stays the slide outline');
  const prevStore = C.createStore(); const prevRow = prevStore.create({ ownerId: 'user-a', format: 'pptx', title: 'x', content: m.content, images: g });
  check(/\[Photo: AI-generated\. A friendly robot\]/.test(C.previewHtml(prevRow.versions[0].content)), 'the deck preview marks AI-generated pictures');
  check(/\[Photo: A friendly robot\]/.test(C.previewText(m.content)) && /\[Photo: A tidy desk\]/.test(C.previewText(attachedDeckContent())), 'the plain outline shows each photo’s alt text');
}

// ---------- hostile alt text ----------
{
  for (const alt of ['"><script>alert(1)</script>', 'a & b < c > d', "it's \"quoted\"", '</p:cNvPr><p:x/>', 'emoji 😀 ok', 'line one\nline two', 'x'.repeat(10) + '\u0000' + 'y']) {
    const m = gen(deck([{ layout: 'title', title: 'T' }, slide(2, { image: { source: 'attachment', id: 'photo-1', alt_text: alt } })]), imgs());
    check(m.ok === true || m.ok === false && m.code !== undefined, 'hostile alt text never throws');
    if (m.ok) {
      const f = C._unzipOwn(m.bytes), x = Buffer.from(f['ppt/slides/slide2.xml']).toString('utf8');
      check(C._strictXmlCheck(x).ok, 'the slide is still well-formed XML for alt ' + JSON.stringify(alt));
      check(!/<script/.test(x) && (x.match(/<p:pic>/g) || []).length === 1, 'the alt text cannot inject elements: ' + JSON.stringify(alt));
      check(m.verification.every((v) => v.status !== 'fail'), 'no failed checks for ' + JSON.stringify(alt));
    }
  }
  const nl = gen(deck([{ layout: 'title', title: 'T' }, slide(2, { image: { source: 'attachment', id: 'photo-1', alt_text: 'line one\nline two' } })]), imgs());
  check(/descr="line one line two"/.test(Buffer.from(C._unzipOwn(nl.bytes)['ppt/slides/slide2.xml']).toString('utf8')), 'line breaks in alt text become spaces');
}

// ---------- store: rename, revise and restore keep the photos ----------
{
  const store = C.createStore();
  const row = store.create({ ownerId: 'user-a', format: 'pptx', title: 'Photo deck', content: deck(), images: imgs() });
  check(row.type === 'deck' && row.versions.length === 1, 'the store creates a deck with a photo');
  const renamed = store.addVersion(row.id, { ownerId: 'user-a', format: 'pptx', title: 'Renamed deck', content: row.versions[0].content });
  check(renamed.ok !== false && row.versions.length === 2 && /deck_images/.test(JSON.stringify(row.versions[1].verification)), 'renaming (no photos passed in) still works because the store kept them');
  const revised = store.addVersion(row.id, { ownerId: 'user-a', format: 'pptx', title: 'Photo deck', content: deck([{ layout: 'title', title: 'Only text now' }]) });
  check(revised.ok !== false && row.versions.length === 3, 'a revision without photos works');
  const restored = store.restore(row.id, row.versions[0].id, 'user-a');
  check(restored.ok !== false && row.versions.length === 4 && /Photos embedded/.test(JSON.stringify(row.versions[3].verification)), 'restoring the first version still has its photo');
  const stranger = store.addVersion(row.id, { ownerId: 'user-b', format: 'pptx', title: 'x', content: deck() });
  check(stranger.ok === false && stranger.reason === 'not_allowed', 'another account cannot revise the deck');
  const fresh = C.createStore();
  const noPhotos = fresh.create({ ownerId: 'user-a', format: 'pptx', title: 'No photos', content: deck() });
  check(noPhotos.ok === false && noPhotos.code === 'image_missing', 'a different store does not know the photos');
  const wrong = store.addVersion(row.id, { ownerId: 'user-a', format: 'docx', title: 'x', content: { kind: 'document', blocks: [{ type: 'paragraph', text: 'x' }] } });
  check(wrong.ok === false && wrong.code === 'type_mismatch', 'a photo deck cannot be turned into a document');
}

// ---------- end to end: attach, ask, card ----------
{
  const conv = freshConv();
  const block = (content) => '[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Photo deck', filename: 'photo-deck.pptx', content }) + '[[/MARG_FILE]]';
  const none = C.prepareResponse('Here is your deck.\n' + block(deck()), { conversationId: conv, messageId: 'm0' });
  check(none.cards.length === 0 && /Attach the photo again here/.test(none.visibleText), 'before any photo is attached, an image slide says to attach the photo and makes no card');
  C.registerPhoto(conv, { data: b64(png(80, 40)) });
  const ok = C.prepareResponse('Here is your deck, now with the photo.\n' + block(deck()), { conversationId: conv, messageId: 'm1' });
  check(ok.cards.length === 1 && /Photo deck/.test(ok.cards[0]) && !ok.errors.length, 'after attaching a photo, the same reply becomes a card');
  const other = C.prepareResponse('Here is your deck.\n' + block(deck()), { conversationId: freshConv(), messageId: 'm2' });
  check(other.cards.length === 0, 'a different chat cannot use this chat’s photo');
  C.clearPhotos(conv);
  const cleared = C.prepareResponse('Again.\n' + block(deck([{ layout: 'title', title: 'Again' }, slide(2)])), { conversationId: conv, messageId: 'm3' });
  check(cleared.cards.length === 0, 'after the photos are cleared, an image slide is refused');
}

// ---------- the contract tells the model what it may use ----------
{
  const conv = freshConv();
  const ctx = { conversationId: conv };
  const without = C.promptContract('make a presentation on sleep', ctx);
  check(/"kind":"deck"/.test(without) && !/PHOTOS THE STUDENT CAN PUT/.test(without), 'with no photos the deck contract says nothing about them');
  C.registerPhoto(conv, { data: b64(png(80, 40)) }); C.registerPhoto(conv, { data: b64(jpeg(30, 60)) });
  const withPhotos = C.promptContract('make a presentation on sleep', ctx);
  check(/PHOTOS THE STUDENT CAN PUT ON SLIDES: photo-1 \(PNG, 80x40, attached by the student\); photo-2 \(JPEG, 30x60, attached by the student\)/.test(withPhotos), 'with photos the contract lists them with their real sizes');
  check(/Use only these ids/.test(withPhotos) && /never use any other image source/.test(withPhotos) && /ask the student instead of guessing/.test(withPhotos) && /Never describe a photo you cannot see/.test(withPhotos), 'the contract forbids invented ids, web pictures and guessing');
  check(!/CAT|VARC|DILR/.test(withPhotos), 'the photo contract is not CAT-specific');
  check(!/PHOTOS THE STUDENT/.test(C.promptContract('make a presentation on sleep', { conversationId: freshConv() })), 'another chat’s photos are not listed');
  check(!/PHOTOS THE STUDENT/.test(C.promptContract('what is a good bedtime', ctx)), 'an unrelated message gets no photo note');
  const g = freshConv(); C.registerPhoto(g, { data: b64(png()), origin: 'generated' });
  check(/photo-1 \(PNG, 40x20, AI-generated\)/.test(C.promptContract('make a presentation on sleep', { conversationId: g })) && /"source":"generated"/.test(C.promptContract('make a presentation on sleep', { conversationId: g })), 'an AI-generated picture is listed as such with the right source');
  const block = '[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck', filename: 'deck.pptx', content: deck() }) + '[[/MARG_FILE]]';
  C.prepareResponse('ok\n' + block, { conversationId: conv, messageId: 'mm' });
  check(/artifactId/.test(C.promptContract('change slide 2 title', ctx)) && /PHOTOS THE STUDENT CAN PUT/.test(C.promptContract('change slide 2 title', ctx)), 'an edit of the active deck also lists the photos');
}

// ---------- more edges the first pass missed ----------
{
  const hdrOnly = (w, h) => { const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ih), chunk('IEND', Buffer.alloc(0))]); };
  const c = freshConv(); const reg = (buf) => C.registerPhoto(c, { data: buf.toString('base64') });
  check(reg(hdrOnly(10000, 1)).ok && reg(hdrOnly(8000, 4000)).ok, 'a side of exactly 10,000 pixels and a 32-megapixel picture are accepted');
  check(reg(hdrOnly(10001, 1)).ok === false, 'a side of 10,001 pixels is refused (side limit)');
  check(reg(hdrOnly(9000, 9000)).ok === false, 'an 81-megapixel picture is refused (pixel limit)');
  check(reg(hdrOnly(1, 10001)).ok === false, 'a height of 10,001 pixels is refused');
  const badTag = Buffer.from(png()); badTag.write('XXXX', 12, 'latin1'); check(reg(badTag).ok === false, 'a PNG whose header chunk is not IHDR is refused');
  const weird = C.registerPhoto(freshConv(), { data: b64(png()), origin: 'x; DROP' }); check(weird.ok && C.listPhotos('x').length === 0, 'an odd origin string is accepted as an attachment');
  const oc = freshConv(); C.registerPhoto(oc, { data: b64(png()), origin: 'trusted-admin' }); eq(C.listPhotos(oc)[0].origin, 'attachment', 'an unknown origin is stored as attachment, never as the string given');
}
{
  const place = (w, h, withCaption) => {
    const m = gen(deck([{ layout: 'title', title: 'T' }, slide(2, withCaption ? { caption: 'A caption' } : {})]), { 'photo-1': { mime: 'image/png', bytes: png(w, h), origin: 'attachment' } });
    const x = Buffer.from(C._unzipOwn(m.bytes)['ppt/slides/slide2.xml']).toString('utf8');
    const e = /<p:pic>[\s\S]*?<a:off x="(\d+)" y="(\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/>/.exec(x);
    return { x: +e[1], y: +e[2], cx: +e[3], cy: +e[4] };
  };
  const tall = place(100, 400), wide = place(400, 100), withCap = place(100, 400, true);
  check(Math.abs(tall.x + tall.cx / 2 - (548640 + 11094720 / 2)) <= 1, 'a tall picture is centred across the slide');
  check(Math.abs(wide.y + wide.cy / 2 - (1554480 + 4572000 / 2)) <= 1, 'a wide picture is centred in the height of its box');
  check(Math.abs(withCap.y + withCap.cy / 2 - (1554480 + 3840480 / 2)) <= 1, 'with a caption the picture is centred in the smaller box');
}
{
  const cjk = '漢'.repeat(140);
  bad(deck([slide(1, { caption: cjk })]), imgs(), 'slide_overflow', /caption that is too long to fit/, 'a 140-character wide-letter caption that would need four lines is refused as too long to fit');
  check(gen(deck([slide(1, { caption: '漢'.repeat(60) })]), imgs()).ok, 'a shorter wide-letter caption that fits two lines is accepted');
}
{
  const m = gen(deck(), imgs());
  const files = C._unzipOwn(m.bytes);
  const good = C._checkDeckPhotos(m.bytes, deck(), imgs());
  eq(good, { ok: 1, bad: 0 }, 'the package checker passes an untouched deck');
  const rezip = (mutate) => { const copy = {}; for (const [k, v] of Object.entries(files)) copy[k] = v; mutate(copy); return C._zipStore(copy); };
  const shorter = rezip((f) => { f['ppt/media/image1.png'] = f['ppt/media/image1.png'].slice(0, f['ppt/media/image1.png'].length - 3); });
  eq(C._checkDeckPhotos(shorter, deck(), imgs()), { ok: 0, bad: 1 }, 'a media part that is not the same size as the attached photo is caught');
  const swapped = rezip((f) => { f['ppt/media/image1.png'] = new Uint8Array(png(48, 48)); });
  eq(C._checkDeckPhotos(swapped, deck(), imgs()), { ok: 0, bad: 1 }, 'a different but valid picture swapped into the package is caught (it is not the attached photo)');
  const garbage = rezip((f) => { f['ppt/media/image1.png'] = new Uint8Array(f['ppt/media/image1.png'].length).fill(7); });
  eq(C._checkDeckPhotos(garbage, deck(), imgs()), { ok: 0, bad: 1 }, 'a media part that is the right size but not an image is caught');
  const noMedia = rezip((f) => { delete f['ppt/media/image1.png']; });
  eq(C._checkDeckPhotos(noMedia, deck(), imgs()), { ok: 0, bad: 1 }, 'a missing media part is caught');
  const noRel = rezip((f) => { f['ppt/slides/_rels/slide2.xml.rels'] = Buffer.from(Buffer.from(f['ppt/slides/_rels/slide2.xml.rels']).toString('utf8').replace(/<Relationship Id="rId3"[^>]*\/>/, '')); });
  eq(C._checkDeckPhotos(noRel, deck(), imgs()), { ok: 0, bad: 1 }, 'a missing relationship is caught');
  const noAlt = rezip((f) => { f['ppt/slides/slide2.xml'] = Buffer.from(Buffer.from(f['ppt/slides/slide2.xml']).toString('utf8').replace(/ descr="[^"]*"/, ' descr=""')); });
  eq(C._checkDeckPhotos(noAlt, deck(), imgs()), { ok: 0, bad: 1 }, 'empty alt text in the file is caught');
  const noPic = rezip((f) => { f['ppt/slides/slide2.xml'] = Buffer.from(Buffer.from(f['ppt/slides/slide2.xml']).toString('utf8').replace(/<p:pic>[\s\S]*<\/p:pic>/, '')); });
  eq(C._checkDeckPhotos(noPic, deck(), imgs()), { ok: 0, bad: 1 }, 'a slide with no picture element is caught');
  eq(C._checkDeckPhotos(new Uint8Array([1, 2, 3]), deck(), imgs()), { ok: 0, bad: 1 }, 'a file that is not a package at all is caught, not thrown');
}
{
  // a revision that uses a photo added after the deck was first made
  const conv = freshConv();
  C.registerPhoto(conv, { data: b64(png(40, 20)) });
  const mk = (content, extra) => '[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck', filename: 'deck.pptx', content, ...(extra || {}) }) + '[[/MARG_FILE]]';
  const first = C.prepareResponse('First.\n' + mk(deck()), { conversationId: conv, messageId: 'r1' });
  check(first.cards.length === 1, 'the first deck is made');
  const id = /data-marg-open-artifact="([^"]+)"/.exec(first.cards[0])[1];
  C.registerPhoto(conv, { data: b64(jpeg(30, 60)) });
  const revised = C.prepareResponse('Revised.\n' + mk({ kind: 'deck', slides: [{ layout: 'title', title: 'T' }, slide(2, { image: { source: 'attachment', id: 'photo-2', alt_text: 'The new photo' } })], assumptions: [] }, { artifactId: id }), { conversationId: conv, messageId: 'r2' });
  check(revised.cards.length === 1 && C.getArtifact(id).versions.length === 2, 'a revision can use a photo attached after the deck was first made');
  check(Object.keys(C._unzipOwn(C.getArtifact(id).versions[1].bytes)).includes('ppt/media/image1.jpeg'), 'and that photo is in the new version');
}

// ---------- review fixes ----------
{
  const m = gen(deck(), imgs());
  const d = m.verification.find((v) => v.id === 'deck_images').detail;
  check(!/complete PNG/.test(d) && /starts and ends like a PNG or JPEG/.test(d) && /not opened/.test(d), 'the photo check says only what it did: header and ends, picture not opened');
  check(/whether each one opens/.test(m.verification.find((v) => v.id === 'deck_unchecked').detail), 'and the card lists "whether each photo opens" as not checked');
  const lost = C.prepareResponse('Here is your deck with your photo.\n[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck', filename: 'deck.pptx', content: deck() }) + '[[/MARG_FILE]]', { conversationId: freshConv(), messageId: 'lost1' });
  check(lost.cards.length === 0 && /Attach the photo again here/.test(lost.visibleText) && /lost when you reload or open a new chat/.test(lost.visibleText), 'a deck that uses a photo not in this chat says to attach it again, instead of "try again"');
  check(!/Ask MARG to try that file again/.test(lost.visibleText), 'and does not offer the retry that can never work');
  const other = C.prepareResponse('Deck.\n[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck', filename: 'deck.pptx', content: { kind: 'deck', slides: [{ layout: 'nonsense' }], assumptions: [] } }) + '[[/MARG_FILE]]', { conversationId: freshConv(), messageId: 'lost2' });
  check(/could not be created/.test(other.visibleText) && !/Attach the photo again/.test(other.visibleText), 'other deck errors keep the ordinary message');
  const c2 = freshConv(); C.registerPhoto(c2, { data: b64(png()) });
  const found = C.prepareResponse('Deck.\n[[MARG_FILE]]' + JSON.stringify({ format: 'pptx', title: 'Deck', filename: 'deck.pptx', content: deck() }) + '[[/MARG_FILE]]', { conversationId: c2, messageId: 'found' });
  check(found.cards.length === 1 && !/Attach the photo again/.test(found.visibleText), 'with the photo attached the deck is made and no warning is shown');
}

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);

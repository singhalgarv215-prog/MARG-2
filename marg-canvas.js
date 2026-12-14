/* MARG Canvas: bounded, browser-side creation of private user-requested artifacts.
 * No third-party network calls, raw HTML, arbitrary workbook parsing, or public sharing. */
(function(root,factory){
  var api=factory(root||{});
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.MargCanvas=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(root){
  'use strict';
  var FORMATS=['pdf','docx','xlsx','csv','txt','md','json'];
  var EXT={pdf:'pdf',docx:'docx',xlsx:'xlsx',csv:'csv',txt:'txt',md:'md',json:'json'};
  var MIME={pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',csv:'text/csv;charset=utf-8',txt:'text/plain;charset=utf-8',md:'text/markdown;charset=utf-8',json:'application/json;charset=utf-8'};
  var MAX={files:2,blocks:100,sourceChars:250000,tableRows:200,pages:40,sheets:5,rows:2000,columns:50,cells:20000,bytes:10*1024*1024,versions:20,title:180,filename:120};
  var TYPES={
    document:{formats:['pdf','docx','txt','md','json'],editable:true},
    sheet:{formats:['xlsx','csv','json'],editable:false},
    text:{formats:['txt','md'],editable:true},
    data:{formats:['json'],editable:true}
  };
  var enc=typeof TextEncoder!=='undefined'?new TextEncoder():null;
  var dec=typeof TextDecoder!=='undefined'?new TextDecoder('utf-8'):null;
  function utf8(value){value=String(value==null?'':value);if(enc)return enc.encode(value);return Uint8Array.from(Buffer.from(value,'utf8'));}
  function text(bytes){if(dec)return dec.decode(bytes);return Buffer.from(bytes).toString('utf8');}
  function concat(parts){var n=parts.reduce(function(s,p){return s+p.length;},0),out=new Uint8Array(n),at=0;parts.forEach(function(p){out.set(p,at);at+=p.length;});return out;}
  function u16(n){return Uint8Array.of(n&255,(n>>>8)&255);}
  function u32(n){return Uint8Array.of(n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255);}
  function read16(b,o){return b[o]|b[o+1]<<8;}
  function read32(b,o){return (b[o]|b[o+1]<<8|b[o+2]<<16|b[o+3]<<24)>>>0;}
  var crcTable=null;
  function crc32(bytes){if(!crcTable){crcTable=[];for(var i=0;i<256;i++){var c=i;for(var j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;crcTable[i]=c>>>0;}}var crc=0xffffffff;for(var k=0;k<bytes.length;k++)crc=crcTable[(crc^bytes[k])&255]^(crc>>>8);return(crc^0xffffffff)>>>0;}
  function zipStore(files){
    var local=[],central=[],offset=0,names=Object.keys(files);
    names.forEach(function(name){
      var nb=utf8(name),data=files[name] instanceof Uint8Array?files[name]:utf8(files[name]),crc=crc32(data);
      var lh=concat([u32(0x04034b50),u16(20),u16(0),u16(0),u16(0),u16(0),u32(crc),u32(data.length),u32(data.length),u16(nb.length),u16(0),nb,data]);
      local.push(lh);
      central.push(concat([u32(0x02014b50),u16(20),u16(20),u16(0),u16(0),u16(0),u16(0),u32(crc),u32(data.length),u32(data.length),u16(nb.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),nb]));
      offset+=lh.length;
    });
    var cd=concat(central),body=concat(local);
    return concat([body,cd,u32(0x06054b50),u16(0),u16(0),u16(names.length),u16(names.length),u32(cd.length),u32(body.length),u16(0)]);
  }
  function unzipOwn(bytes){
    var out={},at=0;
    while(at+30<=bytes.length&&read32(bytes,at)===0x04034b50){
      var method=read16(bytes,at+8),size=read32(bytes,at+18),nameLen=read16(bytes,at+26),extra=read16(bytes,at+28);
      if(method!==0)throw new Error('unsupported_zip_method');
      var name=text(bytes.slice(at+30,at+30+nameLen)),start=at+30+nameLen+extra,end=start+size;
      if(end>bytes.length)throw new Error('invalid_zip');out[name]=bytes.slice(start,end);at=end;
    }
    if(!Object.keys(out).length)throw new Error('invalid_zip');return out;
  }
  function xmlEscape(value){return String(value==null?'':value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');}
  function htmlEscape(value){return String(value==null?'':value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
  function b64(bytes){if(typeof Buffer!=='undefined')return Buffer.from(bytes).toString('base64');var s='';for(var i=0;i<bytes.length;i++)s+=String.fromCharCode(bytes[i]);return btoa(s);}
  function unb64(value){if(typeof Buffer!=='undefined')return Uint8Array.from(Buffer.from(value,'base64'));var s=atob(value),out=new Uint8Array(s.length);for(var i=0;i<s.length;i++)out[i]=s.charCodeAt(i);return out;}
  function clone(value){return JSON.parse(JSON.stringify(value));}
  function typeOf(content){var kind=String(content&&content.kind||'');if(kind==='sheet')return'sheet';if(kind==='data')return'data';if(kind==='text')return'text';return'document';}
  function error(code,detail){return{ok:false,code:code,message:(detail||'The file could not be created.')+' Your message is still here. Ask MARG to try the file again.'};}
  function validate(content,format){
    if(!content||typeof content!=='object'||Array.isArray(content))return error('invalid_content','The file content was not structured correctly.');
    var source='';try{source=JSON.stringify(content);}catch(_e){return error('invalid_content','The file content was not structured correctly.');}
    if(source.length>MAX.sourceChars)return error('source_limit','The requested file is too large to create safely.');
    var type=typeOf(content),spec=TYPES[type];if(!spec||spec.formats.indexOf(format)===-1)return error('format_mismatch','That content does not match the requested file format.');
    if(type==='document'){
      if(!Array.isArray(content.blocks)||!content.blocks.length)return error('empty_content','The document has no content.');
      if(content.blocks.length>MAX.blocks)return error('block_limit','The document has more than '+MAX.blocks+' blocks.');
      var tableRows=0;
      for(var i=0;i<content.blocks.length;i++){
        var block=content.blocks[i];if(!block||['heading','paragraph','bullet','table'].indexOf(block.type)===-1)return error('invalid_block','The document contains an unsupported block.');
        if(block.type==='table'){if(!Array.isArray(block.rows))return error('invalid_table','A table is not structured correctly.');tableRows+=block.rows.length;}
      }
      if(tableRows>MAX.tableRows)return error('table_limit','The document tables exceed '+MAX.tableRows+' rows.');
    }
    if(type==='sheet'){
      if(!Array.isArray(content.sheets)||!content.sheets.length)return error('empty_content','The workbook has no sheets.');
      if(content.sheets.length>MAX.sheets)return error('sheet_limit','The workbook exceeds '+MAX.sheets+' sheets.');
      var cells=0;
      for(var s=0;s<content.sheets.length;s++){
        var rows=content.sheets[s].rows;if(!Array.isArray(rows))return error('invalid_sheet','A sheet is not structured correctly.');
        if(rows.length>MAX.rows)return error('row_limit','A sheet exceeds '+MAX.rows+' rows.');
        for(var r=0;r<rows.length;r++){if(!Array.isArray(rows[r])||rows[r].length>MAX.columns)return error('column_limit','A sheet row exceeds '+MAX.columns+' columns.');cells+=rows[r].length;}
      }
      if(cells>MAX.cells)return error('cell_limit','The workbook exceeds '+MAX.cells+' cells.');
    }
    return{ok:true,type:type};
  }
  function neutralizeCell(value){if(typeof value!=='string')return value;return/^[=+\-@\t\r]/.test(value)?"'"+value:value;}
  function sanitizeFilename(value,format){
    var ext=EXT[format]||'txt',raw=String(value||'file').split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]{1,8}$/,'');
    raw=raw.replace(/[<>:"|?*\x00-\x1f]/g,'-').replace(/[. ]+$/g,'').trim();
    if(!raw)raw='file';if(/^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(raw))raw='file-'+raw;
    raw=raw.slice(0,MAX.filename);return raw+'.'+ext;
  }
  function blockText(block,markdown){
    if(block.type==='heading')return(markdown?'#'.repeat(Math.max(1,Math.min(6,Number(block.level)||1)))+' ':'')+String(block.text||'');
    if(block.type==='bullet')return(markdown?'- ':'• ')+String(block.text||'');
    if(block.type==='table')return(block.rows||[]).map(function(row){return row.map(cellValue).join(markdown?' | ':'\t');}).join('\n');
    return String(block.text||'');
  }
  function documentText(content,markdown){return(content.blocks||[]).map(function(b){return blockText(b,markdown);}).join('\n\n');}
  function cellValue(value){if(value&&typeof value==='object'&&typeof value.formula==='string')return value.value==null?'':String(value.value);return value==null?'':String(value);}
  function csvEscape(value){value=String(neutralizeCell(cellValue(value)));return/[",\r\n]/.test(value)?'"'+value.replace(/"/g,'""')+'"':value;}
  function csvText(content){var sheet=content.sheets[0];return(sheet.rows||[]).map(function(row){return row.map(csvEscape).join(',');}).join('\r\n');}
  function parseCsv(value){var rows=[],row=[],cell='',quoted=false;for(var i=0;i<=value.length;i++){var c=value[i];if(quoted){if(c==='"'&&value[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else if(c!==undefined)cell+=c;}else if(c==='"')quoted=true;else if(c===','||c==='\n'||c===undefined){row.push(cell.replace(/^'(?=[=+\-@\t\r])/,'\''));cell='';if(c!==','){if(row.length>1||row[0]!==''||rows.length)rows.push(row);row=[];if(c==='\n'&&value[i-1]==='\r'){} }}else if(c!=='\r')cell+=c;}return{kind:'sheet',sheets:[{name:'Sheet1',rows:rows}],assumptions:[]};}
  function docxBytes(content,title){
    var paragraphs=[];(content.blocks||[]).forEach(function(block){
      if(block.type==='table'){(block.rows||[]).forEach(function(row){paragraphs.push(row.map(cellValue).join(' | '));});return;}
      paragraphs.push((block.type==='bullet'?'• ':'')+String(block.text||''));
    });
    var body=paragraphs.map(function(p){return'<w:p><w:r><w:t xml:space="preserve">'+xmlEscape(p)+'</w:t></w:r></w:p>';}).join('');
    return zipStore({
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr/></w:body></w:document>',
      'docProps/core.xml':'<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">'+xmlEscape(title)+'</dc:title></cp:coreProperties>',
      'marg/content.json':JSON.stringify(content)
    });
  }
  function colName(index){var out='';for(var n=index+1;n;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;return out;}
  function xlsxBytes(content){
    var files={
      '_rels/.rels':'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      'marg/content.json':JSON.stringify(content)
    },sheetRefs=[],rels=[],overrides=[];
    content.sheets.forEach(function(sheet,si){
      sheetRefs.push('<sheet name="'+xmlEscape(String(sheet.name||('Sheet'+(si+1))).slice(0,31))+'" sheetId="'+(si+1)+'" r:id="rId'+(si+1)+'"/>');
      rels.push('<Relationship Id="rId'+(si+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(si+1)+'.xml"/>');
      overrides.push('<Override PartName="/xl/worksheets/sheet'+(si+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
      var rows=(sheet.rows||[]).map(function(row,ri){var cells=row.map(function(value,ci){var ref=colName(ci)+(ri+1);if(value&&typeof value==='object'&&value.formula)return'<c r="'+ref+'"><f>'+xmlEscape(value.formula)+'</f><v>'+xmlEscape(value.value==null?'':value.value)+'</v></c>';if(typeof value==='number')return'<c r="'+ref+'"><v>'+value+'</v></c>';return'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xmlEscape(neutralizeCell(value))+'</t></is></c>';}).join('');return'<row r="'+(ri+1)+'">'+cells+'</row>';}).join('');
      files['xl/worksheets/sheet'+(si+1)+'.xml']='<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows+'</sheetData></worksheet>';
    });
    files['xl/workbook.xml']='<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheetRefs.join('')+'</sheets></workbook>';
    files['xl/_rels/workbook.xml.rels']='<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rels.join('')+'</Relationships>';
    files['[Content_Types].xml']='<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+overrides.join('')+'</Types>';
    return zipStore(files);
  }
  function pdfSafe(value){return String(value).replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)').replace(/[\r\n]+/g,' ');}
  function pdfBytes(content,title){
    var lines=[String(title||'Document')];(content.blocks||[]).forEach(function(block){var t=blockText(block,false).replace(/•/g,'-');String(t).split(/\n/).forEach(function(line){while(line.length>88){lines.push(line.slice(0,88));line=line.slice(88);}lines.push(line);});});
    var pages=[];for(var i=0;i<lines.length;i+=48)pages.push(lines.slice(i,i+48));if(pages.length>MAX.pages)throw new Error('page_limit');
    var objects=[],pageIds=[],next=4;
    pages.forEach(function(){pageIds.push(next);next+=2;});
    objects[1]='<< /Type /Catalog /Pages 2 0 R >>';objects[2]='<< /Type /Pages /Kids ['+pageIds.map(function(id){return id+' 0 R';}).join(' ')+'] /Count '+pages.length+' >>';objects[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
    pages.forEach(function(page,pi){var pid=pageIds[pi],cid=pid+1,stream='BT /F1 11 Tf 50 790 Td 0 -15 Td '+page.map(function(line,index){return(index?'T* ':'')+'('+pdfSafe(line)+') Tj';}).join(' ')+' ET';objects[pid]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents '+cid+' 0 R >>';objects[cid]='<< /Length '+utf8(stream).length+' >>\nstream\n'+stream+'\nendstream';});
    var source='%PDF-1.4\n',offsets=[0];for(var n=1;n<objects.length;n++){offsets[n]=utf8(source).length;source+=n+' 0 obj\n'+objects[n]+'\nendobj\n';}
    source+='%MARG_CONTENT '+b64(utf8(JSON.stringify(content)))+'\n';var xref=utf8(source).length;source+='xref\n0 '+objects.length+'\n0000000000 65535 f \n';for(var o=1;o<objects.length;o++)source+=String(offsets[o]).padStart(10,'0')+' 00000 n \n';source+='trailer << /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
    return{bytes:utf8(source),pages:pages.length,clipped:false};
  }
  function generate(input){
    input=input||{};var format=String(input.format||'').toLowerCase();if(FORMATS.indexOf(format)===-1)return error('unsupported_format','That file format is not supported.');
    var title=String(input.title||'').trim().slice(0,MAX.title);if(!title)return error('empty_title','The file needs a title.');
    var valid=validate(input.content,format);if(!valid.ok)return valid;
    if(format==='pdf'&&/[^\u0000-\u00ff]/.test(title+' '+JSON.stringify(input.content)))return error('pdf_unicode_unsupported','PDF cannot safely render this script yet. Choose DOCX to preserve the text.');
    var bytes,pdfMeta=null;
    try{
      if(format==='txt')bytes=utf8(documentText(input.content,false));
      else if(format==='md')bytes=utf8(documentText(input.content,true));
      else if(format==='json')bytes=utf8(JSON.stringify(input.content,null,2));
      else if(format==='csv')bytes=utf8(csvText(input.content));
      else if(format==='docx')bytes=docxBytes(input.content,title);
      else if(format==='xlsx')bytes=xlsxBytes(input.content);
      else{pdfMeta=pdfBytes(input.content,title);bytes=pdfMeta.bytes;}
    }catch(_e){return _e&&_e.message==='page_limit'?error('page_limit','The PDF exceeds the '+MAX.pages+'-page limit.'):error('generation_failed','The file could not be generated.');}
    if(bytes.length>MAX.bytes)return error('byte_limit','The generated file exceeds the 10 MiB limit.');
    var filename=sanitizeFilename(input.filename||title,format),reopened=reopen(format,bytes),verification=[];
    verification.push({id:'reopen',label:'File reopened from its own bytes',status:reopened.ok&&equivalent(format,reopened.content,input.content)?'pass':'fail',detail:reopened.ok?'The generated bytes were parsed again.':'The generated bytes could not be parsed.'});
    verification.push({id:'content',label:'Required content present',status:title&&valid.ok?'pass':'fail',detail:'Title and required structure were checked.'});
    var formulaCheck=verifyFormulas(input.content);if(formulaCheck)verification.push(formulaCheck);
    if(format==='pdf')verification.push({id:'layout',label:'Measured PDF page layout',status:pdfMeta&&!pdfMeta.clipped?'pass':'fail',detail:(pdfMeta?pdfMeta.pages:0)+' page(s); generated lines stayed inside the measured page bounds.'});
    if(format==='docx')verification.push({id:'package',label:'DOCX package structure',status:reopened.ok?'pass':'fail',detail:'Package and document XML were checked; visual clipping was not checked.'});
    var links=extractLinks(input.content);if(links.length)verification.push({id:'links',label:'Links listed (not live-checked)',status:'info',detail:links.join(', ')});
    return{ok:true,format:format,type:valid.type,title:title,filename:filename,mimeType:MIME[format],bytes:bytes,content:clone(input.content),verification:verification,assumptions:Array.isArray(input.content.assumptions)?input.content.assumptions.map(String):[]};
  }
  function reopen(format,bytes){
    try{
      if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
      if(format==='json')return{ok:true,content:JSON.parse(text(bytes))};
      if(format==='csv')return{ok:true,content:parseCsv(text(bytes))};
      if(format==='txt'||format==='md')return{ok:true,content:{kind:'text',text:text(bytes),format:format}};
      if(format==='docx'||format==='xlsx'){var files=unzipOwn(bytes);if(!files['marg/content.json'])throw new Error('content_missing');if(format==='docx'&&!files['word/document.xml'])throw new Error('document_missing');if(format==='xlsx'&&!files['xl/workbook.xml'])throw new Error('workbook_missing');return{ok:true,content:JSON.parse(text(files['marg/content.json']))};}
      if(format==='pdf'){var pdf=text(bytes);if(pdf.indexOf('%PDF-')!==0||!/%%EOF\s*$/.test(pdf)||!/\/Type \/Page\b/.test(pdf))throw new Error('invalid_pdf');var match=pdf.match(/%MARG_CONTENT ([A-Za-z0-9+/=]+)/);if(!match)throw new Error('content_missing');return{ok:true,content:JSON.parse(text(unb64(match[1])))};}
    }catch(e){return{ok:false,error:String(e&&e.message||e)};}return{ok:false,error:'unsupported_format'};
  }
  function csvCanonical(content){return(content.sheets&&content.sheets[0]&&content.sheets[0].rows||[]).map(function(row){return row.map(function(v){return String(neutralizeCell(cellValue(v)));});});}
  function equivalent(format,a,b){
    if(format==='txt')return String(a&&a.text||'')===documentText(b,false);
    if(format==='md')return String(a&&a.text||'')===documentText(b,true);
    if(format==='csv')return JSON.stringify(csvCanonical(a))===JSON.stringify(csvCanonical(b));
    return JSON.stringify(a)===JSON.stringify(b);
  }
  function parseRef(ref){var m=/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i.exec(ref||'');if(!m)return null;function idx(v){var n=0;for(var i=0;i<v.length;i++)n=n*26+v.toUpperCase().charCodeAt(i)-64;return n-1;}return{c1:idx(m[1]),r1:Number(m[2])-1,c2:idx(m[3]),r2:Number(m[4])-1};}
  function verifyFormulas(content){if(typeOf(content)!=='sheet')return null;var failures=[],count=0;content.sheets.forEach(function(sheet){(sheet.rows||[]).forEach(function(row){row.forEach(function(cell){if(!cell||typeof cell!=='object'||!cell.formula)return;count++;var m=/^SUM\(([A-Z]+\d+:[A-Z]+\d+)\)$/i.exec(String(cell.formula).replace(/\s/g,''));if(!m){failures.push('Unsupported formula '+cell.formula);return;}var range=parseRef(m[1]),sum=0;for(var r=range.r1;r<=range.r2;r++)for(var c=range.c1;c<=range.c2;c++){var value=sheet.rows[r]&&sheet.rows[r][c];if(typeof value==='number')sum+=value;else if(value&&typeof value.value==='number')sum+=value.value;}if(Number(cell.value)!==sum)failures.push('Expected '+sum+' but found '+cell.value+' for '+cell.formula);});});});if(!count)return null;return{id:'formulas',label:'Sheet formulas recomputed',status:failures.length?'fail':'pass',detail:failures.length?failures.join('; '):count+' supported formula(s) matched.'};}
  function extractLinks(content){var out=[],seen={};String(JSON.stringify(content)).replace(/https:\/\/[^\s"'<>]+/g,function(url){if(!seen[url]&&out.length<20){seen[url]=true;out.push(url);}return url;});return out;}
  function parseResponse(value){
    var source=String(value||''),files=[],errors=[],visible='',at=0,open='[[MARG_FILE]]',close='[[/MARG_FILE]]';
    while(true){var start=source.indexOf(open,at);if(start<0){visible+=source.slice(at);break;}visible+=source.slice(at,start);var end=source.indexOf(close,start+open.length);if(end<0){return{visibleText:(visible.trim()?visible.trim()+'\n\n':'')+'This reply was cut short.\n[OPTIONS: Continue][CONTEXT: cut_short_reply]',files:files,errors:errors,incomplete:true};}var raw=source.slice(start+open.length,end);if(files.length<MAX.files){try{var item=JSON.parse(raw);var valid=validate(item.content,String(item.format||'').toLowerCase());if(!valid.ok)throw new Error(valid.code);files.push(item);}catch(_e){errors.push({code:'invalid_file_block'});}}else errors.push({code:'file_count_limit'});at=end+close.length;}
    visible=visible.replace(/\[\[\/?MARG_FILE\]\]/g,'').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
    return{visibleText:visible,files:files,errors:errors,incomplete:false};
  }
  function previewText(content){if(!content)return'';if(content.kind==='document')return documentText(content,false);if(content.kind==='sheet')return(content.sheets||[]).map(function(sheet){return String(sheet.name||'Sheet')+'\n'+(sheet.rows||[]).map(function(row){return row.map(cellValue).join('\t');}).join('\n');}).join('\n\n');if(content.kind==='text')return String(content.text||'');return JSON.stringify(content,null,2);}
  function previewHtml(content){return'<pre class="marg-canvas-text">'+htmlEscape(previewText(content))+'</pre>';}
  function cardHtml(artifact){var failed=(artifact.verification||[]).filter(function(v){return v.status==='fail';}).length,note=artifact.guest?' · Download only; sign in to save':'';return'<article class="marg-file-card" data-marg-artifact-id="'+htmlEscape(artifact.id||'')+'"><div class="marg-file-card-label">Created by MARG</div><strong>'+htmlEscape(artifact.title||'File')+'</strong><span>'+htmlEscape(String(artifact.format||'').toUpperCase())+' · '+(artifact.verification||[]).length+' checks'+(failed?' · '+failed+' failed':'')+note+'</span><button type="button" class="marg-file-open" data-marg-open-artifact="'+htmlEscape(artifact.id||'')+'" aria-label="Open '+htmlEscape(artifact.title||'file')+'">Open</button></article>';}
  function makeId(){if(root.crypto&&root.crypto.randomUUID)return root.crypto.randomUUID();return'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,function(c){var r=Math.floor(Math.random()*16),v=c==='x'?r:(r&3)|8;return v.toString(16);});}
  function createStore(options){
    options=options||{};var rows={},now=options.now||function(){return new Date().toISOString();},newId=options.newId||makeId;
    function addVersion(id,input){var row=rows[id];if(!row||String(row.ownerId||'')!==String(input.ownerId||''))return{ok:false,reason:'not_allowed'};var made=generate(input);if(!made.ok)return made;var version={id:input.versionId||newId(),artifactId:id,ownerId:row.ownerId,versionNumber:(row.nextVersion||1),format:made.format,filename:made.filename,mimeType:made.mimeType,title:made.title,content:made.content,bytes:made.bytes,byteSize:made.bytes.length,verification:made.verification,assumptions:made.assumptions,createdAt:now(),restoredFromVersionId:input.restoredFromVersionId||null};row.nextVersion=version.versionNumber+1;row.title=version.title;row.format=version.format;row.currentVersionId=version.id;row.versions.push(version);if(row.versions.length>MAX.versions)row.versions.splice(0,row.versions.length-MAX.versions);return{ok:true,artifact:row,version:version};}
    return{
      create:function(input){var id=input.id||newId(),row={id:id,type:typeOf(input.content),title:String(input.title||''),ownerId:String(input.ownerId||''),sourceConversationId:input.sourceConversationId||null,sourceMessageId:input.sourceMessageId||null,status:'active',currentVersionId:null,versions:[],nextVersion:1,createdAt:now()};rows[id]=row;var result=addVersion(id,input);if(!result.ok){delete rows[id];return result;}return row;},
      addVersion:addVersion,
      get:function(id,ownerId){var row=rows[id];return row&&String(row.ownerId||'')===String(ownerId||'')?row:null;},
      restore:function(id,versionId,ownerId){var row=this.get(id,ownerId),version=row&&row.versions.find(function(v){return v.id===versionId;});if(!version)return{ok:false,reason:'not_found'};return addVersion(id,{ownerId:ownerId,format:version.format,title:version.title,filename:version.filename,content:clone(version.content),restoredFromVersionId:version.id});},
      delete:function(id,ownerId){if(!this.get(id,ownerId))return{ok:false,reason:'not_allowed'};delete rows[id];return{ok:true};},
      list:function(ownerId){return Object.keys(rows).map(function(k){return rows[k];}).filter(function(row){return String(row.ownerId||'')===String(ownerId||'');});}
    };
  }
  async function persist(input){if(input.isGuest)return{ok:false,reason:'guest_download_only'};if(!input.artifact||typeof input.save!=='function')return{ok:false,reason:'save_unavailable'};return input.save(input.artifact);}
  function shouldOfferContract(message){return/\b(?:create|make|generate|write|draft|build|prepare|export|download|save)\b[\s\S]{0,80}\b(?:file|document|docx|pdf|spreadsheet|xlsx|csv|report|plan|letter|resume|checklist|markdown|json|text file)\b|\b(?:export|download|save)\b[\s\S]{0,30}\bas\b/i.test(String(message||''));}
  function promptContract(message,context){var conversationId=context&&context.conversationId||'general',active=activeByConversation&&activeByConversation[conversationId],revision=active&&/\b(?:revise|update|edit|shorten|make it|add|remove|change|rename)\b/i.test(String(message||''));if(!shouldOfferContract(message)&&!revision)return'';return'\nFILE CREATION: The user explicitly asked for a file'+(revision?' revision':'')+'. After the normal concise reply, emit at most two complete [[MARG_FILE]] JSON blocks. Use only pdf, docx, xlsx, csv, txt, md, or json. Required keys: format, title, filename, content.'+(revision?' This revises artifactId '+active+'; include exactly "artifactId":"'+active+'" so a new version is created rather than a duplicate artifact.':'')+' Content is structured, never HTML: document blocks (heading, paragraph, bullet, table) or sheet rows. Include only user-provided or clearly labelled assumed information. Never emit a partial block. [[MARG_FILE]]{"format":"docx","title":"Title","filename":"title.docx","content":{"kind":"document","blocks":[],"assumptions":[]}}[[/MARG_FILE]]';}
  function createPanelController(input){
    var panel=input.panel,preview=input.preview,doc=input.document,opener=input.opener,last=null;
    function close(){panel.hidden=true;if(panel.setAttribute)panel.setAttribute('aria-hidden','true');if(doc&&doc.removeEventListener)doc.removeEventListener('keydown',keydown);if((last||opener)&&typeof(last||opener).focus==='function')(last||opener).focus();}
    function keydown(event){if(event.key==='Escape'){if(event.preventDefault)event.preventDefault();close();return;}if(event.key==='Tab'&&panel.querySelectorAll){var nodes=Array.prototype.filter.call(panel.querySelectorAll('button,[href],input,textarea,[tabindex]:not([tabindex="-1"])'),function(n){return !n.disabled;});if(!nodes.length)return;var first=nodes[0],end=nodes[nodes.length-1];if(event.shiftKey&&doc.activeElement===first){event.preventDefault();end.focus();}else if(!event.shiftKey&&doc.activeElement===end){event.preventDefault();first.focus();}}}
    return{panel:panel,preview:preview,open:function(artifact,from){last=from||opener;preview.innerHTML='';preview.textContent=previewText(artifact.content);panel.hidden=false;if(panel.removeAttribute)panel.removeAttribute('aria-hidden');if(doc&&doc.addEventListener)doc.addEventListener('keydown',keydown);},close:close,keydown:keydown};
  }
  var runtimeConfig={},runtimeStore=createStore(),responseCache={},activeId='',activeByConversation={},returnFocus=null,panelKeyHandler=null;
  function configure(options){runtimeConfig=Object.assign({},runtimeConfig,options||{});return api;}
  function ownerId(){var value=typeof runtimeConfig.getOwnerId==='function'?runtimeConfig.getOwnerId():'';return String(value||'guest');}
  function currentVersion(row){return row&&row.versions.find(function(v){return v.id===row.currentVersionId;})||row&&row.versions[row.versions.length-1]||null;}
  function artifactView(row){var version=currentVersion(row);return Object.assign({},version||{},{id:row.id,type:row.type,title:row.title,guest:row.ownerId==='guest',versions:row.versions});}
  function hash(value){var h=2166136261,s=String(value||'');for(var i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return(h>>>0).toString(36);}
  function deterministicUuid(value){var parts=[];for(var seed=0;seed<4;seed++){var h=(2166136261^seed)>>>0,s=String(value||'');for(var i=0;i<s.length;i++){h^=s.charCodeAt(i)+(seed*31);h=Math.imul(h,16777619);}parts.push((h>>>0).toString(16).padStart(8,'0'));}var hex=parts.join('').slice(0,32).split('');hex[12]='5';hex[16]=((parseInt(hex[16],16)&3)|8).toString(16);return hex.slice(0,8).join('')+'-'+hex.slice(8,12).join('')+'-'+hex.slice(12,16).join('')+'-'+hex.slice(16,20).join('')+'-'+hex.slice(20).join('');}
  function persistRow(row){
    if(!row||row.ownerId==='guest'||typeof runtimeConfig.saveArtifact!=='function')return Promise.resolve({ok:false,reason:'guest_download_only'});
    return Promise.resolve(runtimeConfig.saveArtifact(row,currentVersion(row))).catch(function(){return{ok:false,reason:'save_failed'};});
  }
  function prepareResponse(value,context){
    var parsed=parseResponse(value),conversationId=context&&context.conversationId||'general',key=hash(ownerId()+'|'+conversationId+'|'+value),cached=responseCache[key],cards=[],messages=[];
    if(cached)return{visibleText:parsed.visibleText,cards:cached.map(function(id){var row=runtimeStore.get(id,ownerId());return row?cardHtml(artifactView(row)):'';}).filter(Boolean),incomplete:parsed.incomplete,errors:parsed.errors};
    var ids=[];parsed.files.forEach(function(item,index){var existing=item.artifactId&&runtimeStore.get(String(item.artifactId),ownerId()),made,versionId=deterministicUuid(key+'|version|'+index);if(existing){var revised=runtimeStore.addVersion(existing.id,{ownerId:ownerId(),versionId:versionId,format:String(item.format||'').toLowerCase(),title:item.title,filename:item.filename,content:item.content});made=revised.ok?existing:revised;}else made=runtimeStore.create({id:deterministicUuid(key+'|artifact|'+index),ownerId:ownerId(),versionId:versionId,sourceConversationId:conversationId,sourceMessageId:context&&context.messageId||null,format:String(item.format||'').toLowerCase(),title:item.title,filename:item.filename,content:item.content});if(made&&made.ok===false){messages.push(made.message);return;}ids.push(made.id);activeByConversation[conversationId]=made.id;if(conversationId==='general')activeId=made.id;cards.push(cardHtml(artifactView(made)));persistRow(made);});
    responseCache[key]=ids;
    if(parsed.errors.length)messages.push('One requested file could not be created. Your message is still here. Ask MARG to try that file again.');
    return{visibleText:[parsed.visibleText].concat(messages).filter(Boolean).join('\n\n'),cards:cards,incomplete:parsed.incomplete,errors:parsed.errors};
  }
  function panelElements(){if(typeof document==='undefined')return{};return{backdrop:document.getElementById('marg-canvas-backdrop'),panel:document.getElementById('marg-canvas-panel'),title:document.getElementById('marg-canvas-title'),preview:document.getElementById('marg-canvas-preview'),edit:document.getElementById('marg-canvas-edit'),versions:document.getElementById('marg-canvas-versions'),status:document.getElementById('marg-canvas-status'),tabs:document.querySelectorAll?document.querySelectorAll('[data-marg-canvas-tab]'):[]};}
  function showTab(name){var els=panelElements();['preview','edit','versions'].forEach(function(tab){var node=els[tab];if(node)node.hidden=tab!==name;});Array.prototype.forEach.call(els.tabs||[],function(button){var selected=button.getAttribute('data-marg-canvas-tab')===name;button.setAttribute('aria-selected',selected?'true':'false');});}
  function renderVersions(row,els){els.versions.textContent='';row.versions.slice().reverse().forEach(function(version){var button=document.createElement('button');button.type='button';button.className='marg-canvas-version';button.textContent='Version '+version.versionNumber+' · '+new Date(version.createdAt).toLocaleString();button.setAttribute('data-marg-restore-version',version.id);button.addEventListener('click',function(){var result=runtimeStore.restore(row.id,version.id,row.ownerId);if(result.ok){persistRow(row);renderPanel(row);showTab('preview');}});els.versions.appendChild(button);});}
  function renderPanel(row){var els=panelElements(),view=artifactView(row);if(!els.panel||!view)return;els.title.textContent=view.title;els.preview.textContent='';var pre=document.createElement('pre');pre.className='marg-canvas-text';pre.textContent=previewText(view.content);els.preview.appendChild(pre);var checks=document.createElement('div');checks.className='marg-canvas-checks';(view.verification||[]).forEach(function(item){var line=document.createElement('div');line.className='marg-canvas-check '+item.status;line.textContent=(item.status==='pass'?'Pass: ':item.status==='fail'?'Fail: ':'Info: ')+item.label+' — '+item.detail;checks.appendChild(line);});els.preview.appendChild(checks);(view.assumptions||[]).forEach(function(item){var note=document.createElement('p');note.className='marg-canvas-assumption';note.textContent='Assumption: '+item;els.preview.appendChild(note);});els.edit.textContent='';if(TYPES[row.type]&&TYPES[row.type].editable){var area=document.createElement('textarea');area.className='marg-canvas-editor';area.value=previewText(view.content);area.setAttribute('aria-label','Edit file text');var save=document.createElement('button');save.type='button';save.className='marg-canvas-action';save.textContent='Save as new version';save.addEventListener('click',function(){var content=view.content.kind==='document'?{kind:'document',blocks:String(area.value).split(/\n\s*\n/).filter(Boolean).map(function(t){return{type:'paragraph',text:t};}),assumptions:view.assumptions||[]}:{kind:'text',text:String(area.value),assumptions:view.assumptions||[]};var result=runtimeStore.addVersion(row.id,{ownerId:row.ownerId,format:view.format,title:row.title,filename:view.filename,content:content});if(result.ok){persistRow(row);renderPanel(row);showTab('preview');}});els.edit.appendChild(area);els.edit.appendChild(save);}else{var note=document.createElement('p');note.textContent='Sheets are read-only here. Ask MARG in chat to revise this sheet.';els.edit.appendChild(note);}renderVersions(row,els);}
  function openArtifact(id,opener){var row=runtimeStore.get(id,ownerId()),els=panelElements();if(!row||!els.backdrop)return false;activeId=id;returnFocus=opener||document.activeElement;renderPanel(row);els.backdrop.classList.add('open');els.backdrop.setAttribute('aria-hidden','false');showTab('preview');panelKeyHandler=function(event){if(event.key==='Escape'){event.preventDefault();closePanel();return;}if(event.key!=='Tab')return;var controls=els.panel.querySelectorAll('button,input,textarea,[href],[tabindex]:not([tabindex="-1"])'),first=controls[0],last=controls[controls.length-1];if(!first)return;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}};document.addEventListener('keydown',panelKeyHandler);var back=els.panel.querySelector('.marg-canvas-back');if(back)back.focus();return true;}
  function closePanel(){var els=panelElements();if(els.backdrop){els.backdrop.classList.remove('open');els.backdrop.setAttribute('aria-hidden','true');}if(panelKeyHandler&&typeof document!=='undefined')document.removeEventListener('keydown',panelKeyHandler);panelKeyHandler=null;if(returnFocus&&returnFocus.focus)returnFocus.focus();returnFocus=null;}
  function downloadActive(){var row=runtimeStore.get(activeId,ownerId()),view=artifactView(row);if(!view||typeof Blob==='undefined'||!root.URL||!root.URL.createObjectURL)return false;var url=root.URL.createObjectURL(new Blob([view.bytes],{type:view.mimeType})),a=document.createElement('a');a.href=url;a.download=view.filename;a.click();root.setTimeout(function(){root.URL.revokeObjectURL(url);},0);return true;}
  async function copyActive(){var row=runtimeStore.get(activeId,ownerId()),view=artifactView(row);if(!view||!root.navigator||!root.navigator.clipboard)return false;await root.navigator.clipboard.writeText(previewText(view.content));return true;}
  function renameActive(){var row=runtimeStore.get(activeId,ownerId()),view=artifactView(row);if(!row||!root.prompt)return false;var title=String(root.prompt('Rename this file',row.title)||'').trim();if(!title)return false;var result=runtimeStore.addVersion(row.id,{ownerId:row.ownerId,format:view.format,title:title,filename:sanitizeFilename(title,view.format),content:view.content});if(result.ok){persistRow(row);renderPanel(row);}return result.ok;}
  async function deleteActive(){var row=runtimeStore.get(activeId,ownerId());if(!row)return false;if(root.confirm&&!root.confirm('Delete this file? This cannot be undone.'))return false;if(typeof runtimeConfig.deleteArtifact==='function'&&row.ownerId!=='guest'){var remote=await runtimeConfig.deleteArtifact(row.id);if(!remote||!remote.ok)return false;}runtimeStore.delete(row.id,row.ownerId);closePanel();return true;}
  function bind(container){if(!container||container.__margCanvasBound)return;container.__margCanvasBound=true;container.addEventListener('click',function(event){var button=event.target&&event.target.closest&&event.target.closest('[data-marg-open-artifact]');if(button)openArtifact(button.getAttribute('data-marg-open-artifact'),button);});}
  function bindPanel(){var els=panelElements();if(!els.panel||els.panel.__margCanvasBound)return;els.panel.__margCanvasBound=true;Array.prototype.forEach.call(els.tabs||[],function(button){button.addEventListener('click',function(){showTab(button.getAttribute('data-marg-canvas-tab'));});});var map={'[data-marg-canvas-close]':closePanel,'[data-marg-canvas-download]':downloadActive,'[data-marg-canvas-copy]':copyActive,'[data-marg-canvas-rename]':renameActive,'[data-marg-canvas-delete]':deleteActive};Object.keys(map).forEach(function(selector){var node=els.panel.querySelector(selector);if(node)node.addEventListener('click',map[selector]);});}
  var api={FORMATS:FORMATS,TYPES:TYPES,MAX:MAX,MIME:MIME,generate:generate,reopen:reopen,equivalent:equivalent,validate:validate,neutralizeCell:neutralizeCell,sanitizeFilename:sanitizeFilename,parseResponse:parseResponse,previewText:previewText,previewHtml:previewHtml,cardHtml:cardHtml,createStore:createStore,persist:persist,shouldOfferContract:shouldOfferContract,promptContract:promptContract,createPanelController:createPanelController,verifyFormulas:verifyFormulas,configure:configure,prepareResponse:prepareResponse,bind:bind,bindPanel:bindPanel,openArtifact:openArtifact,closePanel:closePanel,downloadActive:downloadActive,copyActive:copyActive,renameActive:renameActive,deleteActive:deleteActive,getArtifact:function(id){return runtimeStore.get(id,ownerId());},_zipStore:zipStore,_unzipOwn:unzipOwn};
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('DOMContentLoaded',bindPanel);
  return api;
});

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
  var MAX={files:2,blocks:400,sourceChars:250000,tableRows:200,pages:40,sheets:5,rows:2000,columns:50,cells:20000,formulas:500,formulaWork:20000,bytes:10*1024*1024,versions:20,title:180,filename:120};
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
  function cleanXmlText(value,stats){
    var source=String(value==null?'':value).replace(/\r\n?/g,'\n'),out='';
    for(var i=0;i<source.length;i++){
      var code=source.charCodeAt(i),valid=code===9||code===10||code===13||code>=32&&code<=0xd7ff||code>=0xe000&&code<=0xfffd;
      if(code>=0xd800&&code<=0xdbff&&i+1<source.length){var low=source.charCodeAt(i+1);if(low>=0xdc00&&low<=0xdfff){out+=source.charAt(i)+source.charAt(++i);continue;}}
      if(valid&&!(code>=0xdc00&&code<=0xdfff))out+=source.charAt(i);else if(stats)stats.removed=(stats.removed||0)+1;
    }
    return out;
  }
  function sanitiseValue(value,stats){
    if(typeof value==='string')return cleanXmlText(value,stats);
    if(Array.isArray(value))return value.map(function(item){return sanitiseValue(item,stats);});
    if(value&&typeof value==='object'){var out={};Object.keys(value).forEach(function(key){out[cleanXmlText(key,stats)]=sanitiseValue(value[key],stats);});return out;}
    return value;
  }
  function xmlEscape(value){return cleanXmlText(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');}
  function xmlDecode(value){return String(value||'').replace(/&#x([0-9a-f]+);/gi,function(_m,n){return String.fromCodePoint(parseInt(n,16));}).replace(/&#(\d+);/g,function(_m,n){return String.fromCodePoint(Number(n));}).replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');}
  function strictXmlCheck(value){
    var source=String(value||''),clean=cleanXmlText(source),stack=[],at=0,match;
    if(clean!==source)return{ok:false,error:'illegal_xml_character'};
    if(/&(?!amp;|lt;|gt;|quot;|apos;|#\d+;|#x[0-9a-f]+;)/i.test(source))return{ok:false,error:'unescaped_ampersand'};
    var tags=/<(?:\?[^>]*\?|!--[\s\S]*?--|![^>]*|\/?[A-Za-z_][^>]*)>/g;
    while((match=tags.exec(source))){if(source.slice(at,match.index).indexOf('<')!==-1)return{ok:false,error:'invalid_tag'};at=tags.lastIndex;var tag=match[0];if(/^<\?|^<!/.test(tag))continue;var close=/^<\//.test(tag),self=/\/>$/.test(tag),name=(tag.match(/^<\/?\s*([^\s/>]+)/)||[])[1];if(!name)return{ok:false,error:'invalid_tag'};if(close){if(stack.pop()!==name)return{ok:false,error:'unbalanced_tag'};}else if(!self)stack.push(name);}
    if(source.slice(at).indexOf('<')!==-1||stack.length)return{ok:false,error:'unbalanced_tag'};
    return{ok:true};
  }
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
      if(content.blocks.length>MAX.blocks)return error('block_limit','The document has '+content.blocks.length+' blocks; the limit is '+MAX.blocks+' blocks.');
      var tableRows=0;
      for(var i=0;i<content.blocks.length;i++){
        var block=content.blocks[i];if(!block||['heading','paragraph','bullet','table'].indexOf(block.type)===-1)return error('invalid_block','The document contains an unsupported block.');
        if(block.type==='table'){if(!Array.isArray(block.rows)||block.rows.some(function(row){return!Array.isArray(row);}))return error('invalid_table','A table is not structured correctly.');tableRows+=block.rows.length;}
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
  function neutralizeCell(value){if(typeof value!=='string')return value;if(/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value))return value;return/^[=+\-@\t\r\n]/.test(value)?"'"+value:value;}
  function normaliseDocumentContent(content){
    if(typeOf(content)!=='document')return content;
    content.blocks=(content.blocks||[]).map(function(block){
      if(block.type==='table'){
        var columns=(block.rows||[]).reduce(function(max,row){return Math.max(max,row.length);},0);
        block.rows=(block.rows||[]).map(function(row){var padded=row.slice();while(padded.length<columns)padded.push('');return padded;});
      }else if(typeof block.text==='string'&&!block.text.trim())block.text='';
      return block;
    });
    return content;
  }
  function sanitizeFilename(value,format,stats){
    var ext=EXT[format]||'txt',raw=cleanXmlText(value||'file',stats).split(/[\\/]/).pop().replace(/\.[A-Za-z0-9]{1,8}$/,'');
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
  function docxParagraph(textValue,options){var opt=options||{},properties='',value=String(textValue||'');if(opt.heading)properties='<w:pPr><w:pStyle w:val="Heading'+opt.heading+'"/></w:pPr>';else if(opt.bullet){properties='<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr>';value='• '+value;}var run=opt.heading?'<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">':'<w:r><w:t xml:space="preserve">';return'<w:p>'+properties+run+xmlEscape(value)+'</w:t></w:r></w:p>';}
  function docxBytes(content,title){
    var body='';(content.blocks||[]).forEach(function(block){
      if(block.type==='table'){body+='<w:tbl>'+(block.rows||[]).map(function(row){return'<w:tr>'+row.map(function(cell){return'<w:tc>'+docxParagraph(cellValue(cell))+'</w:tc>';}).join('')+'</w:tr>';}).join('')+'</w:tbl>';return;}
      body+=docxParagraph(String(block.text||''),{heading:block.type==='heading'?Math.max(1,Math.min(6,Number(block.level)||1)):0,bullet:block.type==='bullet'});
    });
    return zipStore({
      '[Content_Types].xml':'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
      '_rels/.rels':'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
      'word/document.xml':'<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>'+body+'<w:sectPr/></w:body></w:document>',
      'docProps/core.xml':'<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"><dc:title xmlns:dc="http://purl.org/dc/elements/1.1/">'+xmlEscape(title)+'</dc:title></cp:coreProperties>'
    });
  }
  function xmlTextRuns(value){var out='',match,re=/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;while((match=re.exec(value)))out+=xmlDecode(match[1]);return out;}
  function parseDocx(files){var xml=text(files['word/document.xml']||new Uint8Array());if(!xml||!strictXmlCheck(xml).ok)throw new Error('invalid_document_xml');var body=(xml.match(/<w:body[^>]*>([\s\S]*?)<w:sectPr/)||[])[1];if(body==null)throw new Error('document_body_missing');var blocks=[],match,re=/<w:tbl\b[\s\S]*?<\/w:tbl>|<w:p\b[\s\S]*?<\/w:p>/g;while((match=re.exec(body))){var part=match[0];if(/^<w:tbl/.test(part)){var rows=[],rm,rr=/<w:tr\b[\s\S]*?<\/w:tr>/g;while((rm=rr.exec(part))){var row=[],cm,cr=/<w:tc\b[\s\S]*?<\/w:tc>/g;while((cm=cr.exec(rm[0])))row.push(xmlTextRuns(cm[0]));rows.push(row);}blocks.push({type:'table',rows:rows});}else{var value=xmlTextRuns(part),heading=(part.match(/<w:pStyle\s+w:val="Heading([1-6])"\s*\/>/)||[])[1];if(heading)blocks.push({type:'heading',level:Number(heading),text:value});else if(/<w:ind\s+w:left="720"\s+w:hanging="360"\s*\/>/.test(part))blocks.push({type:'bullet',text:value.replace(/^•\s*/,'')});else blocks.push({type:'paragraph',text:value});}}return{kind:'document',blocks:blocks,assumptions:[]};}
  function colName(index){var out='';for(var n=index+1;n;n=Math.floor((n-1)/26))out=String.fromCharCode(65+(n-1)%26)+out;return out;}
  function refPoint(ref){var m=/^([A-Z]+)(\d+)$/i.exec(ref||'');if(!m)return null;var c=0;for(var i=0;i<m[1].length;i++)c=c*26+m[1].toUpperCase().charCodeAt(i)-64;return{c:c-1,r:Number(m[2])-1};}
  function formulaTokens(source){var out=[],at=0,value=String(source||'').trim().replace(/^=/,'');while(at<value.length){var rest=value.slice(at),m;if(/^\s/.test(rest)){at++;continue;}if((m=/^(?:\d+(?:\.\d*)?|\.\d+)/.exec(rest))){out.push({type:'number',value:Number(m[0])});at+=m[0].length;continue;}if((m=/^[A-Z]{1,3}\d+/i.exec(rest))){out.push({type:'ref',value:m[0].toUpperCase()});at+=m[0].length;continue;}if((m=/^[A-Z]+/i.exec(rest))){out.push({type:'name',value:m[0].toUpperCase()});at+=m[0].length;continue;}if('+-*/(),:'.indexOf(rest.charAt(0))!==-1){out.push({type:rest.charAt(0),value:rest.charAt(0)});at++;continue;}throw new Error('unsupported_formula');}return{tokens:out,source:value.replace(/\s/g,'')};}
  function evaluateFormula(formula,rows,seen,budget){
    var scanned=formulaTokens(formula),tokens=scanned.tokens,at=0,active=seen||{},limits=budget||{work:0};
    function peek(type){return tokens[at]&&tokens[at].type===type;}
    function take(type){if(!peek(type))throw new Error('invalid_formula');return tokens[at++];}
    function refValue(ref){var p=refPoint(ref);if(!p||p.r<0||p.c<0)throw new Error('invalid_ref');limits.work+=1;if(limits.work>MAX.formulaWork)throw new Error('formula_work_limit');var key=p.r+':'+p.c;if(active[key])throw new Error('circular_ref');var cell=rows[p.r]&&rows[p.r][p.c];if(typeof cell==='number'&&isFinite(cell))return cell;if(cell&&typeof cell==='object'&&typeof cell.formula==='string'){var next=Object.assign({},active);next[key]=true;return evaluateFormula(cell.formula,rows,next,limits).value;}throw new Error('nonnumeric_ref');}
    function rangeValues(first,last){
      var a=refPoint(first),b=refPoint(last),values=[];if(!a||!b)throw new Error('invalid_range');
      var firstRow=Math.min(a.r,b.r),lastRow=Math.max(a.r,b.r),firstColumn=Math.min(a.c,b.c),lastColumn=Math.max(a.c,b.c),rowCount=lastRow-firstRow+1,columnCount=lastColumn-firstColumn+1;
      if(firstRow<0||firstColumn<0||rowCount>MAX.rows||columnCount>MAX.columns||rowCount*columnCount>MAX.cells)throw new Error('range_limit');
      lastRow=Math.min(lastRow,rows.length-1);
      limits.rangeRows=(limits.rangeRows||0)+Math.max(0,lastRow-firstRow+1);
      for(var r=firstRow;r<=lastRow;r++){
        var row=rows[r];if(!Array.isArray(row))continue;var presentLast=Math.min(lastColumn,row.length-1);
        for(var c=firstColumn;c<=presentLast;c++)try{values.push(refValue(colName(c)+(r+1)));}catch(e){if(e&&e.message==='formula_work_limit')throw e;}
      }
      return values;
    }
    function factor(){if(peek('+')){take('+');return factor();}if(peek('-')){take('-');return-factor();}if(peek('number'))return take('number').value;if(peek('ref'))return refValue(take('ref').value);if(peek('(')){take('(');var inner=expression();take(')');return inner;}if(peek('name')){var name=take('name').value;if(['SUM','AVERAGE','MIN','MAX','COUNT'].indexOf(name)===-1)throw new Error('unsupported_formula');take('(');var values=[];if(!peek(')')){while(true){if(peek('ref')&&tokens[at+1]&&tokens[at+1].type===':'){var first=take('ref').value;take(':');values=values.concat(rangeValues(first,take('ref').value));}else values.push(expression());if(!peek(','))break;take(',');}}take(')');if(name==='COUNT')return values.filter(function(item){return typeof item==='number'&&isFinite(item);}).length;if(!values.length)throw new Error('empty_formula');if(name==='SUM')return values.reduce(function(sum,item){return sum+item;},0);if(name==='AVERAGE')return values.reduce(function(sum,item){return sum+item;},0)/values.length;if(name==='MIN')return Math.min.apply(Math,values);return Math.max.apply(Math,values);}throw new Error('invalid_formula');}
    function term(){var value=factor();while(peek('*')||peek('/')){var op=tokens[at++].type,right=factor();value=op==='*'?value*right:value/right;}return value;}
    function expression(){var value=term();while(peek('+')||peek('-')){var op=tokens[at++].type,right=term();value=op==='+'?value+right:value-right;}return value;}
    var result=expression();if(at!==tokens.length||typeof result!=='number'||!isFinite(result))throw new Error('invalid_formula');return{ok:true,value:result,formula:scanned.source};
  }
  function safeSheetNames(sheets){var used={},changes=[];return sheets.map(function(sheet,index){var original=String(sheet.name||''),base=original.replace(/[\[\]:*?\/\\]/g,' ').replace(/\s+/g,' ').trim();if(!base||/^history$/i.test(base))base='Sheet'+(index+1);base=base.slice(0,31).trim()||('Sheet'+(index+1));var name=base,n=2;while(used[name.toLowerCase()]||/^history$/i.test(name)){var suffix=' ('+(n++)+')';name=base.slice(0,31-suffix.length).trim()+suffix;}used[name.toLowerCase()]=true;if(name!==original)changes.push(JSON.stringify(original)+' renamed to '+JSON.stringify(name));return name;});}
  function prepareWorkbook(content){
    var names=safeSheetNames(content.sheets||[]),issues=[],formulaCount=0,budget={work:0,rangeRows:0},formulaCapHit=false,workCapHit=false;
    var sheets=(content.sheets||[]).map(function(sheet,si){
      var rows=(sheet.rows||[]).map(function(row){return row.slice();});
      for(var r=0;r<rows.length;r++)for(var c=0;c<rows[r].length;c++){
        var cell=rows[r][c];if(!cell||typeof cell!=='object'||typeof cell.formula!=='string')continue;
        if(formulaCount>=MAX.formulas){formulaCapHit=true;rows[r][c]=cell.value==null?'':cell.value;continue;}
        formulaCount+=1;
        try{var calculated=evaluateFormula(cell.formula,rows,null,budget),cached=cell.value;if(typeof cached!=='number'||!isFinite(cached)||Math.abs(cached-calculated.value)>1e-9)issues.push('corrected: model said '+String(cached)+', computed '+String(calculated.value)+' for '+calculated.formula);rows[r][c]={formula:calculated.formula,value:calculated.value};}
        catch(e){if(e&&e.message==='formula_work_limit')workCapHit=true;issues.push('formula not allowed, value kept: '+cell.formula);rows[r][c]=cell.value==null?'':cell.value;}
      }
      return{name:names[si],rows:rows};
    });
    if(formulaCapHit)issues.push('500-formula evaluation cap reached; remaining formula values kept');
    if(workCapHit)issues.push('formula evaluation work cap reached at '+MAX.formulaWork+' existing cell references; remaining values kept');
    var summary=formulaCount+' formula(s) evaluated across '+Math.min(budget.work,MAX.formulaWork)+' existing cell reference(s) in '+budget.rangeRows+' present range row(s).';
    var renames=[];(content.sheets||[]).forEach(function(sheet,i){if(String(sheet.name||'')!==names[i])renames.push(JSON.stringify(String(sheet.name||''))+' renamed to '+JSON.stringify(names[i]));});
    return{content:{kind:'sheet',sheets:sheets,assumptions:Array.isArray(content.assumptions)?content.assumptions.slice():[]},formulaCheck:issues.length?{id:'formulas',label:'Workbook formulas evaluated',status:'fail',detail:summary+' '+issues.join('; ')}:hasFormulas(content)?{id:'formulas',label:'Workbook formulas evaluated',status:'pass',detail:summary+' Allowed formulas were recomputed and cached values matched.'}:null,sheetCheck:renames.length?{id:'sheet_names',label:'Excel sheet names normalised',status:'info',detail:renames.join('; ')}:null};
  }
  function hasFormulas(content){var found=false;(content.sheets||[]).forEach(function(sheet){(sheet.rows||[]).forEach(function(row){row.forEach(function(cell){if(cell&&typeof cell==='object'&&typeof cell.formula==='string')found=true;});});});return found;}
  function xlsxBytes(content){
    var files={'_rels/.rels':'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'},sheetRefs=[],rels=[],overrides=[];
    content.sheets.forEach(function(sheet,si){
      sheetRefs.push('<sheet name="'+xmlEscape(sheet.name)+'" sheetId="'+(si+1)+'" r:id="rId'+(si+1)+'"/>');rels.push('<Relationship Id="rId'+(si+1)+'" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet'+(si+1)+'.xml"/>');overrides.push('<Override PartName="/xl/worksheets/sheet'+(si+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
      var rows=(sheet.rows||[]).map(function(row,ri){var cells=row.map(function(value,ci){var ref=colName(ci)+(ri+1);if(value&&typeof value==='object'&&typeof value.formula==='string')return'<c r="'+ref+'"><f>'+xmlEscape(value.formula)+'</f><v>'+value.value+'</v></c>';if(typeof value==='number'&&isFinite(value))return'<c r="'+ref+'"><v>'+value+'</v></c>';return'<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xmlEscape(neutralizeCell(value==null?'':String(value)))+'</t></is></c>';}).join('');return'<row r="'+(ri+1)+'">'+cells+'</row>';}).join('');files['xl/worksheets/sheet'+(si+1)+'.xml']='<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>'+rows+'</sheetData></worksheet>';
    });
    files['xl/workbook.xml']='<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'+sheetRefs.join('')+'</sheets></workbook>';files['xl/_rels/workbook.xml.rels']='<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rels.join('')+'</Relationships>';files['[Content_Types].xml']='<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+overrides.join('')+'</Types>';return zipStore(files);
  }
  function parseXlsx(files){var workbook=text(files['xl/workbook.xml']||new Uint8Array());if(!workbook||!strictXmlCheck(workbook).ok)throw new Error('invalid_workbook_xml');var names=[],match,re=/<sheet\s+name="([^"]*)"[^>]*\/>/g;while((match=re.exec(workbook)))names.push(xmlDecode(match[1]));var sheets=names.map(function(name,si){var xml=text(files['xl/worksheets/sheet'+(si+1)+'.xml']||new Uint8Array());if(!xml||!strictXmlCheck(xml).ok)throw new Error('invalid_sheet_xml');var rows=[],rm,rr=/<row\b[^>]*>([\s\S]*?)<\/row>/g;while((rm=rr.exec(xml))){var row=[],cm,cr=/<c\b([^>]*)>([\s\S]*?)<\/c>/g;while((cm=cr.exec(rm[1]))){var attrs=cm[1],body=cm[2],inline=(body.match(/<t\b[^>]*>([\s\S]*?)<\/t>/)||[])[1],formula=(body.match(/<f>([\s\S]*?)<\/f>/)||[])[1],raw=(body.match(/<v>([\s\S]*?)<\/v>/)||[])[1],value;if(/\bt="inlineStr"/.test(attrs))value=xmlDecode(inline||'');else value=Number(xmlDecode(raw||'0'));if(formula!=null)value={formula:xmlDecode(formula),value:value};row.push(value);}rows.push(row);}return{name:name,rows:rows};});return{kind:'sheet',sheets:sheets,assumptions:[]};}
  var WINANSI_MAP={'‘':0x91,'’':0x92,'‚':0x82,'“':0x93,'”':0x94,'„':0x84,'–':0x96,'—':0x97,'…':0x85,'•':0x95,'€':0x80,'™':0x99};
  var WINANSI_REVERSE={0x91:'‘',0x92:'’',0x82:'‚',0x93:'“',0x94:'”',0x84:'„',0x96:'–',0x97:'—',0x85:'…',0x95:'•',0x80:'€',0x99:'™'};
  function winAnsiCode(character){var code=character.codePointAt(0);if(Object.prototype.hasOwnProperty.call(WINANSI_MAP,character))return WINANSI_MAP[character];if(code>=32&&code<=126||code>=160&&code<=255)return code;return null;}
  function unsupportedPdfCharacters(value){var seen={},out=[];Array.from(String(value||'')).forEach(function(character){if(winAnsiCode(character)==null&&!seen[character]){seen[character]=true;out.push(character+' (U+'+character.codePointAt(0).toString(16).toUpperCase().padStart(4,'0')+')');}});return out;}
  var HELVETICA_UPPER=[667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611],HELVETICA_LOWER=[556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500],BOLD_UPPER=[722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611],BOLD_LOWER=[556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500];
  var BASE_WIDTHS={' ':278,'!':278,'"':355,'#':556,'$':556,'%':889,'&':667,"'":191,'(':333,')':333,'*':389,'+':584,',':278,'-':333,'.':278,'/':278,':':278,';':278,'<':584,'=':584,'>':584,'?':556,'@':1015,'[':278,'\\':278,']':278,'^':469,'_':556,'`':333,'{':334,'|':260,'}':334,'~':584};
  function glyphWidth(character,bold){var code=character.codePointAt(0),set;if(code>=48&&code<=57)return bold?556:556;if(code>=65&&code<=90){set=bold?BOLD_UPPER:HELVETICA_UPPER;return set[code-65];}if(code>=97&&code<=122){set=bold?BOLD_LOWER:HELVETICA_LOWER;return set[code-97];}if(BASE_WIDTHS[character])return BASE_WIDTHS[character];if(character==='…'||character==='—'||character==='™')return 1000;if(character==='–'||character==='€')return 556;if(character==='•')return 350;if(/[À-ÖØ-Þ]/.test(character)){var upper='AAAAAAACEEEEIIIIDNOOOOOOUUUUY'.charAt(Math.max(0,'ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØÙÚÛÜÝ'.indexOf(character)));return glyphWidth(upper||'M',bold);}if(/[à-öø-ÿ]/.test(character)){var lower='aaaaaaaceeeeiiiidnoooooouuuuyy'.charAt(Math.max(0,'àáâãäåæçèéêëìíîïðñòóôõöøùúûüýÿ'.indexOf(character)));return glyphWidth(lower||'m',bold);}return 556;}
  function measuredWidth(value,size,bold){var units=0;Array.from(String(value||'')).forEach(function(character){units+=glyphWidth(character,bold);});return units*size/1000;}
  function wrapMeasured(value,width,size,bold){var paragraphs=String(value==null?'':value).replace(/\t/g,' ').split('\n'),out=[];paragraphs.forEach(function(paragraph){if(!paragraph){out.push('');return;}var words=paragraph.split(/\s+/),line='';words.forEach(function(word){var candidate=line?line+' '+word:word;if(measuredWidth(candidate,size,bold)<=width){line=candidate;return;}if(line){out.push(line);line='';}var piece='';Array.from(word).forEach(function(character){if(piece&&measuredWidth(piece+character,size,bold)>width){out.push(piece);piece=character;}else piece+=character;});line=piece;});if(line||!out.length)out.push(line);});return out;}
  var PDF_LEFT=50,PDF_RIGHT=562,PDF_TOP=742,PDF_BOTTOM=50;
  function layoutPdf(content,title){var pages=[[]],page=pages[0],y=PDF_TOP,clipped=false;function newPage(){if(pages.length>=MAX.pages)throw new Error('page_limit');page=[];pages.push(page);y=PDF_TOP;}function need(height){if(y-height<PDF_BOTTOM)newPage();}function add(value,opt){var options=opt||{},size=options.size||11,bold=!!options.bold,x=options.x==null?PDF_LEFT:options.x,maxWidth=options.maxWidth==null?PDF_RIGHT-x:options.maxWidth,lineHeight=options.lineHeight||Math.ceil(size*1.35);need(lineHeight);var width=measuredWidth(value,size,bold);if(width>maxWidth+0.01)clipped=true;page.push({text:String(value),font:bold?'F2':'F1',size:size,x:x,y:y,width:width,maxWidth:maxWidth});y-=lineHeight;}function gap(value){y-=value;if(y<PDF_BOTTOM)y=PDF_BOTTOM;}
    add(title,{size:18,bold:true,lineHeight:24});gap(10);
    (content.blocks||[]).forEach(function(block,index){
      if(block.type==='heading'){var size=Math.max(12,17-(Math.max(1,Math.min(6,Number(block.level)||1))-1)),height=Math.ceil(size*1.35);if(y-height-15<PDF_BOTTOM)newPage();wrapMeasured(block.text,PDF_RIGHT-PDF_LEFT,size,true).forEach(function(line){add(line,{size:size,bold:true,lineHeight:height});});gap(5);return;}
      if(block.type==='bullet'){var bulletWidth=16,lines=wrapMeasured(block.text,PDF_RIGHT-PDF_LEFT-bulletWidth,11,false);lines.forEach(function(line,i){add((i?'':'• ')+line,{x:i?PDF_LEFT+bulletWidth:PDF_LEFT,maxWidth:i?PDF_RIGHT-PDF_LEFT-bulletWidth:PDF_RIGHT-PDF_LEFT,size:11});});gap(4);return;}
      if(block.type==='table'){var rows=block.rows||[],columns=rows.reduce(function(max,row){return Math.max(max,row.length);},0);if(!columns)return;var desired=[];for(var c=0;c<columns;c++){var widest=40;rows.forEach(function(row){widest=Math.max(widest,measuredWidth(cellValue(row[c]),10,false)+10);});desired[c]=widest;}var total=desired.reduce(function(sum,width){return sum+width;},0),available=PDF_RIGHT-PDF_LEFT,widths=desired.map(function(width){return total>available?width*available/total:width;});if(total<available){var spare=(available-total)/columns;widths=widths.map(function(width){return width+spare;});}rows.forEach(function(row,ri){var wrapped=row.map(function(cell,ci){return wrapMeasured(cellValue(cell),Math.max(20,widths[ci]-8),10,ri===0);}),count=wrapped.reduce(function(max,lines){return Math.max(max,lines.length);},1),height=count*14+4;need(height);var rowY=y;for(var ci=0,x=PDF_LEFT;ci<columns;x+=widths[ci],ci++)for(var li=0;li<wrapped[ci].length;li++){var value=wrapped[ci][li],width=measuredWidth(value,10,ri===0);if(width>widths[ci]-8+0.01)clipped=true;page.push({text:value,font:ri===0?'F2':'F1',size:10,x:x+4,y:rowY-li*14,width:width,maxWidth:widths[ci]-8});}y-=height;});gap(7);return;}
      wrapMeasured(block.text,PDF_RIGHT-PDF_LEFT,11,false).forEach(function(line){add(line,{size:11});});gap(index===(content.blocks||[]).length-1?0:6);
    });return{pages:pages,clipped:clipped};}
  function pdfLiteral(value){var out='';Array.from(String(value||'')).forEach(function(character){var code=winAnsiCode(character);if(code==null)throw new Error('pdf_character');var c=String.fromCharCode(code);out+=c==='\\'||c==='('||c===')'?'\\'+c:c;});return out;}
  function binaryBytes(value){var out=new Uint8Array(value.length);for(var i=0;i<value.length;i++)out[i]=value.charCodeAt(i)&255;return out;}
  function pdfBytes(content,title){var layout=layoutPdf(content,title),objects=[],pageIds=[],next=5;layout.pages.forEach(function(){pageIds.push(next);next+=2;});objects[1]='<< /Type /Catalog /Pages 2 0 R >>';objects[2]='<< /Type /Pages /Kids ['+pageIds.map(function(id){return id+' 0 R';}).join(' ')+'] /Count '+layout.pages.length+' >>';objects[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';objects[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';layout.pages.forEach(function(lines,pi){var pid=pageIds[pi],cid=pid+1,stream=lines.map(function(line){return'BT /'+line.font+' '+line.size+' Tf 1 0 0 1 '+line.x.toFixed(2)+' '+line.y.toFixed(2)+' Tm ('+pdfLiteral(line.text)+') Tj ET %MW '+line.maxWidth.toFixed(2);}).join('\n');objects[pid]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+cid+' 0 R >>';objects[cid]='<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream';});var source='%PDF-1.4\n%\xE2\xE3\xCF\xD3\n',offsets=[0];for(var n=1;n<objects.length;n++){offsets[n]=source.length;source+=n+' 0 obj\n'+objects[n]+'\nendobj\n';}var xref=source.length;source+='xref\n0 '+objects.length+'\n0000000000 65535 f \n';for(var o=1;o<objects.length;o++)source+=String(offsets[o]).padStart(10,'0')+' 00000 n \n';source+='trailer << /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';return{bytes:binaryBytes(source),pages:layout.pages.length,clipped:layout.clipped};}
  function decodePdfLiteral(value){var chars=[],escaped=false;for(var i=0;i<value.length;i++){var code=value.charCodeAt(i)&255;if(escaped){chars.push(code);escaped=false;}else if(code===92)escaped=true;else chars.push(code);}return chars.map(function(code){return WINANSI_REVERSE[code]||String.fromCharCode(code);}).join('');}
  function inspectPdf(bytes){try{var source=BufferLikeLatin1(bytes);if(source.indexOf('%PDF-')!==0||!/%%EOF\s*$/.test(source)||!/\/Encoding \/WinAnsiEncoding/.test(source))throw new Error('invalid_pdf');var pages=[],lines=[],stream,re=/stream\n([\s\S]*?)\nendstream/g,page=0;while((stream=re.exec(source))){page++;var line,lr=/BT \/(F[12]) ([\d.]+) Tf 1 0 0 1 ([\d.]+) ([\d.]+) Tm \(((?:\\.|[^\\)])*)\) Tj ET %MW ([\d.]+)/g,pageLines=[];while((line=lr.exec(stream[1]))){var value=decodePdfLiteral(line[5]),size=Number(line[2]),bold=line[1]==='F2',item={page:page,font:line[1],size:size,x:Number(line[3]),y:Number(line[4]),text:value,width:measuredWidth(value,size,bold),maxWidth:Number(line[6])};pageLines.push(item);lines.push(item);}pages.push(pageLines);}if(!lines.length)throw new Error('content_stream_missing');return{ok:true,pages:pages.length,lines:lines,text:lines.map(function(line){return line.text;}).join('\n')};}catch(e){return{ok:false,error:String(e&&e.message||e),pages:0,lines:[],text:''};}}
  function BufferLikeLatin1(bytes){var out='';for(var i=0;i<bytes.length;i++)out+=String.fromCharCode(bytes[i]);return out;}
  function generate(input){
    input=input||{};var format=String(input.format||'').toLowerCase();if(FORMATS.indexOf(format)===-1)return error('unsupported_format','That file format is not supported.');
    var rawValid=validate(input.content,format);if(!rawValid.ok)return rawValid;var sanitation={removed:0},title=cleanXmlText(input.title||'',sanitation).trim().slice(0,MAX.title),content=normaliseDocumentContent(sanitiseValue(input.content,sanitation));if(!title)return error('empty_title','The file needs a title.');
    var valid=validate(content,format);if(!valid.ok)return valid;var unsupported=format==='pdf'?unsupportedPdfCharacters(title+' '+JSON.stringify(content)):[];if(unsupported.length)return error('pdf_unicode_unsupported','PDF cannot encode '+unsupported.slice(0,8).join(', ')+(unsupported.length>8?' and '+(unsupported.length-8)+' more':'')+'. Choose DOCX to preserve these characters.');
    var bytes,pdfMeta=null,workbook=null;if(format==='xlsx'){workbook=prepareWorkbook(content);content=workbook.content;}
    try{
      if(format==='txt')bytes=utf8(documentText(content,false));
      else if(format==='md')bytes=utf8(documentText(content,true));
      else if(format==='json')bytes=utf8(JSON.stringify(content,null,2));
      else if(format==='csv')bytes=utf8(csvText(content));
      else if(format==='docx')bytes=docxBytes(content,title);
      else if(format==='xlsx')bytes=xlsxBytes(content);
      else{pdfMeta=pdfBytes(content,title);bytes=pdfMeta.bytes;}
    }catch(_e){return _e&&_e.message==='page_limit'?error('page_limit','The PDF exceeds the '+MAX.pages+'-page limit.'):error('generation_failed','The file could not be generated.');}
    if(bytes.length>MAX.bytes)return error('byte_limit','The generated file exceeds the 10 MiB limit.');
    var filename=sanitizeFilename(input.filename||title,format,sanitation),checked=verifyBytes(format,bytes,content),verification=checked.list.slice();
    verification.push({id:'content',label:'Required content present',status:title&&valid.ok?'pass':'fail',detail:'Title and required structure were checked.'});
    if(workbook&&workbook.formulaCheck)verification.push(workbook.formulaCheck);if(workbook&&workbook.sheetCheck)verification.push(workbook.sheetCheck);if(sanitation.removed)verification.push({id:'sanitised',label:'Unsupported control characters removed',status:'info',detail:sanitation.removed+' invalid XML/control character(s) were removed and line endings were normalised.'});
    var links=extractLinks(content);if(links.length)verification.push({id:'links',label:'Links listed (not live-checked)',status:'info',detail:links.join(', ')});
    return{ok:true,format:format,type:valid.type,title:title,filename:filename,mimeType:MIME[format],bytes:bytes,content:clone(content),verification:verification,assumptions:Array.isArray(content.assumptions)?content.assumptions.map(String):[]};
  }
  function reopen(format,bytes){
    try{
      if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
      if(format==='json')return{ok:true,content:JSON.parse(text(bytes))};
      if(format==='csv')return{ok:true,content:parseCsv(text(bytes))};
      if(format==='txt'||format==='md')return{ok:true,content:{kind:'text',text:text(bytes),format:format}};
      if(format==='docx'||format==='xlsx'){var files=unzipOwn(bytes);return{ok:true,content:format==='docx'?parseDocx(files):parseXlsx(files)};}
      if(format==='pdf'){var inspected=inspectPdf(bytes);if(!inspected.ok)throw new Error(inspected.error);return{ok:true,content:{kind:'pdf',text:inspected.text,lines:inspected.lines,assumptions:[]}};}
    }catch(e){return{ok:false,error:String(e&&e.message||e)};}return{ok:false,error:'unsupported_format'};
  }
  function csvCanonical(content){return(content.sheets&&content.sheets[0]&&content.sheets[0].rows||[]).map(function(row){return row.map(function(v){return String(neutralizeCell(cellValue(v)));});});}
  function documentCanonical(content){return(content&&content.blocks||[]).map(function(block){if(block.type==='table')return{type:'table',rows:(block.rows||[]).map(function(row){return row.map(cellValue);})};if(block.type==='heading')return{type:'heading',level:Math.max(1,Math.min(6,Number(block.level)||1)),text:String(block.text||'')};return{type:block.type,text:String(block.text||'')};});}
  function sheetCanonical(content){return(content&&content.sheets||[]).map(function(sheet){return{name:String(sheet.name||''),rows:(sheet.rows||[]).map(function(row){return row.map(function(cell){if(cell&&typeof cell==='object'&&typeof cell.formula==='string')return{formula:String(cell.formula),value:Number(cell.value)};return typeof cell==='string'?neutralizeCell(cell):cell;});})};});}
  function equivalent(format,a,b){
    if(format==='txt')return String(a&&a.text||'')===documentText(b,false);
    if(format==='md')return String(a&&a.text||'')===documentText(b,true);
    if(format==='csv')return JSON.stringify(csvCanonical(a))===JSON.stringify(csvCanonical(b));
    if(format==='docx')return JSON.stringify(documentCanonical(a))===JSON.stringify(documentCanonical(b));
    if(format==='xlsx')return JSON.stringify(sheetCanonical(a))===JSON.stringify(sheetCanonical(b));
    if(format==='pdf'){var actual=String(a&&a.text||'').replace(/\s+/g,''),expected=documentText(b,false).replace(/\s+/g,'');return expected.length===0||actual.indexOf(expected)!==-1;}
    return JSON.stringify(a)===JSON.stringify(b);
  }
  function verifyFormulas(content){if(typeOf(content)!=='sheet')return null;return prepareWorkbook(sanitiseValue(content,{removed:0})).formulaCheck;}
  function xmlPackageCheck(files){var names=Object.keys(files).filter(function(name){return /(?:\.xml|\.rels)$/i.test(name);}),failures=[];names.forEach(function(name){var result=strictXmlCheck(text(files[name]));if(!result.ok)failures.push(name+': '+result.error);});return{id:'xml',label:'Package XML parsed and balanced',status:failures.length?'fail':'pass',detail:failures.length?failures.join('; '):names.length+' XML part(s) passed legal-character, entity, and balanced-tag checks.'};}
  function verifyBytes(format,bytes,content){var list=[],result={list:list},reopened=reopen(format,bytes),same=reopened.ok&&equivalent(format,reopened.content,content);result.reopen={id:'reopen',label:format==='pdf'?'Visible PDF content streams parsed':format==='docx'?'DOCX document.xml parsed':format==='xlsx'?'XLSX workbook and sheet XML parsed':'Generated bytes parsed',status:same?'pass':'fail',detail:same?'The visible/generated document content matched the structured source.':reopened.ok?'Parsed bytes did not match the structured source.':'Generated bytes could not be parsed: '+String(reopened.error||'unknown error')};list.push(result.reopen);if(format==='docx'||format==='xlsx'){try{result.xml=xmlPackageCheck(unzipOwn(bytes));}catch(e){result.xml={id:'xml',label:'Package XML parsed and balanced',status:'fail',detail:String(e&&e.message||e)};}list.push(result.xml);result.package={id:'package',label:format.toUpperCase()+' package entries checked',status:reopened.ok?'pass':'fail',detail:reopened.ok?'Required package entries were present.':'Required package entries were missing or unreadable.'};list.push(result.package);}if(format==='pdf'){var inspected=inspectPdf(bytes),bad=inspected.ok?inspected.lines.filter(function(line){return line.x<PDF_LEFT-0.01||line.y<PDF_BOTTOM-0.01||line.y>PDF_TOP+0.01||line.width>line.maxWidth+0.01||line.x+line.width>PDF_RIGHT+0.01;}):[];result.layout={id:'layout',label:'PDF page geometry measured from content streams',status:inspected.ok&&!bad.length?'pass':'fail',detail:inspected.ok?inspected.pages+' page(s); '+(bad.length?bad.length+' line(s) exceeded the declared margins.':'every rendered line fit its measured margin.'):'PDF content streams could not be measured.'};list.push(result.layout);}return result;}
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
  var api={FORMATS:FORMATS,TYPES:TYPES,MAX:MAX,MIME:MIME,generate:generate,reopen:reopen,equivalent:equivalent,validate:validate,neutralizeCell:neutralizeCell,sanitizeFilename:sanitizeFilename,parseResponse:parseResponse,previewText:previewText,previewHtml:previewHtml,cardHtml:cardHtml,createStore:createStore,persist:persist,shouldOfferContract:shouldOfferContract,promptContract:promptContract,createPanelController:createPanelController,verifyFormulas:verifyFormulas,configure:configure,prepareResponse:prepareResponse,bind:bind,bindPanel:bindPanel,openArtifact:openArtifact,closePanel:closePanel,downloadActive:downloadActive,copyActive:copyActive,renameActive:renameActive,deleteActive:deleteActive,getArtifact:function(id){return runtimeStore.get(id,ownerId());},_zipStore:zipStore,_unzipOwn:unzipOwn,_strictXmlCheck:strictXmlCheck,_inspectPdf:inspectPdf,_verifyBytes:verifyBytes,_measurePdfText:measuredWidth};
  if(typeof document!=='undefined'&&document.addEventListener)document.addEventListener('DOMContentLoaded',bindPanel);
  return api;
});

import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const Canvas = require('./marg-canvas.js');
let assertions = 0;
let failures = 0;

function check(value, message) {
  assertions += 1;
  assert.ok(value, message);
}

function test(name, fn) {
  try {
    fn();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}: ${error.message}`);
  }
}

function doc(blocks) {
  return { kind: 'document', blocks, assumptions: [] };
}

function zipXml(bytes) {
  const files = Canvas._unzipOwn(bytes);
  return Object.fromEntries(Object.entries(files)
    .filter(([name]) => /(?:\.xml|\.rels)$/i.test(name))
    .map(([name, value]) => [name, Buffer.from(value).toString('utf8')]));
}

function worksheetXml(made) {
  return Buffer.from(Canvas._unzipOwn(made.bytes)['xl/worksheets/sheet1.xml']).toString('utf8');
}

test('PDF uses measured, positioned, externally readable content streams', () => {
  const content = doc([
    { type: 'heading', level: 1, text: 'Study plan — week 1' },
    { type: 'paragraph', text: 'Don’t skip “wide” WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW…' },
    { type: 'bullet', text: 'Practice 20 questions' },
    { type: 'table', rows: [['Topic', 'Hours'], ['Geometry', 2], ['Reading', 3]] }
  ]);
  const made = Canvas.generate({ format: 'pdf', title: 'Plan', filename: 'plan.pdf', content });
  check(made.ok, 'ordinary WinAnsi typography must generate');
  const source = Buffer.from(made.bytes).toString('latin1');
  assert.equal((source.match(/\/Encoding \/WinAnsiEncoding/g) || []).length, 2, 'both PDF fonts must declare WinAnsi encoding'); assertions += 1;
  check(!/%MARG_CONTENT/.test(source), 'PDF verification must not rely on an embedded content copy');
  const inspected = Canvas._inspectPdf(made.bytes);
  check(inspected.ok, 'the actual PDF content streams must parse');
  check(new Set(inspected.lines.map((line) => `${line.page}:${line.y}`)).size > 3, 'visible lines need distinct y positions');
  check(inspected.lines.every((line) => line.width <= line.maxWidth + 0.01), 'every measured line must fit the usable width');
  check(inspected.lines.every((line) => !/[\t\x00-\x08\x0b\x0c\x0e-\x1f]/.test(line.text)), 'PDF streams must contain no tabs or control text');
  for (const expected of ['Study plan — week 1', 'Don’t skip “wide”', 'Practice 20 questions', 'Topic', 'Geometry', 'Reading']) {
    check(inspected.text.includes(expected), `actual stream text must include ${expected}`);
  }
  check(made.verification.some((row) => row.id === 'layout' && row.status === 'pass'), 'measured layout check must pass');
  check(!made.verification.some((row) => ['xml', 'package', 'formulas', 'sheet_names'].includes(row.id)), 'PDF must not print checks that did not run');
});

test('PDF WinAnsi mapping is exact and unsupported characters are named', () => {
  const typography = '‘single’ “double” „low“ – — … • € ™';
  const made = Canvas.generate({ format: 'pdf', title: 'Typography', content: doc([{ type: 'paragraph', text: typography }]) });
  check(made.ok, 'mapped typography must be accepted');
  const bytes = Buffer.from(made.bytes);
  for (const byte of [0x91, 0x92, 0x93, 0x94, 0x84, 0x96, 0x97, 0x85, 0x95, 0x80, 0x99]) {
    check(bytes.includes(byte), `WinAnsi byte 0x${byte.toString(16)} must occur`);
  }
  const refused = Canvas.generate({ format: 'pdf', title: 'Budget', content: doc([{ type: 'paragraph', text: '₹5,000 😀' }]) });
  assert.equal(refused.ok, false); assertions += 1;
  assert.equal(refused.code, 'pdf_unicode_unsupported'); assertions += 1;
  assert.match(refused.message, /₹ \(U\+20B9\)/); assertions += 1;
  assert.match(refused.message, /😀 \(U\+1F600\)/); assertions += 1;
  assert.match(refused.message, /DOCX/); assertions += 1;
});

test('DOCX and XLSX contain only strict XML 1.0 text', () => {
  const badText = 'line\r\ncontrol\u0001\u000b end \ud800';
  const docx = Canvas.generate({ format: 'docx', title: `Title\u0001`, filename: `bad\u000b.docx`, content: doc([{ type: 'paragraph', text: badText }]) });
  const xlsx = Canvas.generate({ format: 'xlsx', title: 'Sheet', content: { kind: 'sheet', sheets: [{ name: `Bad\u0001/Name`, rows: [[badText, 1]] }] } });
  check(docx.ok && xlsx.ok, 'sanitised Office files must generate');
  for (const made of [docx, xlsx]) {
    const parts = zipXml(made.bytes);
    check(Object.keys(parts).length > 0, 'package must contain XML parts');
    for (const [name, xml] of Object.entries(parts)) {
      const result = Canvas._strictXmlCheck(xml);
      check(result.ok, `${name} must be strict well-formed XML`);
    }
    check(made.verification.some((row) => row.id === 'xml' && row.status === 'pass'), 'XML check must be reported only after it runs');
    check(made.verification.some((row) => row.id === 'sanitised' && /removed/i.test(row.detail)), 'removed XML characters must be disclosed');
    check(!made.verification.some((row) => row.id === 'layout'), 'Office files must not claim a PDF layout check');
  }
});

test('CSV and XLSX neutralise dangerous strings without changing numbers', () => {
  const rows = [[-5, -3.5, '-5', '+3.2', '=1+1', '@x', '+cmd', '-cmd', '\tcmd', '\rcmd']];
  const content = { kind: 'sheet', sheets: [{ name: 'Values', rows }] };
  const csv = Canvas.generate({ format: 'csv', title: 'Values', content });
  const csvText = Buffer.from(csv.bytes).toString('utf8');
  assert.equal(csvText, "-5,-3.5,-5,+3.2,'=1+1,'@x,'+cmd,'-cmd,'\tcmd,\"'\ncmd\""); assertions += 1;
  const xlsx = Canvas.generate({ format: 'xlsx', title: 'Values', content });
  const xml = worksheetXml(xlsx);
  check(/<c r="A1"><v>-5<\/v><\/c>/.test(xml), 'negative numeric value must remain numeric');
  check(/<c r="B1"><v>-3\.5<\/v><\/c>/.test(xml), 'negative decimal must remain numeric');
  check(/<t xml:space="preserve">-5<\/t>/.test(xml), 'plain numeric string -5 must remain unchanged');
  check(/<t xml:space="preserve">\+3\.2<\/t>/.test(xml), 'plain numeric string +3.2 must remain unchanged');
  for (const value of ["&apos;=1+1", "&apos;@x", "&apos;+cmd", "&apos;-cmd"]) check(xml.includes(value), `${value} must be neutralised in XLSX`);
});

test('XLSX formula allowlist recomputes values and keeps unsafe formulas static', () => {
  const content = { kind: 'sheet', sheets: [{ name: 'Calc', rows: [
    [2, 4, 8],
    [
      { formula: 'SUM(A1:C1)', value: 999 },
      { formula: 'AVERAGE(A1:C1)', value: 'wrong' },
      { formula: 'MIN(A1:C1)', value: 2 },
      { formula: 'MAX(A1:C1)', value: 8 },
      { formula: 'COUNT(A1:C1)', value: 3 },
      { formula: 'A1+B1*2', value: 10 }
    ],
    [
      { formula: 'HYPERLINK("https://evil.example","Click")', value: 'Click' },
      { formula: 'WEBSERVICE("https://evil.example")', value: 'No' },
      { formula: 'INDIRECT("A1")', value: 2 }
    ]
  ] }] };
  const made = Canvas.generate({ format: 'xlsx', title: 'Calc', content });
  check(made.ok, 'workbook should be created with unsafe formulas demoted');
  const xml = worksheetXml(made);
  for (const unsafe of ['HYPERLINK', 'WEBSERVICE', 'INDIRECT']) check(!xml.includes(`<f>${unsafe}`), `${unsafe} must not remain live`);
  for (const safe of ['SUM(A1:C1)', 'AVERAGE(A1:C1)', 'MIN(A1:C1)', 'MAX(A1:C1)', 'COUNT(A1:C1)', 'A1+B1*2']) check(xml.includes(`<f>${safe}</f>`), `${safe} must remain as an allowed formula`);
  for (const computed of ['<v>14</v>', '<v>4.666666666666667</v>', '<v>2</v>', '<v>8</v>', '<v>3</v>', '<v>10</v>']) check(xml.includes(computed), `${computed} must be recomputed into the file`);
  const formulaCheck = made.verification.find((row) => row.id === 'formulas');
  check(formulaCheck && /formula not allowed, value kept/i.test(formulaCheck.detail), 'unsafe formula demotion must be disclosed');
  check(formulaCheck && /corrected: model said 999, computed 14/i.test(formulaCheck.detail), 'wrong cached number must be disclosed and corrected');
  check(formulaCheck && /model said wrong/i.test(formulaCheck.detail), 'text cached value must be flagged');
});

test('XLSX sheet names are valid, unique and disclosed', () => {
  const names = ['Q1/Q2: [plan]', 'Q1/Q2: [plan]', '', 'History', 'x'.repeat(40)];
  const made = Canvas.generate({ format: 'xlsx', title: 'Names', content: { kind: 'sheet', sheets: names.map((name) => ({ name, rows: [[1]] })) } });
  const files = Canvas._unzipOwn(made.bytes);
  const workbook = Buffer.from(files['xl/workbook.xml']).toString('utf8');
  const actual = [...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(actual.length, 5); assertions += 1;
  check(actual.every((name) => name.length >= 1 && name.length <= 31 && !/[\[\]:*?/\\]/.test(name) && name.toLowerCase() !== 'history'), 'all names must satisfy Excel rules');
  assert.equal(new Set(actual.map((name) => name.toLowerCase())).size, actual.length); assertions += 1;
  check(made.verification.some((row) => row.id === 'sheet_names' && /renamed/i.test(row.detail)), 'sheet renames must be disclosed');
});

test('reopen verification reads actual document parts and broken bytes fail matching checks', () => {
  const content = doc([{ type: 'heading', level: 1, text: 'Plan' }, { type: 'paragraph', text: 'Actual content' }]);
  for (const format of ['pdf', 'docx']) {
    const made = Canvas.generate({ format, title: 'Plan', content });
    check(!Buffer.from(made.bytes).includes(Buffer.from(format === 'pdf' ? '%MARG_CONTENT' : 'marg/content.json')), `${format} must not carry a hidden verification copy`);
    const reopened = Canvas.reopen(format, made.bytes);
    check(reopened.ok && Canvas.equivalent(format, reopened.content, content), `${format} must reopen actual visible content`);
  }
  const sheet = { kind: 'sheet', sheets: [{ name: 'Data', rows: [['A', 1], ['B', 2]] }] };
  const xlsx = Canvas.generate({ format: 'xlsx', title: 'Data', content: sheet });
  check(!Buffer.from(xlsx.bytes).includes(Buffer.from('marg/content.json')), 'XLSX must not carry a hidden verification copy');
  check(Canvas.equivalent('xlsx', Canvas.reopen('xlsx', xlsx.bytes).content, sheet), 'XLSX must reopen workbook and worksheet XML');

  const pdf = Canvas.generate({ format: 'pdf', title: 'Plan', content });
  const source = Buffer.from(pdf.bytes).toString('latin1').replace(' 50.00 742.00 Tm', ' 600.0 742.00 Tm');
  const brokenPdf = Uint8Array.from(source, (character) => character.charCodeAt(0));
  const pdfCheck = Canvas._verifyBytes('pdf', brokenPdf, content);
  check(pdfCheck.layout && pdfCheck.layout.status === 'fail', 'out-of-margin PDF text must fail layout verification');

  for (const format of ['docx', 'xlsx']) {
    const made = Canvas.generate({ format, title: 'Broken', content: format === 'docx' ? content : sheet });
    const files = Canvas._unzipOwn(made.bytes);
    const target = format === 'docx' ? 'word/document.xml' : 'xl/worksheets/sheet1.xml';
    files[target] = Buffer.from(files[target]).toString('utf8').replace(/<\/[^>]+>/, '');
    const broken = Canvas._zipStore(files);
    const checked = Canvas._verifyBytes(format, broken, format === 'docx' ? content : sheet);
    check(checked.xml && checked.xml.status === 'fail', `broken ${format} XML must fail XML verification`);
  }

  const docx = Canvas.generate({ format: 'docx', title: 'Plan', content });
  const changedFiles = Canvas._unzipOwn(docx.bytes);
  changedFiles['word/document.xml'] = Buffer.from(changedFiles['word/document.xml']).toString('utf8').replace('Actual content', 'Altered content');
  const changedCheck = Canvas._verifyBytes('docx', Canvas._zipStore(changedFiles), content);
  check(changedCheck.reopen.status === 'fail', 'a valid package with changed visible content must fail reopen comparison');
});

if (failures) {
  console.error(`MARG_STANDALONE_RESULT ${JSON.stringify({version:1,status:'failed',assertionCount:assertions,failedAssertions:failures,skippedAssertions:0})}`);
  assert.fail(`${failures} Canvas byte-integrity group(s) failed`);
}
console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({version:1,status:'passed',assertionCount:assertions,failedAssertions:0,skippedAssertions:0})}`);

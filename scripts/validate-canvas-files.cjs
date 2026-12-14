#!/usr/bin/env node
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const Canvas = require('../marg-canvas.js');

const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.join(os.tmpdir(), 'marg-canvas-validation-'));
const reviewPng = path.join(root, 'reviews', 'canvas-sample-pdf-page1.png');
let failed = false;

function has(command) {
  return spawnSync('/usr/bin/env', ['sh', '-c', `command -v ${command}`], { encoding: 'utf8' }).status === 0;
}

function run(command, args, label, fullOutput) {
  if (!has(command)) {
    console.log(`SKIPPED: ${command} (${label})`);
    return null;
  }
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
  if (result.status !== 0) {
    failed = true;
    console.log(`FAIL ${label}: ${String(result.stderr || result.stdout).trim()}`);
  } else {
    const outputText = String(result.stdout || '').trim();
    console.log(`PASS ${label}${outputText ? `: ${fullOutput ? outputText : outputText.split('\n')[0]}` : ''}`);
  }
  return result;
}

function write(name, input) {
  const result = Canvas.generate(input);
  if (!result.ok) {
    failed = true;
    console.log(`FAIL generate ${name}: ${result.code} ${result.message}`);
    return null;
  }
  const target = path.join(output, name);
  fs.writeFileSync(target, Buffer.from(result.bytes));
  console.log(`PASS generate ${name}: ${result.bytes.length} bytes; checks=${result.verification.map((row) => `${row.id}:${row.status}`).join(',')}`);
  for (const required of ['reopen', ...(input.format === 'pdf' ? ['layout'] : []), ...(['docx', 'xlsx'].includes(input.format) ? ['xml', 'package'] : [])]) {
    const check = result.verification.find((row) => row.id === required);
    if (!check || check.status !== 'pass') {
      failed = true;
      console.log(`FAIL required check ${name}: ${required} was ${check ? check.status : 'not run'}`);
    }
  }
  return target;
}

const typography = {
  kind: 'document',
  blocks: [
    { type: 'heading', level: 1, text: 'A measured plan — not a smear' },
    { type: 'paragraph', text: 'Don’t skip “review”; measure wide text WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW…' },
    { type: 'bullet', text: 'A hanging-indent bullet with €20 and trademark ™ typography.' },
    { type: 'table', rows: [['Work item', 'Owner', 'Hours'], ['Research', 'Mira', 12], ['Build', 'Aman', 18]] },
    ...Array.from({ length: 65 }, (_, index) => ({ type: 'paragraph', text: `Measured multi-page line ${index + 1}: content remains inside the real page margins.` }))
  ],
  assumptions: []
};
const controlDocument = { kind: 'document', blocks: [{ type: 'heading', level: 1, text: 'Clean document' }, { type: 'paragraph', text: 'Removed controls:\u0001\u000b and lone surrogate \ud800; line\r\nbreak.' }], assumptions: [] };
const workbook = { kind: 'sheet', sheets: [
  { name: 'Q1/Q2: [plan]', rows: [[-5, '-5', '=1+1', '@x'], [2, 4, { formula: 'AVERAGE(A2:B2)', value: 99 }, { formula: 'HYPERLINK("https://example.invalid","x")', value: 'kept' }], ['control\u0001', '+3.2', '+cmd', '-cmd']] },
  { name: 'Q1/Q2: [plan]', rows: [['unique name', 1]] }
], assumptions: [] };

const files = {};
for (const format of ['pdf', 'docx', 'txt', 'md', 'json']) files[format] = write(`canvas-sample.${format}`, { format, title: 'MARG Canvas sample', filename: `canvas-sample.${format}`, content: format === 'docx' ? controlDocument : typography });
for (const format of ['xlsx', 'csv']) files[format] = write(`canvas-sample.${format}`, { format, title: 'MARG Canvas sheet', filename: `canvas-sample.${format}`, content: workbook });

if (files.pdf) {
  run('pdfinfo', [files.pdf], 'pdfinfo canvas-sample.pdf');
  const extracted = run('pdftotext', ['-layout', files.pdf, '-'], 'pdftotext canvas-sample.pdf');
  if (extracted && !/measured plan|Measured multi-page line/i.test(extracted.stdout || '')) {
    failed = true;
    console.log('FAIL pdftotext content: expected visible sample text was absent');
  }
  if (has('pdftoppm')) {
    const prefix = path.join(output, 'canvas-sample-pdf-page');
    const rendered = spawnSync('pdftoppm', ['-f', '1', '-singlefile', '-png', '-r', '120', files.pdf, prefix], { encoding: 'utf8' });
    if (rendered.status === 0 && fs.existsSync(`${prefix}.png`)) {
      fs.copyFileSync(`${prefix}.png`, reviewPng);
      console.log(`PASS pdftoppm canvas-sample.pdf: wrote ${reviewPng}`);
    } else {
      failed = true;
      console.log(`FAIL pdftoppm canvas-sample.pdf: ${String(rendered.stderr || rendered.stdout).trim()}`);
    }
  } else console.log('SKIPPED: pdftoppm (render sample PDF page 1)');
}

if (has('python3')) {
  const office = [files.docx, files.xlsx].filter(Boolean);
  if (office.length) run('python3', [path.join(__dirname, 'validate-canvas-xml.py'), ...office], 'Python zipfile + minidom Office validation', true);
} else console.log('SKIPPED: python3 (zipfile + xml.dom.minidom Office validation)');

console.log(`Canvas validation scratch: ${output}`);
process.exitCode = failed ? 1 : 0;

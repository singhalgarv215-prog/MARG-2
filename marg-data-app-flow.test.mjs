/* Runs the REAL data-attachment code out of marg-app.js (not a copy) against small stubs, and round-trips workbooks
 * written by a different writer (marg-canvas.js) through the reader. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Extract = require('./marg-extract.js');
const Data = require('./marg-data.js');
const Canvas = require('./marg-canvas.js');
let assertions = 0;
const check = (v, m) => { assertions += 1; assert.ok(v, m); };
const eq = (a, b, m) => { assertions += 1; assert.deepEqual(a, b, m); };
Data.configure({ readZip: Extract.readZip });

// ---------- workbooks written by the Canvas writer ----------
const make = (sheets) => Canvas.generate({ format: 'xlsx', title: 'T', content: { kind: 'sheet', sheets } });
let made = make([{ name: 'Marks', rows: [['Student', 'Marks', 'Subject'], ['Asha', 88, 'Maths'], ['Rahul', 72.5, 'Maths'], ['Meera', -4, 'Physics'], ['Dev', 0.1, 'Physics'], ['Zoya', 0.2, 'Physics']] }, { name: 'Second', rows: [['k', 'v'], ['a', 1], ['a', 2]] }]);
check(made.ok, 'Canvas writer produced a workbook');
let read = await Data.readXlsx(made.bytes);
check(read.ok && read.tables.length === 2 && read.tables[0].name === 'Marks' && read.tables[1].name === 'Second', 'both sheets read back by name');
let prof = Data.profile(read.tables[0]);
check(prof.columns[1].type === 'number' && prof.columns[1].sum === '156.8' && prof.columns[1].min === '-4' && prof.columns[1].max === '88', 'numbers written by another writer read back exactly (sum ' + prof.columns[1].sum + ')');
eq(read.tables[0].rows[0], ['Asha', '88', 'Maths'], 'text and numbers come back in the right cells');
const g = Data.groupBy(read.tables[0], { by: 'Subject', value: 'Marks', op: 'sum' });
check(g.ok && g.groups.find((x) => x.key === 'Maths').value === '160.5' && g.groups.find((x) => x.key === 'Physics').value === '-3.7', 'group totals work on a workbook from another writer');
made = make([{ name: 'F', rows: [['a', 'b', 'total'], [2, 3, '=A2+B2'], [4, 5, '=SUM(A3:B3)']] }]);
read = await Data.readXlsx(made.bytes);
check(read.ok, 'a workbook with formulas reads');
eq(read.tables[0].rows.map((r) => r[2]), ["'=A2+B2", "'=SUM(A3:B3)"], 'the Canvas writer stores unsafe formulas as text, and the reader returns that text unchanged');
check(!/formula cell/.test(read.tables[0].warnings.join(' ')), 'text that looks like a formula is not reported as a formula cell');
made = make([{ name: 'Inj', rows: [['name', 'n'], ['=1+1', 1], ['@x', 2], ['plain', 3]] }]);
read = await Data.readXlsx(made.bytes);
check(read.ok && read.tables[0].rows.length === 3 && read.tables[0].rows[2][0] === 'plain', 'neutralised strings do not break reading');

// ---------- the real chat-flow code from marg-app.js ----------
const appSource = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
const start = appSource.indexOf('var margDataAttachment = null;');
const end = appSource.indexOf('async function handleAttachmentSelection');
check(start > 0 && end > start, 'the data-attachment block is found in marg-app.js');
const code = appSource.slice(start, end);
class El {
  constructor(tag) { this.tag = tag; this.children = []; this.hidden = false; this.textContent = ''; this.className = ''; this.checked = false; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute() {}
  get text() { return this.textContent + this.children.map((c) => (c.text !== undefined ? c.text : c.textContent)).join(' '); }
}
function sandbox(overrides) {
  const card = new El('div'); card.hidden = true;
  const statuses = [];
  const ctx = {
    window: { MargData: Data }, conversationHistory: [], scope: { kind: 'general', goalId: null }, card, statuses,
    document: { getElementById: (id) => (id === 'marg-data-card' ? card : null), createElement: (t) => new El(t), createTextNode: (t) => ({ textContent: t }) },
    margPersistenceScope() { return ctx.scope; }, showComposerStatus(msg) { statuses.push(msg); },
    Uint8Array, Promise, Number, String, Array, Object, JSON, Error,
  };
  Object.assign(ctx, overrides || {});
  vm.createContext(ctx);
  vm.runInContext(code, ctx);
  return ctx;
}
const csvFile = (name, text) => ({ name, arrayBuffer: async () => new TextEncoder().encode(text).buffer });
const run = (ctx, src) => vm.runInContext(src, ctx);

let c = sandbox();
await run(c, "ingestMargDataFile").call(null, csvFile('m.csv', 'team,score\nA,1\nA,2\nB,3\nB,4\nB,3\nC,5\n'));
check(run(c, 'margDataAttachment') && !c.card.hidden, 'attaching a CSV fills the card and shows it');
check(/6 rows, 2 columns/.test(c.card.text) && /until you remove the file/.test(c.card.text), 'the card states the size and how long the file stays');
check(/A: sum 3/.test(run(c, 'margDataBlockForModel()')), 'the block for the model carries computed group totals');
check(run(c, 'margDataValidate()') === true, 'the file is valid in the chat it was attached in');
c.conversationHistory.push({ role: 'user', content: 'x' }, { role: 'assistant', content: 'y' });
check(run(c, 'margDataValidate()') === true && /A: sum 3/.test(run(c, 'margDataBlockForModel()')), 'it stays valid and is still sent after more turns in the same chat');
// new chat: history is replaced by another array
c.conversationHistory = [];
check(run(c, 'margDataBlockForModel()') === '', 'a new chat gets no data block');
check(run(c, 'margDataAttachment') === null && c.card.hidden, 'a new chat removes the card');
check(c.statuses.some((s) => /different chat/.test(s)), 'the student is told why the file disappeared');
// history cleared in place
c = sandbox();
await run(c, 'ingestMargDataFile')(csvFile('m.csv', 'a,b\n1,2\n'));
c.conversationHistory.push({ role: 'user', content: 'q' });
await run(c, 'ingestMargDataFile')(csvFile('m.csv', 'a,b\n1,2\n'));
c.conversationHistory.length = 0;
check(run(c, 'margDataValidate()') === false, 'clearing the same history array in place also drops the file');
// goal switch
c = sandbox();
await run(c, 'ingestMargDataFile')(csvFile('m.csv', 'a,b\n1,2\n'));
c.scope = { kind: 'goal', goalId: 'g1' };
check(run(c, 'margDataBlockForModel()') === '' && run(c, 'margDataAttachment') === null, 'switching to another goal drops the file');
// opt-out
c = sandbox();
await run(c, 'ingestMargDataFile')(csvFile('m.csv', 'name,score\nRavi,5\nAsha,6\nSita,7\n'));
check(/Ravi/.test(run(c, 'margDataBlockForModel()')), 'samples are sent by default');
run(c, 'margDataAttachment.sendSamples = false');
check(!/Ravi|Asha|Sita/.test(run(c, 'margDataBlockForModel()')), 'unticking the box keeps individual rows out of the request');
run(c, 'clearMargDataAttachment()');
check(run(c, 'margDataAttachment') === null && c.card.hidden, 'Remove file clears the card and the data');
// unreadable file
c = sandbox();
let failed = null; try { await run(c, 'ingestMargDataFile')(csvFile('m.xls', 'junk')); } catch (e) { failed = e; }
check(failed && /Old \.xls/.test(failed.message) && run(c, 'margDataAttachment') === null, 'an unreadable file raises a readable error and attaches nothing');
// untrusted text never becomes markup
c = sandbox();
await run(c, 'ingestMargDataFile')(csvFile('<img src=x onerror=alert(1)>.csv', 'a,b\n1,2\n'));
check(!('innerHTML' in c.card) && /<img src=x/.test(c.card.text), 'a hostile file name is shown as text, never set as HTML');

// the other request paths and the no-text send are wired as designed (source-level checks, labelled as such)
check(/extras && extras\.margData \? margDataBlockForModel\(\)/.test(appSource), 'only requests that opt in add the data block');
check(/surface:'chat', hasImage:effectiveHasImages, margData:true/.test(appSource), 'the main chat send opts in');
check(!/surface:'ask-marg'[^\n]*margData:true/.test(appSource) && !/surface:'conversational'[^\n]*margData:true/.test(appSource), 'Ask Marg and onboarding do not opt in');
check(/const hasContent = !!\(typedText \|\| hasImages \|\| hasData(?: \|\| hasFiles)?\)/.test(appSource), 'a data file alone counts as content, so attach-and-send is not a dead end');
check(!/if \(margDataAttachment\) clearMargDataAttachment\(\);\n\s+if \(!isGuestMode\) saveChatMessage\('assistant'/.test(appSource), 'the file is not cleared after one reply');
check(/function updateComposerControls\(\) \{\n  if \(typeof margDataValidate/.test(appSource), 'a stale file is checked whenever the composer refreshes');

console.log(`MARG_STANDALONE_RESULT ${JSON.stringify({ version: 1, status: 'passed', assertionCount: assertions, failedAssertions: 0, skippedAssertions: 0 })}`);

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Source-level checks for the inline question cards and their entry points.
// The behaviour is tested in the harness suite runInlineQuestionCardTests;
// these checks cover files the harness cannot load (index.html, slash-tools.js).
const ROOT = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(ROOT, name), 'utf8');
const app = read('marg-app.js');
const html = read('index.html');
const slash = read('slash-tools.js');

let failed = 0;
let checks = 0;
function check(name, passed) {
  checks += 1;
  if (!passed) failed += 1;
  process.stdout.write((passed ? 'PASS ' : 'FAIL ') + name + '\n');
}

const cssStart = app.indexOf("style.id = 'qcard-styles';");
const css = app.slice(cssStart, app.indexOf('document.head.appendChild(style);', cssStart));
const sizes = [...css.matchAll(/font-size:(\d+(?:\.\d+)?)px/g)].map((match) => Number(match[1]));

check('C3 the composer has no chip row under it (the "Give me a question" chip was removed on request): no chip styles remain in the page', !/#composer-chips|#question-chip/.test(html));
check('C6 the chip is gone from the composer, and the /question command no longer exists', !/id="composer-chips"|id="question-chip"/.test(html) && !/id:'question', command:'\/question'/.test(slash));
check('C7 the question tool is no longer a slash command or in the tool opener (removed with the CAT features)', !/id:'question'/.test(slash) && !/showQuestionCardConfigurator/.test(slash) && !/requestQuestionCard/.test(slash));
check('C9 the /practice command and its timed-test forms are no longer in the slash tools (removed with the CAT features)', !/id:'practice'/.test(slash) && !/startTimedTest/.test(slash));

process.stdout.write((failed ? 'FAIL ' : 'PASS ') + (checks - failed) + '/' + checks + ' inline card source checks passed\n');
process.exit(failed ? 1 : 0);

import assert from 'node:assert/strict';
import fs from 'node:fs';
const source=fs.readFileSync('marg-app.js','utf8'),lines=source.split(/\r?\n/);
const globals=['MargStudy','MargCATBank','MargTimeMockBlueprints'];
const loaderGuarded=new Set([
  'mentorTextIsCatExercise','renderMentorStructuredText','getStudyTurn','buildStudyDiagnosisDirective','applyStudyResponseGuard',
  'adoptStudyMaterial','recordStudyStudentStep','recordStudyMentorStep','trimDanglingStudyText','resolveStudyReply',
  'formatStudyQuestionsForChat','generateQuestionsFromStudyMaterial','getPracticeNoveltyIssues','getTimeMockPracticeBlueprintPrompt',
  'buildRCPrompt','ensureStudyConfigured','unseenCheckedBankPractice','setFeedbackSaveStatus'
]);
let current='(top level)',references=0;
for(let index=0;index<lines.length;index+=1){
  const fn=/^(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*\(/.exec(lines[index]);if(fn)current=fn[1];
  for(const name of globals){
    if(!new RegExp('\\b'+name+'\\b').test(lines[index]))continue;
    references+=1;
    const local=lines.slice(Math.max(0,index-2),index+1).join('\n');
    const inlineGuard=new RegExp("typeof\\s+(?:window\\.)?"+name+"\\s*(?:!==?|===?)\\s*['\"]undefined|(?:window\\.)?"+name+"\\s*&&").test(local)||/ensureStudyConfigured\(\)/.test(local);
    const testOnly=/^run[A-Z]/.test(current);
    assert.ok(inlineGuard||testOnly||loaderGuarded.has(current),`${name} at marg-app.js:${index+1} is not existence- or loader-guarded (${current})`);
  }
}
assert.ok(references>20,'CAT-global scan must inspect the actual application call sites');
assert.match(source,/\['practice','mock','sectionals'\][\s\S]{0,500}MargCatLoader[\s\S]{0,500}\.ensure\(\)/,'CAT surfaces must invoke the loader before retrying navigation');
assert.match(source,/function ensureStudyConfigured\(\)[\s\S]{0,180}typeof MargStudy === 'undefined'/,'study access must fail closed when the optional module is absent');
console.log(`RESULT ${references+2} CAT-global guard checks passed`);

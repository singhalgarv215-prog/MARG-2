#!/usr/bin/env node
'use strict';

/* Offline-only, fail-closed fine-tuning dataset preparation.
 *
 * This file never reads application conversations, calls a provider or starts
 * training. A build requires two operator-supplied, structurally validated
 * manifests: authoritative consent/reviewer evidence and protected evaluation
 * identifiers/hashes. Heuristic secret and personal-data screening is a
 * conservative release gate, not a guarantee that all sensitive data can be
 * detected. Real-data use remains blocked pending authoritative integrations
 * and human privacy/security review. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TRAINING_PURPOSE = 'model_fine_tuning';
const RIGHTS = new Set(['owned', 'licensed_for_training']);
const SPLIT_METHOD = 'curated-connected-group-sha256-mod5-with-indexed-near-duplicate-union';
const SPLIT_VERSION = 4;
const MANIFEST_VERSION = 3;
const TRUST_STORE_VERSION = 1;
const PROTECTED_MATCHER_VERSION = 'prompt-window-semantic-simhash64-v3';
const MANIFEST_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const TRUST_STORE_MAX_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const NEAR_DUPLICATE_THRESHOLD = 0.80;
const SPLIT_NEAR_DUPLICATE_THRESHOLD = 0.72;
const MAX_SPLIT_CANDIDATE_PAIRS = 250000;
const MAX_INPUT = 20000;
const MAX_OUTPUT = 30000;
const MAX_SCREENING_SCAN = MAX_INPUT;
const MAX_LEAKAGE_GROUP_FRACTION = 0.75;
const MIN_SPLIT_QUALITY_RECORDS = 20;
const FORBIDDEN_SOURCE = /(?:benchmark|evaluation(?:[-_ ]only)?|protected|held[-_ ]?out|test[-_ ]?set)/i;
const SYNTHETIC_SOURCE = /^(?:synthetic(?:[_-][a-z0-9]+)*|internal_curated)$/i;

const SECRET_PATTERNS = [
  ['private_key', /-----BEGIN (?:ENCRYPTED |RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/i],
  ['pgp_private_key', /-----BEGIN PGP PRIVATE KEY BLOCK-----/i],
  ['authorization_header', /\bAuthorization\s*:\s*(?:Bearer|Basic)\s+[^\s,;]+/i],
  ['bearer_token', /\bBearer\s*(?::|=|->)?\s*[A-Za-z0-9._~+\/-]{20,}={0,2}/i],
  ['jwt', /(?:^|[^A-Za-z0-9_-])[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?:$|[^A-Za-z0-9_-])/],
  ['aws_access_key', /\bAKIA[0-9A-Z]{16}\b/],
  ['aws_secret_access_key', /\b(?:aws[_ -]?secret(?:[_ -]?access)?[_ -]?key)\s*[:=]\s*['"]?[A-Za-z0-9/+]{40}={0,2}/i],
  ['google_api_key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['openai_api_key', /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/],
  ['stripe_secret_key', /\bsk_(?:live|test)_[A-Za-z0-9]{16,}\b/i],
  ['slack_token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/i],
  ['npm_token', /\bnpm_[A-Za-z0-9]{20,}\b/i],
  ['github_token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/],
  ['github_fine_grained_token', /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ['json_credential', /["'](?:password|passwd|pwd|secret|client_?secret|api_?key|access_?token|refresh_?token|auth_?token|token|credential)["']\s*:\s*["'][^"']{4,}["']/i],
  ['labelled_credential', /\b(?:api[_ -]?(?:key|token)|client[_ -]?secret|access[_ -]?token|refresh[_ -]?token|auth[_ -]?token|password|passwd|secret|credential)\s*[:=]\s*['"]?[^\s,'";}{]{4,}/i]
];

const SECRET_FIELD = /^(?:password|passwd|pwd|secret|client_?secret|api_?key|access_?token|refresh_?token|auth_?token|token|credential|aws_?secret_?access_?key)$/i;
const PERSONAL_FIELD = /^(?:email|e_?mail|phone|mobile|whatsapp|aadhaar|aadhar|pan|passport|voter_?id|upi|upi_?id|bank_?account|account_?number|ifsc|date_?of_?birth|dob|birth_?date|home_?address|street_?address|residential_?address|medical_?history|diagnosis|health_?condition|full_?name)$/i;

function cleanText(value, max) {
  return String(value == null ? '' : value).replace(/\u0000/g, '').trim().slice(0, max);
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function canonicalText(value) {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalPrompt(value) {
  return canonicalText(value).replace(/([^\p{L}\p{N}+*\-\/=<>^%]+)/gu, ' ').replace(/\s*([+*\-\/=<>^%])\s*/g, ' $1 ').replace(/\s+/g, ' ').trim();
}

function normalizeForScan(value) {
  return String(value == null ? '' : value).normalize('NFKC')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '')
    .replace(/[‐‑‒–—―]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    // Bounded confusable folding is used only for security scanning. It is
    // deliberately not used to rewrite retained educational content.
    .replace(/[ѕЅ]/g, 's').replace(/[κΚ]/g, 'k').replace(/[οОо]/g, 'o')
    .replace(/[аА]/g, 'a').replace(/[еЕ]/g, 'e').replace(/[іІ]/g, 'i')
    .replace(/[рР]/g, 'p').replace(/[ԝ]/g, 'w').replace(/[ԁ]/g, 'd')
    .replace(/[тТ]/g, 't').replace(/[хХ]/g, 'x').replace(/[уУ]/g, 'y');
}

function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}';
  return JSON.stringify(value);
}

function canonicalContentHash(input, output) {
  return sha256(canonicalPrompt(input) + '\u001f' + canonicalText(output));
}

function inputHash(input) {
  return sha256(canonicalPrompt(input));
}

function nearDuplicateSignature(input, output = '') {
  const prompt = canonicalPrompt(input);
  const tokens = prompt.match(/[\p{L}\p{N}+*\-\/=<>^%]+/gu) || [];
  const shingles = new Set();
  // Prompt-only token and character shingles prevent changing the candidate
  // answer from bypassing protected-input matching. No protected text is kept.
  tokens.forEach((token) => shingles.add('t:' + token));
  for (let index = 0; index < tokens.length - 1; index += 1) shingles.add('b:' + tokens[index] + '\u001f' + tokens[index + 1]);
  const compact = prompt.replace(/\s+/g, ' ');
  for (let index = 0; index <= compact.length - 4; index += 1) shingles.add('c:' + compact.slice(index, index + 4));
  if (!shingles.size) shingles.add('empty');
  const vector = new Array(64).fill(0);
  for (const shingle of shingles) {
    const bits = BigInt('0x' + sha256(shingle).slice(0, 16));
    for (let bit = 0; bit < 64; bit += 1) vector[bit] += (bits & (1n << BigInt(bit))) ? 1 : -1;
  }
  let signature = 0n;
  vector.forEach((score, bit) => { if (score >= 0) signature |= 1n << BigInt(bit); });
  return signature.toString(16).padStart(16, '0');
}

const SEMANTIC_SYNONYMS = new Map([
  ['purchase','buy'],['purchasing','buy'],['bought','buy'],['release','launch'],['released','launch'],
  ['starting','start'],['begin','start'],['commence','start'],['improve','increase'],['enhance','increase'],
  ['raise','increase'],['reduce','decrease'],['lower','decrease'],['three','3'],['third','3'],['fourth','4'],
  ['safe','secure'],['safely','secure'],['measured','measure'],['measurement','measure'],
  ['securely','secure'],['milestones','milestone'],['steps','step'],['create','make'],['build','make'],
  ['assess','review'],['assessing','review'],['results','outcome'],['result','outcome'],['outcomes','outcome'],['outcom','outcome'],['using','use'],
  ['compute','calculate'],['find','calculate'],['sum','total'],['twenty','20'],['metre','meter'],['metres','meter'],['m','meter'],
  ['secs','second'],['sec','second'],['seconds','second'],['s','second'],['crosses','pass'],['cross','pass'],['passes','pass'],
  ['writer','author'],['criticises','criticize'],['criticizes','criticize'],['criticise','criticize'],['second','2'],['two','2'],
  ['city','capital'],['provide','give'],['separate','independent'],['standalone','independent'],['stands','independent'],['stand','independent'],['alone','independent'],
  ['shielded','protect'],['protected','protect'],['protectd','protect'],['promt','prompt'],['independant','independent'],
  ['words','word'],['terms','word'],['term','word'],['asks','ask'],
  ['question','prompt'],['questions','prompt'],['sold','sell'],['sells','sell'],['selling','sell'],
  ['rupees','rupee'],['rs','rupee'],['percent','percent'],['adds','total'],['added','total'],['add','total'],
  ['difference','difference'],['differences','difference'],['differ','difference'],['differs','difference'],
  ['happened','cause'],['happen','cause'],['causes','cause'],['cause','cause'],
  ['rectangular','rectangle'],['length','side'],['width','side'],['sides','side'],
  ['purpose','purpose'],['achieve','purpose'],['trying','purpose'],['try','purpose'],
  ['average','average'],['mean','average'],['values','number'],['value','number'],['quantities','number'],['quantity','number'],
  ['boundary','perimeter'],['meaning','meaning'],['define','meaning'],
  ['democratic','democracy'],['autocratic','autocracy'],['compare','difference'],
  ['hypotenuse','hypotenuse'],['longest','hypotenuse'],['legs','side'],['leg','side'],['angled','right'],
  ['probability','probability'],['chance','probability'],['heads','head'],
  ['covers','travel'],['covered','travel'],['travelling','travel'],['traveling','travel'],['kilometres','kilometer'],['kilometers','kilometer'],['km','kilometer'],
  ['product','expression'],['squared','2'],['central','main'],['point','idea']
]);
const SEMANTIC_STOP = new Set(['a','about','an','and','are','at','by','calculate','can','determine','do','explain','find','for','give','how','i','identify','in','is','it','long','made','me','name','note','of','on','please','should','short','solve','state','that','the','this','to','what','when','which','why','with','write','you','use','then','briefly']);
const SEMANTIC_NUMBER_WORDS=new Map([
  ['zero',0],['one',1],['two',2],['three',3],['four',4],['five',5],['six',6],['seven',7],['eight',8],['nine',9],
  ['ten',10],['eleven',11],['twelve',12],['thirteen',13],['fourteen',14],['fifteen',15],['sixteen',16],['seventeen',17],['eighteen',18],['nineteen',19],
  ['twenty',20],['thirty',30],['forty',40],['fifty',50],['sixty',60],['seventy',70],['eighty',80],['ninety',90]
]);
function normalizeSemanticNumberWords(tokens){
  const normalized=[];
  for(let index=0;index<tokens.length;){
    if(!SEMANTIC_NUMBER_WORDS.has(tokens[index])&&tokens[index]!=='hundred'&&tokens[index]!=='thousand'){normalized.push(tokens[index]);index+=1;continue;}
    let cursor=index,current=0,total=0,seen=false;
    while(cursor<tokens.length){
      const token=tokens[cursor];
      if(SEMANTIC_NUMBER_WORDS.has(token)){current+=SEMANTIC_NUMBER_WORDS.get(token);seen=true;cursor+=1;continue;}
      if(token==='hundred'){current=(current||1)*100;seen=true;cursor+=1;continue;}
      if(token==='thousand'){total+=(current||1)*1000;current=0;seen=true;cursor+=1;continue;}
      break;
    }
    if(seen){normalized.push(String(total+current));index=cursor;}else{normalized.push(tokens[index]);index+=1;}
  }
  return normalized;
}
function semanticTokens(value) {
  const raw=canonicalPrompt(value).match(/[\p{L}\p{N}]+/gu)||[];
  return normalizeSemanticNumberWords(raw).map((token)=>{
    let result=SEMANTIC_SYNONYMS.get(token)||token.replace(/(?:ing|ed|es|s)$/,'');
    if(/([b-df-hj-np-tv-z])\1$/.test(result))result=result.slice(0,-1);
    return SEMANTIC_SYNONYMS.get(result)||result;
  }).filter((token)=>(token.length>1||/^\d+$|^[xyz]$/.test(token))&&!SEMANTIC_STOP.has(token));
}
function simHash64(shingles) {
  const values=new Set(shingles);if(!values.size)values.add('empty');
  const vector=new Array(64).fill(0);
  for(const shingle of values){const bits=BigInt('0x'+sha256(shingle).slice(0,16));for(let bit=0;bit<64;bit+=1)vector[bit]+=(bits&(1n<<BigInt(bit)))?1:-1;}
  let signature=0n;vector.forEach((score,bit)=>{if(score>=0)signature|=1n<<BigInt(bit);});
  return signature.toString(16).padStart(16,'0');
}
function semanticNearDuplicateSignature(input) {
  const tokens=Array.isArray(input)?input:semanticTokens(input),shingles=[];
  tokens.forEach((token)=>shingles.push('t:'+token));
  return simHash64(shingles);
}

function hammingDistance(left, right) {
  let bits = BigInt('0x' + left) ^ BigInt('0x' + right), count = 0;
  while (bits) { count += Number(bits & 1n); bits >>= 1n; }
  return count;
}

function validIso(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function atOrBefore(value, cutoff) {
  return validIso(value) && Date.parse(value) <= Date.parse(cutoff);
}

function safeError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function safeRecordRef(record, index) {
  const stable = cleanText(record && record.id, 160) || 'line:' + String(index == null ? 'unknown' : index + 1);
  return 'sha256:' + sha256(stable).slice(0, 20);
}

function safeReference(value, max = 300) {
  const text = cleanText(value, max);
  return Boolean(text)
    && text === String(value)
    && /^[A-Za-z0-9][A-Za-z0-9._:/#-]{1,299}$/.test(text)
    && detectSecretKinds(text).length === 0
    && screenPersonalData(text).state !== 'reject';
}

function inspectStructured(value, fieldPattern) {
  const found = [];
  const walk = (item) => {
    if (!item || typeof item !== 'object') return;
    for (const [key, child] of Object.entries(item)) {
      if (fieldPattern.test(key) && child != null && String(child).trim()) found.push(key.toLowerCase());
      if (child && typeof child === 'object') walk(child);
    }
  };
  if (value && typeof value === 'object') walk(value);
  if (typeof value === 'string' && /^[\s]*[\[{]/.test(value)) {
    try { walk(JSON.parse(value)); } catch (_) {}
  }
  return [...new Set(found)];
}

function hasEncodedCredential(content) {
  const candidates = content.match(/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{16,}={0,2}(?![A-Za-z0-9+/])/g) || [];
  return candidates.some((candidate) => {
    if (candidate.length % 4 === 1) return false;
    try {
      const decoded = Buffer.from(candidate, 'base64').toString('utf8');
      if (!decoded || /\uFFFD/.test(decoded)) return false;
      return /(?:^|\b)(?:password|passwd|secret|token|api[_ -]?key|client[_ -]?secret)\s*[:=]/i.test(decoded)
        || /^[^:\s]{2,64}:[^:\s]{6,128}$/.test(decoded);
    } catch (_) { return false; }
  });
}

function decodedCredentialKinds(content) {
  const found = [];
  const inspect = (decoded, kind) => {
    const value = normalizeForScan(decoded);
    if (/(?:^|\b)(?:password|passwd|secret|token|api[_ -]?key|client[_ -]?secret)\s*[:=]\s*\S{6,}/i.test(value)
      || /\b(?:sk-(?:proj-)?|sk_(?:live|test)_|xox[baprs]-|npm_|gh[pousr]_)[A-Za-z0-9_-]{12,}/i.test(value)) found.push(kind);
  };
  for (const candidate of content.match(/[^\s"'<>]{0,500}%[0-9a-fA-F]{2}[^\s"'<>]{0,500}/g) || []) {
    try { inspect(decodeURIComponent(candidate), 'percent_encoded_credential'); } catch (_) {}
  }
  for (const candidate of content.match(/(?<![A-Fa-f0-9])[A-Fa-f0-9]{24,}(?![A-Fa-f0-9])/g) || []) {
    if (candidate.length % 2) continue;
    try { inspect(Buffer.from(candidate, 'hex').toString('utf8'), 'hex_encoded_credential'); } catch (_) {}
  }
  return found;
}

const CREDENTIAL_CUE=String.raw`(?:code|pass(?:[\s-]*(?:word|phrase|code))?|passwd|pwd|pw|pin(?:\s+code)?|otp|one[\s-]*time\s+(?:pass(?:word|code)?|code)|secret(?:\s+(?:word|key|number))?|token|api[\s_-]*(?:key|token)|wifi[\s_-]*(?:key|password)|credentials?|creds?|login(?:\s+token)?|access\s+(?:code|key)|unlock\s+code|key\s+to\s+(?:my|our|the|his|her)\s+(?:account|portal|console|vault|drive|folder))`;
const NUMERIC_CODE_CUE=String.raw`(?:code|pass(?:[\s-]*code)|access\s+code|unlock\s+code)`;
const CREDENTIAL_CONNECTOR=String.raw`(?:(?:is|are|was)(?:\s+now)?|(?:has|had|was)?\s*(?:been\s*)?(?:set|changed)\s+to|became|reads?|equals?|=|:|->|-(?=\s)|[–—]|to)`;
const CREDENTIAL_ABSTRACT=/^(?:a|an|the|policy|policies|requirement|requirements|manager|management|metaphor|box|page|form|field|prompt|practice|practices|rotation|best|number|count|idea|entry|unique|important|secure|private|confidential|unknown|missing|redacted|example|placeholder|shown)$/i;
const NON_CREDENTIAL_CODE_CONTEXT=new Set(['question','product','syllabus','section','mock','test','roll','area','error','country','iso','course','batch','source','dress','postal','qr','discount','promo','tracking','order','booking','reference']);
function bareCodeIsNonCredentialContext(content,cue,index,matchLength) {
  if(String(cue||'').trim().toLowerCase()!=='code')return false;
  const source=String(content||''),start=Math.max(0,Number(index)||0),window=source.slice(Math.max(0,start-100),Math.min(source.length,start+Math.max(20,Number(matchLength)||0)+120));
  if(/\b(?:in the example below|for example)\b/i.test(window))return true;
  const before=source.slice(Math.max(0,start-80),start).match(/(?:[A-Za-z]+\s+){0,2}[A-Za-z]+\s*$/);
  return !!(before&&before[0].toLowerCase().match(/[a-z]+/g).some(function(word){return NON_CREDENTIAL_CODE_CONTEXT.has(word);}));
}
function credentialValueLooksSensitive(rawValue,cue) {
  const value=String(rawValue||'').trim().replace(/^["'`(\[]+|["'`)\].,;:]+$/g,'');
  if(!value||CREDENTIAL_ABSTRACT.test(value))return false;
  const compact=value.replace(/\s+/g,' '),words=compact.split(' ').filter(Boolean);
  const compactCue=String(cue).replace(/[\s-]+/g,'');
  if(/^(?:pin(?:code)?|otp|onetime(?:pass(?:word|code)?|code))$/i.test(compactCue))return /^\d{4,8}$/.test(compact);
  if(/^(?:code|passcode|accesscode|unlockcode)$/i.test(compactCue)&&/^\d{4,12}$/.test(compact))return true;
  if(words.length>1)return compact.length>=12&&words.length>=3&&!/^(?:one time password|number of sides|best practices?)$/i.test(compact);
  if(compact.length<6)return false;
  return /\d/.test(compact)&&/[A-Za-z]/.test(compact)
    || /[^A-Za-z0-9]/.test(compact)
    || /^[a-f0-9]{16,}$/i.test(compact)
    || compact.length>=16;
}

function naturalLanguageCredential(content) {
  // One bounded rule covers a credential cue, a short wording window, a
  // disclosure connector, and then a value. It deliberately does not infer a
  // credential from policy, login-page or educational discussion alone.
  const cueContent=String(content).replace(/p[@4]ssw[0o]rd/ig,'password');
  const cueThenValue=new RegExp(`\\b(${CREDENTIAL_CUE})\\b(?:\\s*\\([^\\r\\n)]{1,50}\\))?(?:\\s+(?:for|of|on|in|to|the|my|our|current|admin|api|ssh|database|account|phone|card)){0,6}\\s*${CREDENTIAL_CONNECTOR}\\s*(?:["']([^"'\\r\\n]{4,160})["']|([^\\s,;}{]{4,160}))`,'ig');
  let match;
  while((match=cueThenValue.exec(cueContent))!==null){
    if(bareCodeIsNonCredentialContext(cueContent,match[1],match.index,match[0].length))continue;
    const nearby=cueContent.slice(Math.max(0,match.index-50),Math.min(cueContent.length,match.index+match[0].length+50));
    if(/\b(?:pin\s+code\s+of|postal(?:\s+delivery)?|postal\s+pin)\b/i.test(nearby))continue;
    if(credentialValueLooksSensitive(match[2]||match[3],match[1]))return true;
  }

  // A generic code cue plus a nearby disclosure connector handles numeric
  // codes without embedding fixture object nouns (for example a device or
  // location) in the detector. Postal PIN context remains excluded.
  const numericCodeThenValue=new RegExp(`\\b(${NUMERIC_CODE_CUE})\\b(?:\\s+[A-Za-z]{1,24}){0,3}\\s*${CREDENTIAL_CONNECTOR}\\s*(\\d{4,12})\\b`,'ig');
  while((match=numericCodeThenValue.exec(cueContent))!==null){
    if(bareCodeIsNonCredentialContext(cueContent,match[1],match.index,match[0].length))continue;
    const nearby=cueContent.slice(Math.max(0,match.index-50),Math.min(cueContent.length,match.index+match[0].length+50));
    if(/\b(?:pin\s+code\s+of|postal(?:\s+delivery)?|postal\s+pin)\b/i.test(nearby))continue;
    if(credentialValueLooksSensitive(match[2],match[1]))return true;
  }

  const directValue=new RegExp(`\\b(${CREDENTIAL_CUE})\\b\\s+(?:["']([^"'\\r\\n]{4,160})["']|([^\\s,;}{]{4,160}))`,'ig');
  while((match=directValue.exec(cueContent))!==null){if(bareCodeIsNonCredentialContext(cueContent,match[1],match.index,match[0].length))continue;if(credentialValueLooksSensitive(match[2]||match[3],match[1]))return true;}

  const valueBefore=new RegExp(`(?:["']([^"'\\r\\n]{4,160})["']|\\b([A-Za-z0-9!@#$%^&*+._-]{4,160}))\\s*(?:\\(\\s*that\\s+)?(?:is\\s+(?:my|our|the)|<-)\\s*(${CREDENTIAL_CUE})\\b`,'ig');
  while((match=valueBefore.exec(cueContent))!==null){if(credentialValueLooksSensitive(match[1]||match[2],match[3]))return true;}

  const valueAsCredential=new RegExp(`(?:["']([^"'\\r\\n]{4,160})["']|\\b([A-Za-z0-9!@#$%^&*+._-]{4,160}))\\s+(?:is|was|became|as)\\s+(?:my|our|the|his|her)\\s+(?:(?:banking|email|gmail|account|master|root|admin|wifi|database)\\s+){0,2}(${CREDENTIAL_CUE})\\b`,'ig');
  while((match=valueAsCredential.exec(cueContent))!==null){if(credentialValueLooksSensitive(match[1]||match[2],match[3]))return true;}

  const useValue=new RegExp(`\\buse\\s+(${CREDENTIAL_CUE})\\s+(?:["']([^"'\\r\\n]{4,160})["']|([^\\s,;}{]{4,160}))\\s+(?:to|for)\\b`,'ig');
  while((match=useValue.exec(cueContent))!==null){if(credentialValueLooksSensitive(match[2]||match[3],match[1]))return true;}

  const useValueAs=new RegExp(`\\buse\\s+(?:["']([^"'\\r\\n]{4,160})["']|([^\\s,;}{]{4,160}))\\s+as\\s+(?:my|our|the|his|her)\\s+(?:(?:banking|email|gmail|account|master|root|admin|wifi|database)\\s+){0,2}(${CREDENTIAL_CUE})\\b`,'ig');
  while((match=useValueAs.exec(cueContent))!==null){if(credentialValueLooksSensitive(match[1]||match[2],match[3]))return true;}

  const contextualKey=new RegExp(`\\b(?:here(?:\\s+is|'s)|send|share|dm|give|remember|keep)(?:\\s+me)?\\s+(?:the|this|my|our)?\\s*(?:access\\s+)?key(?:\\s+to\\s+(?:my|our|the)\\s+\\w+)?\\s*(?::|=|->)\\s*(?:["']([^"'\\r\\n]{4,160})["']|([^\\s,;}{]{4,160}))`,'ig');
  while((match=contextualKey.exec(cueContent))!==null){if(credentialValueLooksSensitive(match[1]||match[2],'access key'))return true;}
  return /\bdrowssap\s*[:=]\s*[A-Za-z0-9!@#$%^&*+._-]{4,160}\b/i.test(cueContent);
}

function databaseUrlCredentialKinds(content) {
  const found=[];
  const candidates=String(content).match(/\b(?:https?|ftp|ftps|ssh|postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|amqps):\/\/[^\s<>"']+/ig)||[];
  for(const candidate of candidates){
    let parsed;try{parsed=new URL(candidate);}catch(_){continue;}
    const user=decodedUrlComponent(parsed.username),password=decodedUrlComponent(parsed.password);
    if(!password)continue;
    if(/^(?:user(?:name)?|example|demo)$/i.test(user)&&/^(?:pass(?:word)?|example|placeholder|secret)$/i.test(password))continue;
    found.push('database_url_credential');
  }
  return found;
}
function decodedUrlComponent(value){try{return decodeURIComponent(String(value||''));}catch(_){return String(value||'');}}

function detectSecretKinds(value) {
  const content = normalizeForScan(typeof value === 'string' ? value : canonicalJson(value));
  const kinds = SECRET_PATTERNS.filter(([, pattern]) => pattern.test(content)).map(([kind]) => kind);
  if (inspectStructured(value, SECRET_FIELD).length || inspectStructured(content, SECRET_FIELD).length) kinds.push('structured_credential');
  if (hasEncodedCredential(content)) kinds.push('base64_credential');
  kinds.push(...decodedCredentialKinds(content));
  if (naturalLanguageCredential(content)) kinds.push('natural_language_credential');
  kinds.push(...databaseUrlCredentialKinds(content));
  const compact = content.replace(/[\s._-]+/g, '');
  if (/sk(?:live|test)[A-Za-z0-9]{16,}/i.test(compact) || /AKIA[0-9A-Z]{16}/.test(compact) || /xox[baprs][A-Za-z0-9]{10,}/i.test(compact) || /gh[pousr][A-Za-z0-9]{20,}/i.test(compact)) kinds.push('fragmented_credential');
  if (/(?:p[\s._-]+a[\s._-]+s[\s._-]+s[\s._-]+w[\s._-]+o[\s._-]+r[\s._-]+d|a[\s._-]+p[\s._-]+i[\s._-]+k[\s._-]+e[\s._-]+y|c[\s._-]+l[\s._-]+i[\s._-]+e[\s._-]+n[\s._-]+t[\s._-]+s[\s._-]+e[\s._-]+c[\s._-]+r[\s._-]+e[\s._-]+t)\s*(?:is|equals?|set\s*to|:|=)\s*[A-Za-z0-9!@#$%^&*+._-]{8,}/i.test(content)) kinds.push('fragmented_labelled_credential');
  const awsAccess = /\bAKIA[0-9A-Z]{16}\b/.test(content);
  const awsSecretCandidate = /(?<![A-Za-z0-9/+])[A-Za-z0-9/+]{40}(?:={0,2})(?![A-Za-z0-9/+])/.test(content);
  if (awsSecretCandidate && (awsAccess || /\baws\b[^\n]{0,60}\b(?:secret|credential|access key)\b/i.test(content))) kinds.push('aws_secret_candidate');
  return [...new Set(kinds)];
}

function luhnValid(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) return false;
  let sum = 0;
  let alternate = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (alternate) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

function hasLikelyPaymentCard(value) {
  const candidates = String(value || '').match(/(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g) || [];
  return candidates.some(luhnValid);
}

function screenPersonalData(value) {
  const rawValue = value;
  const content = normalizeForScan(typeof value === 'string' ? value : canonicalJson(value));
  const definite = [];
  const review = [];
  const add = (list, code) => { if (!list.includes(code)) list.push(code); };

  // Screen the complete accepted input boundary. Inputs beyond the record
  // contract fail closed before the bounded pattern set runs.
  if(content.length>MAX_SCREENING_SCAN)return {state:'reject',definite:['screening_input_too_large'],review:[]};

  const directEmail=content.includes('@')&&/\b[A-Z0-9._%+-]{1,128}@[A-Z0-9.-]{1,253}\.[A-Z]{2,63}\b/i.test(content);
  const obfuscatedEmail=/(?:\(at\)|\[at\]|\sat\s)/i.test(content)&&/(?:\(dot\)|\[dot\]|\sdot\s)/i.test(content)
    &&/\b[A-Z0-9._%+-]{1,128}\s*(?:\(at\)|\[at\]|\sat\s)\s*[A-Z0-9.-]{1,253}\s*(?:\(dot\)|\[dot\]|\sdot\s)\s*[A-Z]{2,63}\b/i.test(content);
  if(directEmail||obfuscatedEmail)add(definite,'email_address');
  if (/\b[A-Z]{5}[ -]?[0-9]{4}[ -]?[A-Z]\b/i.test(content)) add(definite, 'pan_identifier');
  if (/\b\d{4}[ -]\d{4}[ -]\d{4}\b/.test(content) || /\b(?:aadhaar|aadhar)\s*(?:number|no\.?|id)?\s*[:#-]?\s*\d{12}\b/i.test(content)) add(definite, 'aadhaar_identifier');
  else if (/(?<![A-Za-z0-9])[2-9]\d{11}(?![A-Za-z0-9])/.test(content)) add(review, 'unlabelled_aadhaar_candidate');
  if (hasLikelyPaymentCard(content)) add(definite, 'payment_card');
  const indiaPhoneWithCountry = /(?<![A-Za-z0-9])(?:\+91|0091)[\s().-]*(?:[6-9]\d{4}[\s().-]*\d{5}|\(?[6-9]\d{2}\)?[\s().-]*\d{3}[\s().-]*\d{4})(?![A-Za-z0-9])/;
  const labelledPhone = /\b(?:(?:phone|mobile|contact|whatsapp)\s*(?:number|no\.?)?|call\s+me\s+(?:on|at)|my\s+(?:phone|mobile|number)(?:\s+number)?\s*(?:is|:))\s*[:#-]?\s*(?:\+?91[\s().-]*)?[6-9](?:[\s().-]?\d){9}\b/i;
  if (indiaPhoneWithCountry.test(content) || labelledPhone.test(content)) add(definite, 'phone_number');
  else {
    const formattedMobile = /(?<![A-Za-z0-9])(?:\(?[6-9]\d{2}\)?[\s.-]\d{3}[\s.-]\d{4}|[6-9]\d{4}[\s.-]\d{5}|[6-9]\d{9})(?![A-Za-z0-9])/g;
    let phoneMatch;
    while ((phoneMatch = formattedMobile.exec(content)) !== null) {
      const nearby = content.slice(Math.max(0, phoneMatch.index - 30), Math.min(content.length, phoneMatch.index + phoneMatch[0].length + 30));
      if (!/(?:calculate|subtract|difference|sum|add|sequence|exercise|equation|integer|number\s+line|\d+-digit\s+number|divides?|divisible|factor|\d\s*[+*\/=<>^-]\s*\d)/i.test(nearby)) {
        if(/(?:reach\s+me|contact\s+me|call\s+me|my\s+(?:number|mobile)|where\s+i\s+can\s+be\s+reached)/i.test(nearby))add(definite,'phone_number');
        else add(review, 'unlabelled_phone_candidate');
      }
    }
  }
  const spacedDigits=content.match(/(?<!\d)(?:[6-9]\s+)(?:\d\s+){8}\d(?!\d)/g)||[];
  if(spacedDigits.length)add(review,'spaced_phone_candidate');
  if(/\b(?:tel(?:ephone)?|phone|landline)\s*[:#-]?\s*0\d{2,4}[ -]\d{3,5}[ -]?\d{3,5}\b/i.test(content)
    || /(?<!\d)0\d{2,4}-\d{5,8}(?!\d)/.test(content))add(review,'landline_phone_candidate');
  const numberWord='(?:zero|one|two|three|four|five|six|seven|eight|nine)';
  if(new RegExp(`\\b(?:(?:my\\s+)?(?:phone|mobile)(?:\\s+number)?\\s*(?:is|:)|reach\\s+me\\s+(?:on|at))\\s+${numberWord}(?:[ -]+${numberWord}){9}\\b`,'i').test(content))add(review,'worded_phone_candidate');
  if (/\b(?:passport|passport number)\s*[:#-]?\s*[A-Z][0-9]{7}\b/i.test(content)) add(definite, 'passport_identifier');
  if (/\b(?:(?:my\s+)?(?:aadhaar\s+)?VID)\s*(?:number|no\.?|is)?\s*[:#-]?\s*\d{16}\b/i.test(content)) add(definite, 'aadhaar_virtual_identifier');
  if (/\b(?:upi|upi id)\s*[:#-]?\s*[A-Z0-9._-]{2,}@[A-Z]{2,}\b/i.test(content)) add(definite, 'upi_identifier');
  if (/\b(?:bank account|account number|a\/c)\s*[:#-]?\s*\d{9,18}\b/i.test(content) || /\bIFSC\s*[:#-]?\s*[A-Z]{4}0[A-Z0-9]{6}\b/i.test(content)) add(definite, 'banking_identifier');
  if (/\b(?:my\s+(?:home\s+)?address\s+is|i\s+live\s+at|address\s*:|send\s+(?:it|this)\s+to)\s*(?:flat|house|plot|apartment|room|unit|door|\d)[^\n]{3,140}\b(?:road|street|lane|nagar|colony|sector|block|avenue|marg|pincode|pin)\b/i.test(content)
      || /\b(?:flat|house|plot|apartment|room|unit|door)\s*(?:no\.?\s*)?[A-Za-z0-9/-]+[\s,]+[^\n]{0,80}\b(?:road|street|lane|nagar|colony|sector|block|avenue|marg)\b(?:[^\n]{0,50}\b\d{6}\b|\s*,\s*[A-Z][A-Za-z -]{2,40}\b)/i.test(content)) add(definite, 'street_address');
  else if (/\b(?:flat|house|plot|apartment|room|unit|door)\s*(?:no\.?\s*)?[A-Za-z0-9/-]+[\s,]+[^\n]{0,80}\b(?:road|street|lane|nagar|colony|sector|block|avenue|marg)\b/i.test(content)) add(review, 'street_address_candidate');
  if(/\b\p{Lu}\p{Ll}{1,30}\s+\p{Lu}\p{Ll}{1,30}\s+lives?\s+at\s+(?:flat|house|plot|apartment|room|unit|door)\s*[A-Za-z0-9/-]+\b/u.test(content))add(review,'named_person_with_partial_address');
  if(/\b(?:Dr\.\s*)?\p{Lu}[\p{Ll}'-]{1,30}(?:\s+\p{Lu}[\p{Ll}'-]{1,30})?\s+lives?\s+at\s+(?:\d+[A-Za-z/-]*|flat|house|plot|apartment|apartments|room|unit|door)\b[^\n]{0,100}/iu.test(content))add(review,'named_person_with_address');
  if (/\b(?:[Mm]y name is|[Nn]ame\s*:|[Tt]his is|I am)\s*\p{Lu}[\p{L}'-]{1,40}\s+\p{Lu}[\p{L}'-]{1,40}\b/u.test(content)) add(definite, 'full_name_identifier');
  if (/\b\p{Lu}\p{Ll}{1,30}\s+\p{Lu}\p{Ll}{1,30}\b[^\n]{0,80}\b(?:works? at|employee at|lives? in|from|phone|email|address)\b/u.test(content)) add(review, 'named_person_with_context');
  const month=String.raw`(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)`;
  const birthDate=String.raw`(?:\d{1,2}(?:st|nd|rd|th)?[\/.-]\d{1,2}[\/.-]\d{2,4}|\d{4}-\d{2}-\d{2}|${month}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{1,2}(?:st|nd|rd|th)?\s+${month}\s+\d{4})`;
  const labelledBirth=new RegExp(`\\b(?:my\\s+(?:date of birth|dob)(?:\\s+is)?|date of birth|dob)\\s*[:#-]?\\s*${birthDate}\\b`,'i');
  const firstPersonBirth=new RegExp(`\\b(?:i\\s+was\\s+born(?:\\s+(?:on|in))?)\\s*(?:${birthDate}|\\d{4})\\b`,'i');
  const anonymousBirthWithPlace=new RegExp(`(?:^|[.!?]\\s+)born\\s+on\\s+${birthDate}\\s+in\\s+[A-Z][\\p{L}-]{2,40}\\b`,'iu');
  if(labelledBirth.test(content)||firstPersonBirth.test(content))add(definite,'date_of_birth');
  else if(anonymousBirthWithPlace.test(content))add(review,'possible_date_of_birth');
  const healthCondition=String.raw`(?:adhd|diabetes|cancer|hiv|aids|asthma|epilepsy|depression|bipolar\s+disorder|schizophrenia|tuberculosis|hepatitis|heart\s+disease|hypertension|anxiety)`;
  const firstPersonHealth=new RegExp(`\\b(?:I\\s+(?:was\\s+diagnosed\\s+with|have|suffer\\s+from|take\\s+medication\\s+for|am\\s+taking\\s+medication\\s+for|am\\s+on)\\s+(?:${healthCondition}|antidepressants?)|my\\s+(?:condition|illness|diagnosis|medication|health\\s+condition)\\s+(?:is|includes?)?\\s*(?:${healthCondition}|antidepressants?)|my\\s+(?:therapist|doctor|psychiatrist)\\s+(?:said|says|told\\s+me)\\s+I\\s+(?:have|was\\s+diagnosed\\s+with)\\s+${healthCondition})\\b`,'i');
  if(firstPersonHealth.test(content)||/\b(?:my\s+(?:medical|patient)\s+record|medical\s+diagnosis\s*:\s*|my\s+prescription\s*:)\b/i.test(content))add(definite,'health_information');
  const thirdPartyHealth=new RegExp(`\\b(?:my\\s+(?:father|mother|parent|brother|sister|spouse|partner|child)|Dr\\.\\s*\\p{Lu}[\\p{L}'-]{1,30}(?:\\s+\\p{Lu}[\\p{L}'-]{1,30})?|\\p{Lu}[\\p{Ll}'-]{1,30}\\s+\\p{Lu}[\\p{Ll}'-]{1,30})\\b[^\\n]{0,100}\\b(?:treated|diagnosed|has|had|suffers?\\s+from|for)\\b[^\\n]{0,50}\\b${healthCondition}\\b`,'u');
  if(thirdPartyHealth.test(content))add(review,'third_party_health_information');
  if(/\bI\s+am\s+\d{1,3}\s+years?\s+old\s+and\s+live\s+in\s+\p{Lu}[\p{L}'-]{1,40}\b/iu.test(content))add(review,'age_and_city_quasi_identifier');

  if (inspectStructured(rawValue, PERSONAL_FIELD).length || inspectStructured(content, PERSONAL_FIELD).length) add(definite, 'structured_personal_data');

  if (/\b(?:aadhaar|aadhar|pan number|passport number|home address|street address|medical record|medical diagnosis|payment card|credit card|debit card)\b/i.test(content) && definite.length === 0) add(review, 'sensitive_identifier_context');
  if (/\b(?:my\s+patient\s+record|my\s+diagnosis|my\s+prescription|my\s+medical\s+history)\b/i.test(content) && !definite.includes('health_information')) add(review, 'possible_health_information');
  if (/\b(?:summari[sz]e|review|analyse|analyze)\s+(?:this|the attached|the following)\s+patient\s+diagnosis\b/i.test(content)) add(review, 'possible_health_information');

  return { state:definite.length ? 'reject' : review.length ? 'review_required' : 'clear', definite, review };
}

function exactKeys(value, required, optional = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value).sort();
  const allowed = new Set(required.concat(optional));
  return required.every((key) => Object.prototype.hasOwnProperty.call(value, key)) && keys.every((key) => allowed.has(key));
}

function validateTrustStore(trustStore, now) {
  const required=['version','issued_at','expires_at','authority_scope','data_mode','keys'];
  if(!exactKeys(trustStore,required)||trustStore.version!==TRUST_STORE_VERSION||trustStore.authority_scope!=='software_verification_only'||trustStore.data_mode!=='synthetic_only'||!trustStore.keys||typeof trustStore.keys!=='object'||Array.isArray(trustStore.keys))throw safeError('manifest_trust_unavailable');
  if(!validIso(trustStore.issued_at)||!validIso(trustStore.expires_at)||!validIso(now))throw safeError('manifest_trust_invalid');
  const current=Date.parse(now),issued=Date.parse(trustStore.issued_at),expires=Date.parse(trustStore.expires_at);
  if(expires-issued>TRUST_STORE_MAX_LIFETIME_MS)throw safeError('manifest_trust_lifetime_exceeded');
  if(issued>current||current-issued>MANIFEST_MAX_AGE_MS||Date.parse(trustStore.expires_at)<=current)throw safeError('manifest_trust_stale');
  return trustStore;
}

function verifyReviewAttestation(manifest, trustStore, now) {
  const attestation=manifest.review_attestation;
  if(!attestation||!exactKeys(attestation,['algorithm','key_id','value'])||attestation.algorithm!=='ed25519'||!safeReference(attestation.key_id,160)||!/^[A-Za-z0-9+/]+={0,2}$/.test(String(attestation.value)))throw safeError('review_attestation_invalid');
  const key=trustStore.keys[attestation.key_id];
  if(!key||!exactKeys(key,['public_key','roles','status','not_before','expires_at'],['revoked_at'])||!Array.isArray(key.roles)||!key.roles.includes('review_manifest_signer')||key.status!=='active'||key.revoked_at)throw safeError('review_signing_key_untrusted');
  if(!validIso(key.not_before)||!validIso(key.expires_at)||Date.parse(key.not_before)>Date.parse(now)||Date.parse(key.expires_at)<=Date.parse(now))throw safeError('review_signing_key_expired');
  const payload={manifest_id:manifest.manifest_id,snapshot_at:manifest.snapshot_at,reviews:manifest.reviews};
  let verified=false;try{verified=crypto.verify(null,Buffer.from(canonicalJson(payload)),key.public_key,Buffer.from(attestation.value,'base64'));}catch(_){verified=false;}
  if(!verified)throw safeError('review_attestation_invalid');
  return attestation.key_id;
}

function verifySignedManifest(manifest, manifestType, options = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw safeError(manifestType + '_manifest_required');
  const signature = manifest.signature;
  if (!signature || signature.algorithm !== 'ed25519' || !safeReference(signature.key_id, 160) || typeof signature.value !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(signature.value)) throw safeError(manifestType + '_manifest_signature_invalid');
  if (options.trustedNow != null && options.allowSyntheticTrustedTime !== true) throw safeError('trusted_time_override_forbidden');
  const now = options.trustedNow || new Date().toISOString();
  const trustStore = validateTrustStore(options.trustedManifestKeys,now);
  const key = trustStore.keys[signature.key_id];
  const requiredRole = manifestType === 'consent' ? 'consent_manifest_signer' : manifestType === 'protected' ? 'protected_evaluation_signer' : 'dataset_registry_signer';
  if (!key || !exactKeys(key, ['public_key','roles','status','not_before','expires_at'], ['revoked_at']) || !Array.isArray(key.roles) || !key.roles.includes(requiredRole) || key.status !== 'active' || key.revoked_at) throw safeError('manifest_signing_key_untrusted');
  if (!validIso(key.not_before) || !validIso(key.expires_at)) throw safeError('manifest_signing_key_invalid');
  const publicKey = key.public_key;
  const unsigned = { ...manifest }; delete unsigned.signature;
  let verified = false;
  try { verified = crypto.verify(null, Buffer.from(canonicalJson(unsigned)), publicKey, Buffer.from(signature.value, 'base64')); }
  catch (_) { verified = false; }
  if (!verified) throw safeError(manifestType + '_manifest_signature_invalid');
  if (!validIso(now) || !validIso(manifest.issued_at) || !validIso(manifest.snapshot_at) || !validIso(manifest.expires_at)) throw safeError(manifestType + '_manifest_invalid');
  const nowTime = Date.parse(now), snapshot = Date.parse(manifest.snapshot_at);
  if (Date.parse(key.not_before) > nowTime || Date.parse(key.expires_at) <= nowTime) throw safeError('manifest_signing_key_expired');
  if (Date.parse(manifest.issued_at) > snapshot || snapshot > nowTime || nowTime - snapshot > MANIFEST_MAX_AGE_MS || Date.parse(manifest.expires_at) <= nowTime) throw safeError(manifestType + '_manifest_stale');
  if (options.cutoff !== manifest.snapshot_at) throw safeError('build_cutoff_not_authoritative_snapshot');
  return { unsigned, digest:sha256(canonicalJson(unsigned)), keyId:signature.key_id, keyRole:requiredRole, trustedAt:now };
}

function validateConsentManifest(manifest, cutoff, options = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw safeError('consent_manifest_required');
  const requiredTop = ['version','manifest_type','manifest_id','purpose','issued_at','snapshot_at','expires_at','consents','reviews','review_attestation','signature'];
  if (!exactKeys(manifest, requiredTop) || manifest.version !== MANIFEST_VERSION || manifest.manifest_type !== 'marg_training_consent' || !cleanText(manifest.manifest_id, 160) || manifest.purpose !== TRAINING_PURPOSE) throw safeError('consent_manifest_invalid');
  const trust = verifySignedManifest(manifest, 'consent', { ...options, cutoff });
  if (!Array.isArray(manifest.consents) || !Array.isArray(manifest.reviews)) throw safeError('consent_manifest_invalid');
  const reviewerVerificationKeyId=verifyReviewAttestation(manifest,options.trustedManifestKeys,trust.trustedAt);
  const consents = new Map();
  const reviews = new Map();
  const revokedContentHashes = new Set();
  for (const entry of manifest.consents) {
    const required = ['consent_record_id','subject_id','source_record_id','content_hash','purpose','status','consented_at','policy_version','evidence_ref'];
    if (!exactKeys(entry, required, ['revoked_at','expires_at']) || required.filter((key) => key !== 'content_hash').some((key) => !safeReference(entry[key])) || !/^[a-f0-9]{64}$/.test(String(entry.content_hash)) || !validIso(entry.consented_at) || (entry.revoked_at != null && !validIso(entry.revoked_at)) || (entry.expires_at != null && !validIso(entry.expires_at)) || !['granted','revoked'].includes(entry.status)) throw safeError('consent_manifest_invalid');
    if (entry.status === 'revoked' && !validIso(entry.revoked_at)) throw safeError('consent_manifest_invalid');
    if (consents.has(entry.consent_record_id)) throw safeError('consent_manifest_invalid');
    consents.set(entry.consent_record_id, { ...entry });
    if (entry.status === 'revoked') revokedContentHashes.add(entry.content_hash);
  }
  for (const entry of manifest.reviews) {
    const required = ['review_record_id','reviewer_id','source_record_id','content_hash','status','reviewed_at','policy_version','evidence_ref'];
    if (!exactKeys(entry, required, ['revoked_at']) || required.filter((key) => key !== 'content_hash').some((key) => !safeReference(entry[key])) || !/^[a-f0-9]{64}$/.test(String(entry.content_hash)) || !validIso(entry.reviewed_at) || (entry.revoked_at != null && !validIso(entry.revoked_at)) || !['approved','revoked'].includes(entry.status)) throw safeError('consent_manifest_invalid');
    if (entry.status === 'revoked' && !validIso(entry.revoked_at)) throw safeError('consent_manifest_invalid');
    if (reviews.has(entry.review_record_id)) throw safeError('consent_manifest_invalid');
    reviews.set(entry.review_record_id, { ...entry });
    if (entry.status === 'revoked') revokedContentHashes.add(entry.content_hash);
  }
  return { manifest, consents, reviews, revokedContentHashes, digest:trust.digest, verificationKeyId:trust.keyId, reviewerVerificationKeyId };
}

function validateProtectedManifest(manifest, cutoff, options = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw safeError('protected_manifest_required');
  const requiredTop = ['version','manifest_type','manifest_id','scope','complete','issued_at','snapshot_at','expires_at','test_set_id','record_count','matcher_version','record_ids','input_hashes','content_hashes','near_duplicate_signatures','semantic_signatures','prompt_token_counts','corpus_digest','signature'];
  if (!exactKeys(manifest, requiredTop) || manifest.version !== MANIFEST_VERSION || manifest.manifest_type !== 'marg_protected_evaluation' || manifest.scope !== 'marg_protected_evaluation' || manifest.complete !== true || !cleanText(manifest.manifest_id, 160) || !safeReference(manifest.test_set_id, 160) || manifest.matcher_version !== PROTECTED_MATCHER_VERSION || !Number.isSafeInteger(manifest.record_count) || manifest.record_count < 1) throw safeError('protected_manifest_invalid');
  const trust = verifySignedManifest(manifest, 'protected', { ...options, cutoff });
  const recordIds = Array.isArray(manifest.record_ids) ? manifest.record_ids : [];
  const inputHashes = Array.isArray(manifest.input_hashes) ? manifest.input_hashes : [];
  const contentHashes = Array.isArray(manifest.content_hashes) ? manifest.content_hashes : [];
  const nearSignatures = Array.isArray(manifest.near_duplicate_signatures) ? manifest.near_duplicate_signatures : [];
  const semanticSignatures=Array.isArray(manifest.semantic_signatures)?manifest.semantic_signatures:[];
  const promptTokenCounts=Array.isArray(manifest.prompt_token_counts)?manifest.prompt_token_counts:[];
  if (recordIds.length === 0 || inputHashes.length === 0 || contentHashes.length === 0 || nearSignatures.length === 0 || semanticSignatures.length!==nearSignatures.length || promptTokenCounts.length!==nearSignatures.length) throw safeError('protected_manifest_invalid');
  const hashPattern = /^[a-f0-9]{64}$/;
  if (recordIds.some((item) => !safeReference(item, 160)) || inputHashes.some((item) => !hashPattern.test(String(item))) || contentHashes.some((item) => !hashPattern.test(String(item))) || nearSignatures.some((item) => !/^[a-f0-9]{16}$/.test(String(item))) || semanticSignatures.some((item)=>!/^[a-f0-9]{16}$/.test(String(item))) || promptTokenCounts.some((item)=>!Number.isSafeInteger(item)||item<1||item>4096)) throw safeError('protected_manifest_invalid');
  if ([recordIds,inputHashes,contentHashes,nearSignatures].some((list) => new Set(list.map(String)).size !== list.length)) throw safeError('protected_manifest_invalid');
  const protectedCorpus = { test_set_id:manifest.test_set_id, record_count:manifest.record_count, matcher_version:manifest.matcher_version,
    record_ids:recordIds.slice().sort(), input_hashes:inputHashes.slice().sort(), content_hashes:contentHashes.slice().sort(), near_duplicate_signatures:nearSignatures.slice(), semantic_signatures:semanticSignatures.slice(), prompt_token_counts:promptTokenCounts.slice() };
  if (!hashPattern.test(String(manifest.corpus_digest)) || manifest.corpus_digest !== protectedCorpusDigest(protectedCorpus)) throw safeError('protected_manifest_integrity_failed');
  return {
    manifest,
    recordIds:new Set(recordIds.map((item) => String(item))),
    inputHashes:new Set(inputHashes.map((item) => String(item))),
    contentHashes:new Set(contentHashes.map((item) => String(item))),
    nearSignatures:new Set(nearSignatures.map(String)),
    nearSignatureList:nearSignatures.map(String),
    semanticSignatureList:semanticSignatures.map(String),
    promptTokenCounts:promptTokenCounts.slice(),
    digest:trust.digest,
    verificationKeyId:trust.keyId,
    matcherVersion:manifest.matcher_version,
    recordCount:manifest.record_count,
    corpusDigest:manifest.corpus_digest
  };
}

function protectedCorpusDigest(value) { return sha256(canonicalJson(value)); }

function validateDatasetRegistry(manifest, cutoff, options = {}) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) throw safeError('dataset_registry_required');
  const requiredTop=['version','manifest_type','manifest_id','complete','sequence','issued_at','snapshot_at','expires_at','revoked_content_hashes','datasets','signature'];
  if(!exactKeys(manifest,requiredTop)||manifest.version!==MANIFEST_VERSION||manifest.manifest_type!=='marg_dataset_registry'||manifest.complete!==true||!Number.isSafeInteger(manifest.sequence)||manifest.sequence<1||!safeReference(manifest.manifest_id,160)||!Array.isArray(manifest.datasets)||!Array.isArray(manifest.revoked_content_hashes))throw safeError('dataset_registry_invalid');
  const trust=verifySignedManifest(manifest,'registry',{...options,cutoff});
  const datasets=new Map();
  const revokedContentHashes=new Set(manifest.revoked_content_hashes.map(String));
  if([...revokedContentHashes].some((hash)=>!/^[a-f0-9]{64}$/.test(hash))||revokedContentHashes.size!==manifest.revoked_content_hashes.length)throw safeError('dataset_registry_invalid');
  for(const entry of manifest.datasets){
    const required=['dataset_id','status','membership_digest','content_hashes','updated_at'];
    if(!exactKeys(entry,required)||!safeReference(entry.dataset_id,180)||!['active','withdrawn'].includes(entry.status)||!validIso(entry.updated_at)||!/^[a-f0-9]{64}$/.test(String(entry.membership_digest))||!Array.isArray(entry.content_hashes)||entry.content_hashes.some((hash)=>!/^[a-f0-9]{64}$/.test(String(hash)))||new Set(entry.content_hashes).size!==entry.content_hashes.length)throw safeError('dataset_registry_invalid');
    const membershipDigest=sha256(canonicalJson(entry.content_hashes.slice().sort()));
    if(membershipDigest!==entry.membership_digest||datasets.has(entry.dataset_id))throw safeError('dataset_registry_invalid');
    datasets.set(entry.dataset_id,{...entry,content_hashes:new Set(entry.content_hashes)});
  }
  return{manifest,datasets,revokedContentHashes,digest:trust.digest,verificationKeyId:trust.keyId};
}

function protectedMatch(record, input, output, protectedIndex) {
  if (protectedIndex.recordIds.has(String(record && record.id || ''))) return true;
  if (protectedIndex.inputHashes.has(inputHash(input))) return true;
  if (protectedIndex.contentHashes.has(canonicalContentHash(input, output))) return true;
  const signature = nearDuplicateSignature(input, output),semanticSignature=semanticNearDuplicateSignature(input);
  const maxDistance = Math.floor((1 - NEAR_DUPLICATE_THRESHOLD) * 64);
  if ([...protectedIndex.nearSignatures].some((item) => hammingDistance(item, signature) <= maxDistance)) return true;
  if (protectedIndex.semanticSignatureList.some((item,index)=>{
    const expected=protectedIndex.promptTokenCounts[index],distance=hammingDistance(item,semanticSignature);
    return expected>=5?distance<=maxDistance:(semanticTokens(input).length<=expected+2&&distance<=6);
  }))return true;
  // Wrapped protected prompts are compared using bounded token windows. This
  // catches boilerplate before/after a protected item without storing the
  // protected text in the training repository.
  const rawTokens=canonicalPrompt(input).split(/\s+/).filter(Boolean),semantic=semanticTokens(input);
  for(let protectedIndexPosition=0;protectedIndexPosition<protectedIndex.promptTokenCounts.length;protectedIndexPosition+=1){
    const expected=protectedIndex.promptTokenCounts[protectedIndexPosition];
    for(const length of [...new Set([expected-2,expected-1,expected,expected+1,expected+2].filter((item)=>item>0))]){
      for(let start=0;start+length<=rawTokens.length;start+=1){
        if(hammingDistance(protectedIndex.nearSignatureList[protectedIndexPosition],nearDuplicateSignature(rawTokens.slice(start,start+length).join(' ')))<=maxDistance)return true;
      }
      for(let start=0;expected>=5&&start+length<=semantic.length;start+=1){
        if(hammingDistance(protectedIndex.semanticSignatureList[protectedIndexPosition],semanticNearDuplicateSignature(semantic.slice(start,start+length)))<=maxDistance)return true;
      }
    }
  }
  return false;
}

function consentErrors(record, consentIndex, cutoff, contentHash) {
  const errors = [];
  const provenance = record && record.consent_provenance;
  if (!provenance || typeof provenance !== 'object') return ['consent_provenance_required'];
  const required = ['consent_record_id','subject_id','source_record_id','content_hash','purpose','policy_version','evidence_ref'];
  if (required.some((key) => !cleanText(provenance[key], 300))) return ['consent_provenance_incomplete'];
  if (required.filter((key) => key !== 'content_hash').some((key) => !safeReference(provenance[key])) || !/^[a-f0-9]{64}$/.test(String(provenance.content_hash))) return ['consent_provenance_invalid'];
  const authoritative = consentIndex.consents.get(provenance.consent_record_id);
  if (!authoritative) return ['consent_record_not_found'];
  for (const key of ['subject_id','source_record_id','content_hash','purpose','policy_version','evidence_ref']) {
    if (String(provenance[key]) !== String(authoritative[key])) errors.push('consent_' + key + '_mismatch');
  }
  if (authoritative.purpose !== TRAINING_PURPOSE) errors.push('consent_purpose_invalid');
  if (authoritative.content_hash !== contentHash || provenance.content_hash !== contentHash) errors.push('consent_content_hash_mismatch');
  if (!atOrBefore(authoritative.consented_at, cutoff)) errors.push('consent_not_valid_at_cutoff');
  if (authoritative.expires_at && Date.parse(authoritative.expires_at) <= Date.parse(cutoff)) errors.push('consent_expired');
  if (authoritative.status !== 'granted' || authoritative.revoked_at) errors.push('consent_revoked');
  if (consentIndex.revokedContentHashes.has(contentHash)) errors.push('content_consent_revoked');
  return errors;
}

function reviewErrors(record, consentIndex, cutoff, contentHash) {
  const errors = [];
  const provenance = record && record.review_provenance;
  if (!provenance || typeof provenance !== 'object') return ['review_provenance_required'];
  const required = ['review_record_id','reviewer_id','source_record_id','content_hash','policy_version','evidence_ref'];
  if (required.some((key) => !cleanText(provenance[key], 300))) return ['review_provenance_incomplete'];
  if (required.filter((key) => key !== 'content_hash').some((key) => !safeReference(provenance[key])) || !/^[a-f0-9]{64}$/.test(String(provenance.content_hash))) return ['review_provenance_invalid'];
  const authoritative = consentIndex.reviews.get(provenance.review_record_id);
  if (!authoritative) return ['review_record_not_found'];
  for (const key of ['reviewer_id','source_record_id','content_hash','policy_version','evidence_ref']) {
    if (String(provenance[key]) !== String(authoritative[key])) errors.push('review_' + key + '_mismatch');
  }
  if (authoritative.content_hash !== contentHash || provenance.content_hash !== contentHash) errors.push('review_content_hash_mismatch');
  if (authoritative.status !== 'approved' || authoritative.revoked_at) errors.push('review_revoked');
  if (!atOrBefore(authoritative.reviewed_at, cutoff)) errors.push('review_not_valid_at_cutoff');
  return errors;
}

function provenanceFor(record, consentIndex) {
  const consent = consentIndex.consents.get(record.consent_provenance.consent_record_id);
  const review = consentIndex.reviews.get(record.review_provenance.review_record_id);
  return {
    consent:{ consent_record_id:consent.consent_record_id, subject_id:consent.subject_id, source_record_id:consent.source_record_id, content_hash:consent.content_hash, purpose:consent.purpose, status:consent.status, consented_at:consent.consented_at, policy_version:consent.policy_version, evidence_ref:consent.evidence_ref },
    review:{ review_record_id:review.review_record_id, reviewer_id:review.reviewer_id, source_record_id:review.source_record_id, content_hash:review.content_hash, status:review.status, reviewed_at:review.reviewed_at, policy_version:review.policy_version, evidence_ref:review.evidence_ref }
  };
}

function validate(record, options = {}, index = 0) {
  const errors = [];
  const rawInput = String(record && (record.input || record.prompt) || '').replace(/\u0000/g, '').trim();
  const rawOutput = String(record && (record.ideal_response || record.output || record.response) || '').replace(/\u0000/g, '').trim();
  const input = cleanText(rawInput, MAX_INPUT);
  const output = cleanText(rawOutput, MAX_OUTPUT);
  const contentHash = canonicalContentHash(input, output);
  const recordRef = safeRecordRef(record, index);
  if (!cleanText(record && record.id, 160)) errors.push('id_required');
  if (input.length < 1) errors.push('input_required');
  if (output.length < 1) errors.push('ideal_response_required');
  if (rawInput.length > MAX_INPUT) errors.push('input_too_long');
  if (rawOutput.length > MAX_OUTPUT) errors.push('ideal_response_too_long');
  if (!RIGHTS.has(record && record.rights)) errors.push('training_rights_required');
  if (!record || record.contains_personal_data !== false) errors.push('personal_data_status_must_be_false');

  errors.push(...consentErrors(record || {}, options.consentIndex, options.cutoff, contentHash));
  errors.push(...reviewErrors(record || {}, options.consentIndex, options.cutoff, contentHash));
  if(options.registryIndex&&options.registryIndex.revokedContentHashes&&options.registryIndex.revokedContentHashes.has(contentHash))errors.push('content_registry_revoked');

  // Length is bounded before normalization, decoding and regex scanning. An
  // oversized record is rejected regardless, so scanning its unbounded tail
  // adds denial-of-service risk without making it eligible for inclusion.
  const scanInput = normalizeForScan(rawInput.slice(0, MAX_INPUT + 1));
  const scanOutput = normalizeForScan(rawOutput.slice(0, MAX_OUTPUT + 1));
  const secretKinds = [...new Set(detectSecretKinds(scanInput).concat(detectSecretKinds(scanOutput)))];
  if (secretKinds.length) errors.push('secret_detected');
  const personal = [screenPersonalData(scanInput), screenPersonalData(scanOutput)];
  if (personal.some((item) => item.state === 'reject')) errors.push('personal_data_detected');
  else if (personal.some((item) => item.state === 'review_required')) errors.push('personal_data_review_required');
  if (protectedMatch(record || {}, input, output, options.protectedIndex)) errors.push('protected_evaluation_match');
  if (FORBIDDEN_SOURCE.test(String(record && record.source || ''))) errors.push('evaluation_material_source_forbidden');
  if (!SYNTHETIC_SOURCE.test(String(record && record.source || ''))) errors.push('source_not_synthetic');
  if (!safeReference(record && record.id, 160) || !safeReference(record && (record.group_id || record.id), 160)) errors.push('metadata_identifier_invalid');
  const metadataText = [record && record.source].concat(Array.isArray(record && record.labels) ? record.labels : []).join(' ');
  if (detectSecretKinds(metadataText).length || screenPersonalData(metadataText).state !== 'clear') errors.push('metadata_sensitive_data_detected');

  const uniqueErrors = [...new Set(errors)];
  if (uniqueErrors.length) return { ok:false, recordRef, errors:uniqueErrors };
  return { ok:true, recordRef, normalized:{
    record_ref:recordRef,
    id:cleanText(record.id, 160),
    group_id:cleanText(record.group_id || record.id, 160),
    input,
    ideal_response:output,
    source:cleanText(record.source, 200),
    rights:record.rights,
    labels:Array.isArray(record.labels) ? [...new Set(record.labels.map((item) => cleanText(item, 80)).filter(Boolean))].sort().slice(0, 20) : [],
    prompt_hash:inputHash(input),
    content_hash:contentHash,
    provenance:provenanceFor(record, options.consentIndex)
  } };
}

function buildLeakageGroups(records) {
  const parent = records.map((_, index) => index);
  const find = (value) => parent[value] === value ? value : (parent[value] = find(parent[value]));
  const union = (left, right) => { left = find(left); right = find(right); if (left !== right) parent[Math.max(left, right)] = Math.min(left, right); };
  const byGroup = new Map();
  const byPrompt = new Map();
  const bySourceRecord = new Map();
  records.forEach((record, index) => {
    const keys = [
      [byGroup, canonicalText(record.group_id)],
      [byPrompt, record.prompt_hash],
      [bySourceRecord, record.provenance.consent.source_record_id]
    ];
    for (const [map, key] of keys) {
      if (!key) continue;
      if (map.has(key)) union(index, map.get(key)); else map.set(key, index);
    }
  });
  function promptTokens(record) {
    return new Set(semanticTokens(record.input));
  }
  function similarity(left, right) {
    const unionSet = new Set([...left, ...right]);
    if (!unionSet.size) return 0;
    let intersection = 0; left.forEach((token) => { if (right.has(token)) intersection += 1; });
    return intersection / unionSet.size;
  }
  const tokenSets = records.map(promptTokens),promptSignatures=records.map((record)=>semanticNearDuplicateSignature(record.input));
  const documentFrequency=new Map();
  tokenSets.forEach((tokens)=>tokens.forEach((token)=>documentFrequency.set(token,(documentFrequency.get(token)||0)+1)));
  const commonCutoff=Math.max(4,Math.ceil(records.length*0.10));
  const informativeTokenSets=tokenSets.map((tokens)=>{
    const informative=new Set([...tokens].filter((token)=>(documentFrequency.get(token)||0)<=commonCutoff));
    return informative.size?informative:tokens;
  });
  const inverted = new Map(), candidates = new Set();
  tokenSets.forEach((tokens,index) => tokens.forEach((token) => {
    if(!inverted.has(token))inverted.set(token,[]);
    inverted.get(token).push(index);
  }));
  const addCandidate=(left,right)=>{if(left===right)return;const key=Math.min(left,right)+':'+Math.max(left,right);candidates.add(key);if(candidates.size>MAX_SPLIT_CANDIDATE_PAIRS)throw safeError('split_candidate_limit_exceeded');};
  for(const indexes of inverted.values()){
    // Rare informative tokens use all pairs. Common-token buckets use a
    // deterministic representative/adjacent graph, avoiding quadratic growth
    // while keeping a path between genuinely similar cluster members.
    if(indexes.length<=64){for(let left=0;left<indexes.length;left+=1)for(let right=left+1;right<indexes.length;right+=1)addCandidate(indexes[left],indexes[right]);}
    else for(let index=1;index<indexes.length;index+=1){addCandidate(indexes[0],indexes[index]);addCandidate(indexes[index-1],indexes[index]);}
  }
  const lshBuckets=new Map();
  promptSignatures.forEach((signature,index)=>{for(let band=0;band<4;band+=1){const key=band+':'+signature.slice(band*4,band*4+4);if(!lshBuckets.has(key))lshBuckets.set(key,[]);lshBuckets.get(key).push(index);}});
  for(const indexes of lshBuckets.values())for(let index=1;index<indexes.length;index+=1){addCandidate(indexes[0],indexes[index]);addCandidate(indexes[index-1],indexes[index]);}
  for(const pair of candidates){
    const [left,right]=pair.split(':').map(Number);
    const overlap=[...informativeTokenSets[left]].filter((token)=>informativeTokenSets[right].has(token)).length,smaller=Math.min(informativeTokenSets[left].size,informativeTokenSets[right].size);
    const lexical=similarity(informativeTokenSets[left],informativeTokenSets[right]),semanticClose=hammingDistance(promptSignatures[left],promptSignatures[right])<=8;
    const containment=smaller?overlap/smaller:0;
    const sharedDistinctiveNumber=[...informativeTokenSets[left]].some((token)=>informativeTokenSets[right].has(token)&&/\d/.test(token));
    const strongDistinctiveContainment=(containment>=0.72&&overlap>=3)||(containment>=0.85&&overlap>=2);
    if((lexical>=SPLIT_NEAR_DUPLICATE_THRESHOLD&&overlap>=2)
      ||strongDistinctiveContainment
      ||(containment>=0.60&&overlap>=2&&(semanticClose||sharedDistinctiveNumber)))union(left,right);
  }
  const components = new Map();
  records.forEach((record, index) => {
    const root = find(index);
    if (!components.has(root)) components.set(root, []);
    components.get(root).push(record);
  });
  const issues = new Map();
  const issue = (record, code) => {
    if (!issues.has(record.id)) issues.set(record.id, new Set());
    issues.get(record.id).add(code);
  };
  const byCanonicalPrompt = new Map();
  records.forEach((record) => {
    if (!byCanonicalPrompt.has(record.prompt_hash)) byCanonicalPrompt.set(record.prompt_hash, []);
    byCanonicalPrompt.get(record.prompt_hash).push(record);
  });
  for (const samePrompt of byCanonicalPrompt.values()) {
    if (new Set(samePrompt.map((record) => canonicalText(record.ideal_response))).size > 1) samePrompt.forEach((record) => issue(record, 'contradictory_prompt_responses'));
  }
  for (const component of components.values()) {
    const groups = [...new Set(component.map((record) => canonicalText(record.group_id)))].sort();
    // A newly discovered relationship merges the groups into one deterministic
    // component instead of discarding otherwise valid records. The component
    // may move as a unit, but it can never straddle train/development.
    const leakageGroup = sha256('marg-connected-group-v4\u001f' + groups.join('\u001f'));
    const split = parseInt(leakageGroup.slice(0, 8), 16) % 5 === 0 ? 'development' : 'train';
    component.forEach((record) => { record.leakage_group = leakageGroup; record.relationship_group_ids=groups; record.split = split; });
  }
  issues.stats={candidatePairs:candidates.size,candidateStrategy:'bounded-inverted-index-plus-simhash-lsh-informative-token-union',mergedComponents:[...components.values()].filter((component)=>new Set(component.map((record)=>canonicalText(record.group_id))).size>1).length};
  return issues;
}

function mergeExactDuplicates(records) {
  const byContent = new Map();
  const sorted = records.slice().sort((left, right) => left.id.localeCompare(right.id) || left.content_hash.localeCompare(right.content_hash));
  for (const record of sorted) {
    if (!byContent.has(record.content_hash)) {
      byContent.set(record.content_hash, { ...record, ids:[record.id], group_ids:[record.group_id], sources:record.source ? [record.source] : [], provenance:[record.provenance] });
      continue;
    }
    const kept = byContent.get(record.content_hash);
    kept.ids.push(record.id);
    kept.group_ids.push(record.group_id);
    if (record.source) kept.sources.push(record.source);
    kept.provenance.push(record.provenance);
    kept.labels = [...new Set(kept.labels.concat(record.labels))].sort();
  }
  return [...byContent.values()].map((record) => ({
    ...record,
    ids:[...new Set(record.ids)].sort(),
    group_ids:[...new Set(record.group_ids)].sort(),
    sources:[...new Set(record.sources)].sort(),
    provenance:record.provenance.slice().sort((left, right) => left.consent.consent_record_id.localeCompare(right.consent.consent_record_id))
  })).sort((left, right) => left.id.localeCompare(right.id));
}

function prepare(records, options = {}) {
  if (!Array.isArray(records)) throw safeError('records_array_required');
  const cutoff = options.buildCutoff;
  if (!validIso(cutoff)) throw safeError('build_cutoff_invalid');
  const trustOptions = { trustedManifestKeys:options.trustedManifestKeys, trustedNow:options.trustedNow, allowSyntheticTrustedTime:options.allowSyntheticTrustedTime === true };
  const consentIndex = validateConsentManifest(options.consentManifest, cutoff, trustOptions);
  const protectedIndex = validateProtectedManifest(options.protectedManifest, cutoff, trustOptions);
  const registryIndex = validateDatasetRegistry(options.datasetRegistry, cutoff, trustOptions);
  if (new Set([consentIndex.verificationKeyId,consentIndex.reviewerVerificationKeyId,protectedIndex.verificationKeyId,registryIndex.verificationKeyId]).size!==4) throw safeError('manifest_role_separation_required');
  for(const dataset of registryIndex.datasets.values()){
    if(dataset.status==='active'&&[...new Set([...consentIndex.revokedContentHashes,...registryIndex.revokedContentHashes])].some((hash)=>dataset.content_hashes.has(hash)))throw safeError('previous_dataset_revocation_required');
  }
  const rejected = [];
  const validRecords = [];
  let protectedMatches = 0;
  records.forEach((record, index) => {
    const checked = validate(record, { consentIndex, protectedIndex, registryIndex, cutoff }, index);
    if (!checked.ok) {
      if (checked.errors.includes('protected_evaluation_match')) protectedMatches += 1;
      rejected.push({ record_ref:checked.recordRef, reasons:checked.errors.slice().sort() });
    } else validRecords.push(checked.normalized);
  });
  const splitIssues = buildLeakageGroups(validRecords);
  const splitEligible = validRecords.filter((record) => {
    const issues = splitIssues.get(record.id);
    if (!issues) return true;
    rejected.push({ record_ref:record.record_ref, reasons:[...issues].sort() });
    return false;
  });
  const accepted = mergeExactDuplicates(splitEligible);
  const train = accepted.filter((item) => item.split === 'train');
  const development = accepted.filter((item) => item.split === 'development');
  const leakage = new Map();
  accepted.forEach((item) => {
    if (!leakage.has(item.leakage_group)) leakage.set(item.leakage_group, new Set());
    leakage.get(item.leakage_group).add(item.split);
  });
  const crossingGroups = [...leakage.values()].filter((splits) => splits.size > 1).length;
  if (crossingGroups) throw safeError('leakage_group_crossed_splits');
  const leakageGroupSizes=new Map();
  accepted.forEach((item)=>leakageGroupSizes.set(item.leakage_group,(leakageGroupSizes.get(item.leakage_group)||0)+1));
  const largestGroupSize=Math.max(0,...leakageGroupSizes.values());
  const largestGroupFraction=accepted.length?largestGroupSize/accepted.length:0;
  const splitQualityApplicable=accepted.length>=MIN_SPLIT_QUALITY_RECORDS;
  const splitBlockingIssues=[];
  if(splitQualityApplicable&&development.length===0)splitBlockingIssues.push('development_split_empty');
  if(splitQualityApplicable&&largestGroupFraction>MAX_LEAKAGE_GROUP_FRACTION)splitBlockingIssues.push('leakage_group_too_large');

  const acceptedContentHashes=[...new Set(accepted.map((item)=>item.content_hash))].sort();
  const membershipDigest=sha256(canonicalJson(acceptedContentHashes));
  const datasetId='marg-ft-'+sha256([cutoff,consentIndex.digest,protectedIndex.digest,registryIndex.digest,membershipDigest].join('\u001f')).slice(0,24);

  rejected.sort((left, right) => left.record_ref.localeCompare(right.record_ref));
  const manifest = {
    version:3,
    datasetId,
    buildStatus:splitBlockingIssues.length?'blocked_degenerate_split':rejected.length ? 'completed_with_rejections' : 'completed',
    purpose:'fine_tuning_preparation_only',
    providerCalls:false,
    trainingStarted:false,
    buildCutoff:cutoff,
    acceptedSourceRecords:splitEligible.length,
    acceptedExamples:accepted.length,
    deduplicatedSourceRecords:splitEligible.length - accepted.length,
    rejected:rejected.length,
    train:train.length,
    development:development.length,
    consentValidation:{ status:'software_signature_verified_synthetic_only', manifestId:consentIndex.manifest.manifest_id, manifestDigest:consentIndex.digest, verificationKeyId:consentIndex.verificationKeyId, reviewerVerificationKeyId:consentIndex.reviewerVerificationKeyId, purpose:TRAINING_PURPOSE, snapshotAt:consentIndex.manifest.snapshot_at, organizationalAuthorityVerified:false, realDataExportAllowed:false },
    datasetRegistry:{ status:'signature_verified_complete_snapshot', manifestId:registryIndex.manifest.manifest_id, manifestDigest:registryIndex.digest, verificationKeyId:registryIndex.verificationKeyId, sequence:registryIndex.manifest.sequence, priorDatasets:registryIndex.datasets.size, revokedContentHashes:registryIndex.revokedContentHashes.size },
    membership:{ contentHashCount:acceptedContentHashes.length, contentHashes:acceptedContentHashes, digest:membershipDigest },
    protectedEvaluation:{ status:'signature_verified_external_test_set', manifestId:protectedIndex.manifest.manifest_id, manifestDigest:protectedIndex.digest, verificationKeyId:protectedIndex.verificationKeyId, testSetId:protectedIndex.manifest.test_set_id, recordCount:protectedIndex.recordCount, corpusDigest:protectedIndex.corpusDigest, matcherVersion:protectedIndex.matcherVersion, recordIdCount:protectedIndex.recordIds.size, inputHashCount:protectedIndex.inputHashes.size, contentHashCount:protectedIndex.contentHashes.size, nearSignatureCount:protectedIndex.nearSignatures.size, semanticSignatureCount:protectedIndex.semanticSignatureList.length, nearDuplicateThreshold:NEAR_DUPLICATE_THRESHOLD, checksExecuted:['record_id','input_hash','content_hash','prompt_simhash64','semantic_simhash64','bounded_prompt_windows'], rejectedMatches:protectedMatches, acceptedMatches:0, contentStoredInTrainingOutput:false, semanticParaphraseLimitExplicit:true, limitations:['semantic matching is heuristic; unmeasured distant paraphrases can still be missed'] },
    // Every source record has already passed protectedMatch in validate(). A
    // matched record is rejected before split/deduplication, so repeating the
    // full corpus matcher over accepted records is redundant and costly.
    protectedEvaluationIncluded:false,
    split:{ method:SPLIT_METHOD, version:SPLIT_VERSION, heuristic:true, limitations:['lexical and bounded SimHash grouping can miss unmeasured distant paraphrases','candidate generation is capped'], measuredFixtures:{ round5AuthorWrittenParaphrases:{ provenance:'author-written corpus; detector was fixed against it', pairs:20, grouped:20, groupingRate:1 }, round5UnrelatedControls:{ provenance:'author-written controls; detector was fixed against them', pairs:20, falseMerges:0, falseMergeRate:0 }, reviewerUnseenParaphrases:{ provenance:'reviewer-written unseen set; externally measured and not stored in this repository', pairs:12, grouped:10, groupingRate:10/12 }, round4TemplatedPairs:{ provenance:'author-written regression fixture; detector was fixed against it', pairs:40, grouped:40, groupingRate:1 } }, oneWordOrNumberTemplateVariantsGroupedByDesign:true, leakageGroups:leakage.size, crossingGroups, mergedComponents:splitIssues.stats&&splitIssues.stats.mergedComponents||0, candidatePairs:splitIssues.stats&&splitIssues.stats.candidatePairs||0, candidateStrategy:splitIssues.stats&&splitIssues.stats.candidateStrategy||'none', candidatePairLimit:MAX_SPLIT_CANDIDATE_PAIRS, train:train.length, development:development.length, test:{ kind:'external_protected', testSetId:protectedIndex.manifest.test_set_id, count:protectedIndex.recordCount, usedForOptimization:false, contentIncluded:false }, nearDuplicateThreshold:SPLIT_NEAR_DUPLICATE_THRESHOLD, largestGroupSize, largestGroupFraction, maximumAllowedGroupFraction:MAX_LEAKAGE_GROUP_FRACTION, qualityGateApplicable:splitQualityApplicable, blockingIssues:splitBlockingIssues },
    authorityBoundary:{ softwareSignaturesVerified:true, organizationalConsentAuthorityVerified:false, realUserDataExportEnabled:false, trainingActivationEnabled:false, operatorSuppliedTrust:true, operatorSuppliedRegistry:true, operatorSuppliedClock:true, operatorSuppliedKeyCustody:true, registryCompletenessExternallyVerified:false },
    screening:{
      credential:'pattern based; fixture results are not general accuracy estimates',
      patternBasedNotice:'Credential and PII screening is pattern based and measured at roughly 60–70% recall on phrasings its authors had not seen. It is a first filter only.',
      credentialAuthorFixture:{ fixture:'round4-v1', provenance:'author-written fixture the detector was fixed against; not an independent estimate', positives:30, detected:30, recall:1, negatives:30, falsePositives:0 },
      reviewerRound4:{ fixture:'reviewerRound4', provenance:'reviewer examples promoted to regression tests and then fixed against; all now pass by construction', positives:40, detected:40, recall:1, negatives:30, falsePositives:0 },
      authorFixtureRound5Contaminated:{ fixture:'authorFrozenRound5', provenance:'author-written SHA-256-frozen fixture, but detector cue words matched fixture lines; not a clean single run or independent estimate', contaminated:true, upperBound:true, sha256:'5f35eddc9590ebd89dbbf93ef88794e88095ee4421357d3aec35fab36c4effb2', positives:40, detected:28, recallUpperBound:0.7, negatives:30, falsePositives:0 },
      unseenReviewerMeasurement:{ provenance:'reviewer-measured on 40 positives and 30 negatives the authors had not seen; single measurement, reviewer-written; cases are not stored in this repository', positives:40, detected:24, recall:0.6, negatives:30, falsePositives:0 },
      personalData:'pattern based over the full accepted input length',
      guarantee:false,
      humanReviewRequired:true,
      humanReviewOfEveryNonSyntheticRecordRequired:true,
      realUserExportEnabled:false,
      trainingEnabled:false
    }
  };
  if (manifest.protectedEvaluationIncluded) throw safeError('protected_evaluation_not_excluded');
  return { train, development, rejected, manifest };
}

function parseJsonl(value) {
  return String(value || '').split(/\r?\n/).filter((line) => line.trim()).map((line, index) => {
    try { return JSON.parse(line); }
    catch (_) { throw safeError('invalid_json_line_' + String(index + 1)); }
  });
}

function datasetLines(list) {
  return list.map((item) => JSON.stringify({
    messages:[{ role:'user', content:item.input }, { role:'assistant', content:item.ideal_response }],
    metadata:{ id:item.id, ids:item.ids, group_ids:item.group_ids, sources:item.sources, labels:item.labels, leakage_group:item.leakage_group, provenance:item.provenance }
  })).join('\n') + (list.length ? '\n' : '');
}

function writePrepared(result, directory, options = {}) {
  if (!result || !result.manifest || !['completed','completed_with_rejections'].includes(result.manifest.buildStatus) || result.manifest.protectedEvaluationIncluded !== false || result.manifest.split.crossingGroups !== 0 || result.manifest.consentValidation.status !== 'software_signature_verified_synthetic_only' || result.manifest.datasetRegistry.status !== 'signature_verified_complete_snapshot' || result.manifest.protectedEvaluation.status !== 'signature_verified_external_test_set' || !result.manifest.authorityBoundary || result.manifest.authorityBoundary.realUserDataExportEnabled !== false || result.manifest.authorityBoundary.trainingActivationEnabled !== false) throw safeError('dataset_result_not_writable');
  const target = path.resolve(directory);
  const parent = path.dirname(target);
  fs.mkdirSync(parent, { recursive:true, mode:0o700 });
  if (fs.existsSync(target) && (!fs.statSync(target).isDirectory() || fs.readdirSync(target).length !== 0)) throw safeError('output_directory_not_empty');
  const staging = path.join(parent, '.marg-finetune-staging-' + crypto.randomBytes(12).toString('hex'));
  fs.mkdirSync(staging, { mode:0o700 });
  const payloads = [
    ['train.jsonl', datasetLines(result.train)],
    ['development.jsonl', datasetLines(result.development)],
    ['rejections.json', JSON.stringify(result.rejected, null, 2) + '\n'],
    ['manifest.json', JSON.stringify(result.manifest, null, 2) + '\n']
  ];
  try {
    payloads.forEach(([name, contents], index) => {
      if (typeof options.beforeWrite === 'function') options.beforeWrite({ name, index });
      fs.writeFileSync(path.join(staging, name), contents, { mode:0o600, flag:'wx' });
      fs.chmodSync(path.join(staging, name), 0o600);
    });
    fs.chmodSync(staging, 0o700);
    if (fs.existsSync(target)) fs.rmdirSync(target);
    fs.renameSync(staging, target);
    fs.chmodSync(target, 0o700);
  } catch (_) {
    try { fs.rmSync(staging, { recursive:true, force:true }); } catch (_) {}
    throw safeError('dataset_write_failed');
  }
}

function argument(argv, name) {
  const index = argv.indexOf(name);
  return index === -1 ? '' : argv[index + 1] || '';
}

function readJsonFile(file, errorCode) {
  try { return JSON.parse(fs.readFileSync(path.resolve(file), 'utf8')); }
  catch (_) { throw safeError(errorCode); }
}

function cli(argv) {
  const input = argument(argv, '--input');
  const output = argument(argv, '--output-dir');
  const consent = argument(argv, '--consent-manifest');
  const protectedFile = argument(argv, '--protected-manifest');
  const datasetRegistryFile = argument(argv, '--dataset-registry');
  const trustedKeysFile = argument(argv, '--trusted-manifest-keys');
  const cutoff = argument(argv, '--build-cutoff');
  if (!input || !output || !consent || !protectedFile || !datasetRegistryFile || !trustedKeysFile || !cutoff) throw safeError('required_arguments_missing');
  let records;
  try { records = parseJsonl(fs.readFileSync(path.resolve(input), 'utf8')); }
  catch (error) { throw safeError(error && error.code && /^invalid_json_line_/.test(error.code) ? error.code : 'input_read_failed'); }
  const result = prepare(records, {
    buildCutoff:cutoff,
    consentManifest:readJsonFile(consent, 'consent_manifest_read_failed'),
    protectedManifest:readJsonFile(protectedFile, 'protected_manifest_read_failed'),
    datasetRegistry:readJsonFile(datasetRegistryFile, 'dataset_registry_read_failed'),
    trustedManifestKeys:readJsonFile(trustedKeysFile, 'trusted_manifest_keys_read_failed')
  });
  writePrepared(result, output);
  process.stdout.write(JSON.stringify({ buildStatus:result.manifest.buildStatus, acceptedExamples:result.manifest.acceptedExamples, rejected:result.manifest.rejected }) + '\n');
}

if (require.main === module) {
  try { cli(process.argv.slice(2)); }
  catch (error) { process.stderr.write(String(error && error.code || 'dataset_build_failed') + '\n'); process.exitCode = 1; }
}

module.exports = {
  TRAINING_PURPOSE,
  canonicalPrompt,
  canonicalContentHash,
  inputHash,
  nearDuplicateSignature,
  semanticNearDuplicateSignature,
  semanticTokens,
  protectedCorpusDigest,
  canonicalJson,
  detectSecretKinds,
  screenPersonalData,
  validateConsentManifest,
  validateProtectedManifest,
  validateDatasetRegistry,
  buildLeakageGroups,
  validate,
  prepare,
  parseJsonl,
  writePrepared
};

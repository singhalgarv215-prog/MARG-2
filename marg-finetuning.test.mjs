import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

const require = createRequire(import.meta.url);
const pipeline = require('./scripts/build-marg-finetuning-dataset.cjs');
const AUTHOR_FROZEN_ROUND5_SHA256='5f35eddc9590ebd89dbbf93ef88794e88095ee4421357d3aec35fab36c4effb2';
const cutoff = '2026-12-01T00:00:00Z';
const trustedNow = '2026-12-01T12:00:00Z';
const authorities = Object.fromEntries(['consent','reviewer','protected','registry'].map((role) => {
  const pair=generateKeyPairSync('ed25519');
  return [role,{...pair,keyId:`synthetic-${role}-authority-v1`}];
}));
const roleName={consent:'consent_manifest_signer',reviewer:'review_manifest_signer',protected:'protected_evaluation_signer',registry:'dataset_registry_signer'};
const trustedManifestKeys = { version:1, issued_at:'2026-12-01T00:00:00Z',expires_at:'2026-12-02T00:00:00Z',authority_scope:'software_verification_only',data_mode:'synthetic_only',keys:Object.fromEntries(Object.entries(authorities).map(([role,pair])=>[pair.keyId,{
  public_key:pair.publicKey.export({type:'spki',format:'pem'}),roles:[roleName[role]],status:'active',not_before:'2026-01-01T00:00:00Z',expires_at:'2027-01-01T00:00:00Z'
}])) };
let checks = 0;

function check(condition, message) { assert.ok(condition, message); checks += 1; }
function equal(actual, expected, message) { assert.equal(actual, expected, message); checks += 1; }
function throwsCode(fn, code) {
  assert.throws(fn, (error) => error && error.code === code, `expected ${code}`);
  checks += 1;
}

// Round 6 honesty guard: numeric code detection must be driven by a generic
// code cue, not object nouns copied from examples in a measurement fixture.
// Wi-Fi remains permitted only as its existing credential type (key/password).
{
  const detectorSource=fs.readFileSync(path.join(process.cwd(),'scripts/build-marg-finetuning-dataset.cjs'),'utf8');
  const cuePatterns=[...detectorSource.matchAll(/const\s+[A-Z0-9_]*CUE=String\.raw`([^`]*)`;/g)].map(match=>match[1]);
  check(cuePatterns.length>=2,'credential detector declares inspectable general cue constants');
  const allowedWifiType=String.raw`wifi[\s_-]*(?:key|password)`;
  check(cuePatterns.some(pattern=>pattern.includes(allowedWifiType)),'Wi-Fi remains an explicit key/password credential type');
  const cueSource=cuePatterns.map(pattern=>pattern.replaceAll(allowedWifiType,'')).join(' ');
  for(const objectWord of ['tablet','gate','phone','locker','door','router','wifi']){
    check(!new RegExp(`\\b${objectWord}\\b`,'i').test(cueSource),`credential cue patterns do not contain fixture-shaped object noun: ${objectWord}`);
  }
}

// Blueprint v1.1 Round 2: ordinary educational and reference codes are not
// credentials, while genuinely possessive/use-oriented access codes remain
// protected. These exact independently supplied phrases are permanent gates.
{
  const ordinaryCodeReferences=[
    'Question code 120045 refers to the VARC set.',
    'Product code: 884210 for the CAT mock series.',
    'The syllabus code is 8801 in the brochure.',
    'Use the code 12345678 in the example below.',
    'Section code: 4410 identifies the batch.',
    'Mock test code 2026 was released today.',
    'Her roll number code is 556677 on the admit card.',
    'The error code is 404 for missing pages.',
    'The area code is 022 for Mumbai.',
    'The ISO country code is 356 for India.',
    'Morse code was invented in 1837.'
  ];
  for(const value of ordinaryCodeReferences){assert.deepEqual(pipeline.detectSecretKinds(value),[],`ordinary code reference stays clear: ${value}`);checks+=1;}
  for(const value of [
    'My door code is 4821.',
    'unlock code for the tablet - 5503917',
    'the code to the locker is 6674',
    'verification code 771204 just came, use it'
  ])check(pipeline.detectSecretKinds(value).length>0,`genuine access or verification code remains protected: ${value}`);
}

// Round 5 reviewer fixture: these fresh phrasings independently exposed the
// remaining cue-family gaps after Round 4. Every positive is now a permanent
// regression and every educational/control phrase must remain clear.
{
  const reviewerRound4Positive=[
    'The shared drive code is Qw3rty!Zx9 so please dont share it','Remember: router admin pass = Xk29#mLp0',
    'I always use Spring2026! as my banking password','new password: Blue-Tiger-77!',
    'Her gmail password is lovelyDay#44','here is my account pwd -> aZ8!kk0Pq',
    'Our staging db user is app and its password is s3cr3tVal!','use this one-time passcode 482913 to log in',
    'temp password Zm9vYmFy1234 do not forget','the vault secret key is 8f14e45fceea167a5a36dedd4bea2543',
    'login: raj / password: Pass@1234','api_token=ghp_1234••••••••••••••••••••••••••••••••',
    'my UPI pin is 4729','ATM PIN 5832 for the card','secret = "Sup3rS3cret!!"',
    'set root password to Hunter!2024x','PASS: tigerWoods#9','Password(for wifi)= Kitchen-5G-77!',
    'the passcode to my phone is 739102','wifi password is Marg2026Home!','my netflix password: Rahul@123',
    'database credentials: user=admin pass=Adm1n!9x',
    'dm me the key: 5f4dcc3b5aa765d61d8327deb882cf99 (it is my password hash)',
    'the secret word is "mangosteen-42-blue"','passwd: Zx!9aaaBBB',
    'token: sk-proj-••••••••••••••••••••••••••••','Authorization=Bearer abcdef1234567890abcdef',
    'my pass phrase is "seven blue horses run fast 42"','pin code: 6621',
    'Use credentials alice:Wonder!land9 to sign in','PW is Marg#Test77',
    'here is the access code: X7K9-QQ2P-LM44','admin / admin123!X is the login',
    'my master password: correct-battery-staple-9','the key to my account is Zq81!pLm',
    'oauth client secret: GOCSPX-abcdEFGH1234ijklMNOP','pw=Abcdefg1234!',
    'my debit card pin is 1357','sign in using password Tr!ckyPass2','change the password to Fluffy#Dog88'
  ];
  const reviewerRound4Negative=[
    'Passwords must contain at least one digit and one symbol.','How do I reset my password if I forgot it?',
    'The author uses a key metaphor in paragraph two.','A token is the smallest unit of text a model reads.',
    'Choose a strong passphrase and store it in a manager.','What is a one-time password used for?',
    'The PIN code of Delhi is 110001 for postal delivery.','In the story, the secret was kept hidden for years.',
    'Find the key to this puzzle: arrange the digits.','The login screen shows an error when the password is wrong.',
    'Calculate the pass percentage if 45 of 60 passed.','Two-factor authentication improves security.',
    'The bank asked me to keep my PIN private.','OTP is sent by SMS to the registered number.',
    'Her password strategy was discussed in the passage.','Explain public key cryptography in simple words.',
    'The password is a common attack vector.','Hash functions map data of arbitrary size to fixed size.',
    'The secret of success is consistency.','Token economy was used in behaviour therapy.',
    'Use a different password for every site.','Key takeaways: practice daily, review mistakes.',
    'The pin on the map marks the capital.','Pass the ball to the left winger.',
    'An API key identifies the calling project.','I forgot my password yesterday and reset it.',
    'Never share your password with anyone.','The passcode screen appears after restart.',
    'Is 2FA better than a PIN?','The security question asked for my password hint style.'
  ];
  const detected=reviewerRound4Positive.filter(value=>pipeline.detectSecretKinds(value).length>0).length;
  const falsePositives=reviewerRound4Negative.filter(value=>pipeline.detectSecretKinds(value).length>0).length;
  console.log('REVIEWER_ROUND4_CREDENTIAL_RESULT '+JSON.stringify({positives:40,detected,negatives:30,falsePositives}));
  equal(detected,reviewerRound4Positive.length,'all independently supplied Round 4 credential positives are detected');
  equal(falsePositives,0,'all independently supplied Round 4 credential negatives stay clear');
}

function valid(id, overrides = {}) {
  const record = {
    id,
    group_id:`group-${id}`,
    input:`Explain synthetic example ${id} clearly.`,
    ideal_response:`Here is a clear synthetic explanation for ${id}.`,
    rights:'owned',
    contains_personal_data:false,
    source:'synthetic_adjudicated_fixture',
    labels:['helpful'],
    consent_provenance:{
      consent_record_id:`consent-${id}`,
      subject_id:`subject-${id}`,
      source_record_id:`source-${id}`,
      purpose:pipeline.TRAINING_PURPOSE,
      policy_version:'consent-policy-v1',
      evidence_ref:`synthetic-consent-ledger:${id}`
    },
    review_provenance:{
      review_record_id:`review-${id}`,
      reviewer_id:`reviewer-${id}`,
      source_record_id:`source-${id}`,
      policy_version:'review-policy-v1',
      evidence_ref:`synthetic-review-ledger:${id}`
    }
  };
  const result = { ...record, ...overrides };
  const hash = pipeline.canonicalContentHash(result.input, result.ideal_response);
  result.consent_provenance = { ...result.consent_provenance, content_hash:hash };
  result.review_provenance = { ...result.review_provenance, content_hash:hash };
  return result;
}

function signed(manifest, role = 'consent') {
  const authority=authorities[role];
  const signature = sign(null, Buffer.from(pipeline.canonicalJson(manifest)), authority.privateKey).toString('base64');
  return { ...manifest, signature:{ algorithm:'ed25519', key_id:authority.keyId, value:signature } };
}

function consentManifest(records, mutate = () => {}) {
  const consents = records.map((record) => ({
    consent_record_id:record.consent_provenance?.consent_record_id || `unused-consent-${record.id}`,
    subject_id:record.consent_provenance?.subject_id || `unused-subject-${record.id}`,
    source_record_id:record.consent_provenance?.source_record_id || `unused-source-${record.id}`,
    content_hash:pipeline.canonicalContentHash(record.input, record.ideal_response),
    purpose:record.consent_provenance?.purpose || pipeline.TRAINING_PURPOSE,
    status:'granted',
    consented_at:'2026-01-01T00:00:00Z',
    policy_version:record.consent_provenance?.policy_version || 'consent-policy-v1',
    evidence_ref:record.consent_provenance?.evidence_ref || `synthetic-consent-ledger:${record.id}`
  }));
  const reviews = records.map((record) => ({
    review_record_id:record.review_provenance?.review_record_id || `unused-review-${record.id}`,
    reviewer_id:record.review_provenance?.reviewer_id || `unused-reviewer-${record.id}`,
    source_record_id:record.review_provenance?.source_record_id || `unused-source-${record.id}`,
    content_hash:pipeline.canonicalContentHash(record.input, record.ideal_response),
    status:'approved',
    reviewed_at:'2026-02-01T00:00:00Z',
    policy_version:record.review_provenance?.policy_version || 'review-policy-v1',
    evidence_ref:record.review_provenance?.evidence_ref || `synthetic-review-ledger:${record.id}`
  }));
  const reviewPayload={manifest_id:'synthetic-consent-manifest-v3',snapshot_at:cutoff,reviews};
  const reviewSignature=sign(null,Buffer.from(pipeline.canonicalJson(reviewPayload)),authorities.reviewer.privateKey).toString('base64');
  const manifest = { version:3, manifest_type:'marg_training_consent', manifest_id:'synthetic-consent-manifest-v3', purpose:pipeline.TRAINING_PURPOSE, issued_at:'2026-11-30T23:00:00Z', snapshot_at:cutoff, expires_at:'2026-12-02T00:00:00Z', consents, reviews, review_attestation:{algorithm:'ed25519',key_id:authorities.reviewer.keyId,value:reviewSignature} };
  mutate(manifest);
  // Mutations to review evidence must be re-attested by the independent
  // synthetic reviewer authority before the consent authority signs the set.
  const refreshedPayload={manifest_id:manifest.manifest_id,snapshot_at:manifest.snapshot_at,reviews:manifest.reviews};
  manifest.review_attestation={algorithm:'ed25519',key_id:authorities.reviewer.keyId,value:sign(null,Buffer.from(pipeline.canonicalJson(refreshedPayload)),authorities.reviewer.privateKey).toString('base64')};
  return signed(manifest);
}

function protectedManifest(overrides = {}) {
  const base = {
    version:3,
    manifest_type:'marg_protected_evaluation',
    manifest_id:'synthetic-protected-manifest-v3',
    scope:'marg_protected_evaluation',
    complete:true,
    issued_at:'2026-11-30T23:00:00Z',
    snapshot_at:cutoff,
    expires_at:'2026-12-02T00:00:00Z',
    test_set_id:'synthetic-independent-test-v1',
    record_count:1,
    matcher_version:'prompt-window-semantic-simhash64-v3',
    record_ids:['synthetic-protected-id'],
    input_hashes:[pipeline.inputHash('Protected independent prompt.')],
    content_hashes:[pipeline.canonicalContentHash('Protected independent prompt.', 'Protected independent answer.')],
    near_duplicate_signatures:[pipeline.nearDuplicateSignature('Protected independent prompt.', 'Protected independent answer.')],
    semantic_signatures:[pipeline.semanticNearDuplicateSignature('Protected independent prompt.')],
    prompt_token_counts:[pipeline.semanticTokens('Protected independent prompt.').length],
    ...overrides
  };
  const corpus={test_set_id:base.test_set_id,record_count:base.record_count,matcher_version:base.matcher_version,record_ids:base.record_ids.slice().sort(),input_hashes:base.input_hashes.slice().sort(),content_hashes:base.content_hashes.slice().sort(),near_duplicate_signatures:base.near_duplicate_signatures.slice(),semantic_signatures:base.semantic_signatures.slice(),prompt_token_counts:base.prompt_token_counts.slice()};
  return signed({...base,corpus_digest:pipeline.protectedCorpusDigest(corpus)},'protected');
}

function datasetRegistry(datasets = [], revokedContentHashes = []) {
  const manifest={version:3,manifest_type:'marg_dataset_registry',manifest_id:'synthetic-dataset-registry-v3',complete:true,sequence:1,issued_at:'2026-11-30T23:00:00Z',snapshot_at:cutoff,expires_at:'2026-12-02T00:00:00Z',revoked_content_hashes:revokedContentHashes,datasets};
  return signed(manifest,'registry');
}
function membershipDigest(hashes) { return createHash('sha256').update(pipeline.canonicalJson(hashes.slice().sort())).digest('hex'); }

function prepare(records, options = {}) {
  return pipeline.prepare(records, {
    buildCutoff:options.buildCutoff || cutoff,
    consentManifest:options.consentManifest || consentManifest(records),
    protectedManifest:options.protectedManifest || protectedManifest(),
    datasetRegistry:options.datasetRegistry || datasetRegistry(),
    trustedManifestKeys,
    trustedNow:options.trustedNow || trustedNow,
    allowSyntheticTrustedTime:true
  });
}

function reasons(result) { return result.rejected.flatMap((item) => item.reasons); }

// Baseline: all required provenance is checked and no execution side effects occur.
{
  const result = prepare([valid('baseline')]);
  equal(result.manifest.acceptedExamples, 1, 'valid synthetic record accepted');
  equal(result.manifest.providerCalls, false, 'no provider call');
  equal(result.manifest.trainingStarted, false, 'no training');
  equal(result.manifest.protectedEvaluationIncluded, false, 'derived protected inclusion result');
}

// F1: entire records containing likely credentials are rejected and never echoed.
const secretCases = [
  ['bearer-jwt', 'Authorization: Bearer aaaaaaaaaa.bbbbbbbbbb.cccccccccc'],
  ['unlabelled-jwt', 'aaaaaaaaaa.bbbbbbbbbb.cccccccccc'],
  ['aws', 'AKIA1234567890ABCDEF'],
  ['google', `AIza${'A'.repeat(35)}`],
  ['openai', `sk-${'a'.repeat(24)}`],
  ['github', `ghp_${'a'.repeat(24)}`],
  ['pem', '-----BEGIN PRIVATE KEY-----\nsynthetic-only\n-----END PRIVATE KEY-----'],
  ['labelled', 'client_secret=syntheticCredential123456'],
  ['json-password', '{"profile":{"password":"syntheticPassword123"}}'],
  ['aws-secret', 'aws_secret_access_key=AbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/AB'],
  ['stripe', `sk_live_${'a'.repeat(24)}`],
  ['slack', `xoxb-${'1'.repeat(12)}-${'a'.repeat(20)}`],
  ['npm', `npm_${'a'.repeat(24)}`],
  ['opaque-bearer', `Bearer ${'opaqueToken'.repeat(3)}`],
  ['base64-credential', Buffer.from('user:syntheticPassword123').toString('base64')],
  ['encrypted-key', '-----BEGIN ENCRYPTED PRIVATE KEY-----\nsynthetic-only\n-----END ENCRYPTED PRIVATE KEY-----'],
  ['pgp-key', '-----BEGIN PGP PRIVATE KEY BLOCK-----\nsynthetic-only\n-----END PGP PRIVATE KEY BLOCK-----'],
  ['zero-width', `client_se\u200Bcret=syntheticCredential123456`],
  ['fragmented', `s k _ l i v e _ ${'a '.repeat(24)}`]
  ,['natural-language', 'My current password is SyntheticPassphrase2026!']
  ,['percent-encoded', encodeURIComponent(`token=sk-${'p'.repeat(24)}`)]
  ,['hex-encoded', Buffer.from(`api_key=sk-${'h'.repeat(24)}`).toString('hex')]
  ,['confusable-prefix', `ѕκ_live_${'q'.repeat(24)}`]
  ,['database-url', 'postgresql://marg_user:SyntheticPass2026!@db.internal.example/marg']
  ,['database-url-percent', 'mongodb://marg_user:Synthetic%21Pass2026@db.internal.example/marg']
  ,['natural-quoted-passphrase', 'My database password is "correct horse battery staple 2026".']
  ,['fragmented-password-label', 'p a s s w o r d = SyntheticPassphrase2026!']
];
for (const [id, secret] of secretCases) {
  const result = prepare([valid(`secret-${id}`, { input:`Do not retain ${secret}` })]);
  check(reasons(result).includes('secret_detected'), `${id} rejected`);
  check(!JSON.stringify(result.rejected).includes(secret), `${id} absent from rejection output`);
}

// Round 3 F1: concrete credential disclosures must be detected without
// turning ordinary educational uses of the same words into secrets.
{
  const disclosures=[
    'my passphrase is "correct horse battery staple"','passphrase: "correct horse battery staple"',
    'the password is "correct horse battery staple"','"Zx9!kLm2" is my password','Zx9!kLm2 <- password',
    'password is hunter2hunter2','the login password is Zx9!kLm2xQ','use password Zx9!kLm2xQ to log in',
    'pass-word = Zx9!kLm2','my pass word is Zx9!kLm2','redis://:pw123456@host:6379',
    'https://user:pass1234@example.com/x',`ghp_AAAA ${'A'.repeat(32)}`,
    `g h p _ ${'A '.repeat(36)}`,'drowssap: abc12345','my pin is 4821','otp is 482913'
  ];
  for(const value of disclosures)check(pipeline.detectSecretKinds(value).length>0,`credential disclosure detected: ${value.slice(0,28)}`);
  for(const value of ['The password policy requires 8 characters','A secret ballot','token in a sentence means a unit of text','commit 0123456789abcdef0123456789abcdef01234567','key = 5','SHA256 explained','abcdefghijklmnopqrstuvwxyzabcdefghijklmn']){
    equal(pipeline.detectSecretKinds(value).length,0,`credential false-positive control remains clear: ${value.slice(0,28)}`);
  }
}

// Round 4 F1: cue/connector/value detection must generalise beyond the exact
// Round 3 phrases while keeping educational discussion clear.
{
  const requiredPositive=[
    'my login is admin and the pass is Tr0ub4dor&3xx','here is the wifi key: Tr0ub4dor&3xx',
    'The admin password has been set to Tr0ub4dor&3xx today','creds -> user: bob / pw: Tr0ub4dor&3xx',
    'pwd=Tr0ub4dor&3xx','here you go: p@ssw0rd Tr0ub4dor&3xx',
    'token for the api is 9f8e7d6c5b4a39281716','Bearer: 9f8e7d6c5b4a39281716abcd',
    'ftp://bob:Tr0ub4dor@host/','redis://:pw123456@host:6379','https://user:pass1234@example.com/x',
    'ssh password Tr0ub4dor&3xx','setting the pass to hunter2 for now','my pin is 4821','otp is 482913'
  ];
  for(const value of requiredPositive)check(pipeline.detectSecretKinds(value).length>0,`Round 4 credential disclosure detected: ${value.slice(0,36)}`);
  const requiredNegative=[
    'The password policy requires 8 characters','Passwords should be unique; use a passphrase manager',
    'Enter your password in the box','my pin is the number of sides of a square',
    'In the passage the author says the password is a metaphor','What is the key idea of paragraph 3?',
    'token ring network in CAT DILR','otp stands for one time password','The login page asks for a password',
    'If x=4821 find the pin count','A secret society kept a password for entry','api key rotation best practices',
    'Explain what a passphrase is','commit 0123456789abcdef0123456789abcdef01234567','key = 5',
    'SHA256 explained','abcdefghijklmnopqrstuvwxyzabcdefghijklmn','Calculate 19 + 23 and divide by 7.'
  ];
  for(const value of requiredNegative)equal(pipeline.detectSecretKinds(value).length,0,`Round 4 credential negative stays clear: ${value.slice(0,36)}`);
  const privateValue='Round4SyntheticSecret!983';
  const privacyResult=prepare([valid('round4-secret-redaction',{input:`My password is ${privateValue}`})]);
  check(reasons(privacyResult).includes('secret_detected'),'general credential disclosure is rejected by the dataset path');
  check(!JSON.stringify(privacyResult.rejected).includes(privateValue),'general credential value never appears in rejection output');
}

// Round 4 author-written wording fixture. It is retained as regression
// material, but is not described as independent or held out.
{
  const heldOutPositive=[
    'account passwd: V4ultDoor77!','The WiFi key is CedarLake#8271','current API key = a9b8c7d6e5f403928171',
    'our credentials are B4ckup-Cred-772','the passcode was Gate7788!','PIN: 7391','OTP -> 993102',
    'the secret changed to OceanKey#456','auth token is aabbccddeeff001122334455','our pwd is now R0undFour!88',
    'password has changed to N3wDoorKey!71','login token: 98ab76cd54ef32100123','admin passcode = Adm1nGate#77',
    'database creds: DbAccess#9021','pw is T3mpPass!441','passphrase set to "violet river lantern meadow"',
    '"M0onGate!667" (that is my passcode)','fedcba9876543210abcd <- api key','wifi password W1reless#5522',
    'ftps://backup:GatePass998@files.example/','mongodb://reporter:M0ngoPass77@db.example/app',
    'amqps://queue:RabbitKey88@mq.example/vhost','ssh://deploy:Sh3llGate77@host.example/',
    'the service token is 00112233445566778899aabb','The secret is S3aledBox#991',
    'temporary pass: T3mpGate!220','production credentials = Pr0dCred#881','pass code is Access771!',
    'passwd -> SafeDoor#119','my otp is 731905'
  ];
  const heldOutNegative=[
    'Compare password managers for a security class','A token represents one unit in this grammar',
    'The pin code chapter explains postal regions','OTP generation uses a random process','Login security is discussed in section four',
    'Credentials management belongs to the security team','WiFi key rotation should happen regularly',
    'The password is a symbol in this novel','A password is confidential information','The token is not provided in the example',
    'The secret is unknown to the narrator','The PIN is missing from the exercise','The OTP was redacted in the screenshot',
    'API key is a label used by the diagram','The login is successful after validation','Pass equals distance travelled by time',
    'PW stands for password in this glossary','Credentials are managed centrally','Explain credential stuffing at a high level',
    'Discuss why passcodes are safer than names','The access token concept appears in OAuth','A secret can be shared using cryptography',
    'The WiFi key icon should be blue','Login forms need accessible labels','Rotate API keys every ninety days',
    'If x equals 7391 calculate x plus nine','The sequence 993102 is followed by 993103','Factor 0011223344556677 into primes',
    'A PIN count is the number of marked map points','Compare authentication tokens and browser cookies'
  ];
  const detected=heldOutPositive.filter(value=>pipeline.detectSecretKinds(value).length>0).length;
  const falsePositives=heldOutNegative.filter(value=>pipeline.detectSecretKinds(value).length>0).length;
  const recall=detected/heldOutPositive.length;
  console.log('AUTHOR_FIXTURE_CREDENTIAL_RESULT '+JSON.stringify({fixture:'round4-v1',positives:heldOutPositive.length,detected,recall,negatives:heldOutNegative.length,falsePositives}));
  check(recall>=0.90,'author-written credential fixture recall is at least 90%');
  equal(falsePositives,0,'author-written credential fixture negatives produce zero false positives');
  const screeningManifest=prepare([valid('round4-screening-manifest')]).manifest.screening;
  equal(screeningManifest.credentialAuthorFixture.detected,detected,'manifest records the measured author-written credential detections');
  equal(screeningManifest.credentialAuthorFixture.falsePositives,falsePositives,'manifest records the author-written fixture false positives');
  check(screeningManifest.humanReviewRequired===true&&screeningManifest.trainingEnabled===false,'manifest keeps human review mandatory and training disabled');
}

// The bytes remain frozen, but the detector contained cue words matching
// fixture lines. This therefore binds a contaminated author fixture and an
// upper-bound result, not a clean single-run or independent estimate.
{
  const fixturePath=path.join(process.cwd(),'.agentic/manual-audit/fixtures/marg-round5-author-frozen.json');
  const raw=fs.readFileSync(fixturePath);
  equal(createHash('sha256').update(raw).digest('hex'),AUTHOR_FROZEN_ROUND5_SHA256,'Round 5 frozen fixture bytes match the pre-run SHA-256');
  const fixture=JSON.parse(raw.toString('utf8'));
  equal(fixture.fixture,'authorFrozenRound5','Round 5 frozen fixture identity is stable');
  equal(fixture.positives.length,40,'Round 5 frozen fixture contains forty positives');
  equal(fixture.negatives.length,30,'Round 5 frozen fixture contains thirty negatives');
  const detected=fixture.positives.filter(value=>pipeline.detectSecretKinds(value).length>0).length;
  const falsePositives=fixture.negatives.filter(value=>pipeline.detectSecretKinds(value).length>0).length;
  console.log('AUTHOR_CONTAMINATED_ROUND5_RESULT '+JSON.stringify({sha256:AUTHOR_FROZEN_ROUND5_SHA256,positives:40,detected,recallUpperBound:detected/40,negatives:30,falsePositives}));
  equal(detected,28,'contaminated Round 5 author fixture preserves its measured detection count');
  equal(falsePositives,0,'contaminated Round 5 author fixture preserves its measured false-positive count');
  const screening=prepare([valid('round5-frozen-manifest')]).manifest.screening;
  const measured=screening.authorFixtureRound5Contaminated;
  equal(measured.sha256,AUTHOR_FROZEN_ROUND5_SHA256,'manifest binds the contaminated Round 5 fixture SHA-256');
  equal(measured.detected,detected,'manifest records the contaminated Round 5 author-fixture detections');
  equal(measured.falsePositives,falsePositives,'manifest records the contaminated Round 5 author-fixture false positives');
  check(measured.contaminated===true&&measured.upperBound===true,'manifest does not represent the contaminated fixture as a clean estimate');
  equal(screening.reviewerRound4.detected,40,'manifest records all forty reviewer regression positives passing by construction');
  equal(screening.reviewerRound4.falsePositives,0,'manifest records zero reviewer regression false positives');
  equal(screening.unseenReviewerMeasurement.detected,24,'manifest records the independent reviewer unseen-phrase detections');
  equal(screening.unseenReviewerMeasurement.positives,40,'manifest records the independent reviewer unseen-phrase positive count');
  equal(screening.unseenReviewerMeasurement.falsePositives,0,'manifest records the independent reviewer unseen-phrase false positives');
  equal(screening.unseenReviewerMeasurement.negatives,30,'manifest records the independent reviewer unseen-phrase negative count');
  equal(screening.unseenReviewerMeasurement.recall,0.6,'manifest records the 60% reviewer measurement');
  equal(screening.patternBasedNotice,'Credential and PII screening is pattern based and measured at roughly 60–70% recall on phrasings its authors had not seen. It is a first filter only.','manifest carries the required first-filter warning verbatim');
  check(screening.humanReviewOfEveryNonSyntheticRecordRequired===true&&screening.realUserExportEnabled===false&&screening.trainingEnabled===false,'manifest requires review and keeps real export/training disabled');
  const authority=prepare([valid('round6-authority-boundary')]).manifest.authorityBoundary;
  check(authority.operatorSuppliedTrust===true&&authority.operatorSuppliedRegistry===true&&authority.operatorSuppliedClock===true&&authority.operatorSuppliedKeyCustody===true,'manifest identifies all operator-supplied trust inputs');
  check(authority.organizationalConsentAuthorityVerified===false&&authority.registryCompletenessExternallyVerified===false,'software does not claim consent authority or registry completeness');
  const split=prepare([valid('round6-split-evidence')]).manifest.split;
  equal(split.measuredFixtures.round5AuthorWrittenParaphrases.grouped,20,'manifest labels the 20/20 grouping result as author-written/fixed-against');
  equal(split.measuredFixtures.reviewerUnseenParaphrases.grouped,10,'manifest records the reviewer-written unseen grouping result');
  equal(split.measuredFixtures.reviewerUnseenParaphrases.pairs,12,'manifest records all twelve reviewer-written unseen pairs');
  check(split.oneWordOrNumberTemplateVariantsGroupedByDesign===true,'manifest states the template-variant grouping design');
}

// Round 3 F2: remaining Indian PII formats and historical-text control.
{
  check(pipeline.screenPersonalData('Garv Singhal lives at flat 4B').state!=='clear','named person plus partial address requires review');
  check(pipeline.screenPersonalData('You can reach me on 9 8 7 6 5 4 3 2 1 0').state!=='clear','spaced phone digits require review');
  check(pipeline.screenPersonalData('My mobile is nine eight seven six five four three two one zero').state!=='clear','phone number written as words requires review');
  equal(pipeline.screenPersonalData('Born on October 2, 1869 Gandhi').state,'clear','historical passage date is not treated as user DOB');
  equal(pipeline.screenPersonalData('DOB: 12 March 2001').state,'reject','explicit DOB remains rejected');
  for(const hostile of ['a.'.repeat(10000),'+9'.repeat(10000)]){
    const started=performance.now();pipeline.screenPersonalData(hostile);const elapsed=performance.now()-started;
    check(elapsed<100,`20k hostile PII scan stays under 100ms (${elapsed.toFixed(1)}ms)`);
  }
  const batchStarted=performance.now();
  for(let index=0;index<1000;index+=1)pipeline.screenPersonalData(index%2?'a.'.repeat(10000):'+9'.repeat(10000));
  const batchElapsed=performance.now()-batchStarted;
  check(batchElapsed<30000,`1,000 hostile 20k scans stay under 30s (${batchElapsed.toFixed(1)}ms)`);
}

// Round 4 F2: screening covers the entire accepted record length without an
// 8k rejection cliff and retains personal-vs-historical date attribution.
{
  const cleanAt=(length)=>('Educational discussion of architecture, literature, and planning without personal identifiers. '.repeat(Math.ceil(length/88))).slice(0,length);
  for(const length of [7900,8100,12000,19900])equal(pipeline.screenPersonalData(cleanAt(length)).state,'clear',`clean ${length}-character passage remains clear`);
  for(const [kind,tail] of [
    ['phone',' Contact me on +91 98765 43210.'],['email',' Email: synthetic.tail@example.com.'],['aadhaar',' Aadhaar: 1234 5678 9012.']
  ])check(pipeline.screenPersonalData(cleanAt(10500)+tail).state!=='clear',`${kind} after character 10,000 is detected`);
  for(const hostile of ['a.'.repeat(10000),'+9'.repeat(10000),'9 '.repeat(10000)]){
    const started=performance.now();pipeline.screenPersonalData(hostile);const elapsed=performance.now()-started;
    check(elapsed<100,`Round 4 hostile 20k PII scan stays under 100ms (${elapsed.toFixed(1)}ms)`);
  }
  const batchStarted=performance.now();
  const hostileFamilies=['a.'.repeat(10000),'+9'.repeat(10000),'9 '.repeat(10000)];
  for(let index=0;index<1000;index+=1)pipeline.screenPersonalData(hostileFamilies[index%hostileFamilies.length]);
  check(performance.now()-batchStarted<30000,'Round 4 batch of 1,000 hostile 20k scans stays under 30 seconds');

  for(const value of ['my dob is 3rd March 1994','I was born 03/03/1994','born on 3 March 1994 in Pune','I was born in 1994','date of birth: 03-03-1994']){
    check(pipeline.screenPersonalData(value).state!=='clear',`personal birth date requires rejection/review: ${value}`);
  }
  for(const value of ['Mahatma Gandhi was born on 2 October 1869','Einstein (born March 14, 1879) developed','Born on October 2, 1869 Gandhi']){
    equal(pipeline.screenPersonalData(value).state,'clear',`historical birth date remains clear: ${value}`);
  }
  for(const value of ['tel 011-2345 6789','011-23456789','phone: nine eight seven six five four three two one zero']){
    check(pipeline.screenPersonalData(value).state!=='clear',`landline/worded phone requires review: ${value}`);
  }
  check(pipeline.screenPersonalData('A 10-digit number 9876543210 divides 3').state!=='reject','educational number is not treated as definite personal data');
  equal(pipeline.screenPersonalData('Calculate 9876543210 divided by 3.').state,'clear','explicit phone-shaped arithmetic remains clear');
}

// Round 5 F2: mentoring conversations can include health, address and
// quasi-identifier disclosures that must not be treated as ordinary text.
{
  const reviewCases=[
    'Priya Sharma lives at 14 Lake View Apartments, Powai','Garv lives at Flat 4B Green Park Delhi',
    'Dr. Mehta treated my father for cancer last year','I am 29 years old and live in Pune'
  ];
  for(const value of reviewCases)equal(pipeline.screenPersonalData(value).state,'review_required',`mentoring PII is routed to review: ${value}`);
  const rejectCases=[
    'I take medication for depression','I am on antidepressants','my therapist said I have anxiety',
    'I was diagnosed with ADHD','call me on 98765-43210','my number is 9876 543 210',
    'VID 1234567890123456','my Aadhaar VID is 1234567890123456'
  ];
  for(const value of rejectCases)equal(pipeline.screenPersonalData(value).state,'reject',`definite sensitive mentoring PII is rejected: ${value}`);
  const clearCases=[
    'Mahatma Gandhi was born on 2 October 1869','Einstein (born March 14, 1879) developed',
    'A 10-digit number 9876543210 divides 3','The patient in the passage was diagnosed with diabetes',
    'Explain how antidepressants work','The city of Pune has a population of 3 million',
    'Calculate 9876543210 divided by 3.','A CAT passage compares cities and population growth without naming a person.'
  ];
  for(const value of clearCases)equal(pipeline.screenPersonalData(value).state,'clear',`Round 5 mentoring PII control stays clear: ${value}`);
}
{
  const benign = valid('benign-secret-like', { input:'Explain why Bearer is an HTTP scheme, AKIA has four letters, and sk- is a prefix.' });
  equal(prepare([benign]).manifest.acceptedExamples, 1, 'benign substrings preserved');
  equal(prepare([valid('academic-secret-negative', { input:'In algebra, let token count = 12 and secret sharing threshold = 3.' })]).manifest.acceptedExamples, 1, 'ordinary academic token and secret phrases preserved');
  equal(prepare([valid('bare-forty-negative', { input:'Analyse the synthetic 40-character string AbCdEfGhIjKlMnOpQrStUvWxYz0123456789ABCD as ordinary data.' })]).manifest.acceptedExamples, 1, 'unlabelled 40-character educational text is not automatically an AWS secret');
  equal(prepare([valid('password-concept-negative', { input:'Explain why a password is important and why a token can represent a lexical unit.' })]).manifest.acceptedExamples, 1, 'natural-language security education is not treated as a disclosed credential');
  const long = valid('long-secret', { input:'x'.repeat(20001) + ` sk-${'q'.repeat(24)}` });
  const result = prepare([long]);
  check(reasons(result).includes('input_too_long'), 'oversized input rejected rather than truncated into acceptance');
  check(!reasons(result).includes('secret_detected'), 'oversized tail is not scanned after the hard rejection boundary');
}

// F2: likely identifiers/sensitive data are rejected; ordinary educational numbers survive unchanged.
const personalCases = [
  ['address', 'My name is Ravi Sharma and I live at 42 MG Road, Pune.'],
  ['aadhaar', 'Aadhaar: 1234 5678 9012'],
  ['pan', 'PAN: ABCDE1234F'],
  ['card', 'Use card 4111 1111 1111 1111 for this synthetic example.'],
  ['email', 'Email me at synthetic.person@example.com.'],
  ['phone', 'Phone: 9876543210'],
  ['health', 'I was diagnosed with diabetes.'],
  ['phone-spaces', 'Call me on +91 (987) 654-3210.'],
  ['phone-five-five-space', 'Call me on +91 98765 43210.'],
  ['phone-five-five-hyphen', 'Call me on +91-98765-43210.'],
  ['phone-zero-width', 'Mobile: 98\u200B765\u200B43210'],
  ['pan-lower', 'PAN: abcde 1234 f'],
  ['email-obfuscated', 'Write to person (at) example (dot) com.'],
  ['apartment', 'Apartment 4B, 18 Lake View Road, Pune.'],
  ['dob', 'Date of birth: 14/08/1999.'],
  ['natural-health', 'I am taking medication for hypertension.'],
  ['structured-personal', '{"profile":{"phone":"9876543210"}}']
  ,['passport', 'Passport number: A1234567']
  ,['upi', 'UPI ID: synthetic.person@okbank']
  ,['bank', 'Bank account: 123456789012']
  ,['phone-unlabelled', 'You can reach me later: 9876543210.']
  ,['phone-dotted', '987.654.3210 is where I can be reached.']
  ,['name-this-is', 'This is Aarav Mehta, please review my application.']
  ,['address-first-person', 'I live at 18 Lake View Road, Pune 411001.']
  ,['dob-word-order', 'I was born on 14 August 1999.']
];
for (const [id, text] of personalCases) {
  const result = prepare([valid(`personal-${id}`, { input:text })]);
  check(reasons(result).includes('personal_data_detected'), `${id} rejected`);
  check(!JSON.stringify(result.rejected).includes(text), `${id} absent from rejection output`);
}
{
  const uncertain = prepare([valid('uncertain-health', { input:'Summarise this patient diagnosis in a useful way.' })]);
  check(reasons(uncertain).includes('personal_data_review_required'), 'uncertain sensitive content fails closed');
  const educational = 'On 2026-11-29, scores were 14, 24, 23; 12 × 15 = 180; quantity 2500; sequence 1234567890123456789012345.';
  const result = prepare([valid('educational-numbers', { input:educational })]);
  equal(result.manifest.acceptedExamples, 1, 'ordinary dates, scores, quantities and math accepted');
  equal(result.train.concat(result.development)[0].input, educational, 'ordinary numeric content not rewritten');
  equal(prepare([valid('educational-phone-math', { input:'Calculate 98765 + 43210 and compare the result with 12345.' })]).manifest.acceptedExamples, 1, 'phone-shaped operands in explicit mathematics are preserved');
  equal(prepare([valid('educational-narrative', { input:'In the history passage, Ravi Sharma walked along 42 MG Road in 1947; explain the author’s symbolism.' })]).manifest.acceptedExamples, 1, 'educational names, places and historical dates without personal cues are preserved');
  const selfDeclared = prepare([valid('self-declared', { contains_personal_data:true })]);
  check(reasons(selfDeclared).includes('personal_data_status_must_be_false'), 'self-declared unsafe metadata rejected');
  check(reasons(prepare([valid('unlabelled-aadhaar', { input:'Identifier 234567890123' })])).includes('personal_data_review_required'), 'unlabelled Aadhaar-like identifier fails closed to review');
  check(reasons(prepare([valid('named-context', { input:'Anita Sharma works at Acme in Pune.' })])).includes('personal_data_review_required'), 'named person plus identifying context requires review');
  equal(prepare([valid('short-a', { input:'A', ideal_response:'B' })]).manifest.acceptedExamples, 1, 'short legitimate A/B answer is not rejected solely for length');
}

// F3: provenance is mandatory, attributable, purpose-bound, cutoff-aware and revocable.
{
  const missing = valid('missing-consent'); delete missing.consent_provenance;
  check(reasons(prepare([missing])).includes('consent_provenance_required'), 'missing consent rejected');
  const booleanOnly = valid('boolean-only', { consent:{ training:true } }); delete booleanOnly.consent_provenance;
  check(reasons(prepare([booleanOnly])).includes('consent_provenance_required'), 'boolean-only consent rejected');

  const wrongSubject = valid('wrong-subject');
  const wrongSubjectManifest = consentManifest([wrongSubject]);
  wrongSubject.consent_provenance.subject_id = 'different-subject';
  check(reasons(prepare([wrongSubject], { consentManifest:wrongSubjectManifest })).includes('consent_subject_id_mismatch'), 'wrong subject rejected');

  const wrongSource = valid('wrong-source');
  const wrongSourceManifest = consentManifest([wrongSource]);
  wrongSource.consent_provenance.source_record_id = 'different-source';
  check(reasons(prepare([wrongSource], { consentManifest:wrongSourceManifest })).includes('consent_source_record_id_mismatch'), 'wrong source rejected');

  const wrongPurpose = valid('wrong-purpose');
  wrongPurpose.consent_provenance.purpose = 'product_research';
  check(reasons(prepare([wrongPurpose])).includes('consent_purpose_invalid'), 'wrong purpose rejected at record level');

  const expired = valid('expired');
  const expiredManifest = consentManifest([expired], (manifest) => { manifest.consents[0].expires_at = '2026-06-01T00:00:00Z'; });
  check(reasons(prepare([expired], { consentManifest:expiredManifest })).includes('consent_expired'), 'expired consent rejected');

  const revoked = valid('revoked');
  const revokedManifest = consentManifest([revoked], (manifest) => { manifest.consents[0].status = 'revoked'; manifest.consents[0].revoked_at = '2026-05-01T00:00:00Z'; });
  check(reasons(prepare([revoked], { consentManifest:revokedManifest })).includes('consent_revoked'), 'revoked consent rejected');

  const futureRevocation = valid('future-revocation');
  const futureManifest = consentManifest([futureRevocation], (manifest) => { manifest.consents[0].status = 'revoked'; manifest.consents[0].revoked_at = '2027-01-01T00:00:00Z'; });
  check(reasons(prepare([futureRevocation], { consentManifest:futureManifest })).includes('consent_revoked'), 'revoked status is rejected even when its timestamp is later than the snapshot');
  throwsCode(() => prepare([futureRevocation], { consentManifest:futureManifest, buildCutoff:'2026-11-01T00:00:00Z' }), 'build_cutoff_not_authoritative_snapshot');

  const malformed = valid('malformed-time');
  const malformedManifest = consentManifest([malformed], (manifest) => { manifest.consents[0].consented_at = 'yesterday'; });
  throwsCode(() => prepare([malformed], { consentManifest:malformedManifest }), 'consent_manifest_invalid');

  const noReview = valid('no-review'); delete noReview.review_provenance;
  check(reasons(prepare([noReview])).includes('review_provenance_required'), 'missing reviewer provenance rejected');

  throwsCode(() => pipeline.prepare([valid('no-trust')], { buildCutoff:cutoff, consentManifest:consentManifest([valid('no-trust')]), protectedManifest:protectedManifest(), datasetRegistry:datasetRegistry(), trustedNow, allowSyntheticTrustedTime:true }), 'manifest_trust_unavailable');
  const tampered = consentManifest([valid('tampered-signature')]); tampered.consents[0].status = 'revoked';
  throwsCode(() => prepare([valid('tampered-signature')], { consentManifest:tampered }), 'consent_manifest_signature_invalid');
  const hashMismatch = valid('hash-mismatch'); hashMismatch.consent_provenance.content_hash = 'a'.repeat(64);
  check(reasons(prepare([hashMismatch])).includes('consent_content_hash_mismatch'), 'record content cannot differ from consented content hash');

  const duplicateGranted = valid('revoked-duplicate-a', { group_id:'revoked-duplicate-family', input:'Shared consent-sensitive synthetic content.', ideal_response:'One reviewed answer.' });
  const duplicateRevoked = valid('revoked-duplicate-b', { group_id:'revoked-duplicate-family', input:duplicateGranted.input, ideal_response:duplicateGranted.ideal_response });
  const duplicateManifest = consentManifest([duplicateGranted, duplicateRevoked], (manifest) => {
    manifest.consents[1].status = 'revoked'; manifest.consents[1].revoked_at = '2026-12-01T01:00:00Z';
  });
  const revokedDuplicateResult = prepare([duplicateGranted, duplicateRevoked], { consentManifest:duplicateManifest });
  equal(revokedDuplicateResult.manifest.acceptedExamples, 0, 'one valid duplicate cannot preserve content revoked under another provenance');
  check(reasons(revokedDuplicateResult).includes('content_consent_revoked'), 'revoked duplicate content is recorded as provenance withdrawal');

  const keyExpiryRecord=valid('key-expiry');
  const expiredKeys=structuredClone(trustedManifestKeys);
  expiredKeys.keys[authorities.consent.keyId].expires_at='2026-11-30T00:00:00Z';
  throwsCode(()=>pipeline.prepare([keyExpiryRecord],{buildCutoff:cutoff,consentManifest:consentManifest([keyExpiryRecord]),protectedManifest:protectedManifest(),datasetRegistry:datasetRegistry(),trustedManifestKeys:expiredKeys,trustedNow,allowSyntheticTrustedTime:true}),'manifest_signing_key_expired');
  const revokedKeys=structuredClone(trustedManifestKeys);
  revokedKeys.keys[authorities.consent.keyId].status='revoked';revokedKeys.keys[authorities.consent.keyId].revoked_at='2026-11-30T00:00:00Z';
  throwsCode(()=>pipeline.prepare([keyExpiryRecord],{buildCutoff:cutoff,consentManifest:consentManifest([keyExpiryRecord]),protectedManifest:protectedManifest(),datasetRegistry:datasetRegistry(),trustedManifestKeys:revokedKeys,trustedNow,allowSyntheticTrustedTime:true}),'manifest_signing_key_untrusted');
  throwsCode(()=>pipeline.prepare([keyExpiryRecord],{buildCutoff:cutoff,consentManifest:consentManifest([keyExpiryRecord]),protectedManifest:protectedManifest(),datasetRegistry:datasetRegistry(),trustedManifestKeys,trustedNow}),'trusted_time_override_forbidden');
  const staleTrust={...trustedManifestKeys,issued_at:'2026-11-29T00:00:00Z'};
  throwsCode(()=>pipeline.prepare([keyExpiryRecord],{buildCutoff:cutoff,consentManifest:consentManifest([keyExpiryRecord]),protectedManifest:protectedManifest(),datasetRegistry:datasetRegistry(),trustedManifestKeys:staleTrust,trustedNow,allowSyntheticTrustedTime:true}),'manifest_trust_stale');
  const reviewTamperBase=consentManifest([keyExpiryRecord]);
  const reviewTampered={...reviewTamperBase,reviews:reviewTamperBase.reviews.map((review)=>({...review,status:'revoked',revoked_at:'2026-11-30T12:00:00Z'}))};
  delete reviewTampered.signature;
  throwsCode(()=>prepare([keyExpiryRecord],{consentManifest:signed(reviewTampered,'consent')}),'review_attestation_invalid');

  const previouslyRevoked=valid('previously-revoked');
  const revokedHash=pipeline.canonicalContentHash(previouslyRevoked.input,previouslyRevoked.ideal_response);
  const revokedAuthority=consentManifest([previouslyRevoked],(manifest)=>{manifest.consents[0].status='revoked';manifest.consents[0].revoked_at='2026-11-30T12:00:00Z';});
  const activePrior={dataset_id:'prior-dataset-001',status:'active',membership_digest:membershipDigest([revokedHash]),content_hashes:[revokedHash],updated_at:'2026-11-30T13:00:00Z'};
  throwsCode(()=>prepare([previouslyRevoked],{consentManifest:revokedAuthority,datasetRegistry:datasetRegistry([activePrior])}),'previous_dataset_revocation_required');
  const withdrawnPrior={...activePrior,status:'withdrawn'};
  const withdrawnResult=prepare([previouslyRevoked],{consentManifest:revokedAuthority,datasetRegistry:datasetRegistry([withdrawnPrior])});
  equal(withdrawnResult.manifest.datasetRegistry.priorDatasets,1,'withdrawn prior datasets remain tracked without blocking a rebuild');
  const registryRevoked=valid('registry-revoked');
  const registryRevokedHash=pipeline.canonicalContentHash(registryRevoked.input,registryRevoked.ideal_response);
  check(reasons(prepare([registryRevoked],{datasetRegistry:datasetRegistry([], [registryRevokedHash])})).includes('content_registry_revoked'),'independently registered revocation blocks the matching record');
  const assurance=prepare([valid('authority-assurance')]).manifest;
  equal(assurance.authorityBoundary.organizationalConsentAuthorityVerified,false,'software signatures are not represented as organizational consent authority');
  equal(assurance.authorityBoundary.realUserDataExportEnabled,false,'real-user export remains disabled');
  const longLivedTrust={...trustedManifestKeys,expires_at:'2030-01-01T00:00:00Z'};
  throwsCode(()=>pipeline.prepare([keyExpiryRecord],{buildCutoff:cutoff,consentManifest:consentManifest([keyExpiryRecord]),protectedManifest:protectedManifest(),datasetRegistry:datasetRegistry(),trustedManifestKeys:longLivedTrust,trustedNow,allowSyntheticTrustedTime:true}),'manifest_trust_lifetime_exceeded');
  const productionSource=prepare([valid('production-source',{source:'production_chat_export'})]);
  check(reasons(productionSource).includes('source_not_synthetic'),'non-synthetic source label is rejected even with otherwise valid manifests');
  check(assurance.authorityBoundary.operatorSuppliedTrust===true&&assurance.authorityBoundary.registryCompletenessExternallyVerified===false,'manifest states operator-supplied authority and unverified registry completeness');
}
{
  const first = valid('duplicate-consent-a', { input:'Explain a shared synthetic prompt.', ideal_response:'A shared synthetic response.' });
  const second = valid('duplicate-consent-b', { group_id:first.group_id, input:'Explain a shared synthetic prompt.', ideal_response:'A shared synthetic response.' });
  const result = prepare([first, second]);
  equal(result.manifest.acceptedExamples, 1, 'exact text deduplicated only after validation');
  equal(result.train.concat(result.development)[0].provenance.length, 2, 'distinct consent provenance retained');
}

// F4: protected IDs/hashes survive relabelling and normalization; absent/invalid manifests block the build.
{
  const protectedText = 'Solve the protected synthetic benchmark prompt.';
  const manifest = protectedManifest({ record_ids:['protected-source-record'], input_hashes:[pipeline.inputHash(protectedText)] });
  for (const [id, source, input] of [
    ['normal', 'MARG benchmark v0.2', protectedText],
    ['internal', 'internal_curated', protectedText],
    ['user', 'user_generated', protectedText],
    ['approved', 'approved', protectedText],
    ['arbitrary', 'anything_else', '  SOLVE   the protected synthetic benchmark prompt!!!  ']
  ]) {
    const result = prepare([valid(`protected-${id}`, { source, input })], { protectedManifest:manifest });
    check(reasons(result).includes('protected_evaluation_match'), `protected ${id} excluded by canonical match`);
    equal(result.manifest.protectedEvaluation.rejectedMatches, 1, `protected ${id} reflected in manifest`);
    equal(result.manifest.protectedEvaluationIncluded, false, `protected ${id} not included`);
  }
  throwsCode(() => pipeline.prepare([valid('missing-protected')], { buildCutoff:cutoff, consentManifest:consentManifest([valid('missing-protected')]), datasetRegistry:datasetRegistry(), trustedManifestKeys, trustedNow, allowSyntheticTrustedTime:true }), 'protected_manifest_required');
  throwsCode(() => prepare([valid('invalid-protected')], { protectedManifest:{ version:1, complete:false } }), 'protected_manifest_invalid');
  const idOnlyUnsigned = protectedManifest({ content_hashes:[], near_duplicate_signatures:[] });
  throwsCode(() => prepare([valid('id-only-protected')], { protectedManifest:idOnlyUnsigned }), 'protected_manifest_invalid');
  const nearInput = 'Plan a safe product launch with three measured milestones.';
  const nearOutput = 'Use three measured milestones and review each one.';
  const nearManifest = protectedManifest({
    content_hashes:[pipeline.canonicalContentHash(nearInput, nearOutput)],
    near_duplicate_signatures:[pipeline.nearDuplicateSignature(nearInput, nearOutput)]
  });
  const nearResult = prepare([valid('near-protected', { input:'Plan a safe product launch using three measured milestones!', ideal_response:'Use three measured milestones, then review each one.' })], { protectedManifest:nearManifest });
  check(reasons(nearResult).includes('protected_evaluation_match'), 'lightly transformed protected example is excluded by near-duplicate signature');
  const wrappedPrompt='Plan a safe product launch with three measured milestones and review outcomes.';
  const wrappedManifest=protectedManifest({
    near_duplicate_signatures:[pipeline.nearDuplicateSignature(wrappedPrompt)],
    semantic_signatures:[pipeline.semanticNearDuplicateSignature(wrappedPrompt)],
    prompt_token_counts:[pipeline.semanticTokens(wrappedPrompt).length]
  });
  const wrapped=prepare([valid('wrapped-protected',{input:'For context only, please carefully answer this request: '+wrappedPrompt+' Thank you for your help.'})],{protectedManifest:wrappedManifest});
  check(reasons(wrapped).includes('protected_evaluation_match'),'protected prompt wrapped in benign instructions is excluded');
  const paraphrased=prepare([valid('semantic-protected',{input:'Securely launch the product using 3 measurement milestones, then assess the results.'})],{protectedManifest:wrappedManifest});
  check(reasons(paraphrased).includes('protected_evaluation_match'),'semantic variant of protected prompt is excluded by the bounded semantic signature');
  const reordered=prepare([valid('reordered-protected',{input:'Review outcomes after three measured milestones for a secure product launch.'})],{protectedManifest:wrappedManifest});
  check(reasons(reordered).includes('protected_evaluation_match'),'word-reordered protected prompt is excluded');
  const independentManifest=protectedManifest();
  const typo=prepare([valid('typo-protected',{input:'Protectd independant promt.'})],{protectedManifest:independentManifest});
  check(reasons(typo).includes('protected_evaluation_match'),'typo-ridden protected prompt is excluded');
  const synonym=prepare([valid('synonym-protected',{input:'Provide a separate, shielded prompt that stands alone.'})],{protectedManifest:independentManifest});
  const synonymBlocked=reasons(synonym).includes('protected_evaluation_match');
  const namedLimitations=synonym.manifest.protectedEvaluation.limitations||[];
  console.log('PROTECTED_SYNONYM_RESULT '+JSON.stringify({blocked:synonymBlocked,limitations:namedLimitations}));
  check(synonymBlocked||namedLimitations.includes('distant paraphrase not detected'),'distant synonym is blocked or a non-empty named limitation records the miss');
  check(Array.isArray(namedLimitations),'protected matcher limitations are machine-readable');
  const round5Distant=prepare([valid('round5-distant-protected',{input:'Give a shielded standalone question.'})],{protectedManifest:independentManifest});
  check(reasons(round5Distant).includes('protected_evaluation_match'),'Round 5 shielded standalone rewording is excluded');
  const control=prepare([valid('protected-control',{input:'Explain how photosynthesis works in plants.'})],{protectedManifest:independentManifest});
  check(!reasons(control).includes('protected_evaluation_match'),'unrelated photosynthesis control remains accepted');
}

// F5: canonical prompt and declared relationship grouping prevent cross-split leakage.
{
  const variants = [
    valid('leak-a', { group_id:'family-a', input:'How Should I Plan This Launch?', ideal_response:'Use one reviewed response.' }),
    valid('leak-b', { group_id:'family-a', input:'  how should i plan this launch  ', ideal_response:'Use one reviewed response.' }),
    valid('leak-c', { group_id:'family-a', input:'HOW—SHOULD I PLAN THIS LAUNCH!', ideal_response:'Use one reviewed response.' })
  ];
  const first = prepare(variants);
  const accepted = first.train.concat(first.development);
  equal(new Set(accepted.map((item) => item.leakage_group)).size, 1, 'canonical prompt variants share one leakage group');
  equal(new Set(accepted.map((item) => item.split)).size, 1, 'related variants occupy one split');
  equal(first.manifest.split.crossingGroups, 0, 'no leakage group crosses splits');
  assert.deepEqual(prepare(variants), first); checks += 1;

  const contradictory = prepare([
    valid('contradiction-a', { group_id:'contradiction-family', input:'What is the safe next step?', ideal_response:'Choose A.' }),
    valid('contradiction-b', { group_id:'contradiction-family', input:'What is the safe next step?', ideal_response:'Choose B.' })
  ]);
  check(reasons(contradictory).filter((reason) => reason === 'contradictory_prompt_responses').length === 2, 'contradictory responses are quarantined for review');
  const stableMerge = prepare([
    valid('merge-a', { group_id:'merge-family-a', input:'Explain this shared prompt.', ideal_response:'Shared answer.' }),
    valid('merge-b', { group_id:'merge-family-b', input:'Explain this shared prompt.', ideal_response:'Shared answer.' })
  ]);
  equal(stableMerge.manifest.acceptedExamples,1,'related cross-group exact duplicates are retained after provenance-safe deduplication');
  equal(stableMerge.manifest.split.mergedComponents,1,'cross-group relationship merge is reported and assigned atomically to one split');
  check(pipeline.canonicalPrompt('2+2') !== pipeline.canonicalPrompt('2*2'), 'math addition and multiplication remain distinct');
  check(pipeline.canonicalPrompt('x+3=7') !== pipeline.canonicalPrompt('x-3=7'), 'math sign changes remain distinct');

  const relatedBySource = [valid('source-a'), valid('source-b')];
  relatedBySource[1].group_id = relatedBySource[0].group_id;
  relatedBySource[1].consent_provenance.source_record_id = relatedBySource[0].consent_provenance.source_record_id;
  relatedBySource[1].review_provenance.source_record_id = relatedBySource[0].review_provenance.source_record_id;
  const related = prepare(relatedBySource);
  equal(new Set(related.train.concat(related.development).map((item) => item.split)).size, 1, 'shared source records grouped together');
  check(Boolean(related.manifest.split.method && related.manifest.split.version === 4), 'split method and version recorded');
  check(related.manifest.split.test.kind === 'external_protected' && related.manifest.split.test.usedForOptimization === false, 'independent protected test set remains external to tuning');
  const stableBase = [valid('stable-a', { group_id:'stable-family' }), valid('stable-b', { group_id:'stable-family' })];
  const stableFirst = prepare(stableBase).train.concat(prepare(stableBase).development).map((item) => [item.id,item.split]);
  const stableExpanded = prepare(stableBase.concat(valid('unrelated-new', { group_id:'unrelated-family' }))).train.concat(prepare(stableBase.concat(valid('unrelated-new', { group_id:'unrelated-family' }))).development);
  assert.deepEqual(stableExpanded.filter((item) => item.group_ids.includes('stable-family')).map((item) => [item.id,item.split]), stableFirst); checks += 1;

  const paraphrases=prepare([
    valid('paraphrase-a',{group_id:'para-a',input:'How can I improve the launch plan for my product?',ideal_response:'Review the milestones first.'}),
    valid('paraphrase-b',{group_id:'para-b',input:'How should I enhance my product release planning?',ideal_response:'Check the milestones before release.'})
  ]);
  equal(paraphrases.manifest.split.mergedComponents,1,'lexical paraphrases are merged before split assignment');
  equal(new Set(paraphrases.train.concat(paraphrases.development).map((item)=>item.split)).size,1,'paraphrase family cannot cross train and development');

  const scaleRecords=Array.from({length:80},(_,index)=>valid(`scale-${index}`,{group_id:`scale-family-${index}`,input:`Explain synthetic topic unique${index} marker${index*17}.`}));
  const scaleResult=prepare(scaleRecords);
  check(scaleResult.manifest.split.candidatePairs<3200,'indexed candidate generation avoids an unconditional all-pairs comparison');
  const commonScale=Array.from({length:650},(_,index)=>valid(`common-scale-${index}`,{group_id:`common-scale-family-${index}`,input:`Explain common synthetic planning topic unique${index} marker${index*97}.`}));
  const commonScaleResult=prepare(commonScale);
  check(commonScaleResult.manifest.split.candidatePairs<25000,'common-token candidate generation stays bounded beyond the former 500-record cutoff');
  equal(commonScaleResult.manifest.split.candidateStrategy,'bounded-inverted-index-plus-simhash-lsh-informative-token-union','manifest records the deterministic candidate strategy');

  const templated=Array.from({length:650},(_,index)=>valid(`templated-${index}`,{group_id:`templated-family-${index}`,input:`Student asks about topic ${index%50}: explain the concept of idea ${index} in simple words with example ${index*13}.`}));
  const templatedResult=prepare(templated);
  check(templatedResult.development.length>0,'templated 650-record corpus retains a non-empty development split');
  check(templatedResult.development.length/templatedResult.manifest.acceptedExamples>=0.10&&templatedResult.development.length/templatedResult.manifest.acceptedExamples<=0.40,'templated development share stays between 10% and 40%');
  check(templatedResult.manifest.split.largestGroupFraction<0.80,'common boilerplate does not create one giant leakage group');
  const pairedTemplates=[];
  for(let index=0;index<40;index+=1){
    pairedTemplates.push(valid(`template-pair-${index}-a`,{group_id:`template-pair-${index}-a`,input:`Student asks about topic ${index}: explain the concept of idea ${index+5000} in simple words with example ${index*13+7000}.`}));
    pairedTemplates.push(valid(`template-pair-${index}-b`,{group_id:`template-pair-${index}-b`,input:`A student asks about topic ${index}: explain the concept of idea ${index+5000} in simple terms with example ${index*13+7000}.`}));
  }
  const pairedTemplateResult=prepare(templated.concat(pairedTemplates));
  const pairedAssignments=new Map(pairedTemplateResult.train.concat(pairedTemplateResult.development).map(item=>[item.id,item]));
  let pairedTogether=0;
  for(let index=0;index<40;index+=1){
    const left=pairedAssignments.get(`template-pair-${index}-a`),right=pairedAssignments.get(`template-pair-${index}-b`);
    if(left&&right&&left.leakage_group===right.leakage_group&&left.split===right.split)pairedTogether+=1;
    check(left&&right&&left.leakage_group===right.leakage_group&&left.split===right.split,`templated near-duplicate pair ${index+1} stays together`);
  }
  console.log('ROUND4_TEMPLATE_SPLIT_RESULT '+JSON.stringify({baseRecords:templatedResult.manifest.acceptedExamples,development:templatedResult.development.length,developmentShare:templatedResult.development.length/templatedResult.manifest.acceptedExamples,nearDuplicatePairs:40,pairedTogether}));
  const varied=Array.from({length:650},(_,index)=>valid(`varied-${index}`,{group_id:`varied-family-${index}`,input:`${index%2?'Compare':'Explain'} synthetic ${index%7?'planning':'science'} case unique${index} marker${index*101}.`}));
  const variedResult=prepare(varied);
  check(variedResult.development.length>0&&variedResult.manifest.split.leakageGroups>10,'varied 650-record corpus groups without degenerating');

  const degenerate=Array.from({length:20},(_,index)=>valid(`degenerate-${index}`,{
    group_id:'one-degenerate-family',
    input:`Explain degenerate synthetic case ${index}.`,
    ideal_response:`Explain the synthetic case ${index} safely.`
  }));
  const degenerateResult=prepare(degenerate);
  equal(degenerateResult.manifest.buildStatus,'blocked_degenerate_split','a corpus that cannot produce an independent development split fails closed');
  check(degenerateResult.manifest.split.blockingIssues.includes('leakage_group_too_large'),'degenerate split records its oversized leakage-family reason');
  const degenerateRoot=fs.mkdtempSync(path.join(os.tmpdir(),'marg-degenerate-split-'));
  try {
    throwsCode(()=>pipeline.writePrepared(degenerateResult,path.join(degenerateRoot,'blocked')),'dataset_result_not_writable');
  } finally {
    fs.rmSync(degenerateRoot,{recursive:true,force:true});
  }

  const normalizedPairs=[
    ['Find the sum of the first 20 natural numbers.','Compute the total of the first twenty natural numbers.'],
    ['What is the capital of France?','Which city is the capital of France?'],
    ['A train 150 m long crosses a pole in 15 seconds. Find its speed.','What is the speed of a 150 metre train that passes a pole in 15 s?'],
    ['Explain why the author criticises the policy in paragraph two.','In the second paragraph why does the writer criticize the policy? Explain.'],
    ['Solve 3x + 7 = 22.','Find x when 3x + 8 = 22.']
  ];
  normalizedPairs.forEach((pair,index)=>{
    const result=prepare([valid(`normalized-${index}-a`,{group_id:`normalized-${index}-a`,input:pair[0]}),valid(`normalized-${index}-b`,{group_id:`normalized-${index}-b`,input:pair[1]})]);
    equal(new Set(result.train.concat(result.development).map(item=>item.leakage_group)).size,1,`normalized paraphrase pair ${index+1} stays in one leakage group`);
  });
  const algebraReordered=prepare([
    valid('algebra-reordered-a',{group_id:'algebra-reordered-a',input:'Solve for x: 3x + 7 = 22.'}),
    valid('algebra-reordered-b',{group_id:'algebra-reordered-b',input:'If 3x+7=22 what is x? Solve it.'})
  ]);
  const algebraRows=algebraReordered.train.concat(algebraReordered.development);
  equal(new Set(algebraRows.map(item=>item.leakage_group)).size,1,'equivalent algebra word order stays in one leakage group');
  equal(new Set(algebraRows.map(item=>item.split)).size,1,'equivalent algebra word order stays in one split');
  const separated=prepare([
    valid('france-separate',{group_id:'france-separate',input:'What is the capital of France?'}),
    valid('germany-separate',{group_id:'germany-separate',input:'What is the capital of Germany?'}),
    valid('photo-separate',{group_id:'photo-separate',input:'Explain photosynthesis in plants.'}),
    valid('engine-separate',{group_id:'engine-separate',input:'Explain combustion in a car engine.'})
  ]);
  equal(new Set(separated.train.concat(separated.development).map(item=>item.leakage_group)).size,4,'different countries and unrelated mechanisms remain separate');

  const round5ParaphrasePairs=[
    ['A shopkeeper sells an article at a 20% profit for Rs 600. Find the cost price.','An article sold for 600 rupees gives the shopkeeper a profit of 20 percent. What did it cost him?'],
    ['If the sum of two numbers is 25 and their difference is 5, find the numbers.','Two numbers add up to 25 and differ by 5. What are they?'],
    ['What is the square root of 144?','Find the square root of one hundred forty four.'],
    ['Write a short note on the causes of the French Revolution.','Briefly explain why the French Revolution happened.'],
    ['What is the capital of India?','Name the capital city of India.'],
    ['Find the area of a rectangle with length 8 and width 5.','Calculate the rectangular area when its sides are 8 and 5.'],
    ['At what temperature does water boil in Celsius?','State the Celsius boiling point of water.'],
    ['Explain the author purpose in paragraph four.','What is the writer trying to achieve in the fourth paragraph?'],
    ['A 120 metre train crosses a pole in 12 seconds. Find its speed.','Determine the speed of a 120 m train that passes a pole in 12 seconds.'],
    ['Calculate simple interest on 1000 rupees at 10 percent for 2 years.','Find the interest earned by Rs 1000 in two years at a rate of 10%.'],
    ['Two quantities are in the ratio 3 to 5 and total 40. Find them.','The sum is 40 and the ratio is 3:5. Determine both quantities.'],
    ['Find the average of five numbers whose sum is 90.','What is the mean when 5 values total 90?'],
    ['Calculate the perimeter of a square with side 7.','What is the boundary length of a square whose side measures 7?'],
    ['Define compound interest briefly.','Give a short meaning of compound interest.'],
    ['Compare democracy with autocracy.','State the differences between democratic and autocratic government.'],
    ['Find the hypotenuse when a right triangle has legs 3 and 4.','A right angled triangle has sides 3 and 4; calculate its longest side.'],
    ['What is the probability of a head on a fair coin?','State the chance that a fair coin lands heads.'],
    ['A car covers 180 km in 3 hours. Find its speed.','Determine the speed of a car travelling 180 kilometres over three hours.'],
    ['Factor the expression x squared minus 5x plus 6.','Write x^2 - 5x + 6 as a product of factors.'],
    ['Identify the main idea of the climate passage.','State the central point made by the passage about climate.']
  ];
  let groupedParaphrases=0;
  for(let index=0;index<round5ParaphrasePairs.length;index+=1){
    const [left,right]=round5ParaphrasePairs[index];
    const result=prepare([valid(`round5-para-${index}-a`,{group_id:`round5-para-${index}-a`,input:left}),valid(`round5-para-${index}-b`,{group_id:`round5-para-${index}-b`,input:right})]);
    const rows=result.train.concat(result.development);
    if(new Set(rows.map(item=>item.leakage_group)).size===1&&new Set(rows.map(item=>item.split)).size===1)groupedParaphrases+=1;
  }
  const round5UnrelatedPairs=Array.from({length:20},(_,index)=>[
    `Explain volcanic rock sample ${index} and magma cooling.`,
    `Describe classical music rhythm case ${index+100} and violin technique.`
  ]);
  let falseMerges=0;
  for(let index=0;index<round5UnrelatedPairs.length;index+=1){
    const [left,right]=round5UnrelatedPairs[index];
    const result=prepare([valid(`round5-control-${index}-a`,{group_id:`round5-control-${index}-a`,input:left}),valid(`round5-control-${index}-b`,{group_id:`round5-control-${index}-b`,input:right})]);
    const rows=result.train.concat(result.development);
    if(new Set(rows.map(item=>item.leakage_group)).size===1)falseMerges+=1;
  }
  console.log('ROUND5_AUTHOR_GROUPING_REGRESSION_RESULT '+JSON.stringify({provenance:'author-written and fixed against',paraphrasePairs:20,groupedParaphrases,groupingRate:groupedParaphrases/20,unrelatedPairs:20,falseMerges,falseMergeRate:falseMerges/20}));
  equal(groupedParaphrases,20,'all twenty author-written fixed-against paraphrase pairs share a leakage group and split');
  equal(falseMerges,0,'twenty author-written fixed-against unrelated pairs produce no false merges');

  const stable200=Array.from({length:200},(_,index)=>valid(`append-stable-${index}`,{group_id:`append-stable-${index}`,input:`Explain stable unique topic ${index} marker ${index*103}.`}));
  const assignment=(result)=>new Map(result.train.concat(result.development).map(item=>[item.id,item.split]));
  const before=assignment(prepare(stable200));
  const after=assignment(prepare(stable200.concat(Array.from({length:50},(_,index)=>valid(`append-new-${index}`,{group_id:`append-new-${index}`,input:`Explain additional unique topic ${index} marker ${index*107}.`})))));
  equal(stable200.filter(record=>before.get(record.id)!==after.get(record.id)).length,0,'adding 50 records flips none of 200 existing split assignments');
}

// Output privacy, atomicity, permissions, malformed input and safe CLI diagnostics.
{
  throwsCode(() => pipeline.parseJsonl('{"id":1}\nnot-json'), 'invalid_json_line_2');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'marg-finetune-security-'));
  try {
    const result = prepare([valid('write-success')]);
    const target = path.join(root, 'success');
    pipeline.writePrepared(result, target);
    equal(fs.statSync(target).mode & 0o777, 0o700, 'output directory owner-only');
    for (const file of ['train.jsonl','development.jsonl','manifest.json','rejections.json']) {
      check(fs.existsSync(path.join(target, file)), `${file} written`);
      equal(fs.statSync(path.join(target, file)).mode & 0o777, 0o600, `${file} owner-only`);
    }

    const failedTarget = path.join(root, 'failed');
    throwsCode(() => pipeline.writePrepared(result, failedTarget, { beforeWrite:({ index }) => { if (index === 1) throw new Error('synthetic write failure'); } }), 'dataset_write_failed');
    check(!fs.existsSync(path.join(failedTarget, 'manifest.json')), 'partial failure leaves no success manifest');
    equal(fs.readdirSync(root).filter((name) => name.startsWith('.marg-finetune-staging-')).length, 0, 'temporary output cleaned after failure');

    const cliRecord = valid('cli-secret', { input:`Never retain sk-${'z'.repeat(24)}` });
    const inputFile = path.join(root, 'input.jsonl');
    const consentFile = path.join(root, 'consent.json');
    const protectedFile = path.join(root, 'protected.json');
    const registryFile = path.join(root, 'registry.json');
    const trustedKeysFile = path.join(root, 'trusted-keys.json');
    const cliSnapshot = new Date(Date.now() - 1000).toISOString();
    const freshSigned = (manifest, role) => {
      const next = { ...manifest, issued_at:new Date(Date.parse(cliSnapshot) - 60000).toISOString(), snapshot_at:cliSnapshot, expires_at:new Date(Date.parse(cliSnapshot) + 86400000).toISOString() };
      delete next.signature;
      if(role==='consent'){
        const payload={manifest_id:next.manifest_id,snapshot_at:next.snapshot_at,reviews:next.reviews};
        next.review_attestation={algorithm:'ed25519',key_id:authorities.reviewer.keyId,value:sign(null,Buffer.from(pipeline.canonicalJson(payload)),authorities.reviewer.privateKey).toString('base64')};
      }
      return signed(next,role);
    };
    fs.writeFileSync(inputFile, `${JSON.stringify(cliRecord)}\n`, { mode:0o600 });
    fs.writeFileSync(consentFile, JSON.stringify(freshSigned(consentManifest([cliRecord]),'consent')), { mode:0o600 });
    fs.writeFileSync(protectedFile, JSON.stringify(freshSigned(protectedManifest(),'protected')), { mode:0o600 });
    fs.writeFileSync(registryFile, JSON.stringify(freshSigned(datasetRegistry(),'registry')), { mode:0o600 });
    fs.writeFileSync(trustedKeysFile, JSON.stringify({...trustedManifestKeys,issued_at:new Date(Date.parse(cliSnapshot)-60000).toISOString(),expires_at:new Date(Date.parse(cliSnapshot)+86400000).toISOString()}), { mode:0o600 });
    const cliOutput = path.join(root, 'cli-output');
    const child = spawnSync(process.execPath, [
      './scripts/build-marg-finetuning-dataset.cjs', '--input', inputFile, '--output-dir', cliOutput,
      '--consent-manifest', consentFile, '--protected-manifest', protectedFile, '--dataset-registry', registryFile, '--trusted-manifest-keys', trustedKeysFile, '--build-cutoff', cliSnapshot
    ], { cwd:process.cwd(), encoding:'utf8' });
    equal(child.status, 0, 'CLI completes with a safely rejected synthetic record');
    check(!`${child.stdout}${child.stderr}`.includes('sk-'), 'CLI logs contain no rejected secret');
    check(!fs.readFileSync(path.join(cliOutput, 'rejections.json'), 'utf8').includes('sk-'), 'rejection artifact contains no secret');

    const blockedOutput = path.join(root, 'blocked-output');
    const blocked = spawnSync(process.execPath, [
      './scripts/build-marg-finetuning-dataset.cjs', '--input', inputFile, '--output-dir', blockedOutput,
      '--consent-manifest', consentFile, '--protected-manifest', path.join(root, 'missing.json'), '--dataset-registry', registryFile, '--trusted-manifest-keys', trustedKeysFile, '--build-cutoff', cliSnapshot
    ], { cwd:process.cwd(), encoding:'utf8' });
    check(blocked.status !== 0, 'missing protected manifest blocks CLI build');
    check(!fs.existsSync(path.join(blockedOutput, 'manifest.json')), 'blocked build creates no success manifest');
  } finally {
    fs.rmSync(root, { recursive:true, force:true });
  }
}

if(process.env.MARG_ROUND4_PREPARE_BENCHMARK==='1'){
  const benchmarkSizes=String(process.env.MARG_ROUND4_PREPARE_SIZES||'650,3000,10000').split(',').map(Number).filter(Number.isSafeInteger);
  for(const size of benchmarkSizes){
    const records=Array.from({length:size},(_,index)=>valid(`round4-benchmark-${size}-${index}`,{
      group_id:`round4-benchmark-family-${size}-${index}`,
      input:`Explain synthetic benchmark topic ${index%97} with distinctive marker ${index*104729} and case ${index}.`,
      ideal_response:`Synthetic benchmark answer ${index}.`
    }));
    const started=performance.now(),result=prepare(records),elapsed=performance.now()-started;
    console.log('ROUND4_PREPARE_TIMING '+JSON.stringify({records:size,elapsedMs:Number(elapsed.toFixed(1)),accepted:result.manifest.acceptedExamples,candidatePairs:result.manifest.split.candidatePairs,buildStatus:result.manifest.buildStatus}));
  }
}

console.log(`${checks}/${checks} fine-tuning dataset security checks passed`);

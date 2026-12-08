import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  decryptFile,
  encryptFile,
  readKeyFile,
  sealManifestObject,
  verifyManifestFile,
} from './scripts/backup-crypto.mjs';
import { listAllBuckets, listAllObjects, runStorageBackup } from './scripts/backup-storage.mjs';

const REPOSITORY_ROOT = resolve('.');
const NODE_BIN = process.execPath;
let passed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    process.stdout.write(`PASS ${name}\n`);
  } catch (error) {
    process.stderr.write(`FAIL ${name}: ${error.stack || error.message}\n`);
    process.exitCode = 1;
  }
}

function keyAt(directory) {
  const keyPath = join(directory, 'backup.key');
  writeFileSync(keyPath, randomBytes(32), { mode: 0o600 });
  chmodSync(keyPath, 0o600);
  return keyPath;
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
}

function makeStorageFetch() {
  const files = new Map([
    ['bucket-a/root.txt', Buffer.from('root object\n')],
    ['bucket-a/docs/nested.bin', Buffer.from([0, 1, 2, 3, 254, 255])],
  ]);
  return async (input, options = {}) => {
    const url = new URL(input);
    assert.equal(url.origin, 'https://kduqtrumhveteyjkyltf.supabase.co');
    assert.equal(options.headers.apikey, 'dummy-service-role-for-local-mock');
    if (url.pathname === '/storage/v1/bucket') {
      const rows = [{
        id: 'bucket-a',
        name: 'bucket-a',
        public: false,
        file_size_limit: 1048576,
        allowed_mime_types: ['text/plain', 'application/octet-stream'],
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }];
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Number(url.searchParams.get('limit') || 100);
      return jsonResponse(rows.slice(offset, offset + limit));
    }
    if (url.pathname === '/storage/v1/object/list/bucket-a') {
      const body = JSON.parse(options.body);
      let rows;
      if (body.prefix === '') {
        rows = [
          { id: null, name: 'docs', metadata: null },
          { id: 'object-root', name: 'root.txt', updated_at: '2026-01-02T00:00:00Z', last_accessed_at: null, metadata: { size: files.get('bucket-a/root.txt').length, mimetype: 'text/plain' } },
        ];
      } else if (body.prefix === 'docs') {
        rows = [
          { id: 'object-nested', name: 'nested.bin', updated_at: '2026-01-03T00:00:00Z', last_accessed_at: null, metadata: { size: files.get('bucket-a/docs/nested.bin').length, mimetype: 'application/octet-stream' } },
        ];
      } else {
        rows = [];
      }
      return jsonResponse(rows.slice(body.offset || 0, (body.offset || 0) + (body.limit || 100)));
    }
    const prefix = '/storage/v1/object/authenticated/';
    if (url.pathname.startsWith(prefix)) {
      const key = url.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/');
      const data = files.get(key);
      if (!data) return new Response('missing', { status: 404 });
      return new Response(data, { status: 200, headers: { 'content-length': String(data.length) } });
    }
    return new Response('unexpected mock URL', { status: 500 });
  };
}

const temporaryRoot = mkdtempSync(join(tmpdir(), 'marg-backup-tooling-'));
try {
  await test('AES-256-GCM encryption and decryption round trip', async () => {
    const keyPath = keyAt(join(temporaryRoot));
    const key = readKeyFile(keyPath, { repositoryRoot: REPOSITORY_ROOT });
    const source = join(temporaryRoot, 'dummy-source.txt');
    const encrypted = join(temporaryRoot, 'dummy-source.margenc');
    const restored = join(temporaryRoot, 'dummy-restored.txt');
    writeFileSync(source, 'dummy backup content\nnot production data\n', { mode: 0o600 });
    const metadata = await encryptFile(source, encrypted, key);
    const decrypted = await decryptFile(encrypted, restored, key);
    assert.equal(readFileSync(restored, 'utf8'), readFileSync(source, 'utf8'));
    assert.equal(metadata.plaintext_sha256, decrypted.plaintext_sha256);
    assert.equal(metadata.plaintext_bytes, decrypted.plaintext_bytes);
  });

  await test('encrypted artifact tampering is rejected', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'tamper-'));
    const keyPath = keyAt(directory);
    const key = readKeyFile(keyPath, { repositoryRoot: REPOSITORY_ROOT });
    const source = join(directory, 'source');
    const encrypted = join(directory, 'source.margenc');
    writeFileSync(source, 'authenticated payload', { mode: 0o600 });
    await encryptFile(source, encrypted, key);
    const bytes = readFileSync(encrypted);
    bytes[Math.floor(bytes.length / 2)] ^= 0x01;
    writeFileSync(encrypted, bytes, { mode: 0o600 });
    await assert.rejects(() => decryptFile(encrypted, null, key, { verifyOnly: true }), /authentication|decryption|invalid encryption parameters/i);
  });

  await test('manifest HMAC and encrypted artifact checks verify dummy files', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'manifest-'));
    const keyPath = keyAt(directory);
    const key = readKeyFile(keyPath, { repositoryRoot: REPOSITORY_ROOT });
    const source = join(directory, 'source');
    const artifactPath = join(directory, 'artifact.margenc');
    writeFileSync(source, 'manifest payload', { mode: 0o600 });
    const metadata = await encryptFile(source, artifactPath, key);
    const manifest = sealManifestObject({
      format: 'marg-backup-manifest-v1',
      backup_id: 'dummy-backup-001',
      component: 'database',
      project_ref: 'kduqtrumhveteyjkyltf',
      region: 'ap-south-1',
      started_at: '2026-11-27T00:00:00.000Z',
      completed_at: '2026-11-27T00:00:01.000Z',
      cutoff: { kind: 'best-effort-live-read', start: '2026-11-27T00:00:00.000Z', end: '2026-11-27T00:00:01.000Z' },
      artifacts: [{ kind: 'dummy', path: 'artifact.margenc', ...metadata }],
      summary: { artifact_count: 1 },
    }, key);
    const manifestPath = join(directory, 'manifest.json');
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    const result = await verifyManifestFile(manifestPath, key);
    assert.equal(result.artifact_count, 1);
  });

  await test('Storage bucket and object pagination traverses folders without omissions', async () => {
    const fetchFn = makeStorageFetch();
    const buckets = await listAllBuckets(fetchFn, 'https://kduqtrumhveteyjkyltf.supabase.co', 'dummy-service-role-for-local-mock', 1);
    assert.deepEqual(buckets.map((bucket) => bucket.id), ['bucket-a']);
    const objects = await listAllObjects(fetchFn, 'https://kduqtrumhveteyjkyltf.supabase.co', 'dummy-service-role-for-local-mock', 'bucket-a', 1);
    assert.deepEqual(objects.map((object) => object.path), ['docs/nested.bin', 'root.txt']);
  });

  await test('complete mocked Storage export encrypts bytes and hides object paths from the plaintext manifest', async () => {
    const directory = mkdtempSync(join(temporaryRoot, 'storage-'));
    const backupRoot = mkdtempSync(join(directory, 'artifacts-'));
    const keyDirectory = mkdtempSync(join(directory, 'key-'));
    const keyPath = keyAt(keyDirectory);
    const result = await runStorageBackup({
      fetchFn: makeStorageFetch(),
      env: {
        MARG_BACKUP_EXECUTE: 'I_UNDERSTAND_THIS_READS_PRODUCTION_DATA',
        MARG_BACKUP_PROJECT_REF: 'kduqtrumhveteyjkyltf',
        MARG_BACKUP_ROOT: backupRoot,
        MARG_BACKUP_KEY_FILE: keyPath,
        MARG_SUPABASE_URL: 'https://kduqtrumhveteyjkyltf.supabase.co',
        MARG_SUPABASE_SERVICE_ROLE_KEY: 'dummy-service-role-for-local-mock',
        MARG_BACKUP_ID: 'dummy-storage-backup-001',
      },
    });
    assert.equal(result.object_count, 2);
    const manifestPath = join(result.directory, 'manifest.json');
    const manifestText = readFileSync(manifestPath, 'utf8');
    assert.equal(manifestText.includes('root.txt'), false);
    assert.equal(manifestText.includes('docs/nested.bin'), false);
    const key = readKeyFile(keyPath, { repositoryRoot: REPOSITORY_ROOT });
    const verified = await verifyManifestFile(manifestPath, key);
    assert.equal(verified.artifact_count, 3);
    const manifest = JSON.parse(manifestText);
    const catalogArtifact = manifest.artifacts.find((artifact) => artifact.kind === 'storage_catalog');
    const restoredCatalog = join(directory, 'catalog.json');
    await decryptFile(join(result.directory, catalogArtifact.path), restoredCatalog, key);
    const catalog = JSON.parse(readFileSync(restoredCatalog, 'utf8'));
    assert.deepEqual(catalog.objects.map((object) => object.object_path).sort(), ['docs/nested.bin', 'root.txt']);
  });

  await test('database backup script fails closed before production access without explicit confirmation', async () => {
    const run = spawnSync('/bin/bash', ['scripts/backup-database.sh'], {
      cwd: REPOSITORY_ROOT,
      encoding: 'utf8',
      env: { PATH: process.env.PATH || '/usr/bin:/bin' },
    });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /production read confirmation is absent/);
  });

  await test('manifest schema documents the required encrypted-artifact fields', async () => {
    const schema = JSON.parse(readFileSync('scripts/backup-manifest.schema.json', 'utf8'));
    assert.equal(schema.properties.format.const, 'marg-backup-manifest-v1');
    assert.ok(schema.required.includes('integrity'));
    for (const field of ['plaintext_sha256', 'encrypted_sha256', 'plaintext_bytes', 'encrypted_bytes']) {
      assert.ok(schema.properties.artifacts.items.required.includes(field));
    }
  });
} finally {
  rmSync(temporaryRoot, { recursive: true, force: true });
}

if (!process.exitCode) process.stdout.write(`PASS ${passed} backup-tooling checks\n`);

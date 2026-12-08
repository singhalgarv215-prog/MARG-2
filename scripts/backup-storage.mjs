#!/usr/bin/env node

import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  encryptBuffer,
  encryptReadable,
  readKeyFile,
  sealManifestObject,
  verifyManifestFile,
} from './backup-crypto.mjs';

const PROJECT_REF = 'kduqtrumhveteyjkyltf';
const PROJECT_REGION = 'ap-south-1';
const PROJECT_ORIGIN = `https://${PROJECT_REF}.supabase.co`;
const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_SIZE = 100;

function fail(message) {
  throw new Error(message);
}

function pathIsInside(child, parent) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function utcNow() {
  return new Date().toISOString();
}

function safeName(value, label) {
  if (typeof value !== 'string' || !value || value.includes('\0')) fail(`Invalid ${label}`);
  return value;
}

function storageHeaders(serviceKey, withJson = false) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Accept: 'application/json',
    ...(withJson ? { 'Content-Type': 'application/json' } : {}),
  };
}

async function fetchWithRetry(fetchFn, url, options, label) {
  let last;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetchFn(url, {
        ...options,
        redirect: 'error',
        signal: AbortSignal.timeout(60_000),
      });
      if (response.ok) return response;
      const body = (await response.text()).slice(0, 500);
      last = new Error(`${label} failed with HTTP ${response.status}${body ? `: ${body}` : ''}`);
      if (response.status < 500 && response.status !== 429) throw last;
    } catch (error) {
      last = error;
      if (attempt === 3) break;
    }
  }
  throw last || new Error(`${label} failed`);
}

async function jsonRequest(fetchFn, url, options, label) {
  const response = await fetchWithRetry(fetchFn, url, options, label);
  try {
    return await response.json();
  } catch {
    fail(`${label} returned malformed JSON`);
  }
}

export async function listAllBuckets(fetchFn, baseUrl, serviceKey, pageSize = PAGE_SIZE) {
  const buckets = [];
  const seen = new Set();
  let offset = 0;
  let previousPage = null;
  for (;;) {
    const url = new URL('/storage/v1/bucket', baseUrl);
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(offset));
    url.searchParams.set('sortColumn', 'name');
    url.searchParams.set('sortOrder', 'asc');
    const payload = await jsonRequest(fetchFn, url, { headers: storageHeaders(serviceKey) }, 'Storage bucket listing');
    const page = Array.isArray(payload) ? payload : payload?.buckets;
    if (!Array.isArray(page)) fail('Storage bucket listing did not return an array');
    const signature = JSON.stringify(page.map((bucket) => bucket?.id));
    if (page.length && signature === previousPage) fail('Storage bucket pagination repeated a page');
    previousPage = signature;
    for (const bucket of page) {
      const id = safeName(bucket?.id, 'bucket id');
      if (seen.has(id)) fail(`Storage bucket pagination returned a duplicate bucket: ${id}`);
      seen.add(id);
      buckets.push(bucket);
    }
    if (page.length < pageSize) break;
    offset += page.length;
    if (offset > 1_000_000) fail('Storage bucket pagination exceeded the safety limit');
  }
  return buckets;
}

async function listDirectory(fetchFn, baseUrl, serviceKey, bucketId, prefix, pageSize) {
  const entries = [];
  let offset = 0;
  let previousPage = null;
  for (;;) {
    const url = new URL(`/storage/v1/object/list/${encodeURIComponent(bucketId)}`, baseUrl);
    const payload = await jsonRequest(fetchFn, url, {
      method: 'POST',
      headers: storageHeaders(serviceKey, true),
      body: JSON.stringify({ prefix, limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' } }),
    }, `Storage object listing for bucket ${bucketId}`);
    if (!Array.isArray(payload)) fail(`Storage object listing for bucket ${bucketId} did not return an array`);
    const signature = JSON.stringify(payload.map((entry) => [entry?.id, entry?.name]));
    if (payload.length && signature === previousPage) fail(`Storage pagination repeated a page in bucket ${bucketId}`);
    previousPage = signature;
    entries.push(...payload);
    if (payload.length < pageSize) break;
    offset += payload.length;
    if (offset > 10_000_000) fail(`Storage pagination exceeded the safety limit in bucket ${bucketId}`);
  }
  return entries;
}

export async function listAllObjects(fetchFn, baseUrl, serviceKey, bucketId, pageSize = PAGE_SIZE) {
  const objects = [];
  const objectPaths = new Set();
  const visitedPrefixes = new Set();
  const pending = [''];
  while (pending.length) {
    const prefix = pending.shift();
    if (visitedPrefixes.has(prefix)) fail(`Storage folder cycle detected in bucket ${bucketId}`);
    visitedPrefixes.add(prefix);
    const entries = await listDirectory(fetchFn, baseUrl, serviceKey, bucketId, prefix, pageSize);
    for (const entry of entries) {
      const name = safeName(entry?.name, 'Storage entry name');
      const path = prefix ? `${prefix}/${name}` : name;
      if (entry.id === null || entry.id === undefined) {
        pending.push(path);
        continue;
      }
      if (objectPaths.has(path)) fail(`Storage listing returned a duplicate object path in bucket ${bucketId}`);
      objectPaths.add(path);
      objects.push({ ...entry, path });
    }
  }
  return objects.sort((a, b) => a.path.localeCompare(b.path));
}

function inventoryFingerprint(buckets) {
  const normalized = buckets.map((bucket) => ({
    id: bucket.id,
    name: bucket.name,
    public: bucket.public,
    file_size_limit: bucket.file_size_limit ?? null,
    allowed_mime_types: bucket.allowed_mime_types ?? null,
    objects: bucket.objects.map((object) => ({
      id: object.id,
      path: object.path,
      size: object.metadata?.size ?? null,
      updated_at: object.updated_at ?? null,
      last_accessed_at: object.last_accessed_at ?? null,
    })),
  }));
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

async function inventoryStorage(fetchFn, baseUrl, serviceKey) {
  const bucketRows = await listAllBuckets(fetchFn, baseUrl, serviceKey);
  const result = [];
  for (const bucket of bucketRows) {
    result.push({ ...bucket, objects: await listAllObjects(fetchFn, baseUrl, serviceKey, bucket.id) });
  }
  return result.sort((a, b) => a.id.localeCompare(b.id));
}

function encodedObjectUrl(baseUrl, bucketId, objectPath) {
  const encodedPath = objectPath.split('/').map(encodeURIComponent).join('/');
  return new URL(`/storage/v1/object/authenticated/${encodeURIComponent(bucketId)}/${encodedPath}`, baseUrl);
}

function writeJsonAtomic(filePath, value) {
  const temporary = `${filePath}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  renameSync(temporary, filePath);
}

function validateEnvironment(env) {
  if (env.MARG_BACKUP_EXECUTE !== 'I_UNDERSTAND_THIS_READS_PRODUCTION_DATA') {
    fail('production read confirmation is absent; set MARG_BACKUP_EXECUTE only after destination and key setup are approved');
  }
  if ((env.MARG_BACKUP_PROJECT_REF || PROJECT_REF) !== PROJECT_REF) fail(`project reference must be ${PROJECT_REF}`);
  if (!env.MARG_BACKUP_ROOT || !isAbsolute(env.MARG_BACKUP_ROOT)) fail('MARG_BACKUP_ROOT must be an absolute path');
  if (!existsSync(env.MARG_BACKUP_ROOT) || !statSync(env.MARG_BACKUP_ROOT).isDirectory()) fail('MARG_BACKUP_ROOT must already exist');
  const backupRoot = realpathSync(env.MARG_BACKUP_ROOT);
  if (pathIsInside(backupRoot, REPOSITORY_ROOT)) fail('backup destination must be outside the Git repository');
  if ((statSync(backupRoot).mode & 0o077) !== 0) fail('MARG_BACKUP_ROOT must not allow group or other access (use mode 700)');
  if (!env.MARG_BACKUP_KEY_FILE) fail('MARG_BACKUP_KEY_FILE is required');
  if (pathIsInside(realpathSync(env.MARG_BACKUP_KEY_FILE), backupRoot)) fail('backup key must be stored separately from backup artifacts');
  const masterKey = readKeyFile(env.MARG_BACKUP_KEY_FILE, { repositoryRoot: REPOSITORY_ROOT });
  if (!env.MARG_SUPABASE_URL) fail('MARG_SUPABASE_URL is required');
  const suppliedUrl = new URL(env.MARG_SUPABASE_URL);
  if (suppliedUrl.origin !== PROJECT_ORIGIN || suppliedUrl.username || suppliedUrl.password) fail('MARG_SUPABASE_URL must identify the approved production project without credentials');
  if (!env.MARG_SUPABASE_SERVICE_ROLE_KEY) fail('MARG_SUPABASE_SERVICE_ROLE_KEY is required');
  const cutoffKind = env.MARG_BACKUP_CUTOFF_KIND || 'best-effort-live-read';
  if (!['best-effort-live-read', 'application-write-freeze'].includes(cutoffKind)) fail('invalid MARG_BACKUP_CUTOFF_KIND');
  if (env.MARG_REQUIRE_WRITE_FREEZE === '1' && cutoffKind !== 'application-write-freeze') fail('this run requires a confirmed application write freeze');
  const defaultId = `marg-storage-${PROJECT_REF}-${new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}`;
  const backupId = env.MARG_BACKUP_ID || defaultId;
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{11,159}$/.test(backupId)) fail('MARG_BACKUP_ID contains unsafe characters or has an invalid length');
  return { backupRoot, masterKey, cutoffKind, backupId, baseUrl: PROJECT_ORIGIN, serviceKey: env.MARG_SUPABASE_SERVICE_ROLE_KEY };
}

export async function runStorageBackup({ env = process.env, fetchFn = globalThis.fetch } = {}) {
  const config = validateEnvironment(env);
  const startedAt = utcNow();
  const cutoffStart = startedAt;
  const componentRoot = resolve(config.backupRoot, 'storage');
  const finalDir = resolve(componentRoot, config.backupId);
  const partialDir = resolve(componentRoot, `.partial-${config.backupId}-${process.pid}`);
  if (existsSync(finalDir) || existsSync(partialDir)) fail('backup ID already exists');
  mkdirSync(resolve(partialDir, 'artifacts', 'blobs'), { recursive: true, mode: 0o700 });

  try {
    const inventoryBefore = await inventoryStorage(fetchFn, config.baseUrl, config.serviceKey);
    const artifacts = [];
    const catalogObjects = [];
    let totalObjectBytes = 0;
    for (const bucket of inventoryBefore) {
      for (const object of bucket.objects) {
        const opaque = createHash('sha256').update(bucket.id).update('\0').update(object.path).digest('hex');
        const relativePath = `artifacts/blobs/${opaque}.margenc`;
        const outputPath = resolve(partialDir, relativePath);
        const response = await fetchWithRetry(fetchFn, encodedObjectUrl(config.baseUrl, bucket.id, object.path), {
          headers: storageHeaders(config.serviceKey),
        }, `Storage object download in bucket ${bucket.id}`);
        if (!response.body) fail(`Storage object download returned no body in bucket ${bucket.id}`);
        const encrypted = await encryptReadable(Readable.fromWeb(response.body), outputPath, config.masterKey, { sourceName: 'storage-object' });
        const expectedSize = Number(object.metadata?.size);
        if (Number.isFinite(expectedSize) && expectedSize >= 0 && encrypted.plaintext_bytes !== expectedSize) {
          fail(`Storage object size changed or was truncated in bucket ${bucket.id}`);
        }
        if (Number.isFinite(expectedSize) && expectedSize > 0 && encrypted.plaintext_bytes === 0) fail(`Storage object was unexpectedly empty in bucket ${bucket.id}`);
        artifacts.push({ kind: 'storage_object', path: relativePath, ...encrypted });
        catalogObjects.push({
          bucket_id: bucket.id,
          bucket_name: bucket.name,
          object_path: object.path,
          object_id: object.id,
          encrypted_blob: relativePath,
          size: encrypted.plaintext_bytes,
          sha256: encrypted.plaintext_sha256,
          updated_at: object.updated_at ?? null,
          metadata: object.metadata ?? null,
        });
        totalObjectBytes += encrypted.plaintext_bytes;
      }
    }
    const expectedObjectCount = inventoryBefore.reduce((sum, bucket) => sum + bucket.objects.length, 0);
    if (expectedObjectCount > 0 && artifacts.length === 0) fail('Storage inventory was non-empty but no objects were exported');
    if (artifacts.length !== expectedObjectCount) fail('Storage export object count does not match the inventory');

    const inventoryAfter = await inventoryStorage(fetchFn, config.baseUrl, config.serviceKey);
    const beforeFingerprint = inventoryFingerprint(inventoryBefore);
    const afterFingerprint = inventoryFingerprint(inventoryAfter);
    if (beforeFingerprint !== afterFingerprint) fail('Storage inventory changed during export; discard this inconsistent backup and retry during a write freeze');

    const catalog = {
      format: 'marg-storage-catalog-v1',
      project_ref: PROJECT_REF,
      buckets: inventoryBefore.map((bucket) => ({
        id: bucket.id,
        name: bucket.name,
        public: Boolean(bucket.public),
        file_size_limit: bucket.file_size_limit ?? null,
        allowed_mime_types: bucket.allowed_mime_types ?? null,
        created_at: bucket.created_at ?? null,
        updated_at: bucket.updated_at ?? null,
      })),
      objects: catalogObjects,
    };
    const catalogPath = 'artifacts/storage-catalog.json.margenc';
    const catalogEncrypted = await encryptBuffer(Buffer.from(`${JSON.stringify(catalog, null, 2)}\n`), resolve(partialDir, catalogPath), config.masterKey, 'storage-catalog.json');
    artifacts.unshift({ kind: 'storage_catalog', path: catalogPath, ...catalogEncrypted });

    const completedAt = utcNow();
    const manifest = sealManifestObject({
      format: 'marg-backup-manifest-v1',
      backup_id: config.backupId,
      component: 'storage',
      project_ref: PROJECT_REF,
      region: PROJECT_REGION,
      started_at: startedAt,
      completed_at: completedAt,
      cutoff: { kind: config.cutoffKind, start: cutoffStart, end: completedAt },
      storage: {
        inventory_fingerprint: beforeFingerprint,
        bucket_count: inventoryBefore.length,
        object_count: expectedObjectCount,
        object_bytes: totalObjectBytes,
        catalog_encrypted: true,
        object_paths_exposed_in_plaintext_manifest: false,
      },
      artifacts,
      summary: {
        artifact_count: artifacts.length,
        bucket_count: inventoryBefore.length,
        object_count: expectedObjectCount,
        plaintext_bytes: artifacts.reduce((sum, artifact) => sum + artifact.plaintext_bytes, 0),
        encrypted_bytes: artifacts.reduce((sum, artifact) => sum + artifact.encrypted_bytes, 0),
      },
    }, config.masterKey);
    const manifestPath = resolve(partialDir, 'manifest.json');
    writeJsonAtomic(manifestPath, manifest);
    await verifyManifestFile(manifestPath, config.masterKey);
    mkdirSync(componentRoot, { recursive: true, mode: 0o700 });
    renameSync(partialDir, finalDir);
    return { backup_id: config.backupId, directory: finalDir, bucket_count: inventoryBefore.length, object_count: expectedObjectCount };
  } catch (error) {
    rmSync(partialDir, { recursive: true, force: true });
    throw error;
  }
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirect) {
  runStorageBackup().then((result) => {
    process.stdout.write(`Storage backup completed and verified: ${result.directory}\n`);
    process.stdout.write(`Backup ID: ${result.backup_id}; buckets: ${result.bucket_count}; objects: ${result.object_count}\n`);
  }).catch((error) => {
    process.stderr.write(`backup-storage: ${error.message}\n`);
    process.exitCode = 1;
  });
}

#!/usr/bin/env node

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { once } from 'node:events';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const MAGIC = Buffer.from('MARGBK01', 'ascii');
const TAG_BYTES = 16;
const MAX_HEADER_BYTES = 64 * 1024;
const FILE_INFO = Buffer.from('marg-backup-file-v1', 'utf8');
const MANIFEST_INFO = Buffer.from('marg-backup-manifest-v1', 'utf8');

function fail(message) {
  throw new Error(message);
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = {};
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (!token.startsWith('--')) fail(`Unexpected argument: ${token}`);
    const key = token.slice(2);
    const value = rest[i + 1];
    if (!value || value.startsWith('--')) fail(`Missing value for --${key}`);
    options[key] = value;
    i += 1;
  }
  return { command, options };
}

function pathIsInside(child, parent) {
  const rel = relative(resolve(parent), resolve(child));
  return rel === '' || (!rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel));
}

function assertOutsideRepository(targetPath, repositoryRoot, label) {
  if (repositoryRoot && pathIsInside(targetPath, repositoryRoot)) {
    fail(`${label} must be outside the Git repository`);
  }
}

function decodeKey(contents) {
  if (contents.length === 32) return Buffer.from(contents);
  const text = contents.toString('utf8').trim();
  if (/^(?:hex:)?[a-f0-9]{64}$/i.test(text)) {
    return Buffer.from(text.replace(/^hex:/i, ''), 'hex');
  }
  const base64 = text.replace(/^base64:/i, '');
  if (/^[a-z0-9+/]+={0,2}$/i.test(base64)) {
    const parsed = Buffer.from(base64, 'base64');
    if (parsed.length === 32) return parsed;
  }
  fail('Backup key file must contain exactly 32 raw bytes, 64 hex characters, or a 32-byte base64 value');
}

export function readKeyFile(keyFile, { repositoryRoot } = {}) {
  if (!keyFile || !isAbsolute(keyFile)) fail('Backup key file must be an absolute path');
  assertOutsideRepository(keyFile, repositoryRoot, 'Backup key file');
  const info = statSync(keyFile);
  if (!info.isFile()) fail('Backup key path must be a regular file');
  if ((info.mode & 0o077) !== 0) fail('Backup key file permissions must not allow group or other access (use mode 600)');
  return decodeKey(readFileSync(keyFile));
}

export function keyId(masterKey) {
  return createHash('sha256').update(masterKey).digest('hex').slice(0, 16);
}

function deriveFileKey(masterKey, salt) {
  return Buffer.from(hkdfSync('sha256', masterKey, salt, FILE_INFO, 32));
}

function deriveManifestKey(masterKey) {
  return Buffer.from(hkdfSync('sha256', masterKey, Buffer.alloc(32), MANIFEST_INFO, 32));
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])]));
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(stable(value));
}

function writeChunk(stream, chunk) {
  if (!chunk || chunk.length === 0) return Promise.resolve();
  if (stream.write(chunk)) return Promise.resolve();
  return once(stream, 'drain');
}

async function finishWritable(stream) {
  stream.end();
  await once(stream, 'close');
}

export async function sha256File(filePath) {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest('hex'), bytes };
}

export async function encryptReadable(readable, outputPath, masterKey, { sourceName = 'artifact' } = {}) {
  if (existsSync(outputPath)) fail(`Refusing to overwrite encrypted artifact: ${outputPath}`);
  mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });

  const salt = randomBytes(32);
  const iv = randomBytes(12);
  const header = Buffer.from(JSON.stringify({
    version: 1,
    algorithm: 'aes-256-gcm',
    kdf: 'hkdf-sha256',
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    tag_bytes: TAG_BYTES,
    source_name: basename(sourceName),
  }), 'utf8');
  if (header.length > MAX_HEADER_BYTES) fail('Encryption header is unexpectedly large');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(header.length, 0);
  const envelope = Buffer.concat([MAGIC, length, header]);
  const cipher = createCipheriv('aes-256-gcm', deriveFileKey(masterKey, salt), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(envelope);

  const plainHash = createHash('sha256');
  const encryptedHash = createHash('sha256');
  let plainBytes = 0;
  let encryptedBytes = 0;
  const output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });

  try {
    await writeChunk(output, envelope);
    encryptedHash.update(envelope);
    encryptedBytes += envelope.length;
    for await (const chunk of readable) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      plainHash.update(buffer);
      plainBytes += buffer.length;
      const encrypted = cipher.update(buffer);
      await writeChunk(output, encrypted);
      encryptedHash.update(encrypted);
      encryptedBytes += encrypted.length;
    }
    const final = cipher.final();
    const tag = cipher.getAuthTag();
    await writeChunk(output, final);
    await writeChunk(output, tag);
    encryptedHash.update(final);
    encryptedHash.update(tag);
    encryptedBytes += final.length + tag.length;
    await finishWritable(output);
  } catch (error) {
    output.destroy();
    rmSync(outputPath, { force: true });
    throw error;
  }

  return {
    algorithm: 'aes-256-gcm',
    key_id: keyId(masterKey),
    plaintext_sha256: plainHash.digest('hex'),
    plaintext_bytes: plainBytes,
    encrypted_sha256: encryptedHash.digest('hex'),
    encrypted_bytes: encryptedBytes,
  };
}

export async function encryptFile(inputPath, outputPath, masterKey) {
  return encryptReadable(createReadStream(inputPath), outputPath, masterKey, { sourceName: inputPath });
}

export async function encryptBuffer(buffer, outputPath, masterKey, sourceName = 'buffer') {
  return encryptReadable(Readable.from([buffer]), outputPath, masterKey, { sourceName });
}

async function readEnvelope(inputPath) {
  const info = statSync(inputPath);
  if (!info.isFile() || info.size < MAGIC.length + 4 + TAG_BYTES) fail('Encrypted artifact is empty or truncated');
  const fd = openSync(inputPath, 'r');
  try {
    const prefix = Buffer.alloc(MAGIC.length + 4);
    const prefixRead = readFileRange(fd, prefix, 0);
    if (prefixRead !== prefix.length || !prefix.subarray(0, MAGIC.length).equals(MAGIC)) fail('Invalid backup artifact magic');
    const headerBytes = prefix.readUInt32BE(MAGIC.length);
    if (headerBytes <= 0 || headerBytes > MAX_HEADER_BYTES) fail('Invalid backup artifact header length');
    const header = Buffer.alloc(headerBytes);
    if (readFileRange(fd, header, prefix.length) !== header.length) fail('Truncated backup artifact header');
    const parsed = JSON.parse(header.toString('utf8'));
    if (parsed.version !== 1 || parsed.algorithm !== 'aes-256-gcm' || parsed.kdf !== 'hkdf-sha256' || parsed.tag_bytes !== TAG_BYTES) {
      fail('Unsupported backup artifact format');
    }
    const envelope = Buffer.concat([prefix, header]);
    const tag = Buffer.alloc(TAG_BYTES);
    if (readFileRange(fd, tag, info.size - TAG_BYTES) !== TAG_BYTES) fail('Truncated backup authentication tag');
    const ciphertextStart = envelope.length;
    const ciphertextEnd = info.size - TAG_BYTES - 1;
    if (ciphertextEnd < ciphertextStart - 1) fail('Invalid encrypted payload length');
    return { info, parsed, envelope, tag, ciphertextStart, ciphertextEnd };
  } finally {
    closeSync(fd);
  }
}

function readFileRange(fd, buffer, position) {
  let total = 0;
  while (total < buffer.length) {
    const count = requireReadSync(fd, buffer, total, buffer.length - total, position + total);
    if (count === 0) break;
    total += count;
  }
  return total;
}

function requireReadSync(fd, buffer, offset, length, position) {
  // Imported lazily to keep the public surface small and make this helper easy to test.
  return readSyncCompat(fd, buffer, offset, length, position);
}

import { readSync as readSyncCompat } from 'node:fs';

export async function decryptFile(inputPath, outputPath, masterKey, { verifyOnly = false } = {}) {
  const envelope = await readEnvelope(inputPath);
  const salt = Buffer.from(envelope.parsed.salt, 'base64');
  const iv = Buffer.from(envelope.parsed.iv, 'base64');
  if (salt.length !== 32 || iv.length !== 12) fail('Invalid encryption parameters');
  const decipher = createDecipheriv('aes-256-gcm', deriveFileKey(masterKey, salt), iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(envelope.envelope);
  decipher.setAuthTag(envelope.tag);
  const plainHash = createHash('sha256');
  let plainBytes = 0;
  let output;
  if (!verifyOnly) {
    if (!outputPath) fail('Decryption output path is required');
    if (existsSync(outputPath)) fail(`Refusing to overwrite decrypted output: ${outputPath}`);
    mkdirSync(dirname(outputPath), { recursive: true, mode: 0o700 });
    output = createWriteStream(outputPath, { flags: 'wx', mode: 0o600 });
  }
  try {
    if (envelope.ciphertextEnd >= envelope.ciphertextStart) {
      for await (const chunk of createReadStream(inputPath, { start: envelope.ciphertextStart, end: envelope.ciphertextEnd })) {
        const plain = decipher.update(chunk);
        plainHash.update(plain);
        plainBytes += plain.length;
        if (output) await writeChunk(output, plain);
      }
    }
    const final = decipher.final();
    plainHash.update(final);
    plainBytes += final.length;
    if (output) {
      await writeChunk(output, final);
      await finishWritable(output);
    }
  } catch (error) {
    if (output) output.destroy();
    if (outputPath) rmSync(outputPath, { force: true });
    throw new Error(`Backup authentication or decryption failed: ${error.message}`);
  }
  return { plaintext_sha256: plainHash.digest('hex'), plaintext_bytes: plainBytes };
}

function unsignedManifest(manifest) {
  const copy = structuredClone(manifest);
  delete copy.integrity;
  return copy;
}

export function sealManifestObject(manifest, masterKey) {
  const unsigned = unsignedManifest(manifest);
  const value = createHmac('sha256', deriveManifestKey(masterKey)).update(canonicalJson(unsigned)).digest('hex');
  return {
    ...unsigned,
    integrity: { algorithm: 'hmac-sha256', key_id: keyId(masterKey), value },
  };
}

export function verifyManifestSignature(manifest, masterKey) {
  if (!manifest?.integrity || manifest.integrity.algorithm !== 'hmac-sha256') fail('Manifest HMAC is missing or unsupported');
  if (manifest.integrity.key_id !== keyId(masterKey)) fail('Manifest key ID does not match the supplied backup key');
  const expected = createHmac('sha256', deriveManifestKey(masterKey)).update(canonicalJson(unsignedManifest(manifest))).digest('hex');
  const supplied = manifest.integrity.value;
  if (!/^[a-f0-9]{64}$/.test(supplied || '') || !timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(supplied, 'hex'))) {
    fail('Manifest HMAC verification failed');
  }
}

export async function verifyManifestFile(manifestPath, masterKey) {
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  verifyManifestSignature(manifest, masterKey);
  if (manifest.format !== 'marg-backup-manifest-v1' || !Array.isArray(manifest.artifacts) || manifest.artifacts.length === 0) {
    fail('Manifest structure is invalid or has no artifacts');
  }
  const root = dirname(resolve(manifestPath));
  const seen = new Set();
  for (const artifact of manifest.artifacts) {
    if (!artifact || typeof artifact.path !== 'string' || !artifact.path || isAbsolute(artifact.path)) fail('Manifest artifact path is invalid');
    const fullPath = resolve(root, artifact.path);
    if (!pathIsInside(fullPath, root)) fail('Manifest artifact escapes the backup directory');
    if (seen.has(fullPath)) fail('Manifest contains a duplicate artifact path');
    seen.add(fullPath);
    const encrypted = await sha256File(fullPath);
    if (encrypted.sha256 !== artifact.encrypted_sha256 || encrypted.bytes !== artifact.encrypted_bytes) {
      fail(`Encrypted checksum or size mismatch for ${artifact.path}`);
    }
    const plain = await decryptFile(fullPath, null, masterKey, { verifyOnly: true });
    if (plain.plaintext_sha256 !== artifact.plaintext_sha256 || plain.plaintext_bytes !== artifact.plaintext_bytes) {
      fail(`Decrypted checksum or size mismatch for ${artifact.path}`);
    }
  }
  return { artifact_count: manifest.artifacts.length, backup_id: manifest.backup_id };
}

function writeJsonAtomic(filePath, value) {
  const temporary = `${filePath}.tmp-${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  renameSync(temporary, filePath);
}

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));
  const repositoryRoot = options['repository-root'] ? resolve(options['repository-root']) : null;
  if (command === 'generate-key') {
    const output = options.out;
    if (!output || !isAbsolute(output)) fail('--out must be an absolute path');
    assertOutsideRepository(output, repositoryRoot, 'Backup key');
    if (existsSync(output)) fail('Refusing to overwrite an existing backup key');
    mkdirSync(dirname(output), { recursive: true, mode: 0o700 });
    writeFileSync(output, randomBytes(32), { mode: 0o600, flag: 'wx' });
    process.stdout.write(`Created backup key outside repository (key id ${keyId(readKeyFile(output, { repositoryRoot }))})\n`);
    return;
  }

  const keyFile = options['key-file'];
  const masterKey = readKeyFile(keyFile, { repositoryRoot });
  if (command === 'key-info') {
    process.stdout.write(`Backup key is readable and permission-safe (key id ${keyId(masterKey)})\n`);
    return;
  }
  if (command === 'encrypt') {
    const result = await encryptFile(options.in, options.out, masterKey);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (command === 'decrypt') {
    const result = await decryptFile(options.in, options.out, masterKey);
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  if (command === 'seal-manifest') {
    const manifestPath = resolve(options.manifest);
    writeJsonAtomic(manifestPath, sealManifestObject(JSON.parse(readFileSync(manifestPath, 'utf8')), masterKey));
    process.stdout.write('Manifest sealed\n');
    return;
  }
  if (command === 'verify-manifest') {
    const result = await verifyManifestFile(resolve(options.manifest), masterKey);
    process.stdout.write(`Verified ${result.artifact_count} encrypted artifacts for ${result.backup_id}\n`);
    return;
  }
  fail('Usage: backup-crypto.mjs <generate-key|key-info|encrypt|decrypt|seal-manifest|verify-manifest> [options]');
}

const isDirect = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isDirect) {
  main().catch((error) => {
    process.stderr.write(`backup-crypto: ${error.message}\n`);
    process.exitCode = 1;
  });
}

#!/usr/bin/env node
'use strict';

// Pre-connection safety gate for destructive migration tests. Credentials are
// read only from the environment and are never echoed or included in errors.
const { domainToASCII } = require('url');

const FORBIDDEN_HOST_SUFFIXES = ['supabase.co', 'supabase.com', 'supabase.net'];
const FORBIDDEN_PROJECT_REFS = ['kduqtrumhveteyjkyltf', 'hmgdzkszzuaivyqeeitu'];
const TARGET_OVERRIDE_PARAMS = new Set([
  'host', 'hostaddr', 'port', 'dbname', 'database', 'user', 'password',
  'passfile', 'service', 'servicefile'
]);

function fail(code) {
  const error = new Error(code);
  error.code = code;
  throw error;
}

function normalizeHost(value) {
  let host = String(value || '').trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
  host = host.replace(/\.+$/, '');
  try { host = domainToASCII(host) || host; } catch (_) { fail('invalid_database_hostname'); }
  return host;
}

function decoded(value) {
  try { return decodeURIComponent(String(value || '')); } catch (_) { fail('invalid_database_url_encoding'); }
}

function validateDisposableTarget(env = process.env) {
  const raw = String(env.DISPOSABLE_DATABASE_URL || '');
  const expectedDatabase = String(env.MARG_DISPOSABLE_DATABASE_NAME || '');
  if (!raw) fail('database_url_required');
  if (!/^marg_(?:disposable|atomic_test)_[A-Za-z0-9_]+$/.test(expectedDatabase)) fail('invalid_disposable_database_name');

  let target;
  try { target = new URL(raw); } catch (_) { fail('invalid_database_url'); }
  if (target.protocol !== 'postgres:' && target.protocol !== 'postgresql:') fail('invalid_database_protocol');
  if (!target.hostname) fail('database_hostname_required');

  const host = normalizeHost(decoded(target.hostname));
  const username = decoded(target.username).toLowerCase();
  const databasePath = decoded(target.pathname).replace(/^\/+/, '').replace(/\/+$/, '');
  if (!databasePath || databasePath.includes('/') || databasePath !== expectedDatabase) fail('database_name_mismatch');

  for (const key of target.searchParams.keys()) {
    if (TARGET_OVERRIDE_PARAMS.has(String(key).toLowerCase())) fail('database_target_override_parameter_forbidden');
  }
  if (FORBIDDEN_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith('.' + suffix))) fail('hosted_database_forbidden');
  if (FORBIDDEN_PROJECT_REFS.some((ref) => host.includes(ref) || username.includes(ref))) fail('known_database_project_forbidden');

  const local = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (!local) {
    if (env.MARG_ALLOW_REMOTE_DISPOSABLE_DB !== 'yes') fail('remote_database_opt_in_required');
    const allowedHost = normalizeHost(env.MARG_DISPOSABLE_HOST);
    if (!allowedHost || host !== allowedHost) fail('remote_database_host_not_allowlisted');
    if (!String(env.MARG_DISPOSABLE_SERVER_ADDRESS || '').trim()) fail('remote_database_address_required');
  }
  return { host, database:databasePath, local };
}

if (require.main === module) {
  try {
    validateDisposableTarget(process.env);
  } catch (error) {
    process.stderr.write('Refusing to run destructive database tests: ' + String(error && error.code || 'database_target_validation_failed') + '.\n');
    process.exit(2);
  }
}

module.exports = { validateDisposableTarget, normalizeHost };

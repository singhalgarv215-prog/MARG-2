import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const L = require('./marg-library.js');

let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log('PASS ' + name); }

function make(handler, overrides = {}) {
  const calls = [];
  const client = L.createClient(Object.assign({
    baseUrl: 'https://project.supabase.co',
    getUserId: () => 'u1',
    request: async (path, init = {}) => { calls.push({ path, init }); return handler(path, init, calls); }
  }, overrides));
  return { client, calls };
}

await check('LIB1 files list is scoped to the signed-in owner, newest first, with no file content', async () => {
  const { client, calls } = make(() => [{ id: 'f1', display_name: 'notes.md', mime_type: 'text/markdown', byte_size: 120, processing_status: 'ready', created_at: '2026-12-01T00:00:00Z', storage_path: 'u1/f1/notes.md' }]);
  const files = await client.listFiles();
  assert.equal(files.length, 1);
  assert.match(calls[0].path, /^\/rest\/v1\/knowledge_files\?/);
  assert.match(calls[0].path, /user_id=eq\.u1/);
  assert.match(calls[0].path, /order=created_at\.desc/);
  assert.doesNotMatch(calls[0].path, /knowledge_chunks|content/);
  assert.equal(files[0].name, 'notes.md');
  assert.equal(files[0].storage_path, undefined, 'storage paths are not exposed to the screen');
});

await check('LIB2 signed-out users get an empty list and no request is made', async () => {
  const { client, calls } = make(() => [], { getUserId: () => '' });
  assert.deepEqual(await client.listFiles(), []);
  assert.deepEqual(await client.listPhotos(), []);
  assert.equal(calls.length, 0);
});

await check('LIB3 deleting a file removes the stored object first, then the row, scoped to the owner', async () => {
  const { client, calls } = make((path, init) => {
    if (path.startsWith('/rest/v1/knowledge_files?select=')) return [{ id: 'f1', storage_path: 'u1/f1/my notes.md' }];
    return null;
  });
  const result = await client.deleteFile('f1');
  assert.equal(result.ok, true);
  const lookup = calls.find((c) => c.path.startsWith('/rest/v1/knowledge_files?select='));
  assert.match(lookup.path, /id=eq\.f1/);
  assert.match(lookup.path, /user_id=eq\.u1/, 'the lookup that finds the stored path must also be owner-scoped');
  const order = calls.map((c) => (c.init.method || 'GET') + ' ' + c.path);
  const objectIndex = order.findIndex((entry) => entry.startsWith('DELETE /storage/v1/object/user-knowledge/'));
  const rowIndex = order.findIndex((entry) => entry.startsWith('DELETE /rest/v1/knowledge_files?'));
  assert.ok(objectIndex >= 0 && rowIndex > objectIndex, order.join('\n'));
  assert.match(order[objectIndex], /u1\/f1\/my%20notes\.md$/);
  assert.match(order[rowIndex], /id=eq\.f1/);
  assert.match(order[rowIndex], /user_id=eq\.u1/);
});

await check('LIB4 a file that is not the owner\'s (no row returned) is never deleted anywhere', async () => {
  const { client, calls } = make(() => []);
  const result = await client.deleteFile('someone-elses');
  assert.equal(result.ok, false);
  assert.equal(calls.filter((c) => c.init.method === 'DELETE').length, 0);
});

await check('LIB5 a missing stored object (404) still lets the row be removed; any other storage failure keeps the row', async () => {
  const notFound = make((path, init) => {
    if (path.startsWith('/rest/v1/knowledge_files?select=')) return [{ id: 'f1', storage_path: 'u1/f1/a.md' }];
    if (init.method === 'DELETE' && path.startsWith('/storage/')) { const e = new Error('persistence_404'); e.status = 404; throw e; }
    return null;
  });
  assert.equal((await notFound.client.deleteFile('f1')).ok, true);
  const broken = make((path, init) => {
    if (path.startsWith('/rest/v1/knowledge_files?select=')) return [{ id: 'f1', storage_path: 'u1/f1/a.md' }];
    if (init.method === 'DELETE' && path.startsWith('/storage/')) { const e = new Error('persistence_500'); e.status = 500; throw e; }
    return null;
  });
  const result = await broken.client.deleteFile('f1');
  assert.equal(result.ok, false);
  assert.equal(broken.calls.filter((c) => c.init.method === 'DELETE' && c.path.startsWith('/rest/v1/')).length, 0, 'the row must stay so the student can retry');
});

await check('LIB6 photos list excludes soft-deleted rows and exposes only display fields', async () => {
  const { client, calls } = make(() => [{ id: 'p1', original_filename: 'page.png', mime_type: 'image/png', byte_size: 2048, created_at: '2026-12-02T00:00:00Z', storage_path: 'u1/t/p1/source.png', thumbnail_path: 'u1/t/p1/thumbnail.jpg', conversation_id: 't', ocr_text: 'secret text' }]);
  const photos = await client.listPhotos();
  assert.match(calls[0].path, /^\/rest\/v1\/question_images\?/);
  assert.match(calls[0].path, /user_id=eq\.u1/);
  assert.match(calls[0].path, /deleted_at=is\.null/);
  assert.doesNotMatch(calls[0].path, /ocr_text/);
  assert.equal(photos[0].name, 'page.png');
  assert.equal(photos[0].ocr_text, undefined);
  assert.equal(photos[0].storage_path, undefined);
  assert.equal(photos[0].thumbnail_path, undefined);
});

await check('LIB7 a photo thumbnail URL is signed for the photo\'s own path and is short-lived', async () => {
  const { client, calls } = make((path, init) => {
    if (path.startsWith('/rest/v1/question_images?select=')) return [{ id: 'p1', storage_path: 'u1/t/p1/source.png', thumbnail_path: 'u1/t/p1/thumbnail.jpg' }];
    if (path.startsWith('/storage/v1/object/sign/')) return { signedURL: '/object/sign/question-images/u1/t/p1/thumbnail.jpg?token=abc' };
    return null;
  });
  const url = await client.photoUrl('p1');
  assert.equal(url, 'https://project.supabase.co/storage/v1/object/sign/question-images/u1/t/p1/thumbnail.jpg?token=abc');
  const sign = calls.find((c) => c.path.startsWith('/storage/v1/object/sign/'));
  assert.match(sign.path, /question-images\/u1\/t\/p1\/thumbnail\.jpg$/);
  assert.ok(JSON.parse(sign.init.body).expiresIn <= 600);
  const none = make(() => []);
  assert.equal(await none.client.photoUrl('missing'), '');
});

await check('LIB8 deleting a photo removes both stored images then the row, owner-scoped; unknown ids delete nothing', async () => {
  const { client, calls } = make((path) => {
    if (path.startsWith('/rest/v1/question_images?select=')) return [{ id: 'p1', storage_path: 'u1/t/p1/source.png', thumbnail_path: 'u1/t/p1/thumbnail.jpg' }];
    return null;
  });
  assert.equal((await client.deletePhoto('p1')).ok, true);
  const deletes = calls.filter((c) => c.init.method === 'DELETE').map((c) => c.path);
  assert.ok(deletes.some((p) => /question-images\/u1\/t\/p1\/source\.png$/.test(p)));
  assert.ok(deletes.some((p) => /question-images\/u1\/t\/p1\/thumbnail\.jpg$/.test(p)));
  const rowDelete = deletes.find((p) => p.startsWith('/rest/v1/question_images?'));
  assert.match(rowDelete, /id=eq\.p1/);
  assert.match(rowDelete, /user_id=eq\.u1/);
  assert.ok(deletes.indexOf(rowDelete) === deletes.length - 1, 'the row is removed last');
  const other = make(() => []);
  assert.equal((await other.client.deletePhoto('x')).ok, false);
  assert.equal(other.calls.filter((c) => c.init.method === 'DELETE').length, 0);
});

await check('LIB9 saving a pasted photo uploads under the owner\'s own folder, then records it; failure to record removes the upload', async () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
  const attachment = { data: png, mimeType: 'image/png', name: 'screenshot.png', byteSize: 8, width: 10, height: 10, thumbnailData: png };
  const ok = make((path, init) => {
    if (path.startsWith('/rest/v1/question_images?select=id,byte_size')) return [];
    if (path === '/rest/v1/question_images' && init.method === 'POST') return null;
    return {};
  }, { newId: () => 'img-1' });
  const saved = await ok.client.savePhoto(attachment, { conversationId: 'thread-9', pageOrder: 1 });
  assert.equal(saved.libraryId, 'img-1');
  const uploads = ok.calls.filter((c) => c.init.method === 'POST' && c.path.startsWith('/storage/v1/object/question-images/'));
  assert.equal(uploads.length, 2);
  uploads.forEach((u) => assert.match(u.path, /question-images\/u1\/thread-9\/img-1\//));
  const row = JSON.parse(ok.calls.find((c) => c.path === '/rest/v1/question_images' && c.init.method === 'POST').init.body);
  assert.equal(row.user_id, 'u1');
  assert.equal(row.conversation_id, 'thread-9');
  assert.equal(row.mime_type, 'image/png');
  const failing = make((path, init) => {
    if (path.startsWith('/rest/v1/question_images?select=id,byte_size')) return [];
    if (path === '/rest/v1/question_images' && init.method === 'POST') { const e = new Error('persistence_500'); e.status = 500; throw e; }
    return {};
  }, { newId: () => 'img-2' });
  await assert.rejects(() => failing.client.savePhoto(attachment, { conversationId: 'thread-9', pageOrder: 1 }));
  assert.ok(failing.calls.some((c) => c.init.method === 'DELETE' && /img-2\/source\.png$/.test(c.path)), 'the orphaned upload is removed');
});

await check('LIB10 the photo limits and non-image types are refused before any upload', async () => {
  const png = Buffer.from('89504e47', 'hex').toString('base64');
  const full = make(() => Array.from({ length: 500 }, (_, i) => ({ id: 'p' + i, byte_size: 1 })));
  await assert.rejects(() => full.client.savePhoto({ data: png, mimeType: 'image/png', name: 'a.png', byteSize: 4 }, { conversationId: 't' }), /limit/i);
  assert.equal(full.calls.filter((c) => c.path.startsWith('/storage/')).length, 0);
  const wrong = make(() => []);
  await assert.rejects(() => wrong.client.savePhoto({ data: png, mimeType: 'application/x-msdownload', name: 'a.exe', byteSize: 4 }, { conversationId: 't' }));
  assert.equal(wrong.calls.length, 0);
  const signedOut = make(() => [], { getUserId: () => '' });
  await assert.rejects(() => signedOut.client.savePhoto({ data: png, mimeType: 'image/png', name: 'a.png', byteSize: 4 }, { conversationId: 't' }));
});

await check('LIB11 the module names no exam, section or goal vocabulary', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('./marg-library.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bCAT\b|\bVARC\b|\bDILR\b|\bQA\b|goal_id|goals/);
});

await check('LIB12 wiring: the page loads the module eagerly, offers Photos and Files in the sidebar and menu, and saves pasted photos without the CAT loader', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('./marg-app.js', import.meta.url), 'utf8');
  const artifact = JSON.parse(fs.readFileSync(new URL('./frontend-artifact.json', import.meta.url), 'utf8'));
  assert.match(html, /<script[^>]+src="\/marg-library\.js/);
  assert.ok(artifact.files.includes('marg-library.js'));
  assert.match(html, /id="dnav-photos"[^>]*openMargLibrary\('photos'\)/);
  assert.match(html, /id="dnav-files"[^>]*openMargLibrary\('files'\)/);
  assert.match(html, /id="marg-library-backdrop"/);
  assert.match(app, /function openMargLibrary\(/);
  assert.match(app, /getMargLibraryClient\(\)\.savePhoto\(/);
  assert.doesNotMatch(app, /marg-library-(title|sub)'\)\.innerHTML|marg-library-body'\)\.innerHTML/, 'names are shown as text, never as HTML');
  const loader = require('./marg-cat-loader.js');
  assert.ok(!loader.ASSETS.some((asset) => /marg-library/.test(asset)));
});

console.log('RESULT ' + checks + ' library checks passed (mocked requests; no real storage or database)');

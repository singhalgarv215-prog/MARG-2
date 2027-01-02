// About, How it works and Features: the new design's public pages.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('./', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, root), 'utf8');
const pages = { about: 'About MARG', 'how-it-works': 'How it works', features: 'Features' };
let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }

const vercel = JSON.parse(read('vercel.json'));
const manifest = JSON.parse(read('frontend-artifact.json'));

check('P1 each page has its own address, ahead of the catch-all', () => {
  const all = vercel.routes.map((r) => r.src || r.handle);
  for (const slug of Object.keys(pages)) {
    const at = all.indexOf('/' + slug);
    assert.ok(at >= 0 && at < all.indexOf('filesystem'), slug);
    assert.equal(vercel.routes[at].dest, '/' + slug + '.html');
  }
});
check('P2 the pages and their stylesheet are shipped', () => {
  for (const file of [...Object.keys(pages).map((s) => s + '.html'), 'marg-pages.css']) assert.ok(manifest.files.includes(file), file);
});
check('P3 each page has one heading, the top line, and fits a phone', () => {
  for (const [slug, heading] of Object.entries(pages)) {
    const html = read(slug + '.html');
    assert.equal((html.match(/<h1[\s>]/g) || []).length, 1, slug);
    assert.ok(html.includes('<h1>' + heading + '</h1>'), slug);
    assert.ok(html.includes('Let MARG find your way.'), slug);
    assert.match(html, /name="viewport"/);
    assert.match(html, /aria-current="page"/);
  }
  assert.match(read('marg-pages.css'), /@media \(max-width: ?720px\)/);
});
check('P4 every link leads somewhere that exists', () => {
  const known = new Set(['/', '/about', '/how-it-works', '/features', '/privacy', '/terms', '/help', '/sign-in', '/sign-up', 'mailto:hello@trymarg.com']);
  for (const slug of Object.keys(pages)) {
    const links = [...read(slug + '.html').matchAll(/<a\b[^>]*\shref="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(links.length >= 6, slug);
    for (const href of links) assert.ok(known.has(href), slug + ' links to ' + href);
  }
});
check('P5 the pages run no scripts', () => {
  for (const slug of Object.keys(pages)) assert.doesNotMatch(read(slug + '.html'), /<script/i);
});
console.log('PASS all checks (' + checks + ')');

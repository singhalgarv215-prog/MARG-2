// The new design on the front page, the app colours, Privacy and Terms.
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const html = read('index.html');
let checks = 0;
function check(name, fn) { fn(); checks += 1; console.log('PASS ' + name); }
const landing = html.slice(html.indexOf('<div id="landing-page">'), html.indexOf('<div id="welcome-overlay">'));

check('D1 the front page is the one-screen design', () => {
  assert.ok(landing.includes('Have an idea? Let&#39;s figure out where it can go.') || landing.includes("Have an idea? Let's figure out where it can go."));
  assert.ok(landing.includes('Stuck anywhere? Let MARG find your way.'));
  assert.equal((landing.match(/<h1[\s>]/g) || []).length, 1);
});
check('D2 the sign-in path is still wired', () => {
  for (const id of ['homepage-chat-entry', 'homepage-chat-input', 'homepage-chat-send', 'homepage-chat-status']) assert.ok(landing.includes('id="' + id + '"'), id);
  assert.match(landing, /onsubmit="return submitHomepageChat\(event\)"/);
  assert.match(landing, /startDirectHomepageLogin\(\)/);
});
check('D3 the front page links to every page', () => {
  for (const href of ['/how-it-works', '/features', '/about', '/privacy', '/terms']) assert.ok(landing.includes('href="' + href + '"'), href);
});
check('D4 the app uses the design colours and fonts', () => {
  assert.match(html, /--bg:#F9F7E8/i);
  assert.match(html, /--text:#12291F/i);
  assert.match(html, /family=Fraunces/);
  assert.doesNotMatch(html, /Playfair|DM Sans/);
  assert.match(html, /marg-theme\.css\?v=/);
});
check('D5 no black surfaces are left in the page styles', () => {
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n') + read('pilot-ui.css');
  const dark = css.match(/background(-color)?:\s*#(000000|000|0[0-9a-f]0[0-9a-f]0[0-9a-f]|111111|111|1a1a1a|1e1e1e|080808)\b/gi) || [];
  assert.deepEqual(dark, []);
});
check('D6 Terms and Privacy use the new design and have their own address', () => {
  const vercel = JSON.parse(read('vercel.json'));
  assert.ok(vercel.routes.some((r) => r.src === '/terms' && r.dest === '/terms.html'));
  assert.ok(JSON.parse(read('frontend-artifact.json')).files.includes('terms.html'));
  for (const f of ['terms.html', 'privacy.html']) {
    assert.match(read(f), /marg-pages\.css/);
    assert.equal((read(f).match(/<h1[\s>]/g) || []).length, 1, f);
  }
});
console.log('PASS all checks (' + checks + ')');

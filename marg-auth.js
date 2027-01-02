/* Email sign-in, sign-up and password pages. A finished sign-in is handed to the
   app in the address fragment, exactly as Google sign-in does, so there is one
   session path. Passwords are only ever sent to Supabase and never stored. */
(function () {
  var MARG_IS_STAGING = typeof window !== 'undefined' && !!window.MARG_ENV && window.MARG_ENV.name === 'staging';
  var SUPABASE_URL = MARG_IS_STAGING ? window.MARG_ENV.supabaseUrl : 'https://kduqtrumhveteyjkyltf.supabase.co';
  var SUPABASE_ANON_KEY = MARG_IS_STAGING ? window.MARG_ENV.anonKey : 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYXNlIiwicmVmIjoia2R1cXRydW1odmV0ZXlqa3lsdGYiLCJyb2xlIjoiYW5vbiIsImlhdCI6MTc3OTE2NzQzMywiZXhwIjoyMDk0NzQzNDMzfQ.iUmZLf_GaeTyv2xD0VYY7sYEiTgavQVbITmc-KC6ZPo';
  var MIN_PASSWORD = 8;
  var WRONG = 'That email or password did not match.';
  var SEND_FAILED = 'We could not send that email just now. Please try again later, or use Continue with Google.';

  function cleanEmail(value) { return String(value || '').trim().toLowerCase(); }
  function validEmail(value) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value); }
  function home(path) { return encodeURIComponent(window.location.origin + path); }
  function handOff(data) {
    return '/#access_token=' + encodeURIComponent(data.access_token) + '&refresh_token=' + encodeURIComponent(data.refresh_token || '') + '&expires_in=' + encodeURIComponent(data.expires_in || 3600);
  }
  function problem(data) {
    var code = data && (data.error_code || data.code || data.error) || '';
    if (code === 'invalid_credentials' || code === 'invalid_grant') return { error: WRONG };
    if (code === 'email_not_confirmed') return { error: 'Confirm your email first. Check your inbox for the link.', unconfirmed: true };
    if (code === 'weak_password') return { error: 'Choose a longer password that is harder to guess.' };
    if (code === 'same_password') return { error: 'Choose a password you have not used here before.' };
    if (code === 'user_already_exists') return { error: 'That email already has an account. Sign in instead.' };
    if (code === 'over_email_send_rate_limit' || code === 'email_address_not_authorized') return { error: SEND_FAILED };
    if (code === 'over_request_rate_limit') return { error: 'Too many tries. Please wait a few minutes.' };
    return { error: 'That did not work. Please try again.' };
  }
  async function call(path, body, method, token) {
    if (window.MARG_ENV && window.MARG_ENV.blocked) return { ok: false, data: {} };
    var headers = { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY };
    if (token) headers.Authorization = 'Bearer ' + token;
    try {
      var response = await fetch(SUPABASE_URL + '/auth/v1/' + path, { method: method || 'POST', headers: headers, body: JSON.stringify(body) });
      var data = await response.json().catch(function () { return {}; });
      return { ok: response.ok, data: data || {} };
    } catch (error) { return { ok: false, data: {} }; }
  }

  async function signIn(email, password) {
    email = cleanEmail(email);
    if (!validEmail(email) || !password) return { error: 'Enter your email and password.' };
    var r = await call('token?grant_type=password', { email: email, password: password });
    return r.ok && r.data.access_token ? { go: handOff(r.data) } : problem(r.data);
  }
  async function signUp(name, email, password) {
    name = String(name || '').trim().slice(0, 80); email = cleanEmail(email);
    if (!name) return { error: 'Enter your name.' };
    if (!validEmail(email)) return { error: 'Enter a real email address.' };
    if (String(password || '').length < MIN_PASSWORD) return { error: 'Use at least 8 characters for your password.' };
    var r = await call('signup?redirect_to=' + home('/'), { email: email, password: password, data: { full_name: name } });
    if (!r.ok) return problem(r.data);
    return r.data.access_token ? { go: handOff(r.data) } : { verify: email };
  }
  async function resend(email) {
    var r = await call('resend?redirect_to=' + home('/'), { type: 'signup', email: cleanEmail(email) });
    return r.ok ? { message: 'Sent again. Check your inbox and spam folder.' } : problem(r.data);
  }
  async function forgot(email) {
    email = cleanEmail(email);
    if (!validEmail(email)) return { error: 'Enter a real email address.' };
    var r = await call('recover?redirect_to=' + home('/reset-password'), { email: email });
    return r.ok ? { message: 'If an account uses that email, a reset link is on its way. Check your spam folder too.' } : problem(r.data);
  }
  async function reset(hash, password) {
    var params = new URLSearchParams(String(hash || '').replace(/^#/, ''));
    var token = params.get('access_token');
    if (!token) return { error: 'Open this page from the link in your reset email. Links expire, so you may need a new one.' };
    if (String(password || '').length < MIN_PASSWORD) return { error: 'Use at least 8 characters for your password.' };
    var r = await call('user', { password: password }, 'PUT', token);
    if (!r.ok) return problem(r.data);
    return { go: handOff({ access_token: token, refresh_token: params.get('refresh_token'), expires_in: params.get('expires_in') }) };
  }
  function googleUrl() { return SUPABASE_URL + '/auth/v1/authorize?provider=google&redirect_to=' + home('/'); }

  window.MargAuth = { signIn: signIn, signUp: signUp, resend: resend, forgot: forgot, reset: reset, googleUrl: googleUrl };

  var form = document.body && document.getElementById('auth-form');
  if (!form) return;
  var page = form.getAttribute('data-page');
  var status = document.getElementById('auth-status');
  var linkHash = window.location.hash || '';
  var sentTo = '';
  function field(id) { var el = document.getElementById(id); return el ? el.value : ''; }
  function say(text, bad) { status.textContent = text || ''; status.className = 'status' + (bad ? ' bad' : ''); }
  if (page === 'reset' && linkHash) window.history.replaceState({}, document.title, window.location.pathname);
  var failed = new URLSearchParams(linkHash.replace(/^#/, '')).get('error_description');
  if (failed) say('That link has expired or was already used. Ask for a new one.', true);
  var google = document.getElementById('auth-google');
  if (google) google.addEventListener('click', function () { window.location.href = googleUrl(); });
  var again = document.getElementById('auth-resend');
  if (again) again.addEventListener('click', async function () {
    again.disabled = true;
    var out = await resend(sentTo || field('auth-email'));
    say(out.message || out.error, !out.message); again.disabled = false;
  });
  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    var button = document.getElementById('auth-submit');
    button.disabled = true; say('One moment…');
    var out = page === 'signin' ? await signIn(field('auth-email'), field('auth-password'))
      : page === 'signup' ? await signUp(field('auth-name'), field('auth-email'), field('auth-password'))
      : page === 'forgot' ? await forgot(field('auth-email'))
      : await reset(linkHash, field('auth-password'));
    button.disabled = false;
    if (out.go) { window.location.assign(out.go); return; }
    if (out.verify) {
      sentTo = out.verify; form.hidden = true;
      document.getElementById('auth-verify').hidden = false;
      document.getElementById('auth-verify-email').textContent = out.verify;
      say(''); return;
    }
    say(out.message || out.error, !out.message);
    if (out.unconfirmed && again) again.hidden = false;
  });
})();

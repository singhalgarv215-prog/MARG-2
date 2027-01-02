/* Videos and background tasks. Both open from the "/" menu in one plain panel. */
(function (root) {
  'use strict';
  function parse(value) {
    var found = /^\/(videos|background|tasks)(?:\s+([\s\S]*))?$/i.exec(String(value || '').trim());
    return found ? { kind:found[1].toLowerCase(), text:String(found[2] || '').trim() } : null;
  }
  function escape(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; });
  }
  function rich(value) { return escape(value).replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>').replace(/^#{1,6}\s*(.+)$/gm, '<strong>$1</strong>'); }
  function videoList(videos) {
    if (!videos.length) return '<p>No videos found. Try other words.</p>';
    return videos.map(function (v) {
      return '<p><a href="https://www.youtube.com/watch?v=' + encodeURIComponent(v.id) + '" target="_blank" rel="noopener noreferrer">' + escape(v.title) + '</a><br><small>' + escape(v.channel) + ' · ' + escape(v.published) + '</small></p>';
    }).join('') + '<p><small>Found by YouTube search. Marg has not watched them.</small></p>';
  }
  function taskList(tasks) {
    if (!tasks.length) return '<p>No tasks yet. Type /background and what you want done.</p>';
    var label = { queued:'Waiting to start', running:'Working on it', done:'Ready', failed:'Could not finish' };
    return tasks.slice().reverse().map(function (task) {
      var sources = (task.sources || []).filter(function (s) { return /^https:\/\//.test(s.uri); }).map(function (s, i) {
        return '<li><a href="' + escape(s.uri) + '" target="_blank" rel="noopener noreferrer">' + escape(s.title || 'Source ' + (i + 1)) + '</a></li>';
      }).join('');
      return '<section><p><strong>' + escape(task.prompt) + '</strong><br><small>' + (label[task.status] || '') + '</small></p>'
        + (task.result ? '<details><summary>Read it</summary><div class="marg-extra-result">' + rich(task.result) + '</div>' + (sources ? '<ol>' + sources + '</ol>' : '') + '</details>' : '')
        + '<button type="button" data-delete="' + escape(task.id) + '">Delete</button></section>';
    }).join('');
  }
  function pending(tasks) { return tasks.some(function (t) { return t.status === 'queued' || t.status === 'running'; }); }

  // Coming back from another app, the address holds a one-time code. It is taken off the address at once and
  // finished after the person's sign-in has loaded.
  var RETURN = 'marg_connect_return';
  (function capture() {
    var found = root.location && /^\/connect\/([a-z]{2,20})\/?$/.exec(root.location.pathname || '');
    if (!found) return;
    var query = new root.URLSearchParams(root.location.search || '');
    try { root.sessionStorage.setItem(RETURN, JSON.stringify({ provider:found[1], code:query.get('code') || '', state:query.get('state') || '' })); } catch (e) {}
    root.history.replaceState({}, '', '/');
  })();
  function takeReturn() {
    try {
      var saved = root.sessionStorage.getItem(RETURN);
      if (saved) root.sessionStorage.removeItem(RETURN);
      return saved ? JSON.parse(saved) : null;
    } catch (e) { return null; }
  }
  function appList(apps) {
    return apps.map(function (app) {
      var name = escape(app.name), id = escape(app.id), action;
      if (app.connected) action = '<small>Connected</small> <button type="button" data-disconnect="' + id + '">Disconnect</button>';
      else if (app.ready) action = '<button type="button" data-connect="' + id + '">Connect</button>';
      else action = '<small>Not switched on yet</small>';
      return '<section><p><strong>' + name + '</strong></p>' + action + '</section>';
    }).join('') + '<p><small>Connecting only links the account for now. Marg does not yet read from or write to these apps. Disconnect deletes the key Marg saved; to remove access fully, also remove Marg inside that app.</small></p>';
  }
  function connections(note) {
    var area = panel('Connected apps');
    area.innerHTML = '<p>One moment…</p>';
    post('/connect', { op:'list' }).then(function (reply) {
      area.innerHTML = (note ? '<p><strong>' + escape(note) + '</strong></p>' : '') + (reply.apps ? appList(reply.apps) : failure(reply));
    });
  }
  function connect(id) {
    post('/connect', { op:'start', provider:id }).then(function (reply) {
      if (!reply.url) { panel('Connected apps').innerHTML = failure(reply); return; }
      if (!reply.check) { root.location.assign(reply.url); return; }
      panel('Connected apps').innerHTML = '<p>1. <a href="' + escape(reply.url) + '" target="_blank" rel="noopener noreferrer">Open the Marg bot in Telegram</a> and press Start.</p>'
        + '<p>2. Come back and press this.</p><button type="button" data-check="' + escape(id) + '">I pressed Start</button>';
    });
  }
  function finishReturn(tries) {
    var saved = takeReturn();
    if (!saved) return;
    if (!saved.code) { connections('The app was not connected.'); return; }
    (function attempt(left) {
      post('/connect', { op:'finish', provider:saved.provider, code:saved.code, state:saved.state }).then(function (reply) {
        // The app may still be loading the person's sign-in.
        if (reply.error && reply.error.message === 'Sign in to use this.' && left > 0) { root.setTimeout(function () { attempt(left - 1); }, 1000); return; }
        connections(reply.connected ? 'Connected.' : reply.error && reply.error.message || 'The app was not connected.');
      });
    })(tries);
  }

  root.MargExtras = { parse:parse, videoList:videoList, taskList:taskList, handle:handle, connections:connections, appList:appList, takeReturn:takeReturn };

  var doc = root.document, timer = null, WAIT = 'marg_tasks_waiting';
  function store(value) { try { if (value) root.localStorage.setItem(WAIT, '1'); else root.localStorage.removeItem(WAIT); } catch (e) {} }
  function waiting() { try { return root.localStorage.getItem(WAIT) === '1'; } catch (e) { return false; } }
  function post(path, body) {
    if (typeof root.margWorkerPost !== 'function') return Promise.resolve({ error:{ message:'Sign in to use this.' } });
    return root.margWorkerPost(path, body).catch(function () { return { error:{ message:'Marg could not be reached. Check your connection.' } }; });
  }

  function style() {
    if (doc.getElementById('marg-extras-style')) return;
    var css = doc.createElement('style');
    css.id = 'marg-extras-style';
    css.textContent = '#marg-extras{position:fixed;inset:0;z-index:1150;background:#FFFFFF;color:#12291F;overflow-y:auto;padding:16px max(16px,calc((100% - 640px)/2)) 40px;box-sizing:border-box;line-height:1.55;overflow-wrap:anywhere}'
      + '#marg-extras a{color:#2F6B4F}#marg-extras button{min-height:40px;border:1px solid #D9D8C4;border-radius:999px;background:none;color:#12291F;padding:6px 16px;font:inherit;cursor:pointer}'
      + '#marg-extras section{border-top:1px solid #D9D8C4;padding:8px 0 14px}.marg-extra-result{white-space:pre-wrap;margin:10px 0}'
      + '#marg-extras-ready{position:fixed;right:16px;bottom:90px;z-index:1100;min-height:44px;border:1px solid #2F6B4F;border-radius:999px;background:#FFFFFF;color:#12291F;padding:8px 18px;font:inherit;cursor:pointer}';
    doc.head.appendChild(css);
  }

  function panel(title) {
    style();
    var box = doc.getElementById('marg-extras');
    if (!box) {
      box = doc.createElement('div');
      box.id = 'marg-extras';
      box.innerHTML = '<button type="button" data-close="1">← Back to chat</button><h2></h2><div></div>';
      box.addEventListener('click', function (event) {
        var target = event.target;
        if (target.getAttribute('data-close')) return box.remove();
        var id = target.getAttribute('data-delete');
        if (id) post('/tasks', { op:'delete', id:id }).then(showTasks);
        var app = target.getAttribute('data-connect');
        if (app) connect(app);
        app = target.getAttribute('data-disconnect');
        if (app && root.confirm('Disconnect this app?')) post('/connect', { op:'disconnect', provider:app }).then(function (reply) { connections(reply.error ? reply.error.message : 'Disconnected.'); });
        app = target.getAttribute('data-check');
        if (app) post('/connect', { op:'check', provider:app }).then(function (reply) { connections(reply.connected ? 'Connected.' : reply.error && reply.error.message || 'Not found yet. Press Start in Telegram, then Connect again.'); });
      });
      doc.body.appendChild(box);
    }
    box.querySelector('h2').textContent = title;
    return box.querySelector('div');
  }

  function failure(reply) { return '<p>' + escape(reply && reply.error && reply.error.message || 'That is not switched on yet.') + '</p>'; }

  function showTasks(reply) {
    var tasks = reply && reply.tasks;
    var area = panel('Background tasks');
    area.innerHTML = tasks ? taskList(tasks) : failure(reply);
    if (tasks) watch(tasks);
  }

  function watch(tasks) {
    store(pending(tasks));
    if (timer) root.clearTimeout(timer);
    timer = pending(tasks) ? root.setTimeout(check, 20000) : null;
  }

  function check() {
    post('/tasks', { op:'list' }).then(function (reply) {
      if (!reply.tasks) return;
      watch(reply.tasks);
      var open = doc.getElementById('marg-extras');
      // Redraw only while something is still running, so an opened result stays open.
      if (open && open.querySelector('h2').textContent === 'Background tasks') { if (!open.querySelector('details[open]')) showTasks(reply); return; }
      if (!pending(reply.tasks) && reply.tasks.some(function (t) { return t.status === 'done'; })) ready();
    });
  }

  function ready() {
    if (doc.getElementById('marg-extras-ready')) return;
    style();
    var button = doc.createElement('button');
    button.id = 'marg-extras-ready';
    button.type = 'button';
    button.textContent = 'Your background task is ready';
    button.addEventListener('click', function () { button.remove(); post('/tasks', { op:'list' }).then(showTasks); });
    doc.body.appendChild(button);
  }

  // Returns true when the message was one of these commands.
  function handle(value) {
    var command = parse(value);
    if (!command) return false;
    if (command.kind === 'videos') {
      var area = panel('Videos');
      if (!command.text) { area.innerHTML = '<p>Type /videos and what you want to watch.</p>'; return true; }
      area.innerHTML = '<p>Searching YouTube…</p>';
      post('/videos', { query:command.text }).then(function (reply) { area.innerHTML = reply.videos ? videoList(reply.videos) : failure(reply); });
      return true;
    }
    panel('Background tasks').innerHTML = '<p>One moment…</p>';
    var adding = command.kind === 'background' && command.text;
    post('/tasks', adding ? { op:'add', prompt:command.text } : { op:'list' }).then(showTasks);
    return true;
  }

  if (doc && waiting()) root.setTimeout(check, 8000);
  if (doc) root.setTimeout(function () { finishReturn(60); }, 1500);
})(typeof window !== 'undefined' ? window : globalThis);

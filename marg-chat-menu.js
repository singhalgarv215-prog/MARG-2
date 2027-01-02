/* The menu on each chat: pin, mark unread, rename, duplicate, copy link, move to goal, archive, delete.
 * Settings are kept per account (and on the device). No exam or subject is named here. */
(function (root) {
  'use strict';
  var KEY = 'marg_chat_prefs_';
  var FLAGS = ['pinned', 'unread', 'archived', 'title', 'goalId', 'goalName'];

  function signedIn() {
    try { return typeof currentUser !== 'undefined' && currentUser && !isGuestMode && SUPABASE_TOKEN ? currentUser.id : ''; } catch (e) { return ''; }
  }
  function key() { return KEY + (signedIn() || 'guest'); }
  function read() { try { return JSON.parse(root.localStorage.getItem(key())) || {}; } catch (e) { return {}; } }
  function write(all) { try { root.localStorage.setItem(key(), JSON.stringify(all)); } catch (e) {} }
  function remote(path, options) { return margPersistenceRequest('/rest/v1/marg_chat_prefs' + path, options); }
  function send(userId, threadId, data) {
    var copy = Object.assign({}, data);
    delete copy.unsynced;
    return remote('?on_conflict=user_id,thread_id', { method:'POST', headers:executionLoopHeaders('resolution=merge-duplicates,return=minimal'),
      body:JSON.stringify({ user_id:userId, thread_id:threadId, data:copy, updated_at:new Date().toISOString() }) });
  }

  async function setPref(threadId, patch) {
    var owner = signedIn(), all = read(), data = Object.assign({}, all[threadId], patch);
    FLAGS.forEach(function (name) { if (!data[name]) delete data[name]; });
    delete data.unsynced;
    all[threadId] = data;
    write(all);
    if (!owner) return true;
    try { await send(owner, threadId, data); return true; }
    catch (e) { data.unsynced = true; write(all); return false; }
  }

  async function load() {
    var owner = signedIn();
    if (!owner) return read();
    try {
      var local = read(), ids = Object.keys(local);
      for (var i = 0; i < ids.length; i++) if (local[ids[i]].unsynced) { await send(owner, ids[i], local[ids[i]]); delete local[ids[i]].unsynced; }
      var rows = await remote('?select=thread_id,data&user_id=eq.' + encodeURIComponent(owner) + '&limit=1000', { headers:executionLoopHeaders() });
      if (!Array.isArray(rows) || signedIn() !== owner) return read();
      var all = {};
      rows.forEach(function (row) { all[row.thread_id] = row.data || {}; });
      write(all);
    } catch (e) {}
    return read();
  }

  async function forget(threadId) {
    var owner = signedIn(), all = read();
    delete all[threadId];
    write(all);
    if (!owner) return;
    try { await remote('?user_id=eq.' + encodeURIComponent(owner) + '&thread_id=eq.' + encodeURIComponent(threadId), { method:'DELETE', headers:executionLoopHeaders('return=minimal') }); } catch (e) {}
  }

  // Newest first with pinned chats on top. A chosen name is written onto the thread so every place shows it.
  function arrange(threads, prefs, activeId) {
    var shown = [], archived = [];
    threads.slice().reverse().forEach(function (thread) {
      var pref = prefs[thread.id] || {};
      if (pref.title) thread.title = pref.title;
      (pref.archived && thread.id !== activeId ? archived : shown).push(thread);
    });
    shown.sort(function (a, b) { return ((prefs[b.id] || {}).pinned ? 1 : 0) - ((prefs[a.id] || {}).pinned ? 1 : 0); });
    return { shown:shown, archived:archived };
  }

  function copyTitle(title) { var suffix = ' (copy)'; return String(title || 'Chat').slice(0, 80 - suffix.length) + suffix; }
  function copyRows(messages, sourceId, thread, userId, encode, newId) {
    return messages.filter(function (item) { return item.threadId === sourceId; }).map(function (item) {
      return { id:newId(), user_id:userId, role:item.role, content:encode(item.content, { threadId:thread.id, threadTitle:thread.title }), created_at:item.createdAt || new Date().toISOString() };
    });
  }

  function items(pref) {
    var list = [
      { id:'pin', label:pref.pinned ? 'Unpin' : 'Pin', key:'P' },
      { id:'unread', label:pref.unread ? 'Mark as read' : 'Mark as unread', key:'U' },
      { id:'rename', label:'Rename', key:'R' },
      { id:'duplicate', label:'Duplicate' },
      { id:'link', label:'Copy link', key:'C' },
      { id:'goal', label:'Move to goal' },
      { id:'archive', label:pref.archived ? 'Restore' : 'Archive', key:'A' },
      { id:'delete', label:'Delete', key:'⌫' }
    ];
    return signedIn() ? list : list.filter(function (item) { return item.id !== 'duplicate'; });
  }

  function escapeText(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]; });
  }
  function rowHtml(thread, pref, active, busy) {
    var id = escapeText(thread.id), title = escapeText(thread.title), on = active ? ' active' : '';
    var mark = (pref.pinned ? '<span class="chat-mark" title="Pinned">📌</span>' : '') + (pref.unread ? '<span class="chat-mark chat-unread" title="Unread">●</span>' : '');
    var goal = pref.goalName ? '<span class="sidebar-chat-goal">' + escapeText(pref.goalName) + '</span>' : '';
    return '<div class="sidebar-chat-row' + on + '"><button type="button" class="sidebar-chat-item' + on + '" onclick="openTopicChatFromSidebar(\'' + id + '\')" aria-current="' + (active ? 'page' : 'false') + '">'
      + mark + '<span class="sidebar-chat-title">' + title + '</span>' + goal + '</button>'
      + '<button type="button" class="sidebar-chat-more" data-chat-menu="' + id + '" aria-haspopup="menu" aria-label="Chat options: ' + title + '"' + (busy ? ' disabled' : '') + '>⋯</button></div>';
  }

  var api = { prefs:read, setPref:setPref, load:load, forget:forget, arrange:arrange, copyTitle:copyTitle, copyRows:copyRows, items:items, rowHtml:rowHtml,
    isArchived:function (id) { return !!(read()[id] || {}).archived; },
    opened:function (id) { if ((read()[id] || {}).unread) setPref(id, { unread:false }); } };
  root.MargChatMenu = api;

  var doc = root.document;
  if (!doc || !doc.addEventListener) return;

  // ---------- screen ----------
  var showArchived = false;
  function redraw() { if (typeof renderTopicChatToolbar === 'function') renderTopicChatToolbar(); }
  function say(text, kind) { if (typeof showComposerStatus === 'function') showComposerStatus(text, kind || 'info', kind === 'error'); }
  function close() { var old = doc.getElementById('marg-chat-menu'); if (old) old.remove(); }
  function el(tag, className, text) { var node = doc.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }

  function style() {
    if (doc.getElementById('marg-chat-menu-style')) return;
    var css = el('style');
    css.id = 'marg-chat-menu-style';
    css.textContent = '.sidebar-chat-more{background:none;border:0;color:inherit;font:inherit;min-width:36px;min-height:36px;border-radius:8px;cursor:pointer;flex:none}'
      + '.sidebar-chat-more:hover{background:rgba(18,41,31,0.08)}.chat-mark{font-size:11px;margin-right:5px;flex:none}.chat-unread{color:#2F6B4F}'
      + '.sidebar-chat-goal{display:block;font-size:11px;opacity:.6;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
      + '.chat-archive-toggle{background:none;border:0;color:inherit;opacity:.65;font:inherit;font-size:12px;padding:8px;cursor:pointer;text-align:left;width:100%}'
      + '#marg-chat-menu{position:fixed;z-index:1300;width:232px;max-height:70vh;overflow-y:auto;background:#FFFFFF;color:#12291F;border:1px solid #D9D8C4;border-radius:14px;padding:6px;box-shadow:0 12px 34px rgba(18,41,31,0.16);box-sizing:border-box}'
      + '#marg-chat-menu button{display:flex;justify-content:space-between;gap:10px;width:100%;min-height:40px;align-items:center;background:none;border:0;border-radius:9px;color:inherit;font:inherit;font-size:14px;padding:6px 10px;cursor:pointer;text-align:left}'
      + '#marg-chat-menu button:hover,#marg-chat-menu button:focus-visible{background:#F1EFDC}#marg-chat-menu kbd{opacity:.5;font:12px inherit}'
      + '@media(max-width:600px){#marg-chat-menu{left:8px!important;right:8px;top:auto!important;bottom:calc(8px + env(safe-area-inset-bottom));width:auto}#marg-chat-menu kbd{display:none}}';
    doc.head.appendChild(css);
  }

  function menuBox(anchor) {
    close(); style();
    var box = el('div'); box.id = 'marg-chat-menu'; box.setAttribute('role', 'menu');
    doc.body.appendChild(box);
    var rect = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { right:0, top:0 };
    box.style.left = Math.max(8, Math.min(rect.right + 4, root.innerWidth - 240)) + 'px';
    box._top = rect.top;
    return box;
  }
  function entry(box, label, hint, run) {
    var button = el('button'); button.type = 'button'; button.setAttribute('role', 'menuitem');
    button.appendChild(el('span', '', label));
    if (hint) button.appendChild(el('kbd', '', hint));
    button.addEventListener('click', function (event) { event.stopPropagation(); run(); });
    box.appendChild(button);
    return button;
  }
  function place(box) {
    box.style.top = Math.max(8, Math.min(box._top, root.innerHeight - box.offsetHeight - 8)) + 'px';
    var first = box.querySelector('button'); if (first) first.focus();
  }

  function find(id) { return margChatThreads.find(function (thread) { return thread.id === id; }); }
  function busy() { return isLoading || responseRegenerationInFlight || topicChatDeletionInFlight; }

  async function change(id, patch, note) {
    var saving = setPref(id, patch);
    redraw();
    var synced = await saving;
    if (note) say(synced ? note : note + ' Saved on this device only for now.');
  }

  function rename(id) {
    var thread = find(id);
    var title = String(root.prompt('Rename this chat', thread.title) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!title || title === thread.title) return;
    thread.title = title;
    persistTopicChatIndex();
    change(id, { title:title }, 'Chat renamed.');
  }

  function goalsOn() { return !!(root.MargGoalChats && root.MargGoals && root.MargGoals.isEnabled(root)); }

  // goal: copy into this goal's chats. Without one, a copy stays wherever the original is.
  async function duplicate(id, goal) {
    var source = find(id), userId = signedIn();
    if (!source || !userId || busy()) return;
    captureActiveTopicChat();
    var scope = goalsOn() ? margGoalScopes[id] || '' : '';
    var thread = { id:root.crypto.randomUUID(), title:copyTitle(source.title) };
    var rows = copyRows(margAllChatMessages, id, thread, userId, encodeTopicChatContent, function () { return root.crypto.randomUUID(); });
    if (!rows.length) return say('There is nothing to copy in this chat yet.');
    var ok = goal ? await root.MargGoalChats.copyInto(goal, thread, rows)
      : scope ? await root.MargGoalChats.copyToScope(scope, thread, rows)
      : !!(await sbFetch('chats', 'POST', rows) || {}).ok;
    if (signedIn() !== userId) return;
    if (!ok) return say('This chat could not be copied. Check your connection and try again.', 'error');
    margChatThreads.push(thread);
    margAllChatMessages = margAllChatMessages.concat(rows.map(decodeTopicChatRow));
    persistTopicChatIndex();
    openTopicChatFromSidebar(thread.id);
    say(goal ? 'Copied into “' + goal.title + '”. The original stays where it was.' : 'Chat copied.');
  }

  async function copyLink(id) {
    var link = root.location.origin + topicChatPathFor(id);
    try { await root.navigator.clipboard.writeText(link); say('Link copied. Only you can open this chat with it.'); }
    catch (e) { root.prompt('Copy this link. Only you can open this chat with it.', link); }
  }

  async function goals(id, anchor) {
    var list = [];
    try { list = root.MargSteps ? await root.MargSteps.load() : []; } catch (e) {}
    var box = menuBox(anchor), pref = read()[id] || {};
    list.forEach(function (goal) {
      // With goal memory on, a chat's goal is fixed when it starts, so this makes a copy inside the goal.
      if (goalsOn()) {
        if (!goal.dbId || margGoalScopes[id] !== goal.dbId) entry(box, goal.title, '', function () { close(); duplicate(id, goal); });
        return;
      }
      entry(box, goal.title, pref.goalId === goal.id ? '✓' : '', function () { close(); change(id, { goalId:goal.id, goalName:goal.title }, 'Moved to “' + goal.title + '”.'); });
    });
    if (pref.goalId && !goalsOn()) entry(box, 'Remove from goal', '', function () { close(); change(id, { goalId:'', goalName:'' }, 'Removed from the goal.'); });
    if (!list.length) entry(box, signedIn() ? 'No goals yet. Add one' : 'Sign in to keep goals', '', function () { close(); if (root.MargSteps) root.MargSteps.open(); });
    place(box);
  }

  function archive(id) {
    var pref = read()[id] || {};
    if (pref.archived) return change(id, { archived:false }, 'Chat restored.');
    if (id === margActiveThreadId && busy()) return;
    change(id, { archived:true, pinned:false }, 'Chat archived.');
    if (id !== margActiveThreadId) return;
    var prefs = read();
    var next = margChatThreads.slice().reverse().find(function (thread) { return thread.id !== id && !(prefs[thread.id] || {}).archived; });
    if (next) switchTopicChat(next.id); else createQuickTopicChat();
  }

  function open(id, anchor) {
    var thread = find(id);
    if (!thread) return;
    var box = menuBox(anchor), pref = read()[id] || {};
    var run = {
      pin:function () { close(); change(id, { pinned:!pref.pinned }); },
      unread:function () { close(); change(id, { unread:!pref.unread }); },
      rename:function () { close(); rename(id); },
      duplicate:function () { close(); duplicate(id); },
      link:function () { close(); copyLink(id); },
      goal:function () { goals(id, anchor); },
      archive:function () { close(); archive(id); },
      delete:function () { close(); requestDeleteTopicChat(id); }
    };
    items(pref).forEach(function (item) { entry(box, item.id === 'goal' && goalsOn() ? 'Copy to goal' : item.label, item.key, run[item.id]); });
    box._keys = { p:run.pin, u:run.unread, r:run.rename, c:run.link, a:run.archive, backspace:run.delete, delete:run.delete };
    place(box);
  }

  doc.addEventListener('click', function (event) {
    var trigger = event.target.closest && event.target.closest('[data-chat-menu]');
    if (trigger) { event.preventDefault(); event.stopPropagation(); return open(trigger.getAttribute('data-chat-menu'), trigger); }
    if (event.target.closest && event.target.closest('[data-chat-archived]')) { showArchived = !showArchived; return redraw(); }
    var box = doc.getElementById('marg-chat-menu');
    if (box && !box.contains(event.target)) close();
  }, true);
  doc.addEventListener('keydown', function (event) {
    var box = doc.getElementById('marg-chat-menu');
    if (!box || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key === 'Escape') return close();
    var run = box._keys && box._keys[String(event.key).toLowerCase()];
    if (run) { event.preventDefault(); run(); }
  });

  // The whole chat list, including the archived chats at the bottom.
  api.listHtml = function (threads, activeId, blocked) {
    style();
    var prefs = read(), out = arrange(threads, prefs, activeId);
    // with goal memory on, the name under a chat is the goal it really belongs to
    var named = function (thread) {
      var pref = prefs[thread.id] || {};
      return goalsOn() ? Object.assign({}, pref, { goalName:root.MargGoalChats.nameFor(thread.id) }) : pref;
    };
    var row = function (thread) { return rowHtml(thread, named(thread), thread.id === activeId, blocked); };
    var html = out.shown.map(row).join('');
    if (out.archived.length) html += '<button type="button" class="chat-archive-toggle" data-chat-archived="1">' + (showArchived ? 'Hide archived' : 'Archived (' + out.archived.length + ')') + '</button>'
      + (showArchived ? out.archived.map(row).join('') : '');
    return html;
  };
})(typeof window !== 'undefined' ? window : globalThis);

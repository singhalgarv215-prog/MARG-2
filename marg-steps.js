/* My Goals: save a goal from chat, keep one next step, and check in at a sensible time.
 * Progress is only what the person reported. No exam or subject is named here. */
(function (root) {
  'use strict';
  var KEY = 'marg_goals_simple_', STATE = 'marg_goals_checkin_';
  var synced = false;

  // ---------- rules with no screen or storage ----------
  var WANT = /\b(?:i (?:really )?(?:want|wanna|need|plan|am planning|am trying|am going) to|i'?m (?:planning|trying|going) to|my goal is(?: to)?)\s+/i;
  var NOT_A_GOAL = /^(?:know|ask|understand|see|hear|talk|say|check|die|give up|kill|hurt|end|quit everything)\b/i;
  function goalPart(message) {
    var text = String(message || '').replace(/[’]/g, "'"), found = WANT.exec(text);
    if (!found) return '';
    var rest = text.slice(found.index + found[0].length);
    return NOT_A_GOAL.test(rest) ? '' : rest;
  }
  function looksLikeGoal(message) { return goalPart(message).length > 3; }
  function titleFrom(message) {
    var rest = goalPart(message).split(/[.?!\n]/)[0].trim().slice(0, 100);
    return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : '';
  }
  function clean(value, max) { return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max); }
  function newId() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, function () { return Math.floor(Math.random() * 16).toString(16); });
  }
  function day(date) { return date.getFullYear() + '-' + ('0' + (date.getMonth() + 1)).slice(-2) + '-' + ('0' + date.getDate()).slice(-2); }
  function isDay(value) { return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')); }
  function daysBetween(a, b) { return Math.round((Date.parse(b) - Date.parse(a)) / 86400000); }
  function makeGoal(input) {
    input = input || {};
    return { id:newId(), title:clean(input.title, 100), byDate:isDay(input.byDate) ? input.byDate : '', step:clean(input.step, 240), stepDate:isDay(input.stepDate) ? input.stepDate : '', history:[] };
  }
  function done(goal, nextStep, nextDate) {
    var history = goal.history.slice(-29);
    if (goal.step) history.push({ step:goal.step, on:day(new Date()) });
    var next = clean(nextStep, 240), out = Object.assign({}, goal, { history:history, step:next, stepDate:isDay(nextDate) ? nextDate : '' });
    if (goal.steps && goal.steps.length) {
      var ticked = false;
      out.steps = goal.steps.map(function (item) { if (!ticked && !item.d && item.t === goal.step) { ticked = true; return { t:item.t, d:true }; } return item; });
      if (next && !out.steps.some(function (item) { return item.t === next && !item.d; }) && out.steps.length < MAX_STEPS) out.steps.push({ t:next, d:false });
      if (!next) out.step = firstOpen(out.steps);
    }
    return out;
  }
  // The small steps under a goal. Progress counts only what the person ticked.
  var MAX_STEPS = 30;
  function firstOpen(steps) { var open = steps.filter(function (item) { return !item.d; })[0]; return open ? open.t : ''; }
  function listOf(goal) { return goal.steps && goal.steps.length ? goal.steps.slice() : goal.step ? [{ t:goal.step, d:false }] : []; }
  function addStep(goal, text) {
    var t = clean(text, 200), steps = listOf(goal);
    if (!t || steps.length >= MAX_STEPS) return goal;
    steps.push({ t:t, d:false });
    return Object.assign({}, goal, { steps:steps, step:goal.step || firstOpen(steps) });
  }
  function toggleStep(goal, index) {
    var steps = listOf(goal);
    if (!steps[index]) return goal;
    var item = { t:steps[index].t, d:!steps[index].d }, history = (goal.history || []).slice(-29);
    steps[index] = item;
    if (item.d) history.push({ step:item.t, on:day(new Date()) });
    else for (var i = history.length - 1; i >= 0; i--) if (history[i].step === item.t) { history.splice(i, 1); break; }
    var next = firstOpen(steps);
    return Object.assign({}, goal, { steps:steps, history:history, step:next, stepDate:next === goal.step ? goal.stepDate : '' });
  }
  function removeStep(goal, index) {
    var steps = listOf(goal);
    if (!steps[index]) return goal;
    steps.splice(index, 1);
    var next = firstOpen(steps);
    return Object.assign({}, goal, { steps:steps, step:next, stepDate:next === goal.step ? goal.stepDate : '' });
  }
  function progress(goal) {
    var steps = goal.steps || [];
    if (!steps.length) return null;
    var count = steps.filter(function (item) { return item.d; }).length;
    return { done:count, total:steps.length, pct:Math.round(count / steps.length * 100) };
  }
  // One question a day, only between 9 am and 9 pm, and not after two that went unanswered.
  function dueCheckIn(goals, now, state) {
    state = state || {};
    var today = day(now), hour = now.getHours();
    if (hour < 9 || hour >= 21 || state.askedOn === today) return null;
    var away = state.lastOpen ? daysBetween(state.lastOpen, today) : 0;
    for (var i = 0; i < goals.length; i++) {
      var goal = goals[i];
      if (goal.paused || !goal.step || (state.ignored && state.ignored[goal.id] >= 2)) continue;
      var left = goal.byDate ? daysBetween(today, goal.byDate) : null;
      if (goal.stepDate && goal.stepDate <= today) return { goal:goal, why:'You planned this for ' + (goal.stepDate === today ? 'today.' : goal.stepDate + '.') };
      if (left !== null && left >= 0 && left <= 3) return { goal:goal, why:'Your date, ' + goal.byDate + ', is close.' };
      if (!goal.stepDate && away >= 3) return { goal:goal, why:'You have been away for a few days.' };
    }
    return null;
  }
  function calendarDays(goal) {
    var start = isDay(goal.stepDate) ? goal.stepDate : day(new Date());
    var end = new Date(Date.parse(start) + 86400000).toISOString().slice(0, 10);
    return [start.replace(/-/g, ''), end.replace(/-/g, '')];
  }
  function calendarLink(goal) {
    var days = calendarDays(goal);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(goal.step || goal.title) + '&dates=' + encodeURIComponent(days[0] + '/' + days[1]) + '&details=' + encodeURIComponent('Goal: ' + goal.title);
  }
  function icsText(goal) {
    function safe(value) { return String(value).replace(/([\\,;])/g, '\\$1').replace(/\r?\n/g, '\\n'); }
    var days = calendarDays(goal);
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Marg//Goals//EN', 'BEGIN:VEVENT', 'UID:' + goal.id + '@marg', 'DTSTAMP:' + days[0] + 'T000000Z', 'DTSTART;VALUE=DATE:' + days[0], 'DTEND;VALUE=DATE:' + days[1], 'SUMMARY:' + safe(goal.step || goal.title), 'DESCRIPTION:' + safe('Goal: ' + goal.title), 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  }

  // The goal as a road: what was done, where they are, where it leads.
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function sayDay(value) { return isDay(value) ? Number(value.slice(8)) + ' ' + MONTHS[Number(value.slice(5, 7)) - 1] + ' ' + value.slice(0, 4) : ''; }
  function pathOf(goal) {
    var path = goal.history.slice(-5).map(function (item) { return { kind:'done', text:item.step, note:sayDay(item.on) }; });
    path.push({ kind:'here', text:goal.step || 'Pick your next step', note:'You are here' + (goal.stepDate ? ' · planned ' + sayDay(goal.stepDate) : '') });
    path.push({ kind:'goal', text:goal.title, note:'Destination' + (goal.byDate ? ' · by ' + sayDay(goal.byDate) : '') });
    return path;
  }

  // What a new chat says about the road, before anything is typed.
  function homeView(goals) {
    var goal = goals.filter(function (item) { return !item.paused; })[0];
    if (!goal && goals.length) return { label:'Your path', title:'Your goals are paused', note:'Resume one when you are ready.', buttons:['See my path'] };
    if (!goal) return { label:'Your path', title:'Where do you want to get to?', note:'Set a destination and Marg keeps your next step in front of you.', buttons:['Set my destination'] };
    var steps = goal.history.length;
    return { label:'You are here', title:goal.step || 'Pick your next step', note:'On the way to: ' + goal.title + (steps ? ' · ' + steps + (steps === 1 ? ' step done' : ' steps done') : ''), buttons:goal.step ? ['I did it', 'I got stuck', 'See my path'] : ['See my path'] };
  }

  // ---------- storage: the account's table, or this device when the table cannot be used ----------
  function owner() {
    try { return typeof currentUser !== 'undefined' && currentUser && !isGuestMode && SUPABASE_TOKEN ? currentUser.id : ''; } catch (e) { return ''; }
  }
  function read(key, fallback) { try { return JSON.parse(root.localStorage.getItem(key)) || fallback; } catch (e) { return fallback; } }
  function write(key, value) { try { root.localStorage.setItem(key, JSON.stringify(value)); } catch (e) {} }
  function remote(path, options) { return margPersistenceRequest('/rest/v1/simple_goals' + path, options); }
  function upsert(goal, id) {
    return remote('?on_conflict=id', { method:'POST', headers:executionLoopHeaders('resolution=merge-duplicates,return=minimal'), body:JSON.stringify({ id:goal.id, user_id:id, data:goal, updated_at:new Date().toISOString() }) });
  }
  async function load() {
    var id = owner();
    if (!id) return [];
    var local = read(KEY + id, []);
    try {
      // Anything saved while the table could not be reached goes up first.
      for (var i = 0; i < local.length; i++) if (local[i].unsynced) { delete local[i].unsynced; await upsert(local[i], id); }
      var rows = await remote('?select=data&user_id=eq.' + encodeURIComponent(id) + '&order=updated_at.desc&limit=20', { headers:executionLoopHeaders() });
      if (!Array.isArray(rows)) throw new Error('unexpected');
      synced = true;
      local = rows.map(function (row) { return row.data; });
      write(KEY + id, local);
    } catch (e) { synced = false; local = read(KEY + id, []); }
    return local;
  }
  async function save(goal) {
    var id = owner();
    if (!id) return false;
    var list = read(KEY + id, []).filter(function (item) { return item.id !== goal.id; });
    var copy = Object.assign({}, goal);
    delete copy.unsynced;
    try { await upsert(copy, id); synced = true; } catch (e) { synced = false; copy.unsynced = true; }
    list.unshift(copy);
    write(KEY + id, list.slice(0, 20));
    return true;
  }
  async function remove(goalId) {
    var id = owner();
    if (!id) return false;
    try { await remote('?id=eq.' + encodeURIComponent(goalId), { method:'DELETE', headers:executionLoopHeaders('return=minimal') }); }
    catch (e) { if (synced) return false; }
    write(KEY + id, read(KEY + id, []).filter(function (item) { return item.id !== goalId; }));
    return true;
  }

  var api = { addStep:addStep, toggleStep:toggleStep, removeStep:removeStep, progress:progress, homeView:homeView, pathOf:pathOf, looksLikeGoal:looksLikeGoal, titleFrom:titleFrom, makeGoal:makeGoal, done:done, dueCheckIn:dueCheckIn, calendarLink:calendarLink, icsText:icsText, load:load, save:save, remove:remove, syncing:function () { return synced; }, open:function () {} };
  root.MargSteps = api;

  var doc = root.document;
  if (!doc || !doc.getElementById) return;

  // ---------- screen ----------
  function el(tag, className, text) { var node = doc.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node; }
  function button(text, onClick, className) { var node = el('button', 'marg-goal-btn ' + (className || ''), text); node.type = 'button'; node.addEventListener('click', onClick); return node; }
  function field(label, type, value) {
    var wrap = el('label', 'marg-goal-field', label), input = el('input');
    input.type = type; input.value = value || ''; input.maxLength = 240;
    wrap.appendChild(input);
    return { wrap:wrap, input:input };
  }
  function style() {
    if (doc.getElementById('marg-goals-style')) return;
    var css = el('style');
    css.id = 'marg-goals-style';
    css.textContent = '#marg-goals-panel{position:fixed;inset:0;z-index:1100;background:#FFFFFF;color:#12291F;overflow-y:auto;padding:16px max(16px,calc((100% - 640px)/2)) 40px;box-sizing:border-box}'
      + '.marg-goal-card{border:1px solid #D9D8C4;border-radius:14px;padding:14px;margin:12px 0;overflow-wrap:anywhere}'
      + '.marg-goal-card h3{margin:0 0 6px;font-size:16px}.marg-goal-card p{margin:4px 0;font-size:14px;color:#12291F}'
      + '.marg-goal-btn{background:none;border:1px solid #2F6B4F;color:#2F6B4F;border-radius:999px;padding:8px 14px;margin:8px 8px 0 0;font:inherit;font-size:13px;cursor:pointer}'
      + '.marg-goal-field{display:block;font-size:13px;color:#4c6357;margin:8px 0}.marg-goal-field input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px;border-radius:10px;border:1px solid #D9D8C4;background:#FFFFFF;color:#12291F;font:inherit}'
      + '.marg-goal-bar{height:8px;border-radius:8px;background:#F1EFDC;overflow:hidden;margin:8px 0 4px}.marg-goal-bar div{height:100%;background:#2F6B4F}'
      + '.marg-goal-step{display:flex;align-items:center;gap:8px}.marg-goal-step label{display:flex;gap:10px;align-items:center;flex:1;min-width:0;min-height:40px;font-size:14px;cursor:pointer}.marg-goal-step.done span{text-decoration:line-through;opacity:.6}.marg-goal-step .marg-goal-drop{margin:0;border:0;min-width:40px}'
      + '.marg-path{list-style:none;margin:12px 0;padding:0}.marg-path li{position:relative;padding:0 0 16px 28px;font-size:14px}.marg-path small{display:block;color:#4c6357;font-size:12px;margin-top:2px}'
      + '.marg-path li:before{content:"";position:absolute;left:4px;top:4px;width:10px;height:10px;border-radius:50%;border:2px solid #2F6B4F;background:#FFFFFF}'
      + '.marg-path li:after{content:"";position:absolute;left:10px;top:20px;bottom:0;width:2px;background:#FFE58A}.marg-path li:last-child{padding-bottom:0}.marg-path li:last-child:after{display:none}'
      + '.marg-path-done:before{background:#FFE58A!important}.marg-path-done .marg-path-text{color:#4c6357}.marg-path-here .marg-path-text{font-weight:600}.marg-path-here:before{box-shadow:0 0 0 4px rgba(47,107,79,0.25)}.marg-path-here small{color:#2F6B4F}.marg-path-goal:before{border-radius:2px!important;transform:rotate(45deg)}'
      + '#marg-path-home{width:100%;box-sizing:border-box}#marg-path-home .marg-path-label{color:#2F6B4F;font-size:12px;margin:0 0 4px}'
      + '#marg-goal-checkin{position:fixed;z-index:65;left:12px;right:12px;bottom:88px;max-width:520px;margin:0 auto;background:#FFFFFF}';
    doc.head.appendChild(css);
  }
  function goalsOn() { return !!(root.MargGoalChats && root.MargGoals && root.MargGoals.isEnabled(root)); }
  // A question about a goal belongs in that goal's chat, so it is remembered there.
  async function ask(text, goal) {
    var input = doc.getElementById('user-input');
    closePanel();
    if (typeof switchTab === 'function') switchTab('chat');
    if (goal && goalsOn() && !root.MargGoalChats.chatsOf(goal).some(function (thread) { return thread.id === margActiveThreadId; })) await root.MargGoalChats.start(goal);
    if (!input) return;
    input.value = text;
    input.dispatchEvent(new root.Event('input', { bubbles:true }));
    input.focus();
  }
  function closePanel() {
    var panel = doc.getElementById('marg-goals-panel'), card = doc.getElementById('marg-path-home');
    if (panel) panel.remove();
    if (card) card.remove();
    home();
  }
  function panel() {
    style();
    var old = doc.getElementById('marg-goals-panel'); if (old) old.remove();
    var box = el('section');
    box.id = 'marg-goals-panel';
    box.setAttribute('aria-label', 'My Goals');
    box.appendChild(button('← Back to chat', closePanel));
    box.appendChild(el('h2', '', 'My Goals'));
    box.appendChild(el('p', 'marg-goal-field', 'Marg means path. Here is yours.'));
    doc.body.appendChild(box);
    return box;
  }
  function form(goal, mode) {
    var box = panel(), card = el('div', 'marg-goal-card');
    var title = field('Goal', 'text', goal.title), by = field('By when (optional)', 'date', goal.byDate);
    var step = field(mode === 'done' ? 'Done. What is the next step?' : 'Next step', 'text', mode === 'done' ? '' : goal.step);
    var when = field('When will you do it?', 'date', mode === 'done' ? '' : goal.stepDate);
    if (mode !== 'done') { card.appendChild(title.wrap); card.appendChild(by.wrap); }
    card.appendChild(step.wrap);
    card.appendChild(when.wrap);
    card.appendChild(button('Save', async function () {
      var next = mode === 'done' ? done(goal, step.input.value, when.input.value)
        : Object.assign({}, goal, { title:clean(title.input.value, 100), byDate:by.input.value, step:clean(step.input.value, 240), stepDate:when.input.value });
      if (!next.title) return title.input.focus();
      await save(next);
      answered(next.id);
      show();
    }));
    card.appendChild(button('Cancel', show));
    box.appendChild(card);
  }
  function stepList(card, goal) {
    (goal.steps || []).forEach(function (item, index) {
      var row = el('div', 'marg-goal-step' + (item.d ? ' done' : '')), label = el('label'), tick = el('input');
      tick.type = 'checkbox'; tick.checked = item.d;
      tick.addEventListener('change', async function () { await save(toggleStep(goal, index)); answered(goal.id); show(); });
      label.appendChild(tick); label.appendChild(el('span', '', item.t));
      var drop = button('×', async function () { await save(removeStep(goal, index)); show(); }, 'marg-goal-drop');
      drop.setAttribute('aria-label', 'Remove step: ' + item.t);
      row.appendChild(label); row.appendChild(drop); card.appendChild(row);
    });
    var add = field('Add a small step', 'text', '');
    var put = async function () { if (!clean(add.input.value, 200)) return add.input.focus(); await save(addStep(goal, add.input.value)); show(); };
    add.input.addEventListener('keydown', function (event) { if (event.key === 'Enter') put(); });
    card.appendChild(add.wrap);
    card.appendChild(button('Add step', put));
  }
  async function show() {
    var box = panel();
    if (!owner()) return void box.appendChild(el('p', '', 'Sign in to keep goals.'));
    var goals = await load();
    if (doc.getElementById('marg-goals-panel') !== box) return;
    if (!synced) box.appendChild(el('p', 'marg-goal-field', 'Saved on this device only for now.'));
    box.appendChild(button('+ New goal', function () { form(makeGoal({}), 'edit'); }));
    if (goalsOn()) { root.MargGoalChats.remember(goals); box.appendChild(el('p', 'marg-goal-field', 'Each goal keeps its own chats and memory.')); }
    if (!goals.length) box.appendChild(el('p', '', 'Where do you want to get to? Say it in chat, or add it here, and your path starts.'));
    goals.forEach(function (goal) {
      var card = el('div', 'marg-goal-card');
      card.appendChild(el('h3', '', goal.title));
      if (goal.paused) card.appendChild(el('p', 'marg-goal-field', 'Paused. Marg will not ask about it.'));
      var bar = progress(goal);
      if (bar) {
        var track = el('div', 'marg-goal-bar'), fill = el('div');
        track.setAttribute('role', 'progressbar'); track.setAttribute('aria-valuenow', String(bar.pct)); track.setAttribute('aria-valuemin', '0'); track.setAttribute('aria-valuemax', '100');
        fill.style.width = bar.pct + '%'; track.appendChild(fill); card.appendChild(track);
        card.appendChild(el('p', 'marg-goal-field', bar.done + ' of ' + bar.total + ' steps done'));
      }
      stepList(card, goal);
      if (goalsOn()) {
        if (root.MargGoalChats.chatsOf(goal).length) card.appendChild(el('p', 'marg-goal-field', 'Chats in this goal'));
        root.MargGoalChats.chatsOf(goal).slice(0, 5).forEach(function (thread) {
          card.appendChild(button(thread.title, async function () { closePanel(); if (typeof switchTab === 'function') switchTab('chat'); switchTopicChat(thread.id); }, 'marg-goal-chat'));
        });
        card.appendChild(button('New chat in this goal', async function () { if (await root.MargGoalChats.start(goal)) closePanel(); }));
      }
      var road = el('ol', 'marg-path');
      pathOf(goal).forEach(function (stop) {
        var item = el('li', 'marg-path-' + stop.kind);
        item.appendChild(el('span', 'marg-path-text', stop.text));
        if (stop.note) item.appendChild(el('small', '', stop.note));
        road.appendChild(item);
      });
      card.appendChild(road);
      if (goal.step) {
        card.appendChild(button('I did it', function () { form(goal, 'done'); }));
        card.appendChild(button('I got stuck', function () { answered(goal.id); ask('I got stuck on this step of my goal "' + goal.title + '": ' + goal.step + '. Help me find why.', goal); }));
        card.appendChild(button('Add to Google Calendar', function () { root.open(calendarLink(goal), '_blank', 'noopener'); }));
        card.appendChild(button('Other calendar', function () {
          var link = el('a');
          link.href = root.URL.createObjectURL(new root.Blob([icsText(goal)], { type:'text/calendar' }));
          link.download = 'marg-step.ics';
          doc.body.appendChild(link); link.click(); link.remove();
        }));
      } else card.appendChild(button('Ask Marg for a step', function () { ask('Give me one small next step for my goal: ' + goal.title, goal); }));
      card.appendChild(button('Change goal or date', function () { form(goal, 'edit'); }));
      card.appendChild(button(goal.paused ? 'Resume' : 'Pause', async function () { await save(Object.assign({}, goal, { paused:!goal.paused })); answered(goal.id); show(); }));
      var removing = button('Remove', async function () {
        if (removing.textContent !== 'Tap again to delete') { removing.textContent = 'Tap again to delete'; return; }
        if (await remove(goal.id) && root.MargGoalChats) await root.MargGoalChats.drop(goal);
        show();
      });
      card.appendChild(removing);
      box.appendChild(card);
    });
  }
  api.open = show;

  // ---------- check-in ----------
  function stateNow() { return read(STATE + owner(), {}); }
  function answered(goalId) {
    if (!owner()) return;
    var state = stateNow();
    if (state.ignored) delete state.ignored[goalId];
    if (state.pending === goalId) state.pending = '';
    write(STATE + owner(), state);
    var card = doc.getElementById('marg-goal-checkin'); if (card) card.remove();
  }
  async function checkIn() {
    var id = owner();
    if (!id) return;
    var goals = await load(), state = stateNow(), now = new Date();
    // A question left unanswered on an earlier day counts as ignored.
    if (state.pending && state.askedOn !== day(now)) {
      state.ignored = state.ignored || {};
      state.ignored[state.pending] = (state.ignored[state.pending] || 0) + 1;
      state.pending = '';
    }
    var due = dueCheckIn(goals, now, state);
    state.lastOpen = day(now);
    if (due) { state.askedOn = day(now); state.pending = due.goal.id; }
    write(STATE + id, state);
    if (!due || doc.getElementById('marg-goal-checkin')) return;
    style();
    var card = el('div', 'marg-goal-card');
    card.id = 'marg-goal-checkin';
    card.setAttribute('role', 'status');
    card.appendChild(el('h3', '', due.goal.step));
    card.appendChild(el('p', '', due.why + ' How did it go?'));
    card.appendChild(button('I did it', function () { answered(due.goal.id); form(due.goal, 'done'); }));
    card.appendChild(button('I got stuck', function () { answered(due.goal.id); ask('I got stuck on this step of my goal "' + due.goal.title + '": ' + due.goal.step + '. Help me find why.', due.goal); }));
    card.appendChild(button('Later', function () { card.remove(); }));
    doc.body.appendChild(card);
  }

  // ---------- the path on a new chat ----------
  var drawing = false;
  async function home() {
    var messages = doc.getElementById('messages'), card = doc.getElementById('marg-path-home');
    if (!messages || !owner()) return;
    if (messages.querySelector('.msg-wrap')) { if (card) card.remove(); return; }
    if (card || drawing || doc.getElementById('marg-goal-checkin')) return;
    drawing = true;
    var goals = await load();
    drawing = false;
    if (messages.querySelector('.msg-wrap') || doc.getElementById('marg-path-home')) return;
    style();
    var view = homeView(goals), goal = goals.filter(function (item) { return !item.paused; })[0];
    card = el('div', 'marg-goal-card');
    card.id = 'marg-path-home';
    card.appendChild(el('p', 'marg-path-label', view.label));
    card.appendChild(el('h3', '', view.title));
    card.appendChild(el('p', '', view.note));
    var actions = {
      'Set my destination':function () { form(makeGoal({}), 'edit'); },
      'I did it':function () { form(goal, 'done'); },
      'I got stuck':function () { answered(goal.id); ask('I got stuck on this step of my goal "' + goal.title + '": ' + goal.step + '. Help me find why.', goal); },
      'See my path':show
    };
    view.buttons.forEach(function (name) { card.appendChild(button(name, actions[name])); });
    messages.insertBefore(card, messages.firstChild);
  }

  // ---------- "Save as goal" under a reply, and the menu entry ----------
  function offer() {
    var messages = doc.getElementById('messages');
    if (!messages || !owner() || typeof conversationHistory === 'undefined') return;
    var last = conversationHistory.filter(function (turn) { return turn.role === 'user'; }).pop();
    var replies = messages.querySelectorAll('.msg-wrap.marg'), reply = replies[replies.length - 1];
    if (!last || !reply || reply.id === 'typing-wrap' || !looksLikeGoal(last.content) || reply.querySelector('.marg-goal-offer')) return;
    style();
    var title = titleFrom(last.content);
    reply.appendChild(button('Save as goal', function () { form(makeGoal({ title:title }), 'edit'); }, 'marg-goal-offer'));
  }
  function menuEntries() {
    Array.prototype.forEach.call(doc.querySelectorAll('.app-menu-item'), function (item) {
      if (item.textContent.trim().slice(-4) !== 'Home' || !item.parentNode || item.parentNode.querySelector('.marg-goals-entry')) return;
      var entry = el('button', 'app-menu-item marg-goals-entry');
      entry.type = 'button';
      entry.appendChild(el('span', 'app-menu-item-icon', '◎'));
      entry.appendChild(doc.createTextNode('My Goals'));
      entry.addEventListener('click', function () { if (typeof closeAppMenu === 'function') closeAppMenu(); show(); });
      item.parentNode.insertBefore(entry, item.nextSibling);
    });
  }
  function start() {
    menuEntries();
    var messages = doc.getElementById('messages'), timer = null, tries = 0;
    if (messages && typeof root.MutationObserver === 'function') new root.MutationObserver(function () { clearTimeout(timer); timer = setTimeout(function () { home(); offer(); }, 700); }).observe(messages, { childList:true });
    // Sign-in finishes some time after the page loads.
    var wait = setInterval(function () {
      if (++tries > 60) return clearInterval(wait);
      if (owner()) { clearInterval(wait); checkIn().then(home); offer(); }
    }, 2000);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', start); else start();
})(typeof window !== 'undefined' ? window : globalThis);

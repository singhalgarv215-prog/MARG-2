(function () {
  'use strict';

  var activeIndex = 0;
  var visibleCommands = [];
  var commands = [
    { id:'diagnose', command:'/diagnose', title:'Find what is holding me back', description:'Investigate one real problem before deciding the fix.', icon:'⌖' },
    { id:'progress', command:'/progress', title:'Review my evidence trail', description:'See the working pattern, evidence, intervention, result and next decision.', icon:'↗' }
  ];

  function inputElement() { return document.getElementById('user-input'); }
  function menuElement() { return document.getElementById('slash-command-menu'); }
  function buttonElement() { return document.getElementById('slash-tools-btn'); }
  function surfaceElement() { return document.getElementById('slash-tool-surface'); }

  function isMenuOpen() {
    var menu = menuElement();
    return !!(menu && !menu.hidden);
  }

  function closeSlashCommandMenu(options) {
    var menu = menuElement();
    var button = buttonElement();
    if (menu) { menu.hidden = true; menu.innerHTML = ''; }
    if (button) button.setAttribute('aria-expanded', 'false');
    activeIndex = 0;
    visibleCommands = [];
    if (options && options.focus && inputElement()) inputElement().focus();
  }

  function normalizeSearch(value) {
    return String(value || '').toLowerCase().replace(/^\s*\//, '').trim();
  }

  function updateActiveCommandRows() {
    var menu = menuElement();
    if (!menu) return;
    Array.prototype.forEach.call(menu.querySelectorAll('.slash-command-row'), function (row, index) {
      var active = index === activeIndex;
      row.classList.toggle('active', active);
      row.setAttribute('aria-selected', active ? 'true' : 'false');
    });
  }

  function renderSlashCommandMenu(search) {
    var menu = menuElement();
    var button = buttonElement();
    if (!menu) return;
    var query = normalizeSearch(search);
    visibleCommands = commands.filter(function (item) {
      return !query || [item.id, item.command, item.title, item.description].join(' ').toLowerCase().indexOf(query) !== -1;
    });
    if (activeIndex >= visibleCommands.length) activeIndex = 0;
    menu.innerHTML = '';
    var heading = document.createElement('div');
    heading.className = 'slash-command-heading';
    heading.textContent = 'MARG tools';
    menu.appendChild(heading);
    if (!visibleCommands.length) {
      var empty = document.createElement('div');
      empty.className = 'slash-command-empty';
      empty.textContent = 'No matching tool. Keep typing to send this as a normal message.';
      menu.appendChild(empty);
    }
    visibleCommands.forEach(function (item, index) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'slash-command-row' + (index === activeIndex ? ' active' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', index === activeIndex ? 'true' : 'false');
      row.dataset.commandId = item.id;
      var icon = document.createElement('span'); icon.className = 'slash-command-icon'; icon.textContent = item.icon;
      var copy = document.createElement('span'); copy.className = 'slash-command-copy';
      var title = document.createElement('span'); title.className = 'slash-command-title';
      var code = document.createElement('code'); code.textContent = item.command;
      title.appendChild(code); title.appendChild(document.createTextNode(' ' + item.title));
      var description = document.createElement('span'); description.className = 'slash-command-description'; description.textContent = item.description;
      copy.appendChild(title); copy.appendChild(description); row.appendChild(icon); row.appendChild(copy);
      // Never rebuild the menu on pointer entry. Replacing the hovered button
      // before mouseup cancels the click in real browsers.
      row.addEventListener('mouseenter', function () { activeIndex = index; updateActiveCommandRows(); });
      row.addEventListener('click', function () { openMargTool(item.id); });
      menu.appendChild(row);
    });
    menu.hidden = false;
    if (button) button.setAttribute('aria-expanded', 'true');
  }

  function toggleSlashCommandMenu() {
    if (isMenuOpen()) closeSlashCommandMenu({ focus:true });
    else { renderSlashCommandMenu(''); if (inputElement()) inputElement().focus(); }
  }

  function closeMargToolSurface() {
    var surface = surfaceElement();
    if (!surface) return;
    surface.hidden = true;
    surface.classList.remove('visible');
    surface.innerHTML = '';
  }

  function makeToolCard(id, title, subtitle) {
    var surface = surfaceElement();
    if (!surface) return null;
    var varcCard = document.getElementById('varc-card');
    if (varcCard) { varcCard.classList.remove('visible'); varcCard.style.display = 'none'; }
    surface.innerHTML = '';
    surface.hidden = false;
    surface.classList.add('visible');
    var wrap = document.createElement('div');
    wrap.className = 'slash-tool-wrap fade-in';
    wrap.dataset.margToolCard = id;
    var card = document.createElement('section'); card.className = 'slash-tool-card';
    var head = document.createElement('div'); head.className = 'slash-tool-card-head';
    var headCopy = document.createElement('div');
    var label = document.createElement('div'); label.className = 'slash-tool-label'; label.textContent = '/' + id;
    var heading = document.createElement('h3'); heading.textContent = title;
    var sub = document.createElement('p'); sub.textContent = subtitle;
    var close = document.createElement('button'); close.type = 'button'; close.className = 'slash-tool-close'; close.setAttribute('aria-label', 'Close tool'); close.textContent = 'Close ×'; close.addEventListener('click', closeMargToolSurface);
    headCopy.appendChild(label); headCopy.appendChild(heading); headCopy.appendChild(sub); head.appendChild(headCopy); head.appendChild(close);
    var body = document.createElement('div'); body.className = 'slash-tool-body';
    card.appendChild(head); card.appendChild(body); wrap.appendChild(card); surface.appendChild(wrap);
    if (typeof surface.scrollIntoView === 'function') surface.scrollIntoView({ behavior:'smooth', block:'nearest' });
    return { wrap:wrap, card:card, body:body };
  }

  function toolButton(label, description, onClick, className) {
    var button = document.createElement('button'); button.type = 'button'; button.className = 'slash-tool-action ' + (className || '');
    var strong = document.createElement('strong'); strong.textContent = label;
    var span = document.createElement('span'); span.textContent = description;
    button.appendChild(strong); button.appendChild(span); button.addEventListener('click', onClick);
    return button;
  }

  function requireFunction(name) {
    return typeof window[name] === 'function';
  }

  function showUnavailable() {
    if (requireFunction('showComposerStatus')) window.showComposerStatus('This tool is still loading. Try once more in a moment.', 'info', true);
  }

  function showDiagnosisCard() {
    var view = makeToolCard('diagnose', 'What should Marg investigate?', 'Choose the area. Marg will use one real thing that happened before deciding what is actually holding you back.');
    if (!view) return;
    var topics = [
      ['Focus and habits', 'I keep losing focus or breaking my routine.'],
      ['Confidence', 'My confidence drops when things get hard.'],
      ['Planning and time', 'I never seem to have the right plan or enough time.'],
      ['Decisions', 'I am stuck choosing between options.'],
      ['Progress', 'I am working hard but not seeing progress.'],
      ['Something else', '']
    ];
    var grid = document.createElement('div'); grid.className = 'slash-tool-grid slash-tool-grid-three';
    topics.forEach(function (topic) {
      grid.appendChild(toolButton(topic[0], 'Start with evidence from your real experience.', function () {
        closeMargToolSurface();
        var input = inputElement();
        if (input) {
          input.value = topic[1] ? 'Help me work out what is holding me back. ' + topic[1] : 'Help me work out what is holding me back. ';
          input.dispatchEvent(new Event('input', { bubbles:true }));
          input.focus();
        } else showUnavailable();
      }));
    });
    view.body.appendChild(grid);
  }

  function progressLine(label, value, state) {
    var row = document.createElement('div'); row.className = 'slash-progress-row ' + (state || '');
    var key = document.createElement('span'); key.textContent = label;
    var copy = document.createElement('strong'); copy.textContent = value;
    row.appendChild(key); row.appendChild(copy); return row;
  }

  async function showProgressCard() {
    var view = makeToolCard('progress', 'Your Marg evidence trail', 'This separates what is known, what is still a working read and what should happen next.');
    if (!view) return;
    var loading = document.createElement('div'); loading.className = 'slash-tool-loading'; loading.textContent = 'Loading your latest evidence…'; view.body.appendChild(loading);
    try {
      if (typeof mentorExecutionLoop !== 'undefined' && mentorExecutionLoop && !mentorExecutionLoop.loaded && requireFunction('loadMentorExecutionLoop')) await window.loadMentorExecutionLoop();
      view.body.innerHTML = '';
      if (requireFunction('buildJourneyLog') && window.BETA_JOURNEY_LOG !== false) {
        // The same builder as the Journey view: planned, happened, learned, next, each line tagged with its source.
        var log = window.buildJourneyLog();
        if (log.empty) {
          view.body.appendChild(progressLine('Current state', 'Nothing recorded yet', 'current'));
          view.body.appendChild(progressLine('Needed next', 'One real question, set or mock decision to investigate', 'unknown'));
        }
        [['planned', 'Planned'], ['happened', 'Happened'], ['learned', 'Marg learned']].forEach(function (pair) {
          (log.sections[pair[0]] || []).slice(0, 2).forEach(function (entry) {
            var tag = entry.source === 'observed' ? 'Observed' : entry.source === 'reported' ? 'Reported' : 'Marg\u2019s note';
            view.body.appendChild(progressLine(pair[1], entry.title + ' \u2014 ' + tag + (entry.label ? ' \u00b7 ' + entry.label : ''), entry.source === 'observed' ? 'observed' : 'unknown'));
          });
        });
        var upcoming = (log.sections.next || [])[0];
        view.body.appendChild(progressLine('Next', upcoming ? upcoming.title : 'Continue with Marg', 'next'));
        var go = document.createElement('button'); go.type = 'button'; go.className = 'slash-tool-primary'; go.textContent = upcoming && upcoming.cta || 'Continue with Marg \u2192';
        go.addEventListener('click', function () { closeMargToolSurface(); if (requireFunction('runHomeRecommendation')) window.runHomeRecommendation(); });
        view.body.appendChild(go);
        return;
      }
      if (!requireFunction('getProgressJourneyData')) { showUnavailable(); return; }
      var journey = window.getProgressJourneyData();
      var recommendation = requireFunction('buildHomeRecommendation') ? window.buildHomeRecommendation() : { title:'Bring Marg one real attempt.', copy:'Marg needs observable work before confirming a pattern.' };
      if (!journey.diagnosis && !journey.task && !journey.attempt) {
        view.body.appendChild(progressLine('Current state', 'No reliable pattern yet', 'current'));
        view.body.appendChild(progressLine('Needed next', 'One real question, set or mock decision to investigate', 'unknown'));
      } else {
        var diagnosis = journey.diagnosis;
        view.body.appendChild(progressLine('Working pattern', diagnosis && diagnosis.mechanism ? diagnosis.mechanism : 'Cause is still unknown', diagnosis && diagnosis.status === 'confirmed' ? 'confirmed' : 'current'));
        var evidence = journey.evidence && journey.evidence.length ? journey.evidence.slice(0, 2).map(function (item) { return item.claim; }).filter(Boolean).join(' · ') : 'No supporting signal saved yet';
        view.body.appendChild(progressLine('Evidence', evidence, journey.evidence && journey.evidence.length ? 'observed' : 'unknown'));
        view.body.appendChild(progressLine('Intervention', journey.task ? (journey.task.title || journey.task.objective || 'Saved check') : 'Not selected yet', journey.task ? 'observed' : 'unknown'));
        var attemptText = 'Not measured yet';
        if (journey.attempt) {
          var total = Number(journey.attempt.correct || 0) + Number(journey.attempt.wrong || 0) + Number(journey.attempt.skipped || 0);
          attemptText = Number(journey.attempt.correct || 0) + '/' + total + ' correct';
        }
        view.body.appendChild(progressLine('Re-test result', attemptText, journey.attempt ? 'observed' : 'unknown'));
      }
      view.body.appendChild(progressLine('Next decision', recommendation.title || recommendation.copy || 'Continue with Marg', 'next'));
      var next = document.createElement('button'); next.type = 'button'; next.className = 'slash-tool-primary'; next.textContent = recommendation.cta || 'Continue with Marg →';
      next.addEventListener('click', function () { closeMargToolSurface(); if (requireFunction('runHomeRecommendation')) window.runHomeRecommendation(); });
      view.body.appendChild(next);
    } catch (error) {
      loading.textContent = 'Progress could not load. Your chat is unchanged; retry /progress.';
    }
  }

  function openMargTool(id) {
    closeSlashCommandMenu();
    var input = inputElement(); if (input && /^\s*\//.test(input.value)) { input.value = ''; input.dispatchEvent(new Event('input', { bubbles:true })); }
    if (requireFunction('switchTab')) window.switchTab('chat');
    if (id === 'diagnose') showDiagnosisCard();
    else if (id === 'progress') showProgressCard();
  }

  function openSlashCommandMenuFromMenu() {
    if (requireFunction('closeAppMenu')) window.closeAppMenu();
    if (requireFunction('switchTab')) window.switchTab('chat');
    setTimeout(function () { renderSlashCommandMenu(''); if (inputElement()) inputElement().focus(); }, 40);
  }

  function handleInput() {
    var input = inputElement(); if (!input) return;
    if (/^\s*\//.test(input.value) && !/\s/.test(input.value.trim().slice(1))) renderSlashCommandMenu(input.value);
    else if (isMenuOpen()) closeSlashCommandMenu();
  }

  function handleKeydown(event) {
    if (!isMenuOpen()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault(); event.stopImmediatePropagation();
      var delta = event.key === 'ArrowDown' ? 1 : -1;
      activeIndex = visibleCommands.length ? (activeIndex + delta + visibleCommands.length) % visibleCommands.length : 0;
      updateActiveCommandRows();
    } else if (event.key === 'Enter' && !event.shiftKey && visibleCommands[activeIndex]) {
      event.preventDefault(); event.stopImmediatePropagation(); openMargTool(visibleCommands[activeIndex].id);
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopImmediatePropagation(); closeSlashCommandMenu({ focus:true });
    }
  }

  function init() {
    var input = inputElement();
    if (!input || input.dataset.slashToolsReady === '1') return;
    input.dataset.slashToolsReady = '1';
    input.addEventListener('input', handleInput);
    input.addEventListener('keydown', handleKeydown, true);
    document.addEventListener('click', function (event) {
      if (!isMenuOpen()) return;
      var menu = menuElement(), button = buttonElement();
      if (menu && !menu.contains(event.target) && (!button || !button.contains(event.target)) && event.target !== input) closeSlashCommandMenu();
    });
  }

  window.MARG_SLASH_COMMANDS = commands;
  window.toggleSlashCommandMenu = toggleSlashCommandMenu;
  window.closeSlashCommandMenu = closeSlashCommandMenu;
  window.openSlashCommandMenuFromMenu = openSlashCommandMenuFromMenu;
  window.openMargTool = openMargTool;
  window.closeMargToolSurface = closeMargToolSurface;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

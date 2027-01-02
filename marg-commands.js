/* The "/" menu: a shortcut to what Marg can already do. Picking one writes the start of a request in the
 * message box, and the person finishes it, so every item goes through the normal chat path. */
(function (root) {
  'use strict';
  var list = [
    { id:'research', title:'Research report', hint:'Searches the web and writes a report with sources', starter:'Research and write a report on ' },
    { id:'search', title:'Search the web', hint:'Current facts with links', starter:'Search the web for the latest on ' },
    { id:'stuck', title:'Find why I am stuck', hint:'One guess and one small check', starter:'Help me find why I am stuck with ' },
    { id:'plan', title:'Make a plan', hint:'Steps you can start this week', starter:'Make me a step by step plan to ' },
    { id:'picture', title:'Make a picture', hint:'Describes it, then you press Make picture', starter:'Make a picture of ' },
    { id:'slides', title:'Make slides', hint:'A PowerPoint file', starter:'Make a presentation about ' },
    { id:'document', title:'Write a document', hint:'PDF or Word', starter:'Make a PDF document about ' },
    { id:'sheet', title:'Make a spreadsheet', hint:'Excel or CSV', starter:'Make a spreadsheet for ' },
    { id:'webpage', title:'Build a web page', hint:'A small page or tool to preview', starter:'Make a web page for ' },
    { id:'reel', title:'Plan a reel', hint:'Script, shots and captions', starter:'Plan a reel about ' },
    { id:'videos', title:'Find videos', hint:'YouTube videos on a topic', starter:'/videos ' },
    { id:'background', title:'Run in the background', hint:'Marg finishes it while you are away', starter:'/background ' },
    { id:'tasks', title:'My background tasks', hint:'See what is ready', starter:'/tasks' },
    { id:'goals', title:'My Goals', hint:'Your goals and next steps', starter:'' },
    { id:'file', title:'Add a photo or file', hint:'Ask about something you have', starter:'' }
  ];

  // Only a lone "/word" opens the menu, so sums and ordinary messages are left alone.
  function matches(value) {
    var found = /^\/([a-z]*)$/i.exec(String(value || ''));
    if (!found) return [];
    var query = found[1].toLowerCase();
    return list.filter(function (item) { return !query || (item.id + ' ' + item.title).toLowerCase().indexOf(query) !== -1; });
  }

  root.MargCommands = { list:list, matches:matches };

  var doc = root.document;
  if (!doc || !doc.getElementById) return;

  var shown = [], active = 0;
  function input() { return doc.getElementById('user-input'); }
  function menu() { return doc.getElementById('slash-command-menu'); }
  function open() { var box = menu(); return !!(box && !box.hidden); }
  function close() { var box = menu(); if (box) { box.hidden = true; box.textContent = ''; } shown = []; active = 0; }

  function style() {
    if (doc.getElementById('marg-commands-style')) return;
    var el = doc.createElement('style');
    el.id = 'marg-commands-style';
    el.textContent = '#slash-command-menu{position:fixed;z-index:60;box-sizing:border-box;max-height:min(60vh,420px);overflow-y:auto;background:#FFFFFF;border:1px solid #D9D8C4;border-radius:14px;padding:6px;box-shadow:0 12px 32px rgba(18,41,31,0.16)}'
      + '#slash-command-menu[hidden]{display:none}'
      + '.marg-command{display:block;width:100%;text-align:left;background:none;border:0;border-radius:10px;padding:9px 12px;color:#12291F;font:inherit;cursor:pointer}'
      + '.marg-command[aria-selected="true"]{background:#F1EFDC}'
      + '.marg-command strong{display:block;font-size:14px}.marg-command span{display:block;font-size:12px;color:#4c6357}';
    doc.head.appendChild(el);
  }

  function place(box) {
    var rect = input().getBoundingClientRect();
    var width = Math.min(Math.max(rect.width, 260), root.innerWidth - 16);
    box.style.left = Math.max(8, Math.min(rect.left, root.innerWidth - width - 8)) + 'px';
    box.style.width = width + 'px';
    box.style.bottom = (root.innerHeight - rect.top + 10) + 'px';
  }

  function mark() {
    Array.prototype.forEach.call(menu().children, function (row, index) {
      row.setAttribute('aria-selected', index === active ? 'true' : 'false');
      if (index === active && row.scrollIntoView) row.scrollIntoView({ block:'nearest' });
    });
  }

  function choose(item) {
    var field = input();
    close();
    if (!field || !item) return;
    field.value = item.starter;
    if (item.id === 'goals' && root.MargSteps) { field.dispatchEvent(new root.Event('input', { bubbles:true })); return root.MargSteps.open(); }
    field.dispatchEvent(new root.Event('input', { bubbles:true }));
    field.focus();
    if (item.id === 'file') { var picker = doc.getElementById('image-upload-input'); if (picker) picker.click(); }
  }

  function render() {
    var box = menu();
    shown = matches(input().value);
    if (!box || !shown.length) return close();
    if (active >= shown.length) active = 0;
    style();
    box.textContent = '';
    shown.forEach(function (item, index) {
      var row = doc.createElement('button'), title = doc.createElement('strong'), hint = doc.createElement('span');
      row.type = 'button';
      row.className = 'marg-command';
      row.setAttribute('role', 'option');
      title.textContent = item.title;
      hint.textContent = item.hint;
      row.appendChild(title);
      row.appendChild(hint);
      row.addEventListener('click', function () { choose(item); });
      row.addEventListener('mouseenter', function () { active = index; mark(); });
      box.appendChild(row);
    });
    box.hidden = false;
    place(box);
    mark();
  }

  function keys(event) {
    if (!open()) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') active = (active + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length;
    else if (event.key === 'Enter' && !event.shiftKey) choose(shown[active]);
    else if (event.key === 'Escape') close();
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (open()) mark();
  }

  // The message box is drawn after sign-in, so listen on the page.
  doc.addEventListener('input', function (event) { if (event.target === input()) render(); });
  doc.addEventListener('keydown', function (event) { if (event.target === input()) keys(event); }, true);
  doc.addEventListener('click', function (event) { if (open() && !menu().contains(event.target) && event.target !== input()) close(); });
})(typeof window !== 'undefined' ? window : globalThis);

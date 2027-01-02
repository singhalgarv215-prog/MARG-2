/* The small Marg character inside the app. Tap it, type or speak, and the words
   go to chat through the normal send. It only listens after the mic is pressed,
   and it never replaces something already waiting in the message box. */
(function () {
  var OFF = 'marg_pet_off';

  function enabled() { try { return localStorage.getItem(OFF) !== '1'; } catch (e) { return true; } }
  function setEnabled(on) {
    try { if (on) localStorage.removeItem(OFF); else localStorage.setItem(OFF, '1'); } catch (e) {}
    place();
  }
  function no(message) { return { ok: false, message: message }; }
  function send(text) {
    text = String(text || '').trim();
    if (!text) return no('Type or say something first.');
    var input = document.getElementById('user-input');
    if (!input || typeof window.sendMessage !== 'function') return no('Chat is not ready yet. Try again in a moment.');
    var photos = document.getElementById('image-attachment-list');
    if (input.value.trim() || (photos && photos.children.length)) {
      if (window.switchTab) window.switchTab('chat');
      return no('There is an unsent message in the chat box. Send or clear it first.');
    }
    if (window.switchTab) window.switchTab('chat');
    if (input.disabled) return no('Marg is still working. Try again in a moment.');
    input.value = text;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    window.sendMessage();
    return { ok: true };
  }

  var FACE = '<svg viewBox="0 0 400 400" aria-hidden="true"><rect x="58" y="58" width="320" height="320" rx="118" fill="#12291F"/><rect x="40" y="40" width="320" height="320" rx="118" fill="#FFE58A" stroke="#12291F" stroke-width="8"/><g class="pet-eyes"><g class="pet-blink"><rect x="128" y="148" width="40" height="84" rx="20" fill="#12291F"/><rect x="232" y="148" width="40" height="84" rx="20" fill="#12291F"/></g></g></svg>';
  var root, bubble, face, words, note;

  function say(text) { note.textContent = text || ''; }
  function open(on) {
    bubble.hidden = !on;
    face.setAttribute('aria-expanded', on ? 'true' : 'false');
    say('');
    if (on) words.focus();
  }

  // Only inside the app: never on the front page, loading screen or sign-in steps.
  function visible() {
    var app = document.getElementById('chat-app');
    return enabled() && !!app && window.getComputedStyle(app).display !== 'none';
  }

  function place() {
    if (!document.body || !window.getComputedStyle) return;
    var toggle = document.getElementById('settings-pet');
    if (toggle) toggle.checked = enabled();
    if (!root) return;
    var composer = document.getElementById('user-input');
    // On a phone the chat already has a box and a mic, and the face would cover the reply.
    root.hidden = !visible() || (window.innerWidth <= 600 && !!(composer && composer.offsetParent));
    if (root.hidden) return;
    var input = document.getElementById('user-input');
    var box = input && input.offsetParent ? input.getBoundingClientRect() : null;
    // Sit above the message box so the send button is never covered.
    root.style.bottom = (box ? Math.max(16, window.innerHeight - box.top + 28) : 88) + 'px';
  }

  function build() {
    root = document.createElement('div');
    root.id = 'marg-pet';
    root.hidden = true;
    root.innerHTML = '<div class="pet-bubble" role="dialog" aria-label="Talk to Marg" hidden>' +
      '<p class="pet-hello">What is on your mind?</p>' +
      '<form><input type="text" maxlength="500" aria-label="Your message to Marg" placeholder="Type here"><button type="submit">Send</button></form>' +
      '<div class="pet-row"></div><p class="pet-note" role="status"></p></div>' +
      '<button type="button" class="pet-face" aria-label="Talk to Marg" aria-expanded="false">' + FACE + '</button>';
    document.body.appendChild(root);
    bubble = root.querySelector('.pet-bubble');
    face = root.querySelector('.pet-face');
    words = root.querySelector('input');
    note = root.querySelector('.pet-note');
    var row = root.querySelector('.pet-row');

    face.addEventListener('click', function () { open(bubble.hidden); });
    root.addEventListener('keydown', function (e) { if (e.key === 'Escape') { open(false); face.focus(); } });
    root.querySelector('form').addEventListener('submit', function (e) {
      e.preventDefault();
      var out = send(words.value);
      if (out.ok) { words.value = ''; open(false); } else say(out.message);
    });

    function button(label, action) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.addEventListener('click', action); row.appendChild(b);
      return b;
    }
    var Recogniser = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (Recogniser) {
      var ears = null;
      var mic = button('\u{1F3A4} Speak', function () {
        if (ears) { ears.stop(); return; }
        ears = new Recogniser();
        ears.lang = 'en-IN';
        ears.onresult = function (event) { words.value = Array.prototype.map.call(event.results, function (r) { return r[0].transcript; }).join('').trim(); };
        ears.onerror = function (event) { say(event.error === 'not-allowed' ? 'The microphone is blocked for this site.' : 'I did not catch that.'); };
        ears.onend = function () { ears = null; mic.textContent = '\u{1F3A4} Speak'; };
        mic.textContent = 'Listening… tap to stop';
        say('Your browser turns the sound into text. Press Send when it looks right.');
        ears.start();
      });
    }
    button('Hide pet', function () { open(false); setEnabled(false); });

    var eyes = root.querySelector('.pet-eyes');
    if (!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
      window.addEventListener('pointermove', function (e) {
        if (root.hidden) return;
        var x = Math.round((e.clientX / (window.innerWidth || 1) - 0.8) * 30);
        var y = Math.round((e.clientY / (window.innerHeight || 1) - 0.8) * 22);
        eyes.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      }, { passive: true });
    }
    place();
    window.setInterval(place, 600);
  }

  window.MargPet = { send: send, enabled: enabled, setEnabled: setEnabled };
  if (document.body) build();
  else if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
})();

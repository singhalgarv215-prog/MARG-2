// A mic beside the message box. It only writes what it heard; the person presses send.
(function () {
  var Recogniser = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recogniser) return;

  function add() {
    var input = document.getElementById('user-input');
    var send = document.getElementById('send-btn');
    if (!input || !send) return;
    var button = document.createElement('button');
    var listening = null;
    button.id = 'voice-btn';
    button.type = 'button';
    button.textContent = '\u{1F3A4}';
    button.setAttribute('aria-label', 'Speak your message');
    button.setAttribute('title', 'Speak your message. Your browser turns the sound into text.');
    button.style.cssText = 'width:38px;height:38px;border-radius:50%;border:1px solid var(--border2);background:var(--surface2);cursor:pointer;flex-shrink:0;padding:0;';

    function show(on) {
      button.style.borderColor = on ? 'var(--gold)' : 'var(--border2)';
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    }

    button.addEventListener('click', function () {
      if (listening) { listening.stop(); return; }
      if (input.disabled) return;
      var typed = input.value.trim();
      var ears = new Recogniser();
      ears.lang = 'en-IN';
      ears.continuous = true;
      ears.interimResults = true;
      ears.onresult = function (event) {
        var heard = Array.prototype.map.call(event.results, function (result) { return result[0].transcript; }).join('').trim();
        input.value = (typed ? typed + ' ' : '') + heard;
        input.dispatchEvent(new Event('input', { bubbles:true }));
      };
      ears.onerror = function (event) {
        if (event.error === 'not-allowed') button.setAttribute('title', 'The microphone is blocked for this site. Allow it in your browser to speak.');
      };
      ears.onend = function () { listening = null; show(false); input.focus(); };
      listening = ears;
      show(true);
      ears.start();
    });

    send.parentNode.insertBefore(button, send);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add);
  else add();
})();

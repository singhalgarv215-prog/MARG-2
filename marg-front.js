/* Front page mascot: the eyes follow the pointer. Decoration only. */
(function () {
  var eyes = document.getElementById('fp-eyes');
  var page = document.getElementById('landing-page');
  if (!eyes || !page || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
  page.addEventListener('pointermove', function (e) {
    var x = Math.round((e.clientX / (window.innerWidth || 1) - 0.5) * 44);
    var y = Math.round((e.clientY / (window.innerHeight || 1) - 0.5) * 30);
    eyes.style.transform = 'translate(' + x + 'px,' + y + 'px)';
  }, { passive: true });
})();

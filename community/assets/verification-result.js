(function () {
  'use strict';
  const heading = document.getElementById('verification-result-heading');
  if (!heading) return;
  function announceResult() {
    if (document.activeElement === document.body || document.activeElement === document.documentElement) heading.focus();
  }
  if (document.readyState === 'complete') announceResult();
  else window.addEventListener('load', announceResult, { once: true });
})();

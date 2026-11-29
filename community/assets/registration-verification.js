(function () {
  'use strict';
  const status = document.getElementById('verification-status');
  if (!status) return;
  let state = 'pending';
  let timer;
  const messages = {
    pending: 'Security verification in progress.',
    attention: 'Security verification requires your attention. Complete the security challenge if prompted.',
    success: 'Security verification successful.',
    expired: 'Security verification expired. Complete verification again.',
    failed: 'Security verification failed or is unavailable. Retry verification or contact us for assistance.'
  };
  function update(next) {
    clearTimeout(timer);
    if (state !== next) { state = next; status.textContent = messages[next]; }
  }
  window.oddVerificationSuccess = () => update('success');
  window.oddVerificationAttention = () => update('attention');
  window.oddVerificationExpired = () => update('expired');
  window.oddVerificationError = () => { update('failed'); return true; };
  window.oddVerificationTimeout = () => update('expired');
  window.oddVerificationLeave = () => { if (state === 'attention') update('pending'); };
  const widget = document.querySelector('.cf-turnstile');
  const retry = document.getElementById('verification-retry');
  retry.addEventListener('click', () => {
    if (!window.turnstile || !widget) { window.location.reload(); return; }
    update('pending');
    try { window.turnstile.reset(widget); } catch { update('failed'); return; }
    timer = setTimeout(() => { if (state === 'pending') update('failed'); }, 30000);
  });
  timer = setTimeout(() => { if (state === 'pending') update('failed'); }, 30000);
})();

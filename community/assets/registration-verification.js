(function () {
  'use strict';
  const status = document.getElementById('verification-status');
  if (!status) return;
  let state = 'starting';
  let submitted = false;
  let timer;
  const messages = {
    pending: 'Security verification in progress.',
    attention: 'Security verification requires your attention. Complete the security challenge if prompted.',
    success: 'Security verification successful.',
    expired: 'Security verification expired. Complete verification again.',
    failed: 'Security verification failed or is unavailable. Retry verification or contact us for assistance.'
  };
  function update(next) {
    if (submitted) return;
    clearTimeout(timer);
    if (state !== next) { state = next; status.textContent = messages[next]; }
    retry.hidden = next !== 'failed' && next !== 'expired';
    if (retry.style) retry.style.display = retry.hidden ? 'none' : '';
    if (next === 'pending') timer = setTimeout(() => { if (state === 'pending') update('failed'); }, 30000);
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
    if (!window.turnstile || !widget) { update('failed'); return; }
    status.focus();
    update('pending');
    try { window.turnstile.reset(widget); } catch { update('failed'); return; }
  });
  const form = document.getElementById('community-registration');
  if (form) form.addEventListener('submit', event => {
    if (event.defaultPrevented) return;
    if (state !== 'success') {
      event.preventDefault();
      status.textContent = messages[state] + ' Complete security verification before submitting.';
      return;
    }
    submitted = true;
    clearTimeout(timer);
    status.textContent = 'Submitting registration and checking security verification.';
  });
  update('pending');
})();

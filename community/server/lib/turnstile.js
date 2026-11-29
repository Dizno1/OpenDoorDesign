"use strict";
async function verifyTurnstile(token, settings, fetcher = fetch) {
  if (!settings?.siteKey || !settings?.secretKey || typeof token !== 'string' || !token || token.length > 2048) return false;
  try {
    const response = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', body: new URLSearchParams({secret: settings.secretKey, response: token}), signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) return false;
    const result = await response.json();
    return result.success === true && result.hostname === settings.hostname && result.action === 'community_registration';
  } catch { return false; }
}
module.exports = {verifyTurnstile};

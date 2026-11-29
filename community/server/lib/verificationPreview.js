const {renderRegistration}=require("./renderRegisterPage");
const {validateRegistration}=require("./validate");
function createVerificationPreview(config, pausedPage, verify = require("./turnstile").verifyTurnstile) {
  const renderPreview = (errors = [], value = {}, verificationError = "") => renderRegistration(config.turnstile, errors, value, verificationError)
    .replace('action="/community/api/register"','action="/community/verification-preview"')
    .replace('Join the Open Door Design Community</h1>','Registration accessibility preview</h1><p>This preview does not create an account or send email. Use fictional information.</p>');
  function get(req,res) {
    res.set('Cache-Control','no-store');
    if (!config.turnstile?.siteKey || !config.turnstile?.secretKey) return res.status(503).type('html').send(pausedPage);
    res.type('html').send(renderPreview());
  }
  async function post(req,res) {
    res.set('Cache-Control','no-store');
    if (!config.turnstile?.siteKey || !config.turnstile?.secretKey) return res.status(503).type('html').send(pausedPage);
    const {valid, errors, value} = validateRegistration(req.body);
    if (!valid) return res.status(400).type('html').send(renderPreview(errors, value));
    const verified = await verify(req.body['cf-turnstile-response'],config.turnstile);
    if (!verified) return res.status(400).type('html').send(renderPreview([], value, 'Security verification was unsuccessful. Please try again.'));
    res.status(200).type('html').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Form validation and security verification successful - Open Door Design</title><script src="/community/assets/verification-result.js?v=6" defer></script></head><body><main><h1 id="verification-result-heading" tabindex="-1" autofocus>Form validation and security verification successful</h1><p>No account was created and no email was sent.</p><a href="/community/verification-preview">Return to preview</a></main></body></html>`);
  }
  return {get,post};
}
module.exports={createVerificationPreview};

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {renderRegistration} = require('../lib/renderRegisterPage');
test('persistent status and callbacks are rendered before Cloudflare loads', () => {
 const html = renderRegistration({siteKey:'public'});
 assert.match(html,/id="verification-status" role="status" aria-atomic="true"/);
 assert.ok(html.indexOf('registration-verification.js') < html.indexOf('turnstile/v0/api.js'));
 for (const name of ['callback','before-interactive-callback','after-interactive-callback','expired-callback','error-callback','timeout-callback']) assert.match(html,new RegExp('data-'+name+'="oddVerification'));
});
test('status follows interactive, automatic, failure and retry callbacks without focus changes', () => {
 const status = {textContent:'Security verification in progress.'};
 let retry, resets=0;
 const window={turnstile:{reset(){resets++;}}};
 const document={getElementById:id=>id==='verification-status'?status:{addEventListener:(event,fn)=>{retry=fn;}},querySelector:()=>({})};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../assets/registration-verification.js'),'utf8'),{window,document,setTimeout:()=>1,clearTimeout:()=>{}});
 window.oddVerificationAttention(); assert.match(status.textContent,/attention/);
 window.oddVerificationSuccess(); assert.match(status.textContent,/successful/);
 window.oddVerificationLeave(); assert.match(status.textContent,/successful/);
 window.oddVerificationExpired(); assert.match(status.textContent,/expired/);
 window.oddVerificationError(); assert.match(status.textContent,/failed/);
 retry(); assert.equal(resets,1); assert.match(status.textContent,/progress/);
 window.oddVerificationSuccess(); assert.match(status.textContent,/successful/);
});

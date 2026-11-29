const test=require('node:test');
const assert=require('node:assert/strict');
const {createVerificationPreview}=require('../lib/verificationPreview');
const body={first_name:'Ab',last_name:'Cd',email:'dogs',directory_participation:'no',directory_participation_version:'2026-09-07',privacy_consent:'agreed',privacy_notice_version:'2026-07-30','cf-turnstile-response':'token'};
function response(){return {set(){return this},type(){return this},status(n){this.code=n;return this},send(html){this.html=html;return this}}}
const config={turnstile:{siteKey:'public',secretKey:'secret'}};
test('dogs rejected before security check; values and preview route preserved',async()=>{let calls=0;const p=createVerificationPreview(config,'paused',async()=>{calls++;return true});const r=response();await p.post({body},r);assert.equal(r.code,400);assert.equal(calls,0);assert.match(r.html,/id="email"[^>]*value="dogs"[^>]*aria-invalid="true" autofocus/);assert.match(r.html,/Enter an email address in a valid format/);assert.match(r.html,/value="Ab"/);assert.match(r.html,/id="privacy-agreement" checked/);assert.match(r.html,/action="\/community\/verification-preview"/);});
test('valid form still requires successful security verification',async()=>{for(const valid of [false,true]){const p=createVerificationPreview(config,'paused',async()=>valid);const r=response();await p.post({body:{...body,email:'a@example.org'}},r);assert.equal(r.code,valid?200:400);assert.match(r.html,valid?/Form validation and security verification successful/:/Security verification was unsuccessful/);}});

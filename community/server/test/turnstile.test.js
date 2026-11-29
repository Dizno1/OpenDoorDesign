const test = require('node:test');
const assert = require('node:assert/strict');
const {verifyTurnstile} = require('../lib/turnstile');
const {checkSpamSignals} = require('../lib/validate');
const {renderRegistration} = require('../lib/renderRegisterPage');
const settings={siteKey:'public',secretKey:'private',hostname:'community-api.opendoordesign.org'};
const mock = data => async () => ({ok:true,json:async()=>data});
test('verification requires matching action and hostname',async()=>{
 const good={success:true,hostname:settings.hostname,action:'community_registration'};
 assert.equal(await verifyTurnstile('token',settings,mock(good)),true);
 for(const bad of [{...good,hostname:'other.example'},{...good,action:'other'},{...good,success:false}]) assert.equal(await verifyTurnstile('token',settings,mock(bad)),false);
 assert.equal(await verifyTurnstile('',settings,mock(good)),false);
 assert.equal(await verifyTurnstile('token',settings,async()=>{throw Error('offline')}),false);
});
test('reserved names include joined and punctuated variations',()=>{
 for(const [first_name,last_name] of [['Test','User'],['TestUser','Example'],['TEST-USER',''],['Test',' U s e r']]) assert.equal(checkSpamSignals({first_name,last_name}).suspicious,true);
});
test('registration includes public key only and preserves entered data on verification failure',()=>{
 const html=renderRegistration(settings,[],{firstName:'Dean',privacyConsent:true},'Try again');
 assert.match(html,/data-sitekey="public"/); assert.doesNotMatch(html,/data-sitekey="private"/); assert.match(html,/value="Dean"/); assert.match(html,/verification-heading" tabindex="-1" autofocus/);
});

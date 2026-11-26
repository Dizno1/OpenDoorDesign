const test = require('node:test');
const assert = require('node:assert/strict');
const {readConfig} = require('../config');
const {protectProvider} = require('../email/protectedProvider');
const {initDatabase} = require('../db/init');
test('production registration defaults closed', () => {
 const env = {NODE_ENV:'production', PUBLIC_BASE_URL:'https://example.com', DATABASE_PATH:':memory:'};
 assert.equal(readConfig(env).abuse.registrationEnabled,false);
 assert.equal(readConfig({...env, COMMUNITY_REGISTRATION_ENABLED:'true'}).abuse.registrationEnabled,true);
});
test('persistent email budget and Gmail alias cooldown', async () => {
 const db=initDatabase(':memory:'); let sends=0;
 const provider={async send(){sends++; return {sent:true};}};
 const p=protectProvider(provider,db,{});
 assert.equal((await p.send({to:'a.b@gmail.com'})).sent,true);
 assert.equal((await p.send({to:'ab+one@gmail.com'})).sent,true);
 assert.equal((await p.send({to:'ab+two@googlemail.com'})).sent,false);
 for(let i=0;i<58;i++) assert.equal((await p.send({to:`user${i}@example.com`})).sent,true);
 assert.equal((await protectProvider(provider,db,{}).send({to:'extra@example.com'})).sent,false);
 assert.equal(sends,60); db.close();
});
test('email pause never invokes transport', async () => {
 const db=initDatabase(':memory:');
 const p=protectProvider({async send(){throw Error('unexpected');}},db,{abuse:{emailEnabled:false}});
 assert.equal((await p.send({to:'a@example.com'})).sent,false); db.close();
});

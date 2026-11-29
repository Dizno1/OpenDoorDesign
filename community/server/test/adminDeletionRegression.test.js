const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const {deleteQuarantined}=require('../admin/quarantine');
const {initializeReview}=require('../admin/memberReview');
for(const mode of ['preserve','remove']) test('delete account with conversation: '+mode,()=>{
 const db=new DatabaseSync(':memory:');db.exec(fs.readFileSync(require('node:path').join(__dirname,'../db/schema.sql'),'utf8'));initializeReview(db);
 db.transaction=fn=>()=>{db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
 for(const id of ['a','b'])db.prepare("INSERT INTO community_members(id,first_name,last_name,email,email_normalized,status,created_at,updated_at) VALUES (?,'Example','Member',?,?,'blocked','now','now')").run(id,id+'@example.org',id+'@example.org');
 db.exec("INSERT INTO community_bulletin_posts VALUES ('p','a','subject','body','now','now',0); INSERT INTO community_bulletin_replies VALUES ('r','p','b','other reply','now','now',0); INSERT INTO community_bulletin_replies VALUES ('r2','p','a','own reply','now','now',0);");
 assert.equal(deleteQuarantined(db,['a'],mode),1);assert.equal(db.prepare("SELECT * FROM community_members WHERE id='a'").get(),undefined);assert.equal(db.prepare("SELECT body FROM community_bulletin_replies WHERE id='r'").get().body,'other reply');assert.equal(db.prepare("SELECT body FROM community_bulletin_posts WHERE id='p'").get().body,mode==='preserve'?'body':'');assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);db.close();
});

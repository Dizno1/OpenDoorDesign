'use strict';
const path=require('path'),fs=require('fs'),crypto=require('crypto');
async function backupDatabase(db,databasePath,operation){
 if(!databasePath) throw Error('Persistent database path required');
 const dir=path.join(path.dirname(databasePath),'admin-backups');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const file=path.join(dir,`before-${operation}-${crypto.randomUUID()}.db`);
 await db.backup(file); fs.chmodSync(file,0o600); return file;
}
function deleteQuarantined(db,ids,contentMode="preserve"){
 return db.transaction(()=>{
  const eligible=db.prepare("SELECT id FROM community_members WHERE status='blocked'").all().map(r=>r.id);
  const chosen=ids===null?eligible:eligible.filter(id=>ids.includes(id));
  if(ids!==null && chosen.length!==new Set(ids).size) throw Error('Selection changed');
  for(const id of chosen){
   const hasContent=db.prepare('SELECT 1 FROM community_bulletin_posts WHERE community_member_id=? UNION ALL SELECT 1 FROM community_bulletin_replies WHERE community_member_id=? LIMIT 1').get(id,id);
   if(hasContent && contentMode==='preserve'){
    const anonymousId='anonymous-'+crypto.randomUUID();
    const now=new Date().toISOString();
    db.prepare("INSERT INTO community_members (id,first_name,last_name,email,email_normalized,status,created_at,updated_at,deleted_at) VALUES (?,'Former','member',?,?,'deleted',?,?,?)").run(anonymousId,anonymousId+'@invalid.example',anonymousId+'@invalid.example',now,now,now);
    for(const table of ['community_bulletin_posts','community_bulletin_replies']) db.prepare(`UPDATE ${table} SET community_member_id=? WHERE community_member_id=?`).run(anonymousId,id);
   }else if(hasContent){
    // Remove authored text without destroying other members' replies or threads.
    db.prepare("UPDATE community_bulletin_posts SET subject='Removed post',body='',is_deleted=1 WHERE community_member_id=? AND NOT EXISTS (SELECT 1 FROM community_bulletin_replies r WHERE r.bulletin_post_id=community_bulletin_posts.id AND r.community_member_id<>?)").run(id,id);
    db.prepare("UPDATE community_bulletin_posts SET subject='Removed post',body='' WHERE community_member_id=?").run(id);
    db.prepare("UPDATE community_bulletin_replies SET body='',is_deleted=1 WHERE community_member_id=?").run(id);
    const anonymousId='anonymous-'+crypto.randomUUID(), now=new Date().toISOString();
    db.prepare("INSERT INTO community_members (id,first_name,last_name,email,email_normalized,status,created_at,updated_at,deleted_at) VALUES (?,'Former','member',?,?,'deleted',?,?,?)").run(anonymousId,anonymousId+'@invalid.example',anonymousId+'@invalid.example',now,now,now);
    for(const table of ['community_bulletin_posts','community_bulletin_replies']) db.prepare(`UPDATE ${table} SET community_member_id=? WHERE community_member_id=?`).run(anonymousId,id);
   }
   for(const table of ['community_admin_reviews','community_admin_digest_deliveries','community_member_interests','community_member_accessibility_perspectives','community_member_participation_preferences','consent_records','directory_participation_records','community_directory_profiles','email_verifications','member_sign_in_tokens','member_sessions','community_page_visits','community_bulletin_follows','community_notification_preferences','community_notifications','registration_events']) db.prepare(`DELETE FROM ${table} WHERE community_member_id=?`).run(id);
   db.prepare("DELETE FROM community_members WHERE id=? AND status='blocked'").run(id);
  }
  return chosen.length;
 })();
}
module.exports={backupDatabase,deleteQuarantined};

'use strict';
const path=require('path'),fs=require('fs'),crypto=require('crypto');
async function backupDatabase(db,databasePath,operation){
 if(!databasePath) throw Error('Persistent database path required');
 const dir=path.join(path.dirname(databasePath),'admin-backups');
 fs.mkdirSync(dir,{recursive:true,mode:0o700});
 const file=path.join(dir,`before-${operation}-${crypto.randomUUID()}.db`);
 await db.backup(file); fs.chmodSync(file,0o600); return file;
}
function deleteQuarantined(db,ids){
 return db.transaction(()=>{
  const eligible=db.prepare("SELECT id FROM community_members WHERE status='blocked' AND lower(trim(first_name))='test' AND lower(trim(last_name))='user'").all().map(r=>r.id);
  const chosen=ids===null?eligible:eligible.filter(id=>ids.includes(id));
  if(ids!==null && chosen.length!==new Set(ids).size) throw Error('Selection changed');
  for(const id of chosen){
   // Never remove other members' conversations as a side effect.
   if(db.prepare('SELECT 1 FROM community_bulletin_posts WHERE community_member_id=?').get(id)||db.prepare('SELECT 1 FROM community_bulletin_replies WHERE community_member_id=?').get(id)) throw Error('Account has conversation content; deletion stopped');
   for(const table of ['community_admin_reviews','community_admin_digest_deliveries','community_member_interests','community_member_accessibility_perspectives','community_member_participation_preferences','consent_records','directory_participation_records','community_directory_profiles','email_verifications','member_sign_in_tokens','member_sessions','community_page_visits','community_bulletin_follows','community_notification_preferences','community_notifications','registration_events']) db.prepare(`DELETE FROM ${table} WHERE community_member_id=?`).run(id);
   db.prepare("DELETE FROM community_members WHERE id=? AND status='blocked'").run(id);
  }
  return chosen.length;
 })();
}
module.exports={backupDatabase,deleteQuarantined};

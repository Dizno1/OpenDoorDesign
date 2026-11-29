"use strict";
const crypto = require("crypto");
const { escapeHtml } = require("./reviewHtml");
function initializeReview(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS community_admin_reviews (
    community_member_id TEXT PRIMARY KEY REFERENCES community_members(id),
    reviewed_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS community_admin_digest_runs (
    digest_date TEXT PRIMARY KEY,
    sent_at TEXT NOT NULL,
    registration_count INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS community_admin_digest_deliveries (
    community_member_id TEXT PRIMARY KEY REFERENCES community_members(id),
    sent_at TEXT NOT NULL
  );`);
}
function getMembers(db, limit=100, offset=0) {
  return db.prepare(`SELECT cm.id,cm.first_name,cm.last_name,cm.email,cm.status,cm.created_at,r.reviewed_at
    FROM community_members cm LEFT JOIN community_admin_reviews r ON r.community_member_id=cm.id
    WHERE cm.status NOT IN ('deleted','blocked') ORDER BY cm.created_at DESC,cm.id DESC LIMIT ? OFFSET ?`).all(limit,offset);
}
function getMember(db,id) {
  const member=db.prepare(`SELECT cm.id,cm.first_name,cm.last_name,cm.email,cm.about_you,cm.status,cm.created_at,r.reviewed_at,
    (SELECT participation_choice FROM directory_participation_records WHERE community_member_id=cm.id ORDER BY recorded_at DESC LIMIT 1) AS directory_choice
    FROM community_members cm LEFT JOIN community_admin_reviews r ON r.community_member_id=cm.id WHERE cm.id=?`).get(id);
  if (!member) return null;
  member.interests=db.prepare(`SELECT i.label FROM interests i JOIN community_member_interests mi ON mi.interest_id=i.id WHERE mi.community_member_id=? ORDER BY i.display_order`).all(id).map(r=>r.label);
  member.participation=db.prepare(`SELECT p.label FROM participation_preferences p JOIN community_member_participation_preferences mp ON mp.participation_preference_id=p.id WHERE mp.community_member_id=? ORDER BY p.display_order`).all(id).map(r=>r.label);
  return member;
}
function reviewToken(secret,id) {return crypto.createHmac('sha256',secret).update('review:'+id).digest('hex');}
function validToken(secret,id,provided) {const expected=reviewToken(secret,id); return typeof provided==='string' && /^[a-f0-9]{64}$/.test(provided) && crypto.timingSafeEqual(Buffer.from(expected),Buffer.from(provided));}
function eastern(value){const d=new Date(value);return Number.isNaN(d.getTime())?'Unknown':new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:'America/New_York'}).format(d)+' Eastern';}
function resultText(message){return message?`<p id="operation-result" tabindex="-1" autofocus>${escapeHtml(message)}</p>`:'';}
function page(title,body) {return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)} - Open Door Design</title><style>body{font:1.1rem/1.5 system-ui,sans-serif;max-width:65rem;margin:1rem auto;padding:0 1rem}a,button{padding:.25rem}a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible,[tabindex]:focus{outline:3px solid #1259a8}li{margin:.5rem 0}</style></head><body><a href="#main">Skip to main content</a><header><p>Open Door Design Community Administration</p></header><nav aria-label="Administration"><a href="/community/admin/">Overview</a> <a href="/community/admin/members">Member review</a> <a href="/community/admin/quarantine">Quarantine</a></nav><main id="main" tabindex="-1"><h1 tabindex="-1" ${body.includes('id="operation-result"')?'':'autofocus'}>${escapeHtml(title)}</h1>${body}</main><footer><p>Private administrator area</p></footer></body></html>`;}
function listPage(db,offset=0,secret=null,message=null) {
 const rows=getMembers(db,100,offset);
 const count=db.prepare("SELECT COUNT(*) AS n FROM community_members WHERE status NOT IN ('deleted','blocked')").get().n;
 const newCount=db.prepare("SELECT COUNT(*) AS n FROM community_members cm LEFT JOIN community_admin_reviews r ON cm.id=r.community_member_id WHERE cm.status NOT IN ('deleted','blocked') AND r.reviewed_at IS NULL").get().n;
 const suspects=db.prepare("SELECT COUNT(*) AS n FROM community_members WHERE status='pending' AND lower(trim(first_name))='test' AND lower(trim(last_name))='user'").get().n;
 const quarantine=secret && suspects ? `<h2>Suspicious registrations</h2><p>${suspects} pending registrations named Test User. Blocking preserves records and excludes them from future digests.</p><form method="post" action="/community/admin/members/quarantine"><input type="hidden" name="token" value="${reviewToken(secret,'quarantine')}"><label><input type="checkbox" name="confirm" value="yes" required> Confirm blocking all pending registrations named Test User</label><p><button type="submit">Back up database and block ${suspects} registrations</button></p></form>` : '';
 const items=rows.map(m=>`<p><label><input type="checkbox" name="ids" value="${escapeHtml(m.id)}"> ${escapeHtml(m.first_name+' '+m.last_name)}, ${escapeHtml(m.email)}. Membership: ${escapeHtml(m.status==='unsubscribed'?'suspended / unsubscribed':m.status)}. Review: ${m.reviewed_at?'Reviewed':'New'}. Registered: ${escapeHtml(eastern(m.created_at))}.</label></p>`).join('');
 const controls=memberControls(secret,items);
 const prev=offset>0?`<a href="?offset=${Math.max(0,offset-100)}">Previous 100</a>`:'';
 const next=offset+100<count?`<a href="?offset=${offset+100}">Next 100</a>`:'';
 const blocked=db.prepare("SELECT COUNT(*) AS n FROM community_members WHERE status='blocked'").get().n;
 return page('Member review',`${resultText(message)}<p>${count} non-blocked members, ${blocked} blocked accounts,  ${newCount} awaiting review. New verified registrations require approval before sign-in. Legacy pending members retain existing access. Approve to activate; suspend to disable access. Review is separate.</p>${quarantine}${controls}<p>${prev} ${next}</p>`);
}
function memberControls(secret,items,detail=false){
 return `<form method="post" action="/community/admin/members/manage" id="member-management"><input type="hidden" name="token" value="${reviewToken(secret,'manage-members')}">${detail?'':`<p><label for="member-search">Search displayed members</label> <input id="member-search" type="search"></p><p><button type="button" id="select-all">Select all displayed</button> <button type="button" id="clear-all">Clear selection</button></p><p id="selection-status" role="status">0 selected</p><fieldset><legend>Select members</legend>${items}</fieldset>`}${detail?items:''}<p><button name="operation" value="view">View selected member details</button> <button name="operation" value="approve">Approve selected members</button> <button name="operation" value="suspend">Suspend selected members</button> <button name="operation" value="review">Mark selected reviewed</button> <button name="operation" value="quarantine">Move selected to quarantine</button> <button name="operation" value="delete">Delete selected members</button></p></form><script src="/community/admin/member-management.js" defer></script>`;
}
function detailPage(member,secret,message=null) {
 const list=(items)=>items.length?`<ul>${items.map(x=>`<li>${escapeHtml(x)}</li>`).join('')}</ul>`:'<p>None selected.</p>';
 return page('Review member',`${resultText(message)}<h2>${escapeHtml(member.first_name+' '+member.last_name)}</h2><p>Email: ${escapeHtml(member.email)}</p><p>Registered: ${escapeHtml(eastern(member.created_at))}</p><p>Membership status: ${escapeHtml(member.status==='unsubscribed'?'suspended / unsubscribed':member.status)}</p><p>Review status: ${member.reviewed_at?'Reviewed '+escapeHtml(eastern(member.reviewed_at)):'New'}</p><h2>Interests</h2>${list(member.interests)}<h2>Participation preferences</h2>${list(member.participation)}<h2>Directory choice</h2><p>${escapeHtml(member.directory_choice||'Not recorded')}</p><h2>About member</h2><p>${escapeHtml(member.about_you||'Not provided')}</p>${memberControls(secret,`<input type="hidden" name="ids" value="${escapeHtml(member.id)}">`,true)}${member.reviewed_at||member.status==='blocked'?'':`<form method="post" action="/community/admin/members/${encodeURIComponent(member.id)}/review"><input type="hidden" name="token" value="${reviewToken(secret,member.id)}"><button type="submit">Mark as reviewed</button></form>`}<p><a href="/community/admin/members">Back to members</a></p>`);
}
function quarantinePage(db,secret,message=null){
 const rows=db.prepare("SELECT id,first_name,last_name,email,created_at FROM community_members WHERE status='blocked' ORDER BY created_at DESC").all();
 const token=reviewToken(secret,'delete-quarantine');
 const hidden=`<input type="hidden" name="token" value="${token}">`;
 return page('Quarantine',`${resultText(message)}<p>${rows.length} quarantined accounts. Permanent deletion removes records from the live database after creating a backup.</p>${rows.length?`<h2>Delete all quarantined accounts</h2><form method="post" action="/community/admin/quarantine/delete">${hidden}<input type="hidden" name="mode" value="all"><input type="hidden" name="count" value="${rows.length}"><label><input type="checkbox" name="confirm" value="yes" required> Confirm permanent deletion of all ${rows.length} accounts</label><p><button>Back up and delete all ${rows.length} accounts</button></p></form><h2>Delete selected accounts</h2><form method="post" action="/community/admin/quarantine/confirm">${hidden}<fieldset><legend>Select one or more accounts</legend>${rows.map(m=>`<p><label><input type="checkbox" name="ids" value="${escapeHtml(m.id)}"> ${escapeHtml(m.first_name+' '+m.last_name)}, ${escapeHtml(m.email)}, ${escapeHtml(eastern(m.created_at))}</label></p>`).join('')}</fieldset><button>Review selected accounts for deletion</button></form>`:'<p>No quarantined accounts remain.</p>'}<p><a href="/community/admin/members">Return to member review</a></p>`);
}
module.exports={quarantinePage,resultText,eastern,page,initializeReview,getMembers,getMember,reviewToken,validToken,listPage,detailPage};

"use strict";

const express = require("express");

const {
  getDashboardSummary,
  getRecentMembers,
  getRegistrationTrend,
  getEventSummary,
  getRecentEvents,
  getMembersForAdmin
} = require("./adminQueries");

const { initializeReview, getMember, listPage, detailPage, validToken, quarantinePage, page, reviewToken } = require("./memberReview");
const {backupDatabase,deleteQuarantined}=require("./quarantine");
const {escapeHtml}=require("./reviewHtml");
const { sendDailyDigest } = require("./dailyDigest");
const { renderAdminDashboard } = require("./adminView");
const { createAdminAuthMiddleware } = require("./adminAuth");

function escapeCsvValue(value) {
  let text = String(value ?? "");

  // Prevent spreadsheet applications such as Excel from interpreting
  // exported member data as formulas.
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }

  if (
    text.includes(",") ||
    text.includes('"') ||
    text.includes("\n") ||
    text.includes("\r")
  ) {
    return `"${text.replace(/"/g, '""')}"`;
  }

  return text;
}

function buildMembersCsv(rows) {
  const headers = [
    "id",
    "first_name",
    "last_name",
    "email",
    "about_you",
    "status",
    "source",
    "created_at",
    "updated_at",
    "interests",
    "participation_preferences",
    "consent_status",
    "consent_notice_version",
    "consent_recorded_at"
  ];

  const lines = [headers.join(",")];

  for (const row of rows) {
    lines.push(
      headers
        .map((header) => escapeCsvValue(row[header]))
        .join(",")
    );
  }

  return lines.join("\r\n");
}

/**
 * Creates the authenticated Community administration router.
 *
 * This router is not mounted unless the application explicitly enables it.
 *
 * @param {object} config
 * @param {object} store
 */
function createAdminRouter(config, store, emailProvider) {
  const router = express.Router();
  const requireAdmin = createAdminAuthMiddleware(config);

  router.use(requireAdmin);
  initializeReview(store.db);
  router.get("/members", (req,res) => {
    const offset = /^\d+$/.test(String(req.query.offset||"0")) ? Math.min(1000000,Number(req.query.offset||0)) : 0;
    res.set("Cache-Control","no-store").type("html").send(listPage(store.db,offset,config.admin.password));
  });
  router.post("/members/quarantine", async (req,res) => {
    if(req.body.confirm !== "yes" || !validToken(config.admin.password,"quarantine",req.body.token)) return res.status(403).type("text").send("Confirmation required.");
    try {
      await backupDatabase(store.db,config.databasePath,'quarantine');
      const count=store.db.prepare("UPDATE community_members SET status='blocked', updated_at=? WHERE status='pending' AND lower(trim(first_name))='test' AND lower(trim(last_name))='user'").run(new Date().toISOString()).changes;
      res.set("Cache-Control","no-store").type("html").send(listPage(store.db,0,config.admin.password,`${count} registrations blocked. Database backup created.`));
    } catch(error) {
      console.error("[community-quarantine]",error);
      res.status(500).type("text").send("Quarantine could not be completed. Contact the administrator.");
    }
  });
  router.get('/quarantine',(req,res)=>res.set('Cache-Control','no-store').type('html').send(quarantinePage(store.db,config.admin.password)));
  const selection=body=>[...new Set([body.ids].flat().filter(x=>typeof x==='string'))];
  router.post('/quarantine/confirm',(req,res)=>{
    if(!validToken(config.admin.password,'delete-quarantine',req.body.token)) return res.sendStatus(403);
    const ids=selection(req.body);
    if(!ids.length) return res.status(400).type('html').send(quarantinePage(store.db,config.admin.password,'Select at least one account.'));
    res.set('Cache-Control','no-store').type('html').send(page('Confirm permanent deletion',`<p>${ids.length} selected accounts will be permanently deleted from the live database.</p><form method="post" action="/community/admin/quarantine/delete"><input type="hidden" name="token" value="${reviewToken(config.admin.password,'delete-quarantine')}">${ids.map(id=>`<input type="hidden" name="ids" value="${escapeHtml(id)}">`).join('')}<label><input type="checkbox" name="confirm" value="yes" required> Confirm permanent deletion of ${ids.length} accounts</label><p><button>Back up and delete ${ids.length} accounts</button></p></form><a href="/community/admin/quarantine">Cancel</a>`));
  });
  router.post('/quarantine/delete',async(req,res)=>{
    if(req.body.confirm!=='yes'||!validToken(config.admin.password,'delete-quarantine',req.body.token)) return res.sendStatus(403);
    try{
      const ids=req.body.mode==='all'?store.db.prepare("SELECT id FROM community_members WHERE status='blocked'").all().map(r=>r.id):selection(req.body);
      if(!ids.length||(req.body.mode==='all'&&String(ids.length)!==req.body.count)) throw Error('Selection changed');
      await backupDatabase(store.db,config.databasePath,'deletion');
      const count=deleteQuarantined(store.db,ids,req.body.contentMode==='remove'?'remove':'preserve');
      res.set('Cache-Control','no-store').type('html').send(quarantinePage(store.db,config.admin.password,`${count} accounts permanently deleted from the live database. Database backup created.`));
    }catch(error){console.error('[community-delete]',error);res.status(409).type('html').send(quarantinePage(store.db,config.admin.password,'Deletion not completed. No accounts deleted. Check server logs.'));}
  });
  router.get('/member-management.js',(req,res)=>res.type('application/javascript').sendFile(require('path').join(__dirname,'memberManagement.js')));
  router.post('/members/manage',async(req,res)=>{
    const secret=config.admin.password, db=store.db, ids=selection(req.body), op=req.body.operation;
    const render=(message,status=200)=>res.status(status).set('Cache-Control','no-store').type('html').send(listPage(db,0,secret,message));
    if(!validToken(secret,'manage-members',req.body.token)) return res.sendStatus(403);
    if(!ids.length||ids.length>100) return render('Select between 1 and 100 members.',400);
    const members=ids.map(id=>getMember(db,id));
    if(members.some(m=>!m||['deleted','blocked'].includes(m.status))) return render('Selection changed. Select members again.',409);
    if(op==='view') return ids.length===1?res.redirect(303,'/community/admin/members/'+encodeURIComponent(ids[0])):render('Select exactly one member to view details.',400);
    if(!['review','quarantine','delete','approve','suspend'].includes(op)) return res.sendStatus(400);
    if(['quarantine','delete','suspend'].includes(op)&&req.body.confirm!=='yes') return res.type('html').send(page('Confirm member action',`<p>${op==='delete'?'Permanently delete':op==='suspend'?'Suspend':'Move to quarantine'} ${ids.length} selected members:</p><ul>${members.map(m=>`<li>${escapeHtml(m.first_name+' '+m.last_name+' ('+m.email+')')}${op==='delete'?` — ${db.prepare('SELECT COUNT(*) n FROM community_bulletin_posts WHERE community_member_id=?').get(m.id).n} posts, ${db.prepare('SELECT COUNT(*) n FROM community_bulletin_replies WHERE community_member_id=?').get(m.id).n} replies`:''}</li>`).join('')}</ul><form method="post" action="/community/admin/members/manage"><input type="hidden" name="token" value="${reviewToken(secret,'manage-members')}">${ids.map(id=>`<input type="hidden" name="ids" value="${escapeHtml(id)}">`).join('')}${op==='delete'?`<fieldset><legend>Conversation content</legend><label><input type="radio" name="contentMode" value="preserve" checked> Preserve posts and replies anonymously</label><br><label><input type="radio" name="contentMode" value="remove"> Remove authored text, preserve other members' replies</label></fieldset>`:''}<label><input type="checkbox" name="confirm" value="yes" required> Confirm ${op} of ${ids.length} members</label><p><button name="operation" value="${op}">Back up and ${op} ${ids.length} members</button></p></form><form action="/community/admin/members"><button>Cancel</button></form>`));
    try{
      if(op!=='review') await backupDatabase(db,config.databasePath,op);
      db.transaction(()=>{
        for(const id of ids){
          const m=getMember(db,id); if(!m||['deleted','blocked'].includes(m.status)) throw Error('Selection changed');
          if(op==='review') db.prepare('INSERT OR IGNORE INTO community_admin_reviews (community_member_id,reviewed_at) VALUES (?,?)').run(id,new Date().toISOString());
          else {
            const status=op==='approve'?'active':op==='suspend'?'unsubscribed':'blocked';
            db.prepare("UPDATE community_members SET status=?,updated_at=? WHERE id=?").run(status,new Date().toISOString(),id);
            if(op==='approve') db.prepare('INSERT OR IGNORE INTO community_admin_reviews (community_member_id,reviewed_at) VALUES (?,?)').run(id,new Date().toISOString());
            else {db.prepare('DELETE FROM member_sessions WHERE community_member_id=?').run(id);db.prepare('DELETE FROM member_sign_in_tokens WHERE community_member_id=?').run(id);}
          }
        }
        if(op==='delete') deleteQuarantined(db,ids,req.body.contentMode==='remove'?'remove':'preserve');
      })();
      return render(`${ids.length} members ${op==='review'?'marked reviewed':op==='delete'?'permanently deleted':op==='approve'?'approved':op==='suspend'?'suspended':'moved to quarantine'}.${op==='review'?'':' Database backup created.'}`);
    }catch(error){console.error('[member-management]',error);return render('Action not completed. No member changes committed. Check server logs for the cause.',409);}
  });
  router.get("/members/:id", (req,res) => {
    const member=getMember(store.db,req.params.id);
    if(!member)return res.status(404).type("text").send("Member not found.");
    res.set("Cache-Control","no-store").type("html").send(detailPage(member,config.admin.password));
  });
  router.post("/members/:id/review", (req,res) => {
    const member=getMember(store.db,req.params.id);
    if(!member)return res.status(404).type("text").send("Member not found.");
    if(!validToken(config.admin.password,req.params.id,req.body.token))return res.status(403).type("text").send("Invalid review request.");
    store.db.prepare("INSERT OR IGNORE INTO community_admin_reviews (community_member_id,reviewed_at) VALUES (?,?)").run(member.id,new Date().toISOString());
    res.set("Cache-Control","no-store").type("html").send(detailPage(getMember(store.db,member.id),config.admin.password,"Member marked as reviewed."));
  });
  // Invoke once daily from an authenticated external scheduler at 08:00 Eastern.
  // Never run automatically on every application instance or registration.
  router.post("/digest/run", async (req,res) => {
    try {
      const result=await sendDailyDigest({db:store.db,provider:emailProvider,config});
      res.set("Cache-Control","no-store").json(result);
    } catch(error) {
      console.error("[community-digest]",error);
      res.status(503).json({status:"failed"});
    }
  });

  router.get("/", (request, response) => {
    const data = {
      summary: getDashboardSummary(store),
      recentMembers: getRecentMembers(store, 25),
      registrationTrend: getRegistrationTrend(store, 30),
      eventSummary: getEventSummary(store),
      recentEvents: getRecentEvents(store, 50)
    };

    response
      .status(200)
      .type("html")
      .send(renderAdminDashboard(data));
  });

  router.get("/members.csv", (request, response) => {
    const rows = getMembersForAdmin(store);
    const csv = buildMembersCsv(rows);

    response.set(
      "Content-Disposition",
      'attachment; filename="community-members.csv"'
    );

    response
      .status(200)
      .type("text/csv")
      .send(csv);
  });

  return router;
}

module.exports = {
  createAdminRouter
};
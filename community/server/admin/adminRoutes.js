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
      const ids=req.body.mode==='all'?store.db.prepare("SELECT id FROM community_members WHERE status='blocked' AND lower(trim(first_name))='test' AND lower(trim(last_name))='user'").all().map(r=>r.id):selection(req.body);
      if(!ids.length||(req.body.mode==='all'&&String(ids.length)!==req.body.count)) throw Error('Selection changed');
      await backupDatabase(store.db,config.databasePath,'deletion');
      const count=deleteQuarantined(store.db,ids);
      res.set('Cache-Control','no-store').type('html').send(quarantinePage(store.db,config.admin.password,`${count} accounts permanently deleted from the live database. Database backup created.`));
    }catch(error){console.error('[community-delete]',error);res.status(409).type('html').send(quarantinePage(store.db,config.admin.password,'Deletion not completed. No accounts deleted. Check server logs.'));}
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
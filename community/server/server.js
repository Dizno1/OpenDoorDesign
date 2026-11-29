"use strict";

const path = require("path");
const crypto = require("crypto");
const express = require("express");

const { readConfig } = require("./config");
const { getRegistrationStore } = require("./storage");
const { validateRegistration, checkSpamSignals } = require("./lib/validate");
const { renderRegistration } = require("./lib/renderRegisterPage");
const { createRateLimiter } = require("./lib/rateLimiter");
const { getEmailProvider, sendConfirmationEmail } = require("./email/emailService");
const { createAdminRouter } = require("./admin/adminRoutes");
const { createMemberRouter } = require("./memberAccess/memberRoutes");

/**
 * Builds the Express app. Kept separate from the app.listen() call below so
 * tests can create an app against a temporary database and configuration
 * without binding a real port. See ../../test/ for usage.
 *
 * @param {ReturnType<typeof readConfig>} config
 * @param {ReturnType<typeof getRegistrationStore>} [store] Optional
 *   override, used by tests to inject a store backed by a temporary
 *   database instead of the default one.
 */
function buildApp(config, store = getRegistrationStore(config)) {
  const app = express();
  if (config.isProduction) app.set("trust proxy", 1);
  app.use(express.urlencoded({ extended: false }));

  // Serve the static Community pages and shared site assets so this server
  // can run as a self-contained local preview. In production, per
  // Community Deployment Options.md, this static-serving behavior is not
  // required because GitHub Pages continues to serve the HTML directly.
  // Leaving it enabled keeps local development simple.
  const siteRoot = path.join(__dirname, "..", "..");
  app.use((request, response, next) => {
    if (/^\/community\/server(?:\/|$)/i.test(request.path)) return response.sendStatus(404);
    next();
  });
  const registrationReady = () => config.abuse?.registrationEnabled !== false && (!config.isProduction || (config.turnstile?.siteKey && config.turnstile?.secretKey));
  const pausedPage = '<!doctype html><html lang="en"><meta charset="utf-8"><title>Registration paused</title><main><h1>Community registration temporarily unavailable</h1><p>Contact <a href="mailto:Info@OpenDoorDesign.org">Info@OpenDoorDesign.org</a> for assistance.</p><p><a href="https://opendoordesign.org/community/">Return to Community</a></p></main></html>';
  app.get('/community/register.html', (req,res) => { res.set('Cache-Control','no-store'); if (!registrationReady()) return res.status(503).type('html').send(pausedPage); res.type('html').send(renderRegistration(config.turnstile)); });
  app.get('/community/verification-preview', (req,res) => {
    res.set('Cache-Control','no-store');
    if (!config.turnstile?.siteKey || !config.turnstile?.secretKey) return res.status(503).type('html').send(pausedPage);
    res.type('html').send(renderRegistration(config.turnstile).replace('action="/community/api/register"','action="/community/verification-preview"').replace('Join the Open Door Design Community</h1>','Registration accessibility preview</h1><p>This preview does not create an account or send email. Use fictional information.</p>'));
  });
  app.post('/community/verification-preview', createRateLimiter(config.rateLimit), async (req,res) => {
    const verified = await require('./lib/turnstile').verifyTurnstile(req.body['cf-turnstile-response'],config.turnstile);
    res.set('Cache-Control','no-store').status(verified ? 200 : 400).type('html').send(`<!doctype html><html lang="en"><title>Verification preview result</title><main><h1>${verified ? 'Security verification successful' : 'Security verification unsuccessful'}</h1><p>No account was created and no email was sent.</p><a href="/community/verification-preview">Return to preview</a></main></html>`);
  });
  if (!config.isProduction) app.use(express.static(siteRoot));
  else {
    app.use("/community/assets", express.static(path.join(siteRoot, "community", "assets")));
    app.use("/css", express.static(path.join(siteRoot, "css")));
    for (const name of ["dino_home_wave.png", "ODD-FullLogo-StandingDino-DoorwayV2.png"]) {
      app.get("/" + name, (req, res) => res.sendFile(path.join(siteRoot, name)));
    }

  }

  const emailProvider = getEmailProvider(config, store.db);
app.use("/community", createMemberRouter(config, store, emailProvider));
  const registrationRateLimiter = createRateLimiter(config.rateLimit);

  // The administration area is deliberately opt-in. It is not mounted at
  // all unless ADMIN_ENABLED=true. createAdminRouter also requires valid
  // admin credentials before it can be created.
  if (config.admin && config.admin.enabled) {
    app.use("/community/admin", createAdminRouter(config, store, emailProvider));
  }

  app.get("/community/api/health", (request, response) => {
    try {
      store.ping();

      response.status(200).json({
        status: "ok",
        environment: config.nodeEnv,
        checks: { database: "ok" }
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error("[community-health] database check failed:", error);

      response.status(503).json({
        status: "unavailable",
        environment: config.nodeEnv,
        checks: { database: "unreachable" }
      });
    }
  });

  app.post(
    "/community/api/register",
    (request, response, next) => {
      if (!registrationReady()) {
        console.warn("[community-security] registration rejected while paused");
        return response.status(503).type("html").send(pausedPage);
      }
      next();
    },
    registrationRateLimiter,
    async (request, response) => {
      const correlationId = crypto.randomUUID();
      const spamSignal = checkSpamSignals(config.isProduction ? {...request.body, form_rendered_at: undefined} : request.body);

      if (spamSignal.suspicious) {
        // Do not reveal to an automated submitter which signal caught it, and
        // do not display a false success message to a person. Log the
        // technical detail without exposing it, per Feature 001, "System
        // Failure".
        store.recordEvent({
          communityMemberId: null,
          eventType: "registration_submitted",
          result: `rejected_${spamSignal.reason}`,
          correlationId
        });

        response.status(400).type("html").send(
          renderRegistration(config.turnstile,
            [{
              field: "first-name",
              message: "We could not process that submission. Please try again."
            }],
            {}
          )
        );

        return;
      }

      const { valid, errors, value } = validateRegistration(request.body);

      if (!valid) {
        store.recordEvent({
          communityMemberId: null,
          eventType: "registration_submitted",
          result: "rejected_validation",
          correlationId
        });

        response
          .status(400)
          .type("html")
          .send(renderRegistration(config.turnstile, errors, value));

        return;
      }

      if (config.isProduction || config.turnstile?.siteKey) {
        const verified = await require('./lib/turnstile').verifyTurnstile(request.body['cf-turnstile-response'], config.turnstile);
        if (!verified) {
          store.recordEvent({communityMemberId:null,eventType:'registration_submitted',result:'rejected_security_verification',correlationId});
          return response.status(400).type('html').send(renderRegistration(config.turnstile, [], value, 'Security verification was not completed. Please try again or contact us for assistance.'));
        }
      }
      const existing = store.findByNormalizedEmail(value.emailNormalized);
      if (config.isProduction && existing) return response.redirect(303,"https://opendoordesign.org/community/welcome.html");

      if (
        existing &&
        (existing.status === "active" || existing.status === "pending")
      ) {
        // Never attempt a second insert for an email that is already active or
        // pending. Active members must not be silently overwritten. Duplicate
        // submissions return the same neutral welcome experience without
        // creating another row or sending another confirmation email.
        store.recordEvent({
          communityMemberId: existing.id,
          eventType: "registration_submitted",
          result:
            existing.status === "active"
              ? "duplicate_active_member"
              : "duplicate_pending_member",
          correlationId
        });

        response.redirect(
          303,
          "https://opendoordesign.org/community/welcome.html"
        );

        return;
      }

      if (config.isProduction) {
        // Keep unverified applicants out of the membership database.
        const token = crypto.randomBytes(32).toString('hex');
        const hash = crypto.createHash('sha256').update(token).digest('hex');
        const now = Date.now();
        const db = store.db;
        db.prepare('DELETE FROM pending_registration_verifications WHERE expires_at <= ?').run(now);
        const previous = db.prepare('SELECT 1 FROM pending_registration_verifications WHERE email_normalized = ? AND expires_at > ?').get(value.emailNormalized, now);
        if (!previous) {
          db.prepare('INSERT INTO pending_registration_verifications VALUES (?, ?, ?, ?)').run(hash,value.emailNormalized,JSON.stringify(value),now+1800000);
          try {
            const url = new URL('/community/verify-registration',config.publicBaseUrl); url.searchParams.set('token',token);
            const sent = await emailProvider.send({to:value.email,from:config.email.fromAddress,subject:'Verify your Community registration',text:`To confirm your email address, open ${url.href} and activate Confirm registration. This link expires in 30 minutes. If you did not request registration, ignore this email.`});
            if (!sent.sent) db.prepare('DELETE FROM pending_registration_verifications WHERE token_hash = ?').run(hash);
          } catch { db.prepare('DELETE FROM pending_registration_verifications WHERE token_hash = ?').run(hash); }
        }
        return response.status(200).type('html').send('<!doctype html><html lang="en"><title>Check your email</title><main><h1>Check your email</h1><p>If registration can proceed, a verification link will be sent. If it does not arrive, try again later or contact <a href="mailto:Info@OpenDoorDesign.org">Info@OpenDoorDesign.org</a>.</p></main></html>');
      }
      let created;

      try {
        created = store.createRegistration(value);

        store.recordEvent({
          communityMemberId: created.id,
          eventType: "registration_submitted",
          result: "stored",
          correlationId
        });
      } catch (error) {
        store.recordEvent({
          communityMemberId: null,
          eventType: "registration_submitted",
          result: "storage_failure",
          correlationId
        });

        // eslint-disable-next-line no-console
        console.error(
          `[community-registration] storage failure (${correlationId}):`,
          error
        );

        response.status(500).type("html").send(
          renderRegistration(config.turnstile,
            [{
              field: "first-name",
              message:
                "Registration was not completed because of a technical problem. Please try again, or contact Info@OpenDoorDesign.org."
            }],
            value
          )
        );

        return;
      }

      // Storage already succeeded at this point. An email failure below must
      // never undo the registration or change what the visitor sees. It is
      // only logged and recorded, per Feature 003, Phase 4.
      try {
        const emailResult = await sendConfirmationEmail(
          emailProvider,
          {
            firstName: value.firstName,
            email: value.email
          },
          config
        );

        store.recordEvent({
          communityMemberId: created.id,
          eventType: "confirmation_email",
          result: emailResult.sent
            ? "sent"
            : `not_sent_${emailResult.provider}`,
          correlationId
        });
      } catch (emailError) {
        store.recordEvent({
          communityMemberId: created.id,
          eventType: "confirmation_email",
          result: "failed",
          correlationId
        });

        // eslint-disable-next-line no-console
        console.error(
          `[community-registration] confirmation email failed (${correlationId}):`,
          emailError
        );
      }

      response.redirect(
        303,
        "https://opendoordesign.org/community/welcome.html"
      );
    }
  );
  app.get('/community/verify-registration',(req,res)=>{
    res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer');
    const token = req.query.token;
    if (!registrationReady() || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return res.status(400).type('html').send(pausedPage);
    res.type('html').send(`<!doctype html><html lang="en"><title>Confirm registration</title><main><h1>Confirm registration</h1><form method="post"><input type="hidden" name="token" value="${token}"><button>Confirm registration</button></form></main></html>`);
  });
  app.post('/community/verify-registration',createRateLimiter(config.rateLimit),(req,res)=>{
    res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer');
    const token=req.body.token;
    if (!registrationReady() || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return res.status(400).type('html').send(pausedPage);
    const hash=crypto.createHash('sha256').update(token).digest('hex');
    try {
      const complete=store.db.transaction(()=>{
        const row=store.db.prepare('SELECT * FROM pending_registration_verifications WHERE token_hash = ? AND expires_at > ?').get(hash,Date.now());
        if (!row) return false;
        const value=JSON.parse(row.payload);
        if (!store.findByNormalizedEmail(value.emailNormalized)) {
          const created=store.createRegistration(value);
          store.db.prepare("UPDATE community_members SET source = ? WHERE id = ?").run("verified_community_registration",created.id);
          store.recordEvent({communityMemberId:created.id,eventType:'registration_submitted',result:'email_verified',correlationId:crypto.randomUUID()});
        }
        store.db.prepare('DELETE FROM pending_registration_verifications WHERE token_hash = ?').run(hash);
        return true;
      });
      if (complete.immediate()) return res.redirect(303,'/community/registration-confirmed');
    } catch (error) { console.error('[registration] verification completion failed',error.message); }
    res.status(400).type('html').send('<!doctype html><html lang="en"><title>Verification unavailable</title><main><h1>Verification unavailable</h1><p>The link may have expired or already been used. <a href="/community/register.html">Return to registration</a>.</p></main></html>');
  });

  app.get('/community/registration-confirmed',(req,res)=>res.type('html').send('<!doctype html><html lang="en"><title>Registration received</title><main><h1>Email verified</h1><p>Your registration has been received and is awaiting administrator approval. <a href="https://opendoordesign.org/community/">Return to Community</a>.</p></main></html>'));
  return app;
}

function start() {
  let config;

  try {
    config = readConfig();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`[community-server] startup failed: ${error.message}`);
    process.exitCode = 1;
    return;
  }

  const app = buildApp(config);

  app.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(
      `[community-server] listening on port ${config.port} ` +
      `(environment: ${config.nodeEnv}, public URL: ${config.publicBaseUrl})`
    );
  });
}

if (require.main === module) {
  start();
}

module.exports = { buildApp, start };
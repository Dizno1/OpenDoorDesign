"use strict";
const crypto = require('crypto');
// Reserve attempts before network I/O; failures count conservatively.
function protectProvider(provider, db, config) {
  if (!db) throw new Error('Persistent database required for outbound email protection.');
  db.exec('CREATE TABLE IF NOT EXISTS outbound_email_attempts (id INTEGER PRIMARY KEY, recipient_key TEXT NOT NULL, attempted_at INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS outbound_email_time ON outbound_email_attempts(attempted_at); CREATE INDEX IF NOT EXISTS outbound_email_recipient ON outbound_email_attempts(recipient_key, attempted_at);');
  const reserve = db.transaction((key, now) => {
    db.prepare('DELETE FROM outbound_email_attempts WHERE attempted_at <= ?').run(now - 86400000);
    if (db.prepare('SELECT count(*) AS n FROM outbound_email_attempts').get().n >= 60) return false;
    if (db.prepare('SELECT count(*) AS n FROM outbound_email_attempts WHERE recipient_key = ? AND attempted_at > ?').get(key, now - 900000).n >= 2) return false;
    if (db.prepare('SELECT count(*) AS n FROM outbound_email_attempts WHERE recipient_key = ?').get(key).n >= 5) return false;
    db.prepare('INSERT INTO outbound_email_attempts(recipient_key, attempted_at) VALUES (?, ?)').run(key, now);
    return true;
  });
  return { async send(message) {
    if (config.abuse?.subjectFilterEnabled !== false && require("../lib/subjectPolicy").blockedSubject(message.subject)) {
      console.warn("[community-security] outbound subject rejected");
      return {sent:false, provider:'subject_blocked'};
    }
    if (config.abuse?.emailEnabled === false) return {sent:false, provider:'paused'};
    if (typeof message.to !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(message.to)) throw new Error('Expected one email recipient.');
    let address = message.to.trim().toLowerCase();
    const [local, domain] = address.split('@');
    if (domain === 'gmail.com' || domain === 'googlemail.com') address = local.split('+')[0].replace(/\./g, '') + '@gmail.com';
    const key = crypto.createHash('sha256').update(address).digest('hex');
    if (!reserve.immediate(key, Date.now())) return {sent:false, provider:'rate_limited'};
    return provider.send(message);
  }};
}
module.exports = {protectProvider};

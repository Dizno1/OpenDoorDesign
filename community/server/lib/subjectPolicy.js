"use strict";
function blockedSubject(subject) { return /\btest\b/i.test(String(subject || "")); }
module.exports = { blockedSubject };

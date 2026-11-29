const test=require("node:test");
const assert=require("node:assert/strict");
const {blockedSubject}=require("../lib/subjectPolicy");
const {checkSpamSignals}=require("../lib/validate");
test("subject policy blocks standalone word case insensitively",()=>{
 for(const s of ["Test","TEST message","a test-run"]) assert.equal(blockedSubject(s),true);
 for(const s of ["Accessibility testing","Tester","Verification"]) assert.equal(blockedSubject(s),false);
});
test("reserved registration name",()=>{
 assert.equal(checkSpamSignals({first_name:" TEST ",last_name:"user"}).suspicious,true);
 assert.equal(checkSpamSignals({first_name:"Dean",last_name:"Testworthy"}).suspicious,false);
});

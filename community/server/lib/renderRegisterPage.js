"use strict";
const fs=require("fs"); const path=require("path");
const REGISTER_PAGE_PATH=path.join(__dirname,"..","templates","register.html");
function escapeHtml(value){return String(value).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");}
const FIELD_ORDER=["first-name","last-name","email","directory-participation","about-you","privacy-agreement"];
const FIELD_ERROR_IDS={"first-name":"first-name-error","last-name":"last-name-error","email":"email-error","directory-participation":"directory-participation-error","about-you":"about-you-error","privacy-agreement":"privacy-error"};
function renderRegisterPageWithErrors(errors,submitted){
 let html=fs.readFileSync(REGISTER_PAGE_PATH,"utf8");
 html=html.replace("<title>Join the Community - Open Door Design</title>","<title>There is a problem - Join the Community - Open Door Design</title>");
 const byField=new Map(errors.map(error=>[error.field,error.message])); const firstInvalidField=FIELD_ORDER.find(fieldId=>byField.has(fieldId));
 FIELD_ORDER.forEach(fieldId=>{const errorId=FIELD_ERROR_IDS[fieldId],message=byField.get(fieldId); if(!message)return; html=html.replace(new RegExp(`<p id="${errorId}" class="field-error" hidden></p>`),`<p id="${errorId}" class="field-error">${escapeHtml(message)}</p>`);});
 ["first-name","last-name","email","privacy-agreement"].forEach(fieldId=>{if(!byField.has(fieldId))return; const isFirst=fieldId===firstInvalidField; html=html.replace(new RegExp(`(<input id="${fieldId}"[^>]*)>`),(match,openTag)=>`${openTag} aria-invalid="true"${isFirst?" autofocus":""}>`);});
 if(byField.has("about-you")) html=html.replace(/(<textarea id="about-you"[^>]*)>/,(m,o)=>`${o} aria-invalid="true"${firstInvalidField==="about-you"?" autofocus":""}>`);
 if(byField.has("directory-participation")){const isFirst=firstInvalidField==="directory-participation"; html=html.replace(/(<input id="directory-participation-yes"[^>]*)>/,(m,o)=>`${o} aria-invalid="true"${isFirst?" autofocus":""}>`); html=html.replace(/(<input id="directory-participation-no"[^>]*)>/,(m,o)=>`${o} aria-invalid="true">`);}
 html=html.replace(/<input id="first-name" name="first_name" type="text" autocomplete="given-name" maxlength="100" required aria-describedby="first-name-error"([^>]*)>/,match=>match.replace('aria-describedby="first-name-error"',`value="${escapeHtml(submitted.firstName||"")}" aria-describedby="first-name-error"`));
 html=html.replace(/<input id="last-name" name="last_name" type="text" autocomplete="family-name" maxlength="100" required aria-describedby="last-name-error"([^>]*)>/,match=>match.replace('aria-describedby="last-name-error"',`value="${escapeHtml(submitted.lastName||"")}" aria-describedby="last-name-error"`));
 html=html.replace(/<input id="email" name="email" type="email" autocomplete="email" maxlength="254" required aria-describedby="email-hint email-error"([^>]*)>/,match=>match.replace('aria-describedby="email-hint email-error"',`value="${escapeHtml(submitted.email||"")}" aria-describedby="email-hint email-error"`));
 html=html.replace(/<textarea id="about-you" name="about_you" rows="6" maxlength="2000" aria-describedby="about-you-hint about-you-error"([^>]*)><\/textarea>/,(m,attrs)=>`<textarea id="about-you" name="about_you" rows="6" maxlength="2000" aria-describedby="about-you-hint about-you-error"${attrs}>${escapeHtml(submitted.aboutYou||"")}</textarea>`);
 const escapeForRegex=value=>value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
 (submitted.interests||[]).forEach(value=>{html=html.replace(new RegExp(`(<input type="checkbox" name="interests" value="${escapeForRegex(value)}")`),"$1 checked");});
 (submitted.accessibilityPerspectives||[]).forEach(value=>{html=html.replace(new RegExp(`(<input type="checkbox" name="accessibility_perspectives" value="${escapeForRegex(value)}")`),"$1 checked");});
 (submitted.participationPreferences||[]).forEach(value=>{html=html.replace(new RegExp(`(<input type="checkbox" name="participation_preferences" value="${escapeForRegex(value)}")`),"$1 checked");});
 if(submitted.directoryParticipation==="yes")html=html.replace('id="directory-participation-yes" name="directory_participation" type="radio" value="yes"','id="directory-participation-yes" name="directory_participation" type="radio" value="yes" checked');
 if(submitted.directoryParticipation==="no")html=html.replace('id="directory-participation-no" name="directory_participation" type="radio" value="no"','id="directory-participation-no" name="directory_participation" type="radio" value="no" checked');
 return html;
}
function renderRegistration(settings, errors = [], submitted = {}, verificationError = "") {
 let html = renderRegisterPageWithErrors(errors, submitted);
 html = html.replace('src="assets/community.js?v=20260907-directory"', 'src="/community/assets/community.js?v=6"').replace('href="assets/community.css?v=20260730-feature-001"', 'href="/community/assets/community.css?v=6"');
 if (!errors.length && !verificationError) html = html.replace("There is a problem - Join the Community", "Join the Community");
 html = html.replace(/href="(\.\.\/[^"#]+|index\.html)"/g, (m, href) => `href="https://opendoordesign.org/${href === "index.html" ? "community/index.html" : href.slice(3)}"`);
 html = html.replace('action="https://community-api.opendoordesign.org/community/api/register"','action="/community/api/register"');
 if (submitted.privacyConsent) html = html.replace('id="privacy-agreement"','id="privacy-agreement" checked');
 if (settings?.siteKey) {
  html = html.replace('</head>', '<script src="/community/assets/registration-verification.js?v=6" defer></script><script src="https://challenges.cloudflare.com/turnstile/v0/api.js" defer></script></head>');
  html = html.replace('<!-- REGISTRATION_VERIFICATION -->', `<section aria-labelledby="verification-heading"><h2 id="verification-heading" tabindex="-1"${verificationError ? ' autofocus' : ''}>Security verification</h2>${verificationError ? `<p>${escapeHtml(verificationError)}</p>` : ''}<p>Security verification starts automatically. Its status is shown below. Complete the challenge if prompted. Verification is checked again when you submit. If verification is unavailable or you cannot complete it, contact <a href="mailto:Info@OpenDoorDesign.org">Info@OpenDoorDesign.org</a> for assistance.</p><p id="verification-status" role="status" aria-atomic="true" tabindex="-1">Security verification is starting.</p><div class="cf-turnstile" data-sitekey="${escapeHtml(settings.siteKey)}" data-action="community_registration" data-appearance="interaction-only" data-callback="oddVerificationSuccess" data-before-interactive-callback="oddVerificationAttention" data-after-interactive-callback="oddVerificationLeave" data-expired-callback="oddVerificationExpired" data-error-callback="oddVerificationError" data-timeout-callback="oddVerificationTimeout"></div><button type="button" id="verification-retry" hidden style="display:none">Retry security verification</button><noscript><p>JavaScript is required for security verification. Contact us for an alternative registration method.</p></noscript></section>`);
  const verificationSection = html.match(/<section aria-labelledby="verification-heading">[\s\S]*?<\/section>/)?.[0];
  if (verificationSection) html = html.replace(verificationSection, "").replace("<h2>Contact information</h2>", verificationSection + "<h2>Contact information</h2>");
 }
 return html;
}
module.exports={renderRegisterPageWithErrors,renderRegistration};

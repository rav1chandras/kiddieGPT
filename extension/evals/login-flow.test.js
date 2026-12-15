const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../sidepanel.js'), 'utf8');
const nodes = new Map();
function node(selector) {
  if (!nodes.has(selector)) nodes.set(selector, {
    value: selector === '#kg-gate-email' ? 'student@gmail.com' : '',
    disabled: false, listeners: {}, classList: { add() {}, remove() {} },
    addEventListener(type, callback) { this.listeners[type] = callback; },
    querySelector: node, focus() { this.focused = true; }
  });
  return nodes.get(selector);
}
let html = '';
const signupEmails = [];
const gate = { querySelector: node, classList: { add() {}, remove() {} },
  set innerHTML(value) { html = value; nodes.clear(); }, get innerHTML() { return html; } };
const box = {
  setTimeout, clearTimeout, AbortController, Date, URL,
  otpState: { step: 'email' }, authConfig: {}, gateMethod: 'code',
  PORTAL_EMAIL_KEY: 'email', portalBaseUrl: () => 'https://example.test',
  fetch: async () => ({ ok: true, json: async () => ({ ok: true }) }),
  storageSet: () => new Promise(() => {}), // A stalled storage callback must not hold the screen.
  storageGet: async () => ({}), ensureGateStyles() {}, portalGateEl: () => gate,
  escapeHtml: String, isReviewEmail: () => false, startResendCountdown() {},
  dismissGateToHome() {}, friendlyError: String, reportIssue() {},
  openSignupTab(email) { signupEmails.push(email); },
  PortalError: class extends Error { constructor(code, status) { super(code); this.code = code; this.status = status; } }
};
vm.createContext(box);
vm.runInContext(source.slice(source.indexOf('async function requestOtp('), source.indexOf('async function verifyOtp(')), box);
vm.runInContext(source.slice(source.indexOf('function otpVerificationMessage('), source.indexOf('async function portalSignOut(')), box);
vm.runInContext(source.slice(source.indexOf('function renderPortalGate('), source.indexOf('function renderPortalState(')), box);
(async () => {
  box.renderPortalGate('login', '');
  assert.match(html, /Email me a code/);
  await node('#kg-gate-form').listeners.submit({ preventDefault() {} });
  assert.equal(box.otpState.step, 'code');
  assert.match(html, /Enter your code/);
  assert.match(html, /id="kg-gate-code"/);
  assert.match(html, /Verify code/);
  assert.equal(node('#kg-gate-code').focused, true);
  for (const [code, status, message] of [
    ['otp_mismatch', 400, /newest extension sign-in code/],
    ['otp_expired', 400, /expired or was already used/],
    ['otp_attempts_exhausted', 400, /Too many attempts/],
    ['rate_limit', 429, /^Too many attempts\. Try again in 5 minutes\.$/],
    ['server_unavailable', 503, /Check your connection/]
  ]) {
    box.verifyOtp = async () => { throw new box.PortalError(code, status); };
    await node('#kg-gate-form').listeners.submit({ preventDefault() {} });
    assert.match(node('#kg-gate-status').textContent, message);
  }
  assert.match(box.otpVerificationMessage({ code: 'otp_mismatch' }, { recovery: true }), /Parent Lock reset code/);
  assert.match(box.otpVerificationMessage({ code: 'otp_mismatch' }, { reviewCode: true }), /test code shown above/);
  node('#kg-gate-changeemail').listeners.click();
  assert.equal(box.otpState.step, 'email');
  assert.match(html, /Email me a code/);

  box.portalBaseUrl = () => 'http://localhost:8080';
  box.fetch = async () => ({ ok: true, json: async () => ({ ok: true, mode: 'mock' }) });
  await node('#kg-gate-form').listeners.submit({ preventDefault() {} });
  assert.match(html, /extension sign-in code<\/b> in Docker logs/);
  node('#kg-gate-changeemail').listeners.click();

  box.fetch = async () => ({ ok: false, status: 404, json: async () => { throw new SyntaxError('Not JSON'); } });
  await node('#kg-gate-form').listeners.submit({ preventDefault() {} });
  assert.deepEqual(signupEmails, []);
  assert.equal(box.otpState.step, 'email');
  assert.match(node('#kg-gate-status').textContent, /otp_route_unavailable/);

  box.fetch = async () => ({ ok: false, status: 404, json: async () => ({ ok: false, error: 'no_account' }) });
  await node('#kg-gate-form').listeners.submit({ preventDefault() {} });
  assert.deepEqual(signupEmails, ['student@gmail.com']);
  console.log('Login flow passed: code entry, change email, and missing route vs. missing account.');
})().catch(error => { console.error(error); process.exitCode = 1; });

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../sidepanel.js'), 'utf8');
const box = {
  AbortSignal, portalToken: 'session', OTP_TEST_TOKEN: 'test', currentView: 'settings',
  PORTAL_TOKEN_KEY: 'token',
  PORTAL_EMAIL_KEY: 'email', PORTAL_CHILD_KEY: 'child',
  portalSession: { entitled: false }, mathBackgroundPaused: false,
  storageGet: async () => ({ email: 'parent@example.test', child: '1' }),
  normalizeChildren: list => list || [], pickChildId: () => '1',
  persistDefaultChild: async () => {}, switchLearningOwner: async () => {},
  renderPlanBanner() {}, renderChildSelect() {}, renderAuthButton() {},
  showPanel(view) { box.currentView = view; },
  storageRemove: async () => {},
  scheduleActivitySync() { box.progressRetry = true; },
  hidePortalGate() { box.closed = true; }
};
vm.createContext(box);
function useSection(from, to) {
  vm.runInContext(source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from))), box);
}
useSection('async function refreshEntitlement()', 'async function getUsageLimits()');
useSection('function hasSettingsAccess(', 'function showPanel(');
useSection('async function portalSignOut()', 'function normalizeChildren(');
useSection('async function saveSettingsForm()', 'async function clearOpenAISettings(');
useSection('async function onVoiceSelectChange(', 'let starsTotal');
useSection('function setPreferenceTab(', 'const SOURCE_BLURBS');
(async () => {
  let requests = 0;
  box.portalFetch = async () => { requests++; return { active: true, childAccessAllowed: true }; };
  await Promise.all([box.syncOpenPanelAccess(), box.syncOpenPanelAccess()]);
  assert.equal(requests, 1, 'Concurrent refreshes are deduplicated');
  assert.equal(box.closed, true, 'Enrollment dismisses the gate');
  assert.equal(box.portalSession.entitled, true);
  assert.equal(box.progressRetry, true, 'Restored access flushes pending progress');
  box.portalFetch = async () => { throw new Error('Offline'); };
  await box.syncOpenPanelAccess();
  assert.equal(box.portalSession.entitled, true, 'Offline is not expiration');
  assert.equal(box.currentView, 'settings', 'A transient outage keeps Settings open');
  assert.equal(vm.runInContext('entitlementCheckFailed', box), true);
  box.portalFetch = async () => ({ active: false, childAccessAllowed: false, status: 'expired' });
  await box.syncOpenPanelAccess();
  assert.equal(box.portalSession.entitled, false);
  assert.equal(box.mathBackgroundPaused, true);
  assert.equal(box.currentView, 'dashboard', 'An expired plan closes Settings');

  box.portalSession = { entitled: true };
  box.currentView = 'settings';
  let finishSettingsRead;
  box.document = { getElementById: () => null };
  box.getSettings = () => new Promise(resolve => { finishSettingsRead = resolve; });
  let saves = 0;
  box.saveSettings = () => { saves++; };
  const pendingSave = box.saveSettingsForm();
  await box.portalSignOut();
  assert.equal(box.currentView, 'dashboard', 'Signing out closes Settings');
  finishSettingsRead({ explanationStyle: 'Simple' });
  await pendingSave;
  await box.saveSettingsForm();
  await box.onVoiceSelectChange({});
  box.setPreferenceTab({});
  assert.equal(saves, 0, 'Neither queued nor new Settings writes run after sign-out');
  console.log('Access refresh passed: enrollment, offline, expiration, and Settings lockout on sign-out.');
})().catch(error => { console.error(error); process.exitCode = 1; });

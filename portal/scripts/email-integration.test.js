const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

test("real routes queue signup, billing, goals, security and deletion notices without sending", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kg-email-test-"));
  Object.assign(process.env, { DB_DRIVER: "file", DATA_DIR: dir, DATA_PATH: path.join(dir, "state.json"), ADMIN_EMAIL: "admin@gmail.com", ADMIN_PASSWORD: "test-password", STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", POSTMARK_SERVER_TOKEN: "", SMTP_HOST: "", AUTOPILOT_ENABLED: "false", ACTIVITY_LOG: "off" });
  const { app, initPersistence, drainEmailOutbox, runLifecycleSweep } = require("../lib/app");
  await initPersistence();
  const server = app.listen(0);
  await new Promise(resolve => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const state = () => JSON.parse(fs.readFileSync(process.env.DATA_PATH, "utf8"));
  const mail = key => (state().emailOutbox || []).filter(e => e.key === key);
  const call = async (url, body, token, method = "POST", status = 200) => {
    const res = await fetch(base + url, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(method !== "GET" ? { body: JSON.stringify(body) } : {}) });
    const data = await res.json();
    assert.equal(res.status, status, JSON.stringify(data));
    return data;
  };
  const code = () => state().emailLogs[0].preview.match(/\b\d{6}\b/)[0];
  try {
    const signup = await call("/api/auth/signup", { email: "integration@gmail.com", name: "Integration Parent", password: "test-password" });
    assert.equal(signup.deliveryMode, "mock");
    assert.match(signup.message, /No email was sent/);
    const resend = await call("/api/auth/resend-otp", { email: "integration@gmail.com" });
    assert.equal(resend.deliveryMode, "mock");
    assert.match(resend.message, /No email was sent/);
    let { token } = await call("/api/auth/verify-otp", { email: "integration@gmail.com", otp: code() });
    const family = state().families.find(f => f.email === "integration@gmail.com");
    assert.equal(mail("welcome").length, 1);
    assert.equal(mail("consent_receipt").length, 0);
    assert.equal(family.parentalConsent?.acceptedAt, undefined);
    assert.equal(family.parentalConsentPending, true);
    const readFamily = () => state().families.find(f => f.id === family.id);
    const beforeConsent = await call("/api/auth/me", undefined, token, "GET");
    assert.equal(beforeConsent.family.parentalConsent.status, "pending");
    await call("/api/parent/family/profile", { children: [{ studentName: "Alex", grade: 5 }] }, token, "PUT", 403);
    await call("/api/parent/consent", { accepted: false }, token, "POST", 400);
    await call("/api/parent/consent", {}, token, "POST", 400);
    assert.equal(readFamily().parentalConsent?.acceptedAt, undefined);
    await call("/api/parent/consent", { accepted: true }, token);
    const acceptedConsent = readFamily().parentalConsent;
    assert.ok(acceptedConsent.acceptedAt);
    assert.equal(acceptedConsent.policyVersion, "v2");
    assert.equal(readFamily().parentalConsentPending, false);
    await call("/api/parent/family/profile", { children: [{ studentName: "Alex", grade: 5 }] }, token, "PUT");
    await call("/api/parent/consent", { accepted: true }, token);
    assert.deepEqual(readFamily().parentalConsent, acceptedConsent, "Repeated acceptance preserves original evidence");
    await call("/api/auth/login", { email: "integration@gmail.com", password: "test-password", role: "parent" });
    assert.deepEqual(readFamily().parentalConsent, acceptedConsent, "Login preserves existing consent");
    assert.equal(mail("consent_receipt").length, 1);
    assert.equal(readFamily().parentalConsentPending, false);
    const invoice = { id: "in_test", object: "invoice", metadata: { familyId: family.id }, amount_paid: 1900, currency: "usd", created: 1780000000, period_end: 1810000000 };
    for (const type of ["invoice.paid", "invoice.payment_succeeded"]) await call("/api/stripe/webhook", { id: `evt_${type}`, type, data: { object: invoice } });
    assert.equal(mail("payment_receipt").length, 1);
    assert.match(mail("payment_receipt")[0].message, /19\.00/);
    assert.equal(mail("op_new_paid").length, 1);
    const scheduleDb = state();
    const scheduledFamily = scheduleDb.families.find(f => f.id === family.id);
    scheduledFamily.createdAt = new Date(Date.now() - 40 * 86400000).toISOString();
    scheduledFamily.currentPeriodEnd = new Date(Date.now() + 2 * 86400000).toISOString();
    scheduledFamily.subscriptionStatus = "active";
    scheduledFamily.children = [];
    fs.writeFileSync(process.env.DATA_PATH, JSON.stringify(scheduleDb));
    await runLifecycleSweep("test");
    assert.equal(mail("renewal_reminder").length, 1);
    assert.equal(mail("low_usage").length, 0, "Promotional messages require recorded consent");
    assert.equal(mail("weekly_summary").length, 1);
    assert.doesNotMatch(mail("weekly_summary")[0].message, /Reviewed and practiced across the week/);
    await runLifecycleSweep("test");
    assert.equal(mail("renewal_reminder").length, 1);
    assert.equal(mail("weekly_summary").length, 1);
    const preferences = await call("/api/account/email-preferences", undefined, token, "GET");
    assert.deepEqual(preferences.preferences, { weeklySummary: true, productEmails: false });
    await call("/api/account/email-preferences", { weeklySummary: true, productEmails: true }, token, "PUT");
    assert.ok(readFamily().marketingConsent.acceptedAt);
    await runLifecycleSweep("test");
    assert.equal(mail("low_usage").length, 1, "Product emails only queue after explicit opt-in");
    await call("/api/account/email-preferences", { weeklySummary: false, productEmails: false }, token, "PUT");
    assert.ok(readFamily().marketingConsent.revokedAt);
    assert.deepEqual((await call("/api/account/email-preferences", undefined, token, "GET")).preferences,
      { weeklySummary: false, productEmails: false });
    const profile = { children: [{ id: "c1", studentName: "Alex", grade: 5, learningGoals: [{ goal: "Practice", reward: "Game", completed: true }] }] };
    const savedProfile = await call("/api/parent/family/profile", profile, token, "PUT");
    profile.children[0].id = savedProfile.family.children[0].id;
    await call("/api/parent/family/profile", profile, token, "PUT");
    assert.equal(mail("goal_completed").length, 1);
    await call("/api/support/message", { message: "Please help with my plan", category: "Billing" }, token);
    assert.equal(mail("support_received").length, 1);
    assert.match(mail("support_received")[0].message, /Reference:/);
    const admin = await call("/api/auth/login", { email: "admin@gmail.com", password: "test-password", role: "admin" });
    const originalFetch = global.fetch;
    const previousEmailEnv = {
      token: process.env.POSTMARK_SERVER_TOKEN,
      from: process.env.POSTMARK_FROM_EMAIL,
      replyTo: process.env.SUPPORT_REPLY_TO_EMAIL
    };
    let sentSupport;
    process.env.POSTMARK_SERVER_TOKEN = "postmark-test-token";
    process.env.POSTMARK_FROM_EMAIL = "support@kiddiegpt.com";
    process.env.SUPPORT_REPLY_TO_EMAIL = "replies@kiddiegpt.com";
    global.fetch = (url, options) => {
      if (String(url) === "https://api.postmarkapp.com/email") {
        sentSupport = JSON.parse(options.body);
        return Promise.resolve(new Response(JSON.stringify({ MessageID: "pm-test" }), { status: 200 }));
      }
      return originalFetch(url, options);
    };
    try {
      const reply = await call(`/api/admin/support/${state().supportMessages[0].id}/reply`, { message: "We can help." }, admin.token);
      assert.equal(reply.delivered, true);
      assert.equal(sentSupport.ReplyTo, "replies@kiddiegpt.com");
      assert.equal(sentSupport.MessageStream, "outbound");
    } finally {
      global.fetch = originalFetch;
      process.env.POSTMARK_SERVER_TOKEN = previousEmailEnv.token;
      process.env.POSTMARK_FROM_EMAIL = previousEmailEnv.from;
      if (previousEmailEnv.replyTo === undefined) delete process.env.SUPPORT_REPLY_TO_EMAIL;
      else process.env.SUPPORT_REPLY_TO_EMAIL = previousEmailEnv.replyTo;
    }
    const actionInvoice = { ...invoice, id: "in_verify", hosted_invoice_url: "https://invoice.stripe.com/test" };
    for (const id of ["evt_action_1", "evt_action_2"]) await call("/api/stripe/webhook", { id, type: "invoice.payment_action_required", data: { object: actionInvoice } });
    assert.equal(mail("payment_verification").length, 1);
    await call("/api/stripe/webhook", { id: "evt_failed", type: "invoice.payment_failed", data: { object: { ...actionInvoice, amount_paid: 0 } } });
    await call("/api/stripe/webhook", { id: "evt_recovered", type: "invoice.paid", data: { object: actionInvoice } });
    assert.equal(mail("access_restored").length, 1);
    ({ token } = await call("/api/account/change-password", { currentPassword: "test-password", newPassword: "test-password-new" }, token));
    assert.equal(mail("password_changed").length, 1);
    await call("/api/account/request-email-change", { newEmail: "integration.new@gmail.com" }, token);
    ({ token } = await call("/api/account/confirm-email-change", { newEmail: "integration.new@gmail.com", otp: code() }, token));
    assert.equal(mail("email_changed")[0].to, "integration@gmail.com");
    await call(`/api/admin/users/${family.id}/subscription-toggle`, { action: "start" }, admin.token);
    assert.equal(mail("access_granted").length, 1);
    await call(`/api/admin/users/${family.id}/subscription-toggle`, { action: "end" }, admin.token);
    assert.equal(mail("subscription_ended").length, 1);
    const dispute = { id: "dp_test", object: "dispute", payment_intent: readFamily().stripePaymentId,
      charge: "ch_test", status: "needs_response", amount: 1900, currency: "usd" };
    await call("/api/stripe/webhook", { id: "evt_dispute_1", type: "charge.dispute.created", data: { object: dispute } });
    await call("/api/stripe/webhook", { id: "evt_dispute_2", type: "charge.dispute.updated", data: { object: { ...dispute, status: "under_review" } } });
    assert.equal(mail("payment_dispute_notice").length, 1);
    assert.equal(mail("op_dispute").length, 2);
    await call("/api/account/delete-request", {}, token);
    assert.equal(mail("deletion_requested").length, 1);
    await call(`/api/admin/users/${family.id}/anonymize`, {}, admin.token);
    assert.equal(mail("deletion_completed")[0].to, "integration.new@gmail.com");
    assert.equal(mail("deletion_requested").length, 0);
    await drainEmailOutbox();
    assert.equal(mail("deletion_completed")[0].state, "pending");
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const path = require("node:path");
const { randomBytes, randomUUID } = require("node:crypto");
const { Pool } = require("pg");
const { acquireBillingLock } = require("../lib/billing-lock");

// Opt-in: point only at a disposable database, never the application's database.
test("Postgres advisory locks and two server instances preserve upgrade/refund state", { skip: !process.env.BILLING_TEST_DATABASE_URL }, async () => {
  const url = process.env.BILLING_TEST_DATABASE_URL;
  if (!/localhost|127\.0\.0\.1/.test(url)) throw Error("Use a disposable local database.");
  const pool = new Pool({ connectionString: url });
  const children = [];
  const authTokenSecret = randomBytes(32).toString("hex");
  try {
    const release = await acquireBillingLock(pool, "pg-test");
    const other = await pool.connect();
    const locked = await other.query("SELECT pg_try_advisory_lock(hashtext($1)) AS locked", ["billing:pg-test"]);
    assert.equal(locked.rows[0].locked, false);
    other.release(); await release();
    const start = async () => {
      const script = `const a=require(${JSON.stringify(path.resolve(__dirname, "../lib/app"))}); const {persistBeforeResponse}=require(${JSON.stringify(path.resolve(__dirname, "../lib/response-persistence"))}); a.initPersistence().then(()=>{const h=require(${JSON.stringify(require.resolve("express"))})();h.use(persistBeforeResponse({flush:a.flushPending,drain:a.drainEmailOutbox}));h.use(a.app);const s=h.listen(0,()=>process.send({port:s.address().port}));process.on('message',()=>s.close(()=>process.exit(0)));}).catch(e=>{console.error(e);process.exit(1)});`;
      const child = spawn(process.execPath, ["-e", script], { env: { ...process.env, DB_DRIVER: "postgres", DATABASE_URL: url, POSTGRES_URL: url, AUTH_TOKEN_SECRET: authTokenSecret, REQUIRE_AUTH: "true", ADMIN_EMAIL: "admin@gmail.com", ADMIN_PASSWORD: "test-password", STRIPE_SECRET_KEY: "", STRIPE_WEBHOOK_SECRET: "", POSTMARK_SERVER_TOKEN: "", SMTP_HOST: "", AUTOPILOT_ENABLED: "false" }, stdio: ["ignore", "pipe", "pipe", "ipc"] });
      children.push(child);
      const [msg] = await once(child, "message");
      return `http://127.0.0.1:${msg.port}`;
    };
    const first = await start(), second = await start();
    const call = async (base, route, body, token) => {
      const response = await fetch(base + route, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });
      return { status: response.status, data: await response.json() };
    };
    const email = `postgres.billing.${Date.now()}@gmail.com`;
    let result = await call(first, "/api/auth/signup", { email, name: "PG Parent", password: "test-password", parentalConsent: true });
    assert.equal(result.status, 200);
    const data = async () => (await pool.query("SELECT data FROM app_state WHERE id=1")).rows[0].data;
    assert.equal((await data()).emailOtps.filter(item => item.email === email && item.purpose === "signup").length, 1, "Signup OTP must be persisted before the response completes");
    const code = (await data()).emailLogs[0].preview.match(/\b\d{6}\b/)[0];
    const verified = await call(first, "/api/auth/verify-otp", { email, otp: code });
    assert.equal(verified.status, 200, JSON.stringify(verified.data));
    const token = verified.data.token;
    const adminLogin = await call(first, "/api/auth/login", { email: "admin@gmail.com", password: "test-password", role: "admin" });
    assert.equal(adminLogin.status, 200);
    const signedUp = (await data()).families.find(f => f.email === email);
    const manual = await call(first, `/api/admin/users/${signedUp.id}/subscription-toggle`, { action: "start" }, adminLogin.data.token);
    assert.equal(manual.status, 200, JSON.stringify(manual.data));
    const crossInstance = await fetch(second + "/api/entitlements/me", { headers: { Authorization: "Bearer " + token } });
    assert.equal(crossInstance.status, 200);
    const crossInstanceEntitlement = await crossInstance.json();
    assert.equal(crossInstanceEntitlement.active, true, "The second server must read the admin grant from Postgres");
    assert.equal(crossInstanceEntitlement.status, "active");
    assert.equal(crossInstanceEntitlement.manualAccess, true);
    assert.equal((await call(first, "/api/parent/consent", { accepted: true }, token)).status, 200);
    const profile = await fetch(first + "/api/parent/family/profile", {
      method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ children: [{ studentName: "Ava" }] })
    });
    assert.equal(profile.status, 200);
    const childId = (await profile.json()).family.children[0].id;
    const day = new Date().toISOString().slice(0, 10);
    const uploads = await Promise.all([first, second].map((base, index) => call(base, "/api/progress", {
      childId, date: day, deviceId: randomUUID(), bucket: { mathSolved: index + 1 }
    }, token)));
    assert.deepEqual(uploads.map(upload => upload.status), [200, 200]);
    assert.equal((await data()).studentProgress.find(row => row.childId === childId).bucket.mathSolved, 3,
      "concurrent progress uploads on separate servers must both contribute");
    const pin = "654321";
    assert.equal((await call(first, "/api/parent/lock", { action: "setup", childId, pin, parentPassword: "test-password" }, token)).status, 200);
    const unlocked = await call(first, "/api/parent/lock", { action: "unlock-settings", childId, pin }, token);
    assert.equal(unlocked.status, 200);
    const changes = {
      action: "save-settings", childId, enabled: false, grant: unlocked.data.grant,
      permissions: { activeTab: true, screenshot: false, localFile: true, phoneScan: false }
    };
    const settingsSaves = await Promise.all([first, second].map(base => call(base, "/api/parent/lock", changes, token)));
    assert.deepEqual(settingsSaves.map(save => save.status).sort(), [200, 409], "an edit grant can only be spent once across instances");
    const savedControls = (await data()).families.find(f => f.email === email).children[0];
    assert.equal(savedControls.answerLockEnabled, false);
    assert.deepEqual(savedControls.sourcePermissions, changes.permissions);
    const db = await data();
    const f = db.families.find(f => f.email === email);
    Object.assign(f, { subscriptionStatus: "active", paymentStatus: "paid", plan: "Family Monthly", stripeSubscriptionId: "sub_mock_pg", stripePaymentId: "pi_mock_pg", lastPaymentAt: new Date(Date.now()-5*86400000).toISOString(), lastPaymentAmountCents: 1900, currentPeriodEnd: new Date(Date.now()+20*86400000).toISOString() });
    db.pricing.yearly.stripePriceId = "price_year";
    await pool.query("UPDATE app_state SET data=$1::jsonb WHERE id=1", [JSON.stringify(db)]);
    const results = await Promise.all([call(first, "/api/stripe/upgrade-yearly", {}, token), call(second, "/api/stripe/upgrade-yearly", {}, token)]);
    assert.equal(results.filter(r => r.status === 200).length, 1, JSON.stringify(results));
    assert.equal(results.filter(r => r.status === 409).length, 1);
    assert.equal((await data()).families.find(x => x.id === f.id).plan, "Family Yearly");
    result = await call(second, "/api/stripe/request-cancellation", {}, token);
    assert.equal(result.status, 200, JSON.stringify(result));
    assert.equal(result.data.refunded, true);
    const restored = (await data()).families.find(x => x.id === f.id);
    assert.equal(restored.stripeSubscriptionId, "sub_mock_pg");
    assert.equal(restored.subscriptionStatus, "cancel_scheduled");
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM billing_operations WHERE data->>'state'='completed' AND data->>'familyId'=$1", [f.id])).rows[0].n, 2);
    const setControls = () => fetch(second + "/api/account/controls", {
      method: "PUT", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ requireSteps: false })
    });
    await pool.query("CREATE FUNCTION test_reject_state_write() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic write failure'; END $$");
    try {
      await pool.query("CREATE TRIGGER test_reject_state_write BEFORE UPDATE ON app_state FOR EACH ROW EXECUTE FUNCTION test_reject_state_write()");
      const failed = await setControls();
      assert.equal(failed.status, 503);
      assert.equal((await failed.json()).ok, undefined);
      assert.notEqual((await data()).families.find(x => x.id === f.id).controls?.requireSteps, false);
    } finally {
      await pool.query("DROP TRIGGER IF EXISTS test_reject_state_write ON app_state");
      await pool.query("DROP FUNCTION test_reject_state_write()");
    }
    assert.equal((await setControls()).status, 200, "A later request can persist without restarting the server");
  } finally {
    for (const child of children) { child.send("stop"); await once(child, "exit"); }
    await pool.end();
  }
});

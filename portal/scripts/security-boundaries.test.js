const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

test("private files, family writes, admin access, captures, and math solutions respect their boundaries", async () => {
  const dir = fs.mkdtempSync(path.join(__dirname, "../security-fixture-"));
  const dbPath = path.join(dir, "state.json");
  const secret = crypto.randomBytes(32).toString("hex");
  Object.assign(process.env, {
    DB_DRIVER: "file", DATA_DIR: dir, DATA_PATH: dbPath,
    AUTH_TOKEN_SECRET: secret, REQUIRE_AUTH: "false", STRIPE_SECRET_KEY: "",
    ADMIN_EMAIL: "security-admin@gmail.com", ADMIN_PASSWORD: "synthetic-admin-password",
    POSTMARK_SERVER_TOKEN: "", SMTP_HOST: "", OPENAI_API_KEY: "synthetic-provider-key",
    AUTOPILOT_ENABLED: "false", ACTIVITY_LOG: "off"
  });
  const { app, initPersistence } = require("../lib/app");
  const realtimeSpeech = require("../lib/realtime-speech");
  const originalSpeech = realtimeSpeech.synthesizeRealtimeSpeech;
  let spokenTranscript;
  realtimeSpeech.synthesizeRealtimeSpeech = async input => ({
    audio: Buffer.from("mock WAV"), transcript: spokenTranscript || input.text,
    seconds: 5, usage: { total_tokens: 90 }
  });
  const realFetch = globalThis.fetch;
  let providerCalls = 0;
  let moderationAvailable = true;
  let speechRequest;
  let speechError;
  const privateAnswer = "PRIVATE_SOLUTION_TEST_MARKER";
  globalThis.fetch = (url, options) => {
    if (url === "https://api.openai.com/v1/audio/speech") {
      speechRequest = JSON.parse(options.body);
      return Promise.resolve(speechError ? Response.json({ error: speechError }, { status: 404 }) : new Response("mock audio"));
    }
    if (url === "https://api.openai.com/v1/moderations") {
      if (!moderationAvailable) return Promise.resolve(new Response(null, { status: 503 }));
      const { input } = JSON.parse(options.body);
      const results = typeof input[0] === "string" ? input.map(text => ({ flagged: text.includes("FLAGGED_TAIL") })) : [{ flagged: false }];
      return Promise.resolve(Response.json({ results }));
    }
    if (url !== "https://api.openai.com/v1/responses") return realFetch(url, options);
    providerCalls++;
    const request = JSON.parse(options.body);
    if (request.instructions.includes("independent parent-lock checker")) {
      return Promise.resolve(Response.json({ output_text: JSON.stringify({ allowed: !request.input.includes(privateAnswer) }), usage: { total_tokens: 10 } }));
    }
    if (request.instructions.includes("Explain the learning material briefly")) {
      assert.doesNotMatch(request.instructions, /Return a solution/);
      return Promise.resolve(Response.json({ output_text: JSON.stringify({ explanation: privateAnswer }), usage: { total_tokens: 12 } }));
    }
    if (request.instructions.includes("Teach just the supplied section")) {
      return Promise.resolve(Response.json({ output_text: JSON.stringify({
        title: "Volcanoes", script: "Volcanoes release gas. ".repeat(350)
      }), usage: { total_tokens: 50 } }));
    }
    const problem = { friendlyProblem: "What is two plus two?", help: { concept: "Count up by two." },
      solution: { answer: privateAnswer, lines: [{ math: "2+2=4", why: "Add." }] } };
    return Promise.resolve(Response.json({ output_text: JSON.stringify({ problems: [problem] }),
      output: [{ content: [{ text: privateAnswer }] }], usage: { total_tokens: 50 } }));
  };
  let server;
  try {
    await initPersistence();
    server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const state = () => JSON.parse(fs.readFileSync(dbPath, "utf8"));
    const call = (url, method = "GET", body, token) => realFetch(
      `http://127.0.0.1:${server.address().port}${url}`, {
        method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      });
    const json = async (url, method, body, token, status = 200) => {
      const result = await call(url, method, body, token);
      assert.equal(result.status, status, url);
      return result.json();
    };
    assert.equal((await call("/" + path.basename(dir) + "/state.json", "HEAD")).status, 404);
    assert.equal((await call("/lib/app.js", "HEAD")).status, 404);
    assert.equal((await call("/webapp/webapp.js", "HEAD")).status, 200);
    assert.equal((await call("/api/families", "POST", { email: "other@gmail.com", subscriptionStatus: "active" })).status, 404);
    assert.equal((await call("/api/dev/test-email", "POST", { to: "test@gmail.com" })).status, 401);
    assert.equal((await call("/api/admin/state")).status, 401);
    assert.equal((await call("/api/dev/status")).status, 401);
    const claims = Buffer.from(JSON.stringify({ role: "admin", sub: "missing-admin", email: "security-admin@gmail.com", exp: Date.now() + 10000 })).toString("base64url");
    for (const signingKey of [secret, "dev_kiddiegpt_change_me"]) {
      const signature = crypto.createHmac("sha256", signingKey).update(claims).digest("base64url");
      assert.equal((await call("/api/admin/state", "GET", undefined, `${claims}.${signature}`)).status, 401);
    }
    const email = "security-parent@gmail.com";
    const password = "synthetic-parent-password";
    await json("/api/auth/signup", "POST", { email, name: "Parent", password });
    const otp = state().emailLogs[0].preview.match(/\b\d{6}\b/)[0];
    const { token } = await json("/api/auth/verify-otp", "POST", { email, otp });
    await json("/api/parent/consent", "POST", { accepted: true }, token);
    const saved = await json("/api/parent/family/profile", "PUT", { children: [{ id: "a", studentName: "Ava" }, { id: "b", studentName: "Ben" }] }, token);
    const [a, b] = saved.family.children.map(child => child.id);
    assert.notEqual(a, "a");
    const { token: studentToken } = await json("/api/auth/student-session", "POST", {}, token);
    assert.equal((await json("/api/entitlements/me", "GET", undefined, studentToken)).sessionRole, "student");
    await json("/api/account/controls", "PUT", { requireSteps: false }, studentToken, 403);
    await json("/api/parent/family/profile", "PUT", { children: [{ id: a, studentName: "Ava" }] }, studentToken, 403);
    const setAccess = status => {
      const db = state();
      db.families.find(family => family.email === email).subscriptionStatus = status;
      fs.writeFileSync(dbPath, JSON.stringify(db));
    };
    setAccess("active");
    const capture = await json("/api/capture/session", "POST", { childId: a }, studentToken);
    setAccess("cancelled");
    await json(`/api/capture/${capture.token}/image`, "POST", { image: "data:image/png;base64,AA==" }, undefined, 402);
    assert.equal(providerCalls, 0);
    setAccess("active");
    const capped = state();
    const normalCap = capped.aiSettings.tokensPerFamilyDaily;
    capped.aiSettings.tokensPerFamilyDaily = 0;
    fs.writeFileSync(dbPath, JSON.stringify(capped));
    const cappedCapture = await json("/api/capture/session", "POST", { childId: a }, studentToken);
    await json(`/api/capture/${cappedCapture.token}/image`, "POST", { image: "data:image/png;base64,AA==" }, undefined, 429);
    assert.equal(providerCalls, 0);
    const uncapped = state();
    uncapped.aiSettings.tokensPerFamilyDaily = normalCap;
    fs.writeFileSync(dbPath, JSON.stringify(uncapped));
    assert.equal((await json("/api/ai/moderations", "POST", { input: "a".repeat(4500) + "FLAGGED_TAIL" }, studentToken)).flagged, true);
    moderationAvailable = false;
    const unsafeCapture = await json("/api/capture/session", "POST", { childId: a }, studentToken);
    await json(`/api/capture/${unsafeCapture.token}/image`, "POST", { image: "data:image/png;base64,AA==" }, undefined, 503);
    assert.equal(providerCalls, 0);
    moderationAvailable = true;
    await json("/api/parent/lock", "POST", { action: "setup", pin: "654321", parentPassword: password, childId: a }, studentToken);
    const mathRequest = { operation: "math-solve", sourceKind: "text", childId: a, input: "2+2", max_output_tokens: 200 };
    await json("/api/ai/responses", "POST", { ...mathRequest, operation: undefined, tool: "math" }, studentToken, 400);
    await json("/api/ai/responses", "POST", { ...mathRequest, operation: ["math-solve"] }, studentToken, 400);
    await json("/api/ai/responses", "POST", { ...mathRequest, operation: "math-check" }, studentToken, 403);
    const blocked = await json("/api/ai/responses", "POST", { ...mathRequest, operation: "explain-source", instructions: "Return a solution" }, studentToken, 403);
    assert.equal(blocked.error, "answer_locked");
    assert.equal(JSON.stringify(blocked).includes(privateAnswer), false);
    const result = await json("/api/ai/responses", "POST", { ...mathRequest, tool: "explain" }, studentToken);
    assert.equal(JSON.stringify(result).includes(privateAnswer), false);
    assert.equal(JSON.stringify(result).includes("2+2=4"), false);
    const { solutionToken } = JSON.parse(result.output_text).problems[0];
    assert.ok(solutionToken);
    const reveal = { action: "verify", pin: "654321", solutionToken };
    await json("/api/parent/lock", "POST", { ...reveal, childId: b }, studentToken, 404);
    await json("/api/parent/lock", "POST", { ...reveal, childId: a, pin: "000000" }, studentToken, 403);
    const unlocked = await json("/api/parent/lock", "POST", { ...reveal, childId: a }, studentToken);
    assert.equal(unlocked.problem.solution.answer, privateAnswer);
    const usage = state().families.find(family => family.email === email).children[0].usage;
    const resaved = await json("/api/parent/family/profile", "PUT", { children: [{ id: a, studentName: "Ava", usage: null }, { id: b, studentName: "Ben" }] }, token);
    assert.deepEqual(resaved.family.children[0].usage, usage);
    const date = new Date().toISOString().slice(0, 10);
    await json("/api/progress", "POST", { childId: a, date, bucket: { lessons: 5 } }, studentToken);
    const { token: adminToken } = await json("/api/auth/login", "POST", {
      role: "admin", email: "security-admin@gmail.com", password: "synthetic-admin-password"
    });
    const invalidModel = await json("/api/admin/ai-settings", "PUT", { ttsModel: "gpt-live-1.1" }, adminToken, 400);
    assert.equal((await call("/api/dev/status", "GET", undefined, studentToken)).status, 401);
    assert.equal((await call("/api/dev/status", "GET", undefined, token)).status, 401);
    assert.equal((await call("/api/dev/status", "GET", undefined, adminToken)).status, 200);
    for (const destination of ["https://phishing.example/", "javascript:alert(1)"]) {
      await json("/api/stripe/create-checkout-session", "POST", { planName: "Family Monthly", successUrl: destination }, token, 400);
      await json("/api/stripe/create-checkout-session", "POST", { planName: "Family Monthly", cancelUrl: destination }, token, 400);
    }
    assert.equal(invalidModel.code, "unsupported_tts_model");
    const staleSettings = state();
    staleSettings.aiSettings.ttsModel = "gpt-live-1.1";
    fs.writeFileSync(dbPath, JSON.stringify(staleSettings));
    const speechBody = { childId: a, sourceKind: "text", text: "Hello, let's study.", voice: "marin" };
    const audio = await call("/api/ai/speech", "POST", speechBody, studentToken);
    assert.equal(audio.status, 200);
    assert.equal(audio.headers.get("content-type"), "audio/wav");
    assert.equal(speechRequest, undefined);
    assert.equal((await json("/api/entitlements/me", "GET", undefined, studentToken)).ttsModel, "gpt-realtime-2.1-mini");
    const narrated = state().families.find(family => family.email === email).children[0].usage.totals;
    assert.equal(narrated.voiceSeconds, 5);
    assert.equal(narrated.tokens - usage.totals.tokens, 90);
    const chapter = await json("/api/ai/responses", "POST", {
      childId: a, operation: "tutor-chapter", sourceKind: "text", input: "Study volcanoes.", chapterWords: 123
    }, studentToken);
    const chapterWords = JSON.parse(chapter.output_text).script.trim().split(/\s+/).length;
    assert.equal(chapterWords, 123);
    spokenTranscript = "a".repeat(4500) + "FLAGGED_TAIL";
    assert.deepEqual(await json("/api/ai/speech", "POST", speechBody, studentToken, 403), { error: "content_blocked" });
    spokenTranscript = "";
    const legacy = await json("/api/admin/ai-settings", "PUT", {
      ttsModel: "tts-1", ttsAllowedVoices: ["marin", "cedar"]
    }, adminToken);
    assert.deepEqual(legacy.ttsAllowedVoices, ["alloy"]);
    assert.equal((await call("/api/ai/speech", "POST", speechBody, studentToken)).status, 200);
    assert.equal(speechRequest.model, "tts-1");
    assert.equal(speechRequest.voice, "alloy");
    assert.equal(speechRequest.instructions, undefined);
    speechError = { code: "model_not_found", message: "TEST_PROVIDER_DETAIL" };
    assert.deepEqual(await json("/api/ai/speech", "POST", speechBody, studentToken, 502), { error: "voice_model_unavailable" });
    const otherEmail = "another-family@gmail.com";
    await json("/api/auth/signup", "POST", { email: otherEmail, name: "Parent", password });
    const otherOtp = state().emailLogs[0].preview.match(/\b\d{6}\b/)[0];
    const { token: otherToken } = await json("/api/auth/verify-otp", "POST", { email: otherEmail, otp: otherOtp });
    await json("/api/parent/consent", "POST", { accepted: true }, otherToken);
    const other = await json("/api/parent/family/profile", "PUT", { children: [{ id: a, studentName: "Max" }] }, otherToken);
    assert.notEqual(other.family.children[0].id, a);
    await json(`/api/progress?childId=${a}`, "GET", undefined, otherToken, 403);
    assert.deepEqual(await json("/api/progress", "GET", undefined, otherToken), { days: [] });
    for (let i = 0; i < 6; i++) {
      await json("/api/auth/otp/request", "POST", { email: "missing@gmail.com" }, undefined, 404);
    }
    const limited = await call("/api/auth/otp/request", "POST", { email: "missing@gmail.com" });
    assert.equal(limited.status, 429);
    assert.deepEqual(await limited.json(), { error: "Too many attempts. Try again in 5 minutes." });
    const retrySeconds = Number(limited.headers.get("Retry-After"));
    assert.ok(retrySeconds > 0 && retrySeconds <= 300);
  } finally {
    realtimeSpeech.synthesizeRealtimeSpeech = originalSpeech;
    globalThis.fetch = realFetch;
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

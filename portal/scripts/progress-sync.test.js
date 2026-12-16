const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");

const panel = fs.readFileSync(path.join(__dirname, "../../extension/sidepanel.js"), "utf8");
const portal = fs.readFileSync(path.join(__dirname, "../webapp/webapp.js"), "utf8");
const part = (source, from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

test("the manifest and portal handoff target the existing Chrome Web Store item", () => {
  const { key } = require("../../extension/manifest.json");
  const id = createHash("sha256").update(Buffer.from(key, "base64")).digest("hex")
    .slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
  assert.equal(id, "hafaaeagoldmbjaahgdjdklemgcogcam");
  assert.equal(portal.match(/\bvar KG_EXTENSION_ID = "([a-p]{32})";/)?.[1], id);
});

test("the portal handoff waits for a Store-ID reply and an explicit click", async () => {
  const target = "hafaaeagoldmbjaahgdjdklemgcogcam";
  const elements = {
    "connect-ext-cta": { hidden: true, addEventListener: (_, handler) => { click = handler; } },
    "get-ext-cta": { hidden: false },
    "connect-ext-note": { textContent: "" }
  };
  let click, ping, resolveRequest;
  let currentToken = "synthetic-parent-session";
  const calls = [];
  const messages = [];
  const box = {
    KG_EXTENSION_ID: target,
    document: { getElementById: id => elements[id] },
    parentToken: () => currentToken,
    fetch: (url, options) => {
      calls.push({ url, options });
      return new Promise(resolve => { resolveRequest = resolve; });
    },
    chrome: { runtime: { sendMessage(id, message, reply) {
      messages.push({ id, type: message.type, token: message.token });
      if (message.type === "KIDDIEGPT_PING") ping = reply;
      else reply({ ok: true, active: true });
    } } }
  };
  vm.createContext(box);
  vm.runInContext(part(portal, "function extensionReachable()", "var allowedParentEmailDomains"), box);
  box.initExtensionHandoff();
  ping(undefined);
  assert.equal(elements["connect-ext-cta"].hidden, true);
  assert.equal(elements["get-ext-cta"].hidden, false);
  ping({ ok: true, version: "1.4.1" });
  assert.equal(elements["connect-ext-cta"].hidden, false);
  assert.equal(elements["get-ext-cta"].hidden, true);
  assert.equal(calls.length, 0);

  const signingIn = click();
  await click();
  assert.equal(calls.length, 1, "a second click cannot mint another student session");
  assert.equal(calls[0].url, "/api/auth/student-session");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.Authorization, "Bearer synthetic-parent-session");
  resolveRequest({ ok: true, json: async () => ({ token: "synthetic-student-session" }) });
  await signingIn;
  assert.deepEqual(messages[1], { id: target, type: "KIDDIEGPT_SIGN_IN", token: "synthetic-student-session" });
  assert.match(elements["connect-ext-note"].textContent, /^Signed in\./);
  assert.equal(elements["connect-ext-cta"].disabled, false);

  const interrupted = click();
  currentToken = "";
  resolveRequest({ ok: true, json: async () => ({ token: "late-student-session" }) });
  await interrupted;
  assert.equal(messages.length, 2, "do not hand off a session after portal sign-out");
  assert.match(elements["connect-ext-note"].textContent, /Could not sign in/);
});

test("extension progress survives a lost upload and reaches the correct parent snapshot", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kg-progress-"));
  const dbPath = path.join(dir, "state.json");
  Object.assign(process.env, {
    DB_DRIVER: "file", DATA_DIR: dir, DATA_PATH: dbPath, AUTH_TOKEN_SECRET: randomUUID(),
    REQUIRE_AUTH: "true", STRIPE_SECRET_KEY: "", POSTMARK_SERVER_TOKEN: "", SMTP_HOST: "",
    AUTOPILOT_ENABLED: "false", ACTIVITY_LOG: "off", OPENAI_API_KEY: "synthetic-test-key"
  });
  const { app, initPersistence } = require("../lib/app");
  let server;
  try {
    await initPersistence();
    server = app.listen(0, "127.0.0.1");
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function request(url, { method = "GET", body, token, status = 200 } = {}) {
      const result = await fetch(base + url, {
        method,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      const data = await result.json();
      assert.equal(result.status, status, `${url}: ${JSON.stringify(data)}`);
      return data;
    }
    const email = "synthetic-progress@gmail.com";
    await request("/api/auth/signup", { method: "POST", body: { email, name: "QA", password: "test-password-not-live" } });
    const state = () => JSON.parse(fs.readFileSync(dbPath, "utf8"));
    const otp = state().emailLogs.find(entry => entry.to === email).preview.match(/\b\d{6}\b/)[0];
    const { token: parent } = await request("/api/auth/verify-otp", { method: "POST", body: { email, otp } });
    await request("/api/parent/consent", { method: "POST", body: { accepted: true }, token: parent });
    const { family } = await request("/api/parent/family/profile", {
      method: "PUT", body: { children: [{ studentName: "Ava" }, { studentName: "Ben" }] }, token: parent
    });
    const [child, sibling] = family.children;
    const { token: student } = await request("/api/auth/student-session", { method: "POST", body: {}, token: parent });

    let storage = {};
    let retryDelay;
    const owner = JSON.stringify([email, child.id]);
    const storageKey = `kiddiegptActivity:${owner}`;
    let offline = true;
    let uploads = 0;
    const box = {
      AbortSignal, crypto: { randomUUID }, console: { warn() {} },
      setTimeout: (_callback, delay) => { retryDelay = delay; return 1; },
      clearTimeout() {}, renderStars() {}, renderActivityDashboard() {}, awardStars() {},
      portalToken: student, portalSession: { entitled: true, childId: child.id }, OTP_TEST_TOKEN: "test",
      learningOwner: owner, currentLearningOwner: () => owner, activityStorageKey: storageKey,
      storageGet: async keys => Object.fromEntries(keys.map(key => [key, structuredClone(storage[key])])),
      storageSet: async values => { storage = { ...storage, ...structuredClone(values) }; },
      portalFetch: async (url, options) => {
        if (offline) throw new Error("Offline fixture");
        uploads++;
        return request(url, options);
      }
    };
    vm.createContext(box);
    vm.runInContext(part(panel, "let activityCache =", "function renderActivityDashboard()"), box);
    const date = box.activityDayKey();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const priorDate = box.activityDayKey(yesterday);
    storage[storageKey] = { [priorDate]: { lessons: 1 } };
    vm.runInContext(`activityCache = { ${JSON.stringify(priorDate)}: { lessons: 1 } }`, box);
    box.logLesson("Study mission");
    box.logCardsReviewed();
    box.bumpActivity("mathSolved", 2);
    box.bumpActivity("writingChecks");
    box.bumpActivity("tutorLessons");
    box.bumpActivity("explains");
    box.todaysActivityBucket().readingSeconds = 75;
    box.bumpActivity("readingSessions");
    box.logQuizAttempt("Study Mission quiz", 1, 2, [{ q: "What is two plus two?", answer: "4", chosen: "5" }]);
    assert.equal(storage[storageKey][date].readingSeconds, 75, "persisted before attempting the upload");
    await box.syncActivityToPortal();
    assert.equal(retryDelay, 15000);
    assert.equal(uploads, 0);
    offline = false;
    await box.syncActivityToPortal();
    await box.syncActivityToPortal();
    assert.equal(uploads, 2, "recovery uploads both days, then skips acknowledged snapshots");
    assert.equal(Object.keys(storage[`${storageKey}:synced`]).length, 2);

    const deviceId = storage.kiddiegptProgressDevice;
    const post = (id, bucket, extra = {}) => request("/api/progress", {
      method: "POST", token: student, body: { childId: child.id, deviceId: id, date, bucket, ...extra }
    });
    await post(deviceId, { lessons: 0, mathSolved: 1 }); // late snapshot from same install
    const otherDevice = randomUUID();
    await post(otherDevice, { mathSolved: 3, cardsReviewed: 2, quizAttempts: 15 });
    await post(otherDevice, { mathSolved: 3, cardsReviewed: 2, quizAttempts: 15 });
    await post(undefined, { lessons: 1 }); // legacy client
    await request("/api/progress", {
      method: "POST", token: student, body: { childId: "not-owned", date, bucket: {} }, status: 403
    });
    await request("/api/account/progress", { token: student, status: 403 });
    const { children } = await request("/api/account/progress", { token: parent });
    const selected = children.find(c => c.id === child.id);
    const daily = selected.progress.find(row => row.date === date).bucket;
    assert.equal(daily.mathSolved, 5);
    assert.equal(daily.cardsReviewed, 3);
    assert.equal(daily.quizAttempts, 16);
    assert.deepEqual(children.find(c => c.id === sibling.id).progress, []);
    const render = vm.runInNewContext(part(portal, "function aggregateProgress(", "function renderProgressLegacy(") + "\naggregateProgress");
    const summary = render(selected.activityHistory);
    assert.equal(summary.totals.lessons, 2);
    assert.equal(summary.totals.quizzes, 16);
    assert.equal(summary.quizzes[0].missed[0].answer, "4");
    assert.ok(summary.activities.some(item => item.title === "Mission reading completed" && item.detail === "1m 15s reading"));
    assert.ok(summary.activities.some(item => item.title === "Written lesson"));
    assert.ok(summary.activities.some(item => item.title === "Audio lesson"));
    assert.ok(summary.activities.some(item => item.title === "Writing practice"));

    await t.test("shipped extension, OTP, calculator, learning tools and parent UI in Chromium", {
      skip: !process.env.PLAYWRIGHT_MODULE, timeout: 90000
    }, async () => {
      const { chromium } = require(process.env.PLAYWRIGHT_MODULE);
      const { version } = require("../../extension/manifest.json");
      const extensionDir = path.resolve(__dirname, `../../extension/dist/kiddiegpt-${version}`);
      const active = state();
      active.families.find(f => f.id === family.id).subscriptionStatus = "active";
      fs.writeFileSync(dbPath, JSON.stringify(active));
      const pin = "654321";
      await request("/api/parent/lock", {
        method: "POST", token: parent,
        body: { action: "setup", pin, parentPassword: "test-password-not-live", childId: child.id }
      });
      const pack = {
        mainIdea: "A volcano releases material from inside Earth.", keyTerms: ["Magma", "Lava"],
        rememberThis: "Magma becomes lava at the surface.", readAloud: "Volcanoes release hot material.",
        flashcards: [{ term: "Lava", meaning: "Molten rock on the surface" }],
        quiz: [{ question: "What is magma called at the surface?", choices: ["Lava", "Water", "Air", "Soil"], answer: "Lava" }]
      };
      const providerFetch = globalThis.fetch;
      const speech = require("../lib/realtime-speech");
      const originalSpeech = speech.synthesizeRealtimeSpeech;
      speech.synthesizeRealtimeSpeech = async ({ text }) => {
        // Two seconds of silent PCM exercise playback and downloads without an API call.
        const audio = Buffer.alloc(44 + 96000);
        audio.write("RIFF", 0); audio.writeUInt32LE(audio.length - 8, 4);
        audio.write("WAVEfmt ", 8); audio.writeUInt32LE(16, 16);
        audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
        audio.writeUInt32LE(24000, 24); audio.writeUInt32LE(48000, 28);
        audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
        audio.write("data", 36); audio.writeUInt32LE(audio.length - 44, 40);
        return { audio, seconds: 2, transcript: text, usage: { total_tokens: 40 } };
      };
      const originalLog = console.log;
      let loginCode;
      let recoveryCode;
      console.log = (...args) => {
        const message = String(args[0]);
        if (message.startsWith(`[mock-email] to=${email} |`)) {
          const signIn = message.match(/Your KiddieGPT extension sign-in code: (\d{6})/)?.[1];
          const reset = message.match(/Your KiddieGPT Parent Lock reset code: (\d{6})/)?.[1];
          if (signIn) loginCode = signIn;
          if (reset) recoveryCode = reset;
          if (signIn || reset) return;
        }
        originalLog(...args);
      };
      globalThis.fetch = async (url, options) => {
        if (url === "https://api.openai.com/v1/moderations") {
          const { input } = JSON.parse(options.body);
          const count = Array.isArray(input) && typeof input[0] === "string" ? input.length : 1;
          return Response.json({ results: Array.from({ length: count }, () => ({ flagged: false })) });
        }
        if (url !== "https://api.openai.com/v1/responses") return providerFetch(url, options);
        const { instructions, store } = JSON.parse(options.body);
        assert.equal(store, false);
        let output;
        if (instructions.includes("independent parent-lock checker")) output = { allowed: true };
        else if (instructions.includes("Create a study pack")) output = pack;
        else if (instructions.includes("Transcribe the readable material")) output = { title: "Volcanoes", text: pack.mainIdea.repeat(5) };
        else if (instructions.includes("Explain the learning material")) output = { explanation: pack.mainIdea, remember: pack.rememberThis, vocabulary: ["Lava"] };
        else if (instructions.includes("Coach the student")) output = { title: "A plan for your paragraph", status: "Ready", next: ["Start", "Pick one topic."], checks: [{ label: "Main idea", text: "What will you explain?" }] };
        else if (instructions.includes("Solve the math accurately")) output = {
          problems: [{ equation: "4000+536", friendlyProblem: "Find the sum.", help: { concept: "Start with the thousands." },
            solution: { lines: [{ math: "4000+536=4536", why: "Add by place value." }], answer: "4536" } }]
        };
        assert.ok(output, "Unexpected provider operation in the release smoke test");
        return Response.json({ output_text: JSON.stringify(output), usage: { input_tokens: 20, output_tokens: 20, total_tokens: 40 } });
      };
      let context;
      try {
        context = await chromium.launchPersistentContext(path.join(dir, "chrome"), {
          channel: "chromium", headless: true, viewport: { width: 420, height: 900 },
          args: [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`]
        });
        context.setDefaultTimeout(9000);
        await context.route("https://app.kiddiegpt.com/**", async route => {
          const url = new URL(route.request().url());
          await route.fulfill({ response: await route.fetch({ url: base + url.pathname + url.search }) });
        });
        const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
        const origin = `chrome-extension://${new URL(worker.url()).hostname}`;
        const page = context.pages()[0];
        const errors = [];
        page.on("pageerror", err => errors.push(err.message));
        await page.goto(origin + "/sidepanel.html");
        assert.equal(await page.evaluate(() => chrome.runtime.getManifest().version), version);
        assert.equal(new URL(await page.getByRole("link", { name: "Parent Dashboard" }).getAttribute("href")).origin, "https://app.kiddiegpt.com");
        const [calculator] = await Promise.all([
          context.waitForEvent("page"),
          page.locator('[data-action="open-calculator"]').click()
        ]);
        await calculator.locator('[data-key="2"]:visible').click();
        await calculator.locator('[data-key="+"]:visible').click();
        await calculator.locator('[data-key="3"]:visible').click();
        await calculator.locator('[data-key="="]:visible').click();
        assert.equal(await calculator.locator("#displayResult").textContent(), "5");
        await calculator.close();
        const nav = name => page.locator(`aside [data-view="${name}"]`).click();
        await nav("math");
        await page.locator("#kg-gate-email").fill(email);
        await page.getByRole("button", { name: "Email me a code", exact: true }).click();
        await page.locator("#kg-gate-code").waitFor();
        assert.equal(await page.locator(".kg-gate-footer").count(), 0);
        assert.ok(loginCode, "mock mail delivered the login OTP");
        await page.locator("#kg-gate-code").fill(loginCode);
        await page.getByRole("button", { name: "Verify code" }).click();
        await page.locator("#kg-gate-code").waitFor({ state: "detached" });
        await nav("math");
        await page.locator('#mathPanel [data-source-option="paste"]').click();
        await page.locator("#mathPasteInput").fill("4000 + 536");
        await page.locator("#mathSolveButton").click();
        await page.getByText("Start with the thousands.", { exact: true }).waitFor().catch(async error => {
          throw new Error(`Math preview: ${await page.locator("#mathPanel").innerText()}`, { cause: error });
        });
        await page.locator('[data-math-mode="solution"]').click();
        await page.locator("#mathRevealPin").fill(pin);
        await page.locator("[data-reveal-unlock]").click();
        const answer = await page.locator(".math-answer-panel").innerText();
        assert.match(answer.replace(/\s/g, ""), /4,536/);

        await nav("write");
        await page.locator("#writingInput").fill("Write a paragraph about how volcanoes build islands.");
        await page.locator("#writingRunButton").click();
        await page.getByText("A plan for your paragraph").waitFor();

        await nav("pdf");
        await page.locator('#pdfPanel [data-source-option="file"]').click();
        const studyFile = { name: "volcanoes.txt", mimeType: "text/plain", buffer: Buffer.from(pack.mainIdea.repeat(10)) };
        await page.locator("#pdfFileInput").setInputFiles(studyFile);
        await page.locator("#pdfBuildButton").click();
        await page.locator("#missionReadingPanel").waitFor();
        await page.locator("#missionReadToggleButton").click();
        await page.locator("#missionReadPauseButton").click();
        assert.equal(await page.locator("#missionReadPauseButton").getAttribute("aria-label"), "Resume reading");
        assert.match(await page.locator("#missionReadToggleButton").innerText(), /Finished Reading/);
        await page.locator("#missionReadPauseButton").click();
        await page.locator("#missionReadToggleButton").click();
        assert.equal(await page.locator("#missionReadPauseButton").isVisible(), false);
        await page.locator(".mission-ribbon-step[data-mission-step=cards]").click();
        for (const name of ["Flip card to reveal answer", "Flip card back", "Flip card to reveal answer"]) {
          await page.getByRole("button", { name, exact: true }).click();
        }
        await page.locator(".mission-ribbon-step[data-mission-step=quiz]").click();
        await page.locator("#missionQuizList input").first().check();
        await page.locator("#missionQuizSubmitButton").click();

        await nav("teach");
        await page.locator('#teachPanel [data-source-option="file"]').click();
        await page.locator("#explainFileInput").setInputFiles(studyFile);
        await page.locator("#explainButton").click();
        const explanation = page.locator("#screenshotObservation");
        await explanation.waitFor();
        assert.match(await explanation.innerText(), /A volcano releases material/);
        await page.locator("#teachListenTab").click();
        await page.locator('[data-tutor-mode="read"]').click();
        await page.locator("#tutorGenerateButton").click();
        await page.locator("#tutorPlayerPanel").waitFor();
        await page.locator("#tutorPlayButton").click();
        await page.waitForFunction(() => document.querySelector("#tutorAudioPlayer").currentTime > 0);
        const [audioDownload] = await Promise.all([
          page.waitForEvent("download"),
          page.locator("#tutorDownloadButton").click()
        ]);
        assert.match(audioDownload.suggestedFilename(), /\.wav$/);
        await page.locator("#teachReadTab").click();
        await explanation.waitFor();
        const deadline = Date.now() + 8000;
        let browserBucket;
        do {
          const data = await page.evaluate(() => chrome.storage.local.get(null));
          const key = Object.keys(data).find(candidate => candidate.startsWith("kiddiegptActivity:") && candidate.endsWith(":synced"));
          const bucket = key && data[key.slice(0, -7)]?.[date];
          if (bucket?.tutorLessons && bucket.revision === data[key][date]) {
            browserBucket = bucket;
            break;
          }
          await new Promise(resolve => setTimeout(resolve, 100));
        } while (Date.now() < deadline);
        assert.ok(browserBucket, "the extension acknowledges the final activity revision");
        assert.equal(browserBucket.explains, 1);
        assert.equal(browserBucket.tutorLessons, 1);

        const parentPage = await context.newPage();
        parentPage.on("pageerror", err => errors.push(err.message));
        await parentPage.setViewportSize({ width: 1350, height: 1000 });
        await parentPage.addInitScript(token => localStorage.setItem("kiddiegptParentToken", token), parent);
        await parentPage.goto(base);
        const progress = parentPage.locator(".progress-list:visible").first();
        await progress.getByText("Mission reading completed").waitFor();
        assert.match(await progress.innerText(), /learning actions/);
        assert.equal(await parentPage.locator("#get-ext-cta").isVisible(), true);
        assert.equal(await parentPage.locator("#connect-ext-cta").isVisible(), false);

        const linkedPortal = await context.newPage();
        try {
          await linkedPortal.addInitScript(token => localStorage.setItem("kiddiegptParentToken", token), parent);
          await linkedPortal.goto("https://app.kiddiegpt.com/");
          const connect = linkedPortal.getByRole("button", { name: "Sign in to extension", exact: true });
          await connect.waitFor();
          assert.equal(await linkedPortal.locator("#get-ext-cta").isVisible(), false);
          for (const width of [1350, 390]) {
            await linkedPortal.setViewportSize({ width, height: 900 });
            const bounds = await connect.boundingBox();
            assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width, "the sign-in action fits the portal header");
          }
        } finally {
          await linkedPortal.close();
        }

        const updated = (await request("/api/account/progress", { token: parent })).children[0].progress.find(row => row.date === date).bucket;
        assert.equal(updated.cardsReviewed, 4, "turning the same flashcard twice adds only one review");
        assert.equal(updated.mathSolved, 6);
        assert.equal(updated.readingSessions, 2);
        assert.equal(updated.writingChecks, 2);
        assert.equal(updated.explains, 2);
        assert.equal(updated.tutorLessons, 2);

        const worksheetUrl = base + "/release-worksheet";
        await context.route(worksheetUrl, route => route.fulfill({
          contentType: "text/html",
          body: '<title>Classroom QA worksheet</title><main><p id="passage">Lava is molten rock that reaches the surface. It can form new land.</p><p>Other worksheet material.</p></main>'
        }));
        const worksheet = await context.newPage();
        await worksheet.goto(worksheetUrl);
        await worksheet.bringToFront();
        await worksheet.locator("#passage").evaluate(node => {
          const range = document.createRange();
          range.selectNodeContents(node);
          getSelection().removeAllRanges();
          getSelection().addRange(range);
        });
        await page.locator('#teachPanel [data-source-option="page"]').evaluate(button => button.click());
        await page.waitForFunction(() => document.querySelector("#explainPageTitle").textContent === "Classroom QA worksheet");
        await page.locator('input[name="teachPageScope"][value="selection"]').evaluate(radio => radio.click());
        await page.waitForFunction(() => document.querySelector("#explainPageDetail").textContent.includes("Lava is molten rock"));
        await page.locator('#teachPanel [data-source-option="screenshot"]').evaluate(button => button.click());
        await page.locator("#teachCaptureButton").evaluate(button => button.click());
        await worksheet.locator("#kiddiegpt-math-capture-overlay").waitFor();
        await worksheet.mouse.move(4, 5);
        await worksheet.mouse.down();
        await worksheet.mouse.move(260, 125, { steps: 5 });
        await worksheet.mouse.up();
        await page.waitForFunction(() => document.querySelector("#teachCaptureThumb").naturalWidth > 0);

        await page.bringToFront();
        await nav("settings");
        const lockSettings = page.locator("#settings-parent-lock");
        const hideAnswers = lockSettings.getByRole("switch", { name: "Hide answers" });
        const screenshots = lockSettings.getByRole("checkbox", { name: "Screenshots" });
        const unlockSettings = async (code = pin) => {
          await lockSettings.getByRole("button", { name: "Unlock to edit" }).click();
          await page.locator("#parentLockDialog").getByLabel("Parent PIN", { exact: true }).fill(code);
          await page.getByRole("button", { name: "Unlock", exact: true }).click();
          await page.locator("#parentLockDialog").waitFor({ state: "hidden" });
        };
        assert.equal(await page.locator("#settingsPanel section").first().getAttribute("id"), "settings-parent-lock");
        assert.equal(await hideAnswers.isDisabled(), true);
        assert.equal(await screenshots.isDisabled(), true);
        await unlockSettings();
        await hideAnswers.uncheck();
        await screenshots.uncheck();
        await lockSettings.getByRole("button", { name: "Save changes" }).click();
        await lockSettings.getByText("Changes saved. Parent Lock is locked.").waitFor();
        assert.equal(await hideAnswers.isDisabled(), true);
        assert.equal(await hideAnswers.isChecked(), false);
        assert.equal(await screenshots.isChecked(), false);
        const controls = await request("/api/entitlements/me", { token: parent });
        assert.equal(controls.children[0].answerLockEnabled, false);
        assert.equal(controls.children[0].sourcePermissions.screenshot, false);

        await unlockSettings();
        await hideAnswers.check();
        await lockSettings.getByRole("button", { name: "Cancel", exact: true }).click();
        assert.equal(await hideAnswers.isDisabled(), true);
        assert.equal(await hideAnswers.isChecked(), false);
        await unlockSettings();
        await page.locator("#childSelect").selectOption(sibling.id);
        await page.waitForFunction(() => document.querySelector('[data-source-permission="screenshot"]').checked);
        assert.equal(await hideAnswers.isDisabled(), true);
        assert.equal(await screenshots.isChecked(), true);
        await page.locator("#childSelect").selectOption(child.id);
        await page.waitForFunction(() => !document.querySelector('[data-source-permission="screenshot"]').checked);
        assert.equal(await screenshots.isChecked(), false);

        assert.equal(await lockSettings.getByRole("button", { name: /Change PIN|Forgot PIN/ }).count(), 0);
        const unlockDialog = page.getByRole("dialog", { name: "Unlock Parent Lock" });
        await lockSettings.getByRole("button", { name: "Unlock to edit" }).click();
        await unlockDialog.getByRole("button", { name: "Forgot PIN?" }).click();
        const emailCode = page.getByLabel("Email verification code");
        await emailCode.waitFor();
        assert.ok(recoveryCode, "email recovery sends a separately labeled code");
        await emailCode.fill(recoveryCode);
        await page.getByRole("button", { name: "Verify", exact: true }).click();
        await page.getByLabel("New Parent PIN").fill("456789");
        await page.getByRole("button", { name: "Save PIN", exact: true }).click();
        await lockSettings.getByText("Parent PIN saved. Parent Lock is locked.").waitFor();
        assert.equal(await screenshots.isChecked(), false);
        await lockSettings.getByRole("button", { name: "Unlock to edit" }).click();
        await unlockDialog.getByRole("button", { name: "Change PIN", exact: true }).click();
        const changePin = page.getByRole("dialog", { name: "Change Parent Lock PIN" });
        await changePin.getByLabel("Current PIN", { exact: true }).fill("456789");
        await changePin.getByLabel("New PIN (4–6 digits)", { exact: true }).fill("753159");
        await changePin.getByLabel("Confirm new PIN", { exact: true }).fill("753160");
        await changePin.getByRole("button", { name: "Save new PIN" }).click();
        await changePin.getByText("The new PINs don't match.").waitFor();
        await changePin.getByLabel("Confirm new PIN", { exact: true }).fill("753159");
        await changePin.getByRole("button", { name: "Save new PIN" }).click();
        await lockSettings.getByText("PIN changed. Parent Lock is locked.").waitFor();
        assert.equal(await hideAnswers.isDisabled(), true);
        assert.equal(await hideAnswers.isChecked(), false);
        assert.equal(await screenshots.isChecked(), false);
        await unlockSettings("753159");
        await lockSettings.getByRole("button", { name: "Cancel", exact: true }).click();
        await page.setViewportSize({ width: 345, height: 900 });
        assert.equal(await lockSettings.evaluate(el => el.scrollWidth > el.clientWidth), false);
        await page.getByRole("button", { name: "Simple", exact: true }).click();
        await page.getByRole("button", { name: "Sign out", exact: true }).click();
        await page.locator("#settingsPanel").waitFor({ state: "hidden" });
        await nav("settings");
        await page.locator("#kg-gate-email").waitFor();
        assert.equal(await page.locator("#settingsPanel").isVisible(), false);
        await page.locator('#settingsPanel [data-preference-value="Challenge"]').evaluate(button => button.click());
        const saved = await page.evaluate(() => chrome.storage.local.get(["explanationStyle", "kiddiegptStudentToken"]));
        assert.deepEqual(saved, { explanationStyle: "Simple" });
        assert.deepEqual(errors, []);
      } finally {
        if (context) await context.close();
        globalThis.fetch = providerFetch;
        speech.synthesizeRealtimeSpeech = originalSpeech;
        console.log = originalLog;
      }
    });
  } finally {
    if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

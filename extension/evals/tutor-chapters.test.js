const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");
const TutorVoice = require("../tutor-voice.js");

const source = Array.from({ length: 12 }, (_, index) =>
  [`Section ${index + 1}.`, ...Array.from({ length: 270 }, () => "word")].join(" ") + "."
).join("\n\n");

test("lesson lengths preserve source order and do not split short material", () => {
  for (const [minutes, count] of [[5, 1], [15, 3], [30, 6], [45, 9], [60, 12]]) {
    const chapters = TutorVoice.planTutorChapters(source, minutes);
    assert.equal(chapters.length, count);
    assert.equal(chapters.join(" ").replace(/\s+/g, " "), source.replace(/\s+/g, " "));
  }
  assert.deepEqual(TutorVoice.planTutorChapters("Lava is molten rock.", 60), ["Lava is molten rock."]);
  assert.equal(TutorVoice.normalizeLessonMinutes(), 15);
  assert.equal(TutorVoice.normalizeLessonMinutes(90), 15);
  assert.equal(TutorVoice.normalizeLessonMinutes(5), 5);
});

test("chapter budgets respect source length, grade, and remaining time", () => {
  assert.equal(TutorVoice.buildChapterConfig({}, "K-2", 300000, source).targetWords, 160);
  assert.equal(TutorVoice.buildChapterConfig({ wordsPerMinute: 160 }, "9-12", 300000, source).targetWords, 750);
  assert.equal(TutorVoice.buildChapterConfig({}, "9-12", 30000, source).targetWords, 65);
  assert.equal(TutorVoice.buildChapterConfig({}, "9-12", 300000, "Lava is molten rock.").targetWords, 40);
});

test("Teach Me only generates a new chapter on demand; Read Aloud stays a single recording", async () => {
  const code = fs.readFileSync(path.join(__dirname, "../sidepanel.js"), "utf8");
  const extract = (start, end) => {
    const from = code.indexOf(start);
    const to = code.indexOf(end, from + 1);
    assert.ok(from >= 0 && to > from);
    return code.slice(from, to);
  };
  const nodes = Object.fromEntries(["tutorGenerateButton", "tutorChapterNav", "tutorChapterCount",
    "tutorPreviousChapter", "tutorNextChapter"].map(id => [id, {}]));
  const calls = { source: 0, chapter: 0, speech: 0, activity: 0 };
  const entry = { audio: {} };
  let refreshedChapters = 0;
  const loaded = [];
  const idle = () => {};
  const context = vm.createContext({
    TutorVoice, performance, console, portalSession: {},
    tutorMode: "explain", tutorLessonMinutes: 15, tutorLessonSession: null,
    document: { getElementById: id => nodes[id] },
    getOpenAISettings: async () => ({ gradeBand: "6-8" }),
    getTutorSource: async () => { calls.source++; return { label: "Earth science", text: source }; },
    buildTutorChapter: async ({ normalizedSource, regenerate }) => {
      calls.chapter++;
      if (regenerate) refreshedChapters++;
      return { title: `Lesson ${calls.chapter}`, transcript: normalizedSource };
    },
    synthesizeSegmentsV2: async ({ transcript }) => {
      calls.speech++;
      return { segments: [{ text: transcript, durationMs: 120000 }] };
    },
    toolLimit: () => 30000,
    startTutorQueue: (_, title) => { loaded.push(title); context.renderTutorChapterNav(); },
    resetTutorPlayer: idle, showTutorPlayer: idle, setTutorStatus: idle, setTutorButtonLabel: idle,
    pauseTeachAudio: idle, renderTutorRefreshControl: idle,
    requireSource: () => true, currentSourceKind: () => "text", teachResult: () => entry,
    bumpActivity: () => calls.activity++, awardStars: idle, logTutorTelemetry: idle,
    resolveVoice: () => "marin", resolveSpeechModel: () => "test",
    friendlyError: error => { throw error; }
  });
  context.newTutorRun = () => context.tutorController = new AbortController();
  vm.runInContext(extract("function showSavedTutorResult", "function restoreTutorResult") +
    extract("function tutorLessonHasMore", "async function downloadTutorAudio") +
    extract("async function generateTutorVoiceV2", "// ---- Adult / off-limits site gate"), context);

  await context.generateTutorVoiceV2();
  assert.deepEqual(calls, { source: 1, chapter: 1, speech: 1, activity: 1 });
  assert.equal(nodes.tutorNextChapter.textContent, "Keep listening");
  await context.openNextTutorChapter();
  assert.deepEqual(calls, { source: 1, chapter: 2, speech: 2, activity: 1 });
  assert.equal(nodes.tutorChapterCount.textContent, "Chapter 2");
  context.showTutorLessonChapter(context.tutorLessonSession, 0);
  assert.equal(nodes.tutorNextChapter.textContent, "Next chapter");
  await context.openNextTutorChapter();
  assert.deepEqual(loaded, ["Lesson 1", "Lesson 2", "Lesson 1", "Lesson 2"]);
  assert.deepEqual(calls, { source: 1, chapter: 2, speech: 2, activity: 1 });
  await context.openNextTutorChapter();
  assert.equal(nodes.tutorNextChapter.hidden, true);
  assert.equal(context.tutorLessonHasMore({ ready: [1], sources: [1, 2], minutes: 15, generatedMs: 895000 }), false);

  await context.generateTutorVoiceV2();
  assert.deepEqual(calls, { source: 2, chapter: 3, speech: 3, activity: 1 });
  assert.equal(nodes.tutorChapterCount.textContent, "Chapter 3");

  context.tutorMode = "read";
  await context.generateTutorVoiceV2();
  assert.deepEqual(calls, { source: 3, chapter: 3, speech: 4, activity: 2 });
  await context.generateTutorVoiceV2();
  assert.deepEqual(calls, { source: 4, chapter: 3, speech: 4, activity: 2 });
  assert.equal(nodes.tutorChapterNav.hidden, true);

  context.tutorMode = "explain";
  await context.generateTutorVoiceV2(null, { regenerate: true });
  assert.deepEqual(calls, { source: 5, chapter: 4, speech: 5, activity: 3 });
  assert.equal(refreshedChapters, 1);
  assert.equal(nodes.tutorChapterCount.textContent, "Chapter 1");
});

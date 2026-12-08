const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

const source = fs.readFileSync(path.join(__dirname, "../sidepanel.js"), "utf8");
const section = (from, to) => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

test("switching students clears learning content and ignores a late answer", async () => {
  let finish;
  const requests = new Promise(resolve => { finish = resolve; });
  const nodes = new Map();
  const box = {
    AbortController, DOMException, URL, console,
    document: { querySelector: () => null, getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, { textContent: "Previous student's work", value: "Private draft" });
      return nodes.get(id);
    } },
    learningController: new AbortController(), regionCaptureRequest: "old-capture", regionCaptureTarget: "explain",
    currentStudyPack: { mainIdea: "Previous student's mission" }, lastStudyPack: {},
    currentSourceText: "Private source", currentSourceKey: "key", currentSourceLabel: "label",
    selectedPdfFile: {}, selectedExplainFile: {}, selectedExplainCapture: "image",
    teachSourceController: new AbortController(), teachResultKey: "file", teachResults: new Map([
      ["file", { sourceText: { text: "Private source" }, written: { explanation: "Private explanation" }, audio: {} }]
    ]),
    explainTab: { title: "Old tab", selection: "Private source" }, explainPageSelect: true,
    missionQuizSets: [[1]], missionCardSets: [[1]], missionQuizState: {}, missionCardsState: {},
    missionReviewedCards: new Set(["1:0"]),
    writingState: { action: "grammar", review: { text: "Private draft" }, activeIssue: 0 },
    writingActions: { grammar: { button: "Check my writing" } },
    tutorAudioUrl: "", tutorMode: "read", tutorSentences: ["Private transcript"], tutorSentenceBounds: [],
    getOpenAISettings: async () => ({}), callOpenAIJson: () => requests,
    getCurrentStudyPackText: () => "Private source", escapeHtml: String
  };
  for (const name of [
    "resetMissionReading", "stopMissionProgress", "setPdfBusy", "showMissionStep",
    "renderMissionCards", "renderMissionQuiz", "hideMissionFollowup", "resetFollowupCount", "setPdfStatus",
    "setScreenshotStatus", "setTutorStatus", "stopPhoneCapture", "stopMathThinking", "hideMathNotice",
    "resetPinResetState", "updateMathCaptureCard", "renderScreenshot", "renderWritingEmpty",
    "cancelTutorRequest", "resetTutorPlayer", "showTutorPlayer", "updateTeachMissionOption", "updateStudyClearButton",
    "renderExplainFilePill", "renderExplainPageBox", "updateTeachInputDisclosure", "updateMathModeUi", "setTutorButtonLabel"
  ]) box[name] = () => {};
  vm.createContext(box);
  vm.runInContext(section("function clearTeachResults(", "function updateTeachMissionOption()"), box);
  vm.runInContext(section("function resetLearningTools()", "async function switchLearningOwner()"), box);
  vm.runInContext(section("async function answerMissionFollowup()", "const writingActions"), box);
  const oldSignal = box.learningController.signal;
  const pending = box.answerMissionFollowup();
  await Promise.resolve();
  box.resetLearningTools();
  assert.equal(oldSignal.aborted, true);
  assert.equal(box.regionCaptureRequest, "");
  assert.equal(box.currentStudyPack, null);
  assert.equal(box.missionReviewedCards.size, 0);
  assert.equal(box.currentSourceText, "");
  assert.equal(box.writingState.review, null);
  assert.equal(box.selectedExplainCapture, null);
  assert.equal(box.teachResults.size, 0);
  assert.equal(box.teachResultKey, "");
  assert.equal(box.explainTab, null);
  assert.equal(nodes.get("writingInput").value, "");
  assert.equal(nodes.get("tutorTranscript").textContent, "");
  finish({ answer: "Late answer for previous student" });
  await pending;
  assert.equal(nodes.get("missionFollowupAnswer").hidden, true);
  assert.equal(nodes.get("missionFollowupAnswer").textContent, "");
  assert.doesNotMatch(nodes.get("missionFollowupAnswer").innerHTML || "", /Late answer/);
});

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "../sidepanel.js"), "utf8");
function load(context, from, to) {
  const start = source.indexOf(from);
  const end = source.indexOf(to, start + 1);
  assert.ok(start >= 0 && end > start);
  vm.runInContext(source.slice(start, end), context);
}

test("the Teach Me source is shared across tabs and carries its own permission", async () => {
  let fileReads = 0;
  let allowed = true;
  const result = {};
  const context = vm.createContext({
    sourceState: { explain: "file" },
    currentSourceKind: tool => { assert.equal(tool, "teach"); return "localFile"; },
    requireSource: kind => { assert.equal(kind, "localFile"); return allowed; },
    selectedExplainFile: { name: "notes.txt" },
    teachResult: () => result,
    getSharedFileText: async (file, settings, options) => {
      fileReads++;
      assert.equal(file.name, "notes.txt");
      assert.equal(options.shared, false);
      assert.equal(options.sourceKind, "localFile");
      return { label: file.name, text: "Water cools hot rock." };
    },
    toolLimit: () => 1000
  });
  load(context, "async function getTeachSource", "function showTutorPlayer");
  const settings = {}, signal = new AbortController().signal;
  await context.getTeachSource(settings, signal);
  assert.equal((await context.getTutorReadAloudText(settings, signal)).text, "Water cools hot rock.");
  assert.equal((await context.getTutorExplainSource(settings, signal)).text, "Water cools hot rock.");
  assert.equal(fileReads, 1);
  allowed = false;
  assert.equal((await context.getTutorReadAloudText(settings, signal)).issue, "source_disabled");
});

test("an extraction that finishes after a source switch is not cached", async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const result = {};
  const context = vm.createContext({
    sourceState: { explain: "screenshot" }, currentSourceKind: () => "screenshot", requireSource: () => true,
    selectedExplainCapture: "old image", teachResult: () => result, callOpenAIJson: () => pending
  });
  load(context, "async function getTeachSource", "function showTutorPlayer");
  const controller = new AbortController();
  const extracting = context.getTeachSource({}, controller.signal);
  controller.abort();
  finish({ title: "Old screenshot", text: "This belongs to the previous source." });
  await assert.rejects(extracting, { name: "AbortError" });
  assert.equal(result.sourceText, undefined);
});

test("Active Page shows the newest tab and limits PDF viewers to selected text", async () => {
  const requests = [];
  const radios = [{ value: "page" }, { value: "selection" }];
  const nodes = { explainPageBox: { querySelectorAll: () => radios }, explainPageTitle: {}, explainPageDetail: {} };
  let resets = 0;
  const context = vm.createContext({
    URL, teachSourceController: new AbortController(), sourceAllowed: () => true,
    document: { getElementById: id => nodes[id] },
    syncTeachResultView: () => resets++,
    getActiveTabContext: opts => {
      assert.equal(opts.mode, "selection");
      assert.equal(opts.preview, true);
      return new Promise(resolve => requests.push(resolve));
    },
    trimToWords: value => value
  });
  load(context, "let explainPageSelect = false", "function initMathTool");
  const previous = context.refreshExplainTabKind();
  const current = context.refreshExplainTabKind();
  requests[1]({ title: "Volcanoes", url: "https://school.example/volcanoes" });
  await current;
  requests[0]({ title: "Previous tab", url: "https://school.example/old" });
  await previous;
  assert.equal(nodes.explainPageTitle.textContent, "Volcanoes");
  assert.equal(nodes.explainPageDetail.textContent, "school.example");
  assert.equal(radios[0].checked, true);

  const pdf = context.refreshExplainTabKind();
  requests[2]({ title: "Volcanoes worksheet", url: "https://school.example/worksheet.pdf",
    isPdf: true, hasTextLayer: true, usable: true, text: "Magma rises." });
  await pdf;
  assert.equal(nodes.explainPageDetail.textContent, "Magma rises.");
  assert.equal(radios[0].disabled, true);
  assert.equal(radios[1].checked, true);
  assert.equal(resets, 2);
});

test("switching Teach Me inputs restores their own results without mixing them", () => {
  const restored = [];
  const context = vm.createContext({
    sourceState: { explain: "page" }, explainTab: { url: "https://school.example/volcanoes", selection: "Magma rises." },
    explainPageSelect: false, teachResults: new Map(), teachResultKey: "",
    resetTeachSourceOutput: () => {}, restoreTutorResult: () => {}, renderTutorRefreshControl: () => {},
    sourceAllowed: () => true, currentSourceKind: () => "text",
    renderTeachWrittenResult: entry => restored.push(entry.written.explanation)
  });
  load(context, "function teachSourceKey()", "function resetTeachSourceOutput()");
  context.syncTeachResultView();
  context.teachResult(true).written = { explanation: "Whole page result" };
  context.explainPageSelect = true;
  context.syncTeachResultView();
  assert.equal(context.teachResult(), undefined);
  context.teachResult(true).written = { explanation: "Selection result" };

  context.sourceState.explain = "file";
  context.syncTeachResultView();
  context.teachResult(true).written = { explanation: "File result" };
  context.sourceState.explain = "page";
  context.syncTeachResultView();
  context.explainPageSelect = false;
  context.syncTeachResultView();
  assert.deepEqual(restored, ["Selection result", "Whole page result"]);

  context.clearTeachResults("file");
  assert.equal(context.teachResult().written.explanation, "Whole page result");
  context.sourceState.explain = "file";
  context.syncTeachResultView();
  assert.equal(context.teachResult(), undefined);
});

test("input focus preserves collapse across practice stages and resets when the result is cleared", () => {
  const node = () => ({ setAttribute(name, value) { this[name] = value; } });
  const makeControl = () => ({
    input: node(),
    collapsed: false,
    parts: Object.fromEntries(["Divider", "Summary", "SummaryHeading", "SummaryMode", "SummaryTitle",
      "SummaryDetail", "Toggle"].map(key => [key, node()]))
  });
  const mission = makeControl(), math = makeControl();
  const context = vm.createContext({ inputFocusControls: new Map([["mission", mission], ["math", math]]) });
  load(context, "function updateInputFocus(", "function updateTeachFocusStatus()");
  context.updateInputFocus("mission", { available: false });
  assert.equal(mission.parts.Divider.hidden, true);
  assert.equal(mission.input.hidden, false);

  const result = { available: true, heading: "Study Mission", mode: "Study", source: "Volcanoes.pdf" };
  context.updateInputFocus("mission", result);
  context.updateInputFocus("math", { available: true });
  mission.collapsed = true;
  context.renderInputFocus(mission);
  assert.equal(mission.parts.Toggle["aria-expanded"], "false");
  assert.equal(mission.parts.SummaryTitle.textContent, "Volcanoes.pdf");
  assert.equal(math.input.hidden, false);

  context.updateInputFocus("mission", { ...result, visible: false });
  assert.equal(mission.parts.Divider.hidden, true);
  assert.equal(mission.parts.Summary.hidden, true);
  context.updateInputFocus("mission", result);
  assert.equal(mission.parts.Summary.hidden, false);

  context.updateInputFocus("mission", { available: false });
  assert.equal(mission.collapsed, false);
  assert.equal(mission.input.hidden, false);
});

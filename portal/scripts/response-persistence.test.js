const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { trackWrite, flushRequestWrites, persistBeforeResponse } = require("../lib/response-persistence");

test("a failed queued write cannot return a successful response or affect a separate request", async () => {
  const app = express();
  let drained = 0;
  let finishWrite;
  let writeStarted;
  const started = new Promise(resolve => { writeStarted = resolve; });
  app.use(persistBeforeResponse({ flush: flushRequestWrites, drain: async () => { drained++; } }));
  app.post("/fail", (req, res) => {
    trackWrite(Promise.reject(new Error("Synthetic database failure")));
    res.json({ saved: true });
  });
  app.post("/ok", (req, res) => {
    trackWrite(new Promise(resolve => { finishWrite = resolve; }));
    writeStarted();
    res.json({ saved: true });
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise(resolve => server.once("listening", resolve));
  const post = path => fetch(`http://127.0.0.1:${server.address().port}${path}`, { method: "POST" });
  try {
    const success = post("/ok");
    await started;
    const failure = await post("/fail");
    assert.equal(failure.status, 503);
    assert.equal((await failure.json()).saved, undefined);
    assert.equal(failure.headers.get("retry-after"), "2");
    assert.equal(drained, 0);
    finishWrite();
    assert.deepEqual(await (await success).json(), { saved: true });
    assert.equal(drained, 1);
  } finally {
    finishWrite?.();
    await new Promise(resolve => server.close(resolve));
  }
});

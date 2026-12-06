const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { synthesizeRealtimeSpeech } = require("../lib/realtime-speech");

function start(options = {}) {
  let socket;
  class FakeSocket extends EventEmitter {
    constructor(url, config) {
      super();
      Object.assign(this, { url, config, readyState: 1, sent: [] });
      socket = this;
    }
    send(raw, callback) { this.sent.push(JSON.parse(raw)); callback(); }
    push(event) { this.emit("message", Buffer.from(JSON.stringify(event))); }
    close() { this.readyState = 3; this.emit("close"); }
    terminate() { this.close(); }
  }
  const result = synthesizeRealtimeSpeech({
    apiKey: "synthetic-key", voice: "marin", text: "Clouds form from water vapor.",
    instructions: "Speak gently.", Socket: FakeSocket, ...options
  });
  return { result, socket };
}

function makeReady(socket) {
  socket.push({ type: "session.created" });
  socket.push({ type: "session.updated" });
}

test("Realtime requests one text-only narration and writes a 24 kHz PCM WAV", async () => {
  const { result, socket } = start();
  assert.equal(socket.url, "wss://api.openai.com/v1/realtime?model=gpt-realtime-2.1-mini");
  assert.equal(socket.config.headers.Authorization, "Bearer synthetic-key");
  makeReady(socket);
  const [{ session }, { response }] = socket.sent;
  assert.equal(session.audio.input.turn_detection, null);
  assert.equal(session.audio.output.voice, "marin");
  assert.equal(session.tool_choice, "none");
  assert.deepEqual(response.output_modalities, ["audio"]);
  assert.equal(response.conversation, "none");
  assert.deepEqual(JSON.parse(response.input[0].content[0].text), { narration: "Clouds form from water vapor." });

  const a = Buffer.alloc(2400, 2);
  const b = Buffer.alloc(2400, 3);
  for (const pcm of [a, b]) socket.push({ type: "response.output_audio.delta", delta: pcm.toString("base64") });
  socket.push({ type: "response.done", response: { status: "completed", usage: { total_tokens: 50 },
    output: [{ content: [{ type: "output_audio", transcript: "Clouds form from water vapor." }] }]
  } });
  const answer = await result;
  assert.equal(answer.transcript, "Clouds form from water vapor.");
  assert.equal(answer.seconds, 0.1);
  assert.equal(answer.usage.total_tokens, 50);
  assert.equal(answer.audio.toString("ascii", 0, 4), "RIFF");
  assert.equal(answer.audio.readUInt32LE(24), 24000);
  assert.equal(answer.audio.readUInt32LE(40), 4800);
  assert.deepEqual(answer.audio.subarray(44), Buffer.concat([a, b]));
  assert.equal(socket.readyState, 3);
});

test("audio without a final transcript is held back", async () => {
  const { result, socket } = start();
  const rejected = assert.rejects(result, { code: "safety_unavailable" });
  makeReady(socket);
  socket.push({ type: "response.output_audio.delta", delta: "AgM=" });
  socket.push({ type: "response.done", response: { status: "completed" } });
  await rejected;
  assert.equal(socket.readyState, 3);
});

test("partial responses do not produce a downloadable recording", async () => {
  const { result, socket } = start();
  const rejected = assert.rejects(result, { code: "voice_incomplete", usage: { total_tokens: 55 } });
  makeReady(socket);
  socket.push({ type: "response.output_audio.delta", delta: "AgM=" });
  socket.push({ type: "response.done", response: { status: "incomplete", usage: { total_tokens: 55 } } });
  await rejected;
});

test("abort and timeout close the upstream socket", async () => {
  const controller = new AbortController();
  const aborted = start({ signal: controller.signal });
  const rejected = assert.rejects(aborted.result, { code: "voice_cancelled" });
  controller.abort();
  await rejected;
  assert.equal(aborted.socket.readyState, 3);
  const timed = start({ timeoutMs: 10 });
  await assert.rejects(timed.result, { code: "voice_timeout" });
  assert.equal(timed.socket.readyState, 3);
});

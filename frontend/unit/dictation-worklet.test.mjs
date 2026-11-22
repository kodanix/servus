import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

test("PCM capture resamples 48 kHz to bounded mono 16 kHz chunks and flushes the tail", () => {
  let Processor;
  const messages = [];
  runInNewContext(
    readFileSync(
      new URL("../public/dictation-processor.js", import.meta.url),
      "utf8",
    ),
    {
      sampleRate: 48000,
      AudioWorkletProcessor: class {
        port = { postMessage: (data) => messages.push(data) };
      },
      registerProcessor: (name, implementation) => {
        assert.equal(name, "servus-dictation");
        Processor = implementation;
      },
    },
  );
  const processor = new Processor();
  const input = new Float32Array(48000).fill(0.5);
  for (let offset = 0; offset < input.length; offset += 128)
    processor.process([[input.subarray(offset, offset + 128)]]);
  processor.port.onmessage({ data: "flush" });
  const chunks = messages
    .filter((message) => message.pcm)
    .map((message) => new Int16Array(message.pcm));
  assert.equal(
    chunks.reduce((sum, chunk) => sum + chunk.length, 0),
    16000,
  );
  assert.ok(
    chunks.every(
      (chunk) =>
        chunk.length <= 3200 && [...chunk].every((sample) => sample === 16384),
    ),
  );
  assert.equal(messages.at(-1).flushed, true);
});

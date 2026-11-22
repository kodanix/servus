// Reuse only an existing disposable model profile; never download weights here.
const path = require("node:path");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const { Backend } = require("../src/backend.cjs");
const root = path.resolve(process.argv[2]);
const runtime = path.resolve(process.argv[3]);
if (!root.split(path.sep).includes("artifacts"))
  throw new Error("Use an artifacts profile.");
const backend = new Backend({ root, runtime });
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function finished(id) {
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    const job = (await backend.request("/api/activity")).find(
      (item) => item.id === id,
    );
    assert.ok(job, "Submitted job must remain discoverable.");
    if (job.status === "completed") return job;
    if (!["queued", "running"].includes(job.status))
      throw new Error(job.message || job.status);
    await pause(500);
  }
  throw new Error("Inference timeout");
}
(async () => {
  try {
    const system = await backend.start();
    const models = await backend.request("/api/text/models");
    const model = models.find(
      (item) =>
        item.backend === "llama.cpp" && /0\.6B/i.test(item.name + item.path),
    );
    assert.ok(
      model,
      "This smoke requires the cached disposable Qwen3-0.6B model.",
    );
    await backend.request(
      `/api/text/models/${model.id}/runtime`,
      { context_window: 4096, gpu_layers: 0, threads: 4 },
      "PATCH",
    );
    const samples = [];
    for (const cold_start of [true, false]) {
      const job = await backend.request("/api/benchmarks", {
        model_id: model.id,
        context_window: 4096,
        max_tokens: 32,
        workload: "short",
        cold_start,
      });
      const complete = await finished(job.id);
      const record = (await backend.request("/api/benchmarks")).find(
        (item) => item.id === complete.result.benchmark_id,
      );
      assert.ok(record);
      assert.ok(record.output_tokens > 0 && record.first_token_seconds >= 0);
      samples.push({
        cold_start,
        input_tokens: record.input_tokens,
        output_tokens: record.output_tokens,
        cached_tokens: record.prompt_cached_tokens,
        first_token_seconds: record.first_token_seconds,
        decode_tokens_per_second: record.decode_tokens_per_second,
      });
    }
    const chat = await backend.request("/api/text/chats", {
      model_id: model.id,
      title: "Packaged real chat",
    });
    await backend.request(
      `/api/text/chats/${chat.id}`,
      { context_mode: "manual", context_window: 4096, max_tokens: 64 },
      "PATCH",
    );
    const sent = await backend.request(`/api/text/chats/${chat.id}/messages`, {
      content: "In one short sentence, what is 2 plus 2?",
    });
    const answer = sent.messages.findLast(
      (message) => message.role === "assistant",
    );
    await finished(answer.job_id || sent.active_job_id);
    const complete = await backend.request(`/api/text/chats/${chat.id}`);
    const reply = complete.messages.findLast(
      (message) => message.role === "assistant",
    );
    assert.equal(reply.status, "completed");
    assert.match(reply.content, /4|four/i);
    const result = {
      version: system.version,
      model: model.name,
      placement: "CPU, 4 threads",
      reply: reply.content,
      samples,
    };
    fs.writeFileSync(
      path.join(root, "packaged-model-smoke.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  } finally {
    if (backend.child) await backend.stop();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

import assert from "node:assert/strict";
import test from "node:test";
import { loadSource } from "./load-source.mjs";

const { normalizeOutput, generationDraft } = loadSource(
  "features/images/api.ts",
);
const { normalizeChat } = loadSource("features/chat/api.ts");
const { normalizeImageModel, normalizeTextModel } = loadSource(
  "features/models/api.ts",
);

test("legacy images do not invent recorded parameters or a reusable request", () => {
  const output = normalizeOutput({ id: "legacy", project_id: "project" });
  assert.equal(output.seed, null);
  assert.equal(output.seconds, null);
  assert.deepEqual(output.settings, {
    width: null,
    height: null,
    num_inference_steps: null,
    guidance_scale: null,
  });
  assert.equal(output.request, null);
  assert.equal(normalizeOutput({ request: {} }).request, null);
});

test("known zero values and extra image metadata survive normalization", () => {
  const source = {
    seed: 0,
    seconds: 0,
    provenance: { version: 2 },
    settings: {
      width: 512,
      height: 768,
      num_inference_steps: 20,
      guidance_scale: 0,
      scheduler: "custom",
      version: 3,
    },
    request: { prompt: "test", seed: 0 },
  };
  const before = structuredClone(source);
  const output = normalizeOutput(source);
  assert.equal(output.seed, 0);
  assert.equal(output.seconds, 0);
  assert.equal(output.settings.guidance_scale, 0);
  assert.equal(output.settings.scheduler, "custom");
  assert.equal(output.settings.version, 3);
  assert.deepEqual(output.provenance, { version: 2 });
  assert.deepEqual(source, before);
});

test("partial saved requests only replace parameters actually recorded", () => {
  const output = normalizeOutput({
    request: { prompt: "saved", quality: "best" },
  });
  assert.deepEqual(output.request, { prompt: "saved", quality: "best" });
  assert.deepEqual(
    generationDraft({
      prompt: 3,
      aspect: "unknown",
      quality: false,
      count: "10",
      seed: null,
    }),
    { seed: null },
  );
  const current = {
    prompt: "current",
    model_id: "local-model",
    seed: 77,
    count: 2,
    quality: "balanced",
  };
  assert.deepEqual(
    { ...current, ...output.request },
    { ...current, prompt: "saved", quality: "best" },
  );
});

test("chat configuration, tool results, and context metadata are preserved", () => {
  const source = {
    id: "chat",
    model_id: "model",
    context_window: 2048,
    max_tokens: 512,
    temperature: 0,
    system_prompt: "Keep instructions",
    profile_id: "profile",
    folder: "work",
    custom_usage: { cached: 7 },
    messages: [
      {
        id: "reply",
        role: "assistant",
        content: "done",
        actions: [
          {
            id: "action",
            tool: "models.import",
            arguments: { repo: "a/b" },
            status: "succeeded",
            result: { path: "D:/Models/model" },
            revision: "abc",
            permission_source: "profile",
          },
        ],
        context_sources: [{ id: "other", title: "Other", source_hash: "hash" }],
      },
    ],
  };
  const chat = normalizeChat(source);
  for (const key of [
    "context_window",
    "max_tokens",
    "temperature",
    "system_prompt",
    "profile_id",
    "folder",
    "custom_usage",
  ])
    assert.deepEqual(chat[key], source[key]);
  const action = chat.messages[0].actions[0];
  assert.deepEqual(action.result, { path: "D:/Models/model" });
  assert.equal(action.revision, "abc");
  assert.equal(action.permission_source, "profile");
  assert.equal(chat.messages[0].context_sources[0].source_hash, "hash");
  assert.equal(chat.messages[0].context_sources[0].turns, undefined);
  assert.equal(chat.messages[0].input_tokens, undefined);
});

test("model sizes distinguish unknown from zero and preserve classification metadata", () => {
  assert.equal(normalizeTextModel({ id: "unknown" }).size_bytes, null);
  assert.equal(
    normalizeTextModel({ id: "empty", size_bytes: 0 }).size_bytes,
    0,
  );
  const model = normalizeImageModel({
    family: "sdxl",
    revision: "abc",
    labels: [
      { name: "image", category: "task", source: "auto", confidence: 0.8 },
    ],
    auto_groups: [
      {
        id: "group",
        name: "Images",
        dimension: "task",
        reason: "metadata",
        schema_version: 2,
      },
    ],
  });
  assert.equal(model.revision, "abc");
  assert.equal(model.labels[0].confidence, 0.8);
  assert.equal(model.auto_groups[0].schema_version, 2);
});

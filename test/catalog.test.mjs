import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), "utf8"));
const manifest = await read("openclaw.plugin.json");
const media = await read("src/media-models.json");
const pkg = await read("package.json");
const provider = manifest.modelCatalog.providers.hips;
const CERTIFIED = { "x-hips-pool": "certified", "x-hips-fallback": "false" };

test("points at HIPS with an API key", () => {
  assert.equal(provider.baseUrl, "https://ai.hips.com/v1");
  assert.equal(provider.api, "openai-completions");
  assert.equal(provider.headers, undefined);
  assert.deepEqual(manifest.setup.providers[0].envVars, ["HIPS_API_KEY"]);
  assert.deepEqual(pkg.openclaw.providers, manifest.providers);
});

test("lists chat models with limits and prices", () => {
  assert.ok(provider.models.some((model) => model.id === provider.defaultModel));
  assert.equal(new Set(provider.models.map((model) => model.id)).size, provider.models.length);
  for (const model of provider.models) {
    assert.ok(model.contextWindow > 0 && model.maxTokens > 0 && model.maxTokens <= 32_000, model.id);
    assert.ok(model.cost.input > 0 && model.cost.output > 0 && model.cost.cacheRead > 0, model.id);
    if (!model.api) assert.equal(model.compat.supportsStore, false, model.id);
  }
});

test("pins the Certified pool, fallback off, only where a model has one", () => {
  const pinned = provider.models.filter((model) => model.headers);
  assert.ok(pinned.length > 0 && pinned.length < provider.models.length);
  for (const model of pinned) assert.deepEqual(model.headers, CERTIFIED, model.id);
});

test("runs Claude models on the Messages route", () => {
  const claude = provider.models.filter((model) => model.id.startsWith("claude-"));
  assert.ok(claude.length > 0);
  for (const model of claude) {
    assert.equal(model.api, "anthropic-messages", model.id);
    assert.equal(model.baseUrl, "https://ai.hips.com", model.id);
    assert.equal(model.headers, undefined, model.id);
    assert.equal(model.compat.supportsEagerToolInputStreaming, false, model.id);
  }
});

test("offers each reasoning model only the efforts it takes", () => {
  for (const model of provider.models.filter((entry) => entry.reasoning)) {
    const offered = Object.entries(model.thinkingLevelMap).filter(([, effort]) => effort !== null);
    assert.deepEqual(offered.map(([level]) => level), model.compat.thinkingLevels, model.id);
    for (const [, effort] of offered) assert.ok(model.compat.supportedReasoningEfforts.includes(effort), model.id);
  }
});

test("lists image, speech, transcription and embedding models", () => {
  for (const [kind, list] of Object.entries(media)) {
    assert.ok(list.models.includes(list.defaultModel), kind);
    assert.equal(new Set(list.models).size, list.models.length, kind);
  }
  assert.ok(media.speech.voices.length > 0);
  assert.equal(manifest.mediaUnderstandingProviderMetadata.hips.defaultModels.audio, media.transcription.defaultModel);
});

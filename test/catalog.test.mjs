import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

const read = async (name) => JSON.parse(await readFile(new URL(`../${name}`, import.meta.url), "utf8"));
const manifest = await read("openclaw.plugin.json");
const pkg = await read("package.json");
const provider = manifest.modelCatalog.providers.hips;

test("points at HIPS, in the Certified pool without fallback", () => {
  assert.equal(provider.baseUrl, "https://ai.hips.com/v1");
  assert.equal(provider.api, "openai-completions");
  assert.deepEqual(provider.headers, { "x-hips-pool": "certified", "x-hips-fallback": "false" });
  assert.deepEqual(manifest.setup.providers[0].envVars, ["HIPS_API_KEY"]);
  assert.deepEqual(pkg.openclaw.providers, manifest.providers);
});

test("lists open-weight models with limits, prices and no store field", () => {
  assert.ok(provider.models.length > 0);
  assert.ok(provider.models.some((model) => model.id === provider.defaultModel));
  for (const model of provider.models) {
    assert.doesNotMatch(model.id, /uncensor|abliterat|router/, model.id);
    assert.ok(model.contextWindow > 0 && model.maxTokens > 0 && model.maxTokens <= 32_000, model.id);
    assert.ok(model.cost.input > 0 && model.cost.output > 0 && model.cost.cacheRead > 0, model.id);
    assert.equal(model.compat.supportsStore, false, model.id);
  }
});

test("offers each reasoning model only the efforts it takes", () => {
  for (const model of provider.models.filter((entry) => entry.reasoning)) {
    const offered = Object.entries(model.thinkingLevelMap).filter(([, effort]) => effort !== null);
    assert.deepEqual(offered.map(([level]) => level), model.compat.thinkingLevels, model.id);
    for (const [, effort] of offered) assert.ok(model.compat.supportedReasoningEfforts.includes(effort), model.id);
  }
});

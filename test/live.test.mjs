import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { beforeEach, test } from "node:test";
import { clearLiveCatalogCacheForTests } from "openclaw/plugin-sdk/provider-catalog-shared";

import { currentProvider, pinnedHeaders, shippedProvider } from "../src/live.js";

const manifest = JSON.parse(await readFile(new URL("../openclaw.plugin.json", import.meta.url), "utf8"));
const shippedIds = manifest.modelCatalog.providers.hips.models.map((model) => model.id);
const pinned = { "x-hips-pool": "certified", "x-hips-fallback": "false" };
const ids = (provider) => provider.models.map((model) => model.id);

/** A public list with one model of each case. */
function catalog() {
  const model = (id, status, over = {}) => ({
    id,
    name: `Maker: ${id}`,
    status,
    task: "chat",
    modalities: { input: ["text", "image"], output: ["text"] },
    limits: { context_tokens: 100_000, max_output_tokens: 50_000 },
    pools: [{ pool: "certified", supported_parameters: ["tools"] }],
    ...over,
  });
  const price = (id, kind, amount_micros) => ({ model: id, pool: "certified", kind, amount_micros, unit: "per_million_tokens", pricing_mode: "market" });
  const models = [
    model("new-live", "live"),
    model("new-preview", "preview"),
    model("old", "retired"),
    model("no-tools", "live", { pools: [{ pool: "certified", supported_parameters: [] }] }),
  ];
  return { data: { models, prices: models.flatMap(({ id }) => [price(id, "language_input", 250_000), price(id, "language_output", 1_500_000)]) } };
}

/** Builds the provider against a stand-in `fetch`. */
async function buildWith(stub) {
  const real = globalThis.fetch;
  const asked = [];
  globalThis.fetch = async (url, request) => {
    asked.push({ url, ...request });
    return stub();
  };
  try {
    return { provider: await currentProvider(), asked };
  } finally {
    globalThis.fetch = real;
  }
}

beforeEach(() => clearLiveCatalogCacheForTests());

test("serves the shipped list where today's cannot be read", async () => {
  const failures = {
    unreachable: () => Promise.reject(new TypeError("fetch failed")),
    "server error": async () => new Response("no", { status: 503 }),
    "not a list": async () => new Response("<html>"),
    "no model to offer": async () => new Response(JSON.stringify({ data: { models: [], prices: [] } })),
  };
  for (const [name, stub] of Object.entries(failures)) {
    const { provider } = await buildWith(stub);
    assert.deepEqual(ids(provider), shippedIds, name);
  }
  assert.deepEqual(ids(shippedProvider()), shippedIds);
});

test("offers today's public list, read without a key", async () => {
  const { provider, asked } = await buildWith(async () => new Response(JSON.stringify(catalog())));
  assert.equal(provider.baseUrl, "https://ai.hips.com/v1");
  assert.deepEqual(ids(provider), ["new-live", "new-preview"]);
  const [model] = provider.models;
  assert.equal(model.name, "new-live");
  assert.equal(model.contextWindow, 100_000);
  assert.equal(model.maxTokens, 32_000);
  assert.deepEqual(model.cost, { input: 0.25, output: 1.5, cacheRead: 0.25, cacheWrite: 0.25 });
  assert.equal(asked.length, 1);
  assert.equal(asked[0].url, "https://hips.com/api/models");
  assert.equal(asked[0].headers, undefined);
  assert.ok(asked[0].signal instanceof AbortSignal);
  assert.deepEqual(pinnedHeaders("new-live"), pinned);
});

test("reads the list once for several builds", async () => {
  let reads = 0;
  const stub = async () => {
    reads += 1;
    return new Response(JSON.stringify(catalog()));
  };
  await buildWith(stub);
  await buildWith(stub);
  assert.equal(reads, 1);
});

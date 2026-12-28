import assert from "node:assert/strict";
import { test } from "node:test";
import plugin from "../src/index.js";

test("registers the hips provider with an API key sign-in", async () => {
  const providers = [];
  plugin.register({ registerProvider: (provider) => providers.push(provider) });
  assert.equal(providers.length, 1);
  const [provider] = providers;
  assert.equal(provider.id, "hips");
  assert.equal(provider.label, "HIPS");
  assert.deepEqual(provider.envVars, ["HIPS_API_KEY"]);
  assert.deepEqual(provider.auth.map((method) => method.id), ["api-key"]);
  const { provider: catalog } = await provider.staticCatalog.run({});
  assert.equal(catalog.baseUrl, "https://ai.hips.com/v1");
  assert.equal(catalog.headers["x-hips-pool"], "certified");
  assert.ok(catalog.models.length > 0);
});

test("sends the pool headers with every model request and keeps a header the user set", () => {
  const providers = [];
  plugin.register({ registerProvider: (provider) => providers.push(provider) });
  const sent = [];
  const stream = providers[0].wrapStreamFn({ streamFn: (model, context, options) => sent.push(options.headers) });
  stream({}, {}, {});
  stream({ headers: { "x-hips-fallback": "true" } }, {}, undefined);
  assert.deepEqual(sent[0], { "x-hips-pool": "certified", "x-hips-fallback": "false" });
  assert.deepEqual(sent[1], { "x-hips-pool": "certified", "x-hips-fallback": "true" });
});

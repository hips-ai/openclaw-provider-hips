import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import plugin from "../src/index.js";

const manifest = JSON.parse(await readFile(new URL("../openclaw.plugin.json", import.meta.url), "utf8"));

/** What the plugin registers, per kind. */
function register() {
  const registered = {};
  const api = new Proxy(
    {},
    {
      get: (_, name) =>
        String(name).startsWith("register")
          ? (entry) => (registered[String(name)] ??= []).push(entry)
          : undefined,
    },
  );
  plugin.register(api);
  return registered;
}

const registered = register();
const [provider] = registered.registerProvider;

test("registers the hips provider with an API key sign-in", async () => {
  assert.equal(registered.registerProvider.length, 1);
  assert.equal(provider.id, "hips");
  assert.equal(provider.label, "HIPS");
  assert.deepEqual(provider.envVars, ["HIPS_API_KEY"]);
  assert.deepEqual(provider.auth.map((method) => method.id), ["api-key"]);
  const { provider: catalog } = await provider.staticCatalog.run({});
  assert.equal(catalog.baseUrl, "https://ai.hips.com/v1");
  assert.ok(catalog.models.length > 0);
});

test("registers what the manifest says it does", () => {
  const kinds = {
    imageGenerationProviders: registered.registerImageGenerationProvider,
    speechProviders: registered.registerSpeechProvider,
    mediaUnderstandingProviders: registered.registerMediaUnderstandingProvider,
    embeddingProviders: registered.registerEmbeddingProvider,
  };
  for (const [kind, entries] of Object.entries(kinds)) {
    assert.deepEqual(entries.map((entry) => entry.id), manifest.contracts[kind], kind);
  }
});

test("pins the Certified pool on the models that have one, and keeps a header the user set", () => {
  const resolve = (model) => provider.normalizeResolvedModel({ model })?.headers ?? model.headers;
  assert.deepEqual(resolve({ id: "deepseek-v4.1-flash" }), { "x-hips-pool": "certified", "x-hips-fallback": "false" });
  assert.deepEqual(resolve({ id: "deepseek-v4.1-flash", headers: { "x-hips-fallback": "true" } }), {
    "x-hips-pool": "certified",
    "x-hips-fallback": "true",
  });
  assert.equal(resolve({ id: "claude-sonnet-5-5" }), undefined);
});

test("transcribes without a prompt", async () => {
  const [transcription] = registered.registerMediaUnderstandingProvider;
  const sent = [];
  const result = await transcription.transcribeAudio({
    buffer: Buffer.from("RIFF"),
    fileName: "note.wav",
    apiKey: "not-a-key",
    prompt: "Spell HIPS in capitals.",
    timeoutMs: 5_000,
    fetchFn: async (url, request) => {
      sent.push({ url: String(url), form: request.body });
      return new Response(JSON.stringify({ text: "hello" }), { headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(result.text, "hello");
  assert.equal(sent[0].url, "https://ai.hips.com/v1/audio/transcriptions");
  assert.equal(sent[0].form.get("prompt"), null);
  assert.equal(sent[0].form.get("model"), "whisper-large-v3-turbo");
});

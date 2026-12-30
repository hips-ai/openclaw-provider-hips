// Writes the chat models into openclaw.plugin.json and the rest into src/media-models.json,
// from HIPS's public model and price list.
import { readFile, writeFile } from "node:fs/promises";

const LIST_URL = "https://hips.com/api/models";
const MANIFEST = new URL("../openclaw.plugin.json", import.meta.url);
const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
// The most output asked for in one request: HIPS counts the requested output against the tokens per minute.
const OUTPUT_CEILING = 32_000;
const MEDIA = new URL("../src/media-models.json", import.meta.url);
const CERTIFIED = { "x-hips-pool": "certified", "x-hips-fallback": "false" };

const response = await fetch(process.argv[2] ?? LIST_URL);
if (!response.ok) throw new Error(`model list: HTTP ${response.status}`);
const { data } = await response.json();

// List prices in micro-dollars per million tokens, per pool.
const prices = new Map();
for (const row of data.prices) {
  const special = ["batch", "plan", "setting", "scheduled", "decision_model"].some((key) => row[key]);
  if (special || row.unit !== "per_million_tokens" || row.pricing_mode !== "market") continue;
  const key = `${row.model} ${row.pool ?? ""}`;
  prices.set(key, { ...prices.get(key), [row.kind]: row.amount_micros / 1e6 });
}
const priceOf = (model) => ["certified", "", "community"].map((pool) => prices.get(`${model.id} ${pool}`)).find(Boolean);
const certified = (model) => model.pools?.some((pool) => pool.pool === "certified");
// Claude models answer on the Messages route.
const onMessages = (model) => model.agents?.agents?.opencode?.route === "/v1/messages";
const live = data.models.filter((model) => model.status === "live");

// Every chat model that takes tool calls.
const offered = live.filter(
  (model) =>
    model.task === "chat" &&
    model.pools?.some((pool) => pool.supported_parameters.includes("tools")) &&
    priceOf(model)?.language_input !== undefined &&
    priceOf(model)?.language_output !== undefined,
);
if (offered.length === 0) throw new Error("model list: no model to offer");

/** How a model's thinking control maps onto OpenClaw's thinking levels. */
function thinking(model) {
  if (!model.reasoning_effort) return { reasoning: false };
  const onOff = model.reasoning_effort === "on_off";
  const efforts = onOff ? ["none", "high"] : model.reasoning_levels;
  const offers = [efforts.includes("none") ? "off" : null, ...LEVELS.filter((level) => efforts.includes(level))];
  const thinkingLevels = offers.filter(Boolean);
  return {
    reasoning: true,
    thinkingLevelMap: Object.fromEntries(
      ["off", ...LEVELS].map((level) => [level, thinkingLevels.includes(level) ? (level === "off" ? "none" : level) : null]),
    ),
    compat: {
      supportsReasoningEffort: true,
      supportedReasoningEfforts: efforts,
      thinkingLevels,
      ...(onOff ? { thinkingLevelLabels: { high: "on" } } : {}),
    },
  };
}

const name = (model) => model.name.replace(/^[^:]+: /, "");
const models = offered
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((model) => {
    const price = priceOf(model);
    const messages = onMessages(model);
    const { compat, ...rest } = thinking(model);
    return {
      id: model.id,
      name: name(model),
      ...(messages ? { api: "anthropic-messages", baseUrl: "https://ai.hips.com" } : {}),
      input: model.modalities.input.filter((kind) => kind === "text" || kind === "image"),
      contextWindow: model.limits.context_tokens,
      maxTokens: Math.min(model.limits.max_output_tokens, OUTPUT_CEILING, model.limits.context_tokens),
      cost: {
        input: price.language_input,
        output: price.language_output,
        cacheRead: price.language_input_cached ?? price.language_input,
        cacheWrite: price.language_input_cache_write ?? price.language_input,
      },
      ...(certified(model) ? { headers: CERTIFIED } : {}),
      ...rest,
      compat: messages
        ? { supportsEagerToolInputStreaming: false, ...compat }
        : // The API has no `store` field.
          { supportsStore: false, ...compat },
    };
  });

// The other kinds. The host sends a prompt and reference images, never a mask.
const takes = (model, task) =>
  Object.entries(model.options ?? {}).every(
    ([option, rule]) =>
      !rule.required || !(rule.tasks?.includes(task) ?? true) || ["prompt", "image", "aspect_ratio"].includes(option),
  );
const draws = (model) =>
  (model.task === "image_generation" && takes(model, "image_generation")) ||
  (["image_generation", "image_edit"].includes(model.task) &&
    Boolean(model.options?.image) &&
    (model.options.image.tasks?.includes("image_edit") ?? true) &&
    takes(model, "image_edit"));
const ids = (filter) => live.filter(filter).map((model) => model.id).sort((a, b) => a.localeCompare(b));
const kind = (preferred, list) => ({ defaultModel: list.includes(preferred) ? preferred : list[0], models: list });
const speech = kind("kokoro-82m", ids((model) => model.task === "speech"));
const media = {
  image: kind("ming-image-0.2-design", ids(draws)),
  speech: {
    ...speech,
    voices: live.find((model) => model.id === speech.defaultModel)?.options?.voice?.values ?? [],
  },
  transcription: kind("whisper-large-v3-turbo", ids((model) => model.task === "transcription")),
  embedding: kind("qwen3-embedding-8b", ids((model) => model.task === "embedding")),
};

const manifest = JSON.parse(await readFile(MANIFEST, "utf8"));
delete manifest.modelCatalog.providers.hips.headers;
manifest.modelCatalog.providers.hips.models = models;
await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(MEDIA, `${JSON.stringify(media, null, 2)}\n`);
const counts = Object.entries(media).map(([key, value]) => `${value.models.length} ${key}`);
console.log(`${models.length} chat, ${counts.join(", ")} models written`);

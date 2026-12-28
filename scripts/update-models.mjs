// Writes the model catalog in openclaw.plugin.json from HIPS's public model and price list.
import { readFile, writeFile } from "node:fs/promises";

const LIST_URL = "https://hips.com/api/models";
const MANIFEST = new URL("../openclaw.plugin.json", import.meta.url);
const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
// The most output asked for in one request: HIPS counts the requested output against the tokens per minute.
const OUTPUT_CEILING = 32_000;

const response = await fetch(process.argv[2] ?? LIST_URL);
if (!response.ok) throw new Error(`model list: HTTP ${response.status}`);
const { data } = await response.json();

// Certified list prices, in micro-dollars per million tokens.
const prices = new Map();
for (const row of data.prices) {
  const special = ["batch", "plan", "setting", "scheduled", "decision_model"].some((key) => row[key]);
  if (special || row.pool !== "certified" || row.unit !== "per_million_tokens" || row.pricing_mode !== "market") continue;
  prices.set(row.model, { ...prices.get(row.model), [row.kind]: row.amount_micros / 1e6 });
}

// Open-weight chat models that take tool calls in the Certified pool.
const offered = data.models.filter((model) => {
  const certified = model.pools?.find((pool) => pool.pool === "certified");
  return (
    model.task === "chat" &&
    model.status === "live" &&
    model.license?.id !== "proprietary" &&
    !model.tags?.some((tag) => tag === "research" || tag === "nsfw") &&
    !/uncensor|abliterat/.test(model.id) &&
    certified?.supported_parameters.includes("tools") &&
    prices.get(model.id)?.language_input !== undefined &&
    prices.get(model.id)?.language_output !== undefined
  );
});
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

const models = offered
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((model) => {
    const price = prices.get(model.id);
    const { compat, ...rest } = thinking(model);
    return {
      id: model.id,
      name: model.name.replace(/^[^:]+: /, ""),
      input: model.modalities.input.filter((kind) => kind === "text" || kind === "image"),
      contextWindow: model.limits.context_tokens,
      maxTokens: Math.min(model.limits.max_output_tokens, OUTPUT_CEILING, model.limits.context_tokens),
      cost: {
        input: price.language_input,
        output: price.language_output,
        cacheRead: price.language_input_cached ?? price.language_input,
        cacheWrite: price.language_input,
      },
      ...rest,
      // The API has no `store` field.
      compat: { supportsStore: false, ...compat },
    };
  });

const manifest = JSON.parse(await readFile(MANIFEST, "utf8"));
manifest.modelCatalog.providers.hips.models = models;
await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`${models.length} models written`);

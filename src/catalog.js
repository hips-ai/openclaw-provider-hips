// Turns HIPS's public model and price list into the models this plugin offers. The plugin reads
// the list while it runs; scripts/update-models.mjs writes the copy shipped for when it cannot.
export const LIST_URL = "https://hips.com/api/models";

const LEVELS = ["minimal", "low", "medium", "high", "xhigh", "max"];
// The most output asked for in one request: HIPS counts the requested output against the tokens per minute.
const OUTPUT_CEILING = 32_000;
// Where a model has a Certified pool, requests are pinned to it with fallback off.
const CERTIFIED = { "x-hips-pool": "certified", "x-hips-fallback": "false" };

const certified = (model) => model.pools?.some((pool) => pool.pool === "certified");
// The catalog names the models whose requests go to the Messages route.
const onMessages = (model) => model.agents?.agents?.opencode?.route === "/v1/messages";
const name = (model) => model.name.replace(/^[^:]+: /, "");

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

/** The chat models and the other kinds of one public list (its `data`). Throws where it offers no chat model. */
export function catalogFrom(data) {
  // List prices in micro-dollars per million tokens, per pool.
  const prices = new Map();
  for (const row of data.prices) {
    const special = ["batch", "plan", "setting", "scheduled", "decision_model"].some((key) => row[key]);
    if (special || row.unit !== "per_million_tokens" || row.pricing_mode !== "market") continue;
    const key = `${row.model} ${row.pool ?? ""}`;
    prices.set(key, { ...prices.get(key), [row.kind]: row.amount_micros / 1e6 });
  }
  const priceOf = (model) => ["certified", "", "community"].map((pool) => prices.get(`${model.id} ${pool}`)).find(Boolean);
  // A preview model answers calls too.
  const live = data.models.filter((model) => model.status === "live" || model.status === "preview");

  // Every chat model that takes tool calls.
  const offered = live.filter(
    (model) =>
      model.task === "chat" &&
      model.pools?.some((pool) => pool.supported_parameters.includes("tools")) &&
      priceOf(model)?.language_input !== undefined &&
      priceOf(model)?.language_output !== undefined,
  );
  if (offered.length === 0) throw new Error("model list: no model to offer");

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

  return { models, media };
}

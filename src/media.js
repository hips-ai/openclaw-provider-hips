import { bufferToBlobPart } from "openclaw/plugin-sdk/blob-runtime";
import {
  createOpenAiCompatibleImageGenerationProvider,
  imageSourceUploadFileName,
} from "openclaw/plugin-sdk/image-generation";
import {
  createRemoteEmbeddingProvider,
  embeddingProviderOwnsDestination,
  resolveRemoteEmbeddingClient,
  sanitizeEmbeddingCacheHeaders,
} from "openclaw/plugin-sdk/memory-core-host-engine-embeddings";
import { transcribeOpenAiCompatibleAudio } from "openclaw/plugin-sdk/provider-http";
import { createOpenAiCompatibleSpeechProvider } from "openclaw/plugin-sdk/speech-provider";
import media from "./media-models.json" with { type: "json" };

const BASE_URL = "https://ai.hips.com/v1";

/** The options both the image routes take; a value is sent only when set. */
function imageFields(req, model, count) {
  return {
    model,
    prompt: req.prompt,
    ...(count > 1 ? { n: count } : {}),
    ...(req.size ? { size: req.size } : {}),
    ...(req.aspectRatio ? { aspect_ratio: req.aspectRatio } : {}),
    ...(req.resolution ? { resolution: req.resolution } : {}),
  };
}

const images = createOpenAiCompatibleImageGenerationProvider({
  id: "hips",
  label: "HIPS",
  defaultModel: media.image.defaultModel,
  models: media.image.models,
  capabilities: {
    generate: { maxCount: 4, supportsSize: true, supportsAspectRatio: true, supportsResolution: true },
    edit: {
      enabled: true,
      maxCount: 4,
      maxInputImages: 10,
      supportsSize: true,
      supportsAspectRatio: true,
      supportsResolution: true,
    },
  },
  defaultBaseUrl: BASE_URL,
  resolveBaseUrl: ({ providerConfig }) => providerConfig?.baseUrl ?? BASE_URL,
  resolveAllowPrivateNetwork: () => false,
  useConfiguredRequest: true,
  resolveCount: ({ req }) => req.count ?? 1,
  buildGenerateRequest: ({ req, model, count }) => ({ kind: "json", body: imageFields(req, model, count) }),
  buildEditRequest: ({ req, inputImages, model, count }) => {
    const form = new FormData();
    for (const [name, value] of Object.entries(imageFields(req, model, count))) form.set(name, String(value));
    for (const [index, image] of inputImages.entries()) {
      const blob = new Blob([bufferToBlobPart(image.buffer)], { type: image.mimeType ?? "image/png" });
      form.append(inputImages.length > 1 ? "image[]" : "image", blob, imageSourceUploadFileName({ image, index }));
    }
    return { kind: "multipart", form };
  },
  response: { defaultMimeType: "image/png", sniffMimeType: true },
  missingApiKeyError: "HIPS API key missing",
  emptyResponseError: "HIPS returned no image",
  failureLabels: { generate: "HIPS image generation failed", edit: "HIPS image edit failed" },
});

const speech = createOpenAiCompatibleSpeechProvider({
  id: "hips",
  label: "HIPS",
  autoSelectOrder: 60,
  models: media.speech.models,
  voices: media.speech.voices,
  defaultModel: media.speech.defaultModel,
  // No voice is sent unless one is set, so each model keeps its own default.
  defaultVoice: undefined,
  defaultBaseUrl: BASE_URL,
  defaultTimeoutMs: 120_000,
  envKey: "HIPS_API_KEY",
  responseFormats: ["mp3", "wav", "flac"],
  defaultResponseFormat: "mp3",
  voiceCompatibleResponseFormats: ["mp3"],
  baseUrlPolicy: { kind: "trim-trailing-slash" },
  apiErrorLabel: "HIPS speech error",
  missingApiKeyError: "HIPS API key missing",
});

const transcription = {
  id: "hips",
  capabilities: ["audio"],
  defaultModels: { audio: media.transcription.defaultModel },
  autoPriority: { audio: 60 },
  transcribeAudio: (params) =>
    transcribeOpenAiCompatibleAudio({
      ...params,
      // HIPS takes no transcription prompt.
      prompt: undefined,
      provider: "hips",
      defaultBaseUrl: BASE_URL,
      defaultModel: media.transcription.defaultModel,
    }),
};

const embeddingModel = (model) => model.trim().replace(/^hips\//, "") || media.embedding.defaultModel;

const embeddings = {
  id: "hips",
  defaultModel: media.embedding.defaultModel,
  transport: "remote",
  authProviderId: "hips",
  resolveIndexModel: embeddingModel,
  create: async (options) => {
    const client = await resolveRemoteEmbeddingClient({
      provider: "hips",
      options: { ...options, provider: "hips" },
      defaultBaseUrl: BASE_URL,
      normalizeModel: embeddingModel,
    });
    const provider = createRemoteEmbeddingProvider({
      id: "hips",
      client,
      errorPrefix: "HIPS embeddings error",
      batchQueryInputs: true,
    });
    const headers = sanitizeEmbeddingCacheHeaders(client.headers, ["authorization", "content-type", "x-api-key"]);
    const ownDestination =
      headers.length === 0 && embeddingProviderOwnsDestination({ baseUrl: client.baseUrl, providerBaseUrl: BASE_URL });
    return {
      provider,
      runtime: {
        id: "hips",
        cacheKeyData: {
          provider: "hips",
          model: client.model,
          ...(ownDestination ? {} : { baseUrl: client.baseUrl, headers }),
        },
      },
    };
  },
};

/** Images, speech, transcription and embeddings, on the same key. */
export function registerMedia(api) {
  api.registerImageGenerationProvider(images);
  api.registerSpeechProvider(speech);
  api.registerMediaUnderstandingProvider(transcription);
  api.registerEmbeddingProvider(embeddings);
}

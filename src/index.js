import { defineSingleProviderPluginEntry } from "openclaw/plugin-sdk/provider-entry";
import manifest from "../openclaw.plugin.json" with { type: "json" };
import { registerMedia } from "./media.js";

// The headers that pin the Certified pool, for the models that have one.
const pinned = new Map(
  manifest.modelCatalog.providers.hips.models
    .filter((model) => model.headers)
    .map((model) => [model.id, model.headers]),
);

export default defineSingleProviderPluginEntry({
  id: manifest.id,
  name: manifest.name,
  description: manifest.description,
  manifest,
  provider: {
    label: "HIPS",
    catalog: { liveModelDiscovery: { acceptUnknownModel: () => false } },
    // Every path that resolves a model gets its headers; one the user set wins.
    normalizeResolvedModel: ({ model }) => {
      const headers = pinned.get(model.id);
      return headers && { ...model, headers: { ...headers, ...model.headers } };
    },
  },
  register: registerMedia,
});

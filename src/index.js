import { defineSingleProviderPluginEntry } from "openclaw/plugin-sdk/provider-entry";
import manifest from "../openclaw.plugin.json" with { type: "json" };

// The Certified pool, with fallback off.
const { headers } = manifest.modelCatalog.providers.hips;

export default defineSingleProviderPluginEntry({
  id: manifest.id,
  name: manifest.name,
  description: manifest.description,
  manifest,
  provider: {
    label: "HIPS",
    catalog: {
      // The live list drops a model HIPS no longer serves; it adds none without limits and prices here.
      liveModelDiscovery: { acceptUnknownModel: () => false },
    },
    // Sends the pool headers with every model request. A header you set yourself wins.
    wrapStreamFn: ({ streamFn }) => {
      if (!streamFn) return undefined;
      const stream = (model, context, options) =>
        streamFn(model, context, { ...options, headers: { ...headers, ...model.headers, ...options?.headers } });
      return Object.assign(stream, { preservesGenericCompatibility: true });
    },
  },
});

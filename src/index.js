import { defineSingleProviderPluginEntry } from "openclaw/plugin-sdk/provider-entry";
import manifest from "../openclaw.plugin.json" with { type: "json" };
import { currentProvider, pinnedHeaders, shippedProvider } from "./live.js";
import { registerMedia } from "./media.js";

export default defineSingleProviderPluginEntry({
  id: manifest.id,
  name: manifest.name,
  description: manifest.description,
  manifest,
  provider: {
    label: "HIPS",
    // Today's list; the key then keeps the models it may call.
    catalog: {
      buildProvider: currentProvider,
      buildStaticProvider: shippedProvider,
      liveModelDiscovery: { acceptUnknownModel: () => false },
    },
    // Every path that resolves a model gets its headers; one the user set wins.
    normalizeResolvedModel: ({ model }) => {
      const headers = pinnedHeaders(model.id);
      return headers && { ...model, headers: { ...headers, ...model.headers } };
    },
  },
  register: registerMedia,
});

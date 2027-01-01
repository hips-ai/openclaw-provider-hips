// The chat models while the plugin runs: HIPS's public list, else the copy shipped in the manifest.
import { buildManifestModelProviderConfig, getCachedLiveCatalogValue } from "openclaw/plugin-sdk/provider-catalog-shared";

import manifest from "../openclaw.plugin.json" with { type: "json" };
import { catalogFrom, LIST_URL } from "./catalog.js";

// The host gives live discovery a few seconds; a slow list must not use them all.
const LIST_TIMEOUT_MS = 4_000;
const LIST_TTL_MS = 5 * 60_000;

const shipped = manifest.modelCatalog.providers.hips;
const providerWith = (models) => buildManifestModelProviderConfig({ providerId: "hips", catalog: { ...shipped, models } });

// The headers each model is sent with, by the newest list read.
const pinned = new Map();
const pin = (models) => {
  for (const { id, headers } of models) {
    if (headers) pinned.set(id, headers);
    else pinned.delete(id);
  }
};
pin(shipped.models);

async function readList() {
  const response = await fetch(LIST_URL, { signal: AbortSignal.timeout(LIST_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`model list: HTTP ${response.status}`);
  return catalogFrom((await response.json()).data).models;
}

export const pinnedHeaders = (id) => pinned.get(id);

export const shippedProvider = () => providerWith(shipped.models);

/** Today's models from HIPS's public list; the shipped ones where it cannot be read. */
export async function currentProvider() {
  try {
    const models = await getCachedLiveCatalogValue({ keyParts: ["hips", LIST_URL], ttlMs: LIST_TTL_MS, load: readList });
    const provider = providerWith(models);
    pin(models);
    return provider;
  } catch {
    return shippedProvider();
  }
}

// Writes the chat models into openclaw.plugin.json and the rest into src/media-models.json,
// from HIPS's public model and price list.
import { readFile, writeFile } from "node:fs/promises";

import { catalogFrom, LIST_URL } from "../src/catalog.js";

const MANIFEST = new URL("../openclaw.plugin.json", import.meta.url);
const MEDIA = new URL("../src/media-models.json", import.meta.url);

const response = await fetch(process.argv[2] ?? LIST_URL);
if (!response.ok) throw new Error(`model list: HTTP ${response.status}`);
const { models, media } = catalogFrom((await response.json()).data);

const manifest = JSON.parse(await readFile(MANIFEST, "utf8"));
delete manifest.modelCatalog.providers.hips.headers;
manifest.modelCatalog.providers.hips.models = models;
await writeFile(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
await writeFile(MEDIA, `${JSON.stringify(media, null, 2)}\n`);
const counts = Object.entries(media).map(([key, value]) => `${value.models.length} ${key}`);
console.log(`${models.length} chat, ${counts.join(", ")} models written`);

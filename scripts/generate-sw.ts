import { generateSW } from "workbox-build";
import config from "../workbox-config.js";

const { count, size, warnings } = await generateSW(
  config as Parameters<typeof generateSW>[0],
);
console.log(
  `Workbox generated dist/sw.js (${count} precached files, ${size} bytes).`,
);
for (const w of warnings) console.warn(`Workbox: ${w}`);

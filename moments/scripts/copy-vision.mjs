// Serves the background-detection engine from this site, so photos and visits
// are not exposed to a CDN. Runs before "dev" and "build".
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
mkdirSync(`${root}public/vision/wasm`, { recursive: true });
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(`${root}node_modules/@mediapipe/tasks-vision/wasm/${file}`, `${root}public/vision/wasm/${file}`);
}

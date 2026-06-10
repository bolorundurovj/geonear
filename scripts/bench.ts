/**
 * Quick throughput benchmark for geonear.
 * Usage: node --experimental-strip-types scripts/bench.ts
 */
import { loadDefaultGeocoder } from "../dist/index.js";

const N = 200_000;
const t0 = performance.now();
const geo = await loadDefaultGeocoder();
const t1 = performance.now();
console.log(
  `Loaded ${geo.size.toLocaleString()} places + built K-D tree in ${(t1 - t0).toFixed(0)} ms`,
);

// Random query coordinates.
const coords: [number, number][] = [];
for (let i = 0; i < N; i++) {
  coords.push([Math.random() * 180 - 90, Math.random() * 360 - 180]);
}

// Warm up.
for (let i = 0; i < 1000; i++) geo.nearest(coords[i]);

const t2 = performance.now();
let sink = 0;
for (let i = 0; i < N; i++) {
  sink += geo.nearest(coords[i]).lat;
}
const t3 = performance.now();
const perSec = N / ((t3 - t2) / 1000);
console.log(
  `${N.toLocaleString()} nearest-neighbour queries in ${(t3 - t2).toFixed(0)} ms ` +
    `= ${Math.round(perSec).toLocaleString()} queries/sec ` +
    `(${(((t3 - t2) / N) * 1000).toFixed(2)} µs/query)`,
);
if (Number.isNaN(sink)) console.log("(unreachable)");

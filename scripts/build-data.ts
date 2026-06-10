/**
 * Convert a GeoNames "rg" CSV (columns: lat,lon,name,admin1,admin2,cc) into the
 * compact binary dataset shipped with geonear.
 *
 * Usage:
 *   node --experimental-strip-types scripts/build-data.ts [input.csv] [output.bin]
 *
 * Defaults: input  = ./rg_cities1000.csv
 *           output = ./data/cities1000.bin
 *
 * The source CSV is the one produced by sefitz/rvgeocoder / thampiman's
 * reverse-geocoder from the GeoNames cities1000 dump (CC-BY 4.0).
 */
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { parseCsv, encodeDataset, decodeDataset } from "../dist/dataset.js";

const input = resolve(process.argv[2] ?? "rg_cities1000.csv");
const output = resolve(process.argv[3] ?? "data/cities1000.bin");

console.log(`Reading ${input} ...`);
const text = await readFile(input, "utf8");

console.log("Parsing CSV ...");
const records = parseCsv(text);
console.log(`Parsed ${records.length.toLocaleString()} records.`);

console.log("Encoding binary dataset ...");
const bytes = encodeDataset(records);

await mkdir(dirname(output), { recursive: true });
await writeFile(output, bytes);
console.log(
  `Wrote ${output} (${(bytes.length / 1024 / 1024).toFixed(2)} MB, ` +
    `${(bytes.length / records.length).toFixed(1)} bytes/record).`,
);

// Sanity round-trip.
const ds = decodeDataset(bytes);
if (ds.count !== records.length) {
  throw new Error(`round-trip count mismatch: ${ds.count} != ${records.length}`);
}
console.log("Round-trip OK.");

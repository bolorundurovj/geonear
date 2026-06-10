import { Geocoder } from "./geocoder.js";
import type { Coordinate, GeoRecord, GeoRecordWithDistance } from "./types.js";

/** Options for loading the bundled default dataset. */
export interface LoadOptions {
  /**
   * Explicit location of the binary dataset. In the browser this is required
   * unless your bundler resolves `import.meta.url` asset URLs. In Node it
   * defaults to the file shipped inside the package.
   */
  url?: string | URL;
  /** Pre-fetched dataset bytes. If provided, no I/O is performed. */
  data?: ArrayBuffer | Uint8Array;
}

const isNode =
  typeof process !== "undefined" &&
  !!(process as { versions?: { node?: string } }).versions?.node;

/**
 * Load the bundled GeoNames "cities with population > 1000" dataset and return
 * a ready-to-query {@link Geocoder}.
 *
 * Works in both Node and the browser:
 *  - In Node the dataset is read from disk (inside the installed package).
 *  - In the browser, pass `{ url }` pointing at the served `cities1000.bin`, or
 *    `{ data }` if you already have the bytes. If neither is given, it attempts
 *    `fetch` of the asset resolved relative to this module.
 */
export async function loadDefaultGeocoder(options: LoadOptions = {}): Promise<Geocoder> {
  if (options.data) {
    return Geocoder.fromBinary(options.data);
  }

  if (options.url) {
    return Geocoder.fromBinary(await fetchBinary(options.url));
  }

  if (isNode) {
    const { readFile, stat } = await import("node:fs/promises");
    const { fileURLToPath } = await import("node:url");
    const { dirname, join } = await import("node:path");

    // Walk up from this module looking for the packaged `data/cities1000.bin`.
    // This is robust whether we run from `dist/`, a test build, or source.
    let dir = dirname(fileURLToPath(import.meta.url));
    let found: string | null = null;
    for (;;) {
      const candidate = join(dir, "data", "cities1000.bin");
      try {
        await stat(candidate);
        found = candidate;
        break;
      } catch {
        /* keep walking up */
      }
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    if (!found) {
      throw new Error(
        "geonear: could not locate the bundled cities1000.bin dataset. " +
          "Pass { url } or { data } to loadDefaultGeocoder().",
      );
    }
    const buf = await readFile(found);
    return Geocoder.fromBinary(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    );
  }

  // Browser fallback: let the bundler/runtime resolve the asset URL.
  const assetUrl = new URL("../data/cities1000.bin", import.meta.url);
  return Geocoder.fromBinary(await fetchBinary(assetUrl));
}

async function fetchBinary(url: string | URL): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(
      `geonear: failed to fetch dataset from ${String(url)} (${res.status})`,
    );
  }
  return res.arrayBuffer();
}

// --- Singleton convenience (mirrors rvgeocoder's search()/get()) ---------

let defaultPromise: Promise<Geocoder> | null = null;

/**
 * Lazily create and cache a single default {@link Geocoder} for the whole
 * process. Subsequent calls reuse the same instance.
 */
export function getDefaultGeocoder(options?: LoadOptions): Promise<Geocoder> {
  if (!defaultPromise) defaultPromise = loadDefaultGeocoder(options);
  return defaultPromise;
}

/**
 * Convenience: reverse-geocode a single coordinate using the shared default
 * geocoder. Equivalent to rvgeocoder's `get`.
 */
export async function get(coord: Coordinate, options?: LoadOptions): Promise<GeoRecord> {
  return (await getDefaultGeocoder(options)).nearest(coord);
}

/**
 * Convenience: reverse-geocode one or more coordinates using the shared default
 * geocoder. Equivalent to rvgeocoder's `search`.
 */
export async function search(
  coords: Coordinate | readonly Coordinate[],
  options?: LoadOptions,
): Promise<GeoRecord[]> {
  const geo = await getDefaultGeocoder(options);
  const list = isCoordinate(coords) ? [coords] : coords;
  return geo.query(list);
}

/** Like {@link search} but each result carries its distance in km. */
export async function searchWithDistance(
  coords: Coordinate | readonly Coordinate[],
  options?: LoadOptions,
): Promise<GeoRecordWithDistance[]> {
  const geo = await getDefaultGeocoder(options);
  const list = isCoordinate(coords) ? [coords] : coords;
  return geo.queryWithDistance(list);
}

function isCoordinate(c: Coordinate | readonly Coordinate[]): c is Coordinate {
  return typeof c[0] === "number" && typeof c[1] === "number";
}

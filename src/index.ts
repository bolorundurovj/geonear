/**
 * geonear — fast, offline reverse geocoding for Node and the browser.
 *
 * A TypeScript port of {@link https://github.com/sefitz/rvgeocoder | sefitz/rvgeocoder}.
 * Finds the nearest place to any latitude/longitude using a 3D unit-sphere
 * K-D tree over the GeoNames "cities with population > 1000" dataset.
 *
 * @example
 * ```ts
 * import { loadDefaultGeocoder } from "geonear";
 *
 * const geo = await loadDefaultGeocoder();
 * console.log(geo.nearest([48.836364, 2.357422]));
 * // { lat: 48.85341, lon: 2.3488, name: "Paris", admin1: "Île-de-France", ... }
 * ```
 */

export { Geocoder } from "./geocoder.js";
export {
  loadDefaultGeocoder,
  getDefaultGeocoder,
  search,
  searchWithDistance,
  get,
  type LoadOptions,
} from "./loaders.js";
export {
  Dataset,
  encodeDataset,
  decodeDataset,
  parseCsv,
  datasetFromRecords,
  type RawRecord,
} from "./dataset.js";
export { haversineKm, EARTH_RADIUS_KM } from "./geo.js";
export type { Coordinate, GeoRecord, GeoRecordWithDistance } from "./types.js";

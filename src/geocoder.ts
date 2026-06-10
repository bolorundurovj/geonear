import { KDTree3D } from "./kdtree.js";
import { latLonToUnitVector, haversineKm } from "./geo.js";
import {
  Dataset,
  decodeDataset,
  parseCsv,
  datasetFromRecords,
  type RawRecord,
} from "./dataset.js";
import type { Coordinate, GeoRecord, GeoRecordWithDistance } from "./types.js";

/**
 * Offline reverse geocoder.
 *
 * A `Geocoder` wraps a {@link Dataset} of places and a 3D unit-sphere K-D tree
 * built over them. Construct one from the bundled GeoNames data
 * ({@link loadDefaultGeocoder}) or from your own data via {@link Geocoder.fromCsv}
 * / {@link Geocoder.fromRecords} / {@link Geocoder.fromBinary}, then query it for
 * the nearest place(s) to any coordinate.
 */
export class Geocoder {
  private readonly data: Dataset;
  private readonly tree: KDTree3D;
  /** Reused scratch vector for projecting a query coordinate. */
  private readonly q = new Float64Array(3);

  /** @param dataset The place dataset to index. */
  constructor(dataset: Dataset) {
    this.data = dataset;
    const n = dataset.count;
    const xyz = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      latLonToUnitVector(dataset.lat[i], dataset.lon[i], xyz, i * 3);
    }
    this.tree = new KDTree3D(xyz, n);
  }

  /** Number of indexed places. */
  get size(): number {
    return this.data.count;
  }

  // --- Single-coordinate queries -----------------------------------------

  /** Return the nearest place to a `[lat, lon]` coordinate. */
  nearest(coord: Coordinate): GeoRecord {
    const idx = this.nearestIndex(coord);
    if (idx < 0) throw new Error("geonear: dataset is empty");
    return this.data.record(idx);
  }

  /** Return the nearest place plus its great-circle distance (km) from `coord`. */
  nearestWithDistance(coord: Coordinate): GeoRecordWithDistance {
    const idx = this.nearestIndex(coord);
    if (idx < 0) throw new Error("geonear: dataset is empty");
    return this.withDistance(coord, idx);
  }

  /**
   * Return the `k` nearest places to `coord`, sorted nearest-first, each with
   * its great-circle distance in kilometres.
   */
  nearestK(coord: Coordinate, k: number): GeoRecordWithDistance[] {
    latLonToUnitVector(coord[0], coord[1], this.q);
    const { ids } = this.tree.nearestK(this.q[0], this.q[1], this.q[2], k);
    return ids.map((idx) => this.withDistance(coord, idx));
  }

  // --- Batch queries (mirror the original rvgeocoder API) ----------------

  /** Reverse-geocode many coordinates at once. */
  query(coords: readonly Coordinate[]): GeoRecord[] {
    const out: GeoRecord[] = new Array(coords.length);
    for (let i = 0; i < coords.length; i++) {
      out[i] = this.data.record(this.nearestIndex(coords[i]));
    }
    return out;
  }

  /** Reverse-geocode many coordinates, returning distances alongside results. */
  queryWithDistance(coords: readonly Coordinate[]): GeoRecordWithDistance[] {
    const out: GeoRecordWithDistance[] = new Array(coords.length);
    for (let i = 0; i < coords.length; i++) {
      out[i] = this.withDistance(coords[i], this.nearestIndex(coords[i]));
    }
    return out;
  }

  // --- Internals ---------------------------------------------------------

  private nearestIndex(coord: Coordinate): number {
    latLonToUnitVector(coord[0], coord[1], this.q);
    return this.tree.nearest(this.q[0], this.q[1], this.q[2]);
  }

  private withDistance(coord: Coordinate, idx: number): GeoRecordWithDistance {
    const record = this.data.record(idx);
    const distanceKm = haversineKm(coord[0], coord[1], record.lat, record.lon);
    return { distanceKm, record };
  }

  // --- Constructors ------------------------------------------------------

  /** Build a geocoder from a binary dataset blob (see the build:data script). */
  static fromBinary(buffer: ArrayBuffer | Uint8Array): Geocoder {
    return new Geocoder(decodeDataset(buffer));
  }

  /**
   * Build a geocoder from a CSV string with a header row. The header must
   * contain at least `lat`, `lon` and `name`; `admin1`, `admin2` and `cc` are
   * optional. Mirrors the custom-stream feature of the original library.
   */
  static fromCsv(text: string): Geocoder {
    return new Geocoder(datasetFromRecords(parseCsv(text)));
  }

  /** Build a geocoder from an array of plain record objects. */
  static fromRecords(records: RawRecord[]): Geocoder {
    return new Geocoder(datasetFromRecords(records));
  }
}

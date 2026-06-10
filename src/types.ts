/**
 * A reverse-geocoded place record.
 *
 * The default GeoNames dataset (cities with population > 1000) populates all
 * fields. Custom datasets must at minimum provide `lat`, `lon` and `name`;
 * any of the administrative fields may be empty strings.
 */
export interface GeoRecord {
  /** Latitude of the place in decimal degrees. */
  lat: number;
  /** Longitude of the place in decimal degrees. */
  lon: number;
  /** Name of the place (city/town). */
  name: string;
  /** First-level administrative region (e.g. state/province). */
  admin1: string;
  /** Second-level administrative region (e.g. county). */
  admin2: string;
  /** ISO 3166-1 alpha-2 country code (e.g. "US"). */
  cc: string;
}

/** A `[latitude, longitude]` pair in decimal degrees. */
export type Coordinate = readonly [number, number];

/** A place record paired with the great-circle distance (in km) to the query point. */
export interface GeoRecordWithDistance {
  /** Great-circle distance from the query coordinate to this place, in kilometres. */
  distanceKm: number;
  /** The matched place record. */
  record: GeoRecord;
}

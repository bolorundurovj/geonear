/**
 * Geodetic helpers.
 *
 * The reverse-geocoder finds the *nearest* place to a query point. Doing that
 * directly on (lat, lon) with Euclidean distance — as the original Python
 * library does — is fast but wrong near the antimeridian and the poles, where
 * degrees of longitude and degrees of latitude are not comparable.
 *
 * Instead we project every point onto the surface of a unit sphere and compare
 * straight-line (chord) distances in 3D. For points on a sphere the chord
 * distance is a strictly increasing function of the great-circle (haversine)
 * distance, so the nearest neighbour by 3D chord distance is *always* the
 * nearest neighbour by true surface distance — and the 3D comparison needs no
 * trigonometry in the hot loop, only multiplies and adds. This gives us both
 * correctness everywhere on the globe and maximum query speed.
 */

const DEG2RAD = Math.PI / 180;

/** Mean Earth radius in kilometres (used for reporting distances). */
export const EARTH_RADIUS_KM = 6371.0088;

/**
 * Convert a latitude/longitude (in degrees) to a point on the unit sphere.
 * Writes `[x, y, z]` into `out` at `offset` to avoid allocations.
 */
export function latLonToUnitVector(
  latDeg: number,
  lonDeg: number,
  out: Float64Array | number[],
  offset = 0,
): void {
  const lat = latDeg * DEG2RAD;
  const lon = lonDeg * DEG2RAD;
  const cosLat = Math.cos(lat);
  out[offset] = cosLat * Math.cos(lon);
  out[offset + 1] = cosLat * Math.sin(lon);
  out[offset + 2] = Math.sin(lat);
}

/**
 * Great-circle distance between two lat/lon points (degrees) in kilometres,
 * via the haversine formula. Used only to report distances for the final
 * matched results, never inside the nearest-neighbour search.
 */
export function haversineKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = (lat2 - lat1) * DEG2RAD;
  const dLon = (lon2 - lon1) * DEG2RAD;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const a =
    sinDLat * sinDLat +
    Math.cos(lat1 * DEG2RAD) * Math.cos(lat2 * DEG2RAD) * sinDLon * sinDLon;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(a)));
}

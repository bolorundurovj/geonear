import { test } from "node:test";
import assert from "node:assert/strict";

import { KDTree3D } from "../dist/kdtree.js";
import { encodeDataset, decodeDataset, parseCsv } from "../dist/dataset.js";
import { haversineKm, latLonToUnitVector } from "../dist/geo.js";
import { Geocoder, loadDefaultGeocoder } from "../dist/index.js";

// --- KD-tree vs brute force ------------------------------------------------

test("KD-tree nearest matches brute force on random points", () => {
  const n = 5000;
  const pts = new Float64Array(n * 3);
  for (let i = 0; i < n * 3; i++) pts[i] = Math.random() * 2 - 1;
  const tree = new KDTree3D(pts, n);

  for (let t = 0; t < 500; t++) {
    const qx = Math.random() * 2 - 1;
    const qy = Math.random() * 2 - 1;
    const qz = Math.random() * 2 - 1;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < n; i++) {
      const dx = qx - pts[i * 3];
      const dy = qy - pts[i * 3 + 1];
      const dz = qz - pts[i * 3 + 2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    assert.equal(tree.nearest(qx, qy, qz), best, `query ${t}`);
  }
});

test("KD-tree nearestK returns k closest in order", () => {
  const n = 2000;
  const pts = new Float64Array(n * 3);
  for (let i = 0; i < n * 3; i++) pts[i] = Math.random() * 2 - 1;
  const tree = new KDTree3D(pts, n);

  for (let t = 0; t < 100; t++) {
    const q = [Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1];
    const k = 7;
    const { ids, dist2 } = tree.nearestK(q[0], q[1], q[2], k);
    // Sorted ascending.
    for (let i = 1; i < dist2.length; i++) assert.ok(dist2[i] >= dist2[i - 1]);
    // Brute-force the true k.
    const all = [];
    for (let i = 0; i < n; i++) {
      const dx = q[0] - pts[i * 3];
      const dy = q[1] - pts[i * 3 + 1];
      const dz = q[2] - pts[i * 3 + 2];
      all.push(dx * dx + dy * dy + dz * dz);
    }
    all.sort((a, b) => a - b);
    assert.equal(ids.length, k);
    for (let i = 0; i < k; i++) assert.ok(Math.abs(dist2[i] - all[i]) < 1e-12);
  }
});

// --- Dataset codec ---------------------------------------------------------

test("binary dataset round-trips exactly", () => {
  const records = [
    {
      lat: 41.84559,
      lon: -87.75394,
      name: "Cicero",
      admin1: "Illinois",
      admin2: "Cook County",
      cc: "US",
    },
    {
      lat: 48.85341,
      lon: 2.3488,
      name: "Paris",
      admin1: "Île-de-France",
      admin2: "Paris",
      cc: "FR",
    },
    {
      lat: -33.86785,
      lon: 151.20732,
      name: "Sydney",
      admin1: "New South Wales",
      admin2: "",
      cc: "AU",
    },
  ];
  const ds = decodeDataset(encodeDataset(records));
  assert.equal(ds.count, 3);
  for (let i = 0; i < records.length; i++) {
    assert.deepEqual(ds.record(i), records[i]);
  }
});

test("parseCsv handles quoted fields and missing optional columns", () => {
  const csv =
    "lat,lon,name,admin1,admin2,cc\n" +
    '40.0,-74.0,"Some, Place","NJ","",US\n' +
    "51.5,-0.12,London,England,,GB\n";
  const recs = parseCsv(csv);
  assert.equal(recs.length, 2);
  assert.equal(recs[0].name, "Some, Place");
  assert.equal(recs[1].name, "London");
});

// --- Geocoder against bundled dataset --------------------------------------

test("default geocoder reproduces upstream README results", async () => {
  const geo = await loadDefaultGeocoder();
  assert.ok(geo.size > 100000, "expected ~144k cities");

  const [chicago, paris] = geo.query([
    [41.852968, -87.72573],
    [48.836364, 2.357422],
  ]);

  assert.equal(chicago.name, "Cicero");
  assert.equal(chicago.cc, "US");
  assert.equal(chicago.admin1, "Illinois");

  assert.equal(paris.name, "Paris");
  assert.equal(paris.cc, "FR");
});

test("single get + distance is sane", async () => {
  const geo = await loadDefaultGeocoder();
  const sf = geo.nearestWithDistance([37.78674, -122.39222]);
  assert.equal(sf.record.cc, "US");
  assert.ok(sf.distanceKm >= 0 && sf.distanceKm < 50, `distance ${sf.distanceKm}`);
});

test("antimeridian: nearest crosses the ±180 seam correctly", () => {
  // Two fake places either side of the antimeridian, very close on the globe.
  const geo = Geocoder.fromRecords([
    { lat: 0, lon: 179.99, name: "East", cc: "XX" },
    { lat: 0, lon: -179.99, name: "West", cc: "XX" },
    { lat: 0, lon: 0, name: "Null Island", cc: "XX" },
  ]);
  // A query at lon 179.999 should match "East", and one at -179.999 "West".
  assert.equal(geo.nearest([0, 179.999]).name, "East");
  assert.equal(geo.nearest([0, -179.999]).name, "West");
  // A query just west of the seam at -179.991 is closer to East (179.99) than West? No—
  // -179.991 is 0.001 from -179.99 (West) and ~0.019 from 179.99 (East across seam).
  assert.equal(geo.nearest([0, -179.991]).name, "West");
});

test("haversine sanity: London–Paris ~ 343 km", () => {
  const d = haversineKm(51.5074, -0.1278, 48.8566, 2.3522);
  assert.ok(Math.abs(d - 343) < 10, `got ${d}`);
  // Unit vectors are actually unit length.
  const v = new Float64Array(3);
  latLonToUnitVector(12.3, 45.6, v);
  assert.ok(Math.abs(Math.hypot(v[0], v[1], v[2]) - 1) < 1e-12);
});

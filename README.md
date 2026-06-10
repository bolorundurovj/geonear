# geonear

Fast, **offline** reverse geocoding for Node and the browser. Give it a
latitude/longitude and it returns the nearest city — name, country, and
administrative regions — with no network calls and no API keys.

`geonear` is a TypeScript port of the Python library
[sefitz/rvgeocoder](https://github.com/sefitz/rvgeocoder) (itself based on
[thampiman/reverse-geocoder](https://github.com/thampiman/reverse-geocoder)),
rebuilt around a design that is both faster and more accurate than a naïve port.

- **~144,000 cities** bundled (GeoNames, population > 1000).
- **~200k queries/second**, ~5 µs per lookup on a laptop.
- **~110 ms** to load the dataset and build the spatial index.
- **4.3 MB** packed binary dataset (vs 7.5 MB of CSV), loaded with zero string parsing.
- Accurate **everywhere on the globe**, including across the poles and the ±180° antimeridian.
- Isomorphic: one package for **Node and browsers**. Ships ESM + `.d.ts` types.
- Zero runtime dependencies.

## Install

```bash
npm install geonear
```

## Quick start

```ts
import { loadDefaultGeocoder } from "geonear";

const geo = await loadDefaultGeocoder();

geo.nearest([48.836364, 2.357422]);
// {
//   lat: 48.85341, lon: 2.3488, name: "Paris",
//   admin1: "Ile-de-France", admin2: "Paris", cc: "FR"
// }

geo.query([
  [41.852968, -87.72573],
  [48.836364, 2.357422],
]);
// [ { name: "Cicero", admin1: "Illinois", cc: "US", ... },
//   { name: "Paris",  admin1: "Ile-de-France", cc: "FR", ... } ]
```

Coordinates are always `[latitude, longitude]` in decimal degrees, matching the
order used by the original library.

### One-off lookups

For quick scripts there are module-level helpers backed by a shared, lazily
loaded geocoder (the equivalents of rvgeocoder's `get` and `search`):

```ts
import { get, search } from "geonear";

await get([37.78674, -122.39222]); // single record
await search([
  [51.52, -0.17],
  [9.93, 76.26],
]); // array of records
```

## How it works (and why it's accurate)

The original library finds the nearest city by running a Euclidean
nearest-neighbour search directly on `(lat, lon)`. That's fast but subtly wrong:
a degree of longitude shrinks toward the poles, and the search breaks entirely
near the ±180° meridian, where `+179.99` and `-179.99` are neighbours on the
globe but maximally far apart numerically.

`geonear` projects every city onto the surface of a **unit sphere** (3D `x,y,z`)
once at load time and runs the nearest-neighbour search there. For points on a
sphere, straight-line (chord) distance is a strictly increasing function of
great-circle distance, so the nearest neighbour in 3D is _always_ the nearest
neighbour on the Earth's surface — and the search loop needs only multiplies and
adds, no trigonometry. The spatial index is a balanced **K-D tree stored in flat
typed arrays**, so it is cache-friendly and allocation-free during queries.

True great-circle distances (in km, via the haversine formula) are computed only
for the handful of results you actually ask for.

## API

### `loadDefaultGeocoder(options?): Promise<Geocoder>`

Loads the bundled GeoNames dataset and returns a ready-to-query `Geocoder`.

- **Node**: reads the packed dataset from disk inside the installed package.
- **Browser**: pass `{ url }` pointing at a served copy of `cities1000.bin`, or
  `{ data }` with the bytes you've already fetched. With a bundler that resolves
  `import.meta.url` asset URLs, no options are needed.

```ts
// Browser
const geo = await loadDefaultGeocoder({
  url: "/assets/cities1000.bin", // copy node_modules/geonear/data/cities1000.bin here
});
```

### `class Geocoder`

| Method                       | Returns                   | Description                             |
| ---------------------------- | ------------------------- | --------------------------------------- |
| `nearest(coord)`             | `GeoRecord`               | Nearest place to a single `[lat, lon]`. |
| `nearestWithDistance(coord)` | `GeoRecordWithDistance`   | Nearest place + distance in km.         |
| `nearestK(coord, k)`         | `GeoRecordWithDistance[]` | `k` nearest places, nearest-first.      |
| `query(coords)`              | `GeoRecord[]`             | Batch lookup of many coordinates.       |
| `queryWithDistance(coords)`  | `GeoRecordWithDistance[]` | Batch lookup with distances.            |
| `size`                       | `number`                  | Number of indexed places.               |

Constructors:

- `Geocoder.fromBinary(buffer)` — from a packed dataset (`ArrayBuffer`/`Uint8Array`).
- `Geocoder.fromCsv(text)` — from a CSV string with a header row.
- `Geocoder.fromRecords(records)` — from an array of `{ lat, lon, name, ... }`.

### Types

```ts
type Coordinate = readonly [number, number]; // [lat, lon]

interface GeoRecord {
  lat: number;
  lon: number;
  name: string;
  admin1: string;
  admin2: string;
  cc: string;
}

interface GeoRecordWithDistance {
  distanceKm: number;
  record: GeoRecord;
}
```

## Custom data sources

Like the original, you can supply your own places. The CSV header must contain
at least `lat`, `lon` and `name`; `admin1`, `admin2` and `cc` are optional.

```ts
import { Geocoder } from "geonear";

const geo = Geocoder.fromCsv(`lat,lon,name,admin1,admin2,cc
51.5074,-0.1278,London,England,,GB
40.7128,-74.0060,New York,New York,,US`);

geo.nearest([51.5, -0.12]).name; // "London"
```

You can also pre-pack a large custom dataset into the compact binary format with
`encodeDataset(records)` and load it later with `Geocoder.fromBinary(...)`.

## Regenerating the bundled dataset

The dataset is derived from the GeoNames `cities1000` dump. To rebuild
`data/cities1000.bin` from a source CSV (columns `lat,lon,name,admin1,admin2,cc`,
such as the `rg_cities1000.csv` produced by rvgeocoder):

```bash
npm run build:data -- path/to/rg_cities1000.csv data/cities1000.bin
```

## Scripts

```bash
npm run build        # compile TypeScript to dist/
npm test             # build + run the test suite
npm run bench        # throughput benchmark
npm run build:data   # repack the CSV dataset into the binary format
npm run lint         # ESLint over the project
npm run lint:fix     # ESLint with autofix
npm run format       # Prettier write
npm run format:check # Prettier check (no writes)
npm run typecheck    # tsc --noEmit
```

## Development & git hooks

Linting is [ESLint](https://eslint.org) (flat config + typescript-eslint) and
formatting is [Prettier](https://prettier.io). Git hooks are managed by
[Husky](https://typicode.github.io/husky/) and run automatically once you have
cloned the repo and run `npm install` (the `prepare` script installs them):

- **pre-commit** runs [lint-staged](https://github.com/lint-staged/lint-staged):
  ESLint `--fix` and Prettier on just the staged files.
- **pre-push** runs `npm run lint` followed by `npm test` (build + tests).

If hooks ever get out of sync, re-run `npm install` (or `npx husky`).

## Differences from rvgeocoder

- Spherical (3D) nearest-neighbour search → correct near the poles and antimeridian.
- Packed binary dataset → faster load, smaller footprint, no CSV parsing at runtime.
- Pure TypeScript, runs in Node **and** the browser; no SciPy/NumPy, no native build.
- The Python version's multi-process query mode is dropped: a single-threaded
  flat K-D tree is already extremely fast in JavaScript.

## Credits & license

- Port of [sefitz/rvgeocoder](https://github.com/sefitz/rvgeocoder) by Sefi Itzkovich.
- Based on [reverse-geocoder](https://github.com/thampiman/reverse-geocoder) by Ajay Thampi
  and `reverse_geocode` by Richard Penman.
- City data from [GeoNames](https://www.geonames.org/), licensed
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

Licensed under the **GNU LGPL v2.1 or later**, matching the upstream project.
See [LICENSE](./LICENSE) and [NOTICE](./NOTICE).

import type { GeoRecord } from "./types.js";

/**
 * Binary dataset format ("GNB1").
 *
 * The GeoNames cities file is ~7.5 MB of CSV that is slow to parse and wasteful
 * to keep as text. We pack it into a compact little-endian binary blob:
 *
 *  - Coordinates are stored as `int32` scaled by 1e5. GeoNames coordinates have
 *    five decimal places, so this is *exact* (no precision loss) while using
 *    4 bytes instead of a text field, and it reconstructs the original decimal
 *    value verbatim.
 *  - Each string column (name, admin1, admin2, cc) is dictionary-encoded: the
 *    unique values are stored once in a UTF-8 blob, and each row holds a small
 *    integer index into that dictionary. Administrative names and country codes
 *    repeat heavily across 144k rows, so this shrinks them dramatically.
 *
 * The result is a few megabytes that loads with no string parsing on the hot
 * path — only the matched query results are ever materialised into objects.
 */

const MAGIC = 0x31424e47; // "GNB1" little-endian
const COORD_SCALE = 100000; // 5 decimal places
const STRING_COLUMNS = ["name", "admin1", "admin2", "cc"] as const;
type StringColumn = (typeof STRING_COLUMNS)[number];

/** Source record shape accepted by the encoder / public API loaders. */
export interface RawRecord {
  lat: number;
  lon: number;
  name: string;
  admin1?: string;
  admin2?: string;
  cc?: string;
}

/**
 * A decoded dataset. Columns are kept in compact arrays; individual
 * {@link GeoRecord} objects are built lazily, only for query results.
 */
export class Dataset {
  readonly count: number;
  /** Latitudes in decimal degrees. */
  readonly lat: Float64Array;
  /** Longitudes in decimal degrees. */
  readonly lon: Float64Array;

  private readonly dicts: Record<StringColumn, string[]>;
  private readonly idx: Record<StringColumn, Int32Array>;

  constructor(
    count: number,
    lat: Float64Array,
    lon: Float64Array,
    dicts: Record<StringColumn, string[]>,
    idx: Record<StringColumn, Int32Array>,
  ) {
    this.count = count;
    this.lat = lat;
    this.lon = lon;
    this.dicts = dicts;
    this.idx = idx;
  }

  /** Build the {@link GeoRecord} for row `i`. */
  record(i: number): GeoRecord {
    return {
      lat: this.lat[i],
      lon: this.lon[i],
      name: this.dicts.name[this.idx.name[i]] ?? "",
      admin1: this.dicts.admin1[this.idx.admin1[i]] ?? "",
      admin2: this.dicts.admin2[this.idx.admin2[i]] ?? "",
      cc: this.dicts.cc[this.idx.cc[i]] ?? "",
    };
  }
}

/** Build a {@link Dataset} directly from records, without a binary round-trip. */
export function datasetFromRecords(records: RawRecord[]): Dataset {
  const n = records.length;
  const lat = new Float64Array(n);
  const lon = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    lat[i] = records[i].lat;
    lon[i] = records[i].lon;
  }
  const dicts = {} as Record<StringColumn, string[]>;
  const idx = {} as Record<StringColumn, Int32Array>;
  for (const col of STRING_COLUMNS) {
    const map = new Map<string, number>();
    const order: string[] = [];
    const indices = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      const v = ((records[i] as unknown as Record<string, unknown>)[col] as string) ?? "";
      let id = map.get(v);
      if (id === undefined) {
        id = order.length;
        map.set(v, id);
        order.push(v);
      }
      indices[i] = id;
    }
    dicts[col] = order;
    idx[col] = indices;
  }
  return new Dataset(n, lat, lon, dicts, idx);
}

// --- Encoding ------------------------------------------------------------

class ByteWriter {
  private buf: Uint8Array;
  private view: DataView;
  private pos = 0;
  constructor(initial = 1 << 16) {
    this.buf = new Uint8Array(initial);
    this.view = new DataView(this.buf.buffer);
  }
  private ensure(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let cap = this.buf.length;
    while (cap < this.pos + n) cap *= 2;
    const next = new Uint8Array(cap);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(this.buf.buffer);
  }
  u8(v: number): void {
    this.ensure(1);
    this.view.setUint8(this.pos, v);
    this.pos += 1;
  }
  u32(v: number): void {
    this.ensure(4);
    this.view.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
  }
  i32(v: number): void {
    this.ensure(4);
    this.view.setInt32(this.pos, v | 0, true);
    this.pos += 4;
  }
  bytes(b: Uint8Array): void {
    this.ensure(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
  done(): Uint8Array {
    return this.buf.subarray(0, this.pos);
  }
}

function encodeStringColumn(w: ByteWriter, values: string[]): void {
  const dict = new Map<string, number>();
  const order: string[] = [];
  const indices = new Int32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i] ?? "";
    let id = dict.get(v);
    if (id === undefined) {
      id = order.length;
      dict.set(v, id);
      order.push(v);
    }
    indices[i] = id;
  }

  const encoder = new TextEncoder();
  const encoded = order.map((s) => encoder.encode(s));
  const blobLen = encoded.reduce((a, b) => a + b.length, 0);

  w.u32(order.length); // dictionary size
  // Offsets: order.length + 1 entries delimiting each dictionary string.
  let off = 0;
  w.u32(blobLen);
  for (const e of encoded) {
    w.u32(off);
    off += e.length;
  }
  w.u32(off); // final offset == blobLen
  for (const e of encoded) w.bytes(e);

  // Index width: 1, 2, or 4 bytes depending on dictionary size.
  const width = order.length <= 0x100 ? 1 : order.length <= 0x10000 ? 2 : 4;
  w.u8(width);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i];
    if (width === 1) w.u8(v);
    else if (width === 2) {
      w.u8(v & 0xff);
      w.u8((v >> 8) & 0xff);
    } else w.u32(v);
  }
}

/** Serialise records into the compact binary dataset format. */
export function encodeDataset(records: RawRecord[]): Uint8Array {
  const w = new ByteWriter(records.length * 16 + (1 << 16));
  w.u32(MAGIC);
  w.u8(1); // version
  w.u8(0); // flags
  w.u8(0);
  w.u8(0);
  w.u32(records.length);

  for (let i = 0; i < records.length; i++) {
    w.i32(Math.round(records[i].lat * COORD_SCALE));
  }
  for (let i = 0; i < records.length; i++) {
    w.i32(Math.round(records[i].lon * COORD_SCALE));
  }
  for (const col of STRING_COLUMNS) {
    encodeStringColumn(
      w,
      records.map(
        (r) => ((r as unknown as Record<string, unknown>)[col] as string) ?? "",
      ),
    );
  }
  return w.done();
}

// --- Decoding ------------------------------------------------------------

class ByteReader {
  private view: DataView;
  private u8arr: Uint8Array;
  pos = 0;
  constructor(buf: Uint8Array) {
    this.u8arr = buf;
    this.view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  u8(): number {
    return this.view.getUint8(this.pos++);
  }
  u32(): number {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  i32(): number {
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }
  slice(len: number): Uint8Array {
    const s = this.u8arr.subarray(this.pos, this.pos + len);
    this.pos += len;
    return s;
  }
}

function decodeStringColumn(
  r: ByteReader,
  rows: number,
): { dict: string[]; idx: Int32Array } {
  const dictSize = r.u32();
  const blobLen = r.u32();
  const offsets = new Int32Array(dictSize + 1);
  for (let i = 0; i <= dictSize; i++) offsets[i] = r.u32();
  const blob = r.slice(blobLen);
  const decoder = new TextDecoder();
  const dict: string[] = new Array(dictSize);
  for (let i = 0; i < dictSize; i++) {
    dict[i] = decoder.decode(blob.subarray(offsets[i], offsets[i + 1]));
  }
  const width = r.u8();
  const idx = new Int32Array(rows);
  for (let i = 0; i < rows; i++) {
    if (width === 1) idx[i] = r.u8();
    else if (width === 2) {
      const lo = r.u8();
      const hi = r.u8();
      idx[i] = lo | (hi << 8);
    } else idx[i] = r.u32();
  }
  return { dict, idx };
}

/** Parse a binary dataset blob produced by {@link encodeDataset}. */
export function decodeDataset(input: ArrayBuffer | Uint8Array): Dataset {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  const r = new ByteReader(buf);
  const magic = r.u32();
  if (magic !== MAGIC) {
    throw new Error("geonear: not a valid dataset (bad magic number)");
  }
  const version = r.u8();
  if (version !== 1) throw new Error(`geonear: unsupported dataset version ${version}`);
  r.u8();
  r.u8();
  r.u8();
  const count = r.u32();

  const lat = new Float64Array(count);
  for (let i = 0; i < count; i++) lat[i] = r.i32() / COORD_SCALE;
  const lon = new Float64Array(count);
  for (let i = 0; i < count; i++) lon[i] = r.i32() / COORD_SCALE;

  const dicts = {} as Record<StringColumn, string[]>;
  const idx = {} as Record<StringColumn, Int32Array>;
  for (const col of STRING_COLUMNS) {
    const decoded = decodeStringColumn(r, count);
    dicts[col] = decoded.dict;
    idx[col] = decoded.idx;
  }
  return new Dataset(count, lat, lon, dicts, idx);
}

// --- CSV parsing (for custom data sources) -------------------------------

const REQUIRED = ["lat", "lon", "name"] as const;

/**
 * Parse a comma-separated data source with a header row into raw records.
 * The header must include at least `lat`, `lon` and `name`; `admin1`,
 * `admin2` and `cc` are optional and default to empty strings. This mirrors
 * the custom-stream feature of the original rvgeocoder.
 */
export function parseCsv(text: string): RawRecord[] {
  const rows = parseCsvRows(text);
  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  const colIndex: Record<string, number> = {};
  header.forEach((h, i) => (colIndex[h] = i));
  for (const req of REQUIRED) {
    if (!(req in colIndex)) {
      throw new Error(
        `geonear: CSV is missing required column "${req}". ` +
          `Header must contain at least: ${REQUIRED.join(", ")}.`,
      );
    }
  }
  const get = (row: string[], col: string): string => {
    const i = colIndex[col];
    return i === undefined || i >= row.length ? "" : row[i];
  };
  const out: RawRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length === 1 && row[0] === "") continue; // skip blank lines
    const lat = parseFloat(get(row, "lat"));
    const lon = parseFloat(get(row, "lon"));
    if (Number.isNaN(lat) || Number.isNaN(lon)) continue;
    out.push({
      lat,
      lon,
      name: get(row, "name"),
      admin1: get(row, "admin1"),
      admin2: get(row, "admin2"),
      cc: get(row, "cc"),
    });
  }
  return out;
}

/** Minimal RFC-4180-ish CSV tokenizer supporting quoted fields. */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n") {
      row.push(field);
      rows.push(row);
      field = "";
      row = [];
    } else if (c === "\r") {
      // handled by \n; ignore lone CR
    } else {
      field += c;
    }
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

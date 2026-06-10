/**
 * A static, balanced 3D K-D tree over points stored in a flat typed array.
 *
 * The tree is "implicit": rather than allocating node objects, it permutes an
 * index array so that for any subtree spanning `[lo, hi]` the median element
 * sits at `mid = (lo + hi) >> 1`, with the left subtree in `[lo, mid - 1]` and
 * the right subtree in `[mid + 1, hi]`. This keeps the whole structure in two
 * contiguous typed arrays (the caller's points + our index permutation), which
 * is extremely cache-friendly and allocation-free during queries.
 *
 * Build cost is O(n log n); a nearest-neighbour query is O(log n) on average.
 */
export class KDTree3D {
  /** Flat array of 3D points: point i is at [3i, 3i+1, 3i+2]. */
  private readonly pts: Float64Array;
  /** Index permutation defining the tree layout. */
  private readonly ids: Int32Array;
  private readonly n: number;

  // Scratch state reused across a single query to avoid allocation.
  private qx = 0;
  private qy = 0;
  private qz = 0;
  private k = 1;
  private count = 0;
  private resId: Int32Array = new Int32Array(0);
  private resD2: Float64Array = new Float64Array(0);

  /**
   * @param points Flat `Float64Array` of length `3 * n` ([x,y,z] per point).
   * @param n Number of points.
   */
  constructor(points: Float64Array, n: number) {
    if (points.length < 3 * n) {
      throw new RangeError("points array is too small for the given point count");
    }
    this.pts = points;
    this.n = n;
    this.ids = new Int32Array(n);
    for (let i = 0; i < n; i++) this.ids[i] = i;
    if (n > 0) this.build(0, n - 1, 0);
  }

  /** Number of indexed points. */
  get size(): number {
    return this.n;
  }

  // --- Build -------------------------------------------------------------

  private build(lo: number, hi: number, depth: number): void {
    // Recurse into the smaller side and loop on the larger one so the call
    // stack stays O(log n) even though the tree may be deep.
    while (lo < hi) {
      const axis = depth % 3;
      const mid = (lo + hi) >> 1;
      this.select(lo, hi, mid, axis);
      if (mid - lo > hi - mid) {
        this.build(mid + 1, hi, depth + 1);
        hi = mid - 1;
      } else {
        this.build(lo, mid - 1, depth + 1);
        lo = mid + 1;
      }
      depth++;
    }
  }

  /** Quickselect: arrange ids[lo..hi] so the element of rank `k` sits at `k`. */
  private select(lo: number, hi: number, k: number, axis: number): void {
    const ids = this.ids;
    const pts = this.pts;
    while (hi > lo) {
      // Small ranges: a couple of direct comparisons are simpler and avoid the
      // median-of-three indexing (which needs at least three elements).
      if (hi - lo < 3) {
        for (let a = lo; a < hi; a++) {
          for (let b = a + 1; b <= hi; b++) {
            if (this.coord(ids[b], axis) < this.coord(ids[a], axis)) this.swap(a, b);
          }
        }
        return;
      }
      // Median-of-three pivot for resilience against sorted input.
      const mid = (lo + hi) >> 1;
      if (this.coord(ids[mid], axis) < this.coord(ids[lo], axis)) this.swap(lo, mid);
      if (this.coord(ids[hi], axis) < this.coord(ids[lo], axis)) this.swap(lo, hi);
      if (this.coord(ids[hi], axis) < this.coord(ids[mid], axis)) this.swap(mid, hi);
      const pivot = this.coord(ids[mid], axis);
      this.swap(mid, hi - 1);
      let i = lo;
      let j = hi - 1;
      for (;;) {
        while (pts[ids[++i] * 3 + axis] < pivot) {
          /* scan up to an element >= pivot */
        }
        while (pivot < pts[ids[--j] * 3 + axis]) {
          /* scan down to an element <= pivot */
        }
        if (i >= j) break;
        this.swap(i, j);
      }
      this.swap(i, hi - 1);
      if (i >= k) hi = i - 1;
      if (i <= k) lo = i + 1;
    }
  }

  private coord(id: number, axis: number): number {
    return this.pts[id * 3 + axis];
  }

  private swap(a: number, b: number): void {
    const t = this.ids[a];
    this.ids[a] = this.ids[b];
    this.ids[b] = t;
  }

  // --- Query -------------------------------------------------------------

  /**
   * Find the index of the single nearest point to `(x, y, z)`.
   * Returns -1 if the tree is empty.
   */
  nearest(x: number, y: number, z: number): number {
    if (this.n === 0) return -1;
    this.beginQuery(x, y, z, 1);
    this.search(0, this.n - 1, 0);
    return this.resId[0];
  }

  /**
   * Find the `k` nearest points to `(x, y, z)`, sorted nearest-first.
   * Returns parallel arrays of point indices and squared chord distances.
   */
  nearestK(
    x: number,
    y: number,
    z: number,
    k: number,
  ): { ids: number[]; dist2: number[] } {
    const kk = Math.max(1, Math.min(k, this.n));
    this.beginQuery(x, y, z, kk);
    if (this.n > 0) this.search(0, this.n - 1, 0);
    const ids: number[] = new Array(this.count);
    const dist2: number[] = new Array(this.count);
    for (let i = 0; i < this.count; i++) {
      ids[i] = this.resId[i];
      dist2[i] = this.resD2[i];
    }
    return { ids, dist2 };
  }

  private beginQuery(x: number, y: number, z: number, k: number): void {
    this.qx = x;
    this.qy = y;
    this.qz = z;
    this.k = k;
    this.count = 0;
    if (this.resId.length < k) {
      this.resId = new Int32Array(k);
      this.resD2 = new Float64Array(k);
    }
  }

  /**
   * Recursive nearest-neighbour search over the subtree `[lo, hi]`.
   *
   * Visits the side of the splitting plane the query falls on first, then only
   * descends the far side when the plane is closer than the current k-th best
   * (so the far side could still hold a qualifying point). The recursion depth
   * is bounded by the tree height, ~log2(n).
   */
  private search(lo: number, hi: number, depth: number): void {
    if (lo > hi) return;

    const mid = (lo + hi) >> 1;
    const id = this.ids[mid];
    const base = id * 3;
    const dx = this.qx - this.pts[base];
    const dy = this.qy - this.pts[base + 1];
    const dz = this.qz - this.pts[base + 2];
    this.consider(id, dx * dx + dy * dy + dz * dz);

    const axis = depth % 3;
    const diff = axis === 0 ? dx : axis === 1 ? dy : dz; // query - node along axis

    let nearLo: number, nearHi: number, farLo: number, farHi: number;
    if (diff < 0) {
      nearLo = lo;
      nearHi = mid - 1;
      farLo = mid + 1;
      farHi = hi;
    } else {
      nearLo = mid + 1;
      nearHi = hi;
      farLo = lo;
      farHi = mid - 1;
    }

    this.search(nearLo, nearHi, depth + 1);
    if (diff * diff < this.cutoff()) {
      this.search(farLo, farHi, depth + 1);
    }
  }

  /** Current pruning radius squared: the k-th best distance, or +inf if not full. */
  private cutoff(): number {
    return this.count < this.k ? Infinity : this.resD2[this.count - 1];
  }

  /** Insert candidate (id, d2) into the sorted top-k buffer if it qualifies. */
  private consider(id: number, d2: number): void {
    const k = this.k;
    if (this.count < k) {
      // Insertion sort into a not-yet-full buffer.
      let i = this.count - 1;
      while (i >= 0 && this.resD2[i] > d2) {
        this.resD2[i + 1] = this.resD2[i];
        this.resId[i + 1] = this.resId[i];
        i--;
      }
      this.resD2[i + 1] = d2;
      this.resId[i + 1] = id;
      this.count++;
    } else if (d2 < this.resD2[k - 1]) {
      let i = k - 2;
      while (i >= 0 && this.resD2[i] > d2) {
        this.resD2[i + 1] = this.resD2[i];
        this.resId[i + 1] = this.resId[i];
        i--;
      }
      this.resD2[i + 1] = d2;
      this.resId[i + 1] = id;
    }
  }
}

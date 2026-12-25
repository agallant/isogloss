import { Delaunay } from 'd3-delaunay';
import { Rng, chance } from './rng.ts';

export const WORLD_W = 1000;
export const WORLD_H = 1200;

const COLS = 58;
const ROWS = 70;
const LAND_SHARE = 0.42;

export type Point = [number, number];
export type Line = Point[];

export interface Terrain {
  seed: number;
  /** Number of Voronoi cells. */
  n: number;
  x: Float64Array;
  y: Float64Array;
  /** Height above the sea: 0–1 on land, negative (down to about -1) at sea. */
  elev: Float32Array;
  land: Uint8Array;
  neighbours: number[][];
  /** Where each land cell drains to; -1 at sea. */
  down: Int32Array;
  /** Upstream area draining through each cell, in cells. */
  flow: Float32Array;
  delaunay: Delaunay<Point>;
  /** Corner points of the Voronoi cells: triangle circumcentres, as x0, y0, x1, y1… */
  corners: Float64Array;
  polygons: Line[];
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const a = chance(seed, xi, yi);
  const b = chance(seed, xi + 1, yi);
  const c = chance(seed, xi, yi + 1);
  const d = chance(seed, xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Fractal noise, roughly 0–1. */
function fbm(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x, y, seed + o * 101);
    norm += amp;
    amp *= 0.5;
    x *= 2.03;
    y *= 2.03;
  }
  return sum / norm;
}

/** Flips connected patches of `value` smaller than `min` cells. */
function removeSpecks(land: Uint8Array, neighbours: number[][], value: 0 | 1, min: number): void {
  const seen = new Uint8Array(land.length);
  for (let s = 0; s < land.length; s++) {
    if (seen[s] || land[s] !== value) continue;
    const patch = [s];
    seen[s] = 1;
    for (let k = 0; k < patch.length; k++) {
      for (const j of neighbours[patch[k]!]!) {
        if (!seen[j] && land[j] === value) {
          seen[j] = 1;
          patch.push(j);
        }
      }
    }
    if (patch.length < min) for (const i of patch) land[i] = value ? 0 : 1;
  }
}

/** Generates an archipelago: one or two main islands with mountain chains, rivers and islets. */
export function makeTerrain(seed: number): Terrain {
  const rng = new Rng(seed, 1);
  const n = COLS * ROWS;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const points: Point[] = [];
  const dx = WORLD_W / COLS;
  const dy = WORLD_H / ROWS;
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const i = r * COLS + c;
      x[i] = (c + 0.5 + (r % 2 ? 0.25 : -0.25) + rng.range(-0.3, 0.3)) * dx;
      y[i] = (r + 0.5 + rng.range(-0.3, 0.3)) * dy;
      points.push([x[i]!, y[i]!]);
    }
  }
  const delaunay = Delaunay.from(points);
  const voronoi = delaunay.voronoi([0, 0, WORLD_W, WORLD_H]);
  const neighbours = points.map((_, i) => [...delaunay.neighbors(i)]);

  // Land masses: a few soft discs, warped by noise.
  const blobs = Array.from({ length: 3 + rng.int(3) }, (_, k) => ({
    x: WORLD_W * rng.range(0.28, 0.72),
    y: WORLD_H * (k === 0 ? rng.range(0.4, 0.6) : rng.range(0.2, 0.8)),
    r: k === 0 ? rng.range(330, 420) : rng.range(150, 300),
  }));
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const px = x[i]!;
    const py = y[i]!;
    const wx = px + (fbm(px / 170, py / 170, seed + 7, 4) - 0.5) * 220;
    const wy = py + (fbm(px / 170, py / 170, seed + 8, 4) - 0.5) * 220;
    let h = -1;
    for (const b of blobs) h = Math.max(h, 1 - Math.hypot(wx - b.x, wy - b.y) / b.r);
    h += (fbm(px / 120, py / 120, seed + 9, 5) - 0.5) * 1.3;
    const edge = Math.min(px, WORLD_W - px, py, WORLD_H - py);
    raw[i] = h - Math.max(0, 1 - edge / 110) * 2;
  }
  const seaLevel = [...raw].sort((a, b) => b - a)[Math.floor(n * LAND_SHARE)]!;
  const land = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const edge = Math.min(x[i]!, WORLD_W - x[i]!, y[i]!, WORLD_H - y[i]!);
    land[i] = raw[i]! > seaLevel && edge > 30 ? 1 : 0;
  }
  removeSpecks(land, neighbours, 0, 40);
  removeSpecks(land, neighbours, 1, 7);

  // Distance from the coast, positive inland and negative at sea.
  const dist = new Float32Array(n).fill(Infinity);
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    if (neighbours[i]!.some((j) => land[j] !== land[i])) {
      dist[i] = 1;
      queue.push(i);
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k]!;
    for (const j of neighbours[i]!) {
      if (dist[j] === Infinity) {
        dist[j] = dist[i]! + 1;
        queue.push(j);
      }
    }
  }

  const elev = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const inland = Math.min(1, dist[i]! / 7);
    if (!land[i]) {
      elev[i] = -Math.min(1, dist[i]! / 12);
      continue;
    }
    // Ridged noise makes chains rather than lumps, which is what divides dialects.
    const ridge = 1 - Math.abs(2 * fbm(x[i]! / 230, y[i]! / 230, seed + 21, 3) - 1);
    const chain = Math.max(0, (ridge - 0.8) / 0.2) ** 1.3;
    const hills = fbm(x[i]! / 70, y[i]! / 70, seed + 22, 3);
    elev[i] = Math.min(1, 0.02 + inland * (0.2 * hills + 0.95 * chain));
  }

  const { down, flow } = drain(n, land, elev, neighbours);
  const corners = Float64Array.from(voronoi.circumcenters);
  const polygons = points.map((_, i) => (voronoi.cellPolygon(i) ?? []) as Line);
  return { seed, n, x, y, elev, land, neighbours, down, flow, delaunay, corners, polygons };
}

/** Routes every land cell to the sea (priority flood) and counts the area upstream of it. */
function drain(n: number, land: Uint8Array, elev: Float32Array, neighbours: number[][]) {
  const down = new Int32Array(n).fill(-1);
  const flow = new Float32Array(n);
  const done = new Uint8Array(n);
  const order: number[] = [];
  const heap = new MinHeap();
  for (let i = 0; i < n; i++) {
    if (land[i]) continue;
    done[i] = 1;
    if (neighbours[i]!.some((j) => land[j])) heap.push(i, 0);
  }
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const [i, level] = top;
    if (land[i]) order.push(i);
    for (const j of neighbours[i]!) {
      if (done[j]) continue;
      done[j] = 1;
      down[j] = i;
      heap.push(j, Math.max(level, elev[j]!));
    }
  }
  for (let k = order.length - 1; k >= 0; k--) {
    const i = order[k]!;
    flow[i]! += 1;
    flow[down[i]!]! += flow[i]!;
  }
  return { down, flow };
}

/** Binary heap of ids ordered by a number. */
export class MinHeap {
  private ids: number[] = [];
  private keys: number[] = [];

  push(id: number, key: number): void {
    let i = this.ids.length;
    this.ids.push(id);
    this.keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.keys[p]! <= key) break;
      this.ids[i] = this.ids[p]!;
      this.keys[i] = this.keys[p]!;
      i = p;
    }
    this.ids[i] = id;
    this.keys[i] = key;
  }

  pop(): [id: number, key: number] | undefined {
    const size = this.ids.length;
    if (size === 0) return undefined;
    const top: [number, number] = [this.ids[0]!, this.keys[0]!];
    const id = this.ids.pop()!;
    const key = this.keys.pop()!;
    if (size > 1) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= size - 1) break;
        if (c + 1 < size - 1 && this.keys[c + 1]! < this.keys[c]!) c++;
        if (this.keys[c]! >= key) break;
        this.ids[i] = this.ids[c]!;
        this.keys[i] = this.keys[c]!;
        i = c;
      }
      this.ids[i] = id;
      this.keys[i] = key;
    }
    return top;
  }
}

/**
 * Lines along the borders between neighbouring cells for which `divides(i, j)` holds, joined
 * into the longest runs possible. Closed runs repeat their first point.
 */
export function borderLines(t: Terrain, divides: (i: number, j: number) => boolean): Line[] {
  const { halfedges, triangles } = t.delaunay;
  // Each border is an edge between two Voronoi corners, and a corner is a Delaunay triangle.
  const links = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    const list = links.get(a);
    if (list) list.push(b);
    else links.set(a, [b]);
  };
  for (let e = 0; e < halfedges.length; e++) {
    const o = halfedges[e]!;
    if (o < e) continue;
    if (!divides(triangles[e]!, triangles[o]!)) continue;
    const a = Math.floor(e / 3);
    const b = Math.floor(o / 3);
    link(a, b);
    link(b, a);
  }
  const used = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const lines: Line[] = [];
  const trace = (start: number) => {
    for (const first of links.get(start)!) {
      if (used.has(edgeKey(start, first))) continue;
      const run = [start];
      let prev = start;
      let at = first;
      for (;;) {
        used.add(edgeKey(prev, at));
        run.push(at);
        const next = links.get(at)!;
        // Stop at ends and junctions, and when a loop closes.
        if (next.length !== 2 || at === start) break;
        const to = next[0] === prev ? next[1]! : next[0]!;
        if (used.has(edgeKey(at, to))) break;
        prev = at;
        at = to;
      }
      lines.push(run.map((k): Point => [t.corners[2 * k]!, t.corners[2 * k + 1]!]));
    }
  };
  for (const [k, list] of links) if (list.length !== 2) trace(k);
  for (const k of links.keys()) trace(k);
  return lines;
}

/** Chaikin corner cutting; keeps the ends of open lines in place. */
export function smoothLine(line: Line, rounds = 2): Line {
  let pts = line;
  for (let r = 0; r < rounds && pts.length > 2; r++) {
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const closed = first[0] === last[0] && first[1] === last[1];
    const out: Line = closed ? [] : [first];
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i]!;
      const [bx, by] = pts[i + 1]!;
      out.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25]);
      out.push([ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    out.push(closed ? out[0]! : last);
    pts = out;
  }
  return pts;
}

export function coastlines(t: Terrain): Line[] {
  return borderLines(t, (i, j) => t.land[i] !== t.land[j]).map((l) => smoothLine(l));
}

/** Contour segments at a height, interpolated across the Delaunay triangles. */
export function contour(t: Terrain, level: number): [Point, Point][] {
  const { triangles } = t.delaunay;
  const out: [Point, Point][] = [];
  for (let k = 0; k < triangles.length; k += 3) {
    const pts: Point[] = [];
    for (let e = 0; e < 3; e++) {
      const a = triangles[k + e]!;
      const b = triangles[k + ((e + 1) % 3)]!;
      const ea = t.elev[a]!;
      const eb = t.elev[b]!;
      if (ea < level === eb < level) continue;
      const f = (level - ea) / (eb - ea);
      pts.push([t.x[a]! + f * (t.x[b]! - t.x[a]!), t.y[a]! + f * (t.y[b]! - t.y[a]!)]);
    }
    if (pts.length === 2) out.push([pts[0]!, pts[1]!]);
  }
  return out;
}

/** Rivers from mouth to source, each with the flow at its mouth. */
export function rivers(t: Terrain, minFlow = 14): { line: Line; flow: number }[] {
  const up = new Map<number, number[]>();
  for (let i = 0; i < t.n; i++) {
    if (!t.land[i] || t.flow[i]! < minFlow) continue;
    const d = t.down[i]!;
    const list = up.get(d);
    if (list) list.push(i);
    else up.set(d, [i]);
  }
  const out: { line: Line; flow: number }[] = [];
  const follow = (from: number, first: number) => {
    const flow = t.flow[first]!;
    // Start at the shore, between the mouth cell and the sea cell, not in open water.
    const start: Point = t.land[from]
      ? [t.x[from]!, t.y[from]!]
      : [(t.x[from]! + t.x[first]!) / 2, (t.y[from]! + t.y[first]!) / 2];
    const line: Line = [start];
    let at: number | undefined = first;
    while (at !== undefined) {
      line.push([t.x[at]!, t.y[at]!]);
      const feeders: number[] = (up.get(at) ?? []).sort((a, b) => t.flow[b]! - t.flow[a]!);
      for (const side of feeders.slice(1)) follow(at, side);
      at = feeders[0];
    }
    if (line.length > 2) out.push({ line: smoothLine(line), flow });
  };
  for (const [d, list] of up) if (!t.land[d]) for (const i of list) follow(d, i);
  return out;
}

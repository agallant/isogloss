import { CORE } from './concepts.ts';
import { type Form, type Plan, STEPS, type World, lineage, snapshotAt } from './history.ts';
import { type Village, findContacts, stepCost } from './places.ts';
import { wordDistance } from './phon.ts';
import type { Rng } from './rng.ts';
import { type Point, type Terrain, WORLD_H, WORLD_W } from './terrain.ts';

/** Something done to the land at a moment in its history, along a line. */
export type EditKind = 'ridge' | 'strait' | 'road';
export interface Edit {
  kind: EditKind;
  step: number;
  line: Point[];
}
export const MAX_EDITS = 6;
const MAX_POINTS = 14;
/** Between the first settlers and today, with time left for something to come of it. */
export const EDIT_STEPS = { min: 4, max: STEPS - 8 };

/** What crossing the line costs, in the same units as walking across open land. */
const BARRIER = { ridge: 95, strait: 170 };
/** How near a road you must be to use it, and how much it shortens the way. */
const ROAD = { reach: 20, ease: 0.28 };

const side = (a: Point, b: Point, p: Point) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
/** Do the segments a–b and c–d cross? */
function cross(a: Point, b: Point, c: Point, d: Point): boolean {
  return side(a, b, c) > 0 !== side(a, b, d) > 0 && side(c, d, a) > 0 !== side(c, d, b) > 0;
}
function distanceTo(line: readonly Point[], [x, y]: Point): number {
  let least = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1]!, line[i]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    least = Math.min(least, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
  }
  return least;
}

/** The effort of each step between cells once the land has been changed, given the changes in order of time. */
function costWith(t: Terrain, edits: readonly Edit[]): (i: number, j: number) => number {
  const at = (i: number): Point => [t.x[i]!, t.y[i]!];
  const toll = new Map<number, number>();
  const onRoad = new Uint8Array(t.n);
  for (const { kind, line } of edits) {
    if (kind === 'road') {
      const near = Uint8Array.from({ length: t.n }, (_, i) => +(distanceTo(line, at(i)) < ROAD.reach));
      for (let i = 0; i < t.n; i++) {
        if (!near[i]) continue;
        onRoad[i] = 1;
        // A pass over new mountains or a bridge over a new strait does away with the obstacle.
        for (const j of t.neighbours[i]!) if (near[j]) toll.delete(i * t.n + j);
      }
      continue;
    }
    for (let i = 0; i < t.n; i++) {
      for (const j of t.neighbours[i]!) {
        if (line.some((p, k) => k > 0 && cross(line[k - 1]!, p, at(i), at(j)))) {
          toll.set(i * t.n + j, (toll.get(i * t.n + j) ?? 0) + BARRIER[kind]);
        }
      }
    }
  }
  return (i, j) => {
    const extra = toll.get(i * t.n + j) ?? 0;
    // Whatever came after the road and lies across it has broken it.
    if (onRoad[i] && onRoad[j] && extra === 0) return Math.hypot(t.x[i]! - t.x[j]!, t.y[i]! - t.y[j]!) * ROAD.ease;
    return stepCost(t, i, j) + extra;
  };
}

/** The same world with the land changed; everything before the first change stays as it was. */
export function withEdits(plan: Plan, edits: readonly Edit[]): Plan {
  const { terrain, places } = plan;
  const done = [...edits].sort((a, b) => a.step - b.step);
  const eras = [plan.eras[0]!];
  done.forEach((e, i) => {
    if (done[i + 1]?.step === e.step) return;
    const contacts = findContacts(terrain, places.villages, costWith(terrain, done.slice(0, i + 1)));
    eras.push({ from: e.step, contacts });
  });
  return { ...plan, eras };
}

/** Points closer than this add nothing to a stroke, and this many are plenty. */
const STROKE = { gap: 3, most: 600 };
/** A stroke with one more point, kept short enough to work with however long the finger wanders. */
export function longer(line: readonly Point[], p: Point, last = false): Point[] {
  const end = line[line.length - 1];
  if (!last && end && Math.hypot(p[0] - end[0], p[1] - end[1]) < STROKE.gap) return [...line];
  const all = line.length < STROKE.most ? line : line.filter((_, i) => i % 2 === 0);
  return [...all, p];
}

/** Points along a line, evenly apart however short its pieces are. */
export function evenly(line: readonly Point[], apart: number): Point[] {
  const out: Point[] = [];
  let left = 0;
  line.forEach(([x, y], i) => {
    const [a, b] = line[i - 1] ?? [x, y];
    const run = Math.hypot(x - a, y - b);
    let d = left;
    for (; d < run; d += apart) out.push([a + ((x - a) * d) / run, b + ((y - b) * d) / run]);
    left = d - run;
  });
  return out;
}

/** Thins a finger’s wobbly line to the points that give it its shape, inside the world. */
export function tidyLine(line: readonly Point[]): Point[] {
  const inside = line.map(
    ([x, y]): Point => [
      Math.round(Math.max(0, Math.min(WORLD_W, x))),
      Math.round(Math.max(0, Math.min(WORLD_H, y))),
    ],
  );
  let out = inside.filter((p, i) => i === 0 || p[0] !== inside[i - 1]![0] || p[1] !== inside[i - 1]![1]);
  while (out.length > MAX_POINTS) {
    // Drop the point that matters least to the shape.
    let least = Infinity;
    let at = 1;
    for (let i = 1; i < out.length - 1; i++) {
      const d = Math.abs(side(out[i - 1]!, out[i + 1]!, out[i]!));
      if (d < least) [least, at] = [d, i];
    }
    out = out.filter((_, i) => i !== at);
  }
  return out;
}

/** A line somebody might have drawn: a road between far villages, or a barrier right across the island. */
export function chanceLine(villages: readonly Village[], kind: EditKind, rng: Rng): Point[] {
  const far = ([x, y]: Point) => (v: Village) => Math.hypot(v.x - x, v.y - y);
  const v = rng.pick(villages);
  const from: Point = [v.x, v.y];
  if (kind === 'road') {
    const away = far(from);
    const there = [...villages].sort((a, b) => away(b) - away(a)).slice(0, Math.ceil(villages.length / 4));
    const to = rng.pick(there);
    return tidyLine([from, [(v.x + to.x) / 2 + rng.int(60) - 30, (v.y + to.y) / 2 + rng.int(60) - 30], [to.x, to.y]]);
  }
  // Halfway to the middle, so that it parts the island rather than trimming its edge.
  const n = villages.length;
  const middle: Point = [villages.reduce((s, o) => s + o.x, 0) / n, villages.reduce((s, o) => s + o.y, 0) / n];
  const [x, y] = [(from[0] + middle[0]) / 2, (from[1] + middle[1]) / 2];
  const turn = (rng.int(180) * Math.PI) / 180;
  const line: Point[] = [];
  for (let d = -2000; d <= 2000; d += 50) {
    const p: Point = [x + Math.cos(turn) * d, y + Math.sin(turn) * d];
    if (p[0] < 0 || p[0] > WORLD_W || p[1] < 0 || p[1] > WORLD_H) continue;
    const sway = Math.sin(d / 130 + turn * 7) * 22;
    line.push([p[0] - Math.sin(turn) * sway, p[1] + Math.cos(turn) * sway]);
  }
  return tidyLine(line);
}

export const lengthOf = (line: readonly Point[]): number =>
  line.reduce((s, p, i) => s + (i ? Math.hypot(p[0] - line[i - 1]![0], p[1] - line[i - 1]![1]) : 0), 0);

// ── In links ─────────────────────────────────────────────────────────────────────────────────

const CODE: Record<EditKind, string> = { ridge: 'r', strait: 's', road: 'p' };

/** Changes made in another order but at the same times come to the same, so they are written alike. */
export function encodeEdits(edits: readonly Edit[]): string {
  const done = [...edits].sort((a, b) => a.step - b.step);
  return done.map((e) => [CODE[e.kind] + e.step, ...e.line.map((p) => p.join('.'))].join('_')).join('-');
}

/** The highest number a world can have; the lowest is 1. */
export const MAX_SEED = 999_999;

/** The part of a link that says which world it is. */
export const worldId = (seed: number, edits: readonly Edit[]): string =>
  `#w=${seed}${edits.length > 0 ? `&e=${encodeEdits(edits)}` : ''}`;

/** Reads changes from a link, ignoring any that make no sense. */
export function decodeEdits(text: string): Edit[] {
  const out: Edit[] = [];
  for (const part of text.split('-').slice(0, MAX_EDITS)) {
    const [head = '', ...points] = part.split('_');
    const kind = (Object.keys(CODE) as EditKind[]).find((k) => CODE[k] === head[0]);
    const step = Number(head.slice(1));
    if (!kind || !Number.isInteger(step) || step < EDIT_STEPS.min || step > EDIT_STEPS.max) continue;
    if (points.length < 2 || points.length > MAX_POINTS) continue;
    const line = points.map((p) => p.split('.').map(Number));
    const fine = line.every(
      ([x, y, more]) => more === undefined && x! >= 0 && x! <= WORLD_W && y! >= 0 && y! <= WORLD_H,
    );
    if (fine) out.push({ kind, step, line: line as unknown as Point[] });
  }
  return out;
}

// ── What came of it ──────────────────────────────────────────────────────────────────────────

/** When a word’s oldest known form was made. */
const born = (f: Form) => lineage(f)[0]!.step;

/**
 * How differently each village talks in two histories of one island, from 0 to 1. What sounds the
 * same counts as the same, whenever it was made: far from a change, people coin the words they
 * would have coined anyway. Words that sound different are compared only if both come down from
 * one made before the histories parted; otherwise they are as different as can be.
 */
export function divergence(a: World, b: World, since: number, step: number): number[] {
  return a.chronicles.map((c, v) => {
    const here = snapshotAt(c, step);
    const there = snapshotAt(b.chronicles[v]!, step);
    if (!here && !there) return 0;
    if (!here || !there) return 1;
    let sum = 0;
    for (const slot of CORE) {
      const [x, y] = [here.forms[slot]!, there.forms[slot]!];
      if (x.word.key === y.word.key) continue;
      const kin = x.ety === y.ety && born(x) < since && born(y) < since;
      sum += kin ? wordDistance(x.word, y.word) : 1;
    }
    return sum / CORE.length;
  });
}

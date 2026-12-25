import { CORE, NAME_SLOT } from './concepts.ts';
import { type World, snapshotAt, stockAt } from './history.ts';
import { type Word, capitalised, wordDistance } from './phon.ts';

/** How alike the speech of every two villages is, from 0 to 1; NaN where a village is unsettled. */
export interface Likeness {
  n: number;
  at: Float32Array;
}

const memo = new Map<string, number>();
export function wordLikeness(a: Word, b: Word): number {
  if (a.key === b.key) return 1;
  const key = a.key < b.key ? `${a.key}|${b.key}` : `${b.key}|${a.key}`;
  let v = memo.get(key);
  if (v === undefined) {
    if (memo.size > 200_000) memo.clear();
    v = 1 - wordDistance(a, b);
    memo.set(key, v);
  }
  return v;
}

/** Compares the 48 most stable words, counting only pairs that share an origin. */
export function likeness(world: World, step: number): Likeness {
  const n = world.chronicles.length;
  const at = new Float32Array(n * n).fill(NaN);
  const snaps = world.chronicles.map((c) => snapshotAt(c, step)?.forms ?? null);
  for (let a = 0; a < n; a++) {
    const fa = snaps[a];
    if (!fa) continue;
    at[a * n + a] = 1;
    for (let b = a + 1; b < n; b++) {
      const fb = snaps[b];
      if (!fb) continue;
      let sum = 0;
      for (const slot of CORE) {
        const x = fa[slot]!;
        const y = fb[slot]!;
        if (x.ety === y.ety) sum += wordLikeness(x.word, y.word);
      }
      at[a * n + b] = at[b * n + a] = sum / CORE.length;
    }
  }
  return { n, at };
}

/** A join in the family tree: two groups of villages, and how alike they are on average. */
export interface Join {
  left: TreeNode;
  right: TreeNode;
  likeness: number;
  villages: number[];
}
export type TreeNode = Join | { village: number; villages: number[] };
export const isJoin = (t: TreeNode): t is Join => 'left' in t;

/** Groups villages from the bottom up, always joining the two groups most alike on average. */
export function familyTree(l: Likeness): TreeNode[] {
  const { n } = l;
  const nodes = new Map<number, TreeNode>();
  for (let i = 0; i < n; i++) {
    if (!Number.isNaN(l.at[i * n + i]!)) nodes.set(i, { village: i, villages: [i] });
  }
  const sim = l.at.slice();
  const active = [...nodes.keys()];
  while (active.length > 1) {
    let best = -1;
    let a = 0;
    let b = 0;
    for (let i = 0; i < active.length; i++) {
      const row = active[i]! * n;
      for (let j = i + 1; j < active.length; j++) {
        const v = sim[row + active[j]!]!;
        if (v > best) {
          best = v;
          a = active[i]!;
          b = active[j]!;
        }
      }
    }
    if (best <= 0.02) break; // Nothing left in common: separate stocks.
    const left = nodes.get(a)!;
    const right = nodes.get(b)!;
    const wa = left.villages.length;
    const wb = right.villages.length;
    for (const k of active) {
      if (k === a || k === b) continue;
      const v = (sim[a * n + k]! * wa + sim[b * n + k]! * wb) / (wa + wb);
      sim[a * n + k] = sim[k * n + a] = v;
    }
    nodes.set(a, {
      left,
      right,
      likeness: best,
      villages: [...left.villages, ...right.villages],
    });
    nodes.delete(b);
    active.splice(active.indexOf(b), 1);
  }
  return [...nodes.values()];
}

export interface Language {
  id: number;
  name: string;
  villages: number[];
  /** The village whose speech is most like everyone else's. */
  centre: number;
  proto: number;
}

/**
 * Where one language ends and the next begins is a choice, not a fact: `threshold` is how alike
 * two groups must be to count as one.
 */
export function languages(
  world: World,
  step: number,
  l: Likeness,
  tree: TreeNode[],
  threshold: number,
): Language[] {
  const groups: number[][] = [];
  const cut = (t: TreeNode) => {
    if (isJoin(t) && t.likeness < threshold) {
      cut(t.left);
      cut(t.right);
    } else groups.push(t.villages);
  };
  tree.forEach(cut);
  groups.sort((a, b) => b.length - a.length || a[0]! - b[0]!);
  return groups.map((villages, id) => {
    let centre = villages[0]!;
    let most = -1;
    for (const a of villages) {
      const total = villages.reduce((sum, b) => sum + l.at[a * l.n + b]!, 0);
      if (total > most) {
        most = total;
        centre = a;
      }
    }
    return {
      id,
      name: languageName(villageName(world, centre, step)),
      villages,
      centre,
      proto: stockAt(world.chronicles[centre]!, step),
    };
  });
}

export function villageName(world: World, place: number, step: number): string {
  const snap = snapshotAt(world.chronicles[place]!, step);
  return snap ? capitalised(snap.forms[NAME_SLOT]!.word) : 'Unsettled land';
}

export function languageName(village: string): string {
  // Drop a final vowel, then add an ending that sounds like English for a language.
  const stem = village.normalize('NFD').replace(/[aeiou][\u0300-\u036f]*$/i, '').normalize('NFC');
  const base = stem.length >= 2 ? stem : village;
  return base + (/(sh|ch|s|z|zh|j)$/.test(base) ? 'ic' : 'ish');
}

export interface Palette {
  /** Position of each village's speech in a plane, at a step; [0, 0] is undifferentiated. */
  at: (village: number, step: number) => [number, number, number];
}

/**
 * Colours that mean something: villages that share innovations get similar colours, so a dialect
 * chain shows as a gradient and a language border as a jump. Each innovation pushes the villages
 * that have it in a fixed direction, chosen (by principal components of who ended up with what)
 * so that the directions spread today's villages as widely as possible.
 */
export function makePalette(world: World, endStep: number): Palette {
  const n = world.chronicles.length;
  const waves = new Map<number, number>();
  const weights: number[] = world.protos.map(() => 2.6);
  for (const w of world.waves) {
    if (w.kind === 'syntax') continue;
    waves.set(w.id, weights.length);
    weights.push(w.kind === 'sound' ? 1 : 0.4);
  }
  const m = weights.length;
  const has = world.chronicles.map((c) => {
    const row = new Float32Array(m);
    const proto = stockAt(c, endStep);
    if (proto >= 0) row[proto] = weights[proto]!;
    for (const { wave, step, until } of c.waves) {
      const k = waves.get(wave.id);
      if (k !== undefined && step <= endStep && (until ?? Infinity) > endStep) row[k] = weights[k]!;
    }
    return row;
  });
  const mean = new Float32Array(m);
  for (const row of has) row.forEach((v, k) => (mean[k]! += v / n));

  // Leading directions, by power iteration on the covariance.
  const axes: Float32Array[] = [];
  for (let a = 0; a < 3; a++) {
    let dir = Float32Array.from({ length: m }, (_, k) => Math.sin(k * 12.9898 + a * 78.233) + 0.01);
    for (let round = 0; round < 40; round++) {
      const next = new Float32Array(m);
      for (const row of has) {
        let dot = 0;
        for (let k = 0; k < m; k++) dot += (row[k]! - mean[k]!) * dir[k]!;
        for (let k = 0; k < m; k++) next[k]! += dot * (row[k]! - mean[k]!);
      }
      for (const old of axes) {
        let dot = 0;
        for (let k = 0; k < m; k++) dot += next[k]! * old[k]!;
        for (let k = 0; k < m; k++) next[k]! -= dot * old[k]!;
      }
      const size = Math.hypot(...next) || 1;
      dir = next.map((v) => v / size);
    }
    axes.push(dir);
  }
  const centre = axes.map((dir) => dir.reduce((sum, d, k) => sum + d * mean[k]!, 0));
  // Scale each axis by its typical spread, so the colour wheel is used all the way round.
  const spread = axes.map((dir, a) => {
    let sum = 0;
    for (const row of has) {
      let dot = -centre[a]!;
      for (let k = 0; k < m; k++) dot += row[k]! * dir[k]!;
      sum += dot * dot;
    }
    return Math.sqrt(sum / n) || 1;
  });

  // Running sums per village, so a colour at any step is a lookup.
  const steps = endStep + 1;
  const table = world.chronicles.map((c) => {
    const rows = new Float32Array(steps * 3);
    const add = (from: number, until: number, k: number) => {
      for (let s = Math.max(0, from); s < Math.min(steps, until); s++) {
        for (let a = 0; a < 3; a++) rows[s * 3 + a]! += axes[a]![k]! * weights[k]!;
      }
    };
    c.stock.forEach((s, i) => add(s.step, c.stock[i + 1]?.step ?? Infinity, s.proto));
    for (const w of c.waves) {
      const k = waves.get(w.wave.id);
      if (k !== undefined) add(w.step, w.until ?? Infinity, k);
    }
    for (let s = 0; s < steps; s++) {
      // Early on nobody has anything, so ease the centre in with time instead of jumping.
      const grown = 0.25 + (0.75 * s) / Math.max(1, endStep);
      for (let a = 0; a < 3; a++) {
        rows[s * 3 + a] = (rows[s * 3 + a]! - centre[a]! * grown) / spread[a]!;
      }
    }
    return rows;
  });
  return {
    at: (village, step) => {
      const rows = table[village]!;
      const s = Math.min(endStep, Math.max(0, step)) * 3;
      return [rows[s]!, rows[s + 1]!, rows[s + 2]!];
    },
  };
}

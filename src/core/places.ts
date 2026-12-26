import { chance } from './rng.ts';
import { MinHeap, type Terrain } from './terrain.ts';

/** What the land is like around a village; decides what the founders name it after. */
export type Setting = 'coast' | 'river' | 'mountain' | 'forest' | 'plain';

export interface Village {
  id: number;
  cell: number;
  x: number;
  y: number;
  setting: Setting;
}

/** For each village, the others it deals with, and how much: 1 is next door, 0 is never. */
export type Contacts = { to: number; weight: number; cost: number }[][];

export interface Places {
  villages: Village[];
  /** Which village each cell belongs to; -1 at sea. */
  owner: Int16Array;
}

const TARGET = 116;
const SPACING = 47;
/** Travel cost at which contact falls to about a third. */
const REACH = 62;

export function placeVillages(t: Terrain): Places {
  const score = new Float32Array(t.n);
  const cells: number[] = [];
  for (let i = 0; i < t.n; i++) {
    if (!t.land[i] || t.elev[i]! > 0.5) continue;
    const river = Math.min(1, t.flow[i]! / 60);
    const coast = t.neighbours[i]!.some((j) => !t.land[j]) ? 0.35 : 0;
    score[i] = 0.5 + river * 0.6 + coast - t.elev[i]! * 0.9 + chance(t.seed, 41, i) * 0.6;
    cells.push(i);
  }
  cells.sort((a, b) => score[b]! - score[a]!);
  const chosen: number[] = [];
  for (const i of cells) {
    if (chosen.length >= TARGET) break;
    if (chosen.every((j) => Math.hypot(t.x[i]! - t.x[j]!, t.y[i]! - t.y[j]!) >= SPACING)) chosen.push(i);
  }
  const villages = chosen.map((cell, id): Village => {
    const e = t.elev[cell]!;
    const setting: Setting = t.neighbours[cell]!.some((j) => !t.land[j])
      ? 'coast'
      : t.flow[cell]! >= 14
        ? 'river'
        : e > 0.26
          ? 'mountain'
          : chance(t.seed, 42, cell) < 0.5
            ? 'forest'
            : 'plain';
    return { id, cell, x: t.x[cell]!, y: t.y[cell]!, setting };
  });

  // Every cell belongs to the village it is quickest to walk to.
  const owner = new Int16Array(t.n).fill(-1);
  const best = new Float32Array(t.n).fill(Infinity);
  const heap = new MinHeap();
  for (const v of villages) {
    best[v.cell] = 0;
    owner[v.cell] = v.id;
    heap.push(v.cell, 0);
  }
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const [i, d] = top;
    if (d > best[i]! + 1e-3) continue;
    for (const j of t.neighbours[i]!) {
      const nd = d + stepCost(t, i, j);
      if (nd < best[j]!) {
        best[j] = nd;
        owner[j] = owner[i]!;
        heap.push(j, nd);
      }
    }
  }
  for (let i = 0; i < t.n; i++) if (!t.land[i]) owner[i] = -1;
  return { villages, owner };
}

/** The effort of going from one cell to the next, on foot or by boat. */
export function stepCost(t: Terrain, i: number, j: number): number {
  const d = Math.hypot(t.x[i]! - t.x[j]!, t.y[i]! - t.y[j]!);
  const a = t.land[i];
  const b = t.land[j];
  if (a && b) {
    const climb = Math.max(0, (t.elev[i]! + t.elev[j]!) / 2 - 0.16);
    return d * (1 + 11 * climb);
  }
  // Getting into a boat is the hard part; after that water is quicker than you'd think.
  return d * (a || b ? 2.2 : 1.1);
}

/** Works out who is in touch with whom by finding the cheapest route between villages. */
export function findContacts(
  t: Terrain,
  villages: readonly Village[],
  cost: (i: number, j: number) => number = (i, j) => stepCost(t, i, j),
): Contacts {
  const at = new Map(villages.map((v) => [v.cell, v.id]));
  const limit = REACH * 4.5;
  const contacts: Contacts = villages.map(() => []);
  const dist = new Float32Array(t.n);
  for (const v of villages) {
    dist.fill(Infinity);
    dist[v.cell] = 0;
    const heap = new MinHeap();
    heap.push(v.cell, 0);
    const met: { to: number; cost: number }[] = [];
    for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
      const [i, d] = top;
      if (d > dist[i]! + 1e-3) continue;
      if (d > limit || met.length >= 7) break;
      const other = at.get(i);
      if (other !== undefined && other !== v.id) {
        met.push({ to: other, cost: d });
        // Beyond a neighbour lies the neighbour's business: news from there comes through them.
        continue;
      }
      for (const j of t.neighbours[i]!) {
        const nd = d + cost(i, j);
        if (nd < dist[j]!) {
          dist[j] = nd;
          heap.push(j, nd);
        }
      }
    }
    for (const m of met) contacts[v.id]!.push({ ...m, weight: Math.exp(-m.cost / REACH) });
  }
  // Contact goes both ways, even when one side has nearer friends.
  contacts.forEach((list, from) => {
    for (const c of list) {
      const back = contacts[c.to]!;
      if (!back.some((b) => b.to === from)) back.push({ to: from, cost: c.cost, weight: c.weight });
    }
  });
  return contacts;
}

/** Cheapest travel cost between every pair of villages, going from neighbour to neighbour. */
export function travelCosts(contacts: Contacts): Float32Array[] {
  return contacts.map((_, from) => {
    const dist = new Float32Array(contacts.length).fill(Infinity);
    dist[from] = 0;
    const heap = new MinHeap();
    heap.push(from, 0);
    for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
      const [i, d] = top;
      if (d > dist[i]! + 1e-3) continue;
      for (const c of contacts[i]!) {
        if (d + c.cost < dist[c.to]!) {
          dist[c.to] = d + c.cost;
          heap.push(c.to, d + c.cost);
        }
      }
    }
    return dist;
  });
}

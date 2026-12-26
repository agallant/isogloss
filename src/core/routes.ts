import { type Form, How, type World, contactsAt, lineage } from './history.ts';
import type { Contacts, Village } from './places.ts';
import { MinHeap, type Point } from './terrain.ts';

/** The villages a line drawn on the map passes, in order. */
export function villagesAlong(
  line: readonly Point[],
  villages: readonly Village[],
  settled: (id: number) => boolean,
  reach = 50,
): number[] {
  const out: number[] = [];
  const visit = (x: number, y: number) => {
    let best = -1;
    let least = reach;
    for (const v of villages) {
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < least && settled(v.id)) {
        least = d;
        best = v.id;
      }
    }
    if (best >= 0 && !out.includes(best)) out.push(best);
  };
  line.forEach(([x, y], i) => {
    const [px, py] = line[i - 1] ?? [x, y];
    // A quick finger leaves gaps between points; look along them too.
    const n = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 12));
    for (let k = 1; k <= n; k++) visit(px + ((x - px) * k) / n, py + ((y - py) * k) / n);
  });
  return out;
}

/** The easiest way on foot or by boat from one village to another, or [] if there is none. */
export function wayBetween(
  contacts: Contacts,
  from: number,
  to: number,
  settled: (id: number) => boolean,
): number[] {
  const dist = new Float64Array(contacts.length).fill(Infinity);
  const prev = new Int32Array(contacts.length).fill(-1);
  const heap = new MinHeap();
  dist[from] = 0;
  heap.push(from, 0);
  for (let top = heap.pop(); top !== undefined; top = heap.pop()) {
    const [i, d] = top;
    if (i === to) break;
    if (d > dist[i]! + 1e-3) continue;
    for (const c of contacts[i]!) {
      if (!settled(c.to) || d + c.cost >= dist[c.to]!) continue;
      dist[c.to] = d + c.cost;
      prev[c.to] = i;
      heap.push(c.to, d + c.cost);
    }
  }
  if (dist[to] === Infinity) return [];
  const way = [to];
  while (way[0] !== from) way.unshift(prev[way[0]!]!);
  return way;
}

/** What separates two villages' forms of one word: the laws only one side went through. */
export interface Crossing {
  /** Different words altogether, or the same word changed differently. */
  kind: 'same' | 'word' | 'sound';
  /** Laws only the second, or only the first, went through. */
  gained: Form[];
  left: Form[];
  /** Both went through the same laws and nothing else, only not in the same order. */
  order: boolean;
}

export function crossing(a: Form, b: Form): Crossing {
  if (a.word.key === b.word.key && a.ety === b.ety) return { kind: 'same', gained: [], left: [], order: false };
  if (a.ety !== b.ety) return { kind: 'word', gained: [], left: [], order: false };
  const [one, two] = [lineage(a), lineage(b)];
  const isLaw = (x: Form) => x.how === How.Law;
  const mine = one.filter(isLaw);
  const theirs = two.filter(isLaw);
  const only = (from: Form[], other: Form[]) =>
    from.filter((x) => !other.some((y) => y.wave!.law === x.wave!.law));
  // Borrowing and levelling can reshape a word too, without any law.
  const reshaped = (from: Form[], other: Form[]) =>
    from.some((x) => !isLaw(x) && x.prev && x.prev.word.key !== x.word.key && !other.includes(x));
  const names = (list: Form[]) => list.map((x) => x.wave!.law!.id);
  const order =
    names(mine).join() !== names(theirs).join() &&
    names(mine).sort().join() === names(theirs).sort().join() &&
    !reshaped(one, two) &&
    !reshaped(two, one);
  return { kind: 'sound', gained: only(theirs, mine), left: only(mine, theirs), order };
}

/** A walk worth taking: right across the island. `pick` chooses among the ends, from 0 to 1. */
export function longWalk(world: World, step: number, pick: number): number[] {
  const settled = (id: number) => {
    const f = world.chronicles[id]!.founded;
    return f >= 0 && f <= step;
  };
  const ids = world.places.villages.filter((v) => settled(v.id));
  const from = ids[Math.floor(pick * ids.length)];
  if (!from) return [];
  const far = [...ids].sort(
    (a, b) => Math.hypot(b.x - from.x, b.y - from.y) - Math.hypot(a.x - from.x, a.y - from.y),
  );
  // People can only take the roads there are by then.
  const contacts = contactsAt(world, step);
  for (const to of far) {
    const way = wayBetween(contacts, from.id, to.id, settled);
    if (way.length > 0) return way;
  }
  return [from.id];
}

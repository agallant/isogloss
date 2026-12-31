/**
 * The two things historical linguists do with languages nobody wrote down. They lay two of them
 * side by side and look for sounds that answer each other regularly, and they work out which
 * changes, in which order, lead from an older form of a language to a later one.
 */
import { CONCEPTS, CORE, SLOTS } from './concepts.ts';
import { type Form, How, STEPS, type World, formAt, lineage, snapshotAt } from './history.ts';
import { LAWS, type Law } from './laws.ts';
import { type Seg, type Word, align, segDistance } from './phon.ts';
import { Rng } from './rng.ts';

// ── Side by side ─────────────────────────────────────────────────────────────────────────────

/** A sound in one village that answers another in the other. Null means nothing is there at all. */
export interface Answer {
  a: Seg | null;
  b: Seg | null;
  /** The words it happens in. */
  slots: number[];
  /** Where in the word it always happens, if only in one place. */
  where: 'start' | 'end' | null;
}
export interface Comparison {
  /** Words handed down in both villages from one origin. */
  shared: number[];
  /** Words that have an origin in common only because somebody borrowed them. */
  borrowed: number[];
  /** Of all the words compared. */
  of: number;
  /** Differences that happen again and again, most frequent first. */
  regular: Answer[];
  /** Pairs seen just once or twice: too few to show anything. */
  stray: number;
  /** How often sounds are simply the same. */
  same: number;
}

/** How often a pair of sounds must turn up before it can't be chance. */
export const OFTEN = 3;

/** Whether two words of one origin are shared because one was borrowed, from strangers or relatives, not handed down from speech both once had. */
export function wasBorrowed(p: Form, q: Form): boolean {
  const [a, b] = [lineage(p), lineage(q)];
  // What happened before they parted, borrowing included, happened to both.
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return [...a.slice(i), ...b.slice(i)].some((x) => x.how === How.Loan || x.how === How.Spread);
}

export function compareSpeech(world: World, a: number, b: number, step: number): Comparison | null {
  const [x, y] = [a, b].map((v) => snapshotAt(world.chronicles[v]!, step)?.forms);
  if (!x || !y) return null;
  const pairs = new Map<string, Answer & { edges: Set<string> }>();
  const out: Comparison = { shared: [], borrowed: [], of: CONCEPTS.length, regular: [], stray: 0, same: 0 };
  for (let slot = 0; slot < CONCEPTS.length; slot++) {
    const [p, q] = [x[slot]!, y[slot]!];
    if (p.ety !== q.ety) continue;
    if (wasBorrowed(p, q)) {
      out.borrowed.push(slot);
      continue;
    }
    out.shared.push(slot);
    // Laid out the same way round whichever is asked for first, as there can be several ways that are as good.
    const line = a <= b ? align(p.word, q.word).pairs : align(q.word, p.word).pairs.map(([t, s]) => [s, t] as const);
    line.forEach(([s, t], i) => {
      if (s === t) {
        out.same++;
        return;
      }
      const key = `${s}/${t}`;
      let pair = pairs.get(key);
      if (!pair) pairs.set(key, (pair = { a: s, b: t, slots: [], where: null, edges: new Set() }));
      if (pair.slots[pair.slots.length - 1] !== slot) pair.slots.push(slot);
      pair.edges.add(i === 0 ? 'start' : i === line.length - 1 ? 'end' : 'middle');
    });
  }
  for (const { edges, ...pair } of pairs.values()) {
    if (pair.slots.length < OFTEN) {
      out.stray++;
      continue;
    }
    const [edge] = edges;
    if (edges.size === 1 && edge !== 'middle') pair.where = edge as 'start' | 'end';
    out.regular.push(pair);
  }
  const far = ({ a: s, b: t }: Answer) => (s === null || t === null ? 1 : segDistance(s, t));
  out.regular.sort((p, q) => q.slots.length - p.slots.length || far(q) - far(p));
  return out;
}

// ── The missing years ────────────────────────────────────────────────────────────────────────

export interface Missing {
  place: number;
  /** When the older words were heard. */
  step: number;
  words: { slot: number; old: Word; now: Word }[];
  /** What really happened, in order. */
  laws: Law[];
  /** The changes to choose from: the real ones and others that could have happened. */
  offered: Law[];
}

export const runLaws = (laws: readonly Law[], w: Word): Word => laws.reduce((now, l) => l.run(now), w);

/** Whether a set of changes leads from every old word to the one said today. */
export const explains = (m: Missing, laws: readonly Law[]): boolean =>
  m.words.every((x) => runLaws(laws, x.old).key === x.now.key);

/** The same world and number always give the same puzzle. Null if the world has none to offer. */
export function makeMissing(world: World, n: number): Missing | null {
  // The first few are shorter, for getting the hang of it.
  const want = n < 2 ? 2 : n < 5 ? 3 : 4;
  let easy: Missing | null = null;
  for (let k = 0; k < 120; k++) {
    const found = attempt(world, new Rng(world.seed, 130, n, k), want);
    // Best is one where the order makes a difference, as it does in life.
    if (found && !explains(found, [...found.laws].reverse())) return found;
    easy ??= found;
  }
  return easy;
}

function attempt(world: World, rng: Rng, want: number): Missing | null {
  const place = rng.int(world.chronicles.length);
  const c = world.chronicles[place]!;
  // The last few changes that really did something here, back to where there are as many as wanted.
  const heard = c.waves.filter((x) => x.wave.law && x.until === undefined && x.step > c.founded);
  const all: Law[] = [];
  let step = STEPS;
  let words: Missing['words'] = [];
  for (let i = heard.length - 1; i >= 0; i--) {
    const { law } = heard[i]!.wave;
    // Changes of one step can't be told apart from outside, so they are taken together.
    all.unshift(law!);
    step = heard[i]!.step - 1;
    if (i > 0 && heard[i - 1]!.step === step + 1) continue;
    words = CORE.flatMap((slot) => {
      const old = formAt(world, place, slot, step);
      const now = formAt(world, place, slot, STEPS)!;
      if (!old || SLOTS[slot]!.concept !== slot || runLaws(all, old.word).key !== now.word.key) return [];
      return lineage(now).some((f) => f.step > step && f.how !== How.Law) ? [] : [{ slot, old: old.word, now: now.word }];
    });
    const busy = all.filter((_, at) => words.some((w) => matters(all, at, w.old)));
    if (busy.length >= want) break;
  }
  const laws = all.filter((_, at) => words.some((w) => matters(all, at, w.old)));
  if (laws.length !== want || new Set(laws).size !== want || step <= c.founded) return null;
  words = words.filter((w) => runLaws(laws, w.old).key === w.now.key);

  // A few words for each change, and one or two that it leaves alone, which say as much.
  const chosen = new Set<(typeof words)[number]>();
  for (let at = 0; at < laws.length; at++) {
    const shown = rng.shuffle(words.filter((w) => matters(laws, at, w.old)));
    if (shown.length < 2) return null;
    shown.slice(0, 2).forEach((w) => chosen.add(w));
  }
  for (const w of rng.shuffle([...words])) if (chosen.size < 8) chosen.add(w);
  const shown = [...chosen].sort((a, b) => a.slot - b.slot);
  if (shown.length < 6) return null;

  // Others that would do something to these words too, or they would be ruled out at a glance.
  const others = rng
    .shuffle(LAWS.filter((l) => !laws.includes(l)))
    .filter((l) => shown.some((w) => l.run(w.old).key !== w.old.key));
  if (others.length < 4) return null;
  const offered = rng.shuffle([...laws, ...others.slice(0, want + 2)]);
  return { place, step, words: shown, laws, offered };
}

/** Whether leaving out one of the changes would make a difference to a word. */
function matters(laws: readonly Law[], at: number, w: Word): boolean {
  return runLaws(laws, w).key !== runLaws([...laws.slice(0, at), ...laws.slice(at + 1)], w).key;
}

/** The first change that is wrong, counting from the oldest, and what should have been there. */
export function firstWrong(m: Missing, laws: readonly Law[]): { at: number; law: Law | null } | null {
  if (explains(m, laws)) return null;
  const at = m.laws.findIndex((l, i) => laws[i] !== l);
  return at < 0 ? { at: m.laws.length, law: null } : { at, law: m.laws[at]! };
}

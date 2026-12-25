/**
 * Three puzzles from the working life of a linguist, made from a world’s own history. None is
 * ever offered unless it has been checked to have an answer that can be reasoned out.
 */
import { CONCEPTS, NAME_SLOT } from './concepts.ts';
import { type Form, How, STEPS, type World, formAt, lineage } from './history.ts';
import { type Word, isV, makeWord, plain, segDistance, wordDistance } from './phon.ts';
import { Rng } from './rng.ts';
import { type Literacy, type Page, type Script, values } from './writing.ts';

/** Someone at the door: which village are they from? */
export interface Stranger {
  kind: 'stranger';
  village: number;
  /** Words you may ask for, and how many of them. */
  offered: number[];
  questions: number;
  /** The fewest that can settle it. */
  par: number;
  /** Villages that say every offered word the same way, so are just as right. */
  right: number[];
}

/** Words for one thing from related languages: which older word did they all come from? */
export interface Ancestor {
  kind: 'ancestor';
  slot: number;
  daughters: { place: number; form: Form }[];
  options: Word[];
  answer: number;
}

/** A word cut in stone, and some names whose sound is known: what does the stone say? */
export interface Stone {
  kind: 'stone';
  place: number;
  script: number;
  page: Page;
  /** Words you can already read. */
  known: number[];
  target: number;
  options: number[];
  answer: number;
}

export type Puzzle = Stranger | Ancestor | Stone;
export type PuzzleKind = Puzzle['kind'];
export const PUZZLE_KINDS: readonly PuzzleKind[] = ['stranger', 'ancestor', 'stone'];

/** Makes a puzzle of a kind; the same world and number always give the same one. Null if the world has none. */
export function makePuzzle(world: World, writing: Literacy, kind: PuzzleKind, n: number): Puzzle | null {
  for (let k = 0; k < 400; k++) {
    const rng = new Rng(world.seed, 120, PUZZLE_KINDS.indexOf(kind), n, k);
    const p =
      kind === 'stranger' ? stranger(world, rng) : kind === 'ancestor' ? ancestor(world, rng) : stone(writing, rng);
    if (p) return p;
  }
  return null;
}

// ── The stranger ─────────────────────────────────────────────────────────────────────────────

/** The villages that would give these answers. */
export function suspects(world: World, village: number, asked: readonly number[]): number[] {
  const says = asked.map((s) => formAt(world, village, s, STEPS)!.word.key);
  return world.chronicles.flatMap((_, v) =>
    asked.every((s, i) => formAt(world, v, s, STEPS)!.word.key === says[i]) ? [v] : [],
  );
}

/** Asks whatever narrows it down most each time, and returns the questions needed. */
export function bestQuestions(world: World, village: number, offered: readonly number[], most: number): number[] {
  const asked: number[] = [];
  let left = world.chronicles.length;
  while (asked.length < most) {
    const next = offered
      .filter((s) => !asked.includes(s))
      .map((s) => ({ s, n: suspects(world, village, [...asked, s]).length }))
      .sort((a, b) => a.n - b.n)[0];
    if (!next || next.n === left) break;
    asked.push(next.s);
    left = next.n;
  }
  return asked;
}

/** The fewest of the offered questions that can leave no more than `least` villages. */
function fewestQuestions(world: World, village: number, offered: readonly number[], least: number, most: number): number {
  const enough = (asked: number[], from: number, more: number): boolean =>
    more === 0
      ? suspects(world, village, asked).length <= least
      : offered.some((s, i) => i >= from && enough([...asked, s], i + 1, more - 1));
  for (let k = 1; k < most; k++) if (enough([], 0, k)) return k;
  return most;
}

function stranger(world: World, rng: Rng): Stranger | null {
  const village = rng.int(world.chronicles.length);
  const offered = rng.shuffle(CONCEPTS.map((_, i) => i)).slice(0, 10);
  const right = suspects(world, village, offered);
  if (right.length > 2) return null;
  const best = bestQuestions(world, village, offered, 4);
  // Four well-chosen questions must be enough, one of them never; the player gets a spare.
  if (best.length < 2 || suspects(world, village, best).length > right.length) return null;
  return { kind: 'stranger', village, offered, questions: 5, par: fewestQuestions(world, village, offered, right.length, best.length), right };
}

// ── The ancestor ─────────────────────────────────────────────────────────────────────────────

/** What a word would have become in a village, had it been there from the start. */
export function descend(world: World, place: number, w: Word): Word {
  let now = w;
  for (const { wave, until } of world.chronicles[place]!.waves) {
    if (wave.law && until === undefined) now = wave.law.run(now);
  }
  return now;
}

/** The laws that changed a word on its way to a village, in order. */
export const lawsIn = (f: Form): Form[] => lineage(f).filter((x) => x.how === How.Law);

/** What an older word becomes by the changes the player is shown, which leave out those that did nothing. */
export const byShownLaws = (f: Form, w: Word): Word => lawsIn(f).reduce((now, x) => x.wave!.law!.run(now), w);

function ancestor(world: World, rng: Rng): Ancestor | null {
  const k = rng.int(world.protos.length);
  const proto = world.protos[k]!;
  const slot = rng.int(CONCEPTS.length);
  const root = proto.words[slot]!;
  if (root.s.length < 3) return null;
  // Only plain descent, untouched by borrowing or regularising, is fair evidence.
  const fair = world.chronicles.flatMap((_, place) => {
    const form = formAt(world, place, slot, STEPS)!;
    const line = lineage(form);
    if (line[0]!.how !== How.Root || line[0]!.word.key !== root.key) return [];
    if (line.some((f, i) => i > 0 && f.how !== How.Law)) return [];
    return descend(world, place, root).key === form.word.key ? [{ place, form }] : [];
  });
  if (fair.length < 3) return null;
  // Daughters as unlike each other as possible, so each adds something.
  const daughters = [rng.pick(fair)];
  while (daughters.length < 4) {
    const next = fair
      .map((c) => ({ c, d: Math.min(...daughters.map((o) => wordDistance(o.form.word, c.form.word))) }))
      .sort((a, b) => b.d - a.d)[0]!;
    if (next.d <= 0) break;
    daughters.push(next.c);
  }
  if (daughters.length < 3) return null;
  // If one of them still says the old word, there is nothing to work out.
  if (daughters.some((d) => d.form.word.key === root.key)) return null;

  const wrong = new Map<string, Word>();
  // Wrong by the village’s whole history, and by the part of it that is shown as evidence.
  const fails = (w: Word) =>
    daughters.some((d) => descend(world, d.place, w).key !== d.form.word.key) &&
    daughters.some((d) => byShownLaws(d.form, w).key !== d.form.word.key);
  const consider = (s: number[], stress: number) => {
    if (!s.some(isV)) return;
    const w = makeWord(s, stress);
    if (w.key !== root.key && !wrong.has(w.key) && fails(w)) wrong.set(w.key, w);
  };
  root.s.forEach((x, i) => {
    const pool = [...(isV(x) ? proto.vowels : proto.consonants)];
    // What the daughters have in the same place is what a hasty guess would choose.
    for (const d of daughters) {
      const y = d.form.word.s[i];
      if (y !== undefined && isV(y) === isV(x)) pool.push(plain(y));
    }
    for (const y of pool) if (y !== x && segDistance(plain(x), y) < 0.75) consider(root.s.map((z, k) => (k === i ? y : z)), root.stress);
  });
  if (wrong.size < 3) return null;
  const chosen = rng.shuffle([...wrong.values()]).slice(0, 3);
  const options = rng.shuffle([root, ...chosen]);
  return { kind: 'ancestor', slot, daughters, options, answer: options.indexOf(root) };
}

// ── The stone ────────────────────────────────────────────────────────────────────────────────

/** Letters with the sounds they stand for. A borrowed script may use one letter for two sounds. */
const pairsIn = (script: Script, page: Page, slot: number) =>
  values(script, page.spelled[slot]!.heard).map(([l, x]) => `${l}=${x}`);

function stone(writing: Literacy, rng: Rng): Stone | null {
  const literate = writing.scribes.flatMap((s, v) => (s ? [v] : []));
  if (literate.length === 0) return null;
  const place = rng.pick(literate);
  // From the first years of writing there, when words were still spelled as they sounded.
  const page = writing.scribes[place]!.pages[0]!;
  const script = writing.scripts[page.script]!;
  const target = rng.int(CONCEPTS.length);
  const word = page.spelled[target]!.letters;
  const need = new Set(pairsIn(script, page, target));
  if (need.size < 3 || word.length > 8) return null;

  // Enough known words to have met every sign on the stone, with the sound it has there, the
  // village’s name first.
  const known: number[] = [];
  const met = new Set<string>();
  const take = (slot: number) => {
    known.push(slot);
    for (const l of pairsIn(script, page, slot)) met.add(l);
  };
  take(NAME_SLOT);
  const others = rng.shuffle(CONCEPTS.map((_, i) => i)).filter((s) => s !== target && page.spelled[s]!.letters.length <= 7);
  while ([...need].some((l) => !met.has(l))) {
    if (known.length === 5) return null;
    const gain = (s: number) => new Set(pairsIn(script, page, s).filter((l) => need.has(l) && !met.has(l))).size;
    const best = others
      .filter((s) => !known.includes(s))
      .map((s) => ({ s, n: gain(s) }))
      .sort((a, b) => b.n - a.n)[0];
    if (!best || best.n === 0) return null;
    take(best.s);
  }
  const same = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  if (known.some((s) => same(page.spelled[s]!.letters, word))) return null;

  // Wrong readings share as many signs as possible, but never all of them.
  const wrong: number[] = [];
  const signs = new Set(word);
  const candidates = others
    .filter((s) => !known.includes(s) && !same(page.spelled[s]!.letters, word))
    .map((s) => {
      const l = page.spelled[s]!.letters;
      const shared = l.filter((x) => signs.has(x)).length / l.length;
      return { s, score: shared - Math.abs(l.length - word.length) * 0.4 };
    })
    .sort((a, b) => b.score - a.score);
  for (const { s } of candidates) {
    const l = page.spelled[s]!.letters;
    if (wrong.every((o) => !same(page.spelled[o]!.letters, l))) wrong.push(s);
    if (wrong.length === 3) break;
  }
  if (wrong.length < 3) return null;
  const options = rng.shuffle([target, ...wrong]);
  return { kind: 'stone', place, script: script.id, page, known, target, options, answer: options.indexOf(target) };
}

// ── Marks ────────────────────────────────────────────────────────────────────────────────────

/** Three stars for no more questions than needed, fewer for more; a near miss still earns one. */
export function starsForVillage(world: World, p: Stranger, guess: number, asked: number): number {
  if (p.right.includes(guess)) return Math.max(1, 3 - Math.max(0, asked - p.par));
  return world.contacts[p.village]!.some((c) => c.to === guess) ? 1 : 0;
}

/** For the other two: three stars at once, one fewer for each wrong answer. */
export const starsForTries = (wrong: number): number => Math.max(0, 3 - wrong);

/** The world everyone explores on a day, given as year, month and day. */
export function dailySeed(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return 1 + new Rng(y, m, d, 777).int(999_999);
}

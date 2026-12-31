/**
 * How grammar grows. Words that are said often and mean little wear down into grammar: ‘this’
 * becomes ‘the’, a word for ‘in’ sticks to its noun and becomes an ending, the ending wears away
 * and a new word takes its place. Worked out from a finished history of speech, as writing is, so
 * it adds to a world without changing any word in it.
 */
import { slotOf } from './concepts.ts';
import {
  type Form,
  How,
  STEPS,
  type Syntax,
  type Wave,
  type World,
  adapt,
  contactsAt,
  inventoryOf,
  lineage,
  snapshotAt,
} from './history.ts';
import { type Word, isV, makeWord } from './phon.ts';
import { join } from './proto.ts';
import { Rng, chance } from './rng.ts';

/** The pieces of grammar followed here: ‘the’, ‘in’, the mark of an object, ‘will’ and ‘not’. */
export type Piece = 'the' | 'in' | 'object' | 'will' | 'not';
export const PIECES: readonly Piece[] = ['the', 'in', 'object', 'will', 'not'];

/** Words each piece is made from, the likeliest first. All of these have happened. */
const SOURCES: Record<Piece, string[]> = {
  the: ['this', 'this', 'this', 'one'],
  in: ['in', 'in', 'house', 'heart', 'mouth'],
  object: ['take', 'take', 'hand'],
  will: ['go', 'come', 'take', 'make'],
  not: ['small', 'leaf', 'hair', 'sand', 'bone', 'word'],
};

export const enum Stage {
  /** Said along with the old word it will replace, as French ‘ne … pas’. */
  Beside,
  /** A word of its own. */
  Word,
  /** Part of the word next to it. */
  Ending,
}

/** What happened to a piece of grammar, linked back to the word it began as. */
export interface Mark {
  readonly piece: Piece;
  readonly word: Word;
  readonly stage: Stage;
  readonly why: 'began' | 'copied' | 'worn' | 'law' | 'alone' | 'stuck';
  readonly step: number;
  readonly place: number;
  readonly prev: Mark | null;
  /** The word it was made from, as it then was, and what that meant. */
  readonly source: Form;
  readonly meant: number;
  /** On which side of its word it stands. Once it has stuck, it stays there for good. */
  readonly after: boolean;
  /** For copies, the village that did it first. */
  readonly from?: number;
  readonly wave?: Wave;
  /** For ‘not’: what it is said along with; null for the plain old word. */
  readonly beside?: Mark | null;
}

/** The grammar of a village from a step on; null where it has no such piece. */
export interface GrammarPage {
  step: number;
  marks: Readonly<Record<Piece, Mark | null>>;
}
export interface Grammar {
  /** For each village, one page for every step in which anything changed, oldest first. */
  pages: GrammarPage[][];
  /** Sound changes that came to a village in each step, in order, other than those it began or was taken over with. */
  arrivals: ReadonlyMap<number, readonly Wave[]>[];
}

/** Rates per village per step, and how readily neighbours copy. */
const RATES: Record<Piece, { begin: number; copy: number; stick: number }> = {
  the: { begin: 0.0005, copy: 0.075, stick: 0.012 },
  in: { begin: 0.0005, copy: 0.05, stick: 0.022 },
  object: { begin: 0.0003, copy: 0.05, stick: 0.012 },
  will: { begin: 0.0006, copy: 0.06, stick: 0.012 },
  not: { begin: 0.0006, copy: 0.06, stick: 0 },
};
/** Steps before a new piece is ordinary enough to wear down, and then to stick. */
const SETTLED = 6;

/**
 * A word worn down by being said without stress: one vowel, and the consonant before it (or, if
 * it starts with the vowel, the one after).
 */
export function worn(w: Word): Word {
  const at = w.stress >= 0 ? w.stress : w.s.findIndex(isV);
  if (at < 0 || w.s.length <= 2) return makeWord(w.s, -1);
  return makeWord(at > 0 && !isV(w.s[at - 1]!) ? w.s.slice(at - 1, at + 1) : w.s.slice(at, at + 2), -1);
}

/** Where a piece stands: with its noun as other small words are, or with its verb. */
export function standsAfter(piece: Piece, { order, adjFirst }: Syntax): boolean {
  if (piece === 'the') return !adjFirst;
  if (piece === 'not') return order !== 'SOV';
  return order === 'SOV';
}

/** The sound changes that reached each village after it was founded, by step. */
function findArrivals(world: World): Grammar['arrivals'] {
  return world.chronicles.map((c, v) => {
    const by = new Map<number, Wave[]>();
    // The founders' changes come first in the list, all dated to the founding.
    const brought =
      c.parent < 0
        ? 0
        : world.chronicles[c.parent]!.waves.filter((x) => x.step < c.founded && (x.until ?? Infinity) >= c.founded)
            .length;
    const taken = new Set(world.takeovers.filter((t) => t.place === v).map((t) => t.step));
    c.waves.forEach(({ wave, step, until }, i) => {
      if (!wave.law || i < brought) return;
      // Those that came with another language are dated to the day it was taken up.
      if (taken.has(step) && until !== step) return;
      const list = by.get(step);
      if (list) list.push(wave);
      else by.set(step, [wave]);
    });
    return by;
  });
}

const NOTHING: GrammarPage['marks'] = { the: null, in: null, object: null, will: null, not: null };

export function growGrammar(world: World): Grammar {
  const run = growGrammarSteps(world);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
}

/** Works it all out, a step at a time, so it can be done behind the scenes. */
export function* growGrammarSteps(world: World): Generator<void, Grammar> {
  const { seed, chronicles } = world;
  const arrivals = findArrivals(world);
  const pages: GrammarPage[][] = chronicles.map(() => []);
  const now: GrammarPage['marks'][] = chronicles.map(() => NOTHING);
  const roll = (...what: number[]) => chance(seed, ...what);

  for (let step = 0; step <= STEPS; step++) {
    const contacts = contactsAt(world, step);
    // Neighbours are copied as they were when the step began.
    const before = [...now];
    for (let v = 0; v < chronicles.length; v++) {
      const c = chronicles[v]!;
      if (c.founded < 0 || c.founded > step) continue;
      if (c.founded === step && c.parent >= 0) now[v] = before[c.parent]!;
      const { forms, syntax } = snapshotAt(c, step)!;
      const marks = { ...now[v]! };

      for (const wave of arrivals[v]!.get(step) ?? []) {
        for (const piece of PIECES) {
          const m = marks[piece];
          if (!m) continue;
          const next = sounded(m, wave, step, v);
          // An ending can wear away to nothing, and then nobody knows it was there.
          marks[piece] = next.word.s.length === 0 ? null : next;
        }
      }

      PIECES.forEach((piece, k) => {
        const rate = RATES[piece];
        const m = marks[piece];
        const place = v;
        const start = (meant: number, from?: number) => {
          marks[piece] = {
            piece,
            word: forms[meant]!.word,
            stage: piece === 'not' ? Stage.Beside : Stage.Word,
            why: from === undefined ? 'began' : 'copied',
            step,
            place,
            prev: null,
            source: forms[meant]!,
            meant,
            after: standsAfter(piece, syntax),
            ...(from === undefined ? {} : { from }),
            ...(piece === 'not' ? { beside: m } : {}),
          };
        };
        // A village starts again only once the old piece has nearly gone.
        const free = !m || (piece === 'not' && m.stage === Stage.Word && step - m.step > 30);
        if (free) {
          if (step > 8 && roll(140, step, v, k) < rate.begin) {
            const rng = new Rng(seed, 141, step, v, k);
            const source = rng.pick(SOURCES[piece]);
            // Nobody reinforces ‘not’ with what they already say for it.
            if (!m || slotOf(source) !== m.meant) start(slotOf(source));
            return;
          }
          if (m) return;
          for (const { to, weight } of contacts[v]!) {
            const theirs = before[to]![piece];
            if (!theirs || chronicles[to]!.founded >= step) continue;
            const mine = forms[theirs.meant]!;
            const related = mine.ety === snapshotAt(chronicles[to]!, step)!.forms[theirs.meant]!.ety;
            if (roll(142, step, v, k, to) >= weight * rate.copy * (related ? 1 : 0.45)) continue;
            if (related && theirs.stage === Stage.Word && step - theirs.step > SETTLED) {
              // People who talk alike take over the very word…
              const word = adapt(theirs.word, inventoryOf(forms.map((f) => f.word)));
              marks[piece] = { ...theirs, word, why: 'copied', step, place, prev: theirs, from: to, after: standsAfter(piece, syntax) };
            } else {
              // …while strangers copy the idea, and make it from their own.
              start(theirs.meant, to);
            }
            return;
          }
          return;
        }

        const age = step - firstOf(m).step;
        // As long as it is a word of its own, it goes where such words go.
        if (m.stage !== Stage.Ending && m.after !== standsAfter(piece, syntax)) {
          marks[piece] = { ...m, after: standsAfter(piece, syntax) };
          return;
        }
        if (m.stage === Stage.Beside) {
          if (age > SETTLED && roll(143, step, v, k) < 0.035) {
            marks[piece] = { ...m, stage: Stage.Word, why: 'alone', step, place, prev: m, beside: null };
          }
          return;
        }
        if (age > SETTLED && m.stage === Stage.Word && m.word.s.length > 2 && roll(144, step, v, k) < 0.07) {
          marks[piece] = { ...m, word: worn(m.word), why: 'worn', step, place, prev: m };
          return;
        }
        if (m.stage === Stage.Word && age > SETTLED * 2 && m.word.s.length <= 3) {
          // What the neighbours have run together is easier to run together.
          const near = contacts[v]!.some(({ to }) => {
            const o = before[to]![piece];
            return o?.stage === Stage.Ending && o.source.ety === m.source.ety;
          });
          if (roll(145, step, v, k) < rate.stick * (near ? 5 : 1)) {
            marks[piece] = { ...m, stage: Stage.Ending, why: 'stuck', step, place, prev: m };
          }
        }
      });

      if (PIECES.some((p) => marks[p] !== now[v]![p])) now[v] = marks;
    }

    // A village that takes up another's language takes up its grammar.
    for (const t of world.takeovers) if (t.step === step) now[t.place] = now[t.from]!;

    now.forEach((marks, v) => {
      const c = chronicles[v]!;
      if (c.founded < 0 || c.founded > step) return;
      const list = pages[v]!;
      if (list[list.length - 1]?.marks !== marks) list.push({ step, marks });
    });
    yield;
  }
  return { pages, arrivals };
}

/** A mark after a sound change; the same one if the change does nothing to it. */
function sounded(m: Mark, wave: Wave, step: number, place: number): Mark {
  const said = wave.law!.run(m.word);
  // Small words stay unstressed, whatever the rule for stress.
  const word = m.word.stress < 0 && said.stress >= 0 ? makeWord(said.s, -1) : said;
  const beside = m.beside && sounded(m.beside, wave, step, place);
  if (word.key === m.word.key) return beside === m.beside ? m : { ...m, beside };
  return { ...m, word, why: 'law', step, place, prev: m, wave, ...(beside === undefined ? {} : { beside }) };
}

/** Where a piece of grammar began, before every change since. */
export function firstOf(m: Mark): Mark {
  let first = m;
  while (first.prev) first = first.prev;
  return first;
}
/** Everything that happened to it, oldest first. */
export function markHistory(m: Mark): Mark[] {
  const out: Mark[] = [];
  for (let x: Mark | null = m; x; x = x.prev) out.push(x);
  return out.reverse();
}

export function grammarAt(g: Grammar, place: number, step: number): GrammarPage['marks'] {
  let found = NOTHING;
  for (const p of g.pages[place] ?? []) {
    if (p.step > step) break;
    found = p.marks;
  }
  return found;
}

/**
 * Follows the speech of a place back in time to the village where it was spoken: its own, its
 * founders' before it was founded, or that of the people whose language it took up. Changes of
 * language count back to and including step `first`. Several can fall in one step, each taking up
 * what the other village spoke at that moment, so once one has been followed only those before it
 * count.
 */
function followBack(world: World, place: number, step: number, first: number, now: number): number {
  const { takeovers, chronicles } = world;
  let at = place;
  let until = now;
  for (let i = takeovers.length - 1; i >= 0; i--) {
    const t = takeovers[i]!;
    if (t.step < first) break;
    // Before a village was founded, what counts is what happened to its founders.
    for (let c = chronicles[at]!; t.step < c.founded && c.parent >= 0; c = chronicles[at]!) {
      until = Math.min(until, c.founded - 1);
      at = c.parent;
    }
    if (t.place === at && t.step <= until) at = t.from;
  }
  for (let c = chronicles[at]!; step < c.founded && c.parent >= 0; c = chronicles[at]!) at = c.parent;
  return at;
}

/** The village where what a place speaks at step `now` was spoken at the end of an earlier step. */
export const speechBefore = (world: World, place: number, step: number, now = STEPS): number =>
  followBack(world, place, step, step + 1, now);

/** A word with the pieces of grammar that have stuck to it, and which they are, from front to back. */
export interface Dressed {
  word: Word;
  before: Piece[];
  after: Piece[];
}

/**
 * How a village says a word with some pieces of grammar stuck to it. The pieces are joined on when
 * they stuck, or when the word came into use if that was later, and from then on every sound
 * change works on the whole. So one ending can come out many ways, and wear away in some words only.
 */
export function dress(world: World, g: Grammar, place: number, step: number, slot: number, pieces: readonly Piece[]): Dressed {
  const now = snapshotAt(world.chronicles[place]!, step)!.forms[slot]!;
  const marks = grammarAt(g, place, step);
  const stuck = pieces
    .flatMap((p) => {
      const m = marks[p];
      if (m?.stage !== Stage.Ending) return [];
      return [{ piece: p, after: m.after, since: markHistory(m).find((x) => x.stage === Stage.Ending)!.step }];
    })
    .sort((a, b) => a.since - b.since || PIECES.indexOf(a.piece) - PIECES.indexOf(b.piece));
  const out: Dressed = {
    word: now.word,
    before: stuck.filter((x) => !x.after).map((x) => x.piece).reverse(),
    after: stuck.filter((x) => x.after).map((x) => x.piece),
  };
  if (stuck.length === 0) return out;

  // The word came into use, as opposed to changing its sound, at this step.
  const made = lineage(now).filter((f) => f.how !== How.Law).pop()!.step;
  const from = Math.max(made, stuck[0]!.since);
  const attach = (w: Word, piece: Piece, at: number): Word => {
    const m = grammarAt(g, speechBefore(world, place, at, step), at)[piece];
    if (!m || m.stage !== Stage.Ending) return w;
    return m.after ? join(w, m.word.s) : prefixed(m.word, w);
  };
  const base = snapshotAt(world.chronicles[speechBefore(world, place, from, step)]!, from);
  let word = base?.forms[slot]?.word ?? now.word;
  for (const x of stuck) if (x.since <= from) word = attach(word, x.piece, from);
  word = carry(world, g, place, word, from, step, (w, s) =>
    stuck.reduce((all, x) => (x.since === s ? attach(all, x.piece, s) : all), w),
  );
  return { ...out, word };
}

/** What a word said in the speech of a place becomes there by a later step, through every sound change since. */
export function carry(
  world: World,
  g: Grammar,
  place: number,
  word: Word,
  from: number,
  to: number,
  also: (w: Word, step: number) => Word = (w) => w,
): Word {
  let out = word;
  for (let s = from + 1; s <= to; s++) {
    // Languages are given up at the end of a step, after the changes the other village had in it.
    const at = followBack(world, place, s, s, to);
    for (const wave of g.arrivals[at]!.get(s) ?? []) out = wave.law!.run(out);
    out = also(out, s);
  }
  return out;
}

/** Puts a small word on the front of another, which keeps its stress. */
export function prefixed(small: Word, w: Word): Word {
  const whole = join(makeWord(small.s, -1), w.s);
  // Count from the end, since only the front can have changed.
  return makeWord(whole.s, w.stress < 0 ? -1 : whole.s.length - (w.s.length - w.stress));
}

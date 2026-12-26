/**
 * How writing comes about, travels and falls behind. Someone draws a thing to stand for the first
 * sound of its name. Neighbours copy the letters; hands wear them down. Words, once written, keep
 * their spelling while the sounds move on, until someone loses patience and reforms it.
 */
import { CONCEPTS, NAME_SLOT, SLOTS, slotOf } from './concepts.ts';
import { type Form, How, STEPS, type World, contactsAt, snapshotAt } from './history.ts';
import { type Seg, type Word, isV, plain, segDistance, segRoman } from './phon.ts';
import { CARRIER, MARKS, PICTURES, type Stroke } from './pictures.ts';
import { Rng, chance } from './rng.ts';
import type { Point } from './terrain.ts';

export type ScriptKind = 'alphabet' | 'abjad' | 'abugida';
export type Direction = 'right' | 'left' | 'down';
/** What people write with, which decides whether letters turn angular or flowing. */
export type Medium = 'stone' | 'wood' | 'reed' | 'brush';

/** Not a sound: zero is taken, by p. */
export const SILENT: Seg = -1;

/** What a letter is, whoever writes it: the sound it was made for and the drawing it began as. */
export interface Letter {
  /** The sound it stood for when it was made; `SILENT` for the sign that only carries vowels. */
  sound: Seg;
  /** The concept drawn, for letters that began as pictures. */
  drawn?: string;
  /** For letters made by adding a stroke to another: which. */
  from?: number;
  /** A small sign written over the letter before it. */
  mark: boolean;
}

export interface Script {
  id: number;
  kind: ScriptKind;
  step: number;
  place: number;
  direction: Direction;
  letters: Letter[];
  /** In abugidas, the vowel you say when no mark tells you otherwise. */
  silent: Seg;
}

/** One village’s way of drawing a letter, and the one it came from. */
export interface Glyph {
  strokes: readonly Stroke[];
  step: number;
  place: number;
  /** What was done to the previous shape. */
  change: Change;
  prev: Glyph | null;
}
export type Change =
  | 'drawn'
  | 'added'
  | 'simpler'
  | 'dropped'
  | 'turned'
  | 'mirrored'
  | 'slanted'
  | 'joined'
  | 'squashed';

/** A written word: which letters, and the pronunciation they were chosen for. */
export interface Spelling {
  letters: readonly number[];
  step: number;
  heard: Word;
}

export interface Page {
  step: number;
  script: number;
  medium: Medium;
  glyphs: readonly Glyph[];
  spelled: readonly Spelling[];
}

export interface Scribes {
  /** Where they learned to write; -1 if they invented it. */
  from: number;
  /** One entry for each step in which anything about writing changed. */
  pages: Page[];
  /** When spelling was last made to match speech. */
  reforms: number[];
}

export interface Literacy {
  scripts: Script[];
  scribes: (Scribes | null)[];
}

// ── Shapes ───────────────────────────────────────────────────────────────────────────────────

/** Fits a drawing to the box, without stretching a tall thin letter into a wide one. */
function fitted(strokes: readonly Stroke[]): Stroke[] {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const s of strokes) {
    for (const [x, y] of s) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  const k = 92 / Math.max(x1 - x0, y1 - y0, 1);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return strokes.map((s) => s.map(([x, y]): Point => [50 + (x - cx) * k, 50 + (y - cy) * k]));
}

const length = (s: Stroke) =>
  s.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - s[i - 1]![0], p[1] - s[i - 1]![1]) : 0), 0);

/** Leaves out the points of a stroke that hardly bend it. */
function straighten(s: Stroke, slack: number): Stroke {
  if (s.length < 3) return s;
  const [a, b] = [s[0]!, s[s.length - 1]!];
  const run = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let far = 0;
  let at = 0;
  s.forEach((p, i) => {
    const d =
      run < 1
        ? Math.hypot(p[0] - a[0], p[1] - a[1])
        : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / run;
    if (d > far) [far, at] = [d, i];
  });
  if (far <= slack) return [a, b];
  return [...straighten(s.slice(0, at + 1), slack), ...straighten(s.slice(at), slack).slice(1)];
}

function samples(strokes: readonly Stroke[]): Point[] {
  const out: Point[] = [];
  for (const s of strokes) {
    for (let i = 1; i < s.length; i++) {
      const [a, b] = [s[i - 1]!, s[i]!];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 13));
      for (let k = 0; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
  }
  return out;
}

const sampled = new WeakMap<readonly Stroke[], Point[]>();
function pointsOf(s: readonly Stroke[]): Point[] {
  let p = sampled.get(s);
  if (!p) sampled.set(s, (p = samples(s)));
  return p;
}

const compared = new WeakMap<readonly Stroke[], WeakMap<readonly Stroke[], number>>();
/** How easily two shapes are told apart: the average gap between their lines, in box units. */
export function shapeDistance(a: readonly Stroke[], b: readonly Stroke[]): number {
  let known = compared.get(a);
  if (!known) compared.set(a, (known = new WeakMap()));
  let d = known.get(b);
  if (d === undefined) known.set(b, (d = gapBetween(a, b)));
  return d;
}

function gapBetween(a: readonly Stroke[], b: readonly Stroke[]): number {
  const [p, q] = [pointsOf(a), pointsOf(b)];
  const gap = (from: Point[], to: Point[]) => {
    let sum = 0;
    for (const [x, y] of from) {
      let least = Infinity;
      for (const [u, v] of to) least = Math.min(least, (x - u) ** 2 + (y - v) ** 2);
      sum += Math.sqrt(least);
    }
    return sum / from.length;
  };
  return (gap(p, q) + gap(q, p)) / 2;
}
/** Shapes closer than this would be mistaken for each other. */
export const LEGIBLE = 5;

/** Something a hurried or careless hand does to a letter. Returns null if there’s nothing to do. */
function reshape(strokes: readonly Stroke[], change: Change, rng: Rng): Stroke[] | null {
  switch (change) {
    case 'simpler': {
      const next = strokes.map((s) => straighten(s, 9 + rng.next() * 12));
      const points = (l: readonly Stroke[]) => l.reduce((n, s) => n + s.length, 0);
      return points(next) < points(strokes) ? fitted(next) : null;
    }
    case 'dropped': {
      if (strokes.length < 2) return null;
      const least = [...strokes].sort((a, b) => length(a) - length(b))[0]!;
      return fitted(strokes.filter((s) => s !== least));
    }
    case 'turned': {
      const way = rng.bool(0.5) ? 1 : -1;
      return strokes.map((s) => s.map(([x, y]): Point => [50 - way * (y - 50), 50 + way * (x - 50)]));
    }
    case 'mirrored':
      return strokes.map((s) => s.map(([x, y]): Point => [100 - x, y]));
    case 'slanted': {
      const lean = rng.bool(0.7) ? 0.3 : -0.3;
      return fitted(strokes.map((s) => s.map(([x, y]): Point => [x - (y - 50) * lean, y])));
    }
    case 'squashed': {
      const k = rng.bool(0.6) ? 0.6 : 1.5;
      return fitted(strokes.map((s) => s.map(([x, y]): Point => [50 + (x - 50) * k, y])));
    }
    case 'joined': {
      if (strokes.length < 2) return null;
      // The pen isn’t lifted between the two strokes whose ends are nearest.
      let best: { i: number; j: number; s: Stroke; d: number } | null = null;
      strokes.forEach((a, i) =>
        strokes.forEach((b, j) => {
          if (i === j) return;
          for (const [p, q] of [
            [a, b],
            [a, [...b].reverse()],
          ] as [Stroke, Stroke][]) {
            const end = p[p.length - 1]!;
            const d = Math.hypot(end[0] - q[0]![0], end[1] - q[0]![1]);
            if (!best || d < best.d) best = { i, j, s: [...p, ...q], d };
          }
        }),
      );
      const { i, j, s } = best!;
      return [...strokes.filter((_, k) => k !== i && k !== j), s];
    }
    default:
      return null;
  }
}

const WEAR: [Change, number][] = [
  ['simpler', 5],
  ['dropped', 2.2],
  ['joined', 2.4],
  ['slanted', 1.4],
  ['turned', 1],
  ['mirrored', 0.8],
  ['squashed', 0.8],
];

/** The strokes added to one letter to make another, as C became G. */
const EXTRA: Stroke[] = [
  [[50, 30], [50, 70]],
  [[28, 50], [72, 50]],
  [[4, 97], [96, 97]],
  [[4, 3], [96, 3]],
  [[90, 78], [98, 96]],
  [[2, 96], [22, 76]],
  [[97, 4], [97, 60]],
];

// ── Spelling ─────────────────────────────────────────────────────────────────────────────────

/** The letter for a sound: its own, or that of the sound most like it. */
function letterFor(script: Script, x: Seg): number {
  let best = 0;
  let least = Infinity;
  script.letters.forEach((l, i) => {
    if (l.sound === SILENT || isV(l.sound) !== isV(x)) return;
    const d = segDistance(l.sound, plain(x));
    if (d < least) [least, best] = [d, i];
  });
  return best;
}

/** Writes a word as it sounds, by the rules of a kind of script. */
export function spell(script: Script, w: Word, cache = new Map<Seg, number>()): number[] {
  const of = (x: Seg) => {
    let l = cache.get(x);
    if (l === undefined) cache.set(x, (l = letterFor(script, x)));
    return l;
  };
  if (script.kind === 'alphabet') return w.s.map(of);
  const carrier = script.letters.findIndex((l) => l.sound === SILENT);
  const out: number[] = [];
  w.s.forEach((x, i) => {
    if (!isV(x)) {
      out.push(of(x));
      return;
    }
    const bare = i === 0 || isV(w.s[i - 1]!);
    if (script.kind === 'abjad') {
      // Readers of the language know which vowels belong; only a first one needs a sign.
      if (i === 0) out.push(carrier);
      return;
    }
    if (bare) out.push(carrier);
    const l = of(x);
    if (script.letters[l]!.sound !== script.silent) out.push(l);
  });
  return out.length ? out : [carrier];
}

/** Which sound each letter of a word stood for when it was written down. */
export function values(script: Script, heard: Word): [letter: number, sound: Seg][] {
  return heard.s
    .filter((x) => script.kind !== 'abjad' || !isV(x))
    .map((x) => [letterFor(script, x), plain(x)]);
}

/** The letters of a spelling in ours, e.g. “knight” for something now said [nait]. */
export function transliterate(script: Script, s: Spelling): string {
  const { kind, letters, silent } = script;
  let out = '';
  s.letters.forEach((l, i) => {
    const letter = letters[l]!;
    if (letter.sound === SILENT) {
      out += kind === 'abjad' ? '’' : '';
      if (kind === 'abugida' && !letters[s.letters[i + 1] ?? -1]?.mark) out += segRoman(silent);
      return;
    }
    out += segRoman(letter.sound);
    if (kind !== 'abugida' || letter.mark) return;
    // A bare consonant sign is read with the vowel that goes without saying.
    if (!letters[s.letters[i + 1] ?? -1]?.mark && consonantNeedsVowel(s, i, letters)) out += segRoman(silent);
  });
  return out;
}
/** Does the word as first written have the unwritten vowel after its i-th sign? */
function consonantNeedsVowel(s: Spelling, i: number, letters: readonly Letter[]): boolean {
  let signs = 0;
  for (let k = 0; k <= i; k++) if (!letters[s.letters[k]!]!.mark && letters[s.letters[k]!]!.sound !== SILENT) signs++;
  let seen = 0;
  for (let k = 0; k < s.heard.s.length; k++) {
    if (isV(s.heard.s[k]!)) continue;
    if (++seen === signs) return k + 1 < s.heard.s.length && isV(s.heard.s[k + 1]!);
  }
  return false;
}

/** True if any step between two pronunciations was more than a sound change. */
function isNewWord(now: Form, before: Form | undefined): boolean {
  for (let f: Form | null = now; f; f = f.prev) {
    if (f === before) return false;
    if (f.how !== How.Law) return true;
  }
  return true;
}

// ── Invention ────────────────────────────────────────────────────────────────────────────────

function invent(world: World, id: number, place: number, step: number): { script: Script; glyphs: Glyph[] } {
  const rng = new Rng(world.seed, 100, id);
  const { forms } = snapshotAt(world.chronicles[place]!, step)!;
  const count = new Map<Seg, number>();
  for (const f of forms) for (const x of f.word.s) count.set(plain(x), (count.get(plain(x)) ?? 0) + 1);
  const sounds = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([x]) => x);
  const vowels = sounds.filter(isV);
  const wordy = sounds.filter((x) => !isV(x));
  const kind = rng.pick<ScriptKind>(['alphabet', 'alphabet', 'abjad', 'abugida']);
  const script: Script = {
    id,
    kind,
    step,
    place,
    direction: rng.pick<Direction>(['right', 'right', 'left', 'down']),
    letters: [],
    silent: vowels[0] ?? 0,
  };
  const glyphs: Glyph[] = [];
  const add = (l: Letter, strokes: readonly Stroke[], change: Change, prev: Glyph | null) => {
    script.letters.push(l);
    glyphs.push({ strokes: fitted(strokes), step, place, change, prev });
  };
  const distinct = (s: readonly Stroke[]) => glyphs.every((g) => shapeDistance(g.strokes, s) > LEGIBLE * 1.4);

  const used = new Set<string>();
  const drawable = CONCEPTS.flatMap((c, i) => (PICTURES.has(c.id) ? [{ id: c.id, slot: i }] : []));
  const make = (x: Seg) => {
    // Draw something whose name starts with the sound.
    const names = drawable.filter(
      ({ id: c, slot }) => !used.has(c) && plain(forms[slot]!.word.s[0]!) === x && distinct(fitted(PICTURES.get(c)!)),
    );
    if (names.length > 0) {
      const { id: c } = rng.pick(names);
      used.add(c);
      add({ sound: x, drawn: c, mark: false }, PICTURES.get(c)!, 'drawn', null);
      return;
    }
    // Failing that, add a stroke to the letter for the sound most like it.
    const near = script.letters
      .map((l, i) => ({ i, d: l.sound === SILENT ? 9 : segDistance(l.sound, x) }))
      .sort((a, b) => a.d - b.d);
    for (const { i } of near) {
      const base = glyphs[i]!;
      const start = rng.int(EXTRA.length);
      for (let k = 0; k < EXTRA.length; k++) {
        const strokes = [...base.strokes, EXTRA[(start + k) % EXTRA.length]!];
        if (!distinct(fitted(strokes))) continue;
        add({ sound: x, from: i, mark: false }, strokes, 'added', base);
        return;
      }
    }
    // Or draw anything not used yet, and call it by the sound.
    const spare = drawable.find(({ id: c }) => !used.has(c) && distinct(fitted(PICTURES.get(c)!))) ?? drawable[0]!;
    used.add(spare.id);
    add({ sound: x, drawn: spare.id, mark: false }, PICTURES.get(spare.id)!, 'drawn', null);
  };

  // Sounds that can start a drawable word first, so there are letters to build the others from.
  const starts = new Set(drawable.map(({ slot }) => plain(forms[slot]!.word.s[0]!)));
  const own = kind === 'alphabet' ? sounds : wordy;
  if (kind !== 'alphabet') add({ sound: SILENT, mark: false }, CARRIER, 'drawn', null);
  for (const x of [...own.filter((s) => starts.has(s)), ...own.filter((s) => !starts.has(s))]) make(x);
  if (kind === 'abugida') {
    const first = rng.int(MARKS.length);
    vowels.forEach((x, i) => add({ sound: x, mark: true }, MARKS[(first + i) % MARKS.length]!, 'drawn', null));
  }
  return { script, glyphs };
}

// ── Through time ─────────────────────────────────────────────────────────────────────────────

const swap = <T,>(list: readonly T[], at: number, by: T): T[] => list.map((x, i) => (i === at ? by : x));

const MEDIA: Record<string, Medium> = { coast: 'reed', river: 'reed', mountain: 'stone', forest: 'wood', plain: 'brush' };

/** Everything about writing in a world, worked out from its history of speech. */
export function growWriting(world: World): Literacy {
  const run = growWritingSteps(world);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
}

/** The same, a step at a time, so it can be done behind the scenes. */
export function* growWritingSteps(world: World): Generator<void, Literacy> {
  const { seed, chronicles, places } = world;
  const scripts: Script[] = [];
  const scribes: (Scribes | null)[] = chronicles.map(() => null);
  const caches: Map<Seg, number>[] = [];
  interface Hand {
    script: Script;
    medium: Medium;
    glyphs: Glyph[];
    spelled: Spelling[];
    news: { step: number; letter: number }[];
    reformed: number;
    dirty: boolean;
  }
  const hands: (Hand | undefined)[] = chronicles.map(() => undefined);
  const roll = (...what: number[]) => chance(seed, ...what);

  const writeAll = (place: number, h: Hand, step: number) => {
    const { forms } = snapshotAt(chronicles[place]!, step)!;
    h.spelled = forms.map((f) => ({
      letters: spell(h.script, f.word, caches[h.script.id]!),
      step,
      heard: f.word,
    }));
    h.dirty = true;
  };
  const begin = (place: number, from: number, script: Script, glyphs: Glyph[], medium: Medium, step: number) => {
    const h: Hand = { script, medium, glyphs: [...glyphs], spelled: [], news: [], reformed: -99, dirty: true };
    writeAll(place, h, step);
    hands[place] = h;
    scribes[place] ??= { from, pages: [], reforms: [] };
    scribes[place]!.from = from;
  };

  // Writing starts where many people meet, once or twice in a world, apart from each other.
  const inventions: { place: number; step: number }[] = [];
  const rng = new Rng(seed, 101);
  const busy = places.villages.map((v) => world.eras[0]!.contacts[v.id]!.reduce((s, c) => s + c.weight, 0));
  const total = rng.bool(0.6) ? 2 : 1;
  for (let k = 0; k < total; k++) {
    const step = 42 + k * 8 + rng.int(14);
    const place = rng.weighted(
      busy.map((b, i) => {
        const v = places.villages[i]!;
        const clear = inventions.every(
          (o) => Math.hypot(places.villages[o.place]!.x - v.x, places.villages[o.place]!.y - v.y) > 380,
        );
        const f = chronicles[i]!.founded;
        return clear && f >= 0 && f < step - 4 ? b ** 2 : 0;
      }),
    );
    if (place >= 0) inventions.push({ place, step });
  }

  for (let step = 0; step <= STEPS; step++) {
    for (const { place, step: when } of inventions) {
      if (when !== step || hands[place]) continue;
      const { script, glyphs } = invent(world, scripts.length, place, step);
      scripts.push(script);
      caches.push(new Map());
      begin(place, -1, script, glyphs, MEDIA[places.villages[place]!.setting]!, step);
    }
    const contacts = contactsAt(world, step);
    const taught = hands.map((h) => h !== undefined);

    for (let v = 0; v < chronicles.length; v++) {
      const c = chronicles[v]!;
      if (c.founded < 0 || c.founded > step) continue;
      const h = hands[v];
      if (!h) {
        const teachers = contacts[v]!.filter((o) => taught[o.to]);
        for (const { to, weight } of teachers) {
          if (roll(102, step, v, to) >= weight * 0.13) continue;
          const theirs = hands[to]!;
          const own = MEDIA[places.villages[v]!.setting]!;
          begin(v, to, theirs.script, theirs.glyphs, roll(103, v) < 0.3 ? own : theirs.medium, step);
          break;
        }
        continue;
      }

      // Words that were replaced are written afresh; words that only sound different are not.
      const now = snapshotAt(c, step)!;
      if (now.step === step) {
        const before = snapshotAt(c, step - 1);
        const { script } = h;
        let next: Spelling[] | null = null;
        now.forms.forEach((f, slot) => {
          const old = before?.forms[slot];
          if (f === old || !isNewWord(f, old)) return;
          next ??= [...h.spelled];
          next[slot] = { letters: spell(script, f.word, caches[script.id]!), step, heard: f.word };
        });
        if (next) {
          h.spelled = next;
          h.dirty = true;
        }
      }

      // A letter changes in one hand…
      if (roll(104, step, v) < 0.09) {
        const r = new Rng(seed, 105, step, v);
        const letter = r.int(h.glyphs.length);
        const change = WEAR[r.weighted(WEAR.map(([, k]) => k))]![0];
        const old = h.glyphs[letter]!;
        const strokes = h.script.letters[letter]!.mark ? null : reshape(old.strokes, change, r);
        const clear = strokes && h.glyphs.every((g, i) => i === letter || shapeDistance(g.strokes, strokes) > LEGIBLE);
        if (strokes && clear) {
          h.glyphs = swap(h.glyphs, letter, { strokes, step, place: v, change, prev: old });
          h.news.push({ step, letter });
          h.dirty = true;
        }
      }
      for (const { to, weight } of contacts[v]!) {
        const o = hands[to];
        if (!o || o.script !== h.script || !taught[to]) continue;
        // …and others who like the look of it follow.
        for (const n of o.news) {
          if (n.step >= step || step - n.step > 6) continue;
          const g = o.glyphs[n.letter]!;
          const mine = h.glyphs[n.letter]!;
          if (g === mine || g.step < mine.step || roll(106, step, v, to, n.letter) >= weight * 0.3) continue;
          if (!h.glyphs.every((x, i) => i === n.letter || shapeDistance(x.strokes, g.strokes) > LEGIBLE)) continue;
          h.glyphs = swap(h.glyphs, n.letter, g);
          h.news.push({ step, letter: n.letter });
          h.dirty = true;
        }
        if (o.reformed < step && step - o.reformed <= 5 && step - h.reformed > 16) {
          if (roll(107, step, v, to) < weight * 0.16) h.reformed = step;
        }
      }
      if (step - h.reformed > 16 && roll(108, step, v) < 0.0016) h.reformed = step;
      if (h.reformed === step) {
        writeAll(v, h, step);
        scribes[v]!.reforms.push(step);
      }
      h.news = h.news.filter((n) => step - n.step <= 6);
    }

    hands.forEach((h, v) => {
      if (!h?.dirty) return;
      h.dirty = false;
      scribes[v]!.pages.push({
        step,
        script: h.script.id,
        medium: h.medium,
        glyphs: h.glyphs,
        spelled: h.spelled,
      });
    });
    yield;
  }
  return { scripts, scribes };
}

/** How a village writes at a step, or null if it doesn’t. */
export function pageAt(l: Literacy, place: number, step: number): Page | null {
  const pages = l.scribes[place]?.pages ?? [];
  let found: Page | null = null;
  for (const p of pages) {
    if (p.step > step) break;
    found = p;
  }
  return found;
}

export function glyphHistory(g: Glyph): Glyph[] {
  const out: Glyph[] = [];
  for (let x: Glyph | null = g; x; x = x.prev) out.push(x);
  return out.reverse();
}

/** The words whose spelling has drifted furthest from their sound, most surprising first. */
export function oddSpellings(script: Script, page: Page, forms: readonly Form[]): number[] {
  const cache = new Map<Seg, number>();
  return SLOTS.map((_, slot) => {
    if (slot === NAME_SLOT) return { slot, odd: 0 };
    const written = page.spelled[slot]!.letters;
    const fresh = spell(script, forms[slot]!.word, cache);
    // Letters nobody pronounces any more are the best kind.
    const spare = Math.max(0, written.length - fresh.length);
    const wrong = written.filter((l) => !fresh.includes(l)).length;
    return { slot, odd: (spare * 1.5 + wrong) / Math.max(3, written.length) };
  })
    .filter((x) => x.odd > 0.3)
    .sort((a, b) => b.odd - a.odd || a.slot - b.slot)
    .map((x) => x.slot);
}

// ── Setting type ─────────────────────────────────────────────────────────────────────────────

export interface Inscription {
  /** One path per sign, in SVG’s language. */
  paths: string[];
  width: number;
  height: number;
}

/** Stone and wood make straight lines; reeds and brushes make curves. */
export function pathOf(strokes: readonly Stroke[], medium: Medium, x = 0, y = 0, size = 100): string {
  const k = size / 100;
  const at = (p: Point) => `${(x + p[0] * k).toFixed(1)} ${(y + p[1] * k).toFixed(1)}`;
  const hard = medium === 'stone' || medium === 'wood';
  return strokes
    .map((s) => {
      if (hard || s.length < 3) return `M${s.map(at).join('L')}`;
      const half = (a: Point, b: Point): Point => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      let d = `M${at(s[0]!)}`;
      for (let i = 1; i < s.length - 1; i++) {
        d += `Q${at(s[i]!)} ${at(i === s.length - 2 ? s[i + 1]! : half(s[i]!, s[i + 1]!))}`;
      }
      return d;
    })
    .join('');
}

/** The signs as they are cut: letters, some of which carry another as a mark. */
export function signsOf(script: Script, letters: readonly number[]): { base: number; mark?: number }[] {
  const signs: { base: number; mark?: number }[] = [];
  for (const l of letters) {
    const last = signs[signs.length - 1];
    if (script.letters[l]!.mark && last) last.mark = l;
    else signs.push({ base: l });
  }
  return signs;
}

/**
 * Tells inscriptions apart in words, without saying how they sound: signs are numbered in the
 * order they are first met, so the same number is always the same sign.
 */
export function signNamer(script: Script): (letters: readonly number[]) => string {
  const signs: number[] = [];
  const marks: number[] = [];
  const nth = (list: number[], l: number) => (list.includes(l) ? list.indexOf(l) + 1 : list.push(l));
  return (letters) =>
    signsOf(script, letters)
      .map(({ base, mark }) => `sign ${nth(signs, base)}${mark === undefined ? '' : ` with mark ${nth(marks, mark)}`}`)
      .join(', ');
}

export function inscribe(script: Script, page: Page, letters: readonly number[]): Inscription {
  const signs = signsOf(script, letters);
  const marked = script.kind === 'abugida' ? 40 : 0;
  const cell = 122;
  const down = script.direction === 'down';
  const n = signs.length;
  const paths = signs.map(({ base, mark }, i) => {
    const k = script.direction === 'left' ? n - 1 - i : i;
    const [x, y] = down ? [11 + marked, 11 + k * cell] : [11 + k * cell, 11 + marked];
    let d = pathOf(page.glyphs[base]!.strokes, page.medium, x, y);
    if (mark !== undefined) {
      d += pathOf(page.glyphs[mark]!.strokes, page.medium, down ? x - marked - 4 : x + 32, down ? y + 32 : y - marked - 4, 34);
    }
    return d;
  });
  return down
    ? { paths, width: 122 + marked, height: n * cell }
    : { paths, width: n * cell, height: 122 + marked };
}

/**
 * Which script and letter to show: those of the village asked about if it can write, else those
 * asked for, as long as they have been invented. A letter means nothing in another script.
 */
export function chosen(
  l: Literacy,
  want: { script?: number; letter?: number; place?: number },
  step: number,
): { script: Script; letter: number } {
  const theirs = want.place === undefined ? undefined : pageAt(l, want.place, step)?.script;
  const asked = l.scripts[theirs ?? want.script ?? 0];
  const script = asked && asked.step <= step ? asked : l.scripts[0]!;
  const first = script.letters.findIndex((x) => x.sound !== SILENT);
  return { script, letter: script.id === want.script ? (want.letter ?? first) : first };
}

/** Whose first sound a letter was named for, as “alpha” was the ox. */
export const letterName = (l: Letter): number | null => (l.drawn ? slotOf(l.drawn) : null);

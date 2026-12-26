import { CONCEPTS, CORE, INFLECTED, NAME_SLOT, SLOTS, type Source, slotOf } from './concepts.ts';
import { LAWS, type Law } from './laws.ts';
import {
  type Seg,
  type Word,
  isC,
  isV,
  long,
  makeWord,
  plain,
  segDistance,
  tidy,
  vowelCount,
  withLong,
  wordDistance,
} from './phon.ts';
import {
  type Contacts,
  type Places,
  type Setting,
  type Village,
  findContacts,
  placeVillages,
} from './places.ts';
import { type Proto, join, makeProto } from './proto.ts';
import { Rng, chance, hash, mix } from './rng.ts';
import { type Terrain, makeTerrain } from './terrain.ts';

export const STEP_YEARS = 25;
export const STEPS = 120;
export const END_YEAR = STEPS * STEP_YEARS;

/** How a form of a word came to be. */
export const enum How {
  /** It was in the ancestral language, as far back as anyone can see. */
  Root,
  /** A sound law changed it. */
  Law,
  /** The neighbours' way of saying it caught on. */
  Spread,
  /** Taken from a language of another stock, or one too different to talk with. */
  Loan,
  /** An existing word took on a new meaning. */
  Shift,
  /** Two words were joined. */
  Compound,
  /** An irregular form was made regular again. */
  Level,
  /** A word lost its older, irregular partner and got a new one with the regular ending. */
  Inflect,
}

/**
 * One form of one word, linked to the form it came from. Following `prev` (and `parts`) from any
 * form in any village leads all the way back to a root: the etymology is the data structure.
 */
export interface Form {
  readonly word: Word;
  /** Forms with the same number go back to the same coinage. */
  readonly ety: number;
  readonly how: How;
  readonly step: number;
  /** The village where this happened. */
  readonly place: number;
  readonly prev: Form | null;
  /** For compounds, the words that were joined. */
  readonly parts?: readonly [Form, Form];
  /** For sound changes, the wave that brought the change. */
  readonly wave?: Wave;
  /**
   * For words caught from a neighbour, the village that passed it on. A loan without one is a word
   * a village kept when it gave up its own language.
   */
  readonly from?: number;
  /** For shifts, compounds and loans: what the source word meant there. */
  readonly meant?: number;
}

export type WordOrder = 'SOV' | 'SVO' | 'VSO';
export interface Syntax {
  order: WordOrder;
  /** Does the adjective come before its noun? */
  adjFirst: boolean;
}

/** An innovation that starts in one village and may travel. */
export interface Wave {
  id: number;
  kind: 'sound' | 'word' | 'syntax';
  step: number;
  origin: number;
  law?: Law;
  /** For new words, the meaning and the word (its etymology), which may later be replaced itself. */
  slot?: number;
  ety?: number;
  syntax?: Syntax;
}

export interface Snapshot {
  step: number;
  forms: readonly Form[];
  syntax: Syntax;
}

export interface Chronicle {
  /** Step at which the village was founded, by people from `parent` (-1 for a first village). */
  founded: number;
  parent: number;
  /** One entry for every step in which anything changed, oldest first. */
  snapshots: Snapshot[];
  /**
   * Waves that reached the village, and when; those its founders brought, when it was founded. `until` marks
   * those it lost again by giving up its language.
   */
  waves: { wave: Wave; step: number; until?: number }[];
  /** Which proto-language its speech descends from, and since when. */
  stock: { step: number; proto: number }[];
}

export interface Takeover {
  step: number;
  /** The village that changed its language, and the one it took it from. */
  place: number;
  from: number;
}

export interface Era {
  from: number;
  contacts: Contacts;
}

export interface World {
  seed: number;
  terrain: Terrain;
  places: Places;
  /** Who is in touch with whom today; `eras` has it for every time. */
  contacts: Contacts;
  eras: Era[];
  protos: Proto[];
  /** First villages, one per proto-language. */
  origins: number[];
  chronicles: Chronicle[];
  waves: Wave[];
  takeovers: Takeover[];
}

/** How long a new way of speaking stays catching. */
const FRESH = 9;
const PRONOUNS = new Set(['i', 'you', 'we', 'who', 'not', 'this', 'in', 'and'].map((id) => slotOf(id)));

const NAMING: Record<Setting, string[]> = {
  coast: ['sea', 'boat', 'sand', 'fish', 'salt', 'wind'],
  river: ['river', 'water', 'fish', 'bridge', 'river'],
  mountain: ['mountain', 'stone', 'snow', 'high', 'bear'],
  forest: ['tree', 'wood', 'wolf', 'leaf', 'root'],
  plain: ['field', 'grass', 'cow', 'sheep', 'horn'],
};
const NAME_HEADS = ['village', 'house', 'field', 'road', 'stone', 'market', 'water', 'fire'];
const NAME_ADJS = ['old', 'new', 'big', 'white', 'black', 'red', 'green', 'high', 'long'];

/** A word in use, with what each sound law makes of it, as far as anyone has found out. */
interface Known extends Word {
  after: (Known | undefined)[];
  /** How alike it is to the words it has been compared with. */
  near: Map<Known, number>;
}

interface State {
  forms: Form[];
  /** The word of each form. */
  words: Known[];
  syntax: Syntax;
  held: Set<number>;
  /** Recent arrivals, for passing on. */
  fresh: { wave: Wave; step: number }[];
  dirty: boolean;
  inventory: Inventory | null;
}

/** How readily each meaning gets a new word, and how readily it takes a foreign one. */
const RESTLESS = CONCEPTS.map((c) => (1 - c.stable) ** 1.5);
const TRADED = CONCEPTS.map((c) => c.loan ** 1.5);

/** Words that would sound alike or have almost nothing left invite replacement. */
function isWorn(forms: readonly Form[], slot: number): boolean {
  const { word } = forms[slot]!;
  if (PRONOUNS.has(slot)) return false;
  if (word.s.length < 2) return true;
  if (word.s.length > 3 || vowelCount(word) > 1) return false;
  let same = 0;
  for (let i = 0; i < CONCEPTS.length; i++) if (forms[i]!.word.key === word.key) same++;
  return same > 1;
}

/** The sounds a language has, apart from length, and whether its consonants and vowels can be long. */
export interface Inventory {
  sounds: Set<Seg>;
  longC: boolean;
  longV: boolean;
}

export function inventoryOf(words: readonly Word[]): Inventory {
  const out: Inventory = { sounds: new Set(), longC: false, longV: false };
  // This runs whenever a village borrows a word, so it is written to be quick: a sound was seen
  // in this call if it carries this call's number.
  const call = ++calls;
  for (let i = 0; i < words.length; i++) {
    const { s } = words[i]!;
    for (let k = 0; k < s.length; k++) {
      const x = s[k]!;
      if (seen[x] === call) continue;
      seen[x] = call;
      out.sounds.add(withLong(x, false));
      if (long(x)) out[isV(x) ? 'longV' : 'longC'] = true;
    }
  }
  return out;
}
const seen = new Uint32Array(1 << 13);
let calls = 0;

/**
 * Whether a language can take a word just as it is: `adapt` would change nothing. It says no to
 * any word with a long sound, which takes the whole inventory to judge. Most borrowed words pass,
 * and a few of the language's own words are enough to show it.
 */
export function fits(w: Word, words: readonly Word[]): boolean {
  const wanted = ++calls;
  let missing = 0;
  for (let i = 0; i < w.s.length; i++) {
    const x = w.s[i]!;
    if (long(x) || x === w.s[i - 1]) return false;
    if (seen[x] === wanted) continue;
    seen[x] = wanted;
    missing++;
  }
  for (let i = 0; i < words.length && missing > 0; i++) {
    const { s } = words[i]!;
    for (let k = 0; k < s.length; k++) {
      const x = withLong(s[k]!, false);
      if (seen[x] !== wanted) continue;
      seen[x] = 0;
      missing--;
    }
  }
  return missing === 0;
}

/** Says a foreign word with the sounds one's own language has. */
export function adapt(w: Word, { sounds, longC, longV }: Inventory): Word {
  const s = w.s.map((x) => {
    const short = withLong(x, false);
    if (sounds.has(short)) return x;
    let best = short;
    let least = Infinity;
    for (const y of sounds) {
      if (isV(y) !== isV(x)) continue;
      const d = segDistance(short, y);
      if (d < least) {
        least = d;
        best = y;
      }
    }
    return best;
  });
  // Two sounds that became one count as long, so length comes last.
  const whole = tidy(s, w.stress);
  return makeWord(whole.s.map((x) => ((isV(x) ? longV : longC) ? x : withLong(x, false))), whole.stress);
}

/** The ending most nouns (or verbs) use, if there is a clear winner. */
export function productiveEnding(forms: readonly Form[], form: 'plural' | 'past'): Seg[] | null {
  const votes = new Map<string, { n: number; end: Seg[] }>();
  SLOTS.forEach((slot, i) => {
    if (slot.form !== form) return;
    const base = forms[slot.concept]!.word.s;
    const whole = forms[i]!.word.s;
    if (whole.length <= base.length || base.some((x, k) => whole[k] !== x)) return;
    const end = whole.slice(base.length);
    const vote = votes.get(end.join());
    if (vote) vote.n++;
    else votes.set(end.join(), { n: 1, end });
  });
  let top: { n: number; end: Seg[] } | null = null;
  for (const v of votes.values()) if (!top || v.n > top.n) top = v;
  return top && top.n >= 4 ? top.end : null;
}

/** Plurals and pasts that are neither their base with something added nor what the live ending makes. */
export function irregulars(forms: readonly Form[]): { base: number; slot: number }[] {
  const live = {
    plural: productiveEnding(forms, 'plural'),
    past: productiveEnding(forms, 'past'),
  };
  return INFLECTED.flatMap((slot, base) => {
    if (slot < 0) return [];
    const from = forms[base]!.word;
    const word = forms[slot]!.word;
    if (from.s.every((x, i) => word.s[i] === x)) return [];
    const end = live[SLOTS[slot]!.form as 'plural' | 'past'];
    // The live ending can wear away the last sound of the base, and is no less regular for it.
    return end && join(from, end).key === word.key ? [] : [{ base, slot }];
  });
}

/** The most sounds in a newly made compound. */
const LONGEST_COINED = 10;

/** How the simulation is tuned. Rates are per village per step of 25 years. */
export const TUNING = {
  sound: 0.018,
  word: 0.024,
  catchSound: 0.3,
  catchWord: 0.3,
  /** Likeness below which neighbours no longer copy each other, and above which they do freely. */
  deaf: 0.5,
  fluent: 0.92,
};

export interface Plan {
  seed: number;
  terrain: Terrain;
  places: Places;
  /** Who is in touch with whom, and from which step that holds. The first starts at 0. */
  eras: Era[];
}

export function planWorld(seed: number): Plan {
  const terrain = makeTerrain(seed);
  const places = placeVillages(terrain);
  return { seed, terrain, places, eras: [{ from: 0, contacts: findContacts(terrain, places.villages) }] };
}

export function simulate(plan: Plan): World {
  const run = simulateSteps(plan);
  for (;;) {
    const r = run.next();
    if (r.done) return r.value;
  }
}

/**
 * Runs the history of a world, yielding after each step so a caller can spread the work over
 * frames. Every decision is a hash of when, where and what, not the next number from a stream,
 * so a change to one part of the world leaves the rest of its history as it was until the
 * consequences reach it.
 */
export function* simulateSteps(plan: Plan): Generator<number, World> {
  const { seed, terrain, places, eras } = plan;
  const { villages } = places;
  const n = villages.length;
  const chronicles: Chronicle[] = villages.map(() => ({
    founded: -1,
    parent: -1,
    snapshots: [],
    waves: [],
    stock: [],
  }));
  const states: (State | null)[] = villages.map(() => null);
  const waves: Wave[] = [];
  const takeovers: Takeover[] = [];
  let etyCount = 0;

  const roll = (...what: number[]) => chance(seed, ...what);
  // Neighbours share most of their words, so the same law meets the same word again and again.
  // Each distinct word is one object here, and carries what every law so far has made of it.
  const lawIndex = new Map(LAWS.map((l, i) => [l, i]));
  const interned = new Map<string, Known>();
  const known = (w: Word): Known => {
    let k = interned.get(w.key);
    if (!k) {
      k = { s: w.s, stress: w.stress, key: w.key, after: new Array<undefined>(LAWS.length).fill(undefined), near: new Map() };
      interned.set(w.key, k);
    }
    return k;
  };
  const outcome = (law: number, w: Known): Known => {
    const before = w.after[law];
    if (before) return before;
    const word = LAWS[law]!.run(w);
    // Most laws leave most words alone, and give back the very word they were given.
    return (w.after[law] = word === w ? w : known(word));
  };
  const setForm = (st: State, slot: number, form: Form) => {
    st.forms[slot] = form;
    st.words[slot] = known(form.word);
    st.dirty = true;
    st.inventory = null;
  };
  const inventory = (st: State) => (st.inventory ??= inventoryOf(st.words));
  const borrowed = (st: State, w: Word) => (fits(w, st.words) ? w : adapt(w, inventory(st)));

  // ── Founding ─────────────────────────────────────────────────────────────────────────────
  const nameVillage = (v: Village, forms: readonly Form[], step: number): Form => {
    const rng = new Rng(seed, 51, v.id);
    const first = slotOf(rng.bool(0.3) ? rng.pick(NAME_ADJS) : rng.pick(NAMING[v.setting]));
    let second = slotOf(rng.pick(NAME_HEADS));
    if (second === first) second = slotOf('village');
    return compound(forms[first]!, forms[second]!, step, v.id);
  };
  const compound = (a: Form, b: Form, step: number, place: number): Form => ({
    word: join(a.word, b.word.s),
    ety: etyCount++,
    how: How.Compound,
    step,
    place,
    prev: null,
    parts: [a, b],
  });

  const found = (v: Village, parent: number, step: number) => {
    const from = states[parent]!;
    const forms = [...from.forms];
    forms[NAME_SLOT] = nameVillage(v, forms, step);
    states[v.id] = {
      forms,
      words: forms.map((f) => known(f.word)),
      syntax: from.syntax,
      held: new Set(from.held),
      fresh: [...from.fresh],
      dirty: true,
      inventory: null,
    };
    const c = chronicles[v.id]!;
    c.founded = step;
    c.parent = parent;
    c.waves = chronicles[parent]!.waves.filter((w) => w.until === undefined).map(({ wave }) => ({ wave, step }));
    c.stock = [{ step, proto: stockAt(chronicles[parent]!, step) }];
  };

  const { origins, protos } = chooseOrigins(seed, villages);
  origins.forEach((o, k) => {
    const proto = protos[k]!;
    const forms = proto.words.map(
      (word): Form => ({ word, ety: etyCount++, how: How.Root, step: 0, place: o, prev: null }),
    );
    forms.push(nameVillage(villages[o]!, forms, 0));
    const rng = new Rng(seed, 52, k);
    states[o] = {
      forms,
      words: forms.map((f) => known(f.word)),
      syntax: { order: rng.pick(['SOV', 'SOV', 'SVO', 'SVO', 'VSO']), adjFirst: rng.bool(0.5) },
      held: new Set(),
      fresh: [],
      dirty: true,
      inventory: null,
    };
    chronicles[o]!.founded = 0;
    chronicles[o]!.stock = [{ step: 0, proto: k }];
  });

  // ── Ways of speaking ─────────────────────────────────────────────────────────────────────
  const applyLaw = (place: number, wave: Wave, step: number): number => {
    const st = states[place]!;
    const law = lawIndex.get(wave.law!)!;
    let hits = 0;
    for (let i = 0; i < st.words.length; i++) {
      const was = st.words[i]!;
      const word = outcome(law, was);
      if (word === was) continue;
      const old = st.forms[i]!;
      hits++;
      st.words[i] = word;
      st.forms[i] = { word, ety: old.ety, how: How.Law, step, place, prev: old, wave };
    }
    if (hits > 0) {
      st.dirty = true;
      st.inventory = null;
    }
    return hits;
  };
  const hold = (place: number, wave: Wave, step: number) => {
    const st = states[place]!;
    st.held.add(wave.id);
    st.fresh.push({ wave, step });
    chronicles[place]!.waves.push({ wave, step });
  };
  const start = (wave: Wave) => {
    waves.push(wave);
    hold(wave.origin, wave, wave.step);
  };

  /** Chooses a sound law that suits the language as it is now. */
  const innovateSound = (place: number, step: number) => {
    const st = states[place]!;
    const rng = new Rng(seed, 53, step, place);
    const tried: Law[] = [];
    const scores: number[] = [];
    const base = LAWS.map((l) => l.weight);
    const sample: Known[] = [];
    for (let i = 0; i < CONCEPTS.length; i += 3) sample.push(st.words[i]!);
    const meanLength = sample.reduce((a, w) => a + w.s.length, 0) / sample.length;
    for (let k = 0; k < 11; k++) {
      const i = rng.weighted(base);
      if (i < 0) break;
      base[i] = 0;
      const law = LAWS[i]!;
      let hits = 0;
      let shrink = 0;
      const before = new Set<Known>();
      const after = new Set<Known>();
      for (const w of sample) {
        const r = outcome(i, w);
        before.add(w);
        after.add(r);
        if (r !== w) hits++;
        shrink += w.s.length - r.s.length;
      }
      if (hits === 0) continue;
      const share = hits / sample.length;
      let score = law.weight * Math.min(1, share * 9) * (share > 0.45 ? 0.45 : 1);
      // Changes that would make many words sound the same rarely take hold.
      score *= Math.exp(-(before.size - after.size) * 0.8);
      // Nor do short words keep shrinking, or long ones keep growing, for ever.
      const drift = (shrink / sample.length) * (meanLength < 4 ? 5 - meanLength : 0.6);
      score *= Math.exp(-Math.max(0, drift) * 5);
      if (shrink < 0 && meanLength > 5) score *= 0.4;
      tried.push(law);
      scores.push(score);
    }
    const pick = rng.weighted(scores);
    if (pick < 0) return;
    const wave: Wave = {
      id: hash(seed, 1, step, place),
      kind: 'sound',
      step,
      origin: place,
      law: tried[pick]!,
    };
    applyLaw(place, wave, step);
    start(wave);
  };

  /** Gives a meaning a new word, made from others the way languages do. */
  const innovateWord = (place: number, step: number) => {
    const st = states[place]!;
    const rng = new Rng(seed, 54, step, place);
    const slot = rng.weighted(
      CONCEPTS.map((_, i) => RESTLESS[i]! * (isWorn(st.forms, i) ? 14 : 1)),
    );
    const sources = CONCEPTS[slot]!.from;
    if (sources.length === 0) return;
    const source: Source = rng.pick(sources);
    const old = st.forms[slot]!;
    let form: Form;
    if (typeof source === 'string') {
      const from = slotOf(source);
      const src = st.forms[from]!;
      // A word already used for the source can't tell the two apart; nor can a worn-out one.
      if (src.word.key === old.word.key || src.word.s.length < 2 || src.ety === old.ety) return;
      form = { word: src.word, ety: src.ety, how: How.Shift, step, place, prev: src, meant: from };
    } else {
      const [a, b] = source.map(slotOf) as [number, number];
      form = compound(st.forms[a]!, st.forms[b]!, step, place);
      // Nobody makes a new word of a mouthful, such as a compound of compounds.
      if (form.word.s.length > LONGEST_COINED) return;
    }
    setForm(st, slot, form);
    inflect(place, slot, step);
    start({ id: hash(seed, 2, step, place), kind: 'word', step, origin: place, slot, ety: form.ety });
  };

  /** After a word is replaced, its plural or past is built afresh with the regular ending. */
  const inflect = (place: number, slot: number, step: number) => {
    const st = states[place]!;
    const target = INFLECTED[slot]!;
    if (target < 0) return;
    const end = productiveEnding(st.forms, SLOTS[target]!.form as 'plural' | 'past');
    if (!end) return;
    const base = st.forms[slot]!;
    const word = join(base.word, end);
    setForm(st, target, { word, ety: base.ety, how: How.Inflect, step, place, prev: base });
  };

  /** Children say foots until it sticks. */
  const levelOne = (place: number, step: number) => {
    const st = states[place]!;
    const rng = new Rng(seed, 55, step, place);
    const slot = rng.int(CONCEPTS.length);
    const target = INFLECTED[slot]!;
    if (target < 0) return;
    const end = productiveEnding(st.forms, SLOTS[target]!.form as 'plural' | 'past');
    if (!end) return;
    const base = st.forms[slot]!;
    const word = join(base.word, end);
    if (word.key === st.forms[target]!.word.key) return;
    setForm(st, target, { word, ety: base.ety, how: How.Level, step, place, prev: base });
  };

  const innovateSyntax = (place: number, step: number) => {
    const st = states[place]!;
    const next = { ...st.syntax };
    if (roll(56, step, place) < 0.5) next.adjFirst = !next.adjFirst;
    // Verb-last languages drift to verb-middle far more often than the other way round.
    else next.order = st.syntax.order === 'SVO' ? (roll(57, step, place) < 0.6 ? 'VSO' : 'SOV') : 'SVO';
    st.syntax = next;
    st.dirty = true;
    start({ id: hash(seed, 3, step, place), kind: 'syntax', step, origin: place, syntax: next });
  };

  // ── How well neighbours understand each other ────────────────────────────────────────────
  const closeness = new Map<number, number>();
  const pair = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  const alike = (a: Known, b: Known): number => {
    if (a === b) return 1;
    let d = a.near.get(b);
    if (d === undefined) {
      d = 1 - wordDistance(a, b);
      a.near.set(b, d);
      b.near.set(a, d);
    }
    return d;
  };
  const measure = (a: number, b: number): number => {
    const fa = states[a]!.forms;
    const fb = states[b]!.forms;
    let sum = 0;
    for (let k = 0; k < CORE.length; k += 2) {
      const x = fa[CORE[k]!]!;
      const y = fb[CORE[k]!]!;
      if (x.ety === y.ety) sum += alike(states[a]!.words[CORE[k]!]!, states[b]!.words[CORE[k]!]!);
    }
    return sum / Math.ceil(CORE.length / 2);
  };
  /** 0: strangers to each other's speech. 1: they talk without noticing a difference. */
  const affinity = (a: number, b: number): number => {
    const sim = closeness.get(pair(a, b)) ?? 0;
    const f = Math.min(1, Math.max(0, (sim - TUNING.deaf) / (TUNING.fluent - TUNING.deaf)));
    return f * f * (3 - 2 * f);
  };

  // ── The years go by ──────────────────────────────────────────────────────────────────────
  let era = 0;
  for (let step = 0; step <= STEPS; step++) {
    while (era + 1 < eras.length && eras[era + 1]!.from <= step) era++;
    const contacts = eras[era]!.contacts;

    // People move into empty country next to where they live.
    if (step > 0) {
      for (const v of villages) {
        if (states[v.id]) continue;
        const settled = contacts[v.id]!.filter((c) => {
          const f = chronicles[c.to]!.founded;
          return f >= 0 && f < step;
        });
        const pull = settled.reduce((a, c) => a + c.weight, 0);
        const late = step > 40 ? 0.25 : 0;
        if (settled.length === 0 || roll(60, step, v.id) > Math.min(0.3, pull * 0.32) + late) continue;
        const k = new Rng(seed, 61, step, v.id).weighted(settled.map((c) => c.weight));
        found(v, settled[k]!.to, step);
      }
      // A village no one can reach on foot or by short crossing is found by a storm-blown boat.
      if (step === 48) {
        for (const v of villages) {
          if (states[v.id]) continue;
          let near = -1;
          let least = Infinity;
          for (const o of villages) {
            const d = Math.hypot(o.x - v.x, o.y - v.y);
            if (states[o.id] && chronicles[o.id]!.founded < step && d < least) {
              least = d;
              near = o.id;
            }
          }
          found(v, near, step);
        }
      }
    }

    // Those a new strait or ridge has parted start afresh if a road ever joins them again.
    if (era > 0 && eras[era]!.from === step) {
      const met = new Set(contacts.flatMap((list, a) => list.map((c) => pair(a, c.to))));
      for (const key of closeness.keys()) if (!met.has(key)) closeness.delete(key);
    }

    // Speech drifts slowly enough to compare every third step, but newly met neighbours, such as
    // a village just founded, are compared at once.
    contacts.forEach((list, a) => {
      for (const c of list) {
        if (c.to < a || !states[a] || !states[c.to]) continue;
        if (step % 3 === 0 || !closeness.has(pair(a, c.to))) closeness.set(pair(a, c.to), measure(a, c.to));
      }
    });

    // What neighbours picked up lately, as it stood when the step began.
    const news = states.map((st) => st?.fresh.filter((f) => step - f.step <= FRESH) ?? []);

    for (const v of villages) {
      const st = states[v.id];
      if (!st) continue;
      const age = step - chronicles[v.id]!.founded;
      // Communities that have just moved apart are the ones that change fastest.
      const pace = age < 8 ? 1.7 : 1;
      if (roll(62, step, v.id) < TUNING.sound * pace) innovateSound(v.id, step);
      if (roll(63, step, v.id) < TUNING.word * pace) innovateWord(v.id, step);
      if (roll(64, step, v.id) < 0.0012) innovateSyntax(v.id, step);
      if (roll(65, step, v.id) < 0.12) levelOne(v.id, step);

      const dice = hash(seed, 66, step, v.id);
      for (const c of contacts[v.id]!) {
        const other = states[c.to];
        if (!other) continue;
        const kin = affinity(v.id, c.to);
        const likely = c.weight * Math.max(TUNING.catchSound, TUNING.catchWord) * (0.015 + 0.985 * kin);
        for (const { wave } of news[c.to]!) {
          // The dice are cheaper than the memory, and most of the time they say no.
          const luck = (mix(dice, wave.id) >>> 0) / 4294967296;
          if (luck >= likely || st.held.has(wave.id)) continue;
          const catching = wave.kind === 'sound' ? TUNING.catchSound : TUNING.catchWord;
          // Strangers' ways of pronouncing rarely rub off, but it happens.
          const p = c.weight * catching * (0.015 + 0.985 * kin);
          if (luck >= p) continue;
          if (wave.kind === 'sound') {
            if (applyLaw(v.id, wave, step) === 0) continue;
          } else if (wave.kind === 'word') {
            const slot = wave.slot!;
            const theirs = other.forms[slot]!;
            // They may have replaced the word themselves since.
            if (theirs.ety !== wave.ety || theirs.ety === st.forms[slot]!.ety) continue;
            setForm(st, slot, {
              word: borrowed(st, theirs.word),
              ety: theirs.ety,
              how: kin > 0.25 ? How.Spread : How.Loan,
              step,
              place: v.id,
              from: c.to,
              prev: theirs,
              meant: slot,
            });
            inflect(v.id, slot, step);
          } else {
            st.syntax = wave.syntax!;
            st.dirty = true;
          }
          hold(v.id, wave, step);
        }

        // Trade between strangers carries words for the things traded.
        if (kin < 0.5 && roll(67, step, v.id, c.to) < c.weight * 0.16 * (1 - kin)) {
          const rng = new Rng(seed, 68, step, v.id, c.to);
          const slot = rng.weighted(
            CONCEPTS.map((_, i) => (st.forms[i]!.ety === other.forms[i]!.ety ? 0 : TRADED[i]!)),
          );
          if (slot >= 0) {
            const theirs = other.forms[slot]!;
            setForm(st, slot, {
              word: borrowed(st, theirs.word),
              ety: theirs.ety,
              how: How.Loan,
              step,
              place: v.id,
              from: c.to,
              prev: theirs,
              meant: slot,
            });
            inflect(v.id, slot, step);
            const id = hash(seed, 4, step, v.id, c.to);
            start({ id, kind: 'word', step, origin: v.id, slot, ety: theirs.ety });
          }
        }
      }
    }

    // Now and then a village gives up its language for a powerful neighbour's.
    if (step > 44) {
      for (const v of villages) {
        if (!states[v.id] || roll(70, step, v.id) >= 0.0011) continue;
        const strangers = contacts[v.id]!.filter((c) => states[c.to] && affinity(v.id, c.to) < 0.6);
        if (strangers.length === 0) continue;
        const rng = new Rng(seed, 71, step, v.id);
        const from = strangers[rng.weighted(strangers.map((c) => c.weight))]!.to;
        takeOver(v.id, from, step, rng);
        for (const c of contacts[v.id]!) {
          if (states[c.to]) closeness.set(pair(v.id, c.to), measure(v.id, c.to));
        }
      }
    }

    for (const v of villages) {
      const st = states[v.id];
      if (!st) continue;
      st.fresh = st.fresh.filter((f) => step - f.step <= FRESH);
      if (!st.dirty) continue;
      st.dirty = false;
      chronicles[v.id]!.snapshots.push({ step, forms: st.forms.slice(), syntax: st.syntax });
    }
    yield step;
  }

  /** The village adopts another's language whole, keeping its name and a few homely words. */
  function takeOver(place: number, from: number, step: number, rng: Rng) {
    const st = states[place]!;
    const src = states[from]!;
    const mine = st.forms;
    const inv = inventory(src);
    st.forms = [...src.forms];
    st.words = [...src.words];
    const keep = (slot: number) => {
      const old = mine[slot]!;
      setForm(st, slot, {
        word: adapt(old.word, inv),
        ety: old.ety,
        how: How.Loan,
        step,
        place,
        prev: old,
        meant: slot,
      });
    };
    keep(NAME_SLOT);
    CONCEPTS.forEach((c, slot) => {
      if (c.stable < 0.75 && !PRONOUNS.has(slot) && mine[slot]!.ety !== src.forms[slot]!.ety && rng.bool(0.07)) {
        keep(slot);
        inflect(place, slot, step);
      }
    });
    st.syntax = src.syntax;
    st.held = new Set(src.held);
    st.fresh = [...src.fresh];
    st.dirty = true;
    st.inventory = null;
    const c = chronicles[place]!;
    c.waves = [
      ...c.waves.map((w) => (w.until === undefined ? { ...w, until: step } : w)),
      ...chronicles[from]!.waves
        .filter((w) => w.until === undefined)
        .map((w) => ({ wave: w.wave, step })),
    ];
    c.stock.push({ step, proto: stockAt(chronicles[from]!, step) });
    takeovers.push({ step, place, from });
  }

  // Only the words themselves are needed from here on.
  for (const k of interned.values()) {
    k.after = [];
    k.near.clear();
  }
  return {
    seed,
    terrain,
    places,
    contacts: eras[eras.length - 1]!.contacts,
    eras,
    protos,
    origins,
    chronicles,
    waves,
    takeovers,
  };
}

/** Two or three first villages, as far from each other as the island allows. */
function chooseOrigins(seed: number, villages: readonly Village[]) {
  const rng = new Rng(seed, 50);
  const count = rng.bool(0.5) ? 3 : 2;
  const origins = [rng.int(villages.length)];
  // Restart from the far end, so the first village isn't stuck in the middle.
  const farthest = (from: number[]) => {
    let best = 0;
    let most = -1;
    for (const v of villages) {
      const d = Math.min(...from.map((o) => Math.hypot(villages[o]!.x - v.x, villages[o]!.y - v.y)));
      if (d > most) {
        most = d;
        best = v.id;
      }
    }
    return best;
  };
  origins[0] = farthest(origins);
  while (origins.length < count) origins.push(farthest(origins));
  return { origins, protos: origins.map((_, k) => makeProto(hash(seed, 49, k))) };
}

/** Who is in touch with whom at a step. */
export function contactsAt(world: World, step: number): Contacts {
  let found = world.eras[0]!;
  for (const e of world.eras) if (e.from <= step) found = e;
  return found.contacts;
}

/** The state of a village's language at a step, or null before it was founded. */
export function snapshotAt(c: Chronicle, step: number): Snapshot | null {
  const list = c.snapshots;
  if (list.length === 0 || list[0]!.step > step) return null;
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid]!.step <= step) lo = mid;
    else hi = mid - 1;
  }
  return list[lo]!;
}

/** The proto-language a village's speech descends from at a step. */
export function stockAt(c: Chronicle, step: number): number {
  let proto = -1;
  for (const s of c.stock) if (s.step <= step) proto = s.proto;
  return proto;
}

export function formAt(world: World, place: number, slot: number, step: number): Form | null {
  return snapshotAt(world.chronicles[place]!, step)?.forms[slot] ?? null;
}

/** Every stage of a form, from its beginning to now. */
export function lineage(form: Form): Form[] {
  const out: Form[] = [];
  for (let f: Form | null = form; f; f = f.prev) out.push(f);
  return out.reverse();
}

export function consonantsAndVowels(forms: readonly Form[]): { consonants: Seg[]; vowels: Seg[] } {
  const all = [...new Set(forms.flatMap((f) => f.word.s.map(plain)))];
  return { consonants: all.filter(isC), vowels: all.filter(isV) };
}

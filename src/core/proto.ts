import { CONCEPTS, INFLECTED, SLOTS } from './concepts.ts';
import {
  type Seg,
  type Word,
  goodOnset,
  isC,
  isV,
  long,
  makeWord,
  seg,
  sonority,
  tidy,
  withLong,
  wordDistance,
} from './phon.ts';
import { Rng } from './rng.ts';

export type StressRule = 'first' | 'penult' | 'last';

export interface Proto {
  consonants: Seg[];
  vowels: Seg[];
  stress: StressRule;
  /** Endings for the plural and the past tense. */
  plural: Seg[];
  past: Seg[];
  /** One word per slot, except the village name. */
  words: Word[];
}

const segs = (ipa: string): Seg[] => ipa.split(' ').map(seg);

const VOWELS: [weight: number, ipa: string][] = [
  [2, 'a i u'],
  [5, 'a e i o u'],
  [3, 'a e i o u aː eː iː oː uː'],
  [2, 'a i u aː iː uː'],
  [2, 'a ɛ e i ɔ o u'],
  [1, 'a e i o u ɨ'],
  [1, 'a e i o u ə aː iː uː'],
];

/** Places stress on a freshly built word. */
export function stressBy(rule: StressRule, s: readonly Seg[]): number {
  const vowels = s.flatMap((x, i) => (isV(x) ? [i] : []));
  if (vowels.length === 0) return -1;
  if (rule === 'first') return vowels[0]!;
  if (rule === 'last') return vowels[vowels.length - 1]!;
  return vowels[Math.max(0, vowels.length - 2)]!;
}

/**
 * Joins two words or a word and an ending, dropping a sound at the seam where the clash would be
 * unsayable. The first part keeps its stress.
 */
export function join(a: Word, b: readonly Seg[]): Word {
  const left = [...a.s];
  const right = [...b];
  const end = left[left.length - 1]!;
  if (isV(end) && isV(right[0]!)) {
    if (left.length - 1 !== a.stress) left.pop();
    else if (right.filter(isV).length > 1) right.shift();
  } else if (isC(end) && isC(right[0]!)) {
    const crowded = left.length > 1 && isC(left[left.length - 2]!);
    const heavy = right.length > 1 && isC(right[1]!);
    if (crowded || heavy || long(end)) {
      if (crowded || heavy) left.pop();
      else left[left.length - 1] = withLong(end, false);
    }
  }
  return tidy([...left, ...right], a.stress);
}

/** Invents a language: its sounds, how they combine, and a word for every meaning. */
export function makeProto(seed: number): Proto {
  const rng = new Rng(seed, 31);
  const consonants = segs('p t k s m n');
  const maybe = (p: number, ipa: string) => {
    if (rng.bool(p)) consonants.push(...segs(ipa));
  };
  maybe(0.65, 'b d ɡ');
  maybe(0.3, 'pʰ tʰ kʰ');
  maybe(0.3, 'kʷ');
  maybe(0.2, 'q');
  maybe(0.25, 'ʔ');
  maybe(0.5, 'h');
  maybe(0.2, 'x');
  maybe(0.25, 'f');
  maybe(0.2, 'θ');
  maybe(0.2, 'ʃ');
  maybe(0.2, 'ts');
  maybe(0.2, 'tʃ');
  maybe(0.35, 'ŋ');
  maybe(0.75, 'w');
  maybe(0.75, 'j');
  if (rng.bool(0.75)) consonants.push(...segs('r l'));
  else consonants.push(rng.pick(segs('r l')));

  const system = VOWELS[rng.weighted(VOWELS.map((v) => v[0]))]!;
  const vowels = segs(system[1]);
  const stress: StressRule = rng.pick(['first', 'first', 'penult', 'last']);

  // Each language likes some sounds more than others.
  const cWeight = consonants.map(() => rng.range(0.4, 1.6));
  const vWeight = vowels.map((v) => rng.range(0.5, 1.5) * (long(v) ? 0.4 : 1));
  const pickC = (ok: (s: Seg) => boolean): Seg =>
    consonants[rng.weighted(consonants.map((c, i) => (ok(c) ? cWeight[i]! : 0)))]!;
  const pickV = (): Seg => vowels[rng.weighted(vWeight)]!;

  const pOnset = rng.range(0.85, 1);
  const pCluster = rng.bool(0.5) ? rng.range(0.05, 0.2) : 0;
  const pCoda = rng.bool(0.25) ? 0.06 : rng.range(0.2, 0.55);
  const pTwo = rng.range(0.45, 0.85);
  const codas = consonants.filter((c) => c !== seg('h') && c !== seg('kʷ') && sonority(c) < 4);
  const hasLiquid = (x: Seg) => sonority(x) === 3;

  const root = (sizes: number): Seg[] => {
    const s: Seg[] = [];
    for (let k = 0; k < sizes; k++) {
      if (rng.bool(pOnset) || k > 0) {
        const first = pickC(() => true);
        s.push(first);
        if (rng.bool(pCluster) && sonority(first) === 0) {
          const second = pickC(hasLiquid);
          if (goodOnset(first, second)) s.push(second);
        }
      }
      s.push(pickV());
      // Closed syllables inside a word are rarer than at its end.
      if (rng.bool(k === sizes - 1 ? pCoda : pCoda * 0.4)) s.push(pickC((c) => codas.includes(c)));
    }
    return s;
  };

  const ending = (avoid?: Seg[]): Seg[] => {
    for (;;) {
      const v = withLong(pickV(), false);
      const c = pickC((x) => codas.includes(x));
      const e = rng.pick([[v], [v, c], [c, v], [v, c]]);
      if (!avoid || e.join() !== avoid.join()) return e;
    }
  };
  // An i in the ending is what sets umlaut off later, so make it reasonably common.
  let plural = ending();
  if (rng.bool(0.45)) plural = plural.map((x) => (isV(x) ? seg('i') : x));
  const past = ending(plural);

  const words: Word[] = [];
  for (const c of CONCEPTS) {
    const small = c.pos === 'other' || c.pos === 'number';
    for (let attempt = 0; ; attempt++) {
      const sizes = rng.bool(small ? pTwo * 0.35 : pTwo) ? (rng.bool(0.12) ? 3 : 2) : 1;
      const s = root(sizes);
      if (s.length < 2) continue;
      const w = tidy(s, stressBy(stress, s));
      if (attempt < 40 && words.some((o) => wordDistance(o, w) < 0.2)) continue;
      words.push(w);
      break;
    }
  }
  CONCEPTS.forEach((c, i) => {
    if (INFLECTED[i]! < 0) return;
    const joined = join(words[i]!, c.plural ? plural : past);
    words[INFLECTED[i]!] = makeWord(joined.s, stressBy(stress, joined.s));
  });
  if (words.length !== SLOTS.length - 1) throw new Error('A meaning has no word');
  return { consonants, vowels, stress, plural, past, words };
}

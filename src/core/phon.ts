/**
 * Speech sounds as small integers, one bit field per articulatory feature, so that a sound law
 * is arithmetic ("same sound, but voiced") rather than a table of letters.
 */
export type Seg = number;

export const enum Manner {
  Stop,
  Affricate,
  Fricative,
  Nasal,
  Trill,
  Tap,
  Lateral,
  Approximant,
}

export const enum Place {
  Bilabial,
  Labiodental,
  Dental,
  Alveolar,
  Postalveolar,
  Retroflex,
  Palatal,
  Velar,
  Uvular,
  Glottal,
}

export const enum Voice {
  Voiceless,
  Voiced,
  Aspirated,
}

/** Secondary articulation. */
export const enum Sec {
  None,
  Palatal,
  Labial,
}

/** Vowel height, from close (i, u) to open (a). */
export const enum Height {
  Close,
  CloseMid,
  OpenMid,
  Open,
}

export const enum Back {
  Front,
  Central,
  Back,
}

export const enum Tone {
  None,
  High,
  Low,
}

const VOWEL = 1;
const V_LONG = 1 << 7;
const V_NASAL = 1 << 6;
const V_ROUND = 1 << 5;
const C_LONG = 1 << 12;

export function cons(manner: Manner, place: Place, voice: Voice, sec = Sec.None): Seg {
  return (manner << 1) | (place << 4) | (voice << 8) | (sec << 10);
}

export function vowel(height: Height, back: Back, round = false): Seg {
  return VOWEL | (height << 1) | (back << 3) | (round ? V_ROUND : 0);
}

export const isV = (s: Seg): boolean => (s & VOWEL) === 1;
export const isC = (s: Seg): boolean => (s & VOWEL) === 0;

// Consonant features.
export const manner = (s: Seg): Manner => (s >> 1) & 7;
export const place = (s: Seg): Place => (s >> 4) & 15;
export const voice = (s: Seg): Voice => (s >> 8) & 3;
export const sec = (s: Seg): Sec => (s >> 10) & 3;
export const withManner = (s: Seg, m: Manner): Seg => (s & ~(7 << 1)) | (m << 1);
export const withPlace = (s: Seg, p: Place): Seg => (s & ~(15 << 4)) | (p << 4);
export const withVoice = (s: Seg, v: Voice): Seg => (s & ~(3 << 8)) | (v << 8);
export const withSec = (s: Seg, x: Sec): Seg => (s & ~(3 << 10)) | (x << 10);

// Vowel features.
export const height = (s: Seg): Height => (s >> 1) & 3;
export const back = (s: Seg): Back => (s >> 3) & 3;
export const round = (s: Seg): boolean => (s & V_ROUND) !== 0;
export const nasal = (s: Seg): boolean => (s & V_NASAL) !== 0;
export const tone = (s: Seg): Tone => (s >> 8) & 3;
export const withHeight = (s: Seg, h: Height): Seg => (s & ~(3 << 1)) | (h << 1);
export const withBack = (s: Seg, b: Back): Seg => (s & ~(3 << 3)) | (b << 3);
export const withRound = (s: Seg, r: boolean): Seg => (r ? s | V_ROUND : s & ~V_ROUND);
export const withNasal = (s: Seg, n: boolean): Seg => (n ? s | V_NASAL : s & ~V_NASAL);
export const withTone = (s: Seg, t: Tone): Seg => (s & ~(3 << 8)) | (t << 8);

export const long = (s: Seg): boolean => (s & (isV(s) ? V_LONG : C_LONG)) !== 0;
export function withLong(s: Seg, l: boolean): Seg {
  const bit = isV(s) ? V_LONG : C_LONG;
  return l ? s | bit : s & ~bit;
}

export function isObstruent(s: Seg): boolean {
  return isC(s) && manner(s) <= Manner.Fricative;
}
export const isStop = (s: Seg): boolean => isC(s) && manner(s) === Manner.Stop;
export const isFricative = (s: Seg): boolean => isC(s) && manner(s) === Manner.Fricative;
export const isNasalC = (s: Seg): boolean => isC(s) && manner(s) === Manner.Nasal;
export function isLiquid(s: Seg): boolean {
  return isC(s) && manner(s) >= Manner.Trill && manner(s) <= Manner.Lateral;
}
export const isGlide = (s: Seg): boolean => isC(s) && manner(s) === Manner.Approximant;
export const isVoiced = (s: Seg): boolean => isV(s) || voice(s) === Voice.Voiced;

export function sonority(s: Seg): number {
  if (isV(s)) return 5;
  const m = manner(s);
  if (m <= Manner.Affricate) return 0;
  if (m === Manner.Fricative) return 1;
  if (m === Manner.Nasal) return 2;
  return m === Manner.Approximant ? 4 : 3;
}

/** Every plain sound: [IPA, everyday spelling, segment]. */
const TABLE: [string, string, Seg][] = [];
const pair = (m: Manner, p: Place, ipa: string, roman: string) => {
  const [a, b] = ipa.split(' ');
  const [ra, rb] = roman.split(' ');
  if (a !== '-') TABLE.push([a!, ra!, cons(m, p, Voice.Voiceless)]);
  if (b) TABLE.push([b, rb!, cons(m, p, Voice.Voiced)]);
};
pair(Manner.Stop, Place.Bilabial, 'p b', 'p b');
pair(Manner.Stop, Place.Alveolar, 't d', 't d');
pair(Manner.Stop, Place.Retroflex, 'ʈ ɖ', 'ṭ ḍ');
pair(Manner.Stop, Place.Palatal, 'c ɟ', 'ky gy');
pair(Manner.Stop, Place.Velar, 'k ɡ', 'k g');
pair(Manner.Stop, Place.Uvular, 'q ɢ', 'q g');
pair(Manner.Stop, Place.Glottal, 'ʔ', '’');
pair(Manner.Affricate, Place.Labiodental, 'pf bv', 'pf bv');
pair(Manner.Affricate, Place.Alveolar, 'ts dz', 'ts dz');
pair(Manner.Affricate, Place.Postalveolar, 'tʃ dʒ', 'ch j');
pair(Manner.Affricate, Place.Retroflex, 'ʈʂ ɖʐ', 'ch j');
pair(Manner.Fricative, Place.Bilabial, 'ɸ β', 'f v');
pair(Manner.Fricative, Place.Labiodental, 'f v', 'f v');
pair(Manner.Fricative, Place.Dental, 'θ ð', 'th dh');
pair(Manner.Fricative, Place.Alveolar, 's z', 's z');
pair(Manner.Fricative, Place.Postalveolar, 'ʃ ʒ', 'sh zh');
pair(Manner.Fricative, Place.Retroflex, 'ʂ ʐ', 'ṣ ẓ');
pair(Manner.Fricative, Place.Palatal, 'ç ʝ', 'hy y');
pair(Manner.Fricative, Place.Velar, 'x ɣ', 'kh gh');
pair(Manner.Fricative, Place.Uvular, 'χ ʁ', 'kh r');
pair(Manner.Fricative, Place.Glottal, 'h ɦ', 'h h');
pair(Manner.Nasal, Place.Bilabial, '- m', '- m');
pair(Manner.Nasal, Place.Alveolar, '- n', '- n');
pair(Manner.Nasal, Place.Retroflex, '- ɳ', '- ṇ');
pair(Manner.Nasal, Place.Palatal, '- ɲ', '- ny');
pair(Manner.Nasal, Place.Velar, '- ŋ', '- ng');
pair(Manner.Trill, Place.Alveolar, '- r', '- r');
pair(Manner.Tap, Place.Alveolar, '- ɾ', '- r');
pair(Manner.Tap, Place.Retroflex, '- ɽ', '- ṛ');
pair(Manner.Lateral, Place.Alveolar, '- l', '- l');
pair(Manner.Lateral, Place.Retroflex, '- ɭ', '- ḷ');
pair(Manner.Lateral, Place.Palatal, '- ʎ', '- ly');
pair(Manner.Approximant, Place.Bilabial, '- w', '- w');
pair(Manner.Approximant, Place.Palatal, '- j', '- y');
const vow = (h: Height, b: Back, plain: string, rounded: string, rp: string, rr: string) => {
  TABLE.push([plain, rp, vowel(h, b)], [rounded, rr, vowel(h, b, true)]);
};
vow(Height.Close, Back.Front, 'i', 'y', 'i', 'ü');
vow(Height.CloseMid, Back.Front, 'e', 'ø', 'e', 'ö');
vow(Height.OpenMid, Back.Front, 'ɛ', 'œ', 'e', 'ö');
vow(Height.Open, Back.Front, 'æ', 'ɶ', 'ä', 'ö');
vow(Height.Close, Back.Central, 'ɨ', 'ʉ', 'ï', 'ü');
vow(Height.CloseMid, Back.Central, 'ə', 'ɵ', 'e', 'ö');
vow(Height.OpenMid, Back.Central, 'ɐ', 'ɞ', 'a', 'o');
TABLE.push(['a', 'a', vowel(Height.Open, Back.Central)]);
vow(Height.Close, Back.Back, 'ɯ', 'u', 'ï', 'u');
vow(Height.CloseMid, Back.Back, 'ɤ', 'o', 'e', 'o');
vow(Height.OpenMid, Back.Back, 'ʌ', 'ɔ', 'a', 'o');
vow(Height.Open, Back.Back, 'ɑ', 'ɒ', 'a', 'o');

const BY_SEG = new Map(TABLE.map(([ipa, roman, seg]) => [seg, { ipa, roman }]));
const BY_IPA = new Map(TABLE.map(([ipa, , seg]) => [ipa, seg]));
BY_IPA.set('g', BY_IPA.get('ɡ')!);

/** The sound without length, nasality, tone, aspiration or secondary articulation. */
export function plain(s: Seg): Seg {
  if (isV(s)) return s & ~(V_LONG | V_NASAL | (3 << 8));
  const v = voice(s) === Voice.Aspirated ? withVoice(s, Voice.Voiceless) : s;
  return withLong(withSec(v, Sec.None), false);
}

/** True for combinations of features that have a symbol, and so can be written and spoken. */
export function exists(s: Seg): boolean {
  return BY_SEG.has(plain(s));
}

/** Looks a sound up by its IPA symbol, with any of the marks ʰ ʲ ʷ ː ̃ ́ ̀ after it. */
export function seg(ipa: string): Seg {
  const parsed = parse(ipa).s;
  if (parsed.length !== 1) throw new Error(`Not a single sound: ${ipa}`);
  return parsed[0]!;
}

/**
 * A word: its sounds, and which of them is the stressed vowel (-1 if there is no vowel).
 * `key` is equal exactly when two words sound the same.
 */
export interface Word {
  readonly s: readonly Seg[];
  readonly stress: number;
  readonly key: string;
}

export function makeWord(s: readonly Seg[], stress: number): Word {
  return { s, stress, key: String.fromCharCode(stress + 1, ...s) };
}

/** Reads broad IPA. Stress (ˈ) may stand before the syllable or the vowel; default is the first. */
export function parse(ipa: string): Word {
  const text = ipa.normalize('NFD').replace(/[.\s]/g, '');
  const s: Seg[] = [];
  let stress = -1;
  let pending = false;
  for (let i = 0; i < text.length; ) {
    const ch = text[i]!;
    const last = s.length - 1;
    if (ch === 'ˈ') {
      pending = true;
      i++;
      continue;
    }
    if (last >= 0) {
      const prev = s[last]!;
      // The same bits mean other things for the other class of sound.
      if (isV(prev) ? /[ʰʲʷ]/.test(ch) : /[\u0300\u0301\u0303]/.test(ch)) {
        throw new Error(`Misplaced mark after "${segIpa(prev)}" in "${ipa}"`);
      }
      const marked =
        ch === 'ː'
          ? withLong(prev, true)
          : ch === 'ʰ'
            ? withVoice(prev, Voice.Aspirated)
            : ch === 'ʲ'
              ? withSec(prev, Sec.Palatal)
              : ch === 'ʷ'
                ? withSec(prev, Sec.Labial)
                : ch === '\u0303'
                  ? withNasal(prev, true)
                  : ch === '\u0301'
                    ? withTone(prev, Tone.High)
                    : ch === '\u0300'
                      ? withTone(prev, Tone.Low)
                      : prev;
      if (marked !== prev) {
        s[last] = marked;
        i++;
        continue;
      }
    }
    // ç decomposes under NFD, so put it back together.
    const two = text.slice(i, i + 2);
    const hit = two === 'c\u0327' ? BY_IPA.get('ç') : BY_IPA.get(two);
    const found = hit ?? BY_IPA.get(ch);
    if (found === undefined) throw new Error(`Unknown sound "${ch}" in "${ipa}"`);
    i += hit === undefined ? 1 : 2;
    s.push(found);
    if (pending && isV(found)) {
      stress = s.length - 1;
      pending = false;
    }
  }
  if (stress < 0) stress = s.findIndex(isV);
  return tidy(s, stress);
}

/** Joins doubled sounds into long ones, which is how the engine writes geminates. */
export function tidy(s: readonly Seg[], stress: number): Word {
  const out: Seg[] = [];
  let st = -1;
  for (let i = 0; i < s.length; i++) {
    const cur = s[i]!;
    const prev = out[out.length - 1];
    if (prev !== undefined && withLong(prev, false) === withLong(cur, false)) {
      out[out.length - 1] = withLong(prev, true);
    } else {
      out.push(cur);
    }
    if (i === stress) st = out.length - 1;
  }
  return makeWord(out, st);
}

/** Can these two consonants open a syllable together? */
export function goodOnset(a: Seg, b: Seg): boolean {
  return !long(a) && !long(b) && sonority(a) < 2 && sonority(b) >= 3;
}

/** Index of the first sound of each syllable. */
export function syllables(w: Word): number[] {
  const starts: number[] = [];
  let prev = -1;
  w.s.forEach((x, i) => {
    if (!isV(x)) return;
    if (prev < 0) starts.push(0);
    else {
      let start = i;
      if (i - 1 > prev) start = i - 1;
      if (i - 2 > prev && goodOnset(w.s[i - 2]!, w.s[i - 1]!)) start = i - 2;
      starts.push(start);
    }
    prev = i;
  });
  return starts;
}

export function vowelCount(w: Word): number {
  let n = 0;
  for (const x of w.s) if (isV(x)) n++;
  return n;
}

const GRAVE = '\u0300';
const ACUTE = '\u0301';
const TILDE = '\u0303';
const MACRON = '\u0304';

export function segIpa(x: Seg): string {
  const base = BY_SEG.get(plain(x))?.ipa ?? '?';
  if (isV(x)) {
    const t = tone(x) === Tone.High ? ACUTE : tone(x) === Tone.Low ? GRAVE : '';
    return base + (nasal(x) ? TILDE : '') + t + (long(x) ? 'ː' : '');
  }
  return (
    base +
    (sec(x) === Sec.Labial ? 'ʷ' : sec(x) === Sec.Palatal ? 'ʲ' : '') +
    (voice(x) === Voice.Aspirated ? 'ʰ' : '') +
    (long(x) ? 'ː' : '')
  );
}

export function toIpa(w: Word): string {
  const starts = vowelCount(w) > 1 ? syllables(w) : [];
  let mark = -1;
  for (const s of starts) if (s <= w.stress) mark = s;
  return w.s.map((x, i) => (i === mark ? 'ˈ' : '') + segIpa(x)).join('');
}

/** A single sound in everyday spelling. */
export const segRoman = (x: Seg): string => BY_SEG.get(plain(x))?.roman ?? '?';

/** An approximate everyday spelling, for reading names and words without knowing the IPA. */
export function toRoman(w: Word): string {
  let out = '';
  w.s.forEach((x, i) => {
    const r = BY_SEG.get(plain(x))?.roman ?? '?';
    if (isV(x)) {
      const t = tone(x) === Tone.High ? ACUTE : tone(x) === Tone.Low ? GRAVE : '';
      out += r + (nasal(x) ? TILDE : '') + (long(x) ? MACRON : '') + t;
      return;
    }
    // n + g would read as ng, so mark the boundary; the same for t + h and so on.
    const prev = w.s[i - 1];
    if (prev !== undefined && isC(prev) && r === 'h' && /[tdksgcz]$/.test(out)) out += '’';
    const mark =
      (voice(x) === Voice.Aspirated ? 'h' : '') +
      (sec(x) === Sec.Labial ? 'w' : sec(x) === Sec.Palatal ? 'y' : '');
    out += (long(x) ? r[0]! : '') + r + mark;
  });
  return out.normalize('NFC');
}

export function capitalised(w: Word): string {
  const text = toRoman(w);
  const first = [...text].findIndex((c) => c !== '’');
  if (first < 0) return text;
  return text.slice(0, first) + text.charAt(first).toUpperCase() + text.slice(first + 1);
}

// Where each place sits along the vocal tract, front to back, for judging how alike sounds are.
const PLACE_AT = [0, 0.4, 1.6, 2, 2.7, 2.9, 3.6, 4.6, 5.3, 6.4];

/** How different two sounds are, from 0 (the same) to 1 (nothing in common). */
export function segDistance(a: Seg, b: Seg): number {
  if (a === b) return 0;
  if (isV(a) !== isV(b)) {
    // Glides are vowels in all but name.
    const [v, c] = isV(a) ? [a, b] : [b, a];
    if (isGlide(c) && height(v) === Height.Close) {
      return (place(c) === Place.Palatal) === (back(v) === Back.Front) ? 0.3 : 0.7;
    }
    return 1;
  }
  let d = long(a) === long(b) ? 0 : 0.1;
  if (isV(a)) {
    d += Math.abs(height(a) - height(b)) * 0.17 + Math.abs(back(a) - back(b)) * 0.15;
    d += (round(a) === round(b) ? 0 : 0.12) + (nasal(a) === nasal(b) ? 0 : 0.12);
    d += tone(a) === tone(b) ? 0 : 0.08;
    return Math.min(1, d);
  }
  d += Math.min(0.5, Math.abs(PLACE_AT[place(a)]! - PLACE_AT[place(b)]!) * 0.14);
  d += voice(a) === voice(b) ? 0 : 0.14;
  d += sec(a) === sec(b) ? 0 : 0.12;
  if (manner(a) !== manner(b)) {
    d += isObstruent(a) && isObstruent(b) ? 0.18 : isLiquid(a) && isLiquid(b) ? 0.18 : 0.4;
  }
  return Math.min(1, d);
}

/** Cost of a sound appearing or vanishing: weak sounds come and go cheaply. */
function gapCost(x: Seg): number {
  if (isV(x)) return plain(x) === SCHWA ? 0.35 : 0.55;
  return isGlide(x) || place(x) === Place.Glottal ? 0.35 : 0.6;
}
const SCHWA = vowel(Height.CloseMid, Back.Central);

/** The cheapest way to line up every start of `a` with every start of `b`, the whole words last. */
let table = new Float64Array(400);
function costs(a: Word, b: Word): Float64Array {
  const n = a.s.length;
  const m = b.s.length;
  const width = m + 1;
  // One table serves every call, as words are compared by the hundred thousand.
  if (table.length < (n + 1) * width) table = new Float64Array((n + 1) * width);
  const cost = table;
  cost[0] = 0;
  for (let i = 1; i <= n; i++) cost[i * width] = cost[(i - 1) * width]! + gapCost(a.s[i - 1]!);
  for (let j = 1; j <= m; j++) cost[j] = cost[j - 1]! + gapCost(b.s[j - 1]!);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      cost[i * width + j] = Math.min(
        cost[(i - 1) * width + j - 1]! + segDistance(a.s[i - 1]!, b.s[j - 1]!),
        cost[(i - 1) * width + j]! + gapCost(a.s[i - 1]!),
        cost[i * width + j - 1]! + gapCost(b.s[j - 1]!),
      );
    }
  }
  return cost;
}

/** Lines two words up sound by sound; null marks a gap. */
export function align(a: Word, b: Word): { cost: number; pairs: [Seg | null, Seg | null][] } {
  const n = a.s.length;
  const m = b.s.length;
  const width = m + 1;
  const cost = costs(a, b);
  const pairs: [Seg | null, Seg | null][] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const here = cost[i * width + j]!;
    if (
      i > 0 &&
      j > 0 &&
      here === cost[(i - 1) * width + j - 1]! + segDistance(a.s[i - 1]!, b.s[j - 1]!)
    ) {
      pairs.push([a.s[--i]!, b.s[--j]!]);
    } else if (i > 0 && here === cost[(i - 1) * width + j]! + gapCost(a.s[i - 1]!)) {
      pairs.push([a.s[--i]!, null]);
    } else {
      pairs.push([null, b.s[--j]!]);
    }
  }
  return { cost: cost[n * width + m]!, pairs: pairs.reverse() };
}

/** 0 for identical words, 1 for words with nothing in common. */
export function wordDistance(a: Word, b: Word): number {
  if (a.key === b.key) return 0;
  const n = a.s.length;
  const m = b.s.length;
  return Math.min(1, costs(a, b)[n * (m + 1) + m]! / (0.6 * Math.max(n, m)));
}

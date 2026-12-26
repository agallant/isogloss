import {
  Back,
  Height,
  Manner,
  Place,
  Sec,
  type Seg,
  Tone,
  Voice,
  type Word,
  back,
  cons,
  goodOnset,
  height,
  isC,
  isFricative,
  isGlide,
  isNasalC,
  isObstruent,
  isStop,
  isV,
  isVoiced,
  long,
  manner,
  nasal,
  place,
  plain,
  round,
  sec,
  seg,
  sonority,
  syllables,
  tidy,
  tone,
  voice,
  vowel,
  vowelCount,
  withBack,
  withHeight,
  withLong,
  withManner,
  withNasal,
  withPlace,
  withRound,
  withSec,
  withTone,
  withVoice,
} from './phon.ts';

export type LawGroup =
  | 'softening'
  | 'hardening'
  | 'place'
  | 'palatal'
  | 'clusters'
  | 'vowels'
  | 'loss'
  | 'melody';

export interface Law {
  id: string;
  group: LawGroup;
  /** Plain-language name. */
  name: string;
  /** What happens, said without jargon. */
  what: string;
  /** The same in the usual notation: change / where. */
  rule: string;
  /** Where real languages did this. */
  real: string;
  /** An invented or simplified form before and after, which the tests hold the law to. */
  demo: [string, string];
  /** How readily it starts, compared with other laws. */
  weight: number;
  run: (w: Word) => Word;
}

type Out = Seg | Seg[] | null | undefined;

/** The neighbourhood of one sound, as laws see it. */
class Site {
  i = 0;
  constructor(readonly w: Word) {}
  get x(): Seg {
    return this.w.s[this.i]!;
  }
  at(offset: number): Seg | undefined {
    return this.w.s[this.i + offset];
  }
  get prev(): Seg | undefined {
    return this.w.s[this.i - 1];
  }
  get next(): Seg | undefined {
    return this.w.s[this.i + 1];
  }
  get initial(): boolean {
    return this.i === 0;
  }
  get final(): boolean {
    return this.i === this.w.s.length - 1;
  }
  get stressed(): boolean {
    return this.i === this.w.stress;
  }
  get betweenVowels(): boolean {
    return this.prev !== undefined && this.next !== undefined && isV(this.prev) && isV(this.next);
  }
  get beforeVowel(): boolean {
    return this.next !== undefined && isV(this.next);
  }
  get beforeConsonant(): boolean {
    return this.next !== undefined && isC(this.next);
  }
  get afterVowel(): boolean {
    return this.prev !== undefined && isV(this.prev);
  }
  /**
   * Closes its syllable, alone or with others: somewhere after a vowel, and neither starting the
   * next syllable nor sharing its start.
   */
  get coda(): boolean {
    if (!isC(this.x) || !this.w.s.slice(0, this.i).some(isV)) return false;
    if (this.beforeVowel) return false;
    const after = this.at(2);
    return !(after !== undefined && isV(after) && goodOnset(this.x, this.next!));
  }
  /** For a vowel: nothing closes its syllable. */
  get open(): boolean {
    const a = this.at(1);
    const b = this.at(2);
    if (a === undefined || isV(a)) return true;
    if (b === undefined || long(a)) return false;
    if (isV(b)) return true;
    const c = this.at(3);
    return goodOnset(a, b) && c !== undefined && isV(c);
  }
}

/**
 * Applies `f` to every sound at once, each seeing the word as it was before the law. `f` returns
 * a sound, several, null to delete, or undefined to leave alone. The stressed vowel can change
 * but never disappears, so no law can erase a word.
 */
function map(w: Word, f: (at: Site) => Out): Word {
  const at = new Site(w);
  // Most laws leave most words alone, so nothing is copied until something changes.
  let out: Seg[] | null = null;
  let stress = -1;
  for (let i = 0; i < w.s.length; i++) {
    at.i = i;
    const r = f(at);
    if (r === undefined || r === w.s[i] || (r === null && i === w.stress)) {
      if (i === w.stress) stress = out ? out.length : i;
      out?.push(w.s[i]!);
      continue;
    }
    out ??= w.s.slice(0, i);
    if (r === null) continue;
    const list = typeof r === 'number' ? [r] : r;
    if (i === w.stress) stress = out.length + Math.max(0, list.findIndex(isV));
    out.push(...list);
  }
  return out ? tidy(out, stress) : w;
}

const S = Object.fromEntries(
  (
    'p b t d k ɡ q ʔ f v θ ð s z ʃ ʒ ç x ɣ χ h ɦ m n ŋ ɲ r ɾ l ʎ w j β ɸ ts dz tʃ dʒ ʁ ' +
    'i e ɛ a o ɔ u y ø ə ɨ æ ɑ ɯ'
  )
    .split(' ')
    .map((k) => [k, seg(k)]),
) as Record<string, Seg>;

const is = (x: Seg | undefined, ...names: string[]): boolean => {
  if (x === undefined) return false;
  const p = plain(x);
  for (const n of names) if (p === S[n]) return true;
  return false;
};
/** Swaps the basic sound but keeps length, nasality and tone. */
const swap = (x: Seg, name: string): Seg => x - plain(x) + S[name]!;
const front = (x: Seg | undefined): boolean =>
  x !== undefined &&
  (isV(x) ? back(x) === Back.Front && height(x) < Height.Open : plain(x) === S.j);
const high = (x: Seg | undefined): boolean =>
  x !== undefined && (isV(x) ? height(x) === Height.Close : isGlide(x));
const frontHigh = (x: Seg | undefined): boolean => front(x) && high(x);
const bareStop = (x: Seg): boolean =>
  isStop(x) && place(x) !== Place.Glottal && !long(x) && voice(x) !== Voice.Aspirated;
const voicelessStop = (x: Seg): boolean => bareStop(x) && voice(x) === Voice.Voiceless;
const voicedStop = (x: Seg): boolean => bareStop(x) && voice(x) === Voice.Voiced;

/** The fricative made nearest to where a stop is made. */
function spirant(x: Seg): Seg {
  const p = place(x);
  const at =
    p === Place.Bilabial
      ? voice(x) === Voice.Voiced
        ? Place.Bilabial
        : Place.Labiodental
      : p === Place.Alveolar
        ? Place.Dental
        : p;
  const v = voice(x) === Voice.Voiced ? Voice.Voiced : Voice.Voiceless;
  return withVoice(withPlace(withManner(x, Manner.Fricative), at), v);
}

function nasalAt(p: Place): Seg {
  const at =
    p === Place.Labiodental
      ? Place.Bilabial
      : p === Place.Dental || p === Place.Postalveolar
        ? Place.Alveolar
        : p === Place.Uvular
          ? Place.Velar
          : p;
  return cons(Manner.Nasal, at === Place.Glottal ? Place.Alveolar : at, Voice.Voiced);
}

const restress = (w: Word, target: number): Word => (target === w.stress ? w : tidy(w.s, target));

/** Would dropping the vowel leave clusters people can say? */
function canClose(w: Word, i: number): boolean {
  const a = w.s[i - 1];
  const before = w.s[i - 2];
  if (a === undefined || isV(a) || long(a)) return false;
  return before === undefined || isV(before) || sonority(before) > sonority(a);
}

export const LAWS: Law[] = [
  // ── Softening: consonants wear down, above all between vowels ──────────────────────────────
  {
    id: 'voice-vv',
    group: 'softening',
    name: 'Voicing between vowels',
    what: 'p, t and k between vowels pick up the buzz of the vowels around them: b, d, g.',
    rule: 'p t k → b d ɡ / V_V',
    real: 'Latin vīta, lupus, amīcus became Spanish vida, lobo, amigo.',
    demo: ['ˈwita', 'ˈwida'],
    weight: 3,
    run: (w) =>
      map(w, (a) => (voicelessStop(a.x) && a.betweenVowels ? withVoice(a.x, Voice.Voiced) : undefined)),
  },
  {
    id: 'voice-fric-vv',
    group: 'softening',
    name: 'Buzzing fricatives',
    what: 'f, s, sh and their kin between vowels become v, z, zh.',
    rule: 'f θ s ʃ x → v ð z ʒ ɣ / V_V',
    real: 'Latin rosa has [s]; Italian (in the north) and French rose have [z].',
    demo: ['ˈrosa', 'ˈroza'],
    weight: 2,
    run: (w) =>
      map(w, (a) =>
        isFricative(a.x) &&
        !long(a.x) &&
        a.betweenVowels &&
        voice(a.x) === Voice.Voiceless &&
        place(a.x) !== Place.Glottal
          ? withVoice(a.x, Voice.Voiced)
          : undefined,
      ),
  },
  {
    id: 'spirant-vv',
    group: 'softening',
    name: 'Softened b, d, g',
    what: 'Between vowels the lips or tongue stop short of closing: b, d, g become fricatives.',
    rule: 'b d ɡ → β ð ɣ / V_V',
    real: 'Spanish vida, lobo, amigo are pronounced [ˈbiða], [ˈloβo], [aˈmiɣo].',
    demo: ['ˈbida', 'ˈbiða'],
    weight: 3,
    run: (w) =>
      map(w, (a) => (voicedStop(a.x) && a.betweenVowels ? spirant(a.x) : undefined)),
  },
  {
    id: 'grimm',
    group: 'softening',
    name: 'Grimm’s law, first part',
    what: 'p, t, k become f, th, kh everywhere, except next to another such sound.',
    rule: 'p t k → f θ x',
    real: 'Latin pater, trēs, cornū keep the old sounds; English father, three, horn changed them.',
    demo: ['ˈpater', 'ˈfaθer'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) =>
        voicelessStop(a.x) && !(a.prev !== undefined && isObstruent(a.prev))
          ? spirant(a.x)
          : undefined,
      ),
  },
  {
    id: 'aspirate-fric',
    group: 'softening',
    name: 'Breath turns to friction',
    what: 'Breathy p, t, k (pʰ, tʰ, kʰ) become f, th, kh.',
    rule: 'pʰ tʰ kʰ → f θ x',
    real: 'Ancient Greek phílos and theós, once [pʰ] and [tʰ], are fílos and theós with [f] and [θ] today.',
    demo: ['ˈpʰilos', 'ˈfilos'],
    weight: 3,
    run: (w) =>
      map(w, (a) =>
        isStop(a.x) && voice(a.x) === Voice.Aspirated ? withLong(spirant(a.x), false) : undefined,
      ),
  },
  {
    id: 'p-weaken',
    group: 'softening',
    name: 'p loosens',
    what: 'The lips no longer quite close for p, leaving a puff of air.',
    rule: 'p → ɸ',
    real: 'Old Japanese *pana ‘flower’ became [ɸana], and later hana.',
    demo: ['ˈpana', 'ˈɸana'],
    weight: 1.4,
    run: (w) =>
      map(w, (a) =>
        is(a.x, 'p') && voicelessStop(a.x) && a.beforeVowel ? S.ɸ! : undefined,
      ),
  },
  {
    id: 'flap',
    group: 'softening',
    name: 'd flicks to r',
    what: 'A quick d between vowels becomes a tap of the tongue.',
    rule: 'd → ɾ / V_V',
    real: 'Neapolitan pere ‘foot’ comes from Latin pedem; American English ladder has the same tap.',
    demo: ['ˈpede', 'ˈpeɾe'],
    weight: 1.2,
    run: (w) => map(w, (a) => (a.x === S.d && a.betweenVowels ? S.ɾ! : undefined)),
  },
  {
    id: 'rhotacism',
    group: 'softening',
    name: 'Rhotacism',
    what: 's or z between vowels becomes r.',
    rule: 's z → r / V_V',
    real: 'Latin flōs ‘flower’ has the genitive flōris, from older *flōsis.',
    demo: ['ˈflosis', 'ˈfloris'],
    weight: 1.6,
    run: (w) => map(w, (a) => ((a.x === S.s || a.x === S.z) && a.betweenVowels ? S.r! : undefined)),
  },
  {
    id: 's-to-h',
    group: 'softening',
    name: 's fades to h',
    what: 's before a vowel loses its hiss and becomes a breath, at the start of words and between vowels.',
    rule: 's → h / #_V, V_V',
    real: 'Latin septem and Greek heptá are the same old word for ‘seven’.',
    demo: ['ˈsepta', 'ˈhepta'],
    weight: 1.7,
    run: (w) =>
      map(w, (a) => (a.x === S.s && a.beforeVowel && (a.initial || a.afterVowel) ? S.h! : undefined)),
  },
  {
    id: 'x-to-h',
    group: 'softening',
    name: 'kh fades to h',
    what: 'The scrape of kh weakens to a breath.',
    rule: 'x χ ç → h / _V',
    real: 'Proto-Germanic *hurną ‘horn’ began with [x]; English and German have a plain h.',
    demo: ['ˈxorn', 'ˈhorn'],
    weight: 2.6,
    run: (w) =>
      map(w, (a) => (is(a.x, 'x', 'χ', 'ç') && a.beforeVowel && !long(a.x) ? S.h! : undefined)),
  },
  {
    id: 'f-to-h',
    group: 'softening',
    name: 'f fades to h',
    what: 'f before a vowel loosens into h.',
    rule: 'f ɸ → h / _V',
    real: 'Latin fīlum, fābulārī became Spanish hilo, hablar (the h is now silent).',
    demo: ['ˈfilu', 'ˈhilu'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) => (is(a.x, 'f', 'ɸ') && a.beforeVowel && !long(a.x) ? S.h! : undefined)),
  },
  {
    id: 'deaffricate',
    group: 'softening',
    name: 'ch becomes sh',
    what: 'ch, j and ts lose their opening tap and keep only the hiss.',
    rule: 'tʃ dʒ ts dz → ʃ ʒ s z',
    real: 'Old French chief had [tʃ], which English chief keeps; modern French chef has [ʃ].',
    demo: ['ˈtʃef', 'ˈʃef'],
    weight: 2.2,
    run: (w) =>
      map(w, (a) =>
        isC(a.x) && manner(a.x) === Manner.Affricate ? withManner(a.x, Manner.Fricative) : undefined,
      ),
  },
  {
    id: 'glottal-coda',
    group: 'softening',
    name: 'Swallowed stops',
    what: 'p, t, k at the end of a syllable shrink to a catch in the throat.',
    rule: 'p t k → ʔ / _C, _#',
    real: 'Many English speakers say cat as [kæʔ] and football as foo’ball.',
    demo: ['ˈkat', 'ˈkaʔ'],
    weight: 1.3,
    run: (w) =>
      map(w, (a) =>
        voicelessStop(a.x) && a.coda && !(a.next !== undefined && isObstruent(a.next) && !isStop(a.next))
          ? S.ʔ!
          : undefined,
      ),
  },
  {
    id: 'l-vocal',
    group: 'softening',
    name: 'l turns to w',
    what: 'l at the end of a syllable loses its tongue-tip contact and becomes w.',
    rule: 'l → w / _C, _#',
    real: 'Latin alba ‘dawn’ became French aube, through *auba; Brazilians say Brasil as [bɾaˈziw].',
    demo: ['ˈalba', 'ˈawba'],
    weight: 1.6,
    run: (w) => map(w, (a) => (a.x === S.l && a.coda ? S.w! : undefined)),
  },
  {
    id: 'gamma-glide',
    group: 'softening',
    name: 'gh melts into a glide',
    what: 'A soft gh becomes y beside front vowels and w beside back ones.',
    rule: 'ɣ → j / next to i, e; → w elsewhere',
    real: 'Old English boga, with [ɣ], became bow; dæġ became day.',
    demo: ['ˈboɣa', 'ˈbowa'],
    weight: 2.4,
    run: (w) =>
      map(w, (a) => (a.x === S.ɣ ? (front(a.prev) || front(a.next) ? S.j! : S.w!) : undefined)),
  },
  {
    id: 'spirant-loss',
    group: 'softening',
    name: 'Soft consonants vanish',
    what: 'Fricatives already softened between vowels disappear altogether.',
    rule: 'β ð ɣ → ∅ / V_V',
    real: 'Latin vīta, by way of [viðə], became French vie.',
    demo: ['ˈviða', 'ˈvia'],
    weight: 1.7,
    run: (w) => map(w, (a) => (is(a.x, 'β', 'ð', 'ɣ') && a.betweenVowels ? null : undefined)),
  },
  {
    id: 'postnasal-voice',
    group: 'softening',
    name: 'Voicing after m and n',
    what: 'p, t, k after a nasal become b, d, g.',
    rule: 'p t k → b d ɡ / N_',
    real: 'Ancient Greek pénte ‘five’ is pronounced [ˈpende] today.',
    demo: ['ˈpente', 'ˈpende'],
    weight: 1.8,
    run: (w) =>
      map(w, (a) =>
        voicelessStop(a.x) && a.prev !== undefined && isNasalC(a.prev)
          ? withVoice(a.x, Voice.Voiced)
          : undefined,
      ),
  },

  // ── Hardening ──────────────────────────────────────────────────────────────────────────────
  {
    id: 'devoice-stops',
    group: 'hardening',
    name: 'Grimm’s law, second part',
    what: 'b, d, g lose their buzz everywhere and become p, t, k.',
    rule: 'b d ɡ → p t k',
    real: 'Latin duo, genū show the older sounds; English two, knee changed them.',
    demo: ['ˈdwo', 'ˈtwo'],
    weight: 1,
    run: (w) => map(w, (a) => (isStop(a.x) && voice(a.x) === Voice.Voiced ? withVoice(a.x, 0) : undefined)),
  },
  {
    id: 'final-devoice',
    group: 'hardening',
    name: 'Final hardening',
    what: 'Buzzing consonants at the end of a word go quiet: b, d, g, z become p, t, k, s.',
    rule: 'voiced → voiceless / _#',
    real: 'German Hund ‘dog’ ends in [t], but the plural Hunde keeps its [d].',
    demo: ['ˈhund', 'ˈhunt'],
    weight: 2.4,
    run: (w) =>
      map(w, (a) =>
        a.final && isObstruent(a.x) && voice(a.x) === Voice.Voiced ? harden(a.x) : undefined,
      ),
  },
  {
    id: 'devoice-fric',
    group: 'hardening',
    name: 'Fricatives go quiet',
    what: 'v, z, zh, dh, gh lose their buzz everywhere.',
    rule: 'v z ʒ ð ɣ → f s ʃ θ x',
    real: 'Old Spanish casa had [z]; it now has [s].',
    demo: ['ˈkaza', 'ˈkasa'],
    weight: 1.2,
    run: (w) =>
      map(w, (a) =>
        isFricative(a.x) && voice(a.x) === Voice.Voiced && !is(a.x, 'ʁ') ? harden(a.x) : undefined,
      ),
  },
  {
    id: 'aspirate',
    group: 'hardening',
    name: 'A puff of breath',
    what: 'p, t, k before a stressed vowel are released with a burst of breath.',
    rule: 'p t k → pʰ tʰ kʰ / _ˈV',
    real: 'English pin, tin, kin begin with [pʰ], [tʰ], [kʰ]; spin, after s, does not.',
    demo: ['ˈtin', 'ˈtʰin'],
    weight: 1.2,
    run: (w) =>
      map(w, (a) =>
        voicelessStop(a.x) &&
        a.i + 1 === w.stress &&
        sec(a.x) === Sec.None &&
        !(a.prev !== undefined && isObstruent(a.prev))
          ? withVoice(a.x, Voice.Aspirated)
          : undefined,
      ),
  },
  {
    id: 'deaspirate',
    group: 'hardening',
    name: 'Breath lost',
    what: 'Breathy pʰ, tʰ, kʰ become plain p, t, k.',
    rule: 'pʰ tʰ kʰ → p t k',
    real: 'Greek khordḗ ‘gut string’ passed through Latin chorda to Italian corda, with a plain k.',
    demo: ['ˈkʰorda', 'ˈkorda'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) =>
        isC(a.x) && voice(a.x) === Voice.Aspirated ? withVoice(a.x, Voice.Voiceless) : undefined,
      ),
  },
  {
    id: 'th-stop',
    group: 'hardening',
    name: 'th hardens',
    what: 'th becomes t, and dh becomes d.',
    rule: 'θ ð → t d',
    real: 'English three keeps the old th; Swedish tre and Dutch drie have stops.',
    demo: ['ˈθri', 'ˈtri'],
    weight: 2.4,
    run: (w) => map(w, (a) => (is(a.x, 'θ') ? swap(a.x, 't') : is(a.x, 'ð') ? swap(a.x, 'd') : undefined)),
  },
  {
    id: 'j-harden',
    group: 'hardening',
    name: 'y becomes j',
    what: 'y at the start of a word tightens into the sound of English j.',
    rule: 'j → dʒ / #_V',
    real: 'Latin iam ‘now’, with [j], became Italian già.',
    demo: ['ˈjam', 'ˈdʒam'],
    weight: 1.4,
    run: (w) => map(w, (a) => (a.x === S.j && a.initial && a.beforeVowel ? S.dʒ! : undefined)),
  },
  {
    id: 'w-to-v',
    group: 'hardening',
    name: 'w becomes v',
    what: 'w before a vowel tightens until the lip meets the teeth.',
    rule: 'w β → v / _V',
    real: 'Latin vīnum was [ˈwiːnum]; Italian vino has [v]. German Wein did the same.',
    demo: ['ˈwinu', 'ˈvinu'],
    weight: 2.2,
    run: (w) => map(w, (a) => (is(a.x, 'w', 'β') && a.beforeVowel ? swap(a.x, 'v') : undefined)),
  },
  {
    id: 'v-to-b',
    group: 'hardening',
    name: 'v becomes b',
    what: 'v at the start of a word closes into b.',
    rule: 'v → b / #_',
    real: 'Spanish vino ‘wine’ is said with [b].',
    demo: ['ˈvino', 'ˈbino'],
    weight: 1.4,
    run: (w) => map(w, (a) => (is(a.x, 'v') && a.initial ? S.b! : undefined)),
  },

  // ── Moving house: same kind of sound, made somewhere else ──────────────────────────────────
  {
    id: 'th-to-f',
    group: 'place',
    name: 'th becomes f',
    what: 'th moves from the teeth to the lip: f, and dh becomes v.',
    rule: 'θ ð → f v',
    real: 'London English fink for think, bruvver for brother.',
    demo: ['ˈθink', 'ˈfink'],
    weight: 1.4,
    run: (w) => map(w, (a) => (is(a.x, 'θ') ? swap(a.x, 'f') : is(a.x, 'ð') ? swap(a.x, 'v') : undefined)),
  },
  {
    id: 'th-to-s',
    group: 'place',
    name: 'th becomes s',
    what: 'th slips back into a hiss.',
    rule: 'θ ð → s z',
    real: 'Greek theós ‘god’ was siós in ancient Sparta.',
    demo: ['ˈθeos', 'ˈseos'],
    weight: 1.6,
    run: (w) => map(w, (a) => (is(a.x, 'θ') ? swap(a.x, 's') : is(a.x, 'ð') ? swap(a.x, 'z') : undefined)),
  },
  {
    id: 'phi-to-f',
    group: 'place',
    name: 'Blown f meets the teeth',
    what: 'An f made with both lips becomes an ordinary f, and the matching v likewise.',
    rule: 'ɸ β → f v',
    real: 'Most languages with [ɸ] turn it into [f] sooner or later, as Italic did on the way to Latin.',
    demo: ['ˈɸana', 'ˈfana'],
    weight: 2,
    run: (w) => map(w, (a) => (is(a.x, 'ɸ') ? swap(a.x, 'f') : is(a.x, 'β') ? swap(a.x, 'v') : undefined)),
  },
  {
    id: 'kw-to-p',
    group: 'place',
    name: 'kw becomes p',
    what: 'The rounded lips of kw take over and it turns into p; gw turns into b.',
    rule: 'kʷ ɡʷ → p b',
    real: 'Latin equus and Gaulish epos are the same old word for ‘horse’.',
    demo: ['ˈekʷos', 'ˈepos'],
    weight: 2,
    run: (w) =>
      map(w, (a) =>
        isStop(a.x) && sec(a.x) === Sec.Labial
          ? withSec(withPlace(a.x, Place.Bilabial), Sec.None)
          : undefined,
      ),
  },
  {
    id: 'delabial',
    group: 'place',
    name: 'kw becomes k',
    what: 'kw and gw lose their lip rounding.',
    rule: 'kʷ → k',
    real: 'Latin quis ‘who’ became French qui, said [ki].',
    demo: ['ˈkʷi', 'ˈki'],
    weight: 2,
    run: (w) => map(w, (a) => (isC(a.x) && sec(a.x) === Sec.Labial ? withSec(a.x, Sec.None) : undefined)),
  },
  {
    id: 'q-to-glottal',
    group: 'place',
    name: 'q sinks into the throat',
    what: 'The deep q becomes a glottal catch.',
    rule: 'q → ʔ',
    real: 'Arabic qalb ‘heart’ is ʔalb in Cairo.',
    demo: ['ˈqalb', 'ˈʔalb'],
    weight: 1.6,
    run: (w) => map(w, (a) => (is(a.x, 'q') ? S.ʔ! : undefined)),
  },
  {
    id: 'q-to-k',
    group: 'place',
    name: 'q moves forward',
    what: 'The deep sounds q and χ join ordinary k and kh.',
    rule: 'q χ → k x',
    real: 'Arabic qalb ‘heart’ is kalb in many Palestinian villages.',
    demo: ['ˈqalb', 'ˈkalb'],
    weight: 1.6,
    run: (w) => map(w, (a) => (is(a.x, 'q') ? swap(a.x, 'k') : is(a.x, 'χ') ? swap(a.x, 'x') : undefined)),
  },
  {
    id: 'k-to-glottal',
    group: 'place',
    name: 'k drops to a catch',
    what: 'k becomes a catch in the throat.',
    rule: 'k → ʔ',
    real: 'Polynesian *ika ‘fish’ is iʔa in Hawaiian and Samoan.',
    demo: ['ˈika', 'ˈiʔa'],
    weight: 0.7,
    run: (w) => map(w, (a) => (a.x === S.k && (a.initial || a.betweenVowels) ? S.ʔ! : undefined)),
  },
  {
    id: 't-to-k',
    group: 'place',
    name: 't becomes k',
    what: 't moves to the back of the mouth.',
    rule: 't → k',
    real: 'Tahitian tapu is Hawaiian kapu ‘forbidden’ (English borrowed it as taboo).',
    demo: ['ˈtapu', 'ˈkapu'],
    weight: 0.35,
    run: (w) => map(w, (a) => (is(a.x, 't') ? swap(a.x, 'k') : undefined)),
  },
  {
    id: 'ng-to-n',
    group: 'place',
    name: 'ng becomes n',
    what: 'ng moves forward and joins n.',
    rule: 'ŋ → n',
    real: 'Māori tangata ‘person’ is kanaka in Hawaiian.',
    demo: ['ˈtaŋata', 'ˈtanata'],
    weight: 1.4,
    run: (w) =>
      map(w, (a) =>
        is(a.x, 'ŋ') && !(a.next !== undefined && isC(a.next) && place(a.next) === Place.Velar)
          ? swap(a.x, 'n')
          : undefined,
      ),
  },
  {
    id: 'retroflex',
    group: 'place',
    name: 'r curls the tongue',
    what: 'r merges with a following t, d, n, s or l into one sound with the tongue tip curled back.',
    rule: 'r + t d n s l → ʈ ɖ ɳ ʂ ɭ',
    real: 'Swedish fort ‘fast’ is [fʊʈ], and barn ‘child’ is [bɑːɳ].',
    demo: ['ˈfort', 'ˈfoʈ'],
    weight: 1.4,
    run: (w) =>
      map(w, (a) => {
        const curls = (x: Seg | undefined) =>
          x !== undefined && is(x, 't', 'd', 'n', 's', 'z', 'l') && !long(x);
        if (is(a.x, 'r', 'ɾ') && a.afterVowel && curls(a.next)) return null;
        if (curls(a.x) && is(a.prev, 'r', 'ɾ') && a.at(-2) !== undefined && isV(a.at(-2)!)) {
          return withPlace(withVoice(a.x, voice(a.x) === Voice.Aspirated ? 0 : voice(a.x)), Place.Retroflex);
        }
        return undefined;
      }),
  },
  {
    id: 'unretroflex',
    group: 'place',
    name: 'The tongue uncurls',
    what: 'Curled sounds become ordinary t, d, n, l, and ṣ becomes sh.',
    rule: 'ʈ ɖ ɳ ɭ ʂ → t d n l ʃ',
    real: 'Assamese has merged the curled and plain series that its relatives Bengali and Hindi keep apart.',
    demo: ['ˈaʈa', 'ˈata'],
    weight: 1.4,
    run: (w) =>
      map(w, (a) => {
        if (!isC(a.x) || place(a.x) !== Place.Retroflex) return undefined;
        const m = manner(a.x);
        const hiss = m === Manner.Fricative || m === Manner.Affricate;
        return withPlace(a.x, hiss ? Place.Postalveolar : Place.Alveolar);
      }),
  },
  {
    id: 'uvular-r',
    group: 'place',
    name: 'r moves to the throat',
    what: 'The rolled r of the tongue tip is replaced by a gargled one at the back.',
    rule: 'r ɾ → ʁ',
    real: 'French, German and Danish all took up the throaty r within the last few centuries.',
    demo: ['ˈru', 'ˈʁu'],
    weight: 0.9,
    run: (w) => map(w, (a) => (is(a.x, 'r', 'ɾ') ? swap(a.x, 'ʁ') : undefined)),
  },
  {
    id: 'l-to-r',
    group: 'place',
    name: 'l becomes r',
    what: 'l between vowels becomes r.',
    rule: 'l → r / V_V',
    real: 'Latin sōlem, salem became Romanian soare, sare.',
    demo: ['ˈsale', 'ˈsare'],
    weight: 1.2,
    run: (w) => map(w, (a) => (a.x === S.l && a.betweenVowels ? S.r! : undefined)),
  },
  {
    id: 'r-to-l',
    group: 'place',
    name: 'r becomes l',
    what: 'Every r becomes l.',
    rule: 'r ɾ → l',
    real: 'Māori rua ‘two’ is lua in Hawaiian and Samoan.',
    demo: ['ˈrua', 'ˈlua'],
    weight: 0.9,
    run: (w) => map(w, (a) => (is(a.x, 'r', 'ɾ') ? swap(a.x, 'l') : undefined)),
  },
  {
    id: 'sh-to-x',
    group: 'place',
    name: 'sh moves to the throat',
    what: 'sh slides back to become the kh of loch.',
    rule: 'ʃ ʂ → x',
    real: 'Old Spanish dexar, with [ʃ], is now dejar, with [x].',
    demo: ['deˈʃar', 'deˈxar'],
    weight: 1.2,
    run: (w) =>
      map(w, (a) =>
        isFricative(a.x) &&
        voice(a.x) === Voice.Voiceless &&
        (place(a.x) === Place.Postalveolar || place(a.x) === Place.Retroflex)
          ? swap(a.x, 'x')
          : undefined,
      ),
  },

  // ── Palatal: the pull of i, e and y ────────────────────────────────────────────────────────
  {
    id: 'velar-palatal',
    group: 'palatal',
    name: 'k softens before e and i',
    what: 'k and g before a front vowel slide forward to ch and j.',
    rule: 'k ɡ → tʃ dʒ / _i, e, j',
    real: 'Latin centum had [k]; Italian cento has [tʃ]. English cheese and German Käse split the same way.',
    demo: ['ˈkentu', 'ˈtʃentu'],
    weight: 2.8,
    run: (w) =>
      map(w, (a) => {
        // Rounded kʷ and ɡʷ hold out, and keep their y.
        const soft = (x?: Seg) => is(x, 'k', 'ɡ') && sec(x!) !== Sec.Labial;
        if (a.x === S.j && soft(a.prev) && a.beforeVowel) return null;
        return soft(a.x) && front(a.next)
          ? withManner(withPlace(withVoice(withSec(a.x, 0), softVoice(a.x)), Place.Postalveolar), Manner.Affricate)
          : undefined;
      }),
  },
  {
    id: 'coronal-palatal',
    group: 'palatal',
    name: 't and s soften before i',
    what: 't, d, s, z before i or y become ch, j, sh, zh.',
    rule: 't d s z → tʃ dʒ ʃ ʒ / _i, j',
    real: 'In Japanese the t-row runs ta, chi, tsu, te, to; English nature and sugar did it too.',
    demo: ['ˈtika', 'ˈtʃika'],
    weight: 2.4,
    run: (w) =>
      map(w, (a) => {
        if (a.x === S.j && is(a.prev, 't', 'd', 's', 'z') && a.beforeVowel) return null;
        if (!is(a.x, 't', 'd', 's', 'z') || !frontHigh(a.next)) return undefined;
        const at = withPlace(withVoice(a.x, softVoice(a.x)), Place.Postalveolar);
        return isStop(a.x) ? withManner(at, Manner.Affricate) : at;
      }),
  },
  {
    id: 'sonorant-palatal',
    group: 'palatal',
    name: 'n and l soften before y',
    what: 'n and l swallow a following y: ny, ly become single sounds.',
    rule: 'n l + j → ɲ ʎ',
    real: 'Latin vīnea, fīlia became Spanish viña and Italian figlia.',
    demo: ['ˈfilja', 'ˈfiʎa'],
    weight: 2.6,
    run: (w) =>
      map(w, (a) => {
        if (a.x === S.j && is(a.prev, 'n', 'l') && a.beforeVowel) return null;
        return is(a.x, 'n', 'l') && a.next === S.j && a.at(2) !== undefined && isV(a.at(2)!)
          ? withPlace(a.x, Place.Palatal)
          : undefined;
      }),
  },
  {
    id: 'yeismo',
    group: 'palatal',
    name: 'ly becomes y',
    what: 'The l in ly drops away, leaving y.',
    rule: 'ʎ → j',
    real: 'Most Spanish speakers now say calle ‘street’ with a y sound.',
    demo: ['ˈfiʎa', 'ˈfija'],
    weight: 2.4,
    run: (w) => map(w, (a) => (is(a.x, 'ʎ') ? S.j! : undefined)),
  },
  {
    id: 'cl-to-cj',
    group: 'palatal',
    name: 'pl becomes py',
    what: 'l after a consonant softens to y.',
    rule: 'l → j / C_V',
    real: 'Latin plānus, clāvem became Italian piano, chiave.',
    demo: ['ˈplanu', 'ˈpjanu'],
    weight: 1.8,
    run: (w) =>
      map(w, (a) =>
        a.x === S.l && a.beforeVowel && !frontHigh(a.next) && a.prev !== undefined && isObstruent(a.prev)
          ? S.j!
          : undefined,
      ),
  },

  // ── Clusters ───────────────────────────────────────────────────────────────────────────────
  {
    id: 'nasal-assim',
    group: 'clusters',
    name: 'n fits itself to its neighbour',
    what: 'A nasal moves to where the next consonant is made: np becomes mp.',
    rule: 'n → m / _p b; ŋ / _k ɡ',
    real: 'Latin in- + possibilis gave impossibilis, and so English impossible.',
    demo: ['ˈinpa', 'ˈimpa'],
    weight: 4,
    run: (w) =>
      map(w, (a) =>
        isNasalC(a.x) &&
        a.next !== undefined &&
        isObstruent(a.next) &&
        place(a.next) !== Place.Glottal &&
        place(nasalAt(place(a.next))) !== place(a.x)
          ? nasalAt(place(a.next))
          : undefined,
      ),
  },
  {
    id: 'geminate',
    group: 'clusters',
    name: 'Clusters double up',
    what: 'The first of two stops copies the second: kt, pt become a long t.',
    rule: 'C₁C₂ → C₂ː (stops)',
    real: 'Latin noctem, septem became Italian notte, sette.',
    demo: ['ˈnokte', 'ˈnotte'],
    weight: 2,
    run: (w) =>
      map(w, (a) =>
        a.afterVowel && isStop(a.x) && a.next !== undefined && isObstruent(a.next) && !long(a.next)
          ? a.next
          : undefined,
      ),
  },
  {
    id: 'kt-to-jt',
    group: 'clusters',
    name: 'k before t melts',
    what: 'k before another consonant of the teeth weakens to y.',
    rule: 'k ɡ x → j / V_t, d, s',
    real: 'Latin noctem, octō became Portuguese noite, oito.',
    demo: ['ˈnokte', 'ˈnojte'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) =>
        is(a.x, 'k', 'ɡ', 'x') && a.afterVowel && is(a.next, 't', 'd', 's', 'z', 'θ', 'ʃ', 'tʃ')
          ? S.j!
          : undefined,
      ),
  },
  {
    id: 'stop-dissim',
    group: 'clusters',
    name: 'Two stops, one loosens',
    what: 'The first of two stops becomes a fricative: kt becomes kht.',
    rule: 'p k → f x / _stop',
    real: 'Ancient Greek oktṓ, heptá are ochtó, eftá today.',
    demo: ['ˈokto', 'ˈoxto'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) =>
        voicelessStop(a.x) && !is(a.x, 't') && a.next !== undefined && isStop(a.next) && a.prev !== undefined
          ? spirant(a.x)
          : undefined,
      ),
  },
  {
    id: 'degeminate',
    group: 'clusters',
    name: 'Long consonants shorten',
    what: 'Double consonants become single.',
    rule: 'Cː → C',
    real: 'Latin cuppa, bucca became Spanish copa, boca.',
    demo: ['ˈkuppa', 'ˈkupa'],
    weight: 2.2,
    run: (w) => map(w, (a) => (isC(a.x) && long(a.x) ? withLong(a.x, false) : undefined)),
  },
  {
    id: 'nd-to-nn',
    group: 'clusters',
    name: 'nd becomes nn',
    what: 'A stop after its matching nasal melts into it: nd, mb become nn, mm.',
    rule: 'nd mb → nː mː',
    real: 'Latin mundus became munnu in Sicilian and much of southern Italy.',
    demo: ['ˈmundu', 'ˈmunnu'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) =>
        voicedStop(a.x) && a.prev !== undefined && isNasalC(a.prev) && place(a.prev) === place(a.x)
          ? a.prev
          : undefined,
      ),
  },
  {
    id: 'final-ng',
    group: 'clusters',
    name: 'Final g and b fall silent',
    what: 'After ng or m at the end of a word, the g or b is no longer said.',
    rule: 'ɡ b → ∅ / nasal_#',
    real: 'English sing and lamb once ended in a g and a b you could hear.',
    demo: ['ˈsiŋɡ', 'ˈsiŋ'],
    weight: 2.2,
    run: (w) =>
      map(w, (a) =>
        a.final && bareStop(a.x) && voice(a.x) === Voice.Voiced && a.prev !== undefined && isNasalC(a.prev)
          ? null
          : undefined,
      ),
  },
  {
    id: 'metathesis',
    group: 'clusters',
    name: 'Changing places',
    what: 'A vowel and the r or l after it swap: gard becomes grad.',
    rule: 'CVrC → CrVC',
    real: 'Slavic *gordъ ‘town’ became Old Church Slavonic gradŭ, as in Belgrade.',
    demo: ['ˈɡard', 'ˈɡrad'],
    weight: 1,
    run: (w) =>
      map(w, (a) => {
        const swaps = (v: Seg | undefined, c: Seg | undefined, l: Seg | undefined, d: Seg | undefined) =>
          c !== undefined &&
          isObstruent(c) &&
          !long(c) &&
          v !== undefined &&
          isV(v) &&
          l !== undefined &&
          is(l, 'r', 'l') &&
          !long(l) &&
          d !== undefined &&
          isC(d);
        if (isV(a.x) && swaps(a.x, a.prev, a.next, a.at(2))) return [a.next!, a.x];
        if (isC(a.x) && swaps(a.prev, a.at(-2), a.x, a.next)) return null;
        return undefined;
      }),
  },
  {
    id: 'pleophony',
    group: 'clusters',
    name: 'An echoed vowel',
    what: 'The vowel before r or l is repeated after it: gord becomes gorod.',
    rule: 'VrC → VrVC',
    real: 'Slavic *gordъ ‘town’ became Russian gorod, as in Novgorod.',
    demo: ['ˈɡord', 'ˈɡorod'],
    weight: 0.9,
    run: (w) =>
      map(w, (a) =>
        is(a.x, 'r', 'l') && !long(a.x) && a.afterVowel && a.beforeConsonant && !isGlide(a.next!)
          ? [a.x, withTone(withLong(a.prev!, false), 0)]
          : undefined,
      ),
  },
  {
    id: 'prothesis',
    group: 'clusters',
    name: 'A run-up vowel',
    what: 'Words starting with s and another consonant gain an e in front.',
    rule: '∅ → e / #_sC',
    real: 'Latin scūtum, schola became Spanish escudo, escuela.',
    demo: ['ˈskutu', 'esˈkutu'],
    weight: 3,
    run: (w) =>
      map(w, (a) =>
        a.initial && a.beforeConsonant && isFricative(a.x) && isObstruent(a.next!) ? [S.e!, a.x] : undefined,
      ),
  },
  {
    id: 'initial-cluster',
    group: 'clusters',
    name: 'kn becomes n',
    what: 'The first of two hard-to-combine consonants at the start of a word falls silent.',
    rule: 'C₁C₂ → C₂ / #_ (stop, nasal)',
    real: 'English knee and gnat were once said with their k and g.',
    demo: ['ˈkne', 'ˈne'],
    weight: 3.2,
    run: (w) =>
      map(w, (a) =>
        a.initial && a.beforeConsonant && isObstruent(a.x) && sonority(a.next!) <= 2 && !is(a.x, 's')
          ? null
          : undefined,
      ),
  },
  {
    id: 'final-cluster',
    group: 'clusters',
    name: 'Final clusters simplify',
    what: 'The last of two hard consonants at the end of a word is dropped.',
    rule: 'C → ∅ / C_#',
    real: 'Dutch nacht and lucht are nag and lug in Afrikaans, said without the t.',
    demo: ['ˈnaxt', 'ˈnax'],
    weight: 2.6,
    run: (w) =>
      map(w, (a) =>
        a.final && isObstruent(a.x) && a.prev !== undefined && isC(a.prev) ? null : undefined,
      ),
  },
  {
    id: 'cluster-vowel',
    group: 'clusters',
    name: 'A vowel to help',
    what: 'Clusters that are hard to say are split by a short neutral vowel.',
    rule: '∅ → ə / C_C (hard clusters)',
    real: 'In Irish, and in Irish English, film is said fillum.',
    demo: ['ˈfilm', 'ˈfiləm'],
    weight: 2.6,
    run: (w) =>
      map(w, (a) => {
        if (!isC(a.x) || !a.beforeConsonant || long(a.x)) return undefined;
        const n = a.next!;
        const endsBadly = a.i === w.s.length - 2 && sonority(n) >= 2 && sonority(n) !== 4;
        const startsBadly = a.initial && !goodOnset(a.x, n) && !is(a.x, 's');
        const third = a.at(2);
        const crowded = a.afterVowel && third !== undefined && isC(third) && !goodOnset(n, third);
        return endsBadly || startsBadly || crowded ? [a.x, S.ə!] : undefined;
      }),
  },

  // ── Vowels ─────────────────────────────────────────────────────────────────────────────────
  {
    id: 'great-shift',
    group: 'vowels',
    name: 'The great vowel shift',
    what: 'Every long vowel climbs one step, and the highest ones break into ai and au.',
    rule: 'aː → ɛː → eː → iː → aj; ɔː → oː → uː → aw',
    real: 'Before about 1400 English time, mouse and moon had [iː], [uː] and [oː].',
    demo: ['ˈmoːn', 'ˈmuːn'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) => {
        if (!isV(a.x) || !long(a.x) || back(a.x) === Back.Central) {
          return a.x === withLong(S.a!, true) ? withLong(S.ɛ!, true) : undefined;
        }
        if (height(a.x) === Height.Close) {
          return [a.x - withLong(plain(a.x), true) + S.a!, back(a.x) === Back.Front ? S.j! : S.w!];
        }
        return withHeight(a.x, height(a.x) === Height.CloseMid ? Height.Close : height(a.x) - 1);
      }),
  },
  {
    id: 'break-mid',
    group: 'vowels',
    name: 'e and o break',
    what: 'Stressed e and o open with a glide: ye, wo.',
    rule: 'ˈe ˈo → je wo',
    real: 'Latin petra, novum became Italian pietra, nuovo and Spanish piedra, nuevo.',
    demo: ['ˈpetra', 'ˈpjetra'],
    weight: 1.8,
    run: (w) =>
      map(w, (a) => {
        if (!a.stressed || long(a.x) || (a.prev !== undefined && isGlide(a.prev))) return undefined;
        const p = a.at(-2);
        if (a.prev !== undefined && p !== undefined && isC(p) && !isV(a.prev)) return undefined;
        return is(a.x, 'e', 'ɛ') ? [S.j!, a.x] : is(a.x, 'o', 'ɔ') ? [S.w!, a.x] : undefined;
      }),
  },
  {
    id: 'long-mid-glide',
    group: 'vowels',
    name: 'Long e and o trail off',
    what: 'Long e and o end in a glide: ey, ow.',
    rule: 'eː oː → ej ow',
    real: 'English say and go, against the steady vowels of Scots or Italian.',
    demo: ['ˈɡoː', 'ˈɡow'],
    weight: 1.7,
    run: (w) =>
      map(w, (a) =>
        isV(a.x) && long(a.x) && is(a.x, 'e', 'ɛ')
          ? [withLong(a.x, false), S.j!]
          : isV(a.x) && long(a.x) && is(a.x, 'o', 'ɔ')
            ? [withLong(a.x, false), S.w!]
            : undefined,
      ),
  },
  {
    id: 'monophthong',
    group: 'vowels',
    name: 'ai and au smooth out',
    what: 'ai becomes a long e, and au a long o.',
    rule: 'aj aw → eː oː',
    real: 'Latin aurum ‘gold’ became Italian and Spanish oro.',
    demo: ['ˈawru', 'ˈoːru'],
    weight: 2.4,
    run: (w) => fuse(w, ['a', 'æ', 'ɑ'], 'e', 'o'),
  },
  {
    id: 'ei-to-i',
    group: 'vowels',
    name: 'ei and ou smooth out',
    what: 'ei becomes a long i, and ou a long u.',
    rule: 'ej ow → iː uː',
    real: 'Old Latin deicō ‘I say’ became dīcō.',
    demo: ['ˈdejko', 'ˈdiːko'],
    weight: 2.2,
    run: (w) => fuse(w, ['e', 'ɛ', 'o', 'ɔ', 'ə'], 'i', 'u'),
  },
  {
    id: 'umlaut',
    group: 'vowels',
    name: 'Umlaut',
    what: 'A vowel is pulled forward by an i in the next syllable, as the mouth gets ready for it.',
    rule: 'u o a → y ø ɛ / _C(C)i, j',
    real: 'Germanic *fōt, plural *fōti, gave English foot, feet and German Fuß, Füße.',
    demo: ['ˈfoti', 'ˈføti'],
    weight: 2,
    run: (w) =>
      map(w, (a) => {
        if (!isV(a.x) || back(a.x) === Back.Front || is(a.x, 'ə')) return undefined;
        // Look past consonants to the next vowel or y.
        let k = a.i + 1;
        while (k < w.s.length && isC(w.s[k]!) && w.s[k] !== S.j) k++;
        if (k === a.i + 1 || !frontHigh(w.s[k])) return undefined;
        if (height(a.x) === Height.Open) {
          return withRound(withBack(withHeight(a.x, Height.OpenMid), Back.Front), false);
        }
        return withBack(a.x, Back.Front);
      }),
  },
  {
    id: 'harmony',
    group: 'vowels',
    name: 'Vowel harmony',
    what: 'If a word starts with a front vowel, the a, o and u after it move to the front too.',
    rule: 'a o u → æ ø y / after a front vowel',
    real: 'Finnish has talossa ‘in the house’ but kylässä ‘in the village’.',
    demo: ['ˈkyla', 'ˈkylæ'],
    weight: 0.9,
    run: (w) => {
      const lead = w.s.find(isV);
      if (lead === undefined || back(lead) !== Back.Front) return w;
      return map(w, (a) =>
        isV(a.x) && back(a.x) !== Back.Front && !is(a.x, 'ə') ? withBack(a.x, Back.Front) : undefined,
      );
    },
  },
  {
    id: 'raise-unstressed',
    group: 'vowels',
    name: 'Weak vowels close',
    what: 'Unstressed e and o close to i and u.',
    rule: 'e o → i u / unstressed',
    real: 'Portuguese lobo ‘wolf’ is said [ˈlobu].',
    demo: ['ˈlobo', 'ˈlobu'],
    weight: 1.7,
    run: (w) =>
      map(w, (a) =>
        isV(a.x) && !a.stressed && !long(a.x) && height(a.x) === Height.CloseMid && back(a.x) !== Back.Central
          ? withHeight(a.x, Height.Close)
          : undefined,
      ),
  },
  {
    id: 'lower-high',
    group: 'vowels',
    name: 'Short i and u open',
    what: 'Short i and u open to e and o.',
    rule: 'i u → e o (short)',
    real: 'Latin pira, bucca became Italian pera, bocca.',
    demo: ['ˈpira', 'ˈpera'],
    weight: 1.4,
    run: (w) =>
      map(w, (a) =>
        isV(a.x) && !long(a.x) && height(a.x) === Height.Close
          ? withHeight(a.x, Height.CloseMid)
          : undefined,
      ),
  },
  {
    id: 'front-u',
    group: 'vowels',
    name: 'u moves forward',
    what: 'u is said with the tongue at the front, like French u or German ü.',
    rule: 'u → y',
    real: 'Latin lūna, dūrus became French lune, dur.',
    demo: ['ˈluna', 'ˈlyna'],
    weight: 1.2,
    run: (w) => map(w, (a) => (is(a.x, 'u') ? swap(a.x, 'y') : undefined)),
  },
  {
    id: 'unround',
    group: 'vowels',
    name: 'ü becomes i',
    what: 'Front rounded vowels lose their rounding: ü, ö become i, e.',
    rule: 'y ø → i e',
    real: 'Old English mȳs is modern mice; Yiddish has sheyn for German schön.',
    demo: ['ˈmys', 'ˈmis'],
    weight: 2,
    run: (w) =>
      map(w, (a) =>
        isV(a.x) && round(a.x) && back(a.x) !== Back.Back ? withRound(a.x, false) : undefined,
      ),
  },
  {
    id: 'pin-pen',
    group: 'vowels',
    name: 'Vowels close before n and m',
    what: 'e and o before a nasal close to i and u.',
    rule: 'e o → i u / _N',
    real: 'Pen and pin sound alike in much of the American South.',
    demo: ['ˈbend', 'ˈbind'],
    weight: 1.5,
    run: (w) =>
      map(w, (a) =>
        isV(a.x) && is(a.x, 'e', 'ɛ', 'o', 'ɔ') && a.next !== undefined && isNasalC(a.next)
          ? withHeight(a.x, Height.Close)
          : undefined,
      ),
  },
  {
    id: 'merge-mid',
    group: 'vowels',
    name: 'Open and close e merge',
    what: 'Two kinds of e fall together, and two kinds of o.',
    rule: 'ɛ ɔ → e o',
    real: 'Spanish has one e and one o where Italian and Portuguese have two of each.',
    demo: ['ˈbɛla', 'ˈbela'],
    weight: 1.8,
    run: (w) =>
      map(w, (a) =>
        isV(a.x) && height(a.x) === Height.OpenMid ? withHeight(a.x, Height.CloseMid) : undefined,
      ),
  },
  {
    id: 'round-long-a',
    group: 'vowels',
    name: 'Long a darkens to o',
    what: 'Long a becomes a long o.',
    rule: 'aː → oː',
    real: 'Arabic salām and Hebrew shalom: Hebrew turned the old long a into o.',
    demo: ['saˈlaːm', 'saˈloːm'],
    weight: 1.7,
    run: (w) => map(w, (a) => (isV(a.x) && long(a.x) && is(a.x, 'a', 'ɑ') ? swap(a.x, 'o') : undefined)),
  },
  {
    id: 'brighten-a',
    group: 'vowels',
    name: 'a brightens',
    what: 'Short a moves forward to the vowel of cat.',
    rule: 'a → æ',
    real: 'Old English dæg against German Tag.',
    demo: ['ˈdaɡ', 'ˈdæɡ'],
    weight: 0.9,
    run: (w) =>
      map(w, (a) => (isV(a.x) && !long(a.x) && is(a.x, 'a') && a.stressed ? swap(a.x, 'æ') : undefined)),
  },
  {
    id: 'retract-ae',
    group: 'vowels',
    name: 'ä falls back to a',
    what: 'The vowel of cat becomes a plain a.',
    rule: 'æ ɑ → a',
    real: 'Old English æppel had a brighter vowel than Middle English appel.',
    demo: ['ˈæpel', 'ˈapel'],
    weight: 1.8,
    run: (w) => map(w, (a) => (is(a.x, 'æ', 'ɑ') ? swap(a.x, 'a') : undefined)),
  },
  {
    id: 'raise-ae',
    group: 'vowels',
    name: 'ä closes to e',
    what: 'The vowel of cat closes toward e.',
    rule: 'æ → ɛ',
    real: 'New Zealanders say cat with a vowel that others hear as ket.',
    demo: ['ˈkæt', 'ˈkɛt'],
    weight: 1.6,
    run: (w) => map(w, (a) => (is(a.x, 'æ') ? swap(a.x, 'ɛ') : undefined)),
  },
  {
    id: 'schwa-to-a',
    group: 'vowels',
    name: 'The neutral vowel fills out',
    what: 'The weak vowel ə becomes a full a.',
    rule: 'ə → a',
    real: 'Slavic *dьnь ‘day’, through dən, became Serbian and Croatian dan.',
    demo: ['ˈdən', 'ˈdan'],
    weight: 1.4,
    run: (w) => map(w, (a) => (is(a.x, 'ə') ? swap(a.x, 'a') : undefined)),
  },
  {
    id: 'reduce',
    group: 'vowels',
    name: 'Weak vowels blur',
    what: 'Short unstressed vowels after the stress all become the neutral ə.',
    rule: 'V → ə / unstressed, after the stress',
    real: 'Old English nama, sunu, ende all came to end in the same [ə] in Middle English.',
    demo: ['ˈnama', 'ˈnamə'],
    weight: 1.5,
    run: (w) =>
      map(w, (a) => (isV(a.x) && a.i > w.stress && !long(a.x) && !nasal(a.x) ? withTone(S.ə!, 0) : undefined)),
  },
  {
    id: 'i-merge',
    group: 'vowels',
    name: 'The dull i sharpens',
    what: 'The central vowel ɨ joins ordinary i.',
    rule: 'ɨ ɯ → i',
    real: 'Czech and Croatian have one i where Polish and Russian still keep two.',
    demo: ['ˈmɨ', 'ˈmi'],
    weight: 2,
    run: (w) => map(w, (a) => (is(a.x, 'ɨ', 'ɯ') ? swap(a.x, 'i') : undefined)),
  },
  {
    id: 'lengthen-open',
    group: 'vowels',
    name: 'Open syllables stretch',
    what: 'A stressed short vowel grows long when no consonant closes its syllable.',
    rule: 'V → Vː / stressed, open syllable',
    real: 'Middle English nama became [ˈnaːmə], which is why name has the vowel it has.',
    demo: ['ˈnama', 'ˈnaːma'],
    weight: 1.5,
    run: (w) =>
      map(w, (a) =>
        a.stressed && !long(a.x) && !is(a.x, 'ə') && a.open && a.next !== undefined && isC(a.next)
          ? withLong(a.x, true)
          : undefined,
      ),
  },
  {
    id: 'shorten',
    group: 'vowels',
    name: 'Vowel length is lost',
    what: 'Long vowels are no longer told apart from short ones.',
    rule: 'Vː → V',
    real: 'Latin told ōs ‘mouth’ from os ‘bone’ by length alone; none of its descendants do.',
    demo: ['ˈmaːlu', 'ˈmalu'],
    weight: 1.6,
    run: (w) => map(w, (a) => (isV(a.x) && long(a.x) ? withLong(a.x, false) : undefined)),
  },
  {
    id: 'nasalise',
    group: 'vowels',
    name: 'Nasal vowels',
    what: 'n or m at the end of a syllable vanishes, but the vowel before it is said through the nose.',
    rule: 'VN → Ṽ / _C, _#',
    real: 'Latin bonum became French bon, said [bɔ̃].',
    demo: ['ˈbon', 'ˈbõ'],
    weight: 1.4,
    run: (w) =>
      map(w, (a) => {
        const closes = (x: Seg | undefined, after: Seg | undefined) =>
          x !== undefined && isNasalC(x) && !long(x) && (after === undefined || isC(after));
        if (isV(a.x) && closes(a.next, a.at(2))) return withNasal(a.x, true);
        return a.afterVowel && closes(a.x, a.next) ? null : undefined;
      }),
  },
  {
    id: 'denasalise',
    group: 'vowels',
    name: 'Nasal vowels clear',
    what: 'Vowels said through the nose go back to being ordinary.',
    rule: 'Ṽ → V',
    real: 'Old Church Slavonic pętĭ ‘five’ had a nasal vowel; Russian pjat’ has none.',
    demo: ['ˈpẽt', 'ˈpet'],
    weight: 1.6,
    run: (w) => map(w, (a) => (isV(a.x) && nasal(a.x) ? withNasal(a.x, false) : undefined)),
  },

  // ── Loss ───────────────────────────────────────────────────────────────────────────────────
  {
    id: 'apocope',
    group: 'loss',
    name: 'Final vowels drop',
    what: 'A short vowel at the end of a word falls silent.',
    rule: 'V → ∅ / _#',
    real: 'Latin mūrum, by way of *muru, became French mur; English name lost its final vowel too.',
    demo: ['ˈmuru', 'ˈmur'],
    weight: 1.6,
    run: (w) =>
      map(w, (a) =>
        a.final && isV(a.x) && !long(a.x) && !nasal(a.x) && vowelCount(w) > 1 && canClose(w, a.i)
          ? null
          : undefined,
      ),
  },
  {
    id: 'schwa-loss',
    group: 'loss',
    name: 'Final ə drops',
    what: 'The weak vowel ə at the end of a word falls silent.',
    rule: 'ə → ∅ / _#',
    real: 'Chaucer’s [ˈnaːmə] ‘name’ lost its second syllable by Shakespeare’s time.',
    demo: ['ˈnaːmə', 'ˈnaːm'],
    weight: 3,
    run: (w) =>
      map(w, (a) =>
        a.final && is(a.x, 'ə') && !long(a.x) && vowelCount(w) > 1 && canClose(w, a.i) ? null : undefined,
      ),
  },
  {
    id: 'syncope',
    group: 'loss',
    name: 'Middle vowels drop',
    what: 'A weak vowel in the middle of a word is skipped.',
    rule: 'V → ∅ / VC_CV',
    real: 'Latin calidus ‘hot’ was already caldus in everyday speech, hence Italian caldo.',
    demo: ['ˈkalidus', 'ˈkaldus'],
    weight: 1.7,
    run: (w) => {
      let done = false;
      return map(w, (a) => {
        if (done || !isV(a.x) || a.stressed || long(a.x)) return undefined;
        const [b, c, d, e] = [a.at(-2), a.at(-1), a.at(1), a.at(2)];
        if (b === undefined || c === undefined || d === undefined || e === undefined) return undefined;
        if (!isV(b) || !isC(c) || !isC(d) || !isV(e) || long(c) || long(d)) return undefined;
        done = true;
        return null;
      });
    },
  },
  {
    id: 'final-stop-loss',
    group: 'loss',
    name: 'Final stops drop',
    what: 'p, t, k, b, d, g at the end of a word fall silent.',
    rule: 'stop → ∅ / V_#',
    real: 'Latin amat ‘loves’ became Italian ama.',
    demo: ['ˈamat', 'ˈama'],
    weight: 1.3,
    run: (w) => map(w, (a) => (a.final && isStop(a.x) && a.afterVowel ? null : undefined)),
  },
  {
    id: 'final-s-loss',
    group: 'loss',
    name: 'Final s drops',
    what: 's or h at the end of a word falls silent.',
    rule: 's h → ∅ / V_#',
    real: 'Latin tempus, lupus became Italian tempo, lupo.',
    demo: ['ˈlupus', 'ˈlupu'],
    weight: 1.4,
    run: (w) => map(w, (a) => (a.final && is(a.x, 's', 'z', 'h') && a.afterVowel ? null : undefined)),
  },
  {
    id: 'final-n-loss',
    group: 'loss',
    name: 'Final n and m drop',
    what: 'n or m at the end of a word falls silent.',
    rule: 'n m → ∅ / V_#',
    real: 'Latin lupum had a final m that was already gone in most speech by the time of the emperors.',
    demo: ['ˈlupum', 'ˈlupu'],
    weight: 1.3,
    run: (w) => map(w, (a) => (a.final && isNasalC(a.x) && a.afterVowel ? null : undefined)),
  },
  {
    id: 'h-loss',
    group: 'loss',
    name: 'h falls silent',
    what: 'h is no longer said.',
    rule: 'h → ∅',
    real: 'Latin hominem became Spanish hombre and Italian uomo, with no h to be heard.',
    demo: ['ˈhomo', 'ˈomo'],
    weight: 2.8,
    run: (w) => map(w, (a) => (is(a.x, 'h', 'ɦ') ? null : undefined)),
  },
  {
    id: 'glottal-loss',
    group: 'loss',
    name: 'The catch is lost',
    what: 'The glottal catch disappears, and a vowel before it stretches to fill the gap.',
    rule: 'ʔ → ∅ (V → Vː / _ʔC)',
    real: 'Classical Arabic raʔs ‘head’ is rās in most spoken varieties.',
    demo: ['ˈraʔs', 'ˈraːs'],
    weight: 2.4,
    run: (w) =>
      map(w, (a) => {
        if (is(a.x, 'ʔ')) return null;
        const c = a.at(2);
        return isV(a.x) && is(a.next, 'ʔ') && (c === undefined || isC(c)) ? withLong(a.x, true) : undefined;
      }),
  },
  {
    id: 'r-loss',
    group: 'loss',
    name: 'r melts into the vowel',
    what: 'r at the end of a syllable is dropped and the vowel before it stretches.',
    rule: 'Vr → Vː / _C, _#',
    real: 'Farm is [fɑːm] in southern England, [fɑɹm] in most of America.',
    demo: ['ˈfarm', 'ˈfaːm'],
    weight: 1.4,
    run: (w) => compensate(w, (x) => is(x, 'r', 'ɾ', 'ʁ')),
  },
  {
    id: 'coda-fric-loss',
    group: 'loss',
    name: 'h and gh melt into the vowel',
    what: 'A throaty sound at the end of a syllable is dropped and the vowel before it stretches.',
    rule: 'Vh Vx Vɣ → Vː / _C, _#',
    real: 'Turkish dağ ‘mountain’ is [daː]; the ğ is only a memory. English night did the same.',
    demo: ['ˈdaɣ', 'ˈdaː'],
    weight: 2,
    run: (w) => compensate(w, (x) => is(x, 'h', 'x', 'ɣ', 'χ', 'ɦ')),
  },
  {
    id: 'glide-hiatus',
    group: 'loss',
    name: 'A bridge between vowels',
    what: 'Where two vowels meet, a y or w grows between them.',
    rule: '∅ → j / i, e_V; w / u, o_V',
    real: 'Listen to yourself say see it and do it: see-y-it, do-w-it.',
    demo: ['ˈdia', 'ˈdija'],
    weight: 2.4,
    run: (w) =>
      map(w, (a) => {
        if (!isV(a.x) || !a.beforeVowel || height(a.x) > Height.CloseMid) return undefined;
        if (back(a.x) === Back.Front) return [a.x, S.j!];
        return round(a.x) ? [a.x, S.w!] : undefined;
      }),
  },
  {
    id: 'glide-form',
    group: 'loss',
    name: 'i and u become glides',
    what: 'A weak i or u next to another vowel shrinks to y or w.',
    rule: 'i u → j w / next to a vowel',
    real: 'Latin fīlia, three syllables, became *fīlja, two, on the way to Italian figlia.',
    demo: ['ˈfilia', 'ˈfilja'],
    weight: 2.4,
    run: (w) => {
      let last = -2;
      return map(w, (a) => {
        if (!isV(a.x) || a.stressed || long(a.x) || !high(a.x) || last === a.i - 1) return undefined;
        const c = a.at(-2);
        const fits = a.prev === undefined || isV(a.prev) || c === undefined || isV(c);
        if (!(a.beforeVowel && fits) && !(a.afterVowel && !a.beforeVowel)) return undefined;
        last = a.i;
        return back(a.x) === Back.Front ? S.j! : S.w!;
      });
    },
  },

  // ── Melody: stress and tone ────────────────────────────────────────────────────────────────
  {
    id: 'stress-first',
    group: 'melody',
    name: 'Stress moves to the front',
    what: 'Every word comes to be stressed on its first syllable.',
    rule: 'ˈ → first syllable',
    real: 'Germanic fixed its stress on the first syllable, and the ends of words wore away.',
    demo: ['paˈter', 'ˈpater'],
    weight: 0.7,
    run: (w) => restress(w, w.s.findIndex(isV)),
  },
  {
    id: 'stress-penult',
    group: 'melody',
    name: 'Stress moves near the end',
    what: 'Every word comes to be stressed on its last syllable but one.',
    rule: 'ˈ → last syllable but one',
    real: 'Polish, Welsh and Swahili all stress the next-to-last syllable.',
    demo: ['ˈkapitan', 'kaˈpitan'],
    weight: 0.6,
    run: (w) => {
      const vowels = w.s.flatMap((x, i) => (isV(x) ? [i] : []));
      return restress(w, vowels[Math.max(0, vowels.length - 2)]!);
    },
  },
  {
    id: 'tonogenesis',
    group: 'melody',
    name: 'Tones are born',
    what: 'The buzz of a consonant is lost but leaves a low pitch behind; quiet ones leave a high pitch.',
    rule: 'ba, pa → pà, pá',
    real: 'Punjabi kòṛā ‘horse’, with a low tone, is ghoṛā in Hindi. Vietnamese and Chinese tones began this way too.',
    demo: ['ˈba', 'ˈpà'],
    weight: 0.5,
    run: (w) => {
      if (w.s.some((x) => isV(x) && tone(x) !== Tone.None)) return w;
      const starts = syllables(w);
      return map(w, (a) => {
        if (isV(a.x)) {
          let from = 0;
          for (const s of starts) if (s <= a.i) from = s;
          const onset = w.s[from]!;
          if (isV(onset) || !isObstruent(onset)) return undefined;
          return withTone(a.x, isVoiced(onset) ? Tone.Low : Tone.High);
        }
        const opens = starts.includes(a.i);
        return opens && isObstruent(a.x) && voice(a.x) === Voice.Voiced ? harden(a.x) : undefined;
      });
    },
  },
  {
    id: 'tone-loss',
    group: 'melody',
    name: 'Tones are lost',
    what: 'High and low pitch no longer tell words apart.',
    rule: 'à á → a',
    real: 'Swahili has no tones, though nearly all its Bantu relatives do.',
    demo: ['ˈpà', 'ˈpa'],
    weight: 1,
    run: (w) => map(w, (a) => (isV(a.x) && tone(a.x) !== Tone.None ? withTone(a.x, Tone.None) : undefined)),
  },
];

/** The voiceless partner of a consonant, in the place where that partner exists. */
function harden(x: Seg): Seg {
  if (is(x, 'β')) return swap(x, 'f');
  return withVoice(x, Voice.Voiceless);
}

/** Voicing for sounds that have no breathy version. */
function softVoice(x: Seg): Voice {
  return voice(x) === Voice.Voiced ? Voice.Voiced : Voice.Voiceless;
}

/** Merges vowel + glide into one long vowel when the glide closes the syllable. */
function fuse(w: Word, from: string[], beforeJ: string, beforeW: string): Word {
  const glideAt = (x: Seg | undefined, after: Seg | undefined) =>
    (x === S.j || x === S.w) && (after === undefined || isC(after));
  return map(w, (a) => {
    if (isV(a.x) && is(a.x, ...from) && glideAt(a.next, a.at(2))) {
      return withLong(swap(a.x, a.next === S.j ? beforeJ : beforeW), true);
    }
    return isC(a.x) && is(a.prev, ...from) && glideAt(a.x, a.next) ? null : undefined;
  });
}

/** Drops a syllable-final consonant and lengthens the vowel before it. */
function compensate(w: Word, melts: (x: Seg) => boolean): Word {
  const closes = (x: Seg | undefined, after: Seg | undefined) =>
    x !== undefined && isC(x) && melts(x) && (after === undefined || isC(after));
  return map(w, (a) => {
    if (isV(a.x) && closes(a.next, a.at(2))) return withLong(a.x, true);
    return a.afterVowel && closes(a.x, a.next) ? null : undefined;
  });
}

export const LAW = new Map(LAWS.map((l) => [l.id, l]));

/** A few vowels used when building words elsewhere. */
export const SCHWA = vowel(Height.CloseMid, Back.Central);

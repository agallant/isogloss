/**
 * A voice for languages nobody has ever spoken: a small formant synthesizer in the tradition of
 * Klatt (1980). A buzz (the vocal folds) or a hiss (breath, friction) goes through resonances
 * tuned to where the tongue and lips are, and every sound glides into the next.
 */
import {
  Back,
  Manner,
  Place,
  Sec,
  type Seg,
  Tone,
  Voice,
  type Word,
  back,
  height,
  isC,
  isV,
  long,
  manner,
  nasal,
  place,
  round,
  sec,
  tone,
  voice,
} from './phon.ts';
import { Rng } from './rng.ts';

export const RATE = 22050;
/** The resonances are retuned this often: every 2.5 ms. */
const FRAME = 55;
const FRAME_MS = (FRAME / RATE) * 1000;

export interface Speaker {
  /** Pitch of the voice at rest, in Hz. */
  pitch: number;
  /** 1 for a long (deep) throat; higher for shorter ones, whose resonances sit higher. */
  size: number;
  /** 0: clear. 1: very breathy. */
  breath: number;
  /** Speed: 1 is unhurried. */
  pace: number;
  /** How far pitch moves with stress and tone. */
  lilt: number;
}

export function makeSpeaker(seed: number): Speaker {
  const rng = new Rng(seed, 90);
  const size = 1 + rng.next() * 0.2;
  // Smaller throats usually go with higher voices, but not strictly.
  return {
    size,
    pitch: 98 + (size - 1) * 480 + rng.next() * 32,
    breath: 0.08 + rng.next() * 0.22,
    pace: 0.92 + rng.next() * 0.18,
    lilt: 0.8 + rng.next() * 0.5,
  };
}

type Formants = [number, number, number];

/** First three resonances of each vowel, for an average deep voice. */
const FRONT: Formants[] = [[285, 2250, 2950], [400, 2060, 2650], [560, 1840, 2520], [710, 1650, 2450]];
const CENTRAL: Formants[] = [[310, 1650, 2350], [470, 1450, 2420], [600, 1350, 2450], [750, 1300, 2500]];
const BACK: Formants[] = [[320, 1250, 2300], [450, 1180, 2350], [600, 1120, 2420], [710, 1080, 2480]];
/** Rounding the lips lengthens the throat, which lowers everything, mostly the second. */
const ROUNDED = { [Back.Front]: [0.98, 0.82, 0.84], [Back.Central]: [0.98, 0.85, 0.93], [Back.Back]: [0.97, 0.72, 0.98] };

export function vowelFormants(v: Seg): Formants {
  const f = [FRONT, CENTRAL, BACK][back(v)]![height(v)]!;
  if (!round(v)) return [...f];
  const k = ROUNDED[back(v)];
  return [f[0] * k[0]!, f[1] * k[1]!, f[2] * k[2]!];
}

/** Where the second and third resonances point while a consonant is held. */
const LOCUS: Record<Place, [number, number]> = {
  [Place.Bilabial]: [850, 2150],
  [Place.Labiodental]: [1000, 2200],
  [Place.Dental]: [1450, 2650],
  [Place.Alveolar]: [1780, 2700],
  [Place.Postalveolar]: [1950, 2550],
  [Place.Retroflex]: [1600, 1950],
  [Place.Palatal]: [2300, 3000],
  [Place.Velar]: [1800, 2150],
  [Place.Uvular]: [1050, 2350],
  [Place.Glottal]: [0, 0],
};

/** Friction: [centre, width, second centre, second width, loudness]. */
const HISS: Record<Place, [number, number, number, number, number]> = {
  [Place.Bilabial]: [1100, 2200, 6000, 6000, 0.16],
  [Place.Labiodental]: [1800, 3500, 7600, 5000, 0.2],
  [Place.Dental]: [1700, 3500, 6800, 3600, 0.22],
  [Place.Alveolar]: [6200, 1500, 7900, 1700, 0.62],
  [Place.Postalveolar]: [2900, 700, 4600, 1600, 0.68],
  [Place.Retroflex]: [2300, 550, 3700, 1400, 0.62],
  [Place.Palatal]: [3300, 800, 5200, 2200, 0.42],
  [Place.Velar]: [1500, 380, 4200, 2600, 0.42],
  [Place.Uvular]: [1050, 330, 2700, 1600, 0.44],
  [Place.Glottal]: [0, 1, 0, 1, 0],
};

/** What the mouth and throat are doing for a stretch of time. */
interface Phone {
  ms: number;
  f: Formants;
  /** Buzz, breath through the throat, and friction in the mouth, each 0 to 1. */
  buzz: number;
  air: number;
  hiss: number;
  noise: (typeof HISS)[Place];
  /** 0: mouth only. 1: through the nose. */
  nose: number;
  /** Softens the resonances, as when a consonant narrows the way out. */
  damp: number;
  /** Milliseconds over which the resonances glide into this phone from the last. */
  glide: number;
  /** Milliseconds over which loudness changes at its start. */
  edge: number;
  /** For trills: how many times the tongue taps. */
  taps: number;
  tone: Tone;
  stress: boolean;
  vowel: boolean;
}

const blank: Phone = {
  ms: 0,
  f: [500, 1500, 2500],
  buzz: 0,
  air: 0,
  hiss: 0,
  noise: HISS[Place.Glottal],
  nose: 0,
  damp: 1,
  glide: 30,
  edge: 8,
  taps: 0,
  tone: Tone.None,
  stress: false,
  vowel: false,
};

/** The resonances of a consonant, pulled towards those of the vowel beside it. */
function consonantFormants(c: Seg, near: Formants): Formants {
  const p = place(c);
  if (p === Place.Glottal) return [...near];
  let [f2, f3] = LOCUS[p];
  // The tongue body of a velar goes wherever the vowel wants it.
  if (p === Place.Velar) [f2, f3] = [Math.min(2350, near[1] * 1.15 + 80), Math.max(2100, near[2] * 0.9)];
  const x = sec(c);
  if (x === Sec.Palatal) [f2, f3] = [2200, 2850];
  if (x === Sec.Labial) [f2, f3] = [Math.min(f2, 750), 2200];
  const pull = x === Sec.None ? 0.35 : 0.12;
  return [280, f2 + (near[1] - f2) * pull, f3 + (near[2] - f3) * pull];
}

function phonesFor(w: Word, last: boolean): Phone[] {
  const out: Phone[] = [];
  const { s } = w;
  const nearest = (i: number): Formants => {
    for (const j of [i + 1, i - 1, i + 2, i - 2]) if (j in s && isV(s[j]!)) return vowelFormants(s[j]!);
    return [480, 1450, 2450];
  };
  s.forEach((x, i) => {
    const end = last && i >= s.length - 2 ? 1.25 : 1;
    if (isV(x)) {
      const stress = i === w.stress;
      const beside = (i > 0 && isV(s[i - 1]!)) || (i + 1 < s.length && isV(s[i + 1]!));
      const open = 1 + height(x) * 0.07;
      out.push({
        ...blank,
        ms: (stress ? 128 : 92) * open * (long(x) ? 1.75 : 1) * (beside ? 0.88 : 1) * end,
        f: vowelFormants(x),
        buzz: stress ? 1 : 0.8,
        nose: nasal(x) ? 0.75 : 0,
        // Vowel to vowel is a slow slide; out of a consonant, a quick one.
        glide: i > 0 && isV(s[i - 1]!) ? 90 : 48,
        edge: 14,
        tone: tone(x),
        stress,
        vowel: true,
      });
      return;
    }
    const near = nearest(i);
    const f = consonantFormants(x, near);
    const v = voice(x);
    const voiced = v === Voice.Voiced;
    const twice = long(x) ? 1.9 : 1;
    // Second in a cluster, consonants are shorter.
    const squeeze = (i > 0 && isC(s[i - 1]!)) || (i + 1 < s.length && isC(s[i + 1]!)) ? 0.8 : 1;
    const noise = HISS[place(x)];
    const base = { ...blank, f, noise };
    const m = manner(x);
    const breath = (ms: number, air: number) => {
      out.push({ ...blank, ms, f: [near[0], near[1], near[2]], air, glide: 30, edge: 6 });
    };
    if (m === Manner.Stop || m === Manner.Affricate) {
      const hold = (voiced ? 58 : 72) * twice * squeeze;
      // Lips and tongue shut: silence, or a murmur through the walls of the throat.
      out.push({ ...base, f: [200, f[1], f[2]], ms: hold, buzz: voiced ? 0.16 : 0, damp: 3, glide: 40, edge: 9 });
      if (m === Manner.Affricate) {
        out.push({ ...base, ms: 62 * end, hiss: voiced ? 0.6 : 0.95, buzz: voiced ? 0.25 : 0, damp: 2, edge: 3 });
      } else if (place(x) !== Place.Glottal) {
        const pop = { ...noise };
        // Lip pops are dull and weak; the rest ring like the matching fricative.
        out.push({ ...base, ms: voiced ? 8 : 14, hiss: Math.min(1, 0.32 / Math.max(0.3, pop[4])) * (voiced ? 0.6 : 1), edge: 1 });
      }
      if (v === Voice.Aspirated) breath(58, 0.75);
      else if (!voiced && place(x) !== Place.Glottal && m === Manner.Stop) {
        // The mouth is still opening here, which is what tells p, t and k apart.
        out.push({ ...blank, ms: 14, f, air: 0.3, edge: 6 });
      }
    } else if (m === Manner.Fricative) {
      const ms = (voiced ? 72 : 98) * twice * squeeze * end;
      if (place(x) === Place.Glottal) {
        out.push({ ...blank, ms: ms * 0.8, f: [...near], air: 0.7, buzz: voiced ? 0.45 : 0, glide: 40, edge: 18 });
      } else {
        out.push({ ...base, ms, hiss: voiced ? 0.6 : 1, buzz: voiced ? 0.3 : 0, damp: 2, glide: 45, edge: 22 });
        if (v === Voice.Aspirated) breath(45, 0.6);
      }
    } else if (m === Manner.Nasal) {
      out.push({ ...base, f: [270, f[1], f[2]], ms: 76 * twice * squeeze * end, buzz: 0.6, nose: 1, damp: 2, glide: 34, edge: 9 });
    } else if (m === Manner.Trill || m === Manner.Tap) {
      const taps = m === Manner.Tap ? 1 : long(x) ? 5 : 3;
      const r: Formants = [430, 1350 + (near[1] - 1350) * 0.35, place(x) === Place.Retroflex ? 1800 : 2250];
      out.push({ ...base, f: r, ms: taps === 1 ? 30 : taps * 36, buzz: 0.72, taps, glide: 36, edge: 8 });
    } else if (m === Manner.Lateral) {
      const p = place(x);
      const l: Formants =
        p === Place.Palatal ? [300, 2050, 2900] : p === Place.Retroflex ? [380, 1400, 1950] : [360, 1200, 2700];
      l[1] += (near[1] - l[1]) * 0.25;
      out.push({ ...base, f: l, ms: 70 * twice * squeeze * end, buzz: 0.62, damp: 1.5, glide: 40, edge: 10 });
    } else {
      const g: Formants = place(x) === Place.Palatal ? [270, 2250, 2950] : [300, 640, 2250];
      out.push({ ...base, f: g, ms: 62 * twice * squeeze, buzz: 0.7, damp: 1.3, glide: 62, edge: 12 });
    }
  });
  return out;
}

/** One resonance: rings at a frequency, more sharply the narrower it is. */
class Ring {
  private a = 0;
  private b = 0;
  private c = 0;
  private y1 = 0;
  private y2 = 0;
  tune(freq: number, width: number): void {
    const r = Math.exp((-Math.PI * width) / RATE);
    this.c = -r * r;
    this.b = 2 * r * Math.cos((2 * Math.PI * Math.min(freq, RATE * 0.48)) / RATE);
    this.a = 1 - this.b - this.c;
  }
  /** Loudest at the resonance rather than at zero, for shaping noise. */
  level(): void {
    this.a = (1 + this.c) * 0.9;
  }
  run(x: number): number {
    const y = this.a * x + this.b * this.y1 + this.c * this.y2;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export interface Speech {
  samples: Float32Array<ArrayBuffer>;
  /** When each word begins, in seconds. */
  starts: number[];
}

/** Says a string of words as one phrase. */
export function speak(words: readonly Word[], who: Speaker): Speech {
  const phones: Phone[] = [{ ...blank, ms: 25 }];
  const starts: number[] = [];
  let ms = 25;
  words.forEach((w, i) => {
    starts.push(ms / 1000);
    const mine = phonesFor(w, i === words.length - 1);
    // Nothing is said at rest, so the mouth is already in place for the first sound.
    if (i === 0 && mine[0]) phones[0]!.f = [...mine[0].f];
    for (const p of mine) {
      p.ms /= who.pace;
      ms += p.ms;
      phones.push(p);
    }
    if (i < words.length - 1) {
      const pause = { ...blank, f: phones.at(-1)!.f, ms: 18, edge: 14 };
      phones.push(pause);
      ms += pause.ms;
    }
  });
  phones.push({ ...blank, f: phones.at(-1)!.f, ms: 90, edge: 45 });
  ms += 90;

  const frames = Math.ceil(ms / FRAME_MS);
  const out = new Float32Array(frames * FRAME);
  const rng = new Rng(Math.round(who.pitch * 1000), phones.length);
  const rings = [new Ring(), new Ring(), new Ring(), new Ring(), new Ring()];
  const nose = new Ring();
  const hissA = new Ring();
  const hissB = new Ring();

  let at = 0;
  let since = 0;
  let phase = 0;
  let pitch = who.pitch;
  let buzz = 0;
  let air = 0;
  let hiss = 0;
  let nosy = 0;
  let damp = 1;
  let tilt = 0;
  let last = 0;
  let grain = 0;
  const f: Formants = [...phones[0]!.f];
  let from: Formants = [...f];
  let was = phones[0]!;
  let level = { buzz: 0, air: 0, hiss: 0, nose: 0, damp: 1 };

  for (let k = 0; k < frames; k++) {
    since += FRAME_MS;
    while (at < phones.length - 1 && since > phones[at]!.ms) {
      since -= phones[at]!.ms;
      from = [...f];
      level = { buzz, air, hiss, nose: nosy, damp };
      was = phones[at]!;
      at++;
    }
    const p = phones[at]!;
    const g = smooth((since + 6) / Math.min(p.glide, p.ms + 6));
    for (let i = 0; i < 3; i++) f[i] = from[i]! + (p.f[i]! - from[i]!) * g;
    const e = Math.min(1, since / Math.min(p.edge, p.ms));
    buzz = level.buzz + (p.buzz - level.buzz) * e;
    air = level.air + (p.air - level.air) * e;
    hiss = level.hiss + (p.hiss - level.hiss) * e;
    nosy = level.nose + (p.nose - level.nose) * Math.min(1, since / 25);
    damp = level.damp + (p.damp - level.damp) * e;
    if (p.taps > 0) {
      const t = (since / p.ms) * p.taps;
      buzz *= 1 - 0.85 * Math.max(0, Math.sin(Math.PI * (t % 1))) ** 2;
    }

    // Pitch falls through a phrase; stress lifts it and tones hold it.
    const through = k / frames;
    const lift =
      p.vowel || was.vowel
        ? (p.tone === Tone.High ? 0.24 : p.tone === Tone.Low ? -0.16 : p.stress ? 0.13 : 0) * who.lilt
        : 0;
    const goal = who.pitch * (1.1 - 0.24 * through) * (1 + lift);
    pitch += (goal - pitch) * 0.06;

    const wide = 1 + nosy * 0.9;
    rings[0]!.tune(f[0] * who.size, 62 * damp * wide * (1 + air));
    rings[1]!.tune(f[1] * who.size, 85 * damp * wide);
    rings[2]!.tune(f[2] * who.size, 130 * damp * wide);
    rings[3]!.tune(3450 * who.size, 220 * damp);
    rings[4]!.tune(4400 * who.size, 320 * damp);
    nose.tune(265, 90);
    hissA.tune(p.noise[4] ? p.noise[0] : was.noise[0], p.noise[4] ? p.noise[1] : was.noise[1]);
    hissB.tune(p.noise[4] ? p.noise[2] : was.noise[2], p.noise[4] ? p.noise[3] : was.noise[3]);
    hissA.level();
    hissB.level();
    const loud = (p.noise[4] || was.noise[4]) * hiss * 0.34;

    for (let i = 0; i < FRAME; i++) {
      phase += pitch / RATE;
      if (phase >= 1) {
        phase -= 1;
        // No living voice is perfectly steady.
        pitch *= 1 + (rng.next() - 0.5) * 0.012;
      }
      // The slope of the airflow through the vocal folds: they part slowly and snap shut.
      const open = phase / 0.62;
      const pulse = open < 1 ? open * (2 - 3 * open) : 0;
      const white = rng.next() * 2 - 1;
      const breathy = white * (air * 0.16 + buzz * who.breath * 0.1 * (open < 1 ? 1 : 0.35));
      tilt += (pulse * buzz - tilt) * 0.62;
      let y = tilt * 0.55 + breathy;
      const through = nosy > 0.01 ? nose.run(y) * nosy * 0.5 : 0;
      for (const r of rings) y = r.run(y);
      y = y * (1 - nosy * 0.45) + through;
      if (loud > 0.0005) {
        // Voiced friction comes in puffs, one for each opening of the folds.
        // Bright hisses, such as s, have next to nothing at the bottom.
        const sharp = p.noise[0] > 2500 ? white - 0.9 * grain : white;
        const gust = sharp * loud * (buzz > 0.1 ? 0.45 + 0.9 * (open < 1 ? open : 0) : 1);
        y += hissA.run(gust) + hissB.run(gust) * 0.6;
      }
      grain = white;
      // What leaves the lips is the change in flow; this keeps a little of the bass.
      out[k * FRAME + i] = y - last * 0.35;
      last = y;
    }
  }

  let peak = 0;
  for (const x of out) peak = Math.max(peak, Math.abs(x));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i]! *= 0.82 / peak;
  return { samples: out, starts };
}

import { describe, expect, it } from 'vitest';
import { makeWord, parse, seg } from '../src/core/phon.ts';
import { RATE, type Speaker, makeSpeaker, speak, vowelFormants } from '../src/core/voice.ts';

const plain: Speaker = { pitch: 110, size: 1, breath: 0.05, pace: 1, lilt: 1 };
const say = (ipa: string, who = plain) => speak([parse(ipa)], who).samples;

/** The middle of the sound, away from silence and glides. */
const middle = (x: Float32Array, ms = 60) => {
  const n = Math.round((ms / 1000) * RATE);
  const loudest = Math.round(x.length * 0.4);
  return x.subarray(loudest - n / 2, loudest + n / 2);
};
const power = (x: Float32Array, freq: number) => {
  let re = 0;
  let im = 0;
  x.forEach((v, i) => {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / x.length);
    re += v * w * Math.cos((2 * Math.PI * freq * i) / RATE);
    im += v * w * Math.sin((2 * Math.PI * freq * i) / RATE);
  });
  return re * re + im * im;
};
const band = (x: Float32Array, lo: number, hi: number) => {
  let sum = 0;
  for (let f = lo; f < hi; f += 25) sum += power(x, f);
  return sum;
};
/** Resonances, found by linear prediction and so without knowing how the sound was made. */
function resonances(x: Float32Array): number[] {
  // Two samples in one: 11 kHz holds the first four resonances.
  const y: number[] = [];
  for (let i = 2; i < x.length - 1; i += 2) y.push((x[i - 1]! + 2 * x[i]! + x[i + 1]!) / 4);
  const z = y.map((v, i) => (v - 0.95 * (y[i - 1] ?? 0)) * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / y.length)));
  const order = 12;
  const r = Array.from({ length: order + 1 }, (_, k) => z.reduce((s, v, i) => s + v * (z[i + k] ?? 0), 0));
  let a = [1];
  let err = r[0]!;
  for (let i = 1; i <= order; i++) {
    let acc = 0;
    for (let j = 0; j < i; j++) acc += a[j]! * r[i - j]!;
    const k = -acc / err;
    const next = [...a, 0];
    for (let j = 1; j <= i; j++) next[j] = (a[j] ?? 0) + k * a[i - j]!;
    a = next;
    err *= 1 - k * k;
  }
  const gain = (f: number) => {
    let re = 0;
    let im = 0;
    a.forEach((c, k) => {
      re += c * Math.cos((4 * Math.PI * f * k) / RATE);
      im -= c * Math.sin((4 * Math.PI * f * k) / RATE);
    });
    return 1 / (re * re + im * im);
  };
  const peaks: number[] = [];
  for (let f = 180; f < 4000; f += 10) if (gain(f) > gain(f - 10) && gain(f) >= gain(f + 10)) peaks.push(f);
  return peaks;
}

describe('vowels', () => {
  it.each(['i', 'e', 'a', 'ɛ', 'y', 'æ'])('%s resonates where a mouth in that shape would', (v) => {
    const got = resonances(middle(say(`${v}ː`), 120));
    const [f1, f2] = vowelFormants(seg(v));
    expect(Math.abs(got[0]! - f1)).toBeLessThan(75);
    expect(Math.min(...got.map((g) => Math.abs(g - f2)))).toBeLessThan(150);
  });

  it('sets i, a and u apart as in every language that has them', () => {
    const ratio = (v: string) => {
      const x = middle(say(`${v}ː`), 120);
      return [band(x, 200, 450) / band(x, 550, 900), band(x, 1900, 2700) / band(x, 500, 1300)];
    };
    const [i, a, u] = [ratio('i'), ratio('a'), ratio('u')];
    expect(i[0]).toBeGreaterThan(a[0]! * 5);
    expect(i[1]).toBeGreaterThan(u[1]! * 5);
  });

  it('holds long vowels longer', () => {
    expect(say('taː').length).toBeGreaterThan(say('ta').length * 1.15);
  });

  it('raises the pitch for a high tone and lowers it for a low one', () => {
    const pitch = (ipa: string) => {
      const x = middle(say(ipa), 100);
      let best = 0;
      let lag = 0;
      for (let l = Math.floor(RATE / 260); l < RATE / 70; l++) {
        let sum = 0;
        for (let i = 0; i + l < x.length; i++) sum += x[i]! * x[i + l]!;
        sum /= x.length - l;
        if (sum > best) [best, lag] = [sum, l];
      }
      return RATE / lag;
    };
    expect(pitch('áː')).toBeGreaterThan(pitch('aː') * 1.03);
    expect(pitch('àː')).toBeLessThan(pitch('aː') * 0.95);
  });
});

describe('consonants', () => {
  const centre = (ipa: string) => {
    const x = middle(speak([makeWord([seg(ipa)], -1)], plain).samples, 50);
    let sum = 0;
    let all = 0;
    for (let f = 300; f < 10000; f += 50) {
      const p = power(x, f);
      sum += p * f;
      all += p;
    }
    return sum / all;
  };
  it('hisses higher for s than sh, and higher for sh than kh', () => {
    const [s, sh, kh] = [centre('s'), centre('ʃ'), centre('x')];
    expect(s).toBeGreaterThan(sh * 1.3);
    expect(sh).toBeGreaterThan(kh * 1.2);
  });

  it('falls silent while a voiceless stop is held, and hums through a voiced one', () => {
    const quietest = (ipa: string) => {
      const x = say(ipa);
      const n = Math.round(RATE * 0.02);
      let least = Infinity;
      for (let i = Math.round(x.length * 0.25); i < x.length * 0.65; i += 50) {
        least = Math.min(least, Math.hypot(...x.subarray(i, i + n)));
      }
      return least;
    };
    expect(quietest('ata')).toBeLessThan(quietest('ada') * 0.3);
  });

  it('says every sound without a click, a gap or an overflow', () => {
    const all = 'p b t d ʈ ɖ c ɟ k g q ʔ ts dz tʃ dʒ ɸ β f v θ ð s z ʃ ʒ x ɣ χ ʁ h m n ɲ ŋ r ɾ l ʎ w j pʰ tʲ kʷ sː nː'.split(' ');
    for (const c of all) {
      const x = say(`a${c}a`);
      expect(x.every(Number.isFinite), c).toBe(true);
      expect(Math.max(...x.map(Math.abs)), c).toBeCloseTo(0.82, 2);
      expect(Math.abs(x.at(-1)!), c).toBeLessThan(0.01);
    }
  });
});

describe('speakers', () => {
  it('gives each village its own voice, always the same one', () => {
    expect(makeSpeaker(5)).toEqual(makeSpeaker(5));
    expect(makeSpeaker(5)).not.toEqual(makeSpeaker(6));
    const word = [parse('kata')];
    expect(speak(word, makeSpeaker(5)).samples).toEqual(speak(word, makeSpeaker(5)).samples);
  });

  it('marks where each word starts', () => {
    const { starts, samples } = speak([parse('kata'), parse('mi'), parse('solu')], plain);
    expect(starts).toHaveLength(3);
    expect(starts[0]!).toBeLessThan(starts[1]!);
    expect(starts[2]!).toBeLessThan(samples.length / RATE);
  });
});

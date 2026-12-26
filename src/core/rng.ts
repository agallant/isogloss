/**
 * Randomness for a world that must replay identically from its seed. Two tools:
 * `hash`, a pure function of its arguments, for decisions that should not shift when something
 * unrelated changes (so raising one mountain doesn't reroll the whole history); and `Rng`, an
 * ordinary stream, for generating one self-contained thing.
 */
export function hash(...values: number[]): number {
  let h = 0x9e3779b9;
  for (const v of values) h = mix(h, v);
  return h >>> 0;
}

/** Takes one more value into a hash: `mix(hash(a, b), c)` is `hash(a, b, c)`, give or take its sign. */
export function mix(h: number, v: number): number {
  h ^= v | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return h ^ (h >>> 16);
}

/** A uniform number in [0, 1) that depends only on the arguments. */
export function chance(...values: number[]): number {
  return hash(...values) / 4294967296;
}

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return hash(h);
}

export class Rng {
  private state: number;

  constructor(...seed: number[]) {
    this.state = hash(...seed);
  }

  /** Uniform in [0, 1) (mulberry32). */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }

  int(n: number): number {
    return Math.floor(this.next() * n);
  }

  bool(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('pick from an empty list');
    return items[this.int(items.length)]!;
  }

  /** Index chosen in proportion to its weight, or -1 if every weight is zero. */
  weighted(weights: readonly number[]): number {
    let total = 0;
    for (const w of weights) total += w;
    if (total <= 0) return -1;
    let r = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i]!;
      if (r < 0) return i;
    }
    return weights.length - 1;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [out[i], out[j]] = [out[j]!, out[i]!];
    }
    return out;
  }
}

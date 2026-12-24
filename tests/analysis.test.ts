import { beforeAll, describe, expect, it } from 'vitest';
import { familyTree, isJoin, languages, likeness, makePalette } from '../src/core/analysis.ts';
import { STEPS, type World, planWorld, simulate, snapshotAt, stockAt } from '../src/core/history.ts';
import { makePhrase, say } from '../src/core/phrases.ts';

let world: World;
beforeAll(() => {
  world = simulate(planWorld(77));
});

describe('comparing villages', () => {
  it('finds everyone fully like themselves, and as like a neighbour as the neighbour is like them', () => {
    const l = likeness(world, STEPS);
    for (let a = 0; a < l.n; a++) {
      expect(l.at[a * l.n + a]).toBeCloseTo(1, 5);
      for (let b = 0; b < l.n; b++) expect(l.at[a * l.n + b]).toBe(l.at[b * l.n + a]);
    }
  });

  it('puts every settled village in exactly one language', () => {
    const l = likeness(world, STEPS);
    const all = languages(world, STEPS, l, familyTree(l), 0.7).flatMap((x) => x.villages);
    expect([...all].sort((a, b) => a - b)).toEqual(world.chronicles.map((_, i) => i));
  });

  it('splits languages further as the threshold rises', () => {
    const l = likeness(world, STEPS);
    const tree = familyTree(l);
    const counts = [0.4, 0.55, 0.7, 0.85].map((t) => languages(world, STEPS, l, tree, t).length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts[0]).toBeLessThan(counts[3]!);
  });

  it('never joins more alike groups above less alike ones', () => {
    const walk = (t: ReturnType<typeof familyTree>[number]) => {
      if (!isJoin(t)) return;
      for (const side of [t.left, t.right]) {
        if (isJoin(side)) expect(side.likeness).toBeGreaterThanOrEqual(t.likeness - 1e-5);
        walk(side);
      }
    };
    familyTree(likeness(world, STEPS)).forEach(walk);
  });
});

describe('colours', () => {
  it('sets villages of one stock closer together than villages of different stocks', () => {
    const p = makePalette(world, STEPS);
    const same: number[] = [];
    const other: number[] = [];
    world.chronicles.forEach((a, i) =>
      world.chronicles.forEach((b, j) => {
        if (j <= i) return;
        const [x, y] = [p.at(i, STEPS), p.at(j, STEPS)];
        const d = Math.hypot(...x.map((v, k) => v - y[k]!));
        (stockAt(a, STEPS) === stockAt(b, STEPS) ? same : other).push(d);
      }),
    );
    const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
    expect(mean(same)).toBeLessThan(mean(other));
  });
});

describe('phrases', () => {
  it('says something in every village, with words that sound', () => {
    world.chronicles.forEach((c, i) => {
      const phrase = makePhrase(i);
      const said = say(phrase, snapshotAt(c, STEPS)!);
      expect(said.map((w) => w.slot).sort()).toEqual(phrase.words.map((w) => w.slot).sort());
      for (const w of said) expect(w.form.word.s.length).toBeGreaterThan(0);
    });
  });
});

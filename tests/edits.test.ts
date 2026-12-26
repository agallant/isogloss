import { beforeAll, describe, expect, it } from 'vitest';
import { type Edit, chanceLine, decodeEdits, divergence, encodeEdits, evenly, lengthOf, longer, tidyLine, withEdits } from '../src/core/edits.ts';
import { type Form, STEPS, type World, lineage, planWorld, simulate, snapshotAt } from '../src/core/history.ts';
import { longWalk } from '../src/core/routes.ts';
import { Rng } from '../src/core/rng.ts';
import type { Point } from '../src/core/terrain.ts';
import { growWriting } from '../src/core/writing.ts';

const plan = planWorld(77);
const AT = 40;
// Straight across the middle, from sea to sea.
const across: Point[] = [[0, 620], [1000, 640]];
const north = (v: number) => plan.places.villages[v]!.y < 620;
let was: World;
const now = {} as Record<Edit['kind'], World>;
beforeAll(() => {
  was = simulate(plan);
  for (const kind of ['ridge', 'strait', 'road'] as const) {
    now[kind] = simulate(withEdits(plan, [{ kind, step: AT, line: across }]));
  }
});

const story = (f: Form) => lineage(f).map((x) => `${x.step}/${x.place}/${x.how}/${x.word.key}`).join();

describe('changing the land', () => {
  it('leaves everything before the change exactly as it was', () => {
    for (const w of Object.values(now)) {
      w.chronicles.forEach((c, v) => {
        for (const step of [0, 20, AT - 1]) {
          const [a, b] = [snapshotAt(was.chronicles[v]!, step), snapshotAt(c, step)];
          expect(b === null).toBe(a === null);
          b?.forms.forEach((f, i) => expect(story(f)).toBe(story(a!.forms[i]!)));
        }
      });
    }
  });

  it('leaves everything written and every walk taken before the change as it was', () => {
    const late = 90;
    const cut = simulate(withEdits(plan, [{ kind: 'strait', step: late, line: across }]));
    const early = (x: World) =>
      growWriting(x).scribes.map((s) => (s?.pages ?? []).filter((p) => p.step < late));
    const before = early(was);
    expect(before.flat().length).toBeGreaterThan(20);
    expect(early(cut)).toEqual(before);

    const walks = (x: World, step: number) => [0.1, 0.3, 0.5, 0.7, 0.9].map((k) => longWalk(x, step, k));
    expect(walks(cut, late - 1)).toEqual(walks(was, late - 1));
    expect(walks(cut, late)).not.toEqual(walks(was, late));
  });

  it('changes history afterwards, more the longer it lasts', () => {
    for (const w of Object.values(now)) {
      const mean = (step: number) => divergence(was, w, AT, step).reduce((a, b) => a + b, 0) / w.chronicles.length;
      expect(mean(AT - 1)).toBe(0);
      expect(mean(STEPS)).toBeGreaterThan(0.02);
      expect(mean(STEPS)).toBeGreaterThan(mean(AT + 10));
    }
  });

  it('parts people with mountains and more with water, and joins them with roads', () => {
    const between = (w: World) =>
      w.contacts.reduce(
        (sum, list, v) => sum + list.reduce((s, c) => s + (north(v) !== north(c.to) ? c.weight : 0), 0),
        0,
      );
    expect(between(now.ridge)).toBeLessThan(between(was) * 0.5);
    expect(between(now.strait)).toBeLessThan(between(now.ridge));
    // Fewer changes make it over.
    const shared = (w: World) => {
      const sides = new Map<number, Set<boolean>>();
      w.chronicles.forEach((c, v) =>
        c.waves.forEach((x) => {
          if (x.wave.step >= AT) sides.set(x.wave.id, (sides.get(x.wave.id) ?? new Set()).add(north(v)));
        }),
      );
      const all = [...sides.values()];
      return all.filter((s) => s.size === 2).length / all.length;
    };
    expect(shared(now.strait)).toBeLessThan(shared(was) * 0.6);
    const weight = (w: World) => w.contacts.flat().reduce((s, c) => s + c.weight, 0);
    expect(weight(now.road)).toBeGreaterThan(weight(was));
  });

  it('breaks a road with a later strait, but bridges a strait with a later road', () => {
    const down: Point[] = [[500, 200], [500, 1050]];
    const between = (order: Edit['kind'][]) => {
      const list = order.map((kind, i): Edit => ({ kind, step: AT + i, line: kind === 'road' ? down : across }));
      // The order in which they were drawn makes no difference.
      const [a, b] = [list, [...list].reverse()].map((l) => withEdits(plan, l).eras.at(-1)!.contacts);
      expect(b).toEqual(a);
      return a!.reduce(
        (sum, near, v) => sum + near.reduce((s, c) => s + (north(v) !== north(c.to) ? c.weight : 0), 0),
        0,
      );
    };
    expect(between(['road', 'strait'])).toBeCloseTo(between(['strait']));
    expect(between(['strait', 'road'])).toBeGreaterThan(between(['strait']) + 0.5);
  });
});

describe('changes in links', () => {
  it('come back as they went in', () => {
    const edits: Edit[] = [
      { kind: 'ridge', step: 40, line: across },
      { kind: 'road', step: 90, line: [[10, 20], [30, 45], [500, 1200]] },
    ];
    expect(decodeEdits(encodeEdits(edits))).toEqual(edits);
    expect(encodeEdits(edits)).toBe(encodeURIComponent(encodeEdits(edits)));
    // Drawing the later change first makes the same world; two at once count in the order drawn.
    expect(encodeEdits([...edits].reverse())).toBe(encodeEdits(edits));
    const atOnce = edits.map((e) => ({ ...e, step: 40 }));
    expect(encodeEdits([...atOnce].reverse())).not.toBe(encodeEdits(atOnce));
  });

  it('can be drawn by chance, always long enough to matter', () => {
    for (const kind of ['ridge', 'strait', 'road'] as const) {
      for (let n = 0; n < 60; n++) {
        const line = chanceLine(plan.places.villages, kind, new Rng(5, n));
        expect(lengthOf(line)).toBeGreaterThan(200);
        expect(decodeEdits(encodeEdits([{ kind, step: 40, line }]))).toEqual([{ kind, step: 40, line }]);
      }
    }
  });

  it('are dropped when they make no sense', () => {
    for (const bad of ['', 'x40_1.2_3.4', 'r40_1.2', 'r999_1.2_3.4', 'r40_1.2_3', 'r40_-1.2_9999.4', 'r40_a.b_c.d']) {
      expect(decodeEdits(bad)).toEqual([]);
    }
  });

  it('can be drawn with a finger that never stops', () => {
    let line: Point[] = [];
    for (let i = 0; i < 20_000; i++) line = longer(line, [500 + Math.cos(i / 40) * 300, 600 + Math.sin(i / 61) * 300]);
    expect(line.length).toBeLessThanOrEqual(601);
    expect(line[0]).toEqual([800, 600]);
    expect(longer(line, [1, 2]).at(-1)).toEqual([1, 2]);
    // The end always counts, even right beside the point before it.
    expect(longer([[5, 5]], [6, 5])).toEqual([[5, 5]]);
    expect(longer([[5, 5]], [6, 5], true)).toEqual([[5, 5], [6, 5]]);
  });

  it('are drawn evenly, whether in many short pieces or one long one', () => {
    const short = Array.from({ length: 14 }, (_, i): Point => [i * 10, 0]);
    const peaks = evenly(short, 17.25).map(([x]) => x);
    expect(peaks).toHaveLength(8);
    peaks.forEach((x, i) => expect(x).toBeCloseTo(i * 17.25));
    expect(evenly([[0, 0], [130, 0]], 17.25)).toHaveLength(8);
  });

  it('keep a drawn line short enough to share', () => {
    const wobbly = Array.from({ length: 300 }, (_, i): Point => [i * 4 - 50, 600 + Math.sin(i / 9) * 40]);
    const line = tidyLine(wobbly);
    expect(line.length).toBeLessThanOrEqual(14);
    expect(line[0]).toEqual([0, 600]);
    expect(decodeEdits(encodeEdits([{ kind: 'strait', step: 30, line }]))).toHaveLength(1);
  });
});

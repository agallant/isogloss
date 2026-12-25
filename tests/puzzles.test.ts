import { beforeAll, describe, expect, it } from 'vitest';
import { STEPS, type World, formAt, planWorld, simulate } from '../src/core/history.ts';
import {
  type Ancestor,
  type Stone,
  type Stranger,
  bestQuestions,
  byShownLaws,
  dailySeed,
  descend,
  makePuzzle,
  starsForVillage,
  suspects,
} from '../src/core/puzzles.ts';
import { type Literacy, SILENT, growWriting, signNamer, values } from '../src/core/writing.ts';

let all: { w: World; l: Literacy }[];
beforeAll(() => {
  all = ['2026-12-24', '2026-12-25', '2027-02-28', '2027-07-01'].map((day) => {
    const w = simulate(planWorld(dailySeed(day)));
    return { w, l: growWriting(w) };
  });
});
const each = <T>(kind: 'stranger' | 'ancestor' | 'stone', check: (p: T, w: World, l: Literacy) => void) => {
  for (const { w, l } of all) for (let n = 0; n < 12; n++) check(makePuzzle(w, l, kind, n) as T, w, l);
};

describe('puzzles', () => {
  it('gives everyone the same one, and a different one each time', () => {
    const { w, l } = all[0]!;
    const a = makePuzzle(w, l, 'stone', 3) as Stone;
    expect(makePuzzle(w, l, 'stone', 3)).toEqual(a);
    const targets = Array.from({ length: 8 }, (_, n) => (makePuzzle(w, l, 'stone', n) as Stone).target);
    expect(new Set(targets).size).toBeGreaterThan(4);
    expect(dailySeed('2026-12-24')).not.toBe(dailySeed('2026-12-25'));
  });

  it('stranger: four good questions always lead home', () => {
    each<Stranger>('stranger', (p, w) => {
      const asked = bestQuestions(w, p.village, p.offered, 4);
      expect(suspects(w, p.village, asked).sort()).toEqual([...p.right].sort());
      expect(p.right).toContain(p.village);
      expect(p.right.length).toBeLessThanOrEqual(2);
      expect(p.questions).toBeGreaterThan(asked.length);
      expect(starsForVillage(w, p, p.village, p.par)).toBe(3);
      expect(starsForVillage(w, p, p.village, p.questions)).toBeLessThan(3);
    });
  });

  it('stranger: no smaller set of questions than the target settles it', () => {
    each<Stranger>('stranger', (p, w) => {
      const settles = (asked: number[]) => suspects(w, p.village, asked).length === p.right.length;
      const sets = p.offered.reduce<number[][]>((all, s) => [...all, ...all.map((x) => [...x, s])], [[]]);
      const sizes = sets.filter((x) => x.length <= 4 && settles(x)).map((x) => x.length);
      expect(p.par).toBe(Math.min(...sizes));
    });
  });

  it('ancestor: the answer explains every daughter, and no other option does', () => {
    each<Ancestor>('ancestor', (p, w) => {
      expect(p.options).toHaveLength(4);
      expect(new Set(p.options.map((o) => o.key)).size).toBe(4);
      p.options.forEach((o, i) => {
        const explains = p.daughters.every((d) => descend(w, d.place, o).key === d.form.word.key);
        expect(explains).toBe(i === p.answer);
        // Nor does it by the changes on show alone.
        const seems = p.daughters.every((d) => byShownLaws(d.form, o).key === d.form.word.key);
        expect(seems).toBe(i === p.answer);
      });
      for (const d of p.daughters) expect(formAt(w, d.place, p.slot, STEPS)).toBe(d.form);
    });
  });

  it('stone: every sign on it appears in a word you can read, and one reading fits', () => {
    each<Stone>('stone', (p, _, l) => {
      const script = l.scripts[p.script]!;
      const read = (s: number) => values(script, p.page.spelled[s]!.heard).map((x) => x.join('='));
      const met = new Set(p.known.flatMap(read));
      // Not just the same sign, but the same sign for the same sound.
      for (const x of read(p.target)) expect(met.has(x)).toBe(true);
      const word = p.page.spelled[p.target]!.letters;
      const fits = p.options.filter((s) => p.page.spelled[s]!.letters.join() === word.join());
      expect(fits).toEqual([p.target]);
      expect(p.known).not.toContain(p.target);
      expect(p.options[p.answer]).toBe(p.target);
    });
  });

  it('stone: can be read by ear, from numbered signs alone', () => {
    each<Stone>('stone', (p, _, l) => {
      const script = l.scripts[p.script]!;
      const name = signNamer(script);
      const heard = p.known.map((s) => name(p.page.spelled[s]!.letters)).join();
      // The sign a bare vowel stands on may be new, as the puzzle explains it.
      const carrier = script.kind === 'alphabet' ? '' : name([script.letters.findIndex((x) => x.sound === SILENT)]);
      const parts = (text: string) => text.match(/sign \d+|mark \d+/g)!;
      for (const x of parts(name(p.page.spelled[p.target]!.letters))) if (x !== carrier) expect(parts(heard)).toContain(x);
      expect(new Set(p.options.map((s) => name(p.page.spelled[s]!.letters))).size).toBe(4);
    });
  });
});

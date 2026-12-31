import { beforeAll, describe, expect, it } from 'vitest';
import { type Form, How, STEPS, type World, formAt, planWorld, simulate, stockAt } from '../src/core/history.ts';
import { OFTEN, compareSpeech, explains, firstWrong, makeMissing, runLaws, wasBorrowed } from '../src/core/workbench.ts';

let worlds: World[];
beforeAll(() => {
  worlds = [77, 900].map((s) => simulate(planWorld(s)));
});

describe('side by side', () => {
  it('finds regular answers between relatives, and none between strangers', () => {
    let regular = 0;
    for (const w of worlds) {
      for (let v = 1; v < w.chronicles.length; v += 7) {
        const c = compareSpeech(w, 0, v, STEPS)!;
        if (stockAt(w.chronicles[0]!, STEPS) !== stockAt(w.chronicles[v]!, STEPS)) expect(c.regular.length).toBeLessThan(3);
        for (const r of c.regular) {
          expect(r.a).not.toBe(r.b);
          expect(r.slots.length).toBeGreaterThanOrEqual(OFTEN);
          for (const s of r.slots) {
            const [x, y] = [formAt(w, 0, s, STEPS)!, formAt(w, v, s, STEPS)!];
            expect(x.ety).toBe(y.ety);
            if (r.a !== null) expect(x.word.s).toContain(r.a);
            if (r.b !== null) expect(y.word.s).toContain(r.b);
          }
          regular++;
        }
      }
    }
    expect(regular).toBeGreaterThan(50);
  });

  it('counts a word as borrowed only if that happened after the two parted', () => {
    const word = formAt(worlds[0]!, 0, 0, STEPS)!.word;
    const form = (how: How, prev: Form | null): Form => ({ word, ety: 1, how, step: 0, place: 0, prev });
    const loan = form(How.Loan, form(How.Root, null));
    expect(wasBorrowed(form(How.Law, loan), form(How.Law, loan))).toBe(false);
    expect(wasBorrowed(loan, loan.prev!)).toBe(true);
    expect(wasBorrowed(form(How.Law, loan.prev), form(How.Law, loan))).toBe(true);
    // Copying a neighbour who speaks much the same is borrowing too.
    expect(wasBorrowed(form(How.Spread, loan), loan)).toBe(true);
    // A village compared with itself has borrowed nothing from itself.
    for (const w of worlds) expect(compareSpeech(w, 0, 0, STEPS)!.borrowed).toEqual([]);
  });

  it('is the same seen from the other side, and finds nothing between a village and itself', () => {
    const w = worlds[0]!;
    const found = (a: number, b: number, turned: boolean) => {
      const c = compareSpeech(w, a, b, STEPS)!;
      const regular = c.regular.map((r) => (turned ? { ...r, a: r.b, b: r.a } : r));
      return { ...c, regular: regular.sort((x, y) => `${x.a}/${x.b}`.localeCompare(`${y.a}/${y.b}`)) };
    };
    for (const [a, b] of [[3, 60], [20, 21], [5, 40], [106, 111]] as const) expect(found(b, a, true)).toEqual(found(a, b, false));
    expect(compareSpeech(w, 3, 3, STEPS)!.regular).toEqual([]);
    const late = w.chronicles.findIndex((c) => c.founded > 0);
    expect(compareSpeech(w, 0, late, 0)).toBeNull();
  });
});

describe('the missing years', () => {
  it('can always be solved by what really happened, and by no less', () => {
    for (const w of worlds) {
      for (let n = 0; n < 8; n++) {
        const m = makeMissing(w, n)!;
        expect(m, `${w.seed} ${n}`).not.toBeNull();
        expect(explains(m, m.laws)).toBe(true);
        expect(explains(m, [])).toBe(false);
        expect(firstWrong(m, m.laws)).toBeNull();
        expect(firstWrong(m, [])!.law).toBe(m.laws[0]);
        m.laws.forEach((l, i) => {
          expect(m.offered).toContain(l);
          expect(explains(m, m.laws.filter((x) => x !== l)), `without ${l.name}`).toBe(false);
          expect(firstWrong(m, m.laws.slice(0, i))).toEqual({ at: i, law: l });
        });
        expect(new Set(m.offered).size).toBe(m.offered.length);
        for (const x of m.words) {
          expect(formAt(w, m.place, x.slot, m.step)!.word.key).toBe(x.old.key);
          expect(formAt(w, m.place, x.slot, STEPS)!.word.key).toBe(x.now.key);
          expect(runLaws(m.laws, x.old).key).toBe(x.now.key);
        }
      }
    }
  });

  it('is the same for the same number', () => {
    const w = worlds[0]!;
    expect(makeMissing(w, 4)).toEqual(makeMissing(w, 4));
  });
});

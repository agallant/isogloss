import { describe, expect, it } from 'vitest';
import {
  familyTree,
  isJoin,
  languageName,
  languages,
  likeness,
  makePalette,
  wordLikeness,
} from '../src/core/analysis.ts';
import { CONCEPTS, CONCEPT_INDEX, CORE, INFLECTED, NAME_SLOT, SLOTS, slotOf } from '../src/core/concepts.ts';
import {
  type Form,
  How,
  STEPS,
  type World,
  formAt,
  lineage,
  planWorld,
  simulate,
  snapshotAt,
  stockAt,
} from '../src/core/history.ts';
import { parse, toIpa, vowelCount, wordDistance } from '../src/core/phon.ts';
import { travelCosts } from '../src/core/places.ts';
import { join, makeProto } from '../src/core/proto.ts';

const seeds = [1, 77, 4242];
const worlds = seeds.map((s) => simulate(planWorld(s)));
const today = (w: World, place: number) => snapshotAt(w.chronicles[place]!, STEPS)!;
const everyForm = (w: World) => w.chronicles.flatMap((_, p) => [...today(w, p).forms]);

describe('concepts', () => {
  it('only names sources that exist', () => {
    for (const c of CONCEPTS) {
      for (const s of c.from.flat()) expect(CONCEPT_INDEX.has(s), `${c.id} from ${s}`).toBe(true);
    }
    expect(CONCEPT_INDEX.size).toBe(CONCEPTS.length);
  });

  it('has irregular-able nouns and verbs, each with its own slot', () => {
    expect(INFLECTED.filter((i) => i >= 0).length).toBeGreaterThan(40);
    INFLECTED.forEach((slot, c) => {
      if (slot >= 0) expect(SLOTS[slot]!.concept).toBe(c);
    });
  });
});

describe('proto-languages', () => {
  it('differ from each other and give every meaning a word', () => {
    const a = makeProto(1);
    const b = makeProto(2);
    expect(a.words).toHaveLength(SLOTS.length - 1);
    const alike = CORE.filter((i) => wordDistance(a.words[i]!, b.words[i]!) < 0.3).length;
    expect(alike).toBeLessThan(CORE.length * 0.2);
    for (const w of a.words) expect(vowelCount(w)).toBeGreaterThan(0);
  });

  it('join words without losing either', () => {
    expect(toIpa(join(parse('ˈkal'), parse('ma').s))).toBe('ˈkalma');
    expect(toIpa(join(parse('ˈkala'), parse('is').s))).toBe('ˈkalis');
    expect(toIpa(join(parse('ˈkalt'), parse('ma').s))).toBe('ˈkalma');
  });
});

describe('history', () => {
  it('settles about a hundred villages from at least two unrelated stocks', () => {
    for (const w of worlds) {
      expect(w.chronicles.length).toBeGreaterThan(80);
      expect(w.chronicles.every((c) => c.founded >= 0)).toBe(true);
      expect(new Set(w.chronicles.map((c) => stockAt(c, STEPS))).size).toBeGreaterThanOrEqual(2);
      expect(Math.max(...w.chronicles.map((c) => c.founded))).toBeGreaterThan(16);
    }
  });

  it('replays exactly from its seed', () => {
    const again = simulate(planWorld(77));
    const keys = (w: World) => everyForm(w).map((f) => f.word.key);
    expect(keys(again)).toEqual(keys(worlds[1]!));
  });

  it('is regular: a law leaves no matching word behind at the moment it applies', () => {
    let checked = 0;
    for (const w of worlds) {
      for (const [place, c] of w.chronicles.entries()) {
        for (let k = 1; k < c.snapshots.length; k++) {
          const before = c.snapshots[k - 1]!;
          const now = c.snapshots[k]!;
          const laws = c.waves.filter((x) => x.step === now.step && x.wave.kind === 'sound');
          // Only steps where a single law was all that happened can be checked in isolation.
          const others = c.waves.some((x) => x.step === now.step && x.wave.kind === 'word');
          const levelled = now.forms.some(
            (f) => f.step === now.step && (f.how !== How.Law || f.prev!.step === now.step),
          );
          const swapped = w.takeovers.some((x) => x.place === place && x.step === now.step);
          if (swapped || laws.length !== 1 || others || levelled) continue;
          checked++;
          const law = laws[0]!.wave.law!;
          now.forms.forEach((f, i) => {
            expect(f.word.key).toBe(law.run(before.forms[i]!.word).key);
          });
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('spreads words only between villages that understand each other', () => {
    const alike = (w: World, a: number, b: number, step: number) => {
      const [x, y] = [a, b].map((p) => snapshotAt(w.chronicles[p]!, step)!.forms) as [Form[], Form[]];
      const shared = CORE.filter((slot) => x[slot]!.ety === y[slot]!.ety);
      return shared.reduce((sum, slot) => sum + wordLikeness(x[slot]!.word, y[slot]!.word), 0) / CORE.length;
    };
    let spread = 0;
    for (const w of worlds) {
      w.chronicles.forEach((c, place) => {
        for (const { step, forms } of c.snapshots) {
          forms.forEach((f, slot) => {
            if (f.how !== How.Spread || f.step !== step || f.place !== place) return;
            const giver = f.from!;
            expect(w.contacts[place]!.some((n) => n.to === giver)).toBe(true);
            expect([step - 1, step].some((s) => formAt(w, giver, slot, s) === f.prev)).toBe(true);
            // A giver that then switched language in the same step no longer shows how it spoke.
            if (w.takeovers.some((x) => x.step === step && x.place === giver)) return;
            spread++;
            expect(alike(w, place, giver, step)).toBeGreaterThan(0.5);
          });
        }
      });
    }
    expect(spread).toBeGreaterThan(500);
  });

  it('keeps true etymologies: replaying each word’s own history gives the word', () => {
    let steps = 0;
    for (const w of worlds) {
      for (const f of everyForm(w)) {
        const line = lineage(f);
        expect([How.Root, How.Compound]).toContain(line[0]!.how);
        for (let k = 1; k < line.length; k++) {
          const at = line[k]!;
          expect(at.step).toBeGreaterThanOrEqual(line[k - 1]!.step);
          if (at.how !== How.Law) continue;
          expect(at.wave!.law!.run(line[k - 1]!.word).key).toBe(at.word.key);
          steps++;
        }
      }
    }
    expect(steps).toBeGreaterThan(10_000);
  });

  it('grows loans, compounds, shifts and irregular plurals', () => {
    for (const w of worlds) {
      const seen = new Set<How>();
      for (const f of everyForm(w)) for (const g of lineage(f)) seen.add(g.how);
      for (const how of [How.Loan, How.Compound, How.Shift, How.Spread, How.Level]) {
        expect(seen.has(how)).toBe(true);
      }
      // Irregular: the plural is not the singular plus anything.
      let irregular = 0;
      w.chronicles.forEach((_, p) => {
        const { forms } = today(w, p);
        INFLECTED.forEach((slot, c) => {
          if (slot < 0) return;
          const base = forms[c]!.word.s;
          if (base.some((x, i) => forms[slot]!.word.s[i] !== x)) irregular++;
        });
      });
      expect(irregular).toBeGreaterThan(50);
    }
  });

  it('keeps words sayable and mostly distinct', () => {
    for (const w of worlds) {
      w.chronicles.forEach((_, p) => {
        const words = today(w, p).forms.slice(0, CONCEPTS.length).map((f) => f.word);
        const mean = words.reduce((a, x) => a + x.s.length, 0) / words.length;
        expect(mean).toBeGreaterThan(2.4);
        expect(mean).toBeLessThan(9);
        for (const f of today(w, p).forms) expect(f.word.s.length).toBeLessThan(18);
        expect(new Set(words.map((x) => x.key)).size).toBeGreaterThan(CONCEPTS.length * 0.6);
      });
    }
  });

  it('lets geography matter: harder journeys, less alike speech', () => {
    for (const w of worlds) {
      const l = likeness(w, STEPS);
      const cost = travelCosts(w.contacts);
      const near: number[] = [];
      const far: number[] = [];
      for (let a = 0; a < l.n; a++) {
        for (let b = a + 1; b < l.n; b++) {
          if (stockAt(w.chronicles[a]!, STEPS) !== stockAt(w.chronicles[b]!, STEPS)) continue;
          if (cost[a]![b]! < 120) near.push(l.at[a * l.n + b]!);
          else if (cost[a]![b]! > 400) far.push(l.at[a * l.n + b]!);
        }
      }
      const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length;
      expect(mean(near)).toBeGreaterThan(mean(far) + 0.12);
    }
  });

  it('names villages from their founders’ words', () => {
    const w = worlds[0]!;
    const first = lineage(formAt(w, 5, NAME_SLOT, STEPS)!)[0]! as Form;
    expect(first.how).toBe(How.Compound);
    expect(first.parts).toHaveLength(2);
  });
});

describe('analysis', () => {
  it('finds several languages, and fewer when it is more forgiving', () => {
    for (const w of worlds) {
      const l = likeness(w, STEPS);
      const tree = familyTree(l);
      const strict = languages(w, STEPS, l, tree, 0.7);
      const loose = languages(w, STEPS, l, tree, 0.35);
      expect(loose.length).toBeLessThan(strict.length);
      expect(strict.length).toBeGreaterThan(4);
      expect(strict.flatMap((g) => g.villages).sort((a, b) => a - b)).toEqual(
        w.chronicles.map((_, i) => i),
      );
      for (const t of tree) if (isJoin(t)) expect(t.likeness).toBeGreaterThan(0);
    }
  });

  it('gives neighbours of like speech like colours', () => {
    const w = worlds[1]!;
    const palette = makePalette(w, STEPS);
    const l = likeness(w, STEPS);
    let close = 0;
    let closeN = 0;
    let apart = 0;
    let apartN = 0;
    for (let a = 0; a < l.n; a++) {
      for (let b = a + 1; b < l.n; b++) {
        const [p, q] = [palette.at(a, STEPS), palette.at(b, STEPS)];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        const s = l.at[a * l.n + b]!;
        if (s > 0.8) {
          close += d;
          closeN++;
        } else if (s < 0.3) {
          apart += d;
          apartN++;
        }
      }
    }
    expect(close / closeN).toBeLessThan((apart / apartN) * 0.5);
  });

  it('names languages', () => {
    expect(languageName('Tabaru')).toBe('Tabarish');
    expect(languageName('Kosh')).toBe('Koshic');
    expect(slotOf('water')).toBeGreaterThanOrEqual(0);
  });
});

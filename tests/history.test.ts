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
  adapt,
  fits,
  formAt,
  inventoryOf,
  irregulars,
  lineage,
  planWorld,
  productiveEnding,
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

  it('makes every new word out of what its etymology says', () => {
    const made = new Map<How, number>();
    for (const w of worlds) {
      const all = new Set(everyForm(w).flatMap(lineage));
      for (const f of all) {
        const { how, step, place, prev, word } = f;
        if (how === How.Root || how === How.Law) continue;
        const c = w.chronicles[place]!;
        const [before, after] = [snapshotAt(c, step - 1), snapshotAt(c, step)!];
        if (how === How.Compound) {
          const [a, b] = f.parts!;
          expect(join(a.word, b.word.s).key).toBe(word.key);
        } else if (how === How.Shift) {
          expect(word.key).toBe(prev!.word.key);
        } else if (how === How.Loan && f.from === undefined) {
          // Kept from the old language, and said with the sounds of the new one.
          const { from } = w.takeovers.find((t) => t.place === place && t.step === step)!;
          const { forms } = snapshotAt(w.chronicles[from]!, step)!;
          expect(adapt(prev!.word, inventoryOf(forms.map((g) => g.word))).key).toBe(word.key);
        } else {
          // What the rest of the language was like shows only if nothing else changed at that step.
          const alone =
            after.forms.includes(f) &&
            c.waves.filter((x) => x.step === step).length < 2 &&
            after.forms.every((g) => g === f || g.step !== step || g.prev === f || (how === How.Inflect && g === prev));
          if (!alone || !before) continue;
          if (how === How.Inflect || how === How.Level) {
            // A word is inflected afresh right after it is replaced, so the new base was there already.
            const forms = before.forms.map((g, i) => (after.forms[i] === prev ? prev! : g));
            const end = productiveEnding(forms, SLOTS[after.forms.indexOf(f)]!.form as 'plural' | 'past')!;
            expect(join(prev!.word, end).key).toBe(word.key);
          } else {
            const known = inventoryOf(before.forms.map((g) => g.word));
            expect(adapt(prev!.word, known).key).toBe(word.key);
          }
        }
        made.set(how, (made.get(how) ?? 0) + 1);
      }
    }
    for (const how of [How.Compound, How.Shift, How.Loan, How.Spread, How.Inflect, How.Level]) {
      expect(made.get(how) ?? 0, `kind ${how}`).toBeGreaterThan(20);
    }
  });

  it('takes a word as it is only when saying it with its own sounds would change nothing', () => {
    let taken = 0;
    for (const w of worlds) {
      const words = w.chronicles.map((c) => c.snapshots.at(-1)!.forms.map((f) => f.word));
      for (let v = 0; v < words.length; v += 5) {
        const own = words[v]!;
        for (const word of words[(v + 7) % words.length]!) {
          if (!fits(word, own)) continue;
          taken++;
          expect(adapt(word, inventoryOf(own)).key).toBe(word.key);
        }
      }
    }
    expect(taken).toBeGreaterThan(200);
    expect(fits(parse('ˈpaːta'), [parse('ˈpaːta')])).toBe(false);
    expect(fits(parse('ˈpʰa'), [parse('ˈpata')])).toBe(false);
  });

  it('says foreign words with sounds of its own', () => {
    const say = (word: string, ...own: string[]) => toIpa(adapt(parse(word), inventoryOf(own.map(parse))));
    expect(say('ˈpʰa', 'ˈpata')).toBe('pa');
    expect(say('ˈpʰa', 'ˈpata', 'ˈpʰi')).toBe('pʰa');
    expect(say('ˈkʷã', 'ˈkasu')).toBe('ka');
    expect(say('ˈpaːta', 'ˈpata')).toBe('ˈpata');
    expect(say('ˈpaːta', 'ˈpata', 'ˈsiː')).toBe('ˈpaːta');
    // Different sounds may become the same one, which is long only where there are long ones.
    expect(say('ˈapʰpa', 'ˈpata')).toBe('ˈapa');
    expect(say('ˈapʰpa', 'ˈpata', 'ˈitːi')).toBe('ˈapːa');
    expect(say('ˈpaãta', 'ˈpata')).toBe('ˈpata');
  });

  it('calls a word irregular only if sound changes made it so', () => {
    let [odd, worn] = [0, 0];
    for (const w of worlds) {
      w.chronicles.forEach((_, place) => {
        const { forms } = today(w, place);
        const found = new Set(irregulars(forms).map((x) => x.slot));
        odd += found.size;
        INFLECTED.forEach((slot, base) => {
          if (slot < 0) return;
          const end = productiveEnding(forms, SLOTS[slot]!.form as 'plural' | 'past');
          const [from, word] = [forms[base]!.word, forms[slot]!.word];
          const kept = from.s.every((x, i) => word.s[i] === x);
          if (end && join(from, end).key === word.key) {
            expect(found.has(slot)).toBe(false);
            if (!kept) worn++;
          } else expect(found.has(slot)).toBe(!kept);
        });
      });
    }
    expect(odd).toBeGreaterThan(500);
    // Endings that wear away the end of the base are common enough to matter.
    expect(worn).toBeGreaterThan(100);
  });

  it('says a wave reached a village only if its word did, and never before the village was there', () => {
    let words = 0;
    for (const w of worlds) {
      w.chronicles.forEach((c, place) => {
        for (const { wave, step } of c.waves) {
          expect(step).toBeGreaterThanOrEqual(c.founded);
          if (wave.kind !== 'word' || step === c.founded) continue;
          if (w.takeovers.some((t) => t.place === place && t.step === step)) continue;
          const now = snapshotAt(c, step)!.forms[wave.slot!]!;
          // Unless it was replaced again within the same step.
          if (now.ety !== wave.ety && c.waves.some((o) => o.wave !== wave && o.step === step && o.wave.slot === wave.slot)) continue;
          expect(now.ety).toBe(wave.ety);
          words++;
        }
      });
    }
    expect(words).toBeGreaterThan(500);
  });

  it('never asks an empty village to give up its language', () => {
    // In this world village 23 is out of reach until the very step at which it would do so.
    const plan = planWorld(2);
    const { contacts } = plan.eras[0]!;
    const apart = contacts.map((list, a) => (a === 23 ? [] : list.filter((c) => c.to !== 23)));
    const w = simulate({ ...plan, eras: [{ from: 0, contacts: apart }, { from: 45, contacts }] });
    expect(w.chronicles[23]!.founded).toBeGreaterThan(45);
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

  it('colours a moment by what was so then, whatever happened later', () => {
    // A palette that ends at a step must not notice that a wave was lost again after it.
    const w = worlds[0]!;
    const at = 60;
    const cut: World = {
      ...w,
      chronicles: w.chronicles.map((c) => ({
        ...c,
        waves: c.waves
          .filter((x) => x.step <= at)
          .map((x) => ((x.until ?? 0) > at ? { wave: x.wave, step: x.step } : x)),
      })),
    };
    expect(w.takeovers.some((t) => t.step > at)).toBe(true);
    const [now, then] = [makePalette(w, at), makePalette(cut, at)];
    w.chronicles.forEach((_, v) => expect(now.at(v, at)).toEqual(then.at(v, at)));
  });

  it('names languages', () => {
    expect(languageName('Tabaru')).toBe('Tabarish');
    expect(languageName('Kosh')).toBe('Koshic');
    expect(slotOf('water')).toBeGreaterThanOrEqual(0);
  });
});

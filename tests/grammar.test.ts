import { beforeAll, describe, expect, it } from 'vitest';
import { SLOTS, slotOf } from '../src/core/concepts.ts';
import { decodeEdits, withEdits } from '../src/core/edits.ts';
import {
  type Grammar,
  PIECES,
  Stage,
  carry,
  dress,
  firstOf,
  grammarAt,
  growGrammar,
  markHistory,
  prefixed,
  speechBefore,
  standsAfter,
  worn,
} from '../src/core/grammar.ts';
import { How, STEPS, type World, lineage, planWorld, simulate, snapshotAt } from '../src/core/history.ts';
import { parse, toIpa } from '../src/core/phon.ts';
import { TALE, makePhrase, say } from '../src/core/phrases.ts';

let worlds: { w: World; g: Grammar }[];
beforeAll(() => {
  worlds = [77, 123, 900].map((s) => {
    const w = simulate(planWorld(s));
    return { w, g: growGrammar(w) };
  });
});

describe('grammar', () => {
  it('grows in every world, begins from real words and moves on to neighbours', () => {
    for (const { w, g } of worlds) {
      const kinds = new Set<string>();
      let stuck = 0;
      w.chronicles.forEach((_, v) => {
        const marks = grammarAt(g, v, STEPS);
        for (const p of PIECES) {
          const m = marks[p];
          if (!m) continue;
          kinds.add(p);
          if (m.stage === Stage.Ending) stuck++;
          const first = firstOf(m);
          expect(first.word.key).toBe(first.source.word.key);
          for (const x of markHistory(m)) {
            if (x.from === undefined || x.why !== 'copied') continue;
            const known = w.eras.some((e) => e.contacts[x.place]!.some((c) => c.to === x.from));
            expect(known, `${x.place} copied from ${x.from}`).toBe(true);
          }
        }
      });
      expect(kinds.size).toBeGreaterThanOrEqual(4);
      expect(stuck).toBeGreaterThan(20);
      // Nobody has any of it at the start.
      for (const o of w.origins) expect(Object.values(grammarAt(g, o, 0)).every((m) => m === null)).toBe(true);
    }
  });

  it('carries a word through exactly the changes that made it what it is', () => {
    for (const { w, g } of worlds) {
      for (let v = 0; v < w.chronicles.length; v += 2) {
        for (let slot = v % 5; slot < SLOTS.length; slot += 5) {
          for (const step of [70, STEPS]) {
            const form = snapshotAt(w.chronicles[v]!, step)!.forms[slot]!;
            const made = lineage(form).filter((f) => f.how !== How.Law).pop()!.step;
            const old = snapshotAt(w.chronicles[speechBefore(w, v, made, step)]!, made)!.forms[slot]!;
            expect(carry(w, g, v, old.word, made, step).key, `${v} ${SLOTS[slot]!.gloss} ${step}`).toBe(form.word.key);
          }
        }
      }
    }
  });

  it('follows languages given up one after another in the same 25 years', () => {
    // In 294 a village's new language is itself given up later in the step; in 135, earlier in it.
    for (const [seed, place, step, from] of [
      [294, 3, 110, 58],
      [135, 78, 82, 92],
    ] as const) {
      const w = simulate(planWorld(seed));
      const g = growGrammar(w);
      expect(speechBefore(w, place, step - 1, step)).toBe(from);
      const { forms } = snapshotAt(w.chronicles[place]!, step)!;
      forms.forEach((form, slot) => {
        const made = lineage(form).filter((f) => f.how !== How.Law).pop()!.step;
        const old = snapshotAt(w.chronicles[speechBefore(w, place, made, step)]!, made)!.forms[slot]!;
        expect(carry(w, g, place, old.word, made, step).key, `${seed} ${SLOTS[slot]!.gloss}`).toBe(form.word.key);
      });
    }
  });

  it('gives one ending many shapes, as sounds change around it', () => {
    let varied = 0;
    for (const { w, g } of worlds) {
      w.chronicles.forEach((c, v) => {
        const m = grammarAt(g, v, STEPS).the;
        if (m?.stage !== Stage.Ending || !m.after) return;
        const { forms } = snapshotAt(c, STEPS)!;
        const ends = new Set<string>();
        for (const id of ['river', 'moon', 'wolf', 'night', 'house', 'stone', 'tree', 'dog']) {
          const slot = slotOf(id);
          const { word } = dress(w, g, v, STEPS, slot, ['the']);
          const bare = forms[slot]!.word;
          let same = 0;
          while (same < bare.s.length && bare.s[same] === word.s[same]) same++;
          ends.add(word.s.slice(same).join());
        }
        if (ends.size > 1) varied++;
      });
    }
    expect(varied).toBeGreaterThan(10);
  });

  it('leaves words alone where nothing has stuck to them', () => {
    for (const { w, g } of worlds) {
      for (let v = 0; v < w.chronicles.length; v += 6) {
        const slot = slotOf('river');
        const d = dress(w, g, v, STEPS, slot, []);
        expect(d).toEqual({ word: snapshotAt(w.chronicles[v]!, STEPS)!.forms[slot]!.word, before: [], after: [] });
      }
    }
  });

  it('wears small words down and joins them on without moving the stress', () => {
    expect(toIpa(worn(parse('ˈrorə')))).toBe('ro');
    expect(toIpa(worn(parse('ˈiste')))).toBe('is');
    expect(worn(parse('ˈiste')).stress).toBe(-1);
    expect(toIpa(prefixed(worn(parse('ˈla')), parse('ˈpata')))).toBe('laˈpata');
    // Like French l’eau.
    expect(toIpa(prefixed(worn(parse('ˈla')), parse('ˈota')))).toBe('ˈlota');
    expect(standsAfter('in', { order: 'SOV', adjFirst: true })).toBe(true);
    expect(standsAfter('in', { order: 'SVO', adjFirst: true })).toBe(false);
  });

  it('is the same every time, and grows in changed land too', () => {
    const { w, g } = worlds[0]!;
    const words = (x: Grammar) => x.pages.map((p) => p.map((q) => [q.step, PIECES.map((k) => q.marks[k]?.word.key ?? 0)]));
    expect(words(growGrammar(w))).toEqual(words(g));
    const cut = simulate(withEdits(planWorld(77), decodeEdits('s40_500.10_500.990')));
    expect(growGrammar(cut).pages.length).toBe(cut.chronicles.length);
  });
});

describe('the tale', () => {
  it('can be told in every village in every century, in words that sound', () => {
    for (const { w, g } of worlds) {
      w.chronicles.forEach((c, v) => {
        for (let step = c.founded; step <= STEPS; step += 16) {
          for (const line of TALE) {
            const said = say(w, g, v, step, line);
            for (const x of said) expect(x.word.s.length, `${v} ${step} ${x.gloss}`).toBeGreaterThan(0);
            const text = said.map((x) => x.gloss).join(' ').split(/[ -]/);
            for (const slot of [line.subject, line.verb, line.object, line.adjective, line.place, line.placeAdjective]) {
              if (slot !== undefined) expect(text).toContain(SLOTS[slot]!.gloss.replace(/ \(.*/, ''));
            }
            if (line.not) expect(text).toContain('not');
            if (line.place !== undefined) expect(text).toContain('in');
          }
        }
      });
    }
  });

  it('says other things too, with or without a grammar', () => {
    const { w, g } = worlds[0]!;
    w.chronicles.forEach((_, v) => {
      const p = makePhrase(v);
      const bare = say(w, null, v, STEPS, p);
      const all = [p.subject, p.verb, p.object, p.adjective, p.place, p.placeAdjective];
      const small = [...(p.not ? ['not'] : []), ...(p.place === undefined ? [] : ['in'])].map(slotOf);
      const wanted = [...all.filter((s) => s !== undefined), ...small];
      expect(bare.map((x) => x.slot!).sort((a, b) => a - b)).toEqual(wanted.sort((a, b) => a - b));
      expect(say(w, g, v, STEPS, p).length).toBeGreaterThan(1);
      expect(p.english).toMatch(/^The .*\.$/);
    });
  });
});

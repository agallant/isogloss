import { describe, expect, it } from 'vitest';
import { decodeEdits, withEdits } from '../src/core/edits.ts';
import { growGrammar, grammarAt } from '../src/core/grammar.ts';
import { STEPS, STEP_YEARS, type World, formAt, planWorld, simulate, snapshotAt } from '../src/core/history.ts';
import { SLOTS } from '../src/core/concepts.ts';
import { type Part, tellStory } from '../src/core/story.ts';
import { growWriting } from '../src/core/writing.ts';

const tell = (seed: number, edits = '') => {
  const w = simulate(withEdits(planWorld(seed), decodeEdits(edits)));
  const [g, l] = [growGrammar(w), growWriting(w)];
  return { w, g, l, parts: tellStory(w, g, l) };
};

function check(w: World, parts: Part[]) {
  expect(parts[0]!.id).toBe('landing');
  expect(parts[parts.length - 1]!.id).toBe('today');
  expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
  parts.forEach((p, i) => {
    if (i) expect(p.step).toBeGreaterThanOrEqual(parts[i - 1]!.step);
    expect(p.step).toBeLessThanOrEqual(STEPS);
    expect(p.places.length).toBeGreaterThan(0);
    for (const v of p.places) expect(w.chronicles[v]!.founded, p.id).toBeLessThanOrEqual(p.step);
    for (const b of p.text.flat()) {
      if (typeof b === 'string') expect(b).not.toMatch(/undefined|NaN|\(/);
      else if ('word' in b) expect(b.word.s.length, p.id).toBeGreaterThan(0);
      // Villages are named as they were then, so they must have been there.
      else expect(snapshotAt(w.chronicles[b.village]!, p.step), p.id).not.toBeNull();
    }
  });
}

describe('the story', () => {
  it('finds something to tell in every world, and only what happened there', () => {
    for (const seed of [77, 900, 9]) {
      const { w, g, l, parts } = tell(seed);
      check(w, parts);
      expect(parts.length).toBeGreaterThanOrEqual(8);
      for (const p of parts) {
        const { view } = p;
        if (view.kind === 'wave') expect(w.waves.some((x) => x.id === view.id && x.law)).toBe(true);
        if (view.kind === 'writing') expect(l.scripts[view.script]!.letters[view.letter]).toBeDefined();
        if (view.kind === 'grammar') {
          // The village said to have begun it had it then, made from the word it is said to be.
          const [when, who, , what] = p.text[0]!;
          if (typeof when !== 'string' || typeof who !== 'object' || !('village' in who)) throw new Error('no beginning');
          const mark = grammarAt(g, who.village, Number(/\d+/.exec(when)![0]) / STEP_YEARS)[view.piece];
          expect(what).toEqual({ word: mark?.word, place: who.village });
        }
        if (p.id === 'cousins' && view.kind === 'word') {
          const [a, b] = p.places.map((v) => formAt(w, v, view.slot, STEPS)!);
          expect(a!.ety).toBe(b!.ety);
          expect(a!.word.key).not.toBe(b!.word.key);
        }
        if (p.id === 'irregular' && view.kind === 'word') expect(SLOTS[view.slot]!.form).toBe('plural');
      }
    }
  });

  it('can be told of land that was changed', () => {
    const { w, parts } = tell(77, 's40_500.10_500.990');
    check(w, parts);
  });
});

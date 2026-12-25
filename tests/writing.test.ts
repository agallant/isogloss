import { beforeAll, describe, expect, it } from 'vitest';
import { SLOTS } from '../src/core/concepts.ts';
import { STEPS, type World, planWorld, simulate, snapshotAt } from '../src/core/history.ts';
import { isV, parse, plain } from '../src/core/phon.ts';
import { PICTURES } from '../src/core/pictures.ts';
import {
  LEGIBLE,
  type Literacy,
  type Script,
  chosen,
  glyphHistory,
  growWriting,
  inscribe,
  oddSpellings,
  pageAt,
  shapeDistance,
  spell,
  transliterate,
} from '../src/core/writing.ts';

let worlds: { w: World; l: Literacy }[];
beforeAll(() => {
  worlds = [1, 77, 4242].map((s) => {
    const w = simulate(planWorld(s));
    return { w, l: growWriting(w) };
  });
});

describe('writing', () => {
  it('is invented in every world and learned by most villages from ones they know', () => {
    for (const { w, l } of worlds) {
      expect(l.scripts.length).toBeGreaterThan(0);
      const literate = l.scribes.filter(Boolean).length;
      expect(literate).toBeGreaterThan(w.chronicles.length * 0.4);
      l.scribes.forEach((s, v) => {
        if (!s) return;
        if (s.from < 0) expect(l.scripts.some((x) => x.place === v)).toBe(true);
        else {
          expect(w.contacts[v]!.some((c) => c.to === s.from)).toBe(true);
          expect(l.scribes[s.from]!.pages[0]!.step).toBeLessThanOrEqual(s.pages[0]!.step);
        }
      });
    }
  });

  it('names letters by the first sound of what they picture, in the inventors’ language', () => {
    let named = 0;
    for (const { w, l } of worlds) {
      for (const script of l.scripts) {
        const { forms } = snapshotAt(w.chronicles[script.place]!, script.step)!;
        const right = script.letters.filter((x) => {
          if (!x.drawn) return false;
          expect(PICTURES.has(x.drawn)).toBe(true);
          return plain(forms[SLOTS.findIndex((s) => s.gloss.startsWith(x.drawn!))]!.word.s[0]!) === x.sound;
        });
        named += right.length;
        expect(right.length).toBeGreaterThan(4);
      }
    }
    expect(named).toBeGreaterThan(20);
  });

  it('gives p a letter like any other sound, not the sign for no sound', () => {
    const p = parse('p').s[0]!;
    for (const { l } of worlds) {
      for (const script of l.scripts) {
        const i = script.letters.findIndex((x) => x.sound === p);
        if (i >= 0) expect(transliterate(script, { letters: spell(script, parse('pa')), step: 0, heard: parse('pa') })).toMatch(/^p/);
        expect(script.letters.filter((x) => x.sound < 0).length).toBe(script.kind === 'alphabet' ? 0 : 1);
      }
    }
  });

  it('starts out spelling every word as it sounds', () => {
    for (const { l } of worlds) {
      l.scribes.forEach((s) => {
        const page = s?.pages[0];
        if (!page) return;
        const script = l.scripts[page.script]!;
        for (const x of page.spelled) expect(x.letters).toEqual(spell(script, x.heard));
      });
    }
  });

  it('keeps old spellings when sounds change, so that some letters fall silent', () => {
    let odd = 0;
    for (const { w, l } of worlds) {
      w.chronicles.forEach((c, v) => {
        const page = pageAt(l, v, STEPS);
        if (!page) return;
        const { forms } = snapshotAt(c, STEPS)!;
        odd += oddSpellings(l.scripts[page.script]!, page, forms).length;
        page.spelled.forEach((x, slot) => {
          // A fossil is a real older pronunciation of the same word, never made up.
          let f: (typeof forms)[number] | null = forms[slot]!;
          while (f && f.word.key !== x.heard.key) f = f.prev;
          expect(f, `${v}/${slot}`).not.toBeNull();
        });
      });
    }
    expect(odd).toBeGreaterThan(100);
  });

  it('keeps every letter different enough to read', () => {
    for (const { w, l } of worlds) {
      w.chronicles.forEach((_, v) => {
        const page = pageAt(l, v, STEPS);
        if (!page || v % 5) return;
        const { letters } = l.scripts[page.script]!;
        page.glyphs.forEach((g, i) => {
          for (let k = 0; k < i; k++) {
            if (letters[i]!.mark || letters[k]!.mark) continue;
            expect(shapeDistance(g.strokes, page.glyphs[k]!.strokes)).toBeGreaterThan(LEGIBLE);
          }
        });
      });
    }
  });

  it('remembers how each letter got its shape, back to the first drawing', () => {
    for (const { l } of worlds) {
      let worn = 0;
      l.scribes.forEach((s) => {
        for (const g of s?.pages.at(-1)?.glyphs ?? []) {
          const line = glyphHistory(g);
          expect(line[0]!.change).toBe('drawn');
          if (line.length > 1) worn++;
          for (let i = 1; i < line.length; i++) expect(line[i]!.step).toBeGreaterThanOrEqual(line[i - 1]!.step);
        }
      });
      expect(worn).toBeGreaterThan(0);
    }
  });

  it('can set and read out any word', () => {
    for (const { l } of worlds) {
      for (const s of l.scribes) {
        const page = s?.pages.at(-1);
        if (!page) continue;
        const script = l.scripts[page.script]!;
        for (const x of page.spelled.slice(0, 40)) {
          const { paths, width, height } = inscribe(script, page, x.letters);
          expect(paths.length).toBeGreaterThan(0);
          expect(paths.join('')).not.toContain('NaN');
          expect(width * height).toBeGreaterThan(0);
          const text = transliterate(script, x);
          expect(text).not.toContain('?');
          if (script.kind !== 'abjad' && x.heard.s.some(isV)) expect(text).toMatch(/[a-zäöüï]/);
        }
      }
    }
  });

  it('shows the letters of the village asked about, and never a script from the future', () => {
    const { l } = worlds.find((x) => x.l.scripts.length > 1)!;
    const [first, second] = l.scripts as [Script, Script];
    const place = l.scribes.findIndex((s) => s?.pages[0]!.script === second.id);
    const since = l.scribes[place]!.pages[0]!.step;
    const letter = first.letters.length - 1;
    const want = { script: first.id, letter, place };
    expect(chosen(l, want, since - 1)).toEqual({ script: first, letter });
    // Once they learn to write, it's their script, where the old letter means nothing.
    expect(chosen(l, want, since).script).toBe(second);
    expect(chosen(l, want, since).letter).toBe(chosen(l, { script: second.id }, STEPS).letter);
    expect(chosen(l, { script: second.id }, second.step - 1).script).toBe(first);
  });
});

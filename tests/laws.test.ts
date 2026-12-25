import { describe, expect, it } from 'vitest';
import { LAW, LAWS } from '../src/core/laws.ts';
import { exists, isV, parse, syllables, toIpa } from '../src/core/phon.ts';
import { Rng } from '../src/core/rng.ts';

const run = (id: string, ipa: string) => toIpa(LAW.get(id)!.run(parse(ipa)));

describe('sound laws', () => {
  it('has at least 45, with distinct ids', () => {
    expect(LAWS.length).toBeGreaterThanOrEqual(45);
    expect(new Set(LAWS.map((l) => l.id)).size).toBe(LAWS.length);
  });

  it.each(LAWS.map((l) => [l.id, ...l.demo] as const))('%s: %s → %s', (id, from, to) => {
    expect(toIpa(LAW.get(id)!.run(parse(from)))).toBe(toIpa(parse(to)));
    expect(to).not.toBe(from);
  });

  it('applies to every matching sound at once', () => {
    expect(run('voice-vv', 'ˈtapikuta')).toBe(toIpa(parse('ˈtabiɡuda')));
    expect(run('great-shift', 'ˈtiːm')).toBe(toIpa(parse('ˈtajm')));
    expect(run('great-shift', 'ˈmuːs')).toBe(toIpa(parse('ˈmaws')));
  });

  it('respects its environment', () => {
    expect(run('voice-vv', 'ˈtata')).toBe(toIpa(parse('ˈtada')));
    expect(run('voice-vv', 'ˈtatta')).toBe(toIpa(parse('ˈtatta')));
    expect(run('grimm', 'ˈstano')).toBe(toIpa(parse('ˈstano')));
    expect(run('velar-palatal', 'ˈkanto')).toBe(toIpa(parse('ˈkanto')));
  });

  it('knows the end of a syllable from its middle, even after another consonant', () => {
    expect(run('glottal-coda', 'ˈkant')).toBe(toIpa(parse('ˈkanʔ')));
    expect(run('l-vocal', 'ˈkarl')).toBe(toIpa(parse('ˈkarw')));
    expect(run('glottal-coda', 'ˈkatl')).toBe(toIpa(parse('ˈkaʔl')));
    expect(run('glottal-coda', 'ˈkatla')).toBe(toIpa(parse('ˈkatla')));
    expect(run('l-vocal', 'ˈplata')).toBe(toIpa(parse('ˈplata')));
  });

  it('agrees with the syllable splitter about which sounds close a syllable', () => {
    const [t, glottal] = parse('ˈtʔa').s;
    const sounds = ['t', 'l', 'n', 'a'];
    const tails = sounds.flatMap((a) => sounds.flatMap((b) => sounds.map((c) => a + b + c)));
    for (const tail of tails.filter((x) => !/(.)\1/.test(`a${x}`))) {
      const word = parse(`ˈka${tail}`);
      const starts = syllables(word);
      const closes = (i: number) => word.s.slice(starts.filter((at) => at <= i).at(-1), i).some(isV);
      const expected = word.s.map((x, i) => (x === t && closes(i) ? glottal : x));
      expect([tail, ...LAW.get('glottal-coda')!.run(word).s]).toEqual([tail, ...expected]);
    }
  });

  it('swallows a y only where the consonant softens', () => {
    expect(run('velar-palatal', 'ˈkja')).toBe(toIpa(parse('ˈtʃa')));
    expect(run('velar-palatal', 'ˈkʷja')).toBe(toIpa(parse('ˈkʷja')));
  });

  it('doubles a breathy stop whole', () => {
    expect(run('geminate', 'ˈaktʰa')).toBe(toIpa(parse('ˈatʰːa')));
  });

  it('keeps umlaut to vowels that see an i', () => {
    expect(run('umlaut', 'ˈmuːsi')).toBe(toIpa(parse('ˈmyːsi')));
    expect(run('umlaut', 'ˈmuːs')).toBe(toIpa(parse('ˈmuːs')));
  });

  // Whatever order laws come in, words must stay words.
  it('never destroys a word or invents a sound that can’t be written', () => {
    const rng = new Rng(11);
    const cs = 'p b t d k ɡ s z m n r l j w h f q kʷ tʰ x tʃ ŋ'.split(' ');
    const vs = 'a e i o u aː iː uː eː oː ə'.split(' ');
    for (let n = 0; n < 1500; n++) {
      let ipa = '';
      const parts = 1 + rng.int(3);
      for (let k = 0; k < parts; k++) {
        ipa += (rng.bool(0.85) ? rng.pick(cs) : '') + rng.pick(vs) + (rng.bool(0.35) ? rng.pick(cs) : '');
      }
      let w = parse(ipa);
      for (let k = 0; k < 40; k++) {
        const law = rng.pick(LAWS);
        const before = w;
        w = law.run(w);
        const trail = `${toIpa(before)} –${law.id}→ ${toIpa(w)}`;
        expect(w.s.every(exists), trail).toBe(true);
        expect(w.stress >= 0 && isV(w.s[w.stress]!), trail).toBe(true);
      }
    }
  });
});

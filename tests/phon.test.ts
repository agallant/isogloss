import { describe, expect, it } from 'vitest';
import {
  align,
  capitalised,
  parse,
  segDistance,
  seg,
  syllables,
  toIpa,
  toRoman,
  wordDistance,
} from '../src/core/phon.ts';

describe('phonology', () => {
  it('reads and writes IPA', () => {
    for (const ipa of ['ˈpater', 'kaˈpitan', 'ˈtʃaːm', 'ˈkʷõt', 'pʰá', 'ɲà', 'ˈnotːe', 'esˈkutu', 'ça']) {
      expect(toIpa(parse(ipa))).toBe(toIpa(parse(toIpa(parse(ipa)))));
    }
    expect(toIpa(parse('paˈter'))).toBe('paˈter');
    expect(toIpa(parse('notte'))).toBe('ˈnotːe');
    expect(() => parse('p5')).toThrow();
  });

  it('spells for everyday readers', () => {
    expect(toRoman(parse('ˈʃaŋo'))).toBe('shango');
    expect(toRoman(parse('ˈtʃaːk'))).toBe('chāk');
    expect(toRoman(parse('ˈnotte'))).toBe('notte');
    expect(capitalised(parse('ʔaru'))).toBe('’Aru');
  });

  it('gives different words different keys', () => {
    expect(parse('paˈta').key).not.toBe(parse('ˈpata').key);
    expect(parse('pata').key).toBe(parse('ˈpata').key);
  });

  it('refuses marks that belong to the other class of sound', () => {
    for (const bad of ['aʰ', 'aʷ', 'ñ', 'ń']) expect(() => parse(bad)).toThrow('Misplaced mark');
    expect(toIpa(parse('ãː'))).toBe(toIpa(parse('ãː')));
  });

  it('spells out breath along with rounding, and leaves nothing extra', () => {
    expect(toRoman(parse('kʷʰa'))).toBe('khwa');
    expect(toRoman(parse('kʷa'))).toBe('kwa');
    expect(capitalised(parse('ʔː'))).toBe(toRoman(parse('ʔː')));
  });

  it('splits syllables', () => {
    const w = parse('ˈkapitan');
    expect(syllables(w)).toEqual([0, 2, 4]);
    expect(syllables(parse('ˈpetra'))).toEqual([0, 2]);
    expect(syllables(parse('ˈalba'))).toEqual([0, 2]);
  });

  it('judges likeness the way ears do', () => {
    const d = (a: string, b: string) => segDistance(seg(a), seg(b));
    expect(d('p', 'p')).toBe(0);
    expect(d('p', 'b')).toBeLessThan(d('p', 'k'));
    expect(d('p', 'f')).toBeLessThan(d('p', 'x'));
    expect(d('i', 'e')).toBeLessThan(d('i', 'a'));
    expect(d('i', 'j')).toBeLessThan(d('i', 'k'));
    expect(d('m', 'a')).toBe(1);
    expect(wordDistance(parse('ˈpater'), parse('ˈfaθer'))).toBeLessThan(
      wordDistance(parse('ˈpater'), parse('ˈkuni')),
    );
  });

  it('aligns words sound by sound', () => {
    const { pairs } = align(parse('ˈmuru'), parse('ˈmur'));
    expect(pairs).toHaveLength(4);
    expect(pairs[3]![1]).toBeNull();
  });
});

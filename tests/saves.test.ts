import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} });
const { dayOf, parseSaved, streak } = await import('../src/ui/saves.ts');

describe('saved progress', () => {
  it('survives a round trip', () => {
    const s = parseSaved('{"version":1,"days":{"2026-12-24":[3,null,1]}}');
    expect(parseSaved(JSON.stringify(s))).toEqual(s);
    expect(s.days['2026-12-24']).toEqual([3, null, 1]);
  });

  it('shrugs off damaged data', () => {
    for (const bad of [null, '', '{', '7', 'null', '{"days":4}', '{"days":{"x":[1],"2026-01-01":"no"}}']) {
      expect(parseSaved(bad).days).toEqual({});
    }
    expect(parseSaved('{"days":{"2026-01-01":[9,"2",2]}}').days['2026-01-01']).toEqual([null, null, 2]);
  });

  it('counts days in a row, forgiving today until it is over', () => {
    const days = { '2026-12-22': [1, 2, 3], '2026-12-23': [0, 0, 1], '2026-12-20': [3, 3, 3] };
    expect(streak(days, new Date(2026, 11, 24))).toBe(2);
    expect(streak({ ...days, '2026-12-24': [1, 1, 1] }, new Date(2026, 11, 24))).toBe(3);
    expect(streak(days, new Date(2026, 11, 26))).toBe(0);
    expect(streak({ '2026-12-23': [1, null, 1] }, new Date(2026, 11, 24))).toBe(0);
    expect(dayOf(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
});

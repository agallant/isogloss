import { describe, expect, it, vi } from 'vitest';

let stored: string | null = null;
let notebook: string | null = null;
let full = false;
vi.stubGlobal('localStorage', {
  getItem: (key: string) => (key === 'isogloss' ? stored : notebook),
  setItem: (key: string, text: string) => {
    if (full) throw new Error('full');
    if (key === 'isogloss') stored = text;
    else notebook = text;
  },
});
let tell: (e: { key: string | null; newValue: string | null }) => void = () => {};
vi.stubGlobal('addEventListener', (_: string, hear: typeof tell) => (tell = hear));
const { dayOf, keep, merge, parseCopy, parseSaved, saved, streak, unsaved } = await import('../src/ui/saves.ts');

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

  it('adds to what another tab has just saved', () => {
    stored = null;
    const done = (at: number, stars: number) =>
      keep((s) => ({
        ...s,
        days: { '2026-12-24': (s.days['2026-12-24'] ?? [null, null, null]).map((x, i) => (i === at ? (x ?? stars) : x)) },
      }));
    done(0, 3);
    // Another tab finishes the second puzzle, and this one hasn’t been told yet.
    stored = '{"version":1,"days":{"2026-12-24":[3,1,null]}}';
    done(2, 2);
    done(1, 3);
    expect(parseSaved(stored).days['2026-12-24']).toEqual([3, 1, 2]);
    expect(saved.value.days['2026-12-24']).toEqual([3, 1, 2]);
  });

  it('remembers for now what it can’t store', () => {
    stored = null;
    full = true;
    keep((s) => ({ ...s, days: { ...s.days, '2026-12-25': [1, null, null] } }));
    keep((s) => ({ ...s, days: { ...s.days, '2026-12-26': [2, null, null] } }));
    expect(Object.keys(saved.value.days)).toEqual(expect.arrayContaining(['2026-12-25', '2026-12-26']));
    // Meanwhile another tab makes room and saves something of its own.
    stored = '{"version":1,"days":{"2026-12-24":[3,1,2]}}';
    full = false;
    keep((s) => ({ ...s, days: { ...s.days, '2026-12-27': [3, null, null] } }));
    expect(parseSaved(stored).days).toEqual({
      '2026-12-24': [3, 1, 2],
      '2026-12-25': [1, null, null],
      '2026-12-26': [2, null, null],
      '2026-12-27': [3, null, null],
    });
  });

  it('forgets what was cleared elsewhere', () => {
    stored = null;
    keep((s) => ({ ...s, days: { ...s.days, '2026-12-28': [1, null, null] } }));
    stored = null;
    keep((s) => ({ ...s, days: { ...s.days, '2026-12-29': [2, null, null] } }));
    expect(Object.keys(parseSaved(stored).days)).toEqual(['2026-12-29']);
  });

  it('forgets what it still owed when everything is cleared, but not when told of a save', () => {
    const finish = (day: string) => keep((s) => ({ ...s, days: { ...s.days, [day]: [1, null, null] } }));
    const days = () => Object.keys(saved.value.days).sort();
    for (const key of ['isogloss', null]) {
      stored = null;
      tell({ key, newValue: null });
      expect(days()).toEqual([]);
      full = true;
      finish('2026-12-28');
      expect(unsaved.value).toBe(true);
      full = false;
      // Another tab saves something: what is owed still counts.
      stored = '{"version":1,"days":{"2026-12-24":[3,1,2]}}';
      tell({ key: 'isogloss', newValue: stored });
      expect(days()).toEqual(['2026-12-24', '2026-12-28']);
      tell({ key: 'other', newValue: null });
      expect(days()).toEqual(['2026-12-24', '2026-12-28']);
      stored = null;
      tell({ key, newValue: null });
      expect(days()).toEqual([]);
      expect(unsaved.value).toBe(false);
      finish('2026-12-29');
      expect(Object.keys(parseSaved(stored).days)).toEqual(['2026-12-29']);
    }
  });

  it('keeps the notebook when an older version of the app stores its results', () => {
    const kept = { link: '#w=5', title: 'Five', note: 'Hills' };
    keep((s) => ({ ...s, worlds: [kept], ipa: true }));
    // It knows only the days, and writes nothing else back.
    stored = JSON.stringify({ version: 1, days: { '2026-12-25': [2, 2, 2] } });
    tell({ key: 'isogloss', newValue: stored });
    expect(saved.value).toMatchObject({ worlds: [kept], ipa: true, days: { '2026-12-25': [2, 2, 2] } });
    keep((s) => ({ ...s, last: '#w=5' }));
    expect(parseSaved(stored).days).toEqual({ '2026-12-25': [2, 2, 2] });
    expect(parseSaved(notebook)).toMatchObject({ worlds: [kept], last: '#w=5', ipa: true });
  });

  it('keeps worlds and notes, and only links that belong to the app', () => {
    const s = parseSaved(
      JSON.stringify({
        worlds: [
          { link: '#w=42&e=r40_1.2_3.4', title: 'Mine', note: 'Look at the plurals' },
          { link: 'javascript:alert(1)', title: 'No' },
          { link: '#w=42&e=r40_1.2_3.4', title: 'Twice' },
          7,
        ],
        last: 'https://example.com',
        ipa: true,
      }),
    );
    expect(s.worlds).toEqual([{ link: '#w=42&e=r40_1.2_3.4', title: 'Mine', note: 'Look at the plurals' }]);
    expect(s.last).toBe('');
    expect(s.ipa).toBe(true);
    expect(parseSaved(JSON.stringify(s))).toEqual(s);
  });

  it('knows a world however its link is written, and keeps every note on it', () => {
    const [a, b] = ['x'.repeat(150_000), 'y'.repeat(150_000)];
    const s = parseSaved(
      JSON.stringify({
        worlds: [
          { link: '#w=000042&y=500&e=s90_1.2_3.4-r40_5.6_7.8', title: 'One', note: a },
          { link: '#w=42&e=r40_5.6_7.8-s90_1.2_3.4', title: 'Same', note: b },
          { link: '#w=0', title: 'None' },
          { link: '#w=7x', title: 'None' },
          { link: '#w=1000000', title: 'None' },
          { link: '#w=1.5', title: 'None' },
        ],
        last: '#w=42&y=500',
      }),
    );
    expect(s.worlds).toEqual([{ link: '#w=42&e=r40_5.6_7.8-s90_1.2_3.4', title: 'One', note: `${a}\n${b}` }]);
    expect(s.last).toBe('#w=42&y=500');
    expect(parseSaved(JSON.stringify(s))).toEqual(s);
  });

  it('loads a copy without losing what is here', () => {
    const world = (link: string, note: string) => ({ link, title: link, note });
    const mine = { ...parseSaved(null), days: { '2026-12-24': [1, null, null] }, worlds: [world('#w=1', 'a'), world('#w=2', '')] };
    const other = { ...parseSaved(null), days: { '2026-12-24': [3, 2, null], '2026-12-01': [0, 0, 0] }, worlds: [world('#w=1', 'b'), world('#w=3', 'c')] };
    const both = merge(mine, other);
    expect(both.days).toEqual({ '2026-12-24': [1, 2, null], '2026-12-01': [0, 0, 0] });
    expect(both.worlds.map((x) => [x.link, x.note])).toEqual([['#w=1', 'a\nb'], ['#w=2', ''], ['#w=3', 'c']]);
    // Loading the same copy twice changes nothing more.
    expect(merge(both, other)).toEqual(both);
    // Neither does a copy of the same notes from before or after more was written.
    const longer = { ...both, worlds: [world('#w=1', 'a\nb, and more')] };
    expect(merge(both, longer).worlds[0]!.note).toBe('a\nb, and more');
    expect(merge(longer, both).worlds[0]!.note).toBe('a\nb, and more');
    // Two that went on from the same beginning keep it once, and what each repeats on purpose.
    const [here, there] = ['Hills\nold\nold', 'Hills\nnew\nnew'].map((note) => ({ ...mine, worlds: [world('#w=1', note)] }));
    const one = merge(here!, there!);
    expect(one.worlds[0]!.note).toBe('Hills\nold\nold\nnew\nnew');
    expect(merge(one, there!)).toEqual(one);
    expect(merge(one, here!)).toEqual(one);
  });

  it('keeps long joined notes whole, and refuses files that are something else', () => {
    const s = { ...parseSaved(null), worlds: [{ link: '#w=1', title: 'Long', note: 'x'.repeat(12_000) }] };
    expect(parseCopy(JSON.stringify(s))).toEqual(s);
    for (const bad of ['', '{"version"', '{"version":"1.0.0","name":"left-pad"}', '{"version":1}', '[1]', 'null']) {
      expect(parseCopy(bad)).toBe(null);
    }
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

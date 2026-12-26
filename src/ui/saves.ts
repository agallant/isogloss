import { signal } from '@preact/signals';

/** What stays on this device between visits. Nothing here ever leaves it unless exported. */
export interface Saved {
  version: 1;
  /** Stars for each day’s three puzzles; null for those not finished. */
  days: Record<string, (number | null)[]>;
  /** Worlds worth coming back to, newest first. */
  worlds: Kept[];
  /** Where the app was left. */
  last: string;
  /** Show words in the phonetic alphabet. */
  ipa: boolean;
}

export interface Kept {
  link: string;
  title: string;
  note: string;
}

const KEY = 'isogloss';
/** Long enough never to matter, even after joining the notes of several copies. */
export const MAX_NOTE = 100_000;
/** A link within the app, and nothing else. */
const LINK = /^#w=\d{1,6}[\w=&.-]*$/;
const empty = (): Saved => ({ version: 1, days: {}, worlds: [], last: '', ipa: false });

/** Reads saved data from text, dropping whatever isn’t what it should be. */
export function parseSaved(text: string | null): Saved {
  const out = empty();
  let raw: unknown;
  try {
    raw = JSON.parse(text ?? '');
  } catch {
    return out;
  }
  if (typeof raw !== 'object' || raw === null) return out;
  const { days, worlds, last, ipa } = raw as Record<string, unknown>;
  if (typeof last === 'string' && LINK.test(last)) out.last = last;
  out.ipa = ipa === true;
  const seen = new Set<string>();
  for (const x of Array.isArray(worlds) ? (worlds as unknown[]) : []) {
    if (typeof x !== 'object' || x === null) continue;
    const { link, title, note } = x as Record<string, unknown>;
    if (typeof link !== 'string' || !LINK.test(link) || seen.has(link)) continue;
    seen.add(link);
    out.worlds.push({
      link,
      title: typeof title === 'string' ? title.slice(0, 100) : link,
      note: typeof note === 'string' ? note.slice(0, MAX_NOTE) : '',
    });
  }
  if (typeof days === 'object' && days !== null) {
    for (const [day, stars] of Object.entries(days)) {
      if (!/^\d{4}-\d\d-\d\d$/.test(day) || !Array.isArray(stars)) continue;
      out.days[day] = [0, 1, 2].map((i) => {
        const s: unknown = stars[i];
        return s === 0 || s === 1 || s === 2 || s === 3 ? s : null;
      });
    }
  }
  return out;
}

/** Reads a copy saved to a file; null if it is something else. */
export function parseCopy(text: string): Saved | null {
  try {
    const raw = JSON.parse(text) as Partial<Saved> | null;
    return raw?.version === 1 && Array.isArray(raw.worlds) ? parseSaved(text) : null;
  } catch {
    return null;
  }
}

/** Adds what another copy knows, without losing anything that is here. */
export function merge(mine: Saved, other: Saved): Saved {
  const days = { ...other.days };
  for (const [day, stars] of Object.entries(mine.days)) {
    days[day] = stars.map((s, i) => s ?? other.days[day]?.[i] ?? null);
  }
  const worlds = mine.worlds.map((x) => {
    const twin = other.worlds.find((o) => o.link === x.link);
    if (!twin?.note || x.note.includes(twin.note)) return x;
    // One of the two may just be the other, written further.
    return { ...x, note: x.note && !twin.note.includes(x.note) ? `${x.note}\n${twin.note}` : twin.note };
  });
  const more = other.worlds.filter((o) => !mine.worlds.some((x) => x.link === o.link));
  return { ...mine, days, worlds: [...worlds, ...more] };
}

function load(): Saved {
  try {
    return parseSaved(localStorage.getItem(KEY));
  } catch {
    return empty(); // Storage can be switched off altogether.
  }
}

export const saved = signal<Saved>(load());

type Change = (now: Saved) => Saved;
/** What was last seen in storage. */
let stored = saved.peek();
/** Changes that couldn’t be stored yet, to be made again to whatever is there by then. */
let owed: Change[] = [];

/** Everything known now: what is stored, which another tab may just have changed, and what is owed. */
function latest(): Saved {
  try {
    // Nothing there means it was cleared, so it must not come back from memory.
    stored = parseSaved(localStorage.getItem(KEY));
  } catch {
    // Then what was last seen will have to do.
  }
  return owed.reduce((now, change) => change(now), stored);
}

/** Changes what is kept. The change may be made more than once, so it must not add the same thing twice. */
export function keep(change: Change): void {
  owed.push(change);
  const next = latest();
  saved.value = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    stored = next;
    owed = [];
  } catch {
    // The game goes on; it just won’t be remembered.
  }
}

globalThis.addEventListener?.('storage', (e) => {
  // The key is null when everything was cleared at once.
  if (e.key !== KEY && e.key !== null) return;
  // Whoever clears their progress means what couldn’t be stored as well.
  if (e.newValue === null) owed = [];
  saved.value = latest();
});

// ── Days ─────────────────────────────────────────────────────────────────────────────────────

export function dayOf(d: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** Days in a row, up to today or yesterday, on which all three puzzles were finished. */
export function streak(days: Saved['days'], today: Date): number {
  const done = (d: Date) => days[dayOf(d)]?.every((s) => s !== null) ?? false;
  const at = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 12);
  if (!done(at)) at.setDate(at.getDate() - 1);
  let n = 0;
  while (done(at)) {
    n++;
    at.setDate(at.getDate() - 1);
  }
  return n;
}

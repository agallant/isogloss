import { signal } from '@preact/signals';
import { MAX_SEED, decodeEdits, worldId } from '../core/edits.ts';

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

/**
 * Where it is kept. The first version of the app knows only puzzle results and writes them back
 * without anything else it finds, so whatever came later has a place of its own.
 */
const KEYS = { results: 'isogloss', notebook: 'isogloss-notebook' };
/** A link within the app, and nothing else. */
const LINK = /^#w=\d{1,6}[\w=&.-]*$/;
/** The link to a world written the one way the app writes it, without where to look in it; null if it names none. */
function plainLink(link: unknown): string | null {
  if (typeof link !== 'string' || !LINK.test(link)) return null;
  const q = new URLSearchParams(link.slice(1));
  const seed = Number(q.get('w'));
  return Number.isInteger(seed) && seed > 0 && seed <= MAX_SEED ? worldId(seed, decodeEdits(q.get('e') ?? '')) : null;
}
/** Two notes about one world as one, without repeating what one copied from the other. */
function joined(a: string, b: string): string {
  if (a.includes(b)) return a;
  if (b.includes(a)) return b;
  // Both may go on from the same beginning.
  const [mine, theirs] = [a.split('\n'), b.split('\n')];
  let same = 0;
  while (mine[same] === theirs[same]) same++;
  const more = theirs.slice(same).join('\n');
  // Joining them once more must add nothing.
  return `\n${mine.slice(same).join('\n')}\n`.includes(`\n${more}\n`) ? a : `${a}\n${more}`;
}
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
  const seen = new Map<string, Kept>();
  for (const x of Array.isArray(worlds) ? (worlds as unknown[]) : []) {
    if (typeof x !== 'object' || x === null) continue;
    const { link: written, title, note: noted } = x as Record<string, unknown>;
    const link = plainLink(written);
    if (link === null) continue;
    const note = typeof noted === 'string' ? noted : '';
    const twin = seen.get(link);
    if (twin) {
      twin.note = joined(twin.note, note);
      continue;
    }
    const kept = { link, title: typeof title === 'string' ? title.slice(0, 100) : link, note };
    seen.set(link, kept);
    out.worlds.push(kept);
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
    return twin ? { ...x, note: joined(x.note, twin.note) } : x;
  });
  const more = other.worlds.filter((o) => !mine.worlds.some((x) => x.link === o.link));
  return { ...mine, days, worlds: [...worlds, ...more] };
}

function read(): Saved {
  const { days } = parseSaved(localStorage.getItem(KEYS.results));
  return { ...parseSaved(localStorage.getItem(KEYS.notebook)), days };
}
function write({ version, days, ...notebook }: Saved): void {
  localStorage.setItem(KEYS.results, JSON.stringify({ version, days }));
  localStorage.setItem(KEYS.notebook, JSON.stringify({ version, ...notebook }));
}

function load(): Saved {
  try {
    return read();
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
/** Whether something is known here that would be lost on closing the app. */
export const unsaved = signal(false);

/** Everything known now: what is stored, which another tab may just have changed, and what is owed. */
function latest(): Saved {
  try {
    // Nothing there means it was cleared, so it must not come back from memory.
    stored = read();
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
    write(next);
    stored = next;
    owed = [];
  } catch {
    // The game goes on; it just won’t be remembered.
  }
  unsaved.value = owed.length > 0;
}

globalThis.addEventListener?.('storage', (e) => {
  // The key is null when everything was cleared at once.
  if (e.key !== null && !Object.values(KEYS).includes(e.key)) return;
  // Whoever clears their progress means what couldn’t be stored as well.
  if (e.newValue === null) owed = [];
  unsaved.value = owed.length > 0;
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

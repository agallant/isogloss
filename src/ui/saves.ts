import { signal } from '@preact/signals';

/** What stays on this device between visits. Nothing here ever leaves it unless exported. */
export interface Saved {
  version: 1;
  /** Stars for each day’s three puzzles; null for those not finished. */
  days: Record<string, (number | null)[]>;
}

const KEY = 'isogloss';
const empty = (): Saved => ({ version: 1, days: {} });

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
  const { days } = raw as { days?: unknown };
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

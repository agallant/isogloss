import { effect, signal } from '@preact/signals';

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

effect(() => {
  const text = JSON.stringify(saved.value);
  try {
    localStorage.setItem(KEY, text);
  } catch {
    // The game goes on; it just won’t be remembered.
  }
});

// Another tab may keep a world or finish a puzzle; without this, the next save here would undo it.
globalThis.addEventListener?.('storage', (e) => {
  if (e.key === KEY && e.newValue !== null) saved.value = parseSaved(e.newValue);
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

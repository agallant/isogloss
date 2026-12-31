import { computed, signal } from '@preact/signals';
import {
  type Language,
  type Likeness,
  type Palette,
  type TreeNode,
  familyTree,
  languages,
  likeness,
  likenessSlices,
  makePalette,
  villageName,
} from '../core/analysis.ts';
import { type Edit, MAX_SEED, decodeEdits, divergence, encodeEdits, withEdits, worldId } from '../core/edits.ts';
import { NAME_SLOT } from '../core/concepts.ts';
import { type Grammar, type Piece, growGrammarSteps } from '../core/grammar.ts';
import { type Literacy, type Page, growWritingSteps, pageAt } from '../core/writing.ts';
import { TALE } from '../core/phrases.ts';
import { type Part, tellStorySteps } from '../core/story.ts';
import type { PuzzleKind } from '../core/puzzles.ts';
import {
  STEPS,
  STEP_YEARS,
  type Snapshot,
  type Wave,
  type World,
  planWorld,
  simulateSteps,
  snapshotAt,
} from '../core/history.ts';

export type Panel =
  | { kind: 'village'; id: number }
  | { kind: 'word'; slot: number; place?: number }
  | { kind: 'wave'; id: number }
  | { kind: 'words' }
  | { kind: 'walk'; slot: number; way: number[] }
  | { kind: 'waves' }
  | { kind: 'languages' }
  | { kind: 'writing'; script?: number; letter?: number; place?: number }
  | { kind: 'tale'; place?: number; line?: number }
  | { kind: 'grammar'; piece?: Piece; place?: number }
  | { kind: 'story'; at: number }
  | { kind: 'welcome' }
  | { kind: 'compare'; a: number; b: number }
  | { kind: 'missing'; n: number }
  | { kind: 'puzzles' }
  | { kind: 'puzzle'; type: PuzzleKind; n: number; day?: string }
  | { kind: 'whatif' }
  | { kind: 'laws' }
  | { kind: 'world' };

export const randomSeed = () => 1 + Math.floor(Math.random() * MAX_SEED);

export const seed = signal(0);
export const world = signal<World | null>(null);
/** 0–1 while a world's history is being worked out. */
export const progress = signal(0);
/** Current time in steps; fractional while playing. */
export const time = signal(0);
export const step = computed(() => Math.floor(time.value));
export const year = computed(() => Math.round(time.value * STEP_YEARS));
export const playing = signal(false);

/** Open panels, the visible one last, so Back works the way people expect. */
export const panels = signal<Panel[]>([]);
export const panel = computed<Panel | null>(() => panels.value[panels.value.length - 1] ?? null);

/** How alike villages must be to count as speaking one language. */
export const threshold = signal(0.7);
/** How the land of the world on show was changed; empty for an island left alone. */
export const edits = signal<readonly Edit[]>([]);
/** The same island left alone, to compare with; null until it has been worked out. */
export const untouched = signal<World | null>(null);
/** How grammar has grown; null until it has been worked out. */
export const grammar = signal<Grammar | null>(null);
/** Who writes, and how; null until it has been worked out. */
export const literacy = signal<Literacy | null>(null);
/** What happened here, as a story; null until it has been worked out. */
export const story = signal<Part[] | null>(null);
export const palette = signal<Palette | null>(null);
/** Show pronunciation (IPA) as the main spelling. */
export const ipaFirst = signal(false);

// ── Panels ───────────────────────────────────────────────────────────────────────────────────

const same = (a: Panel, b: Panel) => JSON.stringify(a) === JSON.stringify(b);

export function open(p: Panel): void {
  const list = panels.value;
  if (list.length && same(list[list.length - 1]!, p)) return;
  panels.value = [...list, p].slice(-30);
}
/** Swaps the visible panel without adding a step to go back through. */
export function replace(p: Panel): void {
  panels.value = [...panels.value.slice(0, -1), p];
}
/** Starts afresh from one panel, as the main buttons do. */
export function go(p: Panel): void {
  const now = panel.value;
  panels.value = now && now.kind === p.kind ? [] : [p];
}
/** True while a finger on the map draws a route instead of moving the map. */
export const drawing = signal(false);

export const goBack = () => (panels.value = panels.value.slice(0, -1));
export const closePanel = () => (panels.value = []);

// ── Languages at a moment ────────────────────────────────────────────────────────────────────

interface Moment {
  step: number;
  like: Likeness;
  tree: TreeNode[];
}
const moments = new Map<number, Moment>();
/** Languages change slowly, so while time runs they are worked out every two centuries. */
const PLAY_EVERY = 8;
/** Where the clock last started; the languages there are already on show. */
let playedFrom = 0;
const moment = computed<Moment | null>(() => {
  const w = world.value;
  if (!w) return null;
  let at = step.value;
  if (playing.value) {
    at -= at % PLAY_EVERY;
    // If the next moment isn't ready yet, the last one will do for another frame.
    while (at > playedFrom && !moments.has(at)) at -= PLAY_EVERY;
    at = Math.max(at, playedFrom);
  }
  let m = moments.get(at);
  if (!m) {
    const like = likeness(w, at);
    m = { step: at, like, tree: familyTree(like) };
    moments.set(at, m);
  }
  return m;
});
/** The time the languages on show belong to: a little behind the clock while it runs. */
export const languagesAt = computed(() => moment.value?.step ?? step.value);
export const likenessNow = computed(() => moment.value?.like ?? null);
export const treeNow = computed(() => moment.value?.tree ?? []);
export const languagesNow = computed<Language[]>(() => {
  const m = moment.value;
  return m ? languages(world.value!, m.step, m.like, m.tree, threshold.value) : [];
});
/** For each village, the index of its language in `languagesNow`; -1 if unsettled. */
export const languageOf = computed<Int16Array>(() => {
  const of = new Int16Array(world.value?.chronicles.length ?? 0).fill(-1);
  for (const l of languagesNow.value) for (const v of l.villages) of[v] = l.id;
  return of;
});

export function speechAt(place: number): Snapshot | null {
  const w = world.value;
  return w ? snapshotAt(w.chronicles[place]!, step.value) : null;
}
export function writingAt(place: number): Page | null {
  return literacy.value && pageAt(literacy.value, place, step.value);
}
export const nameOf = (place: number, at = step.value): string =>
  world.value ? villageName(world.value, place, at) : '';

/** Which villages have a wave at a step. */
export function reachOf(wave: Wave, at: number): number[] {
  const w = world.value;
  if (!w) return [];
  return w.chronicles.flatMap((c, i) =>
    c.founded <= at &&
    c.waves.some((x) => x.wave.id === wave.id && x.step <= at && (x.until ?? Infinity) > at)
      ? [i]
      : [],
  );
}

// ── Making worlds ────────────────────────────────────────────────────────────────────────────

let running = 0;

/**
 * Runs something once the browser has seen to touches and painting. Unlike a timer, which waits
 * 4 ms each time, this carries straight on when there is nothing else to do.
 */
const { port1, port2 } = new MessageChannel();
const waiting: (() => void)[] = [];
port1.onmessage = () => waiting.shift()?.();
function soon(run: () => void): void {
  waiting.push(run);
  port2.postMessage(0);
}

/** What to show once a world is ready. */
interface Then {
  step?: number;
  panels?: Panel[];
  /** No year was asked for: go to the one that the open part of the story is about. */
  follow?: boolean;
}

/** Grows a world a few steps per frame, so the screen stays alive while it happens. */
export function growWorld(next: number, then: Then & { edits?: readonly Edit[] } = {}): void {
  const run = ++running;
  const changes = then.edits ?? [];
  // An island already grown untouched needn’t be grown again to compare with.
  const known = next !== seed.value ? null : edits.value.length === 0 ? world.value : untouched.value;
  seed.value = next;
  world.value = null;
  palette.value = null;
  literacy.value = null;
  grammar.value = null;
  story.value = null;
  edits.value = changes;
  untouched.value = changes.length > 0 ? known : null;
  playing.value = false;
  progress.value = 0;
  time.value = 0;
  panels.value = [];
  moments.clear();
  // Let the empty chart paint before the first slice of work.
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (run !== running) return;
      const steps = simulateSteps(withEdits(planWorld(next), changes));
      const slice = () => {
        if (run !== running) return;
        const until = performance.now() + 11;
        while (performance.now() < until) {
          const r = steps.next();
          if (!r.done) {
            progress.value = r.value / STEPS;
            continue;
          }
          palette.value = makePalette(r.value, STEPS);
          world.value = r.value;
          progress.value = 1;
          show(r.value, then);
          behindTheScenes(run, growGrammarSteps(r.value), (g) => {
            grammar.value = g;
            behindTheScenes(run, growWritingSteps(r.value), (l) => {
              literacy.value = l;
              behindTheScenes(run, tellStorySteps(r.value, g, l), (parts) => {
                story.value = parts;
                // Someone who has moved on through the years by now is left where they are.
                if (following && !playing.value && time.value === STEPS) followStory();
                if (changes.length > 0 && !known) {
                  behindTheScenes(run, simulateSteps(planWorld(next)), (w) => (untouched.value = w));
                }
              });
            });
          });
          return;
        }
        soon(slice);
      };
      slice();
    }),
  );
}

/** Whether the last link opened is still to go to its part of the story; a newer one takes its place. */
let following = false;

/** Opens a finished world at a moment, or plays it from the start if none is asked for. */
function show(w: World, then: Then): void {
  playing.value = false;
  panels.value = valid(then.panels ?? [], w);
  if (then.step !== undefined) time.value = then.step;
  else if (matchMedia('(prefers-reduced-motion: reduce)').matches) time.value = STEPS;
  else {
    time.value = 0;
    play();
  }
  following = then.follow ?? false;
  if (following) followStory();
}

/** Goes to the moment the open part of the story is about, if that is known yet. */
function followStory(): void {
  const p = panel.value;
  if (p?.kind !== 'story') return;
  const parts = story.value;
  // The first part is always the landing.
  if (p.at === 0) time.value = 0;
  else if (parts) time.value = parts[Math.min(p.at, parts.length - 1)]!.step;
}

/** Finishes a long piece of work a little at a time, while the world is already on show. */
function behindTheScenes<T>(run: number, steps: Generator<unknown, T>, done: (result: T) => void): void {
  const slice = () => {
    if (run !== running) return;
    const until = performance.now() + (playing.value ? 3 : 10);
    while (performance.now() < until) {
      const r = steps.next();
      if (!r.done) continue;
      done(r.value);
      return;
    }
    if (playing.value) setTimeout(slice, 16);
    else soon(slice);
  };
  setTimeout(slice, 50);
}

/** How differently each village talks from how it would have if the land had been left alone, as of `languagesAt`. */
export const changed = computed<number[] | null>(() => {
  const [w, old] = [world.value, untouched.value];
  if (!w || !old || edits.value.length === 0) return null;
  return divergence(old, w, Math.min(...edits.value.map((e) => e.step)), languagesAt.value);
});

/** Works out the languages of the coming moments a little per frame, ahead of the clock. */
function* lookAhead(w: World): Generator<void, void> {
  for (let at = PLAY_EVERY; at <= STEPS; at += PLAY_EVERY) {
    if (at < time.value || moments.has(at)) continue;
    const like = yield* likenessSlices(w, at);
    moments.set(at, { step: at, like, tree: familyTree(like) });
  }
}

/** Steps per second: all of history in about twelve seconds. */
const PACE = 10;

let plays = 0;

/** Lets the years run, to the end or to a given step, at a pace in steps per second. */
export function play(until = STEPS, pace = PACE): void {
  if (!world.value || playing.value) return;
  if (time.value >= until) time.value = 0;
  playedFrom = step.value;
  playing.value = true;
  let last = performance.now();
  const run = running;
  // A clock stopped and restarted within a frame must not tick twice.
  const turn = ++plays;
  const ahead = lookAhead(world.value);
  const tick = (now: number) => {
    if (!playing.value || run !== running || turn !== plays) return;
    const rest = performance.now() + 4;
    while (performance.now() < rest && !ahead.next().done);
    time.value = Math.min(until, time.value + (Math.min(100, Math.max(0, now - last)) / 1000) * pace);
    last = now;
    if (time.value >= until) playing.value = false;
    else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** Turns to a part of the story. The years between go by on the map, so that it can be seen happening. */
export function storyTo(at: number): void {
  const to = story.value?.[at]?.step ?? 0;
  playing.value = false;
  const p: Panel = { kind: 'story', at };
  if (panel.value?.kind === 'story' || panel.value?.kind === 'welcome') replace(p);
  else panels.value = [p];
  const far = to - time.value;
  if (far > 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) play(to, Math.max(PACE, far / 2));
  else time.value = to;
}

export function pause(): void {
  playing.value = false;
  time.value = step.value;
}

// ── Links ────────────────────────────────────────────────────────────────────────────────────

/** Drops panels about villages this world doesn't have. */
const valid = (list: Panel[], w: World) =>
  list.filter(
    (p) =>
      !(p.kind === 'compare' && Math.max(p.a, p.b) >= w.chronicles.length) &&
      !(p.kind === 'village' && p.id >= w.chronicles.length) &&
      !((p.kind === 'word' || p.kind === 'tale') && (p.place ?? 0) >= w.chronicles.length),
  );

/** Reads a shared link: #w=seed&y=year&v=village, with &b=village to compare it with, &s=word slot &t=line of the tale (0 for all of it) or &p=part of the story. */
export function openLink(hash: string, welcome = false): void {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const int = (key: string, max: number): number | undefined => {
    const text = q.get(key);
    const v = Number(text);
    return text && Number.isInteger(v) && v >= 0 && v <= max ? v : undefined;
  };
  // A link that names no world leaves the one on show alone.
  const wanted = int('w', MAX_SEED) || (world.value ? 0 : randomSeed());
  if (!wanted) return;
  const y = int('y', STEPS * STEP_YEARS);
  const v = int('v', 999);
  const s = int('s', NAME_SLOT - 1);
  const at = y === undefined ? undefined : Math.floor(y / STEP_YEARS);
  const t = int('t', TALE.length);
  const part = int('p', 20);
  const b = int('b', 999);
  const list: Panel[] =
    v !== undefined && b !== undefined
      ? [{ kind: 'compare', a: v, b }]
      : t !== undefined
      ? [{ kind: 'tale', ...(v === undefined ? {} : { place: v }), ...(t > 0 ? { line: t - 1 } : {}) }]
      : s !== undefined
      ? [v === undefined ? { kind: 'word', slot: s } : { kind: 'word', slot: s, place: v }]
      : v !== undefined
        ? [{ kind: 'village', id: v }]
        : part !== undefined
          ? [{ kind: 'story', at: part }]
          : [];
  const changes = decodeEdits(q.get('e') ?? '');
  const then = {
    step: at ?? (list.length ? STEPS : undefined),
    follow: at === undefined,
    // Someone new gets a word of welcome while the years go by.
    panels: list.length === 0 && welcome ? [{ kind: 'welcome' } as const] : list,
  };
  const shown = wanted === seed.value && encodeEdits(changes) === encodeEdits(edits.value);
  if (shown && world.value) show(world.value, then);
  else growWorld(wanted, { ...then, edits: changes });
}

/** The part of the address that says which world it is, whatever is being looked at in it. */
export const worldLink = (): string => worldId(seed.value, edits.value);

export function linkFor(): string {
  const q = new URLSearchParams({ w: String(seed.value) });
  const p = panel.value;
  if (edits.value.length > 0) q.set('e', encodeEdits(edits.value));
  q.set('y', String(step.value * STEP_YEARS));
  if (p?.kind === 'compare') {
    q.set('v', String(p.a));
    q.set('b', String(p.b));
  }
  if (p?.kind === 'story') q.set('p', String(p.at));
  if (p?.kind === 'village') q.set('v', String(p.id));
  if (p?.kind === 'tale') {
    q.set('t', String((p.line ?? -1) + 1));
    if (p.place !== undefined) q.set('v', String(p.place));
  }
  if (p?.kind === 'word') {
    q.set('s', String(p.slot));
    if (p.place !== undefined) q.set('v', String(p.place));
  }
  return `#${q}`;
}

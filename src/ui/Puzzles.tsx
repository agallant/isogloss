import { computed, signal, useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect } from 'preact/hooks';
import { SLOTS } from '../core/concepts.ts';
import { STEPS, STEP_YEARS, formAt } from '../core/history.ts';
import { type Word, capitalised, toRoman } from '../core/phon.ts';
import {
  type Ancestor,
  PUZZLE_KINDS,
  type Puzzle,
  type PuzzleKind,
  type Stone,
  type Stranger,
  dailySeed,
  descend,
  lawsIn,
  makePuzzle,
  starsForTries,
  starsForVillage,
  suspects,
} from '../core/puzzles.ts';
import { signNamer, transliterate } from '../core/writing.ts';
import { Trace } from './Trace.tsx';
import { Hear, Section, Spell } from './Word.tsx';
import { Inscribed } from './Writing.tsx';
import type { Scene } from './atlas.ts';
import { dayOf, keep, saved, streak } from './saves.ts';
import {
  type Panel,
  edits,
  go,
  growWorld,
  languagesNow,
  literacy,
  nameOf,
  open,
  panel,
  pause,
  replace,
  seed,
  time,
  world,
  worldLink,
} from './store.ts';

export const PUZZLE_NAME: Record<PuzzleKind, string> = {
  stranger: 'The stranger',
  ancestor: 'The lost word',
  stone: 'The stone',
};
const ABOUT: Record<PuzzleKind, string> = {
  stranger: 'Work out where someone comes from by how they talk.',
  ancestor: 'Compare related words to find the one they all came from.',
  stone: 'Read an unknown script with the help of a few names.',
};

type At = Extract<Panel, { kind: 'puzzle' }>;
export const puzzleKey = (p: At) => `${worldLink()}/${p.type}/${p.n}/${p.day ?? ''}`;

interface Game {
  puzzle: Puzzle;
  asked: number[];
  /** Which asked word the map shows. */
  shown: number | null;
  /** The village pointed at but not yet named as the answer. */
  pointed: number | null;
  tries: number[];
  stars: number | null;
}
const games = signal<Record<string, Game>>({});
/** Puzzles looked for in vain, so as not to look again each time the panel is drawn. */
const missing = new Set<string>();

/** The game on the open panel, made the first time it is asked for. */
function gameAt(p: Panel | null): Game | null {
  return p?.kind === 'puzzle' ? (games.value[puzzleKey(p)] ?? null) : null;
}
function begin(p: At): Game | null {
  const l = literacy.value;
  const w = world.value;
  if (!l || !w) return null;
  const key = puzzleKey(p);
  const old = games.value[key];
  if (old) return old;
  if (missing.has(key)) return null;
  const puzzle = makePuzzle(w, l, p.type, p.n);
  if (!puzzle) {
    missing.add(key);
    return null;
  }
  const game: Game = {
    puzzle,
    asked: [],
    shown: null,
    pointed: null,
    tries: [],
    stars: null,
  };
  // Setting a signal while drawing the page that reads it would draw it twice.
  queueMicrotask(() => (games.value = { ...games.value, [key]: game }));
  return game;
}
function update(p: At, change: Partial<Game>): void {
  const key = puzzleKey(p);
  const game = games.value[key];
  if (!game) return;
  const next = { ...game, ...change };
  games.value = { ...games.value, [key]: next };
  const { day } = p;
  if (day && next.stars !== null && game.stars === null) {
    const at = PUZZLE_KINDS.indexOf(p.type);
    // The first result of the day is the one that counts, in whichever tab it was.
    keep((s) => {
      const list = (s.days[day] ?? [null, null, null]).map((had, i) => (i === at ? (had ?? next.stars) : had));
      return { ...s, days: { ...s.days, [day]: list } };
    });
  }
}

// ── On the map ───────────────────────────────────────────────────────────────────────────────

export function pointAt(village: number): void {
  const p = panel.value;
  const g = gameAt(p);
  if (p?.kind === 'puzzle' && g?.puzzle.kind === 'stranger' && g.stars === null) update(p, { pointed: village });
}

/** The stranger speaks as people do today, so the map stays at today while they are asked. */
export const atPresent = computed(() => gameAt(panel.value)?.puzzle.kind === 'stranger');

export const puzzleLens = (): number | null => gameAt(panel.value)?.shown ?? null;

export function puzzleScene(): Partial<Scene> {
  const g = gameAt(panel.value);
  const w = world.value;
  if (!g || !w) return {};
  const { puzzle } = g;
  if (puzzle.kind === 'stranger') {
    const left = new Set(suspects(w, puzzle.village, g.asked));
    const faded = new Set(w.chronicles.flatMap((_, v) => (left.has(v) ? [] : [v])));
    if (g.stars !== null) return { time: STEPS, faded, marked: puzzle.right, selected: [puzzle.village] };
    return { time: STEPS, faded, selected: g.pointed === null ? [] : [g.pointed] };
  }
  if (puzzle.kind === 'ancestor') return { marked: puzzle.daughters.map((d) => d.place) };
  return { selected: [puzzle.place] };
}

// ── Pieces ───────────────────────────────────────────────────────────────────────────────────

export function Stars({ n }: { n: number | null }) {
  return (
    <span class="stars" role="img" aria-label={n === null ? 'Not done yet' : `${n} of 3 stars`}>
      {[1, 2, 3].map((i) => (
        <svg key={i} viewBox="0 0 24 24" width="22" height="22" class={n !== null && i <= n ? 'won' : ''}>
          <path d="M12 2.5l2.9 6.2 6.8.8-5 4.6 1.3 6.7-6-3.3-6 3.3 1.3-6.7-5-4.6 6.8-.8z" />
        </svg>
      ))}
    </span>
  );
}

function Finished({ at, stars, children }: { at: At; stars: number; children: ComponentChildren }) {
  const next = at.day ? PUZZLE_KINDS[PUZZLE_KINDS.indexOf(at.type) + 1] : at.type;
  return (
    <div class="finished" role="status">
      <Stars n={stars} />
      {children}
      {next ? (
        <button
          type="button"
          class="btn primary"
          onClick={() => replace({ kind: 'puzzle', type: next, n: at.day ? 0 : at.n + 1, day: at.day })}
        >
          {at.day ? `Next: ${PUZZLE_NAME[next].toLowerCase()}` : 'Another one'}
        </button>
      ) : (
        <button type="button" class="btn primary" onClick={() => go({ kind: 'puzzles' })}>
          See how today went
        </button>
      )}
    </div>
  );
}

// ── The three puzzles ────────────────────────────────────────────────────────────────────────

function StrangerGame({ at, g, puzzle }: { at: At; g: Game; puzzle: Stranger }) {
  const w = world.value!;
  const left = suspects(w, puzzle.village, g.asked);
  const says = (slot: number): Word => formAt(w, puzzle.village, slot, STEPS)!.word;
  const spare = puzzle.questions - g.asked.length;
  const ask = (slot: number) => {
    const asked = [...g.asked, slot];
    const still = g.pointed !== null && suspects(w, puzzle.village, asked).includes(g.pointed);
    update(at, { asked, shown: slot, pointed: still ? g.pointed : null });
  };
  const answer = (v: number) =>
    update(at, { pointed: v, tries: [v], stars: starsForVillage(w, puzzle, v, g.asked.length) });
  const guess = g.tries[0];
  return (
    <>
      {g.stars !== null && guess !== undefined ? (
        <Finished at={at} stars={g.stars}>
          <p>
            {puzzle.right.includes(guess)
              ? `Yes: the stranger is from ${nameOf(guess, STEPS)}.`
              : `Not ${nameOf(guess, STEPS)}: the stranger is from ${nameOf(puzzle.village, STEPS)}.`}{' '}
            {puzzle.right.includes(guess) &&
              (g.asked.length < puzzle.par
                ? 'You couldn’t have been sure yet: a lucky guess, or a good ear.'
                : g.asked.length === puzzle.par
                  ? 'Nobody could have been sure with fewer questions.'
                  : `It could be done with ${puzzle.par} questions.`)}
          </p>
        </Finished>
      ) : (
        <p>
          A stranger is at the door and won’t say where home is. Ask how they say something: the map keeps
          only the villages that say it the same way. {left.length} {left.length === 1 ? 'is' : 'are'} left.
        </p>
      )}
      {g.asked.length > 0 && (
        <Section title="The stranger says">
          <ul class="rows">
            {g.asked.map((slot) => (
              <li key={slot} class="with-hear">
                <button type="button" aria-pressed={g.shown === slot} onClick={() => update(at, { shown: slot })}>
                  <span class="gloss-en">{SLOTS[slot]!.gloss}</span>
                  <Spell word={says(slot)} both />
                </button>
                <Hear
                  id={`stranger${at.n}/${slot}`}
                  lines={[{ words: [says(slot)], place: puzzle.village }]}
                  what={toRoman(says(slot))}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}
      {g.stars === null && spare > 0 && (
        <Section title={`Ask for a word (${spare} left)`}>
          <div class="chips">
            {puzzle.offered
              .filter((s) => !g.asked.includes(s))
              .map((slot) => (
                <button key={slot} type="button" class="chip" onClick={() => ask(slot)}>
                  {SLOTS[slot]!.gloss}
                </button>
              ))}
          </div>
        </Section>
      )}
      {g.stars === null && (
        <Section title="Where are they from?">
          {g.pointed !== null ? (
            <button type="button" class="btn primary" onClick={() => answer(g.pointed!)}>
              They’re from {nameOf(g.pointed, STEPS)}
            </button>
          ) : (
            left.length > 6 && <p class="fine">Tap a village on the map when you think you know.</p>
          )}
          {left.length <= 6 && (
            <div class="chips above">
              {left.map((v) => (
                <button key={v} type="button" class="chip" aria-pressed={g.pointed === v} onClick={() => update(at, { pointed: v })}>
                  {nameOf(v, STEPS)}
                </button>
              ))}
            </div>
          )}
        </Section>
      )}
    </>
  );
}

function AncestorGame({ at, g, puzzle }: { at: At; g: Game; puzzle: Ancestor }) {
  const w = world.value!;
  const done = g.stars !== null;
  const last = g.tries[g.tries.length - 1];
  const choose = (i: number) => {
    const tries = [...g.tries, i];
    update(at, { tries, stars: i === puzzle.answer ? starsForTries(tries.length - 1) : null });
  };
  const evidence = (i: number) => {
    const o = puzzle.options[i]!;
    const against = puzzle.daughters.find((d) => descend(w, d.place, o).key !== d.form.word.key)!;
    return (
      <p class="wrong" role="status">
        Not <Spell word={o} />: in {nameOf(against.place, STEPS)} that would have become{' '}
        <Spell word={descend(w, against.place, o)} />, but they say <Spell word={against.form.word} />.
      </p>
    );
  };
  return (
    <>
      {done ? (
        <Finished at={at} stars={g.stars!}>
          <p>
            Yes: they all come from <Spell word={puzzle.options[puzzle.answer]!} both />, last heard about three
            thousand years ago.
          </p>
        </Finished>
      ) : (
        <p>
          These villages all have a word for ‘{SLOTS[puzzle.slot]!.gloss}’ that began as one word. Nobody wrote it
          down. Look at the changes each village went through, and find the word that explains them all.
        </p>
      )}
      <Section title="What they say today">
        <ul class="rows">
          {puzzle.daughters.map(({ place, form }) => (
            <li key={place}>
              <div class="with-hear daughter">
                <span class="gloss-en">{nameOf(place, STEPS)}</span>
                <Spell word={form.word} both />
                <Hear id={`daughter${at.n}/${place}`} lines={[{ words: [form.word], place }]} what={toRoman(form.word)} />
              </div>
              <details>
                <summary>{done ? 'How it got there' : 'Changes this word went through'}</summary>
                {done ? (
                  <Trace form={form} home={place} />
                ) : (
                  <ol class="laws">
                    {lawsIn(form).map((f) => (
                      <li key={f.wave!.id}>
                        {f.wave!.law!.name} <span class="rule ipa">{f.wave!.law!.rule}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </details>
            </li>
          ))}
        </ul>
      </Section>
      {!done && (
        <Section title="Which was the old word?">
          {last !== undefined && evidence(last)}
          <Choices
            options={puzzle.options.map((o) => ({ word: o, label: <Spell word={o} both /> }))}
            tries={g.tries}
            choose={choose}
            place={puzzle.daughters[0]!.place}
            id={`option${at.n}`}
          />
        </Section>
      )}
    </>
  );
}

function Choices(p: {
  options: { word: Word; label: ComponentChildren }[];
  tries: number[];
  choose: (i: number) => void;
  place: number;
  id: string;
}) {
  return (
    <ul class="rows choices">
      {p.options.map(({ word, label }, i) => (
        <li key={i} class="with-hear">
          <button type="button" disabled={p.tries.includes(i)} onClick={() => p.choose(i)}>
            {label}
          </button>
          <Hear id={`${p.id}/${i}`} lines={[{ words: [word], place: p.place }]} what={toRoman(word)} />
        </li>
      ))}
    </ul>
  );
}

const READING = {
  alphabet: 'Each sign is one sound.',
  abjad: 'Each sign is a consonant. Vowels aren’t written, except for a sign that marks one at the start.',
  abugida: 'Each sign is a consonant and the small mark on it a vowel. One vowel, the commonest, has no mark. A vowel with no consonant before it gets a sign to stand on.',
};
const FROM = { right: 'left to right', left: 'right to left', down: 'top to bottom' };

function StoneGame({ at, g, puzzle }: { at: At; g: Game; puzzle: Stone }) {
  const script = literacy.value!.scripts[puzzle.script]!;
  const { page } = puzzle;
  const done = g.stars !== null;
  const last = g.tries[g.tries.length - 1];
  const heard = (slot: number) => page.spelled[slot]!.heard;
  const village = capitalised(heard(SLOTS.length - 1));
  // Signs are numbered from the known words on, so the numbers never depend on the answer.
  const name = signNamer(script);
  const signs = new Map([...puzzle.known, puzzle.target, ...puzzle.options].map((s) => [s, name(page.spelled[s]!.letters)]));
  const written = (slot: number) => `Written ${transliterate(script, page.spelled[slot]!)}: ${signs.get(slot)!}`;
  const choose = (i: number) => {
    const tries = [...g.tries, i];
    update(at, { tries, stars: i === puzzle.answer ? starsForTries(tries.length - 1) : null });
  };
  return (
    <>
      {done ? (
        <Finished at={at} stars={g.stars!}>
          <p>
            It says <b>{transliterate(script, page.spelled[puzzle.target]!)}</b>, for{' '}
            <Spell word={heard(puzzle.target)} both />, ‘{SLOTS[puzzle.target]!.gloss}’.
          </p>
        </Finished>
      ) : (
        <p>
          A stone from the year {page.step * STEP_YEARS} was dug up at {village}. {READING[script.kind]} It reads{' '}
          {FROM[script.direction]}.
        </p>
      )}
      <div class="stone">
        <Inscribed script={script} page={page} spelling={page.spelled[puzzle.target]!} size={56} label={done ? written(puzzle.target) : `On the stone: ${signs.get(puzzle.target)!}`} />
      </div>
      <Section title="What you can already read">
        <ul class="rows known">
          {puzzle.known.map((slot) => (
            <li key={slot} class="with-hear">
              <span class="with-sign">
                <Inscribed script={script} page={page} spelling={page.spelled[slot]!} size={34} label={written(slot)} />
                <span>
                  <Spell word={heard(slot)} both />, {slot === SLOTS.length - 1 ? 'the village’s name' : `‘${SLOTS[slot]!.gloss}’`}
                </span>
              </span>
              <Hear id={`known${at.n}/${slot}`} lines={[{ words: [heard(slot)], place: puzzle.place }]} what={toRoman(heard(slot))} />
            </li>
          ))}
        </ul>
      </Section>
      {!done && (
        <Section title="What does the stone say?">
          {last !== undefined && (
            <div class="wrong" role="status">
              <p>
                No. ‘{SLOTS[puzzle.options[last]!]!.gloss}’, <Spell word={heard(puzzle.options[last]!)} />, would be written
                like this:
              </p>
              <Inscribed script={script} page={page} spelling={page.spelled[puzzle.options[last]!]!} size={34} label={written(puzzle.options[last]!)} />
            </div>
          )}
          <Choices
            options={puzzle.options.map((slot) => ({
              word: heard(slot),
              label: (
                <>
                  <span class="gloss-en">{SLOTS[slot]!.gloss}</span>
                  <Spell word={heard(slot)} both />
                </>
              ),
            }))}
            tries={g.tries}
            choose={choose}
            place={puzzle.place}
            id={`reading${at.n}`}
          />
        </Section>
      )}
    </>
  );
}

export function PuzzlePanel({ at }: { at: At }) {
  const g = begin(at);
  if (!g) return <p>{literacy.value ? 'This island has no puzzle of this kind.' : 'Preparing the puzzle…'}</p>;
  const { puzzle } = g;
  if (puzzle.kind === 'stranger') return <StrangerGame at={at} g={g} puzzle={puzzle} />;
  if (puzzle.kind === 'ancestor') return <AncestorGame at={at} g={g} puzzle={puzzle} />;
  return <StoneGame at={at} g={g} puzzle={puzzle} />;
}

// ── Choosing one ─────────────────────────────────────────────────────────────────────────────

function start(type: PuzzleKind, day?: string): void {
  const to: Panel = { kind: 'puzzle', type, n: day ? 0 : 1 + (Date.now() % 999_999), day };
  // Everyone gets the same puzzles, so an island whose land was changed won’t do.
  if (day && (seed.value !== dailySeed(day) || edits.value.length > 0)) {
    growWorld(dailySeed(day), { step: STEPS, panels: [{ kind: 'puzzles' }, to] });
    return;
  }
  pause();
  time.value = STEPS;
  open(to);
}

const shared = signal('');
async function share(day: string, stars: (number | null)[]): Promise<void> {
  const row = (n: number | null) => '★'.repeat(n ?? 0) + '☆'.repeat(3 - (n ?? 0));
  shared.value = '';
  const text = [
    `Isogloss, ${day}`,
    ...PUZZLE_KINDS.map((k, i) => `${row(stars[i] ?? null)} ${PUZZLE_NAME[k]}`),
    `${location.origin}${location.pathname}`,
  ].join('\n');
  try {
    if (typeof navigator.share === 'function') await navigator.share({ text });
    else {
      await navigator.clipboard.writeText(text);
      shared.value = 'Copied.';
    }
  } catch (e) {
    // Closing the share sheet isn’t a problem to report.
    if (e instanceof DOMException && e.name === 'AbortError') return;
    shared.value = 'This browser wouldn’t share the result.';
  }
}

export function PuzzlesPanel() {
  // Left open overnight, this must move on to the new day.
  const date = useSignal(dayOf(new Date()));
  const look = () => (date.value = dayOf(new Date()));
  useEffect(() => {
    const timer = setInterval(look, 1000);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  const day = date.value;
  const stars = saved.value.days[day] ?? [null, null, null];
  const next = PUZZLE_KINDS[stars.findIndex((s) => s === null)];
  const run = streak(saved.value.days, new Date(`${day}T12:00`));
  return (
    <>
      <Section title="Today’s expedition">
        <p>
          A new island every day, the same one for everybody, with one puzzle of each kind.
          {run > 1 && ` You’ve finished ${run} days in a row.`}
        </p>
        <ul class="rows">
          {PUZZLE_KINDS.map((k, i) => (
            <li key={k}>
              <button type="button" onClick={() => start(k, look())}>
                <span>{PUZZLE_NAME[k]}</span>
                <Stars n={stars[i] ?? null} />
              </button>
            </li>
          ))}
        </ul>
        {next ? (
          <button type="button" class="btn primary" onClick={() => (look() === day ? start(next, day) : start(PUZZLE_KINDS[0]!, look()))}>
            {stars.some((s) => s !== null) ? 'Carry on' : 'Set out'}
          </button>
        ) : (
          <button type="button" class="btn primary" onClick={() => void share(day, stars)}>
            Share today’s result
          </button>
        )}
        <p role="status">{shared.value}</p>
      </Section>
      <Section title="In this world">
        <p>
          As many as you like, made from the history of the island on the map and its {languagesNow.value.length}{' '}
          {languagesNow.value.length === 1 ? 'language' : 'languages'}.
        </p>
        <ul class="rows">
          {PUZZLE_KINDS.map((k) => (
            <li key={k}>
              <button type="button" onClick={() => start(k)}>
                <span>
                  {PUZZLE_NAME[k]}
                  <small>{ABOUT[k]}</small>
                </span>
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => {
                pause();
                time.value = STEPS;
                open({ kind: 'missing', n: 0 });
              }}
            >
              <span>
                The missing years
                <small>Find the changes that turned a village’s old words into those of today.</small>
              </span>
            </button>
          </li>
        </ul>
      </Section>
    </>
  );
}

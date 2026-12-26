import { signal } from '@preact/signals';
import { useMemo } from 'preact/hooks';
import { languages, likeness, familyTree } from '../core/analysis.ts';
import { SLOTS, slotOf } from '../core/concepts.ts';
import { EDIT_STEPS, type Edit, type EditKind, MAX_EDITS, chanceLine, lengthOf, tidyLine } from '../core/edits.ts';
import { STEPS, STEP_YEARS, type World, snapshotAt } from '../core/history.ts';
import { toRoman } from '../core/phon.ts';
import { Rng } from '../core/rng.ts';
import type { Point } from '../core/terrain.ts';
import { pen } from './Walk.tsx';
import { Hear, LinkButton, Section, Spell } from './Word.tsx';
import {
  changed,
  drawing,
  edits,
  growWorld,
  languagesAt,
  languagesNow,
  nameOf,
  open,
  panel,
  seed,
  step,
  threshold,
  untouched,
  world,
  worldLink,
} from './store.ts';

const KINDS: [EditKind, string, string][] = [
  ['ridge', 'Mountains', 'raise mountains'],
  ['strait', 'A strait', 'cut a strait'],
  ['road', 'A road', 'build a road'],
];
const DID: Record<EditKind, string> = {
  ridge: 'Mountains rose',
  strait: 'The sea broke through',
  road: 'A road was built',
};

const COMMON = 'water eye sun night mother two house king fire dog'.split(' ').map(slotOf);

const tool = signal<EditKind>('ridge');
const drawn = signal<{ line: Point[]; on: string } | null>(null);
/** The line drawn but not yet acted on. One drawn on another island means nothing here. */
const sketched = () => (drawn.value?.on === worldLink() ? drawn.value.line : null);
/** The last line was too short to do anything with. */
const short = signal(false);
/** Whether the map shows what changed, rather than the languages. */
export const compare = signal(true);

export function finishSketch(line: Point[]): void {
  drawing.value = false;
  const tidy = tidyLine(line);
  // A dab isn’t a mountain range.
  short.value = tidy.length < 2 || lengthOf(tidy) <= 60;
  drawn.value = short.value ? null : { line: tidy, on: worldLink() };
}

/** For anyone who can’t draw on the map, or would rather be surprised. */
function drawByChance(): void {
  const line = chanceLine(world.value!.places.villages, tool.value, new Rng(seed.value, Date.now()));
  short.value = false;
  drawn.value = { line, on: worldLink() };
}

/** Where the line goes, in words: the villages nearest its ends and middle. */
function whereabouts(line: readonly Point[]): string {
  const w = world.value!;
  const villages = w.places.villages.filter((v) => w.chronicles[v.id]!.founded <= step.value);
  const names = [line[0]!, line[line.length >> 1]!, line[line.length - 1]!].map(([x, y]) => {
    const near = [...villages].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0]!;
    return nameOf(near.id);
  });
  return `The line starts near ${names[0]}, passes near ${names[1]} and ends near ${names[2]}.`;
}

export function sketchScene() {
  if (panel.value?.kind !== 'whatif') return {};
  const route = drawing.value ? pen.value : sketched();
  return route ? { route } : {};
}

const when = () => Math.min(EDIT_STEPS.max, Math.max(EDIT_STEPS.min, step.value));

export function WhatIfPanel() {
  const at = when();
  const line = sketched();
  const verb = KINDS.find(([k]) => k === tool.value)![2];
  const grow = (list: readonly Edit[]) => {
    drawn.value = null;
    compare.value = true;
    growWorld(seed.value, { edits: list, step: STEPS, panels: [{ kind: 'whatif' }] });
  };
  if (drawing.value) {
    return (
      <>
        <p>Draw a line on the map with one finger, where you want to {verb}.</p>
        <button type="button" class="btn" onClick={() => (drawing.value = false)}>
          Never mind
        </button>
      </>
    );
  }
  return (
    <>
      {edits.value.length > 0 && <Outcome undo={() => grow(edits.value.slice(0, -1))} />}
      {edits.value.length < MAX_EDITS && (
        <Section title={edits.value.length > 0 ? 'Change something else' : 'Change the island'}>
          <p>
            Change the land at any moment and let history run again. Everything before that year stays as it was;
            what comes after is up to the people.
          </p>
          <div class="toggle" role="group" aria-label="What to do to the land">
            {KINDS.map(([kind, label]) => (
              <button key={kind} type="button" aria-pressed={tool.value === kind} onClick={() => (tool.value = kind)}>
                {label}
              </button>
            ))}
          </div>
          <p>
            It will happen in the year <b>{at * STEP_YEARS}</b>. Drag the timeline to choose another.
          </p>
          <div class="chips above">
            <button
              type="button"
              class={`btn${line ? '' : ' primary'}`}
              onClick={() => {
                drawn.value = null;
                short.value = false;
                drawing.value = true;
              }}
            >
              {line ? 'Draw it again' : 'Draw it on the map'}
            </button>
            <button type="button" class="btn" onClick={drawByChance}>
              Leave it to chance
            </button>
            {line && (
              <button
                type="button"
                class="btn primary"
                onClick={() => grow([...edits.value, { kind: tool.value, step: at, line }])}
              >
                Let history run from {at * STEP_YEARS}
              </button>
            )}
          </div>
          <p role="status" class="fine above">
            {line ? whereabouts(line) : short.value && 'That line was too short to change much. Try a longer one.'}
          </p>
        </Section>
      )}
    </>
  );
}

/** What the change has done so far, against the island left alone. */
function Outcome({ undo }: { undo: () => void }) {
  const old = untouched.value;
  const by = changed.value;
  const list = edits.value;
  const first = Math.min(...list.map((e) => e.step));
  return (
    <Section title={list.length === 1 ? DID[list[0]!.kind] + ` in ${first * STEP_YEARS}` : 'What you changed'}>
      {list.length > 1 && (
        <p>{list.map((e) => `${DID[e.kind]} in ${e.step * STEP_YEARS}.`).join(' ')}</p>
      )}
      {!old || !by ? (
        <p>Working out what would have happened otherwise…</p>
      ) : (
        <Difference by={by} old={old} first={first} />
      )}
      <div class="chips above">
        <button type="button" class="btn" onClick={undo}>
          {list.length === 1 ? 'Undo it' : 'Undo the last one'}
        </button>
      </div>
    </Section>
  );
}

function Difference({ by, old, first }: { by: number[]; old: World; first: number }) {
  const w = world.value!;
  // Everything here is about one moment, even while time runs.
  const at = languagesAt.value;
  const before = useMemo(() => {
    const like = likeness(old, at);
    return languages(old, at, like, familyTree(like), threshold.value).length;
  }, [old, at, threshold.value]);
  const now = languagesNow.value.length;
  const differ = by.filter((d) => d > 0.05).length;
  const most = by.map((d, v) => ({ d, v })).sort((a, b) => b.d - a.d || a.v - b.v)[0]!;
  const here = snapshotAt(w.chronicles[most.v]!, at);
  const there = snapshotAt(old.chronicles[most.v]!, at);
  const samples =
    here && there
      ? COMMON.filter((s) => here.forms[s]!.word.key !== there.forms[s]!.word.key).slice(0, 5)
      : [];
  if (at <= first) return <p>Move the timeline past {first * STEP_YEARS} to see what came of it.</p>;
  return (
    <>
      <p>
        By {at * STEP_YEARS}, {differ} of {w.chronicles.length} villages speak differently from how they
        would have, and there {now === 1 ? 'is 1 language' : `are ${now} languages`}
        {now === before ? ', as there would have been' : ` instead of ${before}`}.
      </p>
      <div class="toggle" role="group" aria-label="The map shows">
        <button type="button" aria-pressed={compare.value} onClick={() => (compare.value = true)}>
          What changed
        </button>
        <button type="button" aria-pressed={!compare.value} onClick={() => (compare.value = false)}>
          Languages
        </button>
      </div>
      {compare.value && <p class="fine">The stronger the colour, the more differently people talk.</p>}
      {samples.length > 0 && (
        <>
          <p>
            Nowhere more than in{' '}
            <LinkButton onClick={() => open({ kind: 'village', id: most.v })}>{nameOf(most.v, at)}</LinkButton>:
          </p>
          <table class="twin">
            <thead>
              <tr>
                <th scope="col">
                  <span class="hidden">Meaning</span>
                </th>
                <th scope="col">Would have been</th>
                <th scope="col">Is</th>
                <th scope="col">
                  <span class="hidden">Sound</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {samples.map((s) => (
                <tr key={s}>
                  <th scope="row">{SLOTS[s]!.gloss}</th>
                  <td>
                    <Spell word={there!.forms[s]!.word} />
                  </td>
                  <td>
                    <Spell word={here!.forms[s]!.word} />
                  </td>
                  <td>
                    <Hear
                      id={`twin${most.v}/${s}`}
                      lines={[there!, here!].map((x) => ({ words: [x.forms[s]!.word], place: most.v }))}
                      what={`${toRoman(there!.forms[s]!.word)}, then ${toRoman(here!.forms[s]!.word)}`}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

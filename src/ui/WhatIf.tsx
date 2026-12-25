import { signal } from '@preact/signals';
import { useMemo } from 'preact/hooks';
import { languages, likeness, familyTree } from '../core/analysis.ts';
import { SLOTS, slotOf } from '../core/concepts.ts';
import { EDIT_STEPS, type Edit, type EditKind, MAX_EDITS, lengthOf, tidyLine } from '../core/edits.ts';
import { STEPS, STEP_YEARS, type World, snapshotAt } from '../core/history.ts';
import { toRoman } from '../core/phon.ts';
import type { Point } from '../core/terrain.ts';
import { pen } from './Walk.tsx';
import { Hear, LinkButton, Section, Spell } from './Word.tsx';
import {
  changed,
  drawing,
  edits,
  growWorld,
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
/** Whether the map shows what changed, rather than the languages. */
export const compare = signal(true);

export function finishSketch(line: Point[]): void {
  drawing.value = false;
  const tidy = tidyLine(line);
  // A dab isn’t a mountain range.
  drawn.value = tidy.length > 1 && lengthOf(tidy) > 60 ? { line: tidy, on: worldLink() } : null;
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
                drawing.value = true;
              }}
            >
              {line ? 'Draw it again' : 'Draw it on the map'}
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
  const before = useMemo(() => {
    const like = likeness(old, step.value);
    return languages(old, step.value, like, familyTree(like), threshold.value).length;
  }, [old, step.value, threshold.value]);
  const now = languagesNow.value.length;
  const differ = by.filter((d) => d > 0.05).length;
  const most = by.map((d, v) => ({ d, v })).sort((a, b) => b.d - a.d || a.v - b.v)[0]!;
  const here = snapshotAt(w.chronicles[most.v]!, step.value);
  const there = snapshotAt(old.chronicles[most.v]!, step.value);
  const samples =
    here && there
      ? COMMON.filter((s) => here.forms[s]!.word.key !== there.forms[s]!.word.key).slice(0, 5)
      : [];
  if (step.value <= first) return <p>Move the timeline past {first * STEP_YEARS} to see what came of it.</p>;
  return (
    <>
      <p>
        By {step.value * STEP_YEARS}, {differ} of {w.chronicles.length} villages speak differently from how they
        would have, and there {now === 1 ? 'is 1 language' : `are ${now} languages`} instead of {before}.
      </p>
      <div class="toggle" role="group" aria-label="The map shows">
        <button type="button" aria-pressed={compare.value} onClick={() => (compare.value = true)}>
          What changed
        </button>
        <button type="button" aria-pressed={!compare.value} onClick={() => (compare.value = false)}>
          Languages
        </button>
      </div>
      {samples.length > 0 && (
        <>
          <p>
            Nowhere more than in{' '}
            <LinkButton onClick={() => open({ kind: 'village', id: most.v })}>{nameOf(most.v)}</LinkButton>:
          </p>
          <table class="twin">
            <thead>
              <tr>
                <th scope="col">
                  <span class="hidden">Meaning</span>
                </th>
                <th scope="col">Would have been</th>
                <th scope="col">Is</th>
                <th>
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

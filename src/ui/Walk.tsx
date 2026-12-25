import { computed, signal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { type World, formAt } from '../core/history.ts';
import { type Crossing, crossing, longWalk, villagesAlong } from '../core/routes.ts';
import type { Point } from '../core/terrain.ts';
import { toRoman } from '../core/phon.ts';
import { Hear, LinkButton, Spell } from './Word.tsx';
import { hush, lineOf, talk } from './sound.ts';
import { drawing, nameOf, open, panel, pause, replace, step, world } from './store.ts';

/** The line under the finger while a route is being drawn. */
export const pen = signal<Point[]>([]);

export function startWalk(slot: number): void {
  open({ kind: 'walk', slot, way: longWalk(world.value!, step.value, Math.random()) });
}

/** Turns a drawn line into a walk; a mere dab on the map leaves the old one alone. */
export function finishWalk(line: Point[]): void {
  drawing.value = false;
  const p = panel.value;
  const w = world.value;
  if (p?.kind !== 'walk' || !w) return;
  const way = villagesAlong(line, w.places.villages, (id) => {
    const f = w.chronicles[id]!.founded;
    return f >= 0 && f <= step.value;
  });
  if (way.length > 1) replace({ ...p, way });
}

/** The stops of a walk that are lived in at the time on show, with the word used there. */
const stopsOf = (w: World, slot: number, way: readonly number[]) =>
  way.flatMap((id) => {
    const form = formAt(w, id, slot, step.value);
    return form ? [{ id, form }] : [];
  });

const walkId = (slot: number, way: number[]) => `walk${slot}/${way.join('.')}`;

/** What the map shows of a walk: the way, and where the walker is. */
export const walkSceneNow = computed(() => {
  const p = panel.value;
  const w = world.value;
  if (p?.kind !== 'walk' || !w) return {};
  if (drawing.value) return { route: pen.value };
  const at = lineOf(walkId(p.slot, p.way));
  const stops = stopsOf(w, p.slot, p.way).map((s) => s.id);
  const points = stops.map((id): Point => [w.places.villages[id]!.x, w.places.villages[id]!.y]);
  return { route: points, marked: stops, selected: stops[at] ?? null };
});
export const walkScene = () => walkSceneNow.value;

function Border({ between }: { between: Crossing }) {
  if (between.kind === 'same') return null;
  if (between.kind === 'word') return <p class="border strong">A different word altogether</p>;
  const { gained, left } = between;
  const list = (forms: typeof gained) =>
    forms.map((f, i) => (
      <span key={f.wave!.id}>
        {i > 0 && ', '}
        <LinkButton onClick={() => open({ kind: 'wave', id: f.wave!.id })}>{f.wave!.law!.name}</LinkButton>
      </span>
    ));
  return (
    <p class="border">
      {gained.length > 0 && <>From here on: {list(gained)}. </>}
      {left.length > 0 && <>No longer: {list(left)}.</>}
      {gained.length + left.length === 0 &&
        (between.order ? 'The same changes, in another order' : 'The same word, reshaped along the way')}
    </p>
  );
}

export function WalkPanel({ slot, way }: { slot: number; way: number[] }) {
  const w = world.value!;
  const stops = stopsOf(w, slot, way);
  const name = walkId(slot, way);
  const now = lineOf(name);
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (now >= 0) list.current?.children[now]?.scrollIntoView({ block: 'nearest' });
  }, [now]);
  // The words of another year are not the ones on show.
  useEffect(() => () => void (lineOf(name) >= 0 && hush()), [name, step.value]);
  const lines = stops.map(({ id, form }) => ({ words: [form.word], place: id }));
  if (drawing.value) {
    return (
      <>
        <p>Draw a line across the map with one finger. You’ll pass through every village it touches.</p>
        <button type="button" class="btn" onClick={() => (drawing.value = false)}>
          Keep the old route
        </button>
      </>
    );
  }
  return (
    <>
      <div class="chips">
        <button
          type="button"
          class="btn primary"
          onClick={() => {
            pause();
            void talk(name, lines, 120);
          }}
        >
          {now >= 0 ? 'Stop' : 'Walk and listen'}
        </button>
        <button type="button" class="btn" onClick={() => (drawing.value = true)}>
          Draw a route
        </button>
        <button
          type="button"
          class="btn"
          onClick={() => replace({ kind: 'walk', slot, way: longWalk(w, step.value, Math.random()) })}
        >
          Another walk
        </button>
      </div>
      <ol ref={list} class="rows walk">
        {stops.map(({ id, form }, i) => {
          const before = stops[i - 1];
          return (
            <li key={id} class={now === i ? 'said' : ''}>
              {before && <Border between={crossing(before.form, form)} />}
              <div class="with-hear">
                <button type="button" onClick={() => open({ kind: 'word', slot, place: id })}>
                  <span class="gloss-en">{nameOf(id)}</span>
                  <Spell word={form.word} both />
                </button>
                <Hear id={`${name}/${id}`} lines={[lines[i]!]} what={toRoman(form.word)} />
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

import { effect, useSignal } from '@preact/signals';
import { useEffect, useMemo, useRef } from 'preact/hooks';
import { SLOTS } from '../core/concepts.ts';
import { STEPS, STEP_YEARS } from '../core/history.ts';
import { chosen } from '../core/writing.ts';
import { longer } from '../core/edits.ts';
import type { Point } from '../core/terrain.ts';
import { PanelBody, panelTitle } from './Panels.tsx';
import { atPresent, pointAt, puzzleLens, puzzleScene } from './Puzzles.tsx';
import { compare, finishSketch, sketchScene } from './WhatIf.tsx';
import { missingAt } from './Workbench.tsx';
import { finishWalk, pen, walkScene } from './Walk.tsx';
import { toldAt } from './Tale.tsx';
import { partNow } from './Story.tsx';
import { Atlas, type Lens } from './atlas.ts';
import { MapView } from './mapview.ts';
import {
  type Panel,
  changed,
  closePanel,
  drawing,
  edits,
  go,
  grammar,
  goBack,
  ipaFirst,
  languageOf,
  languagesNow,
  literacy,
  linkFor,
  open,
  openLink,
  palette,
  panel,
  panels,
  pause,
  play,
  playing,
  progress,
  replace,
  seed,
  step,
  story,
  storyTo,
  time,
  world,
} from './store.ts';
import { keep, saved } from './saves.ts';
import { hush } from './sound.ts';
import { chartTheme, isDark } from './theme.ts';
import { updateReady } from './update.ts';

function lensFor(p: Panel | null): Lens {
  const told = partNow()?.view;
  // The map shows what the page about it would show.
  if (told?.kind === 'word' || told?.kind === 'wave' || told?.kind === 'grammar' || told?.kind === 'writing') p = told;
  if (p?.kind === 'word' || p?.kind === 'walk') return { kind: 'word', slot: p.slot };
  if (p?.kind === 'wave') {
    const wave = world.value?.waves.find((w) => w.id === p.id);
    if (wave) return { kind: 'wave', wave };
  }
  if (p?.kind === 'writing' && literacy.value) {
    const { script, letter } = chosen(literacy.value, p, step.value);
    return { kind: 'writing', literacy: literacy.value, script: script.id, letter };
  }
  if (p?.kind === 'grammar' && grammar.value) return { kind: 'grammar', grammar: grammar.value, piece: p.piece ?? 'the' };
  if (p?.kind === 'whatif' && compare.value && changed.value) return { kind: 'changed', by: changed.value };
  const asked = puzzleLens();
  if (asked !== null) return { kind: 'word', slot: asked };
  return { kind: 'speech', languages: languagesNow.value, languageOf: languageOf.value };
}

const selectedPlace = (p: Panel | null): number | null =>
  p?.kind === 'story'
    ? (partNow()?.places[0] ?? null)
    :
  p?.kind === 'village'
    ? p.id
    : p?.kind === 'word' || p?.kind === 'writing' || p?.kind === 'grammar'
      ? (p.place ?? null)
      : p?.kind === 'tale' && world.value
        ? toldAt(p)
        : p?.kind === 'compare'
          ? p.b
          : missingAt(p);

const marked = (): readonly number[] => {
  const p = panel.value;
  if (p?.kind === 'compare') return [p.a, p.b];
  const one = selectedPlace(p);
  return partNow()?.places ?? (one === null ? [] : [one]);
};

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const side = useRef<HTMLElement>(null);
  const dock = useRef<HTMLElement>(null);
  const tall = useSignal(false);

  useEffect(() => {
    ipaFirst.value = saved.peek().ipa;
    // Without a link, go back to where things were left.
    const link = location.hash || saved.peek().last;
    openLink(link, !link);
    const follow = () => {
      if (location.hash !== linkFor()) openLink(location.hash);
      // The address must always name what is on show, so that it can be copied.
      if (world.value) history.replaceState(null, '', linkFor());
    };
    addEventListener('hashchange', follow);
    // Keep the address shareable, but wait for things to settle: Safari throws if it changes more
    // than a hundred times in half a minute, which dragging the timeline easily does.
    let settling = 0;
    const stop = effect(() => {
      clearTimeout(settling);
      if (!world.value || playing.value) return;
      const link = linkFor();
      settling = window.setTimeout(() => {
        history.replaceState(null, '', link);
        if (saved.peek().last !== link) keep((s) => ({ ...s, last: link }));
      }, 200);
    });
    return () => {
      clearTimeout(settling);
      removeEventListener('hashchange', follow);
      stop();
    };
  }, []);

  useEffect(() => {
    const map = new MapView(canvas.current!);
    view.current = map;
    let atlas: Atlas | null = null;
    // The canvas draws with fonts the page may not have asked for yet.
    void Promise.all([
      document.fonts.load('italic 16px "Isogloss Serif"', 'aə'),
      document.fonts.load('500 16px "Isogloss Sans"'),
    ]).then(() => {
      atlas?.refresh();
      map.invalidate();
    });

    map.draw = (ctx, px) => {
      const w = world.peek();
      const colours = palette.peek();
      if (!w || !colours || !atlas) return;
      atlas.draw(ctx, px, chartTheme.peek(), {
        lens: lensFor(panel.peek()),
        time: time.peek(),
        palette: colours,
        selected: marked(),
        ipa: ipaFirst.peek(),
        dark: isDark.peek(),
        edits: edits.peek(),
        moving: playing.peek(),
        ...walkScene(),
        ...sketchScene(),
        ...puzzleScene(),
      });
    };
    map.onTap = (at, px) => {
      const { time: year = time.peek(), faded } = puzzleScene();
      const hit = atlas?.villageAt(at, 30 * px, Math.floor(year), faded);
      if (hit === null || hit === undefined) return;
      const p = panel.peek();
      // While a word or a letter is on the map, tapping compares villages instead of leaving it.
      if (p?.kind === 'word' || p?.kind === 'writing' || p?.kind === 'grammar' || p?.kind === 'tale') {
        replace({ ...p, place: hit });
      } else if (p?.kind === 'compare') {
        if (hit !== p.a) replace({ ...p, b: hit });
      } else if (p?.kind === 'puzzle') pointAt(hit);
      else open({ kind: 'village', id: hit });
    };

    /** The stroke being drawn; null between strokes, and after one was cancelled. */
    let line: Point[] | null = null;
    const stops = [
      effect(() => {
        line = null;
        pen.value = [];
        map.onDraw = drawing.value
          ? (at, phase) => {
              if (phase === 'start') line = [];
              else if (phase === 'cancel') line = null;
              if (line) line = longer(line, at, phase === 'end');
              pen.value = line ?? [];
              if (!line || phase !== 'end') return;
              if (panel.peek()?.kind === 'whatif') finishSketch(line);
              else finishWalk(line);
            }
          : null;
      }),
      effect(() => {
        if (panel.value?.kind !== 'walk' && panel.value?.kind !== 'whatif') drawing.value = false;
        // Drawing needs the map in view.
        if (drawing.value) tall.value = false;
      }),
      effect(() => {
        // What was being said belongs to what was on show, and to its year. Once grammar is known,
        // sentences are said another way.
        void [world.value, panel.value, step.value, grammar.value];
        hush();
      }),
      effect(() => {
        const w = world.value;
        atlas = w ? new Atlas(w) : null;
        if (w) map.fit();
      }),
      effect(() => {
        // Everything the picture depends on.
        void [world.value, time.value, languagesNow.value, ipaFirst.value, panel.value];
        void [walkScene(), sketchScene(), edits.value, compare.value, changed.value, playing.value, puzzleScene(), puzzleLens(), drawing.value, literacy.value, grammar.value, story.value];
        map.background = chartTheme.value.sea;
        map.invalidate();
      }),
    ];

    const measure = () => {
      const box = canvas.current!.getBoundingClientRect();
      const d = dock.current!.getBoundingClientRect();
      const s = side.current?.getBoundingClientRect();
      const beside = s && s.top < box.top + 40;
      map.setInsets({
        top: 70,
        left: 0,
        right: beside ? box.right - s.left : 0,
        bottom: box.bottom - (s && !beside ? s.top : d.top),
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(dock.current!);
    observer.observe(canvas.current!);
    const watchPanel = effect(() => {
      const id = selectedPlace(panel.value);
      const telling = panel.value?.kind === 'story';
      const v = id === null ? undefined : world.peek()?.places.villages[id];
      requestAnimationFrame(() => {
        if (side.current) observer.observe(side.current);
        // The panel has taken its space by now; only then is it known what it covers.
        measure();
        // The story is about the whole island, so all of it stays in view.
        if (telling) map.fit();
        else if (v) map.reveal([v.x, v.y]);
      });
    });
    return () => {
      stops.forEach((s) => s());
      watchPanel();
      observer.disconnect();
      map.destroy();
    };
  }, []);

  const p = panel.value;
  const w = world.value;
  return (
    <main class={`app${p ? ' with-panel' : ''}${tall.value ? ' tall' : ''}`}>
      <canvas ref={canvas} class="map" tabIndex={0} role="img" aria-label={mapLabel(p)} />
      <header class="cartouche">
        <h1>Isogloss</h1>
        <p>
          {w ? <Tally /> : progress.value > 0 ? 'Three thousand years pass' : 'Charting an island'}
        </p>
      </header>
      <nav class="corner" aria-label="App">
        <button type="button" class="btn" disabled={!w} onClick={() => (p?.kind === 'story' ? closePanel() : storyTo(0))}>
          Story
        </button>
        <button type="button" class="btn" disabled={!w} onClick={() => go({ kind: 'world' })}>
          World
        </button>
      </nav>

      {p && w && (
        <aside ref={side} class="panel" aria-label={panelTitle(p)} key="panel">
          <div class="panel-head">
            {panels.value.length > 1 && (
              <button type="button" class="icon" aria-label="Back" onClick={goBack}>
                <Icon d="M15 5l-7 7 7 7" />
              </button>
            )}
            <h2>{panelTitle(p)}</h2>
            <button
              type="button"
              class="icon grow"
              aria-label={tall.value ? 'Show more of the map' : 'Show more of the panel'}
              onClick={() => (tall.value = !tall.value)}
            >
              <Icon d={tall.value ? 'M5 9l7 7 7-7' : 'M5 15l7-7 7 7'} />
            </button>
            <button type="button" class="icon" aria-label="Close" onClick={closePanel}>
              <Icon d="M6 6l12 12M18 6L6 18" />
            </button>
          </div>
          <ScrollBody panel={p} />
        </aside>
      )}

      <footer ref={dock} class="dock">
        <Timeline />
        <nav class="tabs" aria-label="Explore">
          {(
            [
              ['Words', { kind: 'words' }],
              ['Changes', { kind: 'waves' }],
              ['Languages', { kind: 'languages' }],
              ['Writing', { kind: 'writing' }],
              ['Puzzles', { kind: 'puzzles' }],
            ] as [string, Panel][]
          ).map(([label, to]) => (
            <button
              key={label}
              type="button"
              aria-pressed={panels.value[0]?.kind === to.kind}
              disabled={!w}
              onClick={() => go(to)}
            >
              {label}
            </button>
          ))}
        </nav>
      </footer>

      {updateReady.value && (
        <div class="toast" role="status">
          <span>A new version is ready.</span>
          <button type="button" class="btn" onClick={updateReady.value}>
            Reload
          </button>
        </div>
      )}
    </main>
  );
}

function ScrollBody({ panel: p }: { panel: Panel }) {
  const box = useRef<HTMLDivElement>(null);
  // Looking at the same thing in another village keeps the place on the page.
  const id =
    p.kind === 'word'
      ? `word${p.slot}`
      : p.kind === 'tale'
        ? `tale${p.line ?? ''}`
        : p.kind === 'walk' || p.kind === 'writing' || p.kind === 'grammar'
          ? p.kind
          : JSON.stringify(p);
  useEffect(() => box.current?.scrollTo(0, 0), [id]);
  return (
    <div ref={box} class="panel-body" tabIndex={0} role="region" aria-label={panelTitle(p)}>
      <PanelBody panel={p} />
    </div>
  );
}

function mapLabel(p: Panel | null): string {
  if (!world.value) return 'Map of the island, still being drawn';
  const told = partNow()?.view;
  if (told && told.kind !== 'speech') p = told;
  const what =
    p?.kind === 'word' || p?.kind === 'walk'
      ? `how people say ${SLOTS[p.slot]!.gloss}`
      : p?.kind === 'wave'
        ? `how far “${panelTitle(p)}” has spread`
        : p?.kind === 'writing'
          ? 'how people write'
          : p?.kind === 'grammar'
            ? 'where a piece of grammar has grown'
            : 'what people speak';
  return `Map of world ${seed.value} showing ${what}. Arrow keys pan, plus and minus zoom.`;
}

function Tally() {
  const n = languagesNow.value.length;
  return (
    <>
      Year {step.value * STEP_YEARS}, {n} {n === 1 ? 'language' : 'languages'}
    </>
  );
}

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  );
}

function Timeline() {
  const w = world.value;
  // How much was changing when: the number of new sound laws in each stretch of 100 years.
  const bars = useMemo(() => {
    const out = new Array<number>(STEPS / 4).fill(0);
    for (const x of w?.waves ?? []) {
      if (x.kind === 'sound') out[Math.min(out.length - 1, Math.floor(x.step / 4))]!++;
    }
    const top = Math.max(1, ...out);
    return out.map((v) => v / top);
  }, [w]);
  if (!w) {
    return (
      <div class="timeline">
        <progress value={progress.value} max={1} aria-label="Growing the world" />
      </div>
    );
  }
  const held = atPresent.value;
  const now = held ? STEPS : step.value;
  return (
    <div class="timeline">
      <button
        type="button"
        class="icon play"
        disabled={held}
        aria-label={playing.value ? 'Pause' : 'Play history'}
        onClick={() => (playing.value ? pause() : play())}
      >
        <Icon d={playing.value ? 'M8 5v14M16 5v14' : 'M8 5l11 7-11 7z'} />
      </button>
      <div class="track">
        <svg viewBox={`0 0 ${bars.length} 1`} preserveAspectRatio="none" aria-hidden="true">
          {bars.map((v, i) => (
            <rect key={i} x={i + 0.15} width="0.7" y={1 - v} height={v} class={i * 4 <= now ? 'past' : ''} />
          ))}
        </svg>
        <input
          type="range"
          min="0"
          max={STEPS}
          step="1"
          value={now}
          disabled={held}
          aria-label="Year"
          aria-valuetext={`Year ${now * STEP_YEARS}`}
          onInput={(e) => {
            playing.value = false;
            time.value = Number(e.currentTarget.value);
          }}
        />
      </div>
      <output>{now * STEP_YEARS}</output>
    </div>
  );
}

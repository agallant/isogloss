import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';
import { makeTerrain } from '../core/terrain.ts';
import { About } from './About.tsx';
import { buildChart, drawLandDetail, drawSea } from './chart.ts';
import { MapView } from './mapview.ts';
import { chartTheme, onThemeChange } from './theme.ts';
import { updateReady } from './update.ts';

const newSeed = () => 1 + Math.floor(Math.random() * 99999);

function seedFromUrl(): number | null {
  const seed = Number(new URLSearchParams(location.hash.slice(1)).get('w'));
  return Number.isInteger(seed) && seed > 0 && seed <= 999999 ? seed : null;
}

const seed = signal(seedFromUrl() ?? newSeed());

export function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<MapView | null>(null);
  const about = useSignal(false);

  useEffect(() => {
    const map = new MapView(canvas.current!);
    view.current = map;
    map.setInsets({ top: 76, right: 0, bottom: 84, left: 0 });
    void document.fonts?.ready.then(() => map.invalidate());
    const off = onThemeChange(() => {
      map.background = chartTheme().sea;
      map.invalidate();
    });
    // Following a shared link while the app is open changes only the fragment.
    const follow = () => {
      const next = seedFromUrl();
      if (next !== null) seed.value = next;
      // The address must always name the world on show, so that it can be copied.
      else history.replaceState(null, '', `#w=${seed.value}`);
    };
    addEventListener('hashchange', follow);
    return () => {
      off();
      removeEventListener('hashchange', follow);
      map.destroy();
    };
  }, []);

  useEffect(() => {
    const map = view.current!;
    const chart = buildChart(makeTerrain(seed.value));
    history.replaceState(null, '', `#w=${seed.value}`);
    map.draw = (ctx, px) => {
      const theme = chartTheme();
      drawSea(ctx, chart, theme, px);
      ctx.fillStyle = theme.land;
      ctx.fill(chart.coast, 'evenodd');
      drawLandDetail(ctx, chart, theme, px);
    };
    map.background = chartTheme().sea;
    map.fit();
  }, [seed.value]);

  return (
    <main class="app">
      <canvas
        ref={canvas}
        class="map"
        tabIndex={0}
        role="img"
        aria-label={`Chart of world ${seed.value}. Arrow keys pan, plus and minus zoom.`}
      />
      <header class="cartouche">
        <h1>Isogloss</h1>
        <p>World {seed.value}</p>
      </header>
      <nav class="corner" aria-label="App">
        <button type="button" class="btn" onClick={() => (about.value = true)}>
          About
        </button>
      </nav>
      <footer class="dock">
        <button type="button" class="btn primary" onClick={() => (seed.value = newSeed())}>
          Chart another world
        </button>
      </footer>
      {updateReady.value && (
        <div class="toast" role="status">
          <span>A new version is ready.</span>
          <button type="button" class="btn" onClick={updateReady.value}>
            Reload
          </button>
        </div>
      )}
      {about.value && <About onClose={() => (about.value = false)} />}
    </main>
  );
}

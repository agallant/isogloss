import { chance } from '../core/rng.ts';
import {
  type Line,
  type Point,
  type Terrain,
  WORLD_H,
  WORLD_W,
  coastlines,
  contour,
  rivers,
} from '../core/terrain.ts';
import type { ChartTheme } from './theme.ts';

export function toPath(lines: Line[], into = new Path2D()): Path2D {
  for (const line of lines) {
    line.forEach(([x, y], i) => (i ? into.lineTo(x, y) : into.moveTo(x, y)));
  }
  return into;
}

/** The parts of the map that never change once the terrain exists. */
export interface Chart {
  coast: Path2D;
  contours: { path: Path2D; high: boolean }[];
  rivers: { path: Path2D; width: number }[];
  hachures: Path2D;
  soundings: { x: number; y: number; depth: string }[];
  rose: Point;
}

export function buildChart(t: Terrain): Chart {
  const contours = [0.24, 0.42, 0.6, 0.78].map((level, k) => ({
    path: toPath(contour(t, level)),
    high: k >= 2,
  }));

  // Short strokes down the slope of steep ground, the old engravers' way of drawing mountains.
  const hachures = new Path2D();
  for (let i = 0; i < t.n; i++) {
    if (!t.land[i] || t.elev[i]! < 0.4) continue;
    for (let k = 0; k < 3; k++) {
      let gx = 0;
      let gy = 0;
      for (const j of t.neighbours[i]!) {
        gx += (t.x[j]! - t.x[i]!) * (t.elev[i]! - t.elev[j]!);
        gy += (t.y[j]! - t.y[i]!) * (t.elev[i]! - t.elev[j]!);
      }
      const len = Math.hypot(gx, gy);
      if (len < 2) continue;
      const x = t.x[i]! + (chance(t.seed, i, k, 1) - 0.5) * 15;
      const y = t.y[i]! + (chance(t.seed, i, k, 2) - 0.5) * 15;
      const s = Math.min(9, 3 + len * 0.35) / len;
      hachures.moveTo(x, y);
      hachures.lineTo(x + gx * s, y + gy * s);
    }
  }

  const soundings: Chart['soundings'] = [];
  for (let i = 0; i < t.n; i++) {
    if (t.land[i] || t.elev[i]! > -0.12 || chance(t.seed, i, 5) > 0.09) continue;
    const depth = Math.round(4 + (t.elev[i]! * -9) ** 2 + chance(t.seed, i, 6) * 6);
    soundings.push({ x: t.x[i]!, y: t.y[i]!, depth: String(depth) });
  }

  const corners: Point[] = [
    [130, 130],
    [WORLD_W - 130, 130],
    [130, WORLD_H - 130],
    [WORLD_W - 130, WORLD_H - 130],
  ];
  const room = ([cx, cy]: Point) => {
    let best = Infinity;
    for (let i = 0; i < t.n; i++) {
      if (t.land[i]) best = Math.min(best, Math.hypot(t.x[i]! - cx, t.y[i]! - cy));
    }
    return best;
  };
  const rose = corners.sort((a, b) => room(b) - room(a))[0]!;

  return {
    coast: toPath(coastlines(t)),
    contours,
    rivers: rivers(t).map((r) => ({
      path: toPath([r.line]),
      width: Math.min(3.2, 0.7 + Math.sqrt(r.flow) * 0.13),
    })),
    hachures,
    soundings,
    rose,
  };
}

/** Draws the water. The context is in world units; `px` is the size of one screen pixel. */
export function drawSea(ctx: CanvasRenderingContext2D, chart: Chart, theme: ChartTheme, px: number) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Wide strokes centred on the coast read as depth bands once land covers their inner half.
  const bands = [64, 38, 16];
  bands.forEach((width, k) => {
    ctx.strokeStyle = theme.shoal[k]!;
    ctx.lineWidth = width;
    ctx.stroke(chart.coast);
  });

  ctx.strokeStyle = theme.faint;
  ctx.lineWidth = px;
  ctx.beginPath();
  for (let x = 0; x <= WORLD_W; x += 200) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, WORLD_H);
  }
  for (let y = 0; y <= WORLD_H; y += 200) {
    ctx.moveTo(0, y);
    ctx.lineTo(WORLD_W, y);
  }
  ctx.stroke();

  drawRose(ctx, chart.rose, theme);

  ctx.fillStyle = theme.ink;
  ctx.globalAlpha = 0.42;
  // Legible at any zoom: when the numerals would crowd, enlarge them and show fewer.
  const size = Math.max(10, 9 * px);
  const every = Math.max(1, Math.round((size / 10) ** 2));
  ctx.font = `italic ${size}px "Isogloss Serif", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  chart.soundings.forEach((s, i) => {
    if (i % every) return;
    if (Math.hypot(s.x - chart.rose[0], s.y - chart.rose[1]) > 92) ctx.fillText(s.depth, s.x, s.y);
  });
  ctx.globalAlpha = 1;
}

/** Draws relief, rivers and the shoreline over whatever the land has been filled with. */
export function drawLandDetail(
  ctx: CanvasRenderingContext2D,
  chart: Chart,
  theme: ChartTheme,
  px: number,
) {
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = theme.relief;
  ctx.lineWidth = 0.8;
  ctx.globalAlpha = 0.8;
  for (const c of chart.contours) ctx.stroke(c.path);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1.2;
  ctx.stroke(chart.hachures);
  ctx.strokeStyle = theme.river;
  for (const r of chart.rivers) {
    ctx.lineWidth = r.width;
    ctx.stroke(r.path);
  }
  ctx.strokeStyle = theme.ink;
  ctx.lineWidth = Math.max(1.1, 1.2 * px);
  ctx.stroke(chart.coast);
}

function drawRose(ctx: CanvasRenderingContext2D, [cx, cy]: Point, theme: ChartTheme) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = theme.magenta;
  ctx.fillStyle = theme.magenta;
  ctx.globalAlpha = 0.62;
  ctx.lineWidth = 0.8;
  for (const r of [78, 54]) {
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.beginPath();
  for (let d = 0; d < 360; d += 5) {
    const a = (d * Math.PI) / 180;
    const len = d % 30 === 0 ? 11 : d % 10 === 0 ? 7 : 4;
    ctx.moveTo(Math.sin(a) * 78, -Math.cos(a) * 78);
    ctx.lineTo(Math.sin(a) * (78 - len), -Math.cos(a) * (78 - len));
    if (d % 10 === 0) {
      ctx.moveTo(Math.sin(a) * 54, -Math.cos(a) * 54);
      ctx.lineTo(Math.sin(a) * 50, -Math.cos(a) * 50);
    }
  }
  ctx.moveTo(0, 46);
  ctx.lineTo(0, -40);
  ctx.moveTo(-46, 0);
  ctx.lineTo(46, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, -50);
  ctx.lineTo(5, -34);
  ctx.lineTo(-5, -34);
  ctx.fill();
  ctx.restore();
}

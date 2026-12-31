import { type Grammar, type Piece, Stage, grammarAt } from '../core/grammar.ts';
import type { Language, Palette } from '../core/analysis.ts';
import { wordLikeness } from '../core/analysis.ts';
import { type Literacy, LEGIBLE, pageAt, pathOf, shapeDistance } from '../core/writing.ts';
import { type Edit, evenly } from '../core/edits.ts';
import { NAME_SLOT } from '../core/concepts.ts';
import { type Wave, type World, snapshotAt } from '../core/history.ts';
import { type Word, capitalised, toIpa, toRoman } from '../core/phon.ts';
import { type Line, type Point, borderLines, smoothLine } from '../core/terrain.ts';
import { type Chart, buildChart, drawLandDetail, drawSea, toPath } from './chart.ts';
import { kindColour, oklch, speechColour } from './colour.ts';
import type { ChartTheme } from './theme.ts';

/** What the map is showing. */
export type Lens =
  | { kind: 'speech'; languages: Language[]; languageOf: Int16Array }
  | { kind: 'word'; slot: number }
  | { kind: 'wave'; wave: Wave }
  | { kind: 'writing'; literacy: Literacy; script: number; letter: number }
  | { kind: 'changed'; by: readonly number[] }
  | { kind: 'grammar'; grammar: Grammar; piece: Piece }
  | { kind: 'plain' };

export interface Scene {
  lens: Lens;
  time: number;
  palette: Palette;
  /** Villages to point out, the most important first. */
  selected: readonly number[];
  ipa: boolean;
  dark: boolean;
  /** Villages to mark in addition, such as the stops on a walk. */
  marked?: readonly number[];
  /** Time is running, so speed matters more than the last bit of finish. */
  moving?: boolean;
  /** Changes made to the land, drawn from the time they happen. */
  edits?: readonly Edit[];
  /** Villages to fade, as when they have been ruled out. */
  faded?: ReadonlySet<number>;
  /** A line to draw between places, as for a walk. */
  route?: Point[];
  hideNames?: boolean;
}

interface Tinted {
  fills: (string | null)[];
  lines: { path: Path2D; strong: boolean }[];
}

/** A picture of part of the map, redrawn only when the view of it changes. */
class Layer {
  private canvas: HTMLCanvasElement | null = null;
  private key = '';

  clear(): void {
    this.key = '';
  }

  draw(
    ctx: CanvasRenderingContext2D,
    look: string,
    paint: (ctx: CanvasRenderingContext2D) => void,
  ): void {
    const { width, height } = ctx.canvas;
    const m = ctx.getTransform();
    const key = [look, width, height, m.a, m.e, m.f].join();
    this.canvas ??= document.createElement('canvas');
    if (key !== this.key) {
      this.key = key;
      this.canvas.width = width;
      this.canvas.height = height;
      const own = this.canvas.getContext('2d')!;
      own.setTransform(m);
      paint(own);
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.canvas, 0, 0);
    ctx.restore();
  }
}

type Font = (px: number) => string;
const serif: Font = (px) => `italic ${px}px "Isogloss Serif", serif`;
const sans: Font = (px) => `500 ${px}px "Isogloss Sans", sans-serif`;

/** Draws one world: the chart underneath, and what people speak on top. */
export class Atlas {
  readonly chart: Chart;
  private readonly lands: Path2D[];
  private cache: { key: string; tint: Tinted } | null = null;
  private readonly sea = new Layer();
  private readonly relief = new Layer();
  private readonly names = new Map<string, string>();

  constructor(readonly world: World) {
    const { terrain, places } = world;
    this.chart = buildChart(terrain);
    this.lands = places.villages.map(() => new Path2D());
    terrain.polygons.forEach((poly, i) => {
      const owner = places.owner[i]!;
      if (owner < 0 || poly.length < 3) return;
      const path = this.lands[owner]!;
      poly.forEach(([x, y], k) => (k ? path.lineTo(x, y) : path.moveTo(x, y)));
      path.closePath();
    });
  }

  /** The next picture is drawn afresh, as after a font has loaded. */
  refresh(): void {
    this.sea.clear();
    this.relief.clear();
  }

  private nameOf(id: number, step: number): string {
    const { word } = snapshotAt(this.world.chronicles[id]!, step)!.forms[NAME_SLOT]!;
    let name = this.names.get(word.key);
    if (name === undefined) this.names.set(word.key, (name = capitalised(word)));
    return name;
  }

  /** The settled village nearest to a point, if one is close enough to mean. */
  villageAt([x, y]: Point, reach: number, step: number, faded?: ReadonlySet<number>): number | null {
    let best: number | null = null;
    let least = reach;
    for (const v of this.world.places.villages) {
      if (this.world.chronicles[v.id]!.founded > step || faded?.has(v.id)) continue;
      const d = Math.hypot(v.x - x, v.y - y);
      if (d < least) {
        least = d;
        best = v.id;
      }
    }
    return best;
  }

  draw(ctx: CanvasRenderingContext2D, px: number, theme: ChartTheme, scene: Scene | null): void {
    // Water and relief only change when the map moves, so they are kept as pictures.
    this.sea.draw(ctx, `${theme.dark}`, (c) => drawSea(c, this.chart, theme, px));
    ctx.save();
    ctx.clip(this.chart.coast, 'evenodd');
    ctx.fillStyle = theme.land;
    ctx.fill(this.chart.coast, 'evenodd');
    if (scene) this.drawPeople(ctx, px, scene);
    ctx.restore();
    this.relief.draw(ctx, `${theme.dark}`, (c) => drawLandDetail(c, this.chart, theme, px));
    if (scene) {
      this.drawEdits(ctx, px, theme, scene);
      this.drawLines(ctx, px, theme, scene);
      this.drawVillages(ctx, px, theme, scene);
    }
  }

  private drawEdits(ctx: CanvasRenderingContext2D, px: number, theme: ChartTheme, scene: Scene) {
    // The later on top: a road bridges an older strait, and a newer strait breaks a road.
    for (const e of [...(scene.edits ?? [])].sort((a, b) => a.step - b.step)) {
      if (e.step > scene.time) continue;
      const path = toPath([smoothLine(e.line)]);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (e.kind === 'strait') {
        ctx.clip(this.chart.coast, 'evenodd');
        for (const [width, colour] of [
          [22, theme.ink],
          [18, theme.sea],
        ] as const) {
          ctx.lineWidth = width;
          ctx.strokeStyle = colour;
          ctx.stroke(path);
        }
      } else if (e.kind === 'road') {
        for (const [width, colour] of [
          [Math.max(7, 5 * px), theme.ink],
          [Math.max(4, 2.6 * px), theme.halo],
        ] as const) {
          ctx.lineWidth = width;
          ctx.strokeStyle = colour;
          ctx.stroke(path);
        }
      } else {
        ctx.clip(this.chart.coast, 'evenodd');
        // Peaks, side by side, as old maps drew them.
        const size = 15;
        ctx.lineWidth = Math.max(1.6, 1.3 * px);
        ctx.strokeStyle = theme.ink;
        ctx.fillStyle = theme.land;
        ctx.beginPath();
        for (const [cx, cy] of evenly(e.line, size * 1.15)) {
          ctx.moveTo(cx - size * 0.8, cy + size * 0.5);
          ctx.lineTo(cx, cy - size * 0.8);
          ctx.lineTo(cx + size * 0.8, cy + size * 0.5);
        }
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  private drawPeople(ctx: CanvasRenderingContext2D, px: number, scene: Scene) {
    const step = Math.floor(scene.time);
    const part = scene.time - step;
    ctx.lineWidth = Math.max(1, px);
    ctx.lineJoin = 'round';
    const paint = (v: number, colour: string, alpha: number) => {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = colour;
      ctx.fill(this.lands[v]!);
      // Covers the hairline seams between neighbouring cells of one colour.
      // Costly, and too fine to notice while things move.
      if (alpha === 1 && !scene.moving) {
        ctx.strokeStyle = colour;
        ctx.stroke(this.lands[v]!);
      }
    };
    if (scene.lens.kind === 'speech' || scene.lens.kind === 'plain') {
      this.world.chronicles.forEach((c, v) => {
        const age = scene.time - c.founded;
        if (age < 0) return;
        const a = scene.palette.at(v, step);
        const b = scene.palette.at(v, step + 1);
        const mix = a.map((x, k) => x + (b[k]! - x) * part) as [number, number, number];
        paint(v, speechColour(mix, scene.dark), Math.min(1, 0.25 + age * 0.4));
      });
    } else {
      this.tint(scene).fills.forEach((colour, v) => {
        if (colour) paint(v, colour, 1);
      });
    }
    for (const v of scene.faded ?? []) paint(v, scene.dark ? 'rgb(27, 36, 41)' : 'rgb(236, 233, 224)', 0.86);
    ctx.globalAlpha = 1;
  }

  private tint(scene: Scene): Tinted {
    const step = Math.floor(scene.time);
    const { lens } = scene;
    if (lens.kind === 'changed') return this.makeTint(scene, step);
    const id =
      lens.kind === 'word'
        ? lens.slot
        : lens.kind === 'wave'
          ? lens.wave.id
          : lens.kind === 'speech'
            ? lens.languages.map((l) => l.villages.join('.')).join('|')
            : lens.kind === 'writing'
              ? `${lens.script}.${lens.letter}`
              : lens.kind === 'grammar'
                ? lens.piece
                : 0;
    const key = `${lens.kind}/${id}/${lens.kind === 'speech' ? '' : step}/${scene.dark}`;
    if (this.cache?.key !== key) this.cache = { key, tint: this.makeTint(scene, step) };
    return this.cache.tint;
  }

  private makeTint(scene: Scene, step: number): Tinted {
    const { terrain, places, chronicles } = this.world;
    const { lens, dark } = scene;
    const { owner } = places;
    const between = (differ: (a: number, b: number) => boolean): Path2D => {
      const raw = borderLines(terrain, (i, j) => {
        const a = owner[i]!;
        const b = owner[j]!;
        return a >= 0 && b >= 0 && a !== b && differ(a, b);
      });
      return toPath(raw.map((l: Line) => smoothLine(l)));
    };

    if (lens.kind === 'speech') {
      const of = lens.languageOf;
      const path = between((a, b) => of[a] !== of[b] && of[a]! >= 0 && of[b]! >= 0);
      return { fills: [], lines: [{ path, strong: false }] };
    }

    if (lens.kind === 'word') {
      const forms = chronicles.map((c) => snapshotAt(c, step)?.forms[lens.slot] ?? null);
      const { rank, common } = rankKinds(forms);
      const fills = forms.map((f) => {
        if (!f) return null;
        const k = rank.get(f.ety)!;
        // Shades within a colour: further from the commonest pronunciation is paler.
        const near = wordLikeness(f.word, common.get(f.ety)!);
        const base = kindColour(k, dark);
        return near > 0.98 ? base : shade(base, (1 - near) * 0.55, dark);
      });
      const kinds = between((a, b) => !!forms[a] && !!forms[b] && forms[a]!.ety !== forms[b]!.ety);
      const sounds = between(
        (a, b) =>
          !!forms[a] &&
          !!forms[b] &&
          forms[a]!.ety === forms[b]!.ety &&
          forms[a]!.word.key !== forms[b]!.word.key,
      );
      return {
        fills,
        lines: [
          { path: sounds, strong: false },
          { path: kinds, strong: true },
        ],
      };
    }

    if (lens.kind === 'grammar') {
      const marks = chronicles.map((c, v) => (c.founded <= step ? grammarAt(lens.grammar, v, step)[lens.piece] : null));
      // A colour for each word it is made from, darker the further it has come.
      const made = [...new Set(lens.grammar.pages.flatMap((p) => p.flatMap((x) => x.marks[lens.piece]?.meant ?? [])))];
      const off = dark ? oklch(0.32, 0.012, 1.5) : oklch(0.9, 0.018, 1.5);
      const fills = marks.map((m, v) => {
        if (chronicles[v]!.founded > step) return null;
        return m ? shade(kindColour(made.indexOf(m.meant), dark), (Stage.Ending - m.stage) * 0.27, dark) : off;
      });
      const differ = (a: number, b: number, by: 'meant' | 'stage') =>
        fills[a] !== null && fills[b] !== null && marks[a]?.[by] !== marks[b]?.[by];
      const stages = between((a, b) => !differ(a, b, 'meant') && differ(a, b, 'stage'));
      const words = between((a, b) => differ(a, b, 'meant'));
      return { fills, lines: [{ path: stages, strong: false }, { path: words, strong: true }] };
    }

    if (lens.kind === 'changed') {
      const { by } = lens;
      const settled = chronicles.map((c) => c.founded <= step);
      const shadeFor = (d: number) => {
        const k = Math.min(1, d / 0.6);
        return dark ? oklch(0.3 + 0.3 * k, 0.02 + 0.14 * k, 6.05) : oklch(0.93 - 0.28 * k, 0.015 + 0.15 * k, 6.05);
      };
      return { fills: by.map((d, v) => (settled[v] ? shadeFor(d) : null)), lines: [] };
    }

    if (lens.kind === 'writing') {
      const pages = chronicles.map((c, v) => (c.founded <= step ? pageAt(lens.literacy, v, step) : null));
      const glyphs = pages.map((p) => p && p.glyphs[p.script === lens.script ? lens.letter : 0]!.strokes);
      const off = dark ? oklch(0.32, 0.012, 1.5) : oklch(0.9, 0.018, 1.5);
      const first = lens.literacy.scribes[lens.literacy.scripts[lens.script]?.place ?? 0]?.pages[0];
      const drawn = first?.glyphs[lens.letter]!.strokes;
      const fills = pages.map((p, v) => {
        if (chronicles[v]!.founded > step) return null;
        if (!p) return off;
        const base = kindColour(p.script, dark);
        // The further a letter has come from its first drawing, the paler.
        return p.script === lens.script && drawn
          ? shade(base, Math.min(1, shapeDistance(glyphs[v]!, drawn) / 22) * 0.6, dark)
          : base;
      });
      const scripts = between((a, b) => pages[a]?.script !== pages[b]?.script);
      const shapes = between(
        (a, b) =>
          pages[a]?.script === lens.script &&
          pages[b]?.script === lens.script &&
          shapeDistance(glyphs[a]!, glyphs[b]!) > LEGIBLE,
      );
      return { fills, lines: [{ path: shapes, strong: false }, { path: scripts, strong: true }] };
    }

    if (lens.kind === 'wave') {
      const has = chronicles.map(
        (c) =>
          c.founded <= step &&
          c.waves.some(
            (x) => x.wave.id === lens.wave.id && x.step <= step && (x.until ?? Infinity) > step,
          ),
      );
      const settled = chronicles.map((c) => c.founded <= step);
      const on = dark ? oklch(0.5, 0.15, 6.05) : oklch(0.8, 0.12, 6.05);
      const off = dark ? oklch(0.32, 0.012, 1.5) : oklch(0.9, 0.018, 1.5);
      const path = between((a, b) => settled[a]! && settled[b]! && has[a] !== has[b]);
      return {
        fills: has.map((h, i) => (settled[i] ? (h ? on : off) : null)),
        lines: [{ path, strong: true }],
      };
    }
    return { fills: [], lines: [] };
  }

  private drawLines(ctx: CanvasRenderingContext2D, px: number, theme: ChartTheme, scene: Scene) {
    if (scene.lens.kind === 'plain') return;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const { path, strong } of this.tint(scene).lines) {
      if (strong) {
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = Math.max(5.5, 6.5 * px);
        ctx.stroke(path);
      }
      ctx.strokeStyle = theme.magenta;
      ctx.lineWidth = strong ? Math.max(2.4, 2.8 * px) : Math.max(1, 1.3 * px);
      ctx.setLineDash(strong ? [] : [Math.max(5, 5 * px), Math.max(4, 4 * px)]);
      ctx.stroke(path);
    }
    ctx.restore();
  }

  private drawVillages(ctx: CanvasRenderingContext2D, px: number, theme: ChartTheme, scene: Scene) {
    const step = Math.floor(scene.time);
    const { lens, selected } = scene;
    const { places, chronicles, origins } = this.world;
    const settled = places.villages.filter(
      (v) => chronicles[v.id]!.founded <= step && !scene.faded?.has(v.id),
    );
    const boxes: [number, number, number, number][] = [];
    const free = (x: number, y: number, w: number, h: number) =>
      boxes.every(([a, b, c, d]) => x + w < a || a + c < x || y + h < b || b + d < y);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    const write = (text: string, x: number, y: number, size: number, font: Font, colour: string) => {
      ctx.font = font(size * px);
      ctx.lineWidth = 3.4 * px;
      ctx.strokeStyle = theme.halo;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = colour;
      ctx.fillText(text, x, y);
    };

    for (const v of settled) {
      const first = origins.includes(v.id);
      ctx.beginPath();
      ctx.arc(v.x, v.y, (first ? 3.6 : 2.3) * Math.max(0.8, px), 0, Math.PI * 2);
      ctx.fillStyle = theme.ink;
      ctx.fill();
      if (first) {
        ctx.beginPath();
        ctx.arc(v.x, v.y, 6.4 * Math.max(0.8, px), 0, Math.PI * 2);
        ctx.lineWidth = 1.2 * px;
        ctx.strokeStyle = theme.ink;
        ctx.stroke();
      }
    }
    const ring = (id: number, r: number, width: number) => {
      const v = places.villages[id]!;
      ctx.beginPath();
      ctx.arc(v.x, v.y, r * px, 0, Math.PI * 2);
      ctx.lineWidth = (width + 2.5) * px;
      ctx.strokeStyle = theme.halo;
      ctx.stroke();
      ctx.lineWidth = width * px;
      ctx.strokeStyle = theme.magenta;
      ctx.stroke();
    };
    const { route } = scene;
    if (route && route.length > 1) {
      ctx.beginPath();
      route.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.lineCap = 'round';
      ctx.lineWidth = 6 * px;
      ctx.strokeStyle = theme.halo;
      ctx.stroke();
      ctx.lineWidth = 2.6 * px;
      ctx.strokeStyle = theme.ink;
      ctx.stroke();
    }
    for (const id of scene.marked ?? []) ring(id, 5, 1.6);
    for (const v of selected) if (chronicles[v]!.founded <= step) ring(v, 11, 3);
    if (scene.hideNames) return;

    // Names of languages first: they matter most when the whole map is in view.
    if (lens.kind === 'speech') {
      const font = serif;
      for (const l of lens.languages) {
        if (l.villages.length < 2) continue;
        const at = middle(l.villages.map((i) => places.villages[i]!));
        const size = Math.min(25, 13 + Math.sqrt(l.villages.length) * 2.1);
        ctx.font = font(size * px);
        const w = ctx.measureText(l.name).width + 8 * px;
        const h = size * 1.15 * px;
        if (!free(at[0] - w / 2, at[1] - h / 2, w, h)) continue;
        boxes.push([at[0] - w / 2, at[1] - h / 2, w, h]);
        write(l.name, at[0], at[1], size, font, theme.ink);
      }
    }

    if (lens.kind === 'writing') {
      // Each village shows how it writes the letter.
      const size = 21 * px;
      for (const v of [...settled].sort((a, b) => Number(selected.includes(b.id)) - Number(selected.includes(a.id)))) {
        const page = pageAt(lens.literacy, v.id, step);
        if (!page) continue;
        const [x, y] = [v.x - size / 2, v.y - size - 6 * px];
        if (!free(x - 2 * px, y - 2 * px, size + 4 * px, size + 4 * px)) continue;
        boxes.push([x - 2 * px, y - 2 * px, size + 4 * px, size + 4 * px]);
        const glyph = page.glyphs[page.script === lens.script ? lens.letter : 0]!;
        const path = new Path2D(pathOf(glyph.strokes, page.medium, x, y, size));
        ctx.lineCap = 'round';
        ctx.strokeStyle = theme.halo;
        ctx.lineWidth = 5.5 * px;
        ctx.stroke(path);
        ctx.strokeStyle = theme.ink;
        ctx.lineWidth = 2 * px;
        ctx.stroke(path);
      }
      return;
    }

    const centres = new Set(lens.kind === 'speech' ? lens.languages.map((l) => l.centre) : origins);
    const rank = (id: number) => (selected.includes(id) ? 0 : centres.has(id) ? 1 : 2);
    const order = [...settled].sort((a, b) => rank(a.id) - rank(b.id) || a.id - b.id);
    const words = lens.kind === 'word';
    const size = words ? 15 : 12.5;
    const font = words ? serif : sans;
    for (const v of order) {
      let text: string;
      if (words) {
        const { word } = snapshotAt(chronicles[v.id]!, step)!.forms[lens.slot]!;
        text = scene.ipa ? toIpa(word) : toRoman(word);
      } else text = this.nameOf(v.id, step);
      ctx.font = font(size * px);
      const w = ctx.measureText(text).width + (words ? 8 : 14) * px;
      const h = size * (words ? 1.1 : 1.45) * px;
      const spots: Point[] = [
        [v.x, v.y - (size * 0.55 + 7) * px],
        [v.x, v.y + (size * 0.55 + 7) * px],
      ];
      // What is pointed out always gets its name, clear of the others if there is room.
      const spot =
        spots.find(([x, y]) => free(x - w / 2, y - h / 2, w, h)) ?? (selected.includes(v.id) ? spots[0] : undefined);
      if (!spot) continue;
      boxes.push([spot[0] - w / 2, spot[1] - h / 2, w, h]);
      write(text, spot[0], spot[1], size, font, theme.ink);
    }
  }
}

/** Orders the origins of a word by how many villages use them, with each one's commonest form. */
export function rankKinds(forms: readonly ({ ety: number; word: Word } | null)[]) {
  const count = new Map<number, number>();
  const keys = new Map<number, Map<string, number>>();
  for (const f of forms) {
    if (!f) continue;
    count.set(f.ety, (count.get(f.ety) ?? 0) + 1);
    const k = keys.get(f.ety) ?? new Map<string, number>();
    k.set(f.word.key, (k.get(f.word.key) ?? 0) + 1);
    keys.set(f.ety, k);
  }
  const order = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const rank = new Map(order.map(([ety], i) => [ety, i]));
  const common = new Map<number, Word>();
  for (const [ety, k] of keys) {
    const top = [...k].sort((a, b) => b[1] - a[1])[0]![0];
    common.set(ety, forms.find((f) => f?.ety === ety && f.word.key === top)!.word);
  }
  return { rank, common, order };
}

function shade(rgba: string, amount: number, dark: boolean): string {
  const [r, g, b] = rgba.match(/\d+/g)!.map(Number) as [number, number, number];
  const to = dark ? 30 : 250;
  const f = Math.min(0.75, amount);
  const mix = (x: number) => Math.round(x + (to - x) * f);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

/** The member of a group nearest the group's average position. */
function middle(points: { x: number; y: number }[]): Point {
  const x = points.reduce((a, p) => a + p.x, 0) / points.length;
  const y = points.reduce((a, p) => a + p.y, 0) / points.length;
  let best = points[0]!;
  for (const p of points) {
    if (Math.hypot(p.x - x, p.y - y) < Math.hypot(best.x - x, best.y - y)) best = p;
  }
  return [best.x, best.y + 16];
}

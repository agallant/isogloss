import { type Point, WORLD_H, WORLD_W } from '../core/terrain.ts';

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const MAX_ZOOM = 9;

/**
 * A pannable, zoomable canvas in world coordinates. It draws only when something asks it to,
 * so an idle map costs no battery.
 */
export class MapView {
  /** World point at the centre of the canvas, and screen pixels per world unit. */
  private cx = WORLD_W / 2;
  private cy = WORLD_H / 2;
  private scale = 1;
  private width = 1;
  private height = 1;
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private frame = 0;
  private touched = false;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly observer: ResizeObserver;
  private readonly stop = new AbortController();
  private moved = 0;

  /** Paints the map; the context is already in world units. */
  draw: (ctx: CanvasRenderingContext2D, px: number) => void = () => {};
  onTap: (at: Point, px: number) => void = () => {};
  /** When set, one-finger drags go here instead of panning. A pinch or an interruption cancels one. */
  onDraw: ((at: Point, phase: 'start' | 'move' | 'end' | 'cancel') => void) | null = null;
  background = '#eef4f5';

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    const on = { signal: this.stop.signal };
    canvas.addEventListener('pointerdown', (e) => this.down(e), on);
    canvas.addEventListener('pointermove', (e) => this.move(e), on);
    canvas.addEventListener('pointerup', (e) => this.up(e, true), on);
    canvas.addEventListener('pointercancel', (e) => this.up(e, false), on);
    canvas.addEventListener('wheel', (e) => this.wheel(e), { ...on, passive: false });
    canvas.addEventListener('keydown', (e) => this.key(e), on);
    this.resize();
  }

  destroy(): void {
    this.stop.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /** Marks off the edges covered by controls, so "centred" means centred in what's visible. */
  setInsets(insets: Insets): void {
    const old = this.insets;
    if (
      old.top === insets.top &&
      old.right === insets.right &&
      old.bottom === insets.bottom &&
      old.left === insets.left
    ) {
      return;
    }
    this.insets = insets;
    if (!this.touched) this.fit();
    this.invalidate();
  }

  invalidate(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  /** Shows the whole world in the uncovered part of the canvas. */
  fit(): void {
    this.scale = this.fitScale();
    this.touched = false;
    this.centre([WORLD_W / 2, WORLD_H / 2]);
  }

  centre([x, y]: Point, minScale = 0): void {
    this.scale = Math.max(this.scale, minScale);
    this.cx = x + (this.insets.right - this.insets.left) / 2 / this.scale;
    this.cy = y + (this.insets.bottom - this.insets.top) / 2 / this.scale;
    this.invalidate();
  }

  /** Brings a point into the uncovered part of the canvas, if it isn't there already. */
  reveal([x, y]: Point): void {
    const sx = (x - this.cx) * this.scale + this.width / 2;
    const sy = (y - this.cy) * this.scale + this.height / 2;
    const { top, right, bottom, left } = this.insets;
    const m = 40;
    if (sx > left + m && sx < this.width - right - m && sy > top + m && sy < this.height - bottom - m) {
      return;
    }
    this.touched = true;
    this.centre([x, y]);
  }

  zoom(factor: number): void {
    const x = this.insets.left + (this.width - this.insets.left - this.insets.right) / 2;
    const y = this.insets.top + (this.height - this.insets.top - this.insets.bottom) / 2;
    this.zoomAt(x, y, factor);
  }

  toWorld(sx: number, sy: number): Point {
    return [
      this.cx + (sx - this.width / 2) / this.scale,
      this.cy + (sy - this.height / 2) / this.scale,
    ];
  }

  private fitScale(): number {
    const w = Math.max(80, this.width - this.insets.left - this.insets.right);
    const h = Math.max(80, this.height - this.insets.top - this.insets.bottom);
    return Math.min(w / WORLD_W, h / WORLD_H);
  }

  private resize(): void {
    const box = this.canvas.getBoundingClientRect();
    this.width = Math.max(1, box.width);
    this.height = Math.max(1, box.height);
    const ratio = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = Math.round(this.width * ratio);
    this.canvas.height = Math.round(this.height * ratio);
    if (!this.touched) this.fit();
    this.paint();
  }

  private paint(): void {
    const { ctx, canvas } = this;
    const k = (canvas.width / this.width) * this.scale;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(k, 0, 0, k, canvas.width / 2 - this.cx * k, canvas.height / 2 - this.cy * k);
    this.draw(ctx, 1 / this.scale);
  }

  private zoomAt(sx: number, sy: number, factor: number): void {
    const [wx, wy] = this.toWorld(sx, sy);
    const min = this.fitScale();
    const next = Math.min(min * MAX_ZOOM, Math.max(min * 0.8, this.scale * factor));
    this.scale = next;
    this.cx = wx - (sx - this.width / 2) / next;
    this.cy = wy - (sy - this.height / 2) / next;
    this.settle();
  }

  private pan(dx: number, dy: number): void {
    this.cx -= dx / this.scale;
    this.cy -= dy / this.scale;
    this.settle();
  }

  private settle(): void {
    this.touched = true;
    this.cx = Math.min(WORLD_W, Math.max(0, this.cx));
    this.cy = Math.min(WORLD_H * 1.3, Math.max(-WORLD_H * 0.1, this.cy));
    this.invalidate();
  }

  private local(e: PointerEvent | WheelEvent) {
    const box = this.canvas.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  }

  private down(e: PointerEvent): void {
    if (e.button !== 0) return;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // The pointer can already be gone (a quick tap); moves still arrive without capture.
    }
    const at = this.local(e);
    this.pointers.set(e.pointerId, at);
    if (this.pointers.size === 1) {
      this.moved = 0;
      this.onDraw?.(this.toWorld(at.x, at.y), 'start');
    } else {
      this.moved = Infinity; // A second finger means a pinch, never a tap.
      if (this.pointers.size === 2) this.onDraw?.(this.toWorld(at.x, at.y), 'cancel');
    }
  }

  private move(e: PointerEvent): void {
    const last = this.pointers.get(e.pointerId);
    if (!last) return;
    const at = this.local(e);
    if (this.pointers.size === 1) {
      this.moved += Math.hypot(at.x - last.x, at.y - last.y);
      if (this.onDraw) this.onDraw(this.toWorld(at.x, at.y), 'move');
      else if (this.moved > 8) this.pan(at.x - last.x, at.y - last.y);
    } else if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([id]) => id !== e.pointerId)![1];
      const before = Math.hypot(last.x - other.x, last.y - other.y);
      const after = Math.hypot(at.x - other.x, at.y - other.y);
      this.pan((at.x - last.x) / 2, (at.y - last.y) / 2);
      if (before > 0) this.zoomAt((at.x + other.x) / 2, (at.y + other.y) / 2, after / before);
    }
    this.pointers.set(e.pointerId, at);
  }

  private up(e: PointerEvent, completed: boolean): void {
    const at = this.pointers.get(e.pointerId);
    if (!at) return;
    const solo = this.pointers.size === 1;
    this.pointers.delete(e.pointerId);
    if (!solo) return;
    const world = this.toWorld(at.x, at.y);
    if (this.onDraw) this.onDraw(world, completed ? 'end' : 'cancel');
    else if (completed && this.moved <= 8) this.onTap(world, 1 / this.scale);
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const at = this.local(e);
    this.zoomAt(at.x, at.y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
  }

  private key(e: KeyboardEvent): void {
    const step = 60;
    const moves: Record<string, () => void> = {
      ArrowLeft: () => this.pan(step, 0),
      ArrowRight: () => this.pan(-step, 0),
      ArrowUp: () => this.pan(0, step),
      ArrowDown: () => this.pan(0, -step),
      '+': () => this.zoom(1.3),
      '=': () => this.zoom(1.3),
      '-': () => this.zoom(1 / 1.3),
      '0': () => this.fit(),
    };
    const run = moves[e.key];
    if (!run) return;
    e.preventDefault();
    run();
  }
}

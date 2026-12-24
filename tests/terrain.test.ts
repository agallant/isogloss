import { describe, expect, it } from 'vitest';
import { Rng, chance, hash } from '../src/core/rng.ts';
import {
  WORLD_H,
  WORLD_W,
  borderLines,
  coastlines,
  contour,
  makeTerrain,
  rivers,
  smoothLine,
} from '../src/core/terrain.ts';

describe('rng', () => {
  it('replays from its seed', () => {
    const a = new Rng(5, 2);
    const b = new Rng(5, 2);
    expect([a.next(), a.next(), a.int(9)]).toEqual([b.next(), b.next(), b.int(9)]);
    expect(new Rng(5, 3).next()).not.toBe(new Rng(5, 2).next());
  });

  it('hashes evenly', () => {
    let sum = 0;
    for (let i = 0; i < 20000; i++) sum += chance(1, i);
    expect(sum / 20000).toBeCloseTo(0.5, 1);
    expect(hash(1, 2)).not.toBe(hash(2, 1));
  });

  it('never picks a zero weight', () => {
    const rng = new Rng(1);
    for (let i = 0; i < 500; i++) expect(rng.weighted([0, 1, 0, 2])).toBeOneOf([1, 3]);
    expect(rng.weighted([0, 0])).toBe(-1);
  });
});

describe('terrain', () => {
  const seeds = [1, 2, 3, 77, 4242];
  const worlds = seeds.map(makeTerrain);

  it('is deterministic', () => {
    expect(makeTerrain(77).elev).toEqual(worlds[3]!.elev);
  });

  it('is an archipelago: a sensible share of land, none on the edge', () => {
    for (const t of worlds) {
      const share = t.land.reduce((a, b) => a + b, 0) / t.n;
      expect(share).toBeGreaterThan(0.3);
      expect(share).toBeLessThan(0.55);
      for (let i = 0; i < t.n; i++) {
        if (!t.land[i]) continue;
        expect(t.x[i]! > 20 && t.x[i]! < WORLD_W - 20).toBe(true);
        expect(t.y[i]! > 20 && t.y[i]! < WORLD_H - 20).toBe(true);
      }
    }
  });

  it('has mountains worth crossing', () => {
    for (const t of worlds) {
      const high = t.elev.filter((e) => e > 0.5).length;
      expect(high).toBeGreaterThan(20);
    }
  });

  it('drains every land cell to the sea', () => {
    for (const t of worlds) {
      for (let i = 0; i < t.n; i++) {
        if (!t.land[i]) continue;
        let at = i;
        for (let k = 0; k < t.n && t.land[at]; k++) at = t.down[at]!;
        expect(t.land[at]).toBe(0);
      }
      expect(rivers(t).length).toBeGreaterThan(5);
    }
  });

  it('closes every coastline', () => {
    for (const t of worlds) {
      const raw = borderLines(t, (i, j) => t.land[i] !== t.land[j]);
      for (const line of raw) expect(line[0]).toEqual(line[line.length - 1]);
      for (const line of coastlines(t)) expect(line[0]).toEqual(line[line.length - 1]);
    }
  });

  it('draws contours only where the ground crosses the level', () => {
    expect(contour(worlds[0]!, 0.4).length).toBeGreaterThan(20);
    expect(contour(worlds[0]!, 2)).toEqual([]);
  });

  it('keeps the ends of open lines when smoothing', () => {
    const line = smoothLine([
      [0, 0],
      [5, 5],
      [10, 0],
    ]);
    expect(line[0]).toEqual([0, 0]);
    expect(line[line.length - 1]).toEqual([10, 0]);
    expect(line.length).toBeGreaterThan(5);
  });
});

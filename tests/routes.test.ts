import { beforeAll, describe, expect, it } from 'vitest';
import { type Form, How, STEPS, type World, formAt, lineage, planWorld, simulate } from '../src/core/history.ts';
import { crossing, longWalk, villagesAlong, wayBetween } from '../src/core/routes.ts';

let w: World;
beforeAll(() => {
  w = simulate(planWorld(4242));
});
const everyone = () => true;

describe('routes', () => {
  it('finds the villages under a drawn line, in order and once each, even from a quick stroke', () => {
    const [a, b] = [w.places.villages[0]!, w.places.villages[40]!];
    const way = villagesAlong([[a.x, a.y], [b.x, b.y]], w.places.villages, everyone);
    expect(way[0]).toBe(0);
    expect(way.at(-1)).toBe(40);
    expect(new Set(way).size).toBe(way.length);
  });

  it('goes only from neighbour to neighbour, and only where people live', () => {
    const way = longWalk(w, STEPS, 0.3);
    expect(way.length).toBeGreaterThan(5);
    way.slice(1).forEach((v, i) => {
      expect(w.contacts[way[i]!]!.some((c) => c.to === v)).toBe(true);
    });
    const early = (id: number) => w.chronicles[id]!.founded <= 20;
    const from = w.origins[0]!;
    for (const v of w.places.villages) {
      for (const stop of wayBetween(w.contacts, from, v.id, (id) => early(id))) expect(early(stop)).toBe(true);
    }
  });

  it('explains every difference in sound between neighbours by laws only one of them had', () => {
    let explained = 0;
    w.contacts.forEach((list, a) => {
      for (const c of list) {
        const [x, y] = [formAt(w, a, 0, STEPS)!, formAt(w, c.to, 0, STEPS)!];
        const between = crossing(x, y);
        if (x.ety !== y.ety) expect(between.kind).toBe('word');
        else if (x.word.key === y.word.key) expect(between.kind).toBe('same');
        else {
          expect(between.kind).toBe('sound');
          for (const f of between.gained) expect(lineage(x).some((g) => g.wave?.law === f.wave!.law)).toBe(false);
          for (const f of [...between.gained, ...between.left]) expect(f.how).toBe(How.Law);
          if (between.gained.length + between.left.length > 0) explained++;
        }
      }
    });
    expect(explained).toBeGreaterThan(0);
  });

  it('says the order of the laws made the difference only if nothing else did', () => {
    let [order, other] = [0, 0];
    const slots = Array.from({ length: 60 }, (_, i) => i);
    const names = (f: Form) => lineage(f).flatMap((g) => (g.how === How.Law ? [g.wave!.law!.id] : []));
    w.contacts.forEach((list, a) => {
      for (const c of list) {
        for (const slot of slots) {
          const [x, y] = [formAt(w, a, slot, STEPS)!, formAt(w, c.to, slot, STEPS)!];
          const between = crossing(x, y);
          if (between.kind !== 'sound' || between.gained.length + between.left.length > 0) continue;
          if (!between.order) {
            other++;
            continue;
          }
          order++;
          expect(names(x)).not.toEqual(names(y));
          expect(names(x).sort()).toEqual(names(y).sort());
        }
      }
    });
    expect(order).toBeGreaterThan(20);
    expect(other).toBeGreaterThan(20);
  });
});

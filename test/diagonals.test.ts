import { BoxGeometry } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { advance, createCity, createTown, createWorld, type World } from '../src/sim/city.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { COST } from '../src/sim/economy.ts';
import { cellsOf, diagonalPath, faceRoad, hasRoad } from '../src/sim/lots.ts';
import { besideDiagonal, diagonalBetween, endsOf, neighboursIn } from '../src/sim/network.ts';
import { findRoute } from '../src/sim/response.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import { avenueOf } from '../src/sim/streetplan.ts';
import { cellIndex } from '../src/sim/terrain.ts';
import { propose } from '../src/sim/tools.ts';
import type { CityState } from '../src/sim/types.ts';
import { sweep } from '../src/view/diagonals.ts';
import { canonical, openings, tileFor, WAYS } from '../src/view/roads.ts';
import { layOut, onLot } from '../src/view/stance.ts';

const at = cellIndex;
const line = (x: number, z: number, count: number, dx: number, dz: number) =>
  Array.from({ length: count }, (_, i) => at(x + dx * i, z + dz * i));
const joined = (cells: readonly number[]) =>
  cells.slice(1).map((cell, i) => diagonalBetween(cells[i] as number, cell) as number);

/** A street running down the map, with a diagonal crossing it at (50, 50). */
const slant = line(46, 46, 9, 1, 1);
const crossing = { roads: [...new Set([...line(50, 44, 13, 0, 1), ...slant])], diagonals: joined(slant) };

let world: World;
let town: CityState;
beforeAll(() => {
  world = createWorld(42);
  town = { ...createTown(42, world), funds: 100_000 };
});
const drag = (city: CityState, from: [number, number], to: [number, number]) =>
  propose(city, world.terrain, { kind: 'diagonal' }, { x: from[0], z: from[1] }, { x: to[0], z: to[1] });

describe('diagonal links', () => {
  it('name the same pair of tiles whichever way round they are given', () => {
    for (const [dx, dz] of [
      [1, 1],
      [-1, 1],
    ] as const) {
      const [a, b] = [at(10, 10), at(10 + dx, 10 + dz)];
      const one = diagonalBetween(a, b) as number;
      expect(diagonalBetween(b, a)).toBe(one);
      expect(endsOf(one)).toEqual([a, b]);
      expect(new Set(besideDiagonal(one))).toEqual(new Set([at(10 + dx, 10), at(10, 10 + dz)]));
    }
    expect(diagonalBetween(at(10, 10), at(11, 10))).toBeUndefined();
    // The edges of the map do not wrap round.
    expect(diagonalBetween(at(GRID - 1, 3), at(0, 5))).toBeUndefined();
  });

  it('only join corners where a diagonal has been built', () => {
    const cells = line(10, 10, 3, 1, 1);
    expect(neighboursIn({ roads: cells })(at(11, 11))).toEqual([]);
    expect(neighboursIn({ roads: cells, diagonals: joined(cells) })(at(11, 11)).length).toBe(2);
  });

  it('cross a street at one junction, not three', () => {
    const next = neighboursIn(crossing);
    expect(next(at(50, 50)).length).toBe(4);
    expect(next(at(50, 51)).length).toBe(2);
    expect(next(at(51, 51)).length).toBe(2);
    for (const cell of crossing.roads) for (const other of next(cell)) expect(next(other)).toContain(cell);
  });

  it('carry traffic, unless a tile is missing', () => {
    const roads = new Set(slant);
    const streets = { roads: slant, diagonals: joined(slant) };
    const route = findRoute(roads, [slant[0] as number], [slant.at(-1) as number], neighboursIn(streets));
    expect(route).toEqual(slant);
    const torn = new Set(slant.filter((cell) => cell !== slant[4]));
    expect(findRoute(torn, [slant[0] as number], [slant.at(-1) as number], neighboursIn(streets))).toBe(
      undefined,
    );
  });
});

describe('diagonal road tool', () => {
  it('draws a slant, then a straight stretch if the ends do not line up', () => {
    const { cells, diagonals } = diagonalPath({ x: 10, z: 10 }, { x: 14, z: 7 });
    expect(cells).toEqual([at(10, 10), at(11, 9), at(12, 8), at(13, 7), at(14, 7)]);
    expect(diagonals.length).toBe(3);
  });

  it('builds, charges by the tile, survives a save, and can be undone', () => {
    const plan = drag(town, [36, 36], [42, 42]);
    expect(plan).toMatchObject({ cost: 7 * COST.roadCell });
    const built = applyCommand(town, world.terrain, plan.command as never);
    expect(built.diagonals?.length).toBe(6);
    expect(deserialise(serialise(built))).toEqual(built);
    const undone = applyCommand(built, world.terrain, {
      type: 'cancelBuild',
      roads: plan.cells,
      lots: [],
      ...(built.diagonals ? { diagonals: built.diagonals } : {}),
    });
    expect(undone.diagonals).toEqual([]);
    expect(undone.roads).toEqual(town.roads);
    expect(undone.funds).toBe(town.funds);
  });

  it('loses its links when a tile is demolished', () => {
    const built = applyCommand(town, world.terrain, drag(town, [36, 36], [42, 42]).command as never);
    const cut = applyCommand(built, world.terrain, { type: 'demolish', cells: [at(39, 39)] });
    expect(cut.diagonals?.length).toBe(4);
  });

  it('refuses to cross another diagonal between the same four tiles', () => {
    const one = applyCommand(town, world.terrain, drag(town, [36, 36], [37, 37]).command as never);
    const two = applyCommand(one, world.terrain, drag(one, [37, 36], [36, 37]).command as never);
    expect(two.diagonals).toEqual(one.diagonals);
  });
});

describe('drawing diagonals', () => {
  it('has one shape for each way of turning a junction', () => {
    for (let bits = 16; bits < 256; bits += 1) {
      const { model, quarterTurns } = tileFor(bits);
      expect(model).toBe(`roads/slant-${canonical(bits).bits}`);
      const turned = WAYS.filter(({ bit }) => canonical(bits).bits & bit)
        .map(({ step: [x, z] }) => {
          const angle = (quarterTurns * Math.PI) / 2;
          const [cos, sin] = [Math.round(Math.cos(angle)), Math.round(Math.sin(angle))];
          const [dx, dz] = [x * cos + z * sin, -x * sin + z * cos];
          return WAYS.find(({ step }) => step[0] === dx && step[1] === dz)?.bit ?? 0;
        })
        .reduce<number>((sum, bit) => sum + bit, 0);
      expect(turned).toBe(bits);
    }
    expect(openings(neighboursIn(crossing), at(50, 50))).toBe(2 | 8 | 32 | 128);
  });

  it('bends a road piece so that it meets the tile at both ends', () => {
    const road = new BoxGeometry(1, 0.1, 1);
    const box = sweep(road, [-0.5, 0], [0.5, 0.5], 8);
    box.computeBoundingBox();
    expect(box.boundingBox?.min.x).toBeCloseTo(-0.5, 5);
    // The far end stands square across the diagonal.
    expect(box.boundingBox?.max.x).toBeCloseTo(0.5 + 0.5 * Math.SQRT1_2, 5);
  });

  it('turns buildings beside a diagonal, and keeps them on their plot and off the road', () => {
    layOut({ roads: slant, diagonals: joined(slant) });
    const site = faceRoad(new Set(slant), 50, 48);
    expect(site).toBeDefined();
    if (!site) return;
    const corners = [-0.65, 0.65].flatMap((x) => [-0.65, 0.65].map((z) => onLot(site, x, z)));
    for (const { x, z } of corners) {
      expect(x).toBeGreaterThanOrEqual(49.99);
      expect(x).toBeLessThanOrEqual(52.01);
      // Distance from the middle of the diagonal, which runs along x = z.
      expect(Math.abs(x - z) / Math.SQRT2).toBeGreaterThan(0.5);
    }
    layOut({ roads: [] });
  });
});

describe('avenues', () => {
  const seeds = Array.from({ length: 24 }, (_, i) => 10_000_000 + i * 371_293);
  const slanted = seeds.filter((seed) => avenueOf(seed).length > 0);

  it('are only on new maps, and not on all of them', () => {
    expect(slanted.length).toBeGreaterThan(12);
    expect(slanted.length).toBeLessThan(24);
    for (const seed of [42, 2027, 1_277_650, 6_400_123, 9_999_999]) expect(avenueOf(seed)).toEqual([]);
  });

  it('run through blocks without touching a plot', () => {
    for (const seed of slanted) {
      const { plan, terrain } = createWorld(seed);
      const roads = new Set(plan.blocks.flatMap((block) => block.roads));
      const sites = plan.blocks.flatMap((block) => block.sites);
      const covered = sites.flatMap(cellsOf);
      expect(plan.blocks.flatMap((block) => block.diagonals ?? []).length).toBeGreaterThan(15);
      expect(new Set(covered).size).toBe(covered.length);
      expect(covered.some((cell) => roads.has(cell))).toBe(false);
      expect(sites.every((site) => hasRoad(roads, site))).toBe(true);
      expect([...roads].every((cell) => terrain.cells[cell] === 'land')).toBe(true);
    }
  });

  it('are built by the mayor, and by nobody in older cities', () => {
    const seed = slanted[0] as number;
    expect(advance(createCity(seed), createWorld(seed), 900).diagonals?.length).toBeGreaterThan(5);
    expect(advance(createCity(42), world, 900).diagonals).toBeUndefined();
  });
});

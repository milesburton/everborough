import { describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { RUN } from '../src/sim/bomber.ts';
import { advance, createCity, createTown, createWorld, type World } from '../src/sim/city.ts';
import { landscapeOf, newSeed, TEST_SEED } from '../src/sim/landscape.ts';
import { cellsOf, hasRoad } from '../src/sim/lots.ts';
import { layoutOf } from '../src/sim/streetplan.ts';
import { alongFairway, cellIndex, fairway, riverDistance } from '../src/sim/terrain.ts';

/** New maps, and some from before avenues. */
const SEEDS = Array.from(
  { length: 60 },
  (_, i) => newSeed((i * 0.618034) % 1) - (i % 3 === 0 ? 9_000_000 : 0),
);
const worlds = new Map<number, World>(SEEDS.map((seed) => [seed, createWorld(seed)]));

/** Everything that can be reached by road from the block nearest the centre. */
const reachable = ({ plan }: World): number => {
  const far = ({ x, z, width, depth }: (typeof plan.blocks)[number]) =>
    Math.hypot(x + width / 2 - GRID / 2, z + depth / 2 - GRID / 2);
  const start = plan.blocks.toSorted((a, b) => far(a) - far(b))[0];
  const roads = new Set(start?.roads);
  for (let size = -1; size !== roads.size; ) {
    size = roads.size;
    for (const { roads: next } of [...plan.blocks, ...plan.bridges])
      if (next.some((cell) => roads.has(cell))) for (const cell of next) roads.add(cell);
  }
  return plan.blocks.filter((block) => roads.has(block.roads[0] as number)).flatMap(({ sites }) => sites)
    .length;
};

describe('new maps', () => {
  it('come in every kind of landscape and street plan', () => {
    expect(new Set(SEEDS.map((seed) => landscapeOf(seed).kind)).size).toBe(5);
    expect(new Set(SEEDS.map(layoutOf)).size).toBe(3);
  });

  it('are the same every time for the same seed', () => {
    const seed = SEEDS[3] as number;
    expect(createWorld(seed)).toEqual(worlds.get(seed));
  });

  it('have a dry centre, water to draw on and room for a city', () => {
    for (const [seed, world] of worlds) {
      expect(world.terrain.cells[cellIndex(GRID / 2, GRID / 2)], `${seed}`).toBe('land');
      expect(world.terrain.cells.filter((ground) => ground === 'water').length, `${seed}`).toBeGreaterThan(
        250,
      );
      expect(reachable(world), `${seed}`).toBeGreaterThan(550);
    }
  });

  it('keep roads and plots on dry land, without overlaps', () => {
    for (const [seed, { terrain, plan }] of worlds) {
      const roads = new Set(plan.blocks.flatMap((block) => block.roads));
      const sites = plan.blocks.flatMap((block) => block.sites);
      const covered = sites.flatMap(cellsOf);
      expect(
        [...roads, ...covered].every((cell) => terrain.cells[cell] === 'land'),
        `${seed}`,
      ).toBe(true);
      expect(new Set(covered).size, `${seed}`).toBe(covered.length);
      expect(
        covered.some((cell) => roads.has(cell)),
        `${seed}`,
      ).toBe(false);
      expect(
        sites.every((site) => hasRoad(roads, site)),
        `${seed}`,
      ).toBe(true);
    }
  });

  it('span the water with separate bridges that start and end on a road', () => {
    for (const [seed, { terrain, plan }] of worlds) {
      const roads = new Set(plan.blocks.flatMap((block) => block.roads));
      const spans = plan.bridges.flatMap((bridge) => bridge.roads);
      expect(new Set(spans).size, `${seed}`).toBe(spans.length);
      for (const bridge of plan.bridges) {
        expect(roads.has(bridge.roads[0] as number) && roads.has(bridge.roads.at(-1) as number)).toBe(true);
        expect(bridge.roads.some((cell) => terrain.cells[cell] === 'water')).toBe(true);
        expect(bridge.roads.some((cell) => terrain.cells[cell] === 'hill')).toBe(false);
      }
    }
  });

  it('give planes open water to fill up from', () => {
    for (const seed of SEEDS)
      for (let along = 0; along <= GRID; along += RUN.climb) {
        const spot = fairway(seed, along);
        expect(riverDistance(seed, spot.x, spot.z), `${seed}`).toBeLessThan(-1);
        expect(alongFairway(seed, spot)).toBeCloseTo(along, 3);
      }
  });

  it('suit both the automatic mayor and a player', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const world = worlds.get(seed) as World;
      expect(createTown(seed, world).population, `${seed}`).toBeGreaterThan(20);
      expect(advance(createCity(seed), world, 1000).population, `${seed}`).toBeGreaterThan(1200);
    }
  });
});

describe('the first maps', () => {
  it('have not changed, because saved cities stand on them', () => {
    const { terrain, plan } = createWorld(TEST_SEED);
    const mark = (numbers: readonly number[]) => numbers.reduce((sum, n) => (Math.imul(sum, 31) + n) | 0, 7);
    expect(mark(terrain.cells.map((ground) => ground.length + ground.charCodeAt(0)))).toMatchInlineSnapshot(
      `-1123662233`,
    );
    expect(mark(plan.blocks.flatMap((block) => [block.id, ...block.roads]))).toMatchInlineSnapshot(
      `-14620914`,
    );
    expect(mark(plan.bridges.flatMap((bridge) => bridge.roads))).toMatchInlineSnapshot(`-1713120220`);
  });

  it('nor have the varied maps from before avenues', () => {
    const { terrain, plan } = createWorld(1_277_650);
    const mark = (numbers: readonly number[]) => numbers.reduce((sum, n) => (Math.imul(sum, 31) + n) | 0, 7);
    expect(mark(terrain.cells.map((ground) => ground.length + ground.charCodeAt(0)))).toMatchInlineSnapshot(
      `-1478574261`,
    );
    expect(mark(plan.blocks.flatMap((block) => [block.id, ...block.roads]))).toMatchInlineSnapshot(
      `1253009450`,
    );
    expect(mark(plan.blocks.flatMap(({ sites }) => sites.flatMap(cellsOf)))).toMatchInlineSnapshot(
      `217226719`,
    );
  });
});

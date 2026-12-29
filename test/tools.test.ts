import { beforeAll, describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { advance, createTown, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { COST } from '../src/sim/economy.ts';
import { dailyBalance } from '../src/sim/finance.ts';
import { cellsOf, cellsTaken, frontage, hasRoad, roadPath, sitesIn } from '../src/sim/lots.ts';
import { cellIndex } from '../src/sim/terrain.ts';
import { propose, type Tool } from '../src/sim/tools.ts';
import type { CityState, Command, Facing } from '../src/sim/types.ts';

const SEED = 42;
let world: World;
let town: CityState;

const use = (city: CityState, tool: Tool, from: [number, number], to = from) => {
  const spot = ([x, z]: [number, number]) => ({ x, z });
  return propose(city, world.terrain, tool, spot(from), spot(to));
};
const build = (city: CityState, command: Command | undefined): CityState =>
  command ? applyCommand(city, world.terrain, command) : city;

/** An open stretch of flat land well away from the town, with a crossroads drawn on it. */
const corner = { x: 38, z: 36 };
const crossroads = (): CityState => {
  const east = use(town, { kind: 'road' }, [corner.x, corner.z + 6], [corner.x + 12, corner.z + 6]);
  const first = build(town, east.command);
  return build(
    first,
    use(first, { kind: 'road' }, [corner.x + 6, corner.z], [corner.x + 6, corner.z + 12]).command,
  );
};

beforeAll(() => {
  world = createWorld(SEED);
  town = createTown(SEED, world);
});

describe('town centre start', () => {
  it.each([1, 7, 42, 2027, 5555])('seed %i gives a small working town with nobody in charge', (seed) => {
    const map = createWorld(seed);
    const start = createTown(seed, map);
    expect(start.autoMayor).toBe(false);
    expect(start.lots.length).toBeGreaterThanOrEqual(8);
    expect(start.lots.length).toBeLessThan(30);
    expect(start.population).toBeGreaterThan(0);
    expect(dailyBalance(start)).toBeGreaterThan(0);
    expect(start.funds).toBe(12_000);
    expect(advance(start, map, 300).roads).toEqual(start.roads);
  });

  it('can be built into a real town with the tools alone', () => {
    const zoneAll = (
      city: CityState,
      zone: 'residential' | 'commercial' | 'industrial',
      x: number,
      z: number,
    ) => build(city, use(city, { kind: 'zone', zone }, [x, z], [x + 5, z + 5]).command);
    const roads = build(crossroads(), {
      type: 'buildRoad',
      cells: roadPath(
        { x: corner.x + 12, z: corner.z + 6 },
        { x: (town.roads[0] as number) % GRID, z: Math.floor((town.roads[0] as number) / GRID) },
      ),
    });
    const zoned = zoneAll(
      zoneAll(zoneAll(zoneAll(roads, 'residential', 38, 36), 'residential', 45, 36), 'commercial', 38, 43),
      'industrial',
      45,
      43,
    );
    const later = advance(zoned, world, 700);
    expect(later.population).toBeGreaterThan(advance(town, world, 700).population + 30);
    expect(later.jobs.industrial).toBeGreaterThan(0);
  });

  it('can hand over to the automatic mayor, even with roads across its plans', () => {
    const helped = advance(
      applyCommand(crossroads(), world.terrain, { type: 'setAutoMayor', enabled: true }),
      world,
      1500,
    );
    expect(helped.population).toBeGreaterThan(1000);
    const roads = new Set(helped.roads);
    expect(helped.lots.flatMap(cellsOf).some((cell) => roads.has(cell))).toBe(false);
    expect(new Set(helped.lots.flatMap(cellsOf)).size).toBe(helped.lots.length * 4);
  });
});

describe('road tool', () => {
  it('draws at most one corner, without gaps', () => {
    const path = roadPath({ x: 10, z: 10 }, { x: 14, z: 7 });
    expect(path).toHaveLength(8);
    path.slice(1).forEach((cell, i) => {
      expect([1, GRID]).toContain(Math.abs(cell - (path[i] as number)));
    });
    expect(roadPath({ x: 3, z: 3 }, { x: 3, z: 3 })).toHaveLength(1);
  });

  it('shows the price, and charges more for bridges', () => {
    expect(use(town, { kind: 'road' }, [38, 36], [42, 36])).toMatchObject({ cost: 5 * COST.roadCell });
    const river = world.terrain.cells.findIndex((ground) => ground === 'water');
    const [x, z] = [river % GRID, Math.floor(river / GRID)];
    expect(use(town, { kind: 'road' }, [x, z]).cost).toBe(COST.bridgeCell);
  });
});

describe('zone tool', () => {
  it('fills an area with plots that face a road, on every side', () => {
    const city = crossroads();
    const area = { x0: corner.x, z0: corner.z, x1: corner.x + 12, z1: corner.z + 12 };
    const roads = new Set(city.roads);
    const sites = sitesIn(world.terrain, roads, city.lots, area);
    expect(sites.length).toBeGreaterThan(12);
    expect(sites.every((site) => hasRoad(roads, site))).toBe(true);
    expect(new Set(sites.flatMap(cellsOf)).size).toBe(sites.length * 4);
    expect(new Set(sites.map((site) => site.facing))).toEqual(
      new Set<Facing>(['north', 'south', 'east', 'west']),
    );
    for (const site of sites) for (const cell of frontage(site)) expect(cellsOf(site)).not.toContain(cell);
  });

  it('zones a single plot with a click, and explains when it cannot', () => {
    const city = crossroads();
    const click = use(city, { kind: 'zone', zone: 'park' }, [corner.x + 1, corner.z + 5]);
    expect(click).toMatchObject({ cost: COST.lot, summary: '1 plot' });
    expect(build(city, click.command).lots).toHaveLength(city.lots.length + 1);
    expect(use(city, { kind: 'zone', zone: 'park' }, [corner.x, corner.z]).problem).toMatch('beside a road');
  });
});

describe('station tool', () => {
  it('builds a station that opens and answers calls', () => {
    const place = use(crossroads(), { kind: 'service', service: 'fire' }, [corner.x + 1, corner.z + 5]);
    expect(place.cost).toBe(COST.service);
    const later = advance(build(crossroads(), place.command), world, 60);
    expect(later.lots.find((lot) => lot.service === 'fire')?.status).toBe('active');
  });
});

describe('demolish and undo', () => {
  it('lists what will go', () => {
    const lot = town.lots[0];
    const area = use(town, { kind: 'demolish' }, [lot?.x ?? 0, lot?.z ?? 0]);
    expect(area.summary).toBe('1 plot, 0 road tiles');
    expect(area.cells).toHaveLength(4);
  });

  it('plots stop growing without a road', () => {
    const city = crossroads();
    const zoned = build(
      city,
      use(city, { kind: 'zone', zone: 'residential' }, [corner.x, corner.z], [corner.x + 5, corner.z + 5])
        .command,
    );
    const cut = build(zoned, {
      type: 'demolish',
      cells: city.roads.filter((cell) => !town.roads.includes(cell)),
    });
    const added = cut.lots.slice(town.lots.length).map((lot) => lot.id);
    const later = advance({ ...cut, disasters: false }, world, 200);
    expect(added.length).toBeGreaterThan(0);
    expect(later.lots.filter((lot) => added.includes(lot.id)).every((lot) => lot.status === 'empty')).toBe(
      true,
    );
  });

  it('undoes building for a full refund, until it is too late', () => {
    const city = crossroads();
    const roads = city.roads.filter((cell) => !town.roads.includes(cell));
    const undone = applyCommand(city, world.terrain, { type: 'cancelBuild', roads, lots: [] });
    expect(undone.funds).toBe(town.funds);
    expect(new Set(undone.roads)).toEqual(new Set(town.roads));

    const zoned = build(
      city,
      use(city, { kind: 'zone', zone: 'commercial' }, [corner.x + 1, corner.z + 5]).command,
    );
    expect(applyCommand(zoned, world.terrain, { type: 'cancelBuild', roads, lots: [] })).toBe(zoned);
    const lots = [zoned.lots.at(-1)?.id ?? 0];
    expect(applyCommand(zoned, world.terrain, { type: 'cancelBuild', roads: [], lots }).funds).toBe(
      city.funds,
    );
    const opened = {
      ...zoned,
      lots: zoned.lots.map((lot) => ({ ...lot, status: 'active' as const, level: 1 })),
    };
    expect(applyCommand(opened, world.terrain, { type: 'cancelBuild', roads: [], lots })).toBe(opened);
  });

  it('cutting a road mid-emergency leaves no crew stranded', () => {
    const city = advance({ ...town, autoMayor: true }, world, 2500);
    const hit = applyCommand(city, world.terrain, { type: 'startDisaster', kind: 'fire' });
    const busy = advance(hit, world, 8);
    const crew = busy.units.find((unit) => unit.route.length > 3);
    expect(crew).toBeDefined();
    const cell = crew?.route[2] as number;
    const cut = applyCommand(busy, world.terrain, { type: 'demolish', cells: [cell] });
    expect(cut.roads).not.toContain(cell);
    expect(cut.units.some((unit) => unit.route.includes(cell))).toBe(false);
    expect(() => tick(cut, world)).not.toThrow();
  });
});

describe('plots', () => {
  it('cover four cells and know their neighbours', () => {
    expect(cellsOf({ x: 4, z: 5 })).toEqual([
      cellIndex(4, 5),
      cellIndex(5, 5),
      cellIndex(4, 6),
      cellIndex(5, 6),
    ]);
    expect(cellsTaken(town.lots).size).toBe(town.lots.length * 4);
  });
});

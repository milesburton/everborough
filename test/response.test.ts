import { beforeAll, describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { advance, createCity, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { frontage } from '../src/sim/lots.ts';
import { drive, FLEETS, findRoute, flies } from '../src/sim/response.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import type { CityState, DisasterKind, Lot, Service, Unit } from '../src/sim/types.ts';
import { createSaves, MAX_CITIES, type Session } from '../src/storage.ts';

const SEED = 42;
let world: World;
let calm: CityState;

/** Every day from a starting city, oldest first. */
const days = (from: CityState, count: number): readonly CityState[] =>
  Array.from({ length: count }).reduce<readonly CityState[]>(
    (all) => [...all, tick(all.at(-1) as CityState, world)],
    [from],
  );
const strike = (city: CityState, kind: DisasterKind): CityState =>
  applyCommand(city, world.terrain, { type: 'startDisaster', kind });
const count = (city: CityState, status: Lot['status']): number =>
  city.lots.filter((lot) => lot.status === status).length;
const withoutServices = (city: CityState): CityState => ({
  ...city,
  autoMayor: false,
  lots: city.lots.filter((lot) => !lot.service),
});

beforeAll(() => {
  world = createWorld(SEED);
  const start = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  const { disaster: _, ...grown } = advance(start, world, 3000);
  calm = {
    ...grown,
    units: [],
    lots: grown.lots.map((lot) =>
      lot.status === 'ruined' || lot.status === 'burning' ? { ...lot, status: 'active' } : lot,
    ),
  };
}, 30_000);

describe('services', () => {
  it('the mayor builds every service the city needs as it grows', () => {
    const built = new Set(calm.lots.flatMap((lot) => (lot.service ? [lot.service] : [])));
    expect([...built].sort()).toEqual([
      'airbase',
      'army',
      'fire',
      'hospital',
      'police',
      'power',
      'refuse',
      'substation',
      'water',
    ]);
  });

  it('charges for a station and will not build one on a station', () => {
    const home = calm.lots.find((lot) => lot.zone === 'residential' && lot.status === 'active') as Lot;
    const next = applyCommand(calm, world.terrain, { type: 'buildService', lot: home.id, service: 'fire' });
    expect(next.funds).toBeLessThan(calm.funds);
    expect(applyCommand(next, world.terrain, { type: 'buildService', lot: home.id, service: 'army' })).toBe(
      next,
    );
  });
});

describe('vehicles', () => {
  it('follow connected roads', () => {
    const roads = new Set(calm.roads);
    const stations = calm.lots.filter((lot) => lot.service === 'fire');
    const front = (lot: Lot) => (lot.facing === 'north' ? lot.z - 1 : lot.z + 2) * GRID + lot.x;
    const route = findRoute(roads, [front(stations[0] as Lot)], frontage(calm.lots.at(-1) as Lot)) ?? [];
    expect(route.length).toBeGreaterThan(1);
    route.slice(1).forEach((cell, i) => {
      expect([1, GRID]).toContain(Math.abs(cell - (route[i] as number)));
      expect(roads.has(cell)).toBe(true);
    });
  });

  it('drive the distance asked, and no further than the end', () => {
    const unit: Unit = {
      id: 1,
      kind: 'engine',
      home: 1,
      target: 2,
      mode: 'out',
      route: [1, 2, 3],
      x: 0.5,
      z: 0.5,
    };
    expect(drive(unit, 1.5)).toMatchObject({ x: 2, z: 0.5, route: [2, 3] });
    expect(drive(unit, 99)).toMatchObject({ x: 3.5, route: [] });
  });

  it('never exceed what the stations have, and stay on the roads', () => {
    const roads = new Set(calm.roads);
    for (const city of days(strike(calm, 'meteor'), 80)) {
      const homes = new Map(city.lots.map((lot) => [lot.id, lot]));
      const groups = Map.groupBy(city.units, (unit) => `${unit.home}/${unit.kind}`);
      for (const units of groups.values()) {
        const { home, kind } = units[0] as Unit;
        const service = homes.get(home)?.service as Service;
        if (home !== 0) expect(units.length).toBeLessThanOrEqual(FLEETS[service][kind] ?? 0);
      }
      for (const unit of city.units.filter((u) => !flies(u.kind)))
        expect(roads.has(Math.floor(unit.z) * GRID + Math.floor(unit.x))).toBe(true);
    }
  });
});

describe('disasters', () => {
  it.each(['fire', 'earthquake', 'meteor'] as const)('%s does damage that is put right', (kind) => {
    const story = days(strike(calm, kind), 260);
    expect(Math.max(...story.map((city) => count(city, 'burning') + count(city, 'ruined')))).toBeGreaterThan(
      2,
    );
    const last = story.at(-1) as CityState;
    expect(last.disaster).toBeUndefined();
    expect(last.population).toBeGreaterThan(calm.population * 0.9);
    expect(last.tally.saved + last.tally.rebuilt).toBeGreaterThan(calm.tally.saved + calm.tally.rebuilt);
  });

  it('services limit the damage and speed up recovery', () => {
    const troubled = (city: CityState) =>
      days(strike(city, 'meteor'), 200).reduce(
        (sum, day) => sum + count(day, 'burning') + count(day, 'ruined'),
        0,
      );
    expect(troubled(calm)).toBeLessThan(troubled(withoutServices(calm)) * 0.7);
  });

  it('jets drive off the saucer', () => {
    const story = days(strike(calm, 'saucer'), 125);
    expect(
      story.some((city) => city.units.some((unit) => unit.kind === 'jet' && unit.mode === 'working')),
    ).toBe(true);
    expect(story.some((city) => city.news[0]?.text.includes('driven off'))).toBe(true);
  });

  it('runs one at a time, and none by themselves when switched off', () => {
    const busy = strike(calm, 'saucer');
    expect(strike(busy, 'meteor')).toBe(busy);
    expect(days(calm, 400).every((city) => city.disaster === undefined)).toBe(true);
  });

  it('strikes by itself when switched on', () => {
    const risky = applyCommand(calm, world.terrain, { type: 'setDisasters', enabled: true });
    expect(days(risky, 2500).some((city) => city.disaster !== undefined)).toBe(true);
  }, 30_000);

  it('leaves an empty map alone', () => {
    const empty = createCity(SEED);
    expect(strike(empty, 'meteor')).toBe(empty);
  });
});

describe('saves', () => {
  const session: Session = {
    hour: 14,
    speed: 4,
    alwaysDay: true,
    camera: { position: [1, 2, 3], target: [4, 5, 6] },
  };
  const memory = (limit = Number.POSITIVE_INFINITY) => {
    const items = new Map<string, string>();
    return {
      items,
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => {
        if (value.length > limit) throw new Error('QuotaExceededError');
        items.set(key, value);
      },
      removeItem: (key: string) => void items.delete(key),
    };
  };

  it('restores a city in the middle of a disaster, exactly', () => {
    const busy = days(strike(calm, 'meteor'), 20).at(-1) as CityState;
    const store = memory();
    expect(createSaves(() => store).save(busy, session)).toBe(true);
    const loaded = createSaves(() => store).load(SEED);
    expect(loaded).toEqual({ state: busy, session });
    expect(serialise(advance(loaded?.state as CityState, world, 40))).toBe(
      serialise(advance(busy, world, 40)),
    );
  });

  it('keeps several cities and drops the oldest', () => {
    const store = memory();
    const saves = createSaves(() => store);
    const seeds = Array.from({ length: MAX_CITIES + 1 }, (_, i) => i + 1);
    for (const seed of seeds) saves.save(createCity(seed), session);
    expect(saves.list().map((city) => city.seed)).toEqual(seeds.slice(1).reverse());
    expect(saves.load(1)).toBeUndefined();
    expect(store.items.size).toBe(MAX_CITIES + 1);
  });

  it('brings a city from the first version up to date', () => {
    const { units: _, tally: __, disasters: ___, ...rest } = createCity(7);
    const store = memory();
    store.setItem('city-save-v1', JSON.stringify({ ...rest, version: 1 }));
    const saves = createSaves(() => store);
    saves.migrate();
    expect(saves.load(7)?.state).toMatchObject({ version: 2, units: [], disasters: true });
    expect(store.getItem('city-save-v1')).toBeNull();
    expect(deserialise(JSON.stringify({ ...rest, version: 1 }))?.tally.rescued).toBe(0);
  });

  it('reports a full or blocked store instead of failing', () => {
    expect(createSaves(() => memory(10)).save(createCity(1), session)).toBe(false);
    const blocked = createSaves(() => {
      throw new Error('SecurityError');
    });
    expect(blocked.save(createCity(1), session)).toBe(false);
    expect(blocked.list()).toEqual([]);
    expect(() => blocked.migrate()).not.toThrow();
  });
});

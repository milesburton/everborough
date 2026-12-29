import { beforeAll, describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { advance, createCity, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand, attempt } from '../src/sim/commands.ts';
import { census, demandFor, MAX_LEVEL } from '../src/sim/economy.ts';
import { mayorCommands } from '../src/sim/mayor.ts';
import { fractal, hash } from '../src/sim/random.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import { cellIndex, heightAt } from '../src/sim/terrain.ts';
import type { CityState, Command, Lot } from '../src/sim/types.ts';
import { monthOf, weatherOdds } from '../src/sim/weather.ts';

const SEED = 42;
let world: World;
let town: CityState;

const freeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(freeze);
  }
  return value;
};

beforeAll(() => {
  world = createWorld(SEED);
  town = freeze(advance(createCity(SEED), world, 900));
});

describe('randomness', () => {
  it('repeats for the same inputs and spreads evenly', () => {
    expect(hash(1, 2, 3)).toBe(hash(1, 2, 3));
    expect(hash(1, 2, 3)).not.toBe(hash(1, 3, 2));
    const rolls = Array.from({ length: 4000 }, (_, i) => hash(9, i));
    expect(rolls.every((roll) => roll >= 0 && roll < 1)).toBe(true);
    expect(rolls.reduce((a, b) => a + b, 0) / rolls.length).toBeCloseTo(0.5, 1);
    expect(fractal(1, 0.4, 0.8)).toBeGreaterThanOrEqual(0);
  });
});

describe('map', () => {
  it.each([1, 7, 42, 2027, 999_999])('seed %i has room for a city, with roads only on land', (seed) => {
    const { terrain, plan } = createWorld(seed);
    expect(plan.blocks.length).toBeGreaterThan(40);
    for (const block of plan.blocks) for (const cell of block.roads) expect(terrain.cells[cell]).toBe('land');
    expect(plan.bridges.length).toBeGreaterThan(0);
  });

  it('keeps the town centre flat', () => {
    expect(heightAt(SEED, GRID / 2, GRID / 2 - 8)).toBeCloseTo(0);
  });
});

describe('simulation', () => {
  it('gives the same city for the same seed, and a different one for another', () => {
    const run = (seed: number) => serialise(advance(createCity(seed), createWorld(seed), 300));
    expect(run(5)).toBe(run(5));
    expect(run(5)).not.toBe(run(6));
  });

  it('never changes the state it was given', () => {
    const before = serialise(town);
    expect(() => advance(town, world, 30)).not.toThrow();
    expect(serialise(town)).toBe(before);
  });

  it('grows slowly from nothing into a mixed town', () => {
    const later = advance(town, world, 2500);
    expect(town.population).toBeGreaterThan(300);
    expect(later.population).toBeGreaterThan(town.population * 3);
    for (const zone of ['residential', 'commercial', 'industrial', 'park'] as const)
      expect(later.lots.some((lot) => lot.zone === zone)).toBe(true);
    expect(later.lots.every((lot) => lot.level <= MAX_LEVEL[lot.zone])).toBe(true);
  });

  it('keeps lots off roads and off each other', () => {
    const cells = town.lots.flatMap(({ x, z }) =>
      [0, 1].flatMap((dx) => [0, 1].map((dz) => cellIndex(x + dx, z + dz))),
    );
    expect(new Set(cells).size).toBe(cells.length);
    const roads = new Set(town.roads);
    expect(cells.some((cell) => roads.has(cell))).toBe(false);
  });

  it('counts only finished buildings', () => {
    const lot = { zone: 'residential', level: 2, status: 'active' } as Lot;
    expect(census([lot, { ...lot, status: 'building' }]).population).toBe(12);
  });

  it('wants homes when there are jobs, and jobs when there are people', () => {
    expect(demandFor(10, { commercial: 200, industrial: 200 }).residential).toBeGreaterThan(0.5);
    expect(demandFor(2000, { commercial: 5, industrial: 5 }).industrial).toBeGreaterThan(0.5);
    expect(demandFor(5000, { commercial: 0, industrial: 0 }).residential).toBeLessThan(0);
  });
});

describe('commands', () => {
  const site = () => world.plan.blocks.find((block) => block.sites.length > 2)?.sites.slice(0, 2) ?? [];

  const block = () => world.plan.blocks.find((candidate) => candidate.sites.length > 2);
  const withRoad = () =>
    applyCommand(createCity(SEED), world.terrain, { type: 'buildRoad', cells: block()?.roads ?? [] });

  it('zones free land beside a road and charges for it', () => {
    const start = withRoad();
    const next = applyCommand(start, world.terrain, { type: 'zone', zone: 'commercial', sites: site() });
    expect(next.lots).toHaveLength(2);
    expect(next.funds).toBeLessThan(start.funds);
    expect(applyCommand(next, world.terrain, { type: 'zone', zone: 'park', sites: site() })).toBe(next);
  });

  it('says why it refuses', () => {
    const city = createCity(SEED);
    const why = (from: CityState, command: Command) => {
      const outcome = attempt(from, world.terrain, command);
      expect(applyCommand(from, world.terrain, command)).toBe(from);
      return 'problem' in outcome ? outcome.problem : undefined;
    };
    const lot = town.lots[0] as Lot;
    const roads = block()?.roads ?? [];
    expect(why(city, { type: 'buildRoad', cells: [world.terrain.cells.indexOf('hill')] })).toMatch('steep');
    expect(why(city, { type: 'buildRoad', cells: [-5] })).toMatch('steep');
    expect(why(town, { type: 'buildRoad', cells: [cellIndex(lot.x, lot.z)] })).toMatch('in the way');
    expect(why({ ...city, funds: 1 }, { type: 'buildRoad', cells: roads })).toMatch('money');
    expect(why(withRoad(), { type: 'buildRoad', cells: roads })).toMatch('already');
    expect(why(city, { type: 'zone', zone: 'park', sites: site() })).toMatch('beside a road');
    expect(why(city, { type: 'demolish', cells: [0] })).toMatch('Nothing');
  });

  it('demolishes plots and roads', () => {
    const lot = town.lots[0] as Lot;
    const next = applyCommand(town, world.terrain, { type: 'demolish', cells: [cellIndex(lot.x, lot.z)] });
    expect(next.lots).toHaveLength(town.lots.length - 1);
    const road = town.roads[0] as number;
    expect(applyCommand(town, world.terrain, { type: 'demolish', cells: [road] }).roads).not.toContain(road);
  });

  it('lets a player take over from the automatic mayor', () => {
    const manual = applyCommand(createCity(SEED), world.terrain, { type: 'setAutoMayor', enabled: false });
    expect(mayorCommands(manual, world.terrain, world.plan)).toEqual([]);
    expect(advance(manual, world, 200).roads).toHaveLength(0);
  });
});

describe('weather', () => {
  const during = (kind: 'tornado' | 'flood' | 'storm' | 'snow', days: number, city = town) =>
    Array.from({ length: days }).reduce<{ city: CityState; wrecked: Set<number> }>(
      ({ city: today, wrecked }) => {
        const next = tick(today, world);
        for (const lot of next.lots) if (lot.status === 'ruined') wrecked.add(lot.id);
        return { city: next, wrecked };
      },
      { city: applyCommand(city, world.terrain, { type: 'setWeather', kind }), wrecked: new Set() },
    );

  it('snows only in winter unless asked', () => {
    expect(weatherOdds(6).snow).toBe(0);
    expect(weatherOdds(0).snow).toBeGreaterThan(0);
    expect(monthOf(0)).toBe(0);
    expect(monthOf(359)).toBe(11);
  });

  it('tornadoes wreck buildings, which are cleared and rebuilt', () => {
    const { city, wrecked } = during('tornado', 70);
    expect(wrecked.size).toBeGreaterThan(0);
    const later = advance(city, world, 400);
    const survivors = later.lots.filter((lot) => wrecked.has(lot.id));
    expect(survivors.some((lot) => lot.status === 'active' || lot.status === 'building')).toBe(true);
  });

  it('floods raise the river, then drain away', () => {
    const { city } = during('flood', 30);
    expect(city.weather.river).toBe(1);
    const dry = applyCommand(city, world.terrain, { type: 'setWeather', kind: 'clear' });
    expect(advance(dry, world, 38).weather.river).toBe(0);
  });

  it('settles snow on the ground', () => {
    expect(during('snow', 35).city.weather.snow).toBeGreaterThan(0.9);
  });

  it('lightning sets buildings on fire during a storm', () => {
    const storms = Array.from({ length: 80 }).reduce<readonly CityState[]>(
      (days) => [...days, tick(days.at(-1) as CityState, world)],
      [applyCommand(town, world.terrain, { type: 'setWeather', kind: 'storm' })],
    );
    expect(
      storms.some(
        (city) => city.weather.strike !== undefined && city.lots.some((lot) => lot.status === 'burning'),
      ),
    ).toBe(true);
  });
});

describe('saves', () => {
  it('round-trips and carries on exactly where it left off', () => {
    const loaded = deserialise(serialise(town));
    expect(loaded).toEqual(town);
    expect(serialise(advance(loaded as CityState, world, 50))).toBe(serialise(advance(town, world, 50)));
  });

  it.each([null, '', 'nonsense', '{}', 'null', '{"version":9}'])('ignores a bad save: %s', (text) => {
    expect(deserialise(text)).toBeUndefined();
  });
});

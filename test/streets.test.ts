import { beforeAll, describe, expect, it } from 'vitest';
import { advance, createCity, createTown, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { capacity } from '../src/sim/economy.ts';
import { budgetOf, cityScale, economyAt, paidShare } from '../src/sim/finance.ts';
import { appeal } from '../src/sim/needs.ts';
import { deserialise } from '../src/sim/save.ts';
import {
  CARE,
  crimeScenes,
  homelessIn,
  neglectAhead,
  shutShops,
  squalorAt,
  streetLevel,
} from '../src/sim/streets.ts';
import type { CityState, Lot } from '../src/sim/types.ts';

const SEED = 2027;
let world: World;
let city: CityState;
let slum: CityState;

const care = (from: CityState, percent: number): CityState =>
  applyCommand(from, world.terrain, { type: 'setCare', percent });

beforeAll(() => {
  world = createWorld(SEED);
  const quiet = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  city = advance(quiet, world, 2200);
  slum = advance(care({ ...city, autoMayor: false }, 0), world, 1200);
});

describe('the economy', () => {
  it('has good years and bad, and small towns hardly notice', () => {
    const years = Array.from({ length: 60 }, (_, i) =>
      economyAt({ seed: SEED, day: i * 180, population: 20_000 }),
    );
    expect(Math.min(...years)).toBeLessThan(0.9);
    expect(Math.max(...years)).toBeGreaterThan(1.1);
    expect(economyAt({ seed: SEED, day: 900, population: 300 })).toBe(1);
    expect(cityScale(300)).toBe(0);
  });

  it('leaves a city short of money for a good part of its life', () => {
    let state = createCity(SEED);
    let short = 0;
    for (let day = 0; day < 4500; day += 1) {
      state = tick(state, world);
      if (budgetOf(state).total < 0) short += 1;
    }
    expect(short / 4500).toBeGreaterThan(0.15);
    expect(short / 4500).toBeLessThan(0.7);
    expect(state.funds).toBeLessThan(200_000);
  });

  it('charges for clearing up after disasters', () => {
    const lots = city.lots.map((lot, i): Lot => (i < 10 ? { ...lot, status: 'ruined', trapped: 0 } : lot));
    expect(budgetOf({ ...city, lots }).repairs).toBe(15);
  });
});

describe('street services', () => {
  it('cost more the more is spent, in whole steps within limits', () => {
    expect(care(city, 999).care).toBe(CARE.highest);
    expect(care(city, -5).care).toBe(CARE.lowest);
    expect(care(city, 60).care).toBe(50);
    expect(budgetOf(care(city, 150)).streets).toBeCloseTo(budgetOf(care(city, 50)).streets * 3);
  });

  it('slip when they are cut, or when the bills go unpaid', () => {
    expect(neglectAhead(care(city, 0), 1)).toBeGreaterThan(neglectAhead(care(city, 100), 1) + 0.4);
    expect(neglectAhead(city, 0.2)).toBeGreaterThan(neglectAhead(city, 1));
    expect(paidShare({ ...city, funds: 1e6 })).toBe(1);
    expect(paidShare({ ...city, funds: 0, taxRate: 5 })).toBeLessThan(1);
  });

  it('leave tents, crime and shut shops when neglected', () => {
    expect(streetLevel(slum.neglect)).toBeGreaterThanOrEqual(3);
    expect(homelessIn(slum)).toBeGreaterThan(homelessIn({ ...slum, neglect: 0 }) * 3);
    expect(shutShops(slum)).toBeGreaterThan(5);
    expect(slum.lots.filter((lot) => lot.shut).every((lot) => capacity(lot) === 0)).toBe(true);
    expect(crimeScenes(slum).length).toBeGreaterThan(0);
    const home = slum.lots.find((lot) => lot.zone === 'residential' && lot.status === 'active') as Lot;
    expect(squalorAt(slum, home)).toBeGreaterThan(0.3);
    expect(appeal(slum, home)).toBeLessThan(appeal({ ...slum, neglect: 0 }, home));
  });

  it('can always be put right', () => {
    const better = advance(care({ ...slum, funds: 1e6 }, 125), world, 1500);
    expect(streetLevel(better.neglect)).toBeLessThanOrEqual(1);
    expect(shutShops(better)).toBeLessThan(shutShops(slum) / 3);
    expect(better.population).toBeGreaterThan(5000);
  });

  it('send the police to crimes', () => {
    const days = Array.from({ length: 40 }).reduce<readonly CityState[]>(
      (all) => all.concat(tick(all.at(-1) as CityState, world)),
      [slum],
    );
    expect(days.some((day) => day.units.some((unit) => unit.kind === 'police'))).toBe(true);
  });

  it('do not trouble a small town, or a save from before they existed', () => {
    expect(advance(createTown(SEED, world), world, 300).neglect).toBe(0);
    const { care: _, neglect: __, ...old } = city;
    expect(deserialise(JSON.stringify(old))).toMatchObject({ care: CARE.usual, neglect: 0 });
  });
});

describe('a fire on a building site', () => {
  it('does not finish the building', () => {
    const lots = city.lots.map(
      (lot, i): Lot =>
        i === 0
          ? { ...lot, status: 'burning', progress: 0.3, heat: 0.001, damage: 0, zone: 'residential' }
          : lot,
    );
    const units = [1, 2].map((id) => ({
      id,
      kind: 'engine' as const,
      home: 0,
      target: lots[0]?.id ?? 0,
      mode: 'working' as const,
      route: [],
      x: 0,
      z: 0,
    }));
    const after = tick({ ...city, autoMayor: false, disasters: false, lots, units }, world).lots[0];
    expect(after?.status).toBe('building');
    expect(after?.progress).toBeLessThan(0.5);
  });
});

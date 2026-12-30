import { beforeAll, describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { advance, createCity, createTown, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand, attempt } from '../src/sim/commands.ts';
import { faultLine, openRoads } from '../src/sim/fault.ts';
import {
  budgetOf,
  dailyBalance,
  LOANS,
  MAX_LOANS,
  RESCUE,
  settle,
  TAX,
  taxEffect,
} from '../src/sim/finance.ts';
import { cellsOf } from '../src/sim/lots.ts';
import { flies } from '../src/sim/response.ts';
import { deserialise } from '../src/sim/save.ts';
import type { CityState } from '../src/sim/types.ts';

const SEED = 7;
let world: World;
let city: CityState;
let quake: readonly CityState[];

beforeAll(() => {
  world = createWorld(SEED);
  const quiet = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  const { disaster: _, ...grown } = advance(quiet, world, 2600);
  city = grown;
  const story = [applyCommand(city, world.terrain, { type: 'startDisaster', kind: 'earthquake' })];
  for (let i = 0; i < 240; i += 1) story.push(tick(story.at(-1) as CityState, world));
  quake = story;
});

describe('the crack', () => {
  it('breaks the roads it crosses, outwards from the epicentre', () => {
    const broken = quake.map((day) => day.broken.length);
    expect(broken[0]).toBe(0);
    expect(Math.max(...broken)).toBeGreaterThan(4);
    expect(broken[2]).toBeLessThan(broken[5] as number);
    const { fault } = quake[0] as CityState;
    const line = faultLine(SEED, fault as NonNullable<typeof fault>);
    const crossed = new Set(line.map(({ x, z }) => Math.floor(z) * GRID + Math.floor(x)));
    for (const { cell } of quake[6]?.broken ?? []) expect(crossed.has(cell)).toBe(true);
  });

  it('brings down every building it runs beneath', () => {
    const { fault } = quake[0] as CityState;
    const line = faultLine(SEED, fault as NonNullable<typeof fault>).filter(({ width }) => width > 0.05);
    const cells = new Set(line.map(({ x, z }) => Math.floor(z) * GRID + Math.floor(x)));
    const doomed = city.lots.filter(
      (lot) => lot.status === 'active' && lot.zone !== 'park' && cellsOf(lot).some((cell) => cells.has(cell)),
    );
    expect(doomed.length).toBeGreaterThan(2);
    const wrecked = new Set(
      quake
        .slice(0, 9)
        .flatMap((day) => day.lots.filter((lot) => lot.status === 'ruined').map((lot) => lot.id)),
    );
    expect(doomed.every((lot) => wrecked.has(lot.id))).toBe(true);
  });

  it('is never driven across, and is mended in the end', () => {
    for (const day of quake) {
      const open = openRoads(day);
      for (const unit of day.units.filter((u) => !flies(u.kind)))
        for (const cell of unit.route) expect(open.has(cell)).toBe(true);
    }
    expect(quake.at(-1)?.broken).toHaveLength(0);
    expect(quake.at(-1)?.roads).toEqual(expect.arrayContaining([...city.roads]));
    expect(quake.some((day) => day.news[0]?.text === 'Every road has reopened.')).toBe(true);
  });

  it('is mended sooner with the army', () => {
    const mended = (from: CityState): number => {
      let day = applyCommand(from, world.terrain, { type: 'startDisaster', kind: 'earthquake' });
      for (let i = 1; i < 300; i += 1) {
        day = tick(day, world);
        if (i > 8 && day.broken.length === 0) return i;
      }
      return 300;
    };
    const alone = { ...city, autoMayor: false, lots: city.lots.filter((lot) => !lot.service) };
    expect(mended(city)).toBeLessThan(mended(alone) * 0.8);
  });
});

describe('taxes', () => {
  it('bring in more when higher, but dampen demand', () => {
    const at = (rate: number) => applyCommand(city, world.terrain, { type: 'setTax', rate });
    expect(budgetOf(at(10)).tax).toBeCloseTo(budgetOf(at(5)).tax * 2);
    // Above the usual rate, some of it is dodged.
    expect(budgetOf(at(15)).tax).toBeGreaterThan(budgetOf(at(10)).tax);
    expect(budgetOf(at(15)).tax).toBeLessThan(budgetOf(at(10)).tax * 1.5);
    expect(at(99).taxRate).toBe(TAX.highest);
    expect(at(-3).taxRate).toBe(TAX.lowest);
    expect(taxEffect(5)).toBeGreaterThan(0);
    expect(taxEffect(TAX.usual)).toBeCloseTo(0);
    expect(Math.abs(taxEffect(15))).toBeLessThan(0.2);
  });

  it('add up to the daily balance', () => {
    const { total, tax, grant, bills, ...costs } = budgetOf(city);
    expect(total).toBeCloseTo(
      tax + grant + bills - Object.values(costs).reduce((sum, cost) => sum + cost, 0),
    );
    expect(dailyBalance(city)).toBe(total);
  });
});

describe('loans', () => {
  const borrow = (from: CityState, amount: number) =>
    attempt(from, world.terrain, { type: 'takeLoan', amount });

  it('are paid back in full, with interest, and can be cleared early', () => {
    const town = { ...createTown(SEED, world), disasters: false, funds: 50_000 };
    const lent = applyCommand(town, world.terrain, { type: 'takeLoan', amount: 5_000 });
    expect(lent.funds).toBe(55_000);
    expect(lent.loans[0]?.owed).toBeCloseTo(5_400);
    expect(advance(lent, world, 1100).loans).toHaveLength(0);
    const cleared = applyCommand(lent, world.terrain, { type: 'repayLoan', loan: lent.loans[0]?.id ?? 0 });
    expect(cleared.loans).toHaveLength(0);
    expect(cleared.funds).toBeCloseTo(49_600);
  });

  it('are limited by size of town and number', () => {
    const town = createTown(SEED, world);
    expect(borrow(town, 50_000)).toHaveProperty('problem', 'Needs a town of 5,000 people');
    expect(borrow(town, 123)).toHaveProperty('problem');
    const twice = [0, 1].reduce(
      (state, i) =>
        applyCommand({ ...state, day: state.day + i }, world.terrain, {
          type: 'takeLoan',
          amount: LOANS[0]?.amount ?? 0,
        }),
      town as CityState,
    );
    expect(twice.loans).toHaveLength(MAX_LOANS);
    expect(borrow({ ...twice, day: twice.day + 1 }, 5_000)).toHaveProperty('problem', 'Pay off a loan first');
  });
});

describe('the safety net', () => {
  it('never lets running costs create a debt, and lets loan payments wait', () => {
    const lent = applyCommand(city, world.terrain, { type: 'takeLoan', amount: 5_000 });
    const broke = {
      ...lent,
      funds: 0,
      taxRate: 5,
      population: 100,
      jobs: { commercial: 0, industrial: 0 },
      rescued: lent.day,
    };
    expect(dailyBalance(broke)).toBeLessThan(0);
    const after = settle(broke);
    expect(after.funds).toBe(0);
    expect(after.loans).toEqual(broke.loans);
  });

  it('sends a grant to a town that has run dry, at most once a year', () => {
    const broke = { ...city, funds: 20, taxRate: 5 };
    const poor = { ...broke, population: 100, jobs: { commercial: 0, industrial: 0 } };
    const helped = settle(poor);
    expect(helped).toMatchObject({ rescued: poor.day });
    expect(helped.funds).toBeGreaterThanOrEqual(RESCUE.amount);
    expect(settle({ ...poor, rescued: poor.day - 10 }).funds).toBeLessThan(RESCUE.amount);
  });

  it.each([1, 42, 2027])('city %i looks after itself for years', (seed) => {
    const map = createWorld(seed);
    let day = createCity(seed);
    let lowest = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 2600; i += 1) {
      day = tick(day, map);
      lowest = Math.min(lowest, day.funds);
    }
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(day.population).toBeGreaterThan(5000);
    expect(day.taxRate).toBeLessThanOrEqual(13);
  });

  it('gives older saves the usual tax and no debts', () => {
    const { taxRate: _, loans: __, broken: ___, ...old } = city;
    expect(deserialise(JSON.stringify(old))).toMatchObject({ taxRate: TAX.usual, loans: [], broken: [] });
  });
});

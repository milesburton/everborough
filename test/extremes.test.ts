import { beforeAll, describe, expect, it } from 'vitest';
import { bombersWanted } from '../src/sim/bomber.ts';
import { advance, createCity, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand, attempt } from '../src/sim/commands.ts';
import { budgetOf } from '../src/sim/finance.ts';
import { districtsOff, isExposed, PROOFING, rationingNeeded, unprotected } from '../src/sim/grid.ts';
import { districtOf } from '../src/sim/needs.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import type { CityState, Lot, WeatherKind } from '../src/sim/types.ts';
import { isFreezing, outputOf, peopleInTheDark, suppliesOf } from '../src/sim/utilities.ts';
import { dryness, temperatureAt, weatherOdds } from '../src/sim/weather.ts';
import { describeLot } from '../src/ui/describe.ts';
import { alertFor } from '../src/ui/hud.ts';

const SEED = 2027;
let world: World;
let city: CityState;

/** The city in the worst weather of its kind, already well set in. */
const gripped = (kind: WeatherKind, days = 80): CityState => ({
  ...city,
  weather: {
    kind,
    since: city.day - 20,
    until: city.day + days,
    force: 1,
    river: kind === 'drought' ? -1 : 0,
    snow: 0,
  },
});
const unmanaged = (from: CityState): CityState => ({ ...from, autoMayor: false });
const days = (from: CityState, count: number): readonly CityState[] => {
  const all = [from];
  for (let i = 0; i < count; i += 1) all.push(tick(all.at(-1) as CityState, world));
  return all;
};

beforeAll(() => {
  world = createWorld(SEED);
  const quiet = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  const { froze: _, ...grown } = advance(quiet, world, 3600);
  const lots = grown.lots.map((lot): Lot => {
    const { proofed: __, outage: ___, ...rest } = lot;
    return rest;
  });
  city = { ...grown, lots };
}, 30_000);

describe('extreme weather', () => {
  it('comes in its own season', () => {
    expect([weatherOdds(0).freeze > 0, weatherOdds(6).freeze]).toEqual([true, 0]);
    expect([weatherOdds(6).heatwave > 0, weatherOdds(0).heatwave]).toEqual([true, 0]);
    expect([weatherOdds(5).drought > 0, weatherOdds(0).drought]).toEqual([true, 0]);
  });

  it('is felt in the temperature', () => {
    expect(temperatureAt(gripped('freeze'))).toBeLessThan(-15);
    expect(temperatureAt(gripped('heatwave'))).toBeGreaterThan(35);
  });

  it('raises the need for power, and freezes plants that are not protected', () => {
    const { power } = suppliesOf(gripped('freeze'));
    const usual = suppliesOf({ ...city, weather: { ...city.weather, kind: 'cloudy' } }).power;
    expect(power.need).toBeGreaterThan(usual.need * 1.4);
    expect(power.own).toBeLessThan(usual.own * 0.8);
    const plant = city.lots.find((lot) => lot.service === 'power') as Lot;
    const cold = gripped('freeze');
    expect(outputOf(cold, { ...plant, proofed: true })).toBeGreaterThan(outputOf(cold, plant) * 1.2);
  });

  it('lets the river fall in a drought, and rise again after it', () => {
    const start = { ...city, weather: { ...city.weather, river: 0, until: city.day + 400 } };
    const dry = advance(
      { ...start, weather: { ...start.weather, kind: 'drought', since: start.day, force: 0.9 } },
      world,
      70,
    );
    expect(dryness(dry)).toBeCloseTo(0.9);
    expect(suppliesOf(dry).water.own).toBeLessThan(suppliesOf(city).water.own * 0.8);
    const blazes = Array.from({ length: 9 }, (_, patch) => ({ patch, fuel: 1 }));
    expect(bombersWanted({ ...dry, blazes })).toBe(1);
    const wet = { ...dry, weather: { ...dry.weather, kind: 'rain' as const } };
    expect(advance(wet, world, 40).weather.river).toBe(0);
  });
});

describe('the grid', () => {
  let story: readonly CityState[];
  beforeAll(() => {
    story = days(unmanaged(gripped('freeze', 70)), 190);
  }, 30_000);

  it('collapses if a severe freeze is ignored, and comes back district by district', () => {
    const down = story.findIndex((day) => day.blackout !== undefined);
    expect(down).toBeGreaterThan(10);
    const dark = story.slice(down).map(peopleInTheDark);
    expect(dark[1]).toBeGreaterThan((story[down]?.population ?? 0) * 0.9);
    expect(new Set(dark).size).toBeGreaterThan(5);
    expect(story.at(-1)?.blackout).toBeUndefined();
    expect(peopleInTheDark(story.at(-1) as CityState)).toBe(0);
    const news = story.flatMap((day) => day.news.map(({ text }) => text));
    expect(news.some((text) => text.includes('grid has gone down'))).toBe(true);
    expect(news.some((text) => text.includes('grid is back'))).toBe(true);
  });

  it('restores districts with a hospital first', () => {
    const wards = new Set(city.lots.filter((lot) => lot.service === 'hospital').map(districtOf));
    const down = story.find((day) => day.blackout !== undefined && day.day - day.blackout > 13);
    if (!down) throw new Error('no blackout');
    // Only the restart matters here, not the cuts that follow it.
    const calm = { ...down, weather: { ...down.weather, kind: 'clear' as const } };
    const off = districtsOff({ ...calm, grace: calm.day + 1 });
    expect([...wards].some((id) => !off.has(id))).toBe(true);
  });

  it('holds when the mayor is in charge', () => {
    const managed = days(gripped('freeze', 70), 100);
    expect(managed.some((day) => day.blackout !== undefined)).toBe(false);
    expect(managed.some((day) => day.rationing === 2)).toBe(true);
    expect(managed.at(-1)?.rationing).toBe(0);
  }, 20_000);

  it('leaves homes cold, and says so', () => {
    const day = story.find((candidate) =>
      candidate.lots.some((lot) => isFreezing(candidate, lot) && lot.dark),
    );
    const home = day?.lots.find((lot) => isFreezing(day, lot) && lot.dark);
    if (!day || !home) throw new Error('everyone is warm');
    expect(describeLot(day, home).rows).toContainEqual(
      expect.objectContaining({ label: 'Heating', tone: 'bad' }),
    );
    const lots = day.lots.filter((lot) => lot.status === 'active');
    expect(alertFor({ ...day, lots, broken: [], blazes: [] })?.text).toMatch(/without heating$/);
  });
});

describe('getting ready', () => {
  it('protects plants for a price, as far as the money goes', () => {
    const open = unprotected(city.lots).length;
    expect(open).toBeGreaterThan(2);
    const rich = applyCommand({ ...city, funds: 50_000 }, world.terrain, { type: 'weatherproof' });
    expect(unprotected(rich.lots)).toHaveLength(0);
    expect(rich.funds).toBe(50_000 - open * PROOFING);
    const poor = applyCommand({ ...city, funds: PROOFING * 2 + 1 }, world.terrain, { type: 'weatherproof' });
    expect(unprotected(poor.lots)).toHaveLength(open - 2);
    expect(attempt(rich, world.terrain, { type: 'weatherproof' })).toHaveProperty('problem');
  });

  it('is something the mayor only thinks of after a deep freeze', () => {
    const rich = { ...city, funds: 80_000, weather: { ...city.weather, until: city.day + 200 } };
    const proofed = (from: CityState) => advance(from, world, 150).lots.some((lot) => lot.proofed);
    expect(proofed(rich)).toBe(false);
    expect(proofed({ ...rich, froze: true })).toBe(true);
  }, 20_000);

  it('includes rationing, which saves power and costs tax', () => {
    const cold = gripped('freeze');
    expect(rationingNeeded(cold)).toBe(2);
    const shut = applyCommand(cold, world.terrain, { type: 'setRationing', level: 2 });
    expect(suppliesOf(shut).power.need).toBeLessThan(suppliesOf(cold).power.need * 0.8);
    expect(budgetOf(shut).tax).toBeLessThan(budgetOf(cold).tax);
  });
});

describe('plants', () => {
  it('are knocked out by storms and mended again', () => {
    const start = {
      ...unmanaged(city),
      weather: { ...city.weather, kind: 'storm' as const, until: city.day + 400 },
    };
    const story = days(start, 300);
    const hit = story.find((day) => day.lots.some((lot) => lot.outage));
    const plant = hit?.lots.find((lot) => lot.outage);
    if (!hit || !plant) throw new Error('nothing was hit');
    expect(isExposed(plant)).toBe(true);
    expect(outputOf(hit, plant)).toBe(0);
    expect(describeLot(hit, plant).rows).toContainEqual(expect.objectContaining({ label: 'Out of action' }));
    const later = story.find((day) => day.day > (plant.outage?.until ?? 0));
    expect(later?.lots.find((lot) => lot.id === plant.id)?.outage?.until).not.toBe(plant.outage?.until);
    if (plant.service === 'substation')
      expect(hit.lots.some((lot) => lot.dark && districtOf(lot) === districtOf(plant))).toBe(true);
  }, 30_000);
});

describe('saves', () => {
  it('from before extreme weather still open', () => {
    const { strain: _, rationing: __, ...old } = JSON.parse(serialise(city));
    expect(deserialise(JSON.stringify(old))).toMatchObject({ strain: 0, rationing: 0 });
  });
});

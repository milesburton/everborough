import { beforeAll, describe, expect, it } from 'vitest';
import { advance, createCity, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand } from '../src/sim/commands.ts';
import { capacity } from '../src/sim/economy.ts';
import { budgetOf } from '../src/sim/finance.ts';
import { districtsOff } from '../src/sim/grid.ts';
import { districtOf } from '../src/sim/needs.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import { emptyHomes } from '../src/sim/streets.ts';
import { riverDistance } from '../src/sim/terrain.ts';
import type { CityState, Lot, Service } from '../src/sim/types.ts';
import {
  cleanOutput,
  GRACE_DAYS,
  hardship,
  isPlant,
  OUTPUT,
  outputOf,
  ownSupply,
  peopleInTheDark,
  suppliesOf,
  UTILITIES,
  WATERSIDE,
} from '../src/sim/utilities.ts';
import { describeLot } from '../src/ui/describe.ts';
import { alertFor } from '../src/ui/hud.ts';

const SEED = 42;
let world: World;
let city: CityState;

/** The same city with some of its plants gone, and nobody to replace them. */
const without = (from: CityState, ...services: readonly Service[]): CityState => ({
  ...from,
  autoMayor: false,
  lots: from.lots.filter((lot) => !lot.service || !services.includes(lot.service)),
});

beforeAll(() => {
  world = createWorld(SEED);
  const quiet = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  city = advance(quiet, world, 3000);
}, 30_000);

describe('supply', () => {
  it('comes from the region while a town is small', () => {
    const village = advance(createCity(SEED), world, 200);
    for (const utility of UTILITIES)
      expect(suppliesOf(village)[utility]).toMatchObject({ own: 0, bought: 0, short: 0 });
  });

  it('is planned by the mayor, so a growing city never runs short for long', () => {
    expect(city.population).toBeGreaterThan(5000);
    expect(city.lots.filter((lot) => isPlant(lot.service)).length).toBeGreaterThanOrEqual(3);
    for (const utility of UTILITIES) {
      const { need, own, region, short } = suppliesOf(city)[utility];
      expect(short).toBe(0);
      expect(own + region).toBeGreaterThan(need * 0.8);
    }
  });

  it('falls short once the most that can be bought in is used up', () => {
    const { need, region, bought, short } = suppliesOf(without(city, 'power', 'solar')).power;
    expect(bought).toBeCloseTo(need * 0.2);
    expect(short).toBeCloseTo(1 - region / need - 0.2);
  });

  it('from the sun and wind is weaker in winter and under cloud', () => {
    const at = (day: number, kind: CityState['weather']['kind']) =>
      cleanOutput({ day, weather: { ...city.weather, kind } });
    expect(at(180, 'clear')).toBeGreaterThan(at(0, 'clear'));
    expect(at(180, 'clear')).toBeGreaterThan(at(180, 'rain'));
  });

  it('of water is best beside the river', () => {
    const spots = Array.from({ length: 116 }, (_, z) => ({ x: 60, z, service: 'water' as const }));
    const near = spots.find((spot) => riverDistance(SEED, spot.x + 1, spot.z + 1) <= WATERSIDE);
    const far = spots.find((spot) => riverDistance(SEED, spot.x + 1, spot.z + 1) > WATERSIDE);
    if (!near || !far) throw new Error('no spots');
    expect(outputOf(city, near)).toBe(OUTPUT.water);
    expect(outputOf(city, far)).toBeLessThan(OUTPUT.water ?? 0);
  });
});

describe('a power cut', () => {
  let cut: CityState;
  beforeAll(() => {
    cut = tick(without(city, 'power', 'solar'), world);
  });

  it('switches off enough districts to cover the shortage, and no emergency services', () => {
    expect(peopleInTheDark(cut)).toBeGreaterThan(0);
    expect(cut.lots.some((lot) => lot.dark && lot.service)).toBe(false);
    const off = new Set(cut.lots.filter((lot) => lot.dark).map(districtOf));
    expect(off).toEqual(districtsOff({ ...cut, day: cut.day }));
  });

  it('moves round, and leaves districts with a hospital until last', () => {
    const wards = new Set(city.lots.filter((lot) => lot.service === 'hospital').map(districtOf));
    // Take plants away one at a time until there is only just too little.
    const plants = city.lots.filter((lot) => isPowerStation(lot));
    const mild = plants
      .map((_, i) => ({ ...city, lots: city.lots.filter((lot) => !plants.slice(0, i + 1).includes(lot)) }))
      .find((less) => suppliesOf(less).power.short > 0);
    if (!mild) throw new Error('still enough power');
    const turns = [0, 8, 16, 24, 32, 40].map((day) => districtsOff({ ...mild, day: mild.day + day }));
    expect(new Set(turns.map((off) => [...off].sort().join())).size).toBeGreaterThan(1);
    const all = new Set(city.lots.map(districtOf));
    for (const off of turns)
      if ([...off].some((id) => wards.has(id)))
        expect([...all].filter((id) => !off.has(id) && !wards.has(id) && usesPower(id))).toHaveLength(0);
  });
  const usesPower = (id: number): boolean =>
    city.lots.some((lot) => districtOf(lot) === id && !lot.service && capacity(lot) > 0);

  it('costs the city tax, wears the streets down, and says so', () => {
    expect(budgetOf(cut).tax).toBeLessThan(budgetOf(city).tax);
    expect(hardship(cut)).toBeGreaterThan(hardship(city));
    expect(cut.news.some(({ text }) => text.includes('not enough power'))).toBe(true);
    const calm = cut.lots.filter((lot) => lot.status === 'active');
    expect(alertFor({ ...cut, lots: calm, broken: [], blazes: [] })?.text).toMatch(/^Power cuts/);
    const lot = cut.lots.find((candidate) => candidate.dark);
    if (!lot) throw new Error('nobody is in the dark');
    expect(describeLot(cut, lot).rows[0]).toMatchObject({ label: 'Power', tone: 'bad' });
  });

  it('ends when there is enough to go round', () => {
    const back = tick(
      { ...cut, lots: [...cut.lots, ...city.lots.filter((lot) => isPowerStation(lot))] },
      world,
    );
    expect(back.lots.some((lot) => lot.dark)).toBe(false);
  });
  const isPowerStation = (lot: { readonly service?: Service }): boolean =>
    lot.service === 'power' || lot.service === 'solar';
});

describe('a plot turned into a plant', () => {
  it('forgets what was there before', () => {
    const home = city.lots.find((lot) => lot.zone === 'residential' && lot.status === 'active');
    if (!home) throw new Error('no homes');
    const old: Lot = { ...home, green: true, work: 'greened', dark: true };
    const lots = city.lots.map((lot) => (lot === home ? old : lot));
    const next = applyCommand({ ...city, lots, funds: 9_000 }, world.terrain, {
      type: 'buildService',
      lot: home.id,
      service: 'power',
    });
    const plant = next.lots.find((lot) => lot.id === home.id);
    expect(plant).toMatchObject({ service: 'power', status: 'building' });
    for (const key of ['green', 'work', 'dark']) expect(plant).not.toHaveProperty(key);
  });
});

describe('older saves', () => {
  it('lean on the region for two years while plants are built', () => {
    const { grace: _, ...old } = JSON.parse(serialise(without(city, 'power', 'solar', 'water', 'refuse')));
    const loaded = deserialise(JSON.stringify(old));
    if (!loaded) throw new Error('did not load');
    expect(loaded.grace).toBe(city.day + GRACE_DAYS);
    expect(suppliesOf(loaded).power.short).toBe(0);
    const managed = advance({ ...loaded, autoMayor: true }, world, GRACE_DAYS + 30);
    expect(ownSupply(managed, 'power')).toBeGreaterThan(0);
    expect(suppliesOf(managed).power.short).toBe(0);
  }, 20_000);
});

describe('money', () => {
  it('punishing taxes empty homes instead of filling the vaults', () => {
    const own = { ...city, autoMayor: false };
    const [fair, harsh] = [10, 15].map((rate) =>
      advance(applyCommand(own, world.terrain, { type: 'setTax', rate }), world, 500),
    ) as [CityState, CityState];
    expect(emptyHomes(harsh)).toBeGreaterThan(emptyHomes(fair));
    expect(harsh.population).toBeLessThan(fair.population);
  }, 20_000);

  it('left in the bank attracts pay claims', () => {
    expect(budgetOf({ ...city, funds: 5_000 }).claims).toBe(0);
    expect(budgetOf({ ...city, funds: 500_000 }).claims).toBeGreaterThan(500);
  });
});

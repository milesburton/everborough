import { beforeAll, describe, expect, it } from 'vitest';
import { advance, createCity, createTown, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand, attempt } from '../src/sim/commands.ts';
import { mayorCommands } from '../src/sim/mayor.ts';
import {
  appeal,
  districtAt,
  districtName,
  missingCover,
  needsOf,
  needText,
  peopleHelped,
  reasonText,
  stationsOf,
  surveyDistricts,
} from '../src/sim/needs.ts';
import { propose } from '../src/sim/tools.ts';
import type { CityState, Lot, Reason } from '../src/sim/types.ts';
import { describeLot, titleOf, wealth } from '../src/ui/describe.ts';

const SEED = 42;
let world: World;
let city: CityState;
let history: readonly CityState[];

beforeAll(() => {
  world = createWorld(SEED);
  const start = advance(createCity(SEED), world, 1700);
  history = Array.from({ length: 900 }).reduce<readonly CityState[]>(
    (all) => [...all, tick(all.at(-1) as CityState, world)],
    [start],
  );
  city = history.at(-1) as CityState;
}, 60_000);

const homes = (state: CityState): readonly Lot[] =>
  state.lots.filter((lot) => lot.zone === 'residential' && lot.status === 'active');

describe('districts', () => {
  it('have names that differ within a city and between cities', () => {
    const names = Array.from({ length: 36 }, (_, i) => districtName(SEED, i));
    expect(new Set(names).size).toBe(36);
    expect(names).not.toEqual(Array.from({ length: 36 }, (_, i) => districtName(7, i)));
    expect(districtAt(-5, 500)).toBe(30);
  });

  it('account for every resident', () => {
    const counted = surveyDistricts(city).reduce((sum, district) => sum + district.residents, 0);
    expect(counted).toBe(city.population);
  });
});

describe('local needs', () => {
  const noHospitals = (): CityState => ({
    ...city,
    lots: city.lots.filter((lot) => lot.service !== 'hospital'),
  });

  it('notices when a hospital is missing, and homes suffer for it', () => {
    const without = noHospitals();
    const need = needsOf(surveyDistricts(without)).find(({ kind }) => kind === 'hospital');
    expect(need?.people).toBeGreaterThan(100);
    expect(needText(SEED, need as NonNullable<typeof need>)).toMatch(/people too far from a hospital$/);
    const home = homes(city).find((lot) => missingCover(city, lot).length === 0) as Lot;
    expect(missingCover(without, home)).toContain('hospital');
    expect(appeal(without, home)).toBeLessThan(appeal(city, home));
  });

  it('makes the mayor put a hospital where it helps most people', () => {
    const without = { ...noHospitals(), funds: 5000 };
    const day = Math.ceil(without.day / 12) * 12;
    const [command] = mayorCommands({ ...without, day }, world.terrain, world.plan);
    expect(command).toMatchObject({ type: 'buildService', service: 'hospital' });
    const site = without.lots.find(
      (lot) => command?.type === 'buildService' && lot.id === command.lot,
    ) as Lot;
    expect(peopleHelped(without.lots, 'hospital', site)).toBeGreaterThan(without.population * 0.5);
    // Short of money, it borrows once, and otherwise saves up.
    const short = { ...without, day, funds: 100 };
    expect(mayorCommands(short, world.terrain, world.plan).map(({ type }) => type)).toEqual([
      'takeLoan',
      'buildService',
    ]);
    const indebted = applyCommand(short, world.terrain, { type: 'takeLoan', amount: 5000 });
    expect(mayorCommands({ ...indebted, funds: 100 }, world.terrain, world.plan)).toEqual([]);
  });

  it('puts most new industry and shops within reach of whoever lacks them', () => {
    const plans = city.lots.filter(
      (lot) => lot.why?.district !== undefined && (lot.why.kind === 'work' || lot.why.kind === 'shops'),
    );
    const near = plans.filter((lot) => {
      const id = lot.why?.district as number;
      return Math.hypot(lot.x - (id % 6) * 20 - 10, lot.z - Math.floor(id / 6) * 20 - 10) < 34;
    });
    expect(plans.length).toBeGreaterThan(10);
    expect(near.length / plans.length).toBeGreaterThan(0.6);
  });
});

describe('reasons', () => {
  it('are recorded for every plot and survive rebuilding', () => {
    expect(city.lots.every((lot) => lot.why !== undefined)).toBe(true);
    expect(city.lots.some((lot) => lot.work === 'upgraded')).toBe(true);
    expect(createTown(SEED, world).lots.every((lot) => lot.why?.kind === 'founding')).toBe(true);
  });

  it('are announced with a place to look at', () => {
    const plans = new Set(history.flatMap((day) => day.news.filter((item) => item.plan)));
    expect(plans.size).toBeGreaterThan(20);
    for (const { text, x, z } of plans) {
      expect(text).toMatch(/^[A-Z].* in [A-Z].*\. [A-Z0-9].*\.$/);
      expect(x).toBeTypeOf('number');
      expect(z).toBeTypeOf('number');
    }
  });

  it('can always be put into words', () => {
    const kinds: readonly Reason['kind'][] = [
      'homes',
      'work',
      'shops',
      'fire',
      'police',
      'hospital',
      'army',
      'airbase',
      'park',
      'bridge',
      'player',
      'founding',
    ];
    for (const kind of kinds)
      for (const extra of [{}, { people: 1, district: 3 }, { people: 1200, district: 3 }])
        expect(reasonText(SEED, { kind, ...extra })).toMatch(/^[A-Z0-9]/);
    expect(reasonText(SEED, { kind: 'hospital', people: 1200, district: 3 })).toContain('1,200 people');
  });

  it('credit the player for what the player builds', () => {
    const lot = city.lots.find(
      (candidate) => candidate.zone === 'residential' && candidate.level === 1,
    ) as Lot;
    const next = applyCommand(city, world.terrain, { type: 'buildService', lot: lot.id, service: 'fire' });
    expect(next.lots.find(({ id }) => id === lot.id)?.why).toEqual({ kind: 'player' });
  });
});

describe('redevelopment', () => {
  it('swaps small buildings for another use, but not large ones or stations', () => {
    const small = homes(city).find((lot) => lot.level === 1) as Lot;
    const next = applyCommand(city, world.terrain, { type: 'rezone', lots: [small.id], zone: 'commercial' });
    expect(next.lots.find(({ id }) => id === small.id)).toMatchObject({
      zone: 'commercial',
      status: 'empty',
      level: 0,
    });
    const large = homes(city).find((lot) => lot.level === 3) as Lot;
    const [station] = stationsOf(city.lots, 'fire');
    for (const lot of [large, station])
      expect(
        attempt(city, world.terrain, { type: 'rezone', lots: [lot?.id ?? 0], zone: 'commercial' }),
      ).toHaveProperty('problem');
  });
});

describe('building details', () => {
  it('describe every plot in the city, whatever its state', () => {
    const busy = applyCommand(city, world.terrain, { type: 'startDisaster', kind: 'meteor' });
    for (const state of [city, advance(busy, world, 9), createTown(SEED, world)])
      for (const lot of state.lots) {
        const { title, place, rows, why } = describeLot(state, lot);
        expect(title).not.toBe('');
        expect(place).not.toBe('');
        expect(rows.length).toBeGreaterThan(0);
        expect(rows.every((row) => row.value !== '' && !/undefined|NaN/.test(row.value))).toBe(true);
        expect(why.length).toBeGreaterThan(0);
      }
  });

  it('show what holds a home back', () => {
    const without = { ...city, lots: city.lots.filter((lot) => lot.service !== 'hospital') };
    const home = homes(without)[0] as Lot;
    expect(describeLot(without, home).rows).toContainEqual(
      expect.objectContaining({
        label: 'Too far from',
        value: expect.stringMatching(/hospital/i),
        tone: 'bad',
      }),
    );
    expect([wealth(0.1), wealth(0.3), wealth(0.6), wealth(1)]).toEqual([
      'Poor',
      'Modest',
      'Comfortable',
      'Wealthy',
    ]);
    expect(titleOf({ ...home, level: 4 })).toBe('Apartment tower');
  });

  it('tell a player how many people a station would help', () => {
    const bare = { ...city, autoMayor: false, funds: 9999, lots: city.lots.filter((lot) => !lot.service) };
    const gap = city.lots.find((lot) => lot.service === 'fire') as Lot;
    const spot = { x: gap.x, z: gap.z };
    const { summary, problem } = propose(
      bare,
      world.terrain,
      { kind: 'service', service: 'fire' },
      spot,
      spot,
    );
    expect(problem).toBeUndefined();
    expect(summary).toMatch(/^Fire station for [\d,]+ more residents$/);
  });
});

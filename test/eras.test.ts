import { beforeAll, describe, expect, it } from 'vitest';
import { createCity, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand, attempt } from '../src/sim/commands.ts';
import { DISASTERS } from '../src/sim/disasters.ts';
import { cleanShare, ERA_NAMES, eraHint, isWilderness, LAUNCH_EVERY } from '../src/sim/eras.ts';
import { isUnlocked } from '../src/sim/goals.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import type { CityState, Era } from '../src/sim/types.ts';
import { describeLot } from '../src/ui/describe.ts';

const SEED = 42;
let world: World;
/** The first day of each era, and the days in between, sampled. */
const firsts = new Map<Era, CityState>();
const samples: CityState[] = [];
let again: CityState;

beforeAll(() => {
  world = createWorld(SEED);
  let day = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  firsts.set(day.era, day);
  while (day.generation === 1 && day.day < 30_000) {
    const next = tick(day, world);
    if (next.era !== day.era && next.generation === 1) firsts.set(next.era, next);
    if (next.day % 97 === 0) samples.push(next);
    day = next;
  }
  again = day;
}, 120_000);

const during = (era: Era): readonly CityState[] => samples.filter((day) => day.era === era);

describe('the story', () => {
  it('passes through every era in order, by itself', () => {
    expect([...firsts.keys()]).toEqual(Object.keys(ERA_NAMES));
  });

  it('takes about three hours at normal speed', () => {
    const hours = (again.day - 60) / 2 / 3600;
    expect(hours).toBeGreaterThan(2.5);
    expect(hours).toBeLessThan(3.5);
  });

  it('always says what comes next', () => {
    for (const day of samples) expect(eraHint(day)).not.toMatch(/undefined|NaN|^$/);
  });

  it('keeps every save usable, and small enough to store', () => {
    for (const day of samples.filter((_, i) => i % 15 === 0)) {
      expect(deserialise(serialise(day))).toEqual(day);
      expect(serialise(day).length).toBeLessThan(400_000);
    }
  });
});

describe('the clean city', () => {
  it('replaces old industry a little at a time', () => {
    const shares = during('clean').map(cleanShare);
    expect(shares[0]).toBeLessThan(0.3);
    expect(shares.at(-1)).toBeGreaterThan(0.9);
    const lowest = Math.min(...during('clean').map((day) => day.population));
    expect(lowest).toBeGreaterThan((firsts.get('clean')?.population ?? 0) * 0.8);
  });
});

describe('the launch site', () => {
  it('opens to the player only when its time comes', () => {
    expect(isUnlocked({ peak: 99_999, era: 'city' }, 'launch')).toBe(false);
    expect(isUnlocked({ peak: 10, era: 'launch' }, 'launch')).toBe(true);
  });

  it('is up to the player: without one, nobody leaves', () => {
    let day = applyCommand(firsts.get('launch') as CityState, world.terrain, {
      type: 'setAutoMayor',
      enabled: false,
    });
    for (let i = 0; i < 1500; i += 1) day = tick(day, world);
    expect(day.era).toBe('launch');
    expect(day.population).toBeGreaterThan(10_000);
  });
});

describe('departure', () => {
  it('empties the city a rocket at a time, and never fills it again', () => {
    const people = during('departure').map((day) => day.population);
    people.slice(1).forEach((count, i) => {
      expect(count).toBeLessThanOrEqual(people[i] as number);
    });
    expect(during('departure').some((day) => day.launched !== undefined)).toBe(true);
    // Homes that were half built are still finished and filled at first.
    let day = firsts.get('departure') as CityState;
    while (day.lots.some((lot) => lot.status === 'building')) day = tick(day, world);
    const finished = day.population;
    for (let i = 0; i < LAUNCH_EVERY * 40; i += 1) {
      const next = tick(day, world);
      expect(next.population).toBeLessThanOrEqual(day.population);
      day = next;
    }
    expect(day.population).toBeLessThan(finished);
  });

  it('allows no new building', () => {
    const leaving = firsts.get('departure') as CityState;
    expect(attempt(leaving, world.terrain, { type: 'buildRoad', cells: [1] })).toHaveProperty('problem');
  });
});

describe('the wilderness', () => {
  it('starts with nobody and ends with nothing but woods', () => {
    const wild = during('wild');
    expect(wild.every((day) => day.population === 0)).toBe(true);
    const built = wild.map((day) => day.lots.length + day.roads.length);
    built.slice(1).forEach((count, i) => {
      expect(count).toBeLessThanOrEqual(built[i] as number);
    });
    const last = wild.at(-1) as CityState;
    expect(isWilderness(last)).toBe(true);
    expect(last.reclaimed.length).toBeGreaterThan(2000);
  });

  it('sends no bills', () => {
    const wild = during('wild');
    expect(new Set(wild.map((day) => day.funds)).size).toBe(1);
  });

  it('waits for a player to invite settlers, however long that takes', () => {
    let day = applyCommand(during('wild').at(-1) as CityState, world.terrain, {
      type: 'setAutoMayor',
      enabled: false,
    });
    for (let i = 0; i < 1000; i += 1) day = tick(day, world);
    expect(day.era).toBe('wild');
    const invited = tick(applyCommand(day, world.terrain, { type: 'invite' }), world);
    expect(invited).toMatchObject({ era: 'village', generation: 2, autoMayor: false });
    expect(invited.population).toBeGreaterThan(0);
    const early = firsts.get('city') as CityState;
    expect(applyCommand(early, world.terrain, { type: 'invite' })).toBe(early);
  });
});

describe('new settlers', () => {
  it('start again on the same land, among the trees', () => {
    expect(again).toMatchObject({ generation: 2, era: 'village', seed: SEED });
    expect(again.reclaimed.length).toBeGreaterThan(2000);
    let day = again;
    for (let i = 0; i < 1200; i += 1) day = tick(day, world);
    expect(day.population).toBeGreaterThan(800);
    expect(day.era).not.toBe('wild');
  });
});

describe('odds and ends', () => {
  it('describes every building in every era', () => {
    for (const day of samples.filter((_, i) => i % 12 === 0))
      for (const lot of day.lots.slice(0, 80)) {
        const { title, rows } = describeLot(day, lot);
        expect(title).not.toMatch(/undefined/);
        expect(rows.every((row) => !/undefined|NaN/.test(row.value))).toBe(true);
      }
  });

  it('leaves the saucer out for now', () => {
    expect(DISASTERS).not.toContain('saucer');
    expect(DISASTERS).toContain('earthquake');
  });

  it('places older cities in the story by their size', () => {
    const {
      era: _,
      eraSince: __,
      generation: ___,
      reclaimed: ____,
      ...old
    } = firsts.get('clean') as CityState;
    expect(deserialise(JSON.stringify(old))).toMatchObject({ era: 'city', generation: 1, reclaimed: [] });
    expect(deserialise(JSON.stringify({ ...old, population: 50 }))?.era).toBe('village');
  });
});

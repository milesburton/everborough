import { beforeAll, describe, expect, it } from 'vitest';
import { GRID } from '../src/config.ts';
import { BOMBER_SPEED, bombersWanted, chooseRun, glide, RUN } from '../src/sim/bomber.ts';
import { advance, createCity, createTown, createWorld, tick, type World } from '../src/sim/city.ts';
import { applyCommand, attempt } from '../src/sim/commands.ts';
import { faultForce, shaking } from '../src/sim/disasters.ts';
import { hasTree, neighbours, patchAt, patchCentre, REGROWTH, woodland } from '../src/sim/forest.ts';
import { GOALS, goalsReached, isMet, isUnlocked, openGoals } from '../src/sim/goals.ts';
import { deserialise, serialise } from '../src/sim/save.ts';
import { fairway, riverDistance } from '../src/sim/terrain.ts';
import type { CityState, DisasterKind, Service } from '../src/sim/types.ts';
import { isDry } from '../src/sim/wildfire.ts';
import { alertFor } from '../src/ui/hud.ts';

const SEED = 42;
let world: World;
let city: CityState;

const days = (from: CityState, count: number): readonly CityState[] => {
  const all = [from];
  for (let i = 0; i < count; i += 1) all.push(tick(all.at(-1) as CityState, world));
  return all;
};
const strike = (from: CityState, kind: DisasterKind): CityState =>
  applyCommand(from, world.terrain, { type: 'startDisaster', kind });
/** The same city in a given month, with clear weather. */
const inMonth = (from: CityState, month: number): CityState => {
  const day = Math.ceil(from.day / 360) * 360 + month * 30;
  return { ...from, day, weather: { kind: 'clear', since: day, until: day + 90, river: 0, snow: 0 } };
};

beforeAll(() => {
  world = createWorld(SEED);
  const quiet = applyCommand(createCity(SEED), world.terrain, { type: 'setDisasters', enabled: false });
  city = advance(quiet, world, 2400);
});

describe('woodland', () => {
  it.each([1, 7, 42, 2027, 31337])('seed %i has plenty of woods to burn', (seed) => {
    expect(woodland(seed).filter((wood) => wood >= 0.35).length).toBeGreaterThan(700);
  });

  it('maps tiles to patches and back', () => {
    const { x, z } = patchCentre(patchAt(61, 58));
    expect(Math.hypot(x - 61, z - 58)).toBeLessThan(3);
    expect(neighbours(patchAt(60, 60))).toHaveLength(8);
    expect(neighbours(0)).toHaveLength(3);
    expect(typeof hasTree(SEED, 3, 4)).toBe('boolean');
  });
});

describe('wildfire', () => {
  it('spreads through the woods, burns out and leaves scorched ground that grows back', () => {
    const story = days(strike(inMonth(city, 7), 'wildfire'), 230);
    const most = Math.max(...story.map((day) => day.blazes.length));
    const last = story.at(-1) as CityState;
    expect(most).toBeGreaterThan(5);
    expect(last.blazes).toHaveLength(0);
    expect(last.disaster?.kind).not.toBe('wildfire');
    expect(last.scorched.length).toBeGreaterThan(most);
    expect(new Set(last.scorched.map(([patch]) => patch)).size).toBe(last.scorched.length);
    const wood = woodland(SEED);
    expect(last.scorched.filter(([patch]) => (wood[patch] ?? 0) > 0).length).toBeGreaterThan(
      last.scorched.length * 0.8,
    );
    expect(advance(last, world, REGROWTH).scorched).toHaveLength(0);
  });

  it('brings helicopters, which make a difference', () => {
    const fire = strike(inMonth(city, 7), 'wildfire');
    const fought = days(fire, 200);
    expect(
      fought.some((day) => day.units.some((unit) => unit.kind === 'helicopter' && unit.target < 0)),
    ).toBe(true);
    const alone = Array.from({ length: 200 }).reduce<CityState>(
      (day) => ({ ...tick(day, world), units: [] }),
      fire,
    );
    expect(fought.at(-1)?.scorched.length).toBeLessThan(alone.scorched.length);
  });

  it('is held back by rain', () => {
    const dry = strike(inMonth(city, 7), 'wildfire');
    const wet = { ...dry, weather: { ...dry.weather, kind: 'rain' as const, until: dry.day + 300 } };
    const burnt = (from: CityState) => days(from, 90).at(-1)?.scorched.length ?? 0;
    expect(burnt(wet)).toBeLessThan(burnt({ ...dry, weather: { ...dry.weather, until: dry.day + 300 } }));
    expect([isDry(7 * 30), isDry(30)]).toEqual([true, false]);
  });

  it('does not start on a map with no town', () => {
    const empty = createCity(SEED);
    expect(strike(empty, 'wildfire')).toBe(empty);
  });
});

describe('water bombers', () => {
  const planes = (day: CityState) => day.units.filter((unit) => unit.kind === 'bomber');
  let story: readonly CityState[];
  beforeAll(() => {
    story = days(strike(inMonth(city, 7), 'wildfire'), 200);
  });

  it('fill up from the river, drop on the fire, and go home when it is out', () => {
    const stages = new Set(story.flatMap(planes).map((plane) => plane.flight?.stage));
    expect(stages).toEqual(new Set(['approach', 'scoop', 'attack', 'drop']));
    for (const plane of story.flatMap(planes)) {
      const { stage, water = 0 } = plane.flight ?? {};
      if (stage === 'scoop' && water > 0 && water < 1 && plane.mode !== 'back')
        expect(riverDistance(SEED, plane.x, plane.z)).toBeLessThan(0);
      if (stage === 'approach') expect(water).toBe(0);
      if (stage === 'attack') expect(water).toBe(1);
    }
    expect(Math.max(...story.map((day) => planes(day).length))).toBe(bombersWanted(story[5] as CityState));
    expect(planes(story.at(-1) as CityState)).toHaveLength(0);
  });

  it('leave even when the fire goes out in the middle of a drop', () => {
    const at = story.findIndex((day) => planes(day).some((plane) => plane.flight?.stage === 'drop'));
    const { disaster: _, ...out } = { ...(story[at] as CityState), blazes: [] };
    expect(planes(advance(out, world, 60))).toHaveLength(0);
  });

  it('keep clear of bridges while they are low', () => {
    const roads = new Set(city.roads);
    const crossings = city.roads.filter((cell) => world.terrain.cells[cell] === 'water');
    expect(crossings.length).toBeGreaterThan(0);
    for (const fire of [10, 60, 110]) {
      const { start, way } = chooseRun(city, { x: -16, z: 60 }, { x: fire, z: 10 });
      for (let i = RUN.descend; i <= RUN.descend + RUN.skim; i += 0.5) {
        const x = start + way * i;
        const cell = Math.floor(fairway(SEED, x).z) * GRID + Math.floor(x);
        if (x >= 0 && x < GRID) expect(roads.has(cell)).toBe(false);
      }
    }
  });

  it('fly the same path however finely a day is divided', () => {
    const plane = story.flatMap(planes)[0];
    if (!plane) throw new Error('no plane');
    const whole = glide(SEED, plane, 1);
    expect(Math.hypot(whole.x - plane.x, whole.z - plane.z)).toBeLessThanOrEqual(BOMBER_SPEED + 0.01);
    const half = glide(SEED, glide(SEED, plane, 0.5), 0.5);
    expect(Math.hypot(half.x - whole.x, half.z - whole.z)).toBeLessThan(0.3);
  });

  it('save a lot of woodland, on average', () => {
    const burnt = (help: boolean): number =>
      [0, 7, 14, 21, 28, 35, 42, 49].reduce((sum, later) => {
        const month = inMonth(city, 6);
        const day = month.day + later;
        const start = strike({ ...month, day, weather: { ...month.weather, until: day + 300 } }, 'wildfire');
        const last = Array.from({ length: 150 }).reduce<CityState>((state) => {
          const next = tick(state, world);
          return help ? next : { ...next, units: next.units.filter((unit) => unit.kind !== 'bomber') };
        }, start);
        return sum + last.scorched.length;
      }, 0);
    expect(burnt(true)).toBeLessThan(burnt(false) * 0.95);
  }, 40_000);
});

describe('earthquake', () => {
  it('has a magnitude and leaves a fault in the ground', () => {
    const { disaster, fault } = strike(city, 'earthquake');
    expect(disaster?.magnitude).toBeGreaterThanOrEqual(5.6);
    expect(disaster?.magnitude).toBeLessThanOrEqual(7.8);
    expect(fault).toMatchObject({ x: disaster?.x, z: disaster?.z, magnitude: disaster?.magnitude });
    expect(alertFor(strike(city, 'earthquake'))?.text).toMatch(/^Magnitude \d\.\d earthquake/);
  });

  it('is felt most along the fault and when it is stronger', () => {
    const quake = { x: 60, z: 60, heading: 0, magnitude: 7 };
    expect(faultForce(quake, 75, 60)).toBeGreaterThan(faultForce(quake, 60, 75) * 3);
    expect(faultForce(quake, 60, 60)).toBeGreaterThan(faultForce({ ...quake, magnitude: 5.8 }, 60, 60));
  });

  it('is followed by weaker aftershocks', () => {
    expect(shaking(4)).toBe(1);
    expect(shaking(15)).toBe(0);
    expect(shaking(23)).toBeGreaterThan(shaking(40.8));
    expect(shaking(40.8)).toBeGreaterThan(0);
    expect(shaking(200)).toBe(0);
    const news =
      days(strike(city, 'earthquake'), 62)
        .at(-1)
        ?.news.map((item) => item.text) ?? [];
    expect(news.filter((text) => text.includes('aftershock')).length).toBeGreaterThan(1);
  });
});

describe('goals', () => {
  it('have different ids and never report impossible progress', () => {
    expect(new Set(GOALS.map((goal) => goal.id)).size).toBe(GOALS.length);
    for (const state of [createCity(SEED), createTown(SEED, world), city])
      for (const goal of GOALS) {
        const [have, want] = goal.progress(state);
        expect(Number.isFinite(have)).toBe(true);
        expect(want).toBeGreaterThan(0);
      }
  });

  it('pay once, and are announced', () => {
    const town = { ...createTown(SEED, world), population: 150 };
    const first = GOALS[0] as (typeof GOALS)[number];
    expect(goalsReached({ ...town, day: 65 }).map((goal) => goal.id)).toContain(first.id);
    expect(goalsReached({ ...town, day: 65, goals: [first.id] }).map((goal) => goal.id)).not.toContain(
      first.id,
    );
    expect(goalsReached({ ...town, day: 66 })).toEqual([]);
    expect(city.goals.length).toBeGreaterThan(8);
    expect(new Set(city.goals).size).toBe(city.goals.length);
    expect(openGoals(city).every((goal) => !city.goals.includes(goal.id))).toBe(true);
  });

  it('unlock services as the town grows, for good', () => {
    const town = createTown(SEED, world);
    const locked = (['fire', 'police', 'hospital', 'army', 'airbase'] as readonly Service[]).filter(
      (service) => !isUnlocked(town, service),
    );
    expect(locked).toEqual(['police', 'hospital', 'army', 'airbase']);
    expect(isUnlocked({ peak: 400, era: 'village' }, 'hospital')).toBe(true);
    const site = { x: 10, z: 10, facing: 'south' } as const;
    const outcome = attempt(town, world.terrain, { type: 'placeService', site, service: 'airbase' });
    expect('problem' in outcome).toBe(true);
  });

  it('are not paid again to a city from before goals existed', () => {
    const { goals: _, peak: __, blazes: ___, scorched: ____, ...old } = city;
    const loaded = deserialise(JSON.stringify(old)) as CityState;
    expect(loaded.goals).toEqual(GOALS.filter((goal) => isMet(goal, loaded)).map((goal) => goal.id));
    expect(loaded.peak).toBe(city.population);
    expect(goalsReached({ ...loaded, day: 5 })).toEqual([]);
    expect(deserialise(serialise(city))).toEqual(city);
  });
});

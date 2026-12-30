import { GRID } from '../config.ts';
import { BOMBER_SPEED, callBombers, flyBomber } from './bomber.ts';
import { openRoads, ROAD_TARGET } from './fault.ts';
import { patchCentre } from './forest.ts';
import { frontage } from './lots.ts';
import { type Neighbours, neighboursIn } from './network.ts';
import { crimeScenes } from './streets.ts';
import type { CityState, Lot, Service, Unit, UnitKind } from './types.ts';

/** How many of each vehicle a station keeps. */
export const FLEETS: Readonly<Record<Service, Readonly<Partial<Record<UnitKind, number>>>>> = {
  fire: { engine: 3 },
  hospital: { ambulance: 2 },
  police: { police: 2 },
  army: { truck: 2, digger: 4 },
  airbase: { helicopter: 2, jet: 2 },
  launch: {},
  power: {},
  solar: {},
  substation: {},
  water: {},
  refuse: {},
};

export const SERVICE_NAMES: Readonly<Record<Service, string>> = {
  fire: 'Fire station',
  hospital: 'Hospital',
  police: 'Police station',
  army: 'Army base',
  airbase: 'Air base',
  launch: 'Launch site',
  power: 'Power station',
  solar: 'Wind and solar farm',
  substation: 'Substation',
  water: 'Water works',
  refuse: 'Refuse centre',
};

/** Tiles covered in a day. */
export const SPEED: Readonly<Record<UnitKind, number>> = {
  engine: 3,
  ambulance: 3,
  police: 3.4,
  truck: 2.2,
  digger: 2.4,
  helicopter: 3.2,
  bomber: BOMBER_SPEED,
  jet: 7,
};

export const OUTSIDE = 0;
export const SAUCER = 0;
const FLIES: ReadonlySet<UnitKind> = new Set(['helicopter', 'bomber', 'jet']);
export const flies = (kind: UnitKind): boolean => FLIES.has(kind);

const centreOf = (lot: Lot) => ({ x: lot.x + 1, z: lot.z + 1 });
/** The road cell a vehicle is on. */
const under = (unit: Unit): number => Math.floor(unit.z) * GRID + Math.floor(unit.x);
export const cellCentre = (cell: number) => ({ x: (cell % GRID) + 0.5, z: Math.floor(cell / GRID) + 0.5 });
/** The shortest drive from the first usable starting cell to any goal, as a list of road cells. */
export const findRoute = (
  roads: ReadonlySet<number>,
  from: readonly number[],
  /** Road cells that count as arriving. */
  to: readonly number[],
  neighbours: Neighbours = neighboursIn({ roads: [...roads] }),
): readonly number[] | undefined => {
  const goals = new Set(to);
  if (goals.size === 0) return undefined;
  const start = from.find((cell) => roads.has(cell));
  if (start === undefined) return undefined;
  const cameFrom = new Map<number, number>([[start, -1]]);
  const queue = [start];
  for (let head = 0; head < queue.length; head += 1) {
    const cell = queue[head] as number;
    if (goals.has(cell)) {
      const path: number[] = [];
      for (let at = cell; at !== -1; at = cameFrom.get(at) as number) path.push(at);
      return path.reverse();
    }
    for (const next of neighbours(cell)) {
      if (roads.has(next) && !cameFrom.has(next)) {
        cameFrom.set(next, cell);
        queue.push(next);
      }
    }
  }
  return undefined;
};

interface Call {
  /** What Unit.target will be. */
  readonly target: number;
  readonly x: number;
  readonly z: number;
  /** Road cells ground crews can work from. */
  readonly doors?: readonly number[];
  readonly kind: UnitKind;
  readonly count: number;
}

const callTo = (lot: Lot, kind: UnitKind, count = 1): Call => ({
  target: lot.id,
  ...centreOf(lot),
  doors: frontage(lot),
  kind,
  count,
});

/** Where a vehicle is heading, if its target is still there. */
export const targetSpot = (
  state: CityState,
  target: number,
): { readonly x: number; readonly z: number } | undefined => {
  if (target < 0) return patchCentre(-target - 1);
  if (target === SAUCER) return state.disaster;
  if (target >= ROAD_TARGET) return cellCentre(target - ROAD_TARGET);
  const lot = state.lots.find((candidate) => candidate.id === target);
  return lot && centreOf(lot);
};

/** Helicopters tackle the burning woods closest to buildings. */
const wildfireCalls = ({ blazes, lots }: CityState): readonly Call[] => {
  const homes = lots.filter((lot) => lot.status === 'active' && lot.zone !== 'park');
  return blazes
    .filter(({ fuel }) => fuel > 0.25)
    .map(({ patch }) => {
      const at = patchCentre(patch);
      const gap = homes.reduce((least, lot) => Math.min(least, Math.hypot(lot.x - at.x, lot.z - at.z)), 99);
      return { target: -patch - 1, ...at, kind: 'helicopter' as const, count: 1, gap };
    })
    .toSorted((a, b) => a.gap - b.gap)
    .slice(0, 6);
};

/** The jets are scrambled once the saucer is over the borough. */
const saucerNear = ({ disaster }: CityState): boolean =>
  disaster?.kind === 'saucer' && Math.hypot(disaster.x - GRID / 2, disaster.z - GRID / 2) < 24;

/** Everything that needs help today, most urgent first. */
export const callsFor = (state: CityState): readonly Call[] => {
  const fires = state.lots.filter((lot) => lot.status === 'burning');
  const ruins = state.lots.filter((lot) => lot.status === 'ruined');
  const buried = ruins.filter((lot) => (lot.trapped ?? 0) > 0);
  const { disaster } = state;
  const open = state.broken.length > 0 ? openRoads(state) : new Set<number>();
  // Mending starts once the ground has stopped moving, from whichever ends can be reached.
  const roadworks = (disaster?.kind === 'earthquake' && state.day - disaster.since < 9 ? [] : state.broken)
    .map(({ cell }) => ({ cell, doors: neighboursIn(state)(cell).filter((next) => open.has(next)) }))
    .filter(({ doors }) => doors.length > 0)
    .slice(0, 6);
  return [
    ...(disaster && saucerNear(state)
      ? [{ target: SAUCER, x: disaster.x, z: disaster.z, kind: 'jet', count: 2 } as const]
      : []),
    ...fires.map((lot) => callTo(lot, 'engine', (lot.heat ?? 0) > 0.5 ? 2 : 1)),
    ...fires.filter((lot) => (lot.heat ?? 0) > 0.6).map((lot) => callTo(lot, 'helicopter')),
    ...wildfireCalls(state),
    ...buried.map((lot) => callTo(lot, 'ambulance')),
    ...roadworks.map(
      ({ cell, doors }): Call => ({
        target: ROAD_TARGET + cell,
        ...cellCentre(cell),
        doors,
        kind: 'digger',
        count: 1,
      }),
    ),
    ...ruins.map((lot) => callTo(lot, 'digger')),
    ...buried.map((lot) => callTo(lot, 'truck')),
    ...[...fires, ...ruins, ...crimeScenes(state)].map((lot) => callTo(lot, 'police')),
  ];
};

/** Aircraft come from elsewhere until the borough has its own air base, and for any wildfire. */
const outsideHelp = (state: CityState, kind: UnitKind): number => {
  const hasBase = state.lots.some((lot) => lot.service === 'airbase' && lot.status === 'active');
  if (kind === 'helicopter' && state.blazes.length > 0) return 2;
  return hasBase ? 0 : kind === 'jet' ? 2 : 1;
};

const MAX_ORDERS = 6;

/** Sends free vehicles from the nearest stations to whatever still needs them. */
const dispatch = (state: CityState): readonly Unit[] => {
  const calls = callsFor(state);
  if (calls.length === 0) return state.units;
  const roads = openRoads(state);
  const stations = state.lots.filter((lot) => lot.service && lot.status === 'active');
  const send = (units: readonly Unit[], { target, x, z, doors = [], kind, count }: Call): readonly Unit[] => {
    const goal = { x, z };
    const sent = units.filter((u) => u.kind === kind && u.target === target && u.mode !== 'back').length;
    const orders = units.length - state.units.length;
    if (sent >= count || orders >= MAX_ORDERS) return units;
    const out = (home: number) => units.filter((u) => u.home === home && u.kind === kind).length;
    const nearest = stations
      .filter((s) => out(s.id) < (FLEETS[s.service as Service][kind] ?? 0))
      .map((s) => ({ station: s, gap: Math.hypot(s.x - goal.x, s.z - goal.z) }))
      .toSorted((a, b) => a.gap - b.gap);
    const [ready] = nearest;
    // A crew on its way back takes the call if it is closer than any station.
    const passing = units
      .filter((u) => u.mode === 'back' && u.kind === kind)
      .map((unit) => ({ unit, gap: Math.hypot(unit.x - goal.x, unit.z - goal.z) }))
      .reduce<{ unit: Unit; gap: number } | undefined>((a, b) => (a && a.gap <= b.gap ? a : b), undefined);
    if (passing && passing.gap <= (ready?.gap ?? Number.POSITIVE_INFINITY)) {
      const route = flies(kind) ? [] : findRoute(roads, [under(passing.unit)], doors, neighboursIn(state));
      if (route) return units.map((u) => (u === passing.unit ? { ...u, target, mode: 'out', route } : u));
    }
    const id = units.reduce((max, u) => Math.max(max, u.id), state.day * 100) + 1;
    if (flies(kind)) {
      if (!ready && out(OUTSIDE) >= outsideHelp(state, kind)) return units;
      const start = ready
        ? centreOf(ready.station)
        : { x: goal.x < GRID / 2 ? -20 : GRID + 20, z: goal.z - 15 };
      return [
        ...units,
        { id, kind, home: ready?.station.id ?? OUTSIDE, target, mode: 'out', route: [], ...start },
      ];
    }
    // If the closest station is cut off, the next few are tried.
    for (const { station } of nearest.slice(0, 4)) {
      const route = findRoute(roads, frontage(station), doors, neighboursIn(state));
      const first = route?.[0];
      if (route && first !== undefined)
        return [...units, { id, kind, home: station.id, target, mode: 'out', route, ...cellCentre(first) }];
    }
    return units;
  };
  return calls.reduce(send, state.units);
};

/** Drives along a route for a number of tiles. */
export const drive = (unit: Unit, tiles: number): Unit => {
  const [next, ...rest] = unit.route;
  if (next === undefined || tiles <= 0) return unit;
  const goal = cellCentre(next);
  const gap = Math.hypot(goal.x - unit.x, goal.z - unit.z);
  if (gap > tiles)
    return {
      ...unit,
      x: unit.x + ((goal.x - unit.x) / gap) * tiles,
      z: unit.z + ((goal.z - unit.z) / gap) * tiles,
    };
  return drive({ ...unit, ...goal, route: rest }, tiles - gap);
};

const fly = (unit: Unit, goal: { readonly x: number; readonly z: number }, tiles: number): Unit => {
  const gap = Math.hypot(goal.x - unit.x, goal.z - unit.z);
  const share = gap <= tiles ? 1 : tiles / gap;
  return { ...unit, x: unit.x + (goal.x - unit.x) * share, z: unit.z + (goal.z - unit.z) * share };
};

const stillNeeded = (state: CityState, unit: Unit, lot: Lot | undefined): boolean => {
  switch (unit.kind) {
    case 'jet':
      return state.disaster?.kind === 'saucer';
    case 'bomber':
      return state.blazes.length > 0;
    case 'helicopter':
      return unit.target < 0
        ? state.blazes.some(({ patch }) => patch === -unit.target - 1)
        : lot?.status === 'burning';
    case 'engine':
      return lot?.status === 'burning';
    case 'ambulance':
    case 'truck':
      return lot?.status === 'ruined' && (lot.trapped ?? 0) > 0;
    case 'digger':
      return unit.target >= ROAD_TARGET
        ? state.broken.some(({ cell }) => cell === unit.target - ROAD_TARGET)
        : lot?.status === 'ruined';
    case 'police':
      return (
        lot?.status === 'burning' ||
        lot?.status === 'ruined' ||
        crimeScenes(state).some((scene) => scene === lot)
      );
  }
};

const moveUnit = (
  state: CityState,
  lots: ReadonlyMap<number, Lot>,
  roads: () => ReadonlySet<number>,
  unit: Unit,
): Unit | undefined => {
  if (unit.kind === 'bomber') {
    const others = state.units.filter((other) => other.kind === 'bomber' && other.id !== unit.id);
    return flyBomber(state, unit, new Set(others.map((other) => -other.target - 1)));
  }
  const speed = SPEED[unit.kind];
  const home = lots.get(unit.home);
  const target = lots.get(unit.target);
  if (unit.mode === 'back') {
    if (flies(unit.kind)) {
      const goal = home ? centreOf(home) : { x: -30, z: unit.z };
      const moved = fly(unit, goal, speed);
      return moved.x === goal.x && moved.z === goal.z ? undefined : moved;
    }
    const moved = drive(unit, speed);
    return moved.route.length === 0 ? undefined : moved;
  }
  if (!stillNeeded(state, unit, target)) {
    const route =
      !flies(unit.kind) && home ? findRoute(roads(), [under(unit)], frontage(home), neighboursIn(state)) : [];
    return flies(unit.kind) || route?.length ? { ...unit, mode: 'back', route: route ?? [] } : undefined;
  }
  if (flies(unit.kind)) {
    const goal = targetSpot(state, unit.target) ?? unit;
    const moved = fly(unit, goal, speed);
    return { ...moved, mode: Math.hypot(goal.x - moved.x, goal.z - moved.z) < 3 ? 'working' : 'out' };
  }
  const moved = drive(unit, speed);
  return moved.route.length === 0 ? { ...moved, mode: 'working' } : moved;
};

/** Moves every vehicle by a day and answers new calls. */
export const stepUnits = (state: CityState): readonly Unit[] => {
  if (state.units.length === 0 && callsFor(state).length === 0) return state.units;
  const lots = new Map(state.lots.map((lot) => [lot.id, lot]));
  const open = openRoads(state);
  const roads = () => open;
  /** Finds another way for anyone whose road has just been torn open. */
  const rerouted = (unit: Unit): Unit => {
    if (state.broken.length === 0 || !unit.route.some((cell) => !open.has(cell))) return unit;
    const last = unit.route.at(-1) as number;
    return {
      ...unit,
      route: findRoute(open, [under(unit)], [last], neighboursIn(state)) ?? [],
      mode: 'back',
    };
  };
  const moved = state.units
    .map(rerouted)
    .map((unit) => moveUnit(state, lots, roads, unit))
    .filter((unit) => unit !== undefined);
  return callBombers(state, dispatch({ ...state, units: moved }));
};

/** How many of each vehicle are at work on a lot. */
export const crewsAt = (units: readonly Unit[], lot: Lot, kind: UnitKind): number =>
  units.filter((unit) => unit.mode === 'working' && unit.target === lot.id && unit.kind === kind).length;

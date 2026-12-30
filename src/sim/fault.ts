import { GRID } from '../config.ts';
import { cellsOf } from './lots.ts';
import { hash, noise } from './random.ts';
import { cellIndex, inGrid } from './terrain.ts';
import type { Breakage, CityState, Fault, Lot } from './types.ts';

/** The fault reaches this far each way from the epicentre, and opens over this many days. */
export const FAULT_REACH = 30;
export const OPENING_DAYS = 5;
const STEP = 0.45;
/** Days for council workers to mend a road on their own. */
const REPAIR_DAYS = 160;

export interface FaultPoint {
  readonly x: number;
  readonly z: number;
  /** Half the width of the gap. */
  readonly width: number;
  /** Distance from the epicentre along the fault. */
  readonly along: number;
}

const lines = new WeakMap<Fault, readonly FaultPoint[]>();
/** The crack's jagged path. The view draws it, and whatever it crosses breaks. */
export const faultLine = (seed: number, fault: Fault): readonly FaultPoint[] => {
  const known = lines.get(fault);
  if (known) return known;
  const [cos, sin] = [Math.cos(fault.heading), Math.sin(fault.heading)];
  const power = (fault.magnitude - 4.5) / 2;
  const line = Array.from({ length: Math.floor((FAULT_REACH * 2) / STEP) + 1 }, (_, i): FaultPoint => {
    const along = i * STEP - FAULT_REACH;
    const taper = Math.sqrt(Math.max(0, 1 - (along / FAULT_REACH) ** 2));
    const wander =
      (noise(seed + fault.day, i / 9, 1) - 0.5) * 3.2 + (hash(seed, fault.day, i, 821) - 0.5) * 0.55;
    return {
      x: fault.x + cos * along - sin * wander,
      z: fault.z + sin * along + cos * wander,
      width: taper * power * (0.2 + hash(seed, fault.day, i, 822) * 0.4),
      along: Math.abs(along),
    };
  });
  lines.set(fault, line);
  return line;
};

/** How far along the fault the ground has opened, this many days after the shock began. */
export const openedBy = (age: number): number => (Math.max(0, age) / OPENING_DAYS) * FAULT_REACH;

/** Cells the crack reached today. */
export const cellsOpening = ({ seed, day, fault }: CityState): ReadonlySet<number> => {
  const age = fault ? day - fault.day : OPENING_DAYS + 2;
  if (!fault || age < 1 || age > OPENING_DAYS) return new Set();
  const [from, to] = [age === 1 ? -1 : openedBy(age - 1), openedBy(age)];
  return new Set(
    faultLine(seed, fault)
      .filter(
        ({ along, width, x, z }) =>
          along > from && along <= to && width > 0.04 && inGrid(Math.floor(x), Math.floor(z)),
      )
      .map(({ x, z }) => cellIndex(Math.floor(x), Math.floor(z))),
  );
};

export const isSplit = (opening: ReadonlySet<number>, lot: Lot): boolean =>
  opening.size > 0 && cellsOf(lot).some((cell) => opening.has(cell));

const roadSets = new WeakMap<readonly number[], ReadonlySet<number>>();
/** The roads as a set, built once for each road list. */
const roadSet = (roads: readonly number[]): ReadonlySet<number> => {
  const found = roadSets.get(roads);
  if (found) return found;
  const set = new Set(roads);
  roadSets.set(roads, set);
  return set;
};

/** Roads that can be driven on. */
export const openRoads = ({ roads, broken }: Pick<CityState, 'roads' | 'broken'>): ReadonlySet<number> => {
  if (broken.length === 0) return roadSet(roads);
  const open = new Set(roads);
  for (const { cell } of broken) open.delete(cell);
  return open;
};

/** Breaks the roads the crack reaches, and mends the rest a little. */
export const stepRoads = (state: CityState, opening: ReadonlySet<number>): readonly Breakage[] => {
  if (opening.size === 0 && state.broken.length === 0) return state.broken;
  const roads = new Set(state.roads);
  const crews = Map.groupBy(
    state.units.filter(
      (unit) => unit.kind === 'digger' && unit.mode === 'working' && unit.target >= ROAD_TARGET,
    ),
    (unit) => unit.target - ROAD_TARGET,
  );
  const mended = state.broken
    .map(({ cell, repair }) => ({
      cell,
      repair: repair + 1 / REPAIR_DAYS + (crews.get(cell)?.length ?? 0) * 0.25,
    }))
    .filter(({ cell, repair }) => repair < 1 && roads.has(cell));
  const known = new Set(mended.map(({ cell }) => cell));
  const fresh = [...opening].filter((cell) => roads.has(cell) && !known.has(cell));
  return [...mended, ...fresh.map((cell) => ({ cell, repair: 0 }))];
};

/** Vehicle targets from here up are road cells, not lots. */
export const ROAD_TARGET = 10_000_000;

/** Open road next to a broken stretch, where a crew can work from. */
export const besideRoad = (open: ReadonlySet<number>, cell: number): readonly number[] =>
  [cell + 1, cell - 1, cell + GRID, cell - GRID].filter((next) => open.has(next));

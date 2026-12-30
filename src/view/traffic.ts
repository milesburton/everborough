import { Group } from 'three';
import { GRID } from '../config.ts';
import { openRoads } from '../sim/fault.ts';
import { type Neighbours, neighboursIn } from '../sim/network.ts';
import { pick } from '../sim/random.ts';
import type { Terrain } from '../sim/terrain.ts';
import type { CityState } from '../sim/types.ts';
import type { ModelId, Models } from './assets.ts';
import { BRIDGE_RISE } from './city.ts';
import { createInstances, type Placement } from './instances.ts';
import { WAYS } from './roads.ts';

const FLEET: readonly ModelId[] = [
  'cars/sedan',
  'cars/suv',
  'cars/hatchback-sports',
  'cars/sedan',
  'cars/suv',
  'cars/taxi',
  'cars/van',
  'cars/truck',
  'cars/delivery',
  'cars/police',
  'cars/garbage-truck',
];
const SCALE = 0.13;
const LANE = 0.15;

interface Car {
  readonly model: ModelId;
  readonly speed: number;
  cell: number;
  from: number;
  to: number;
  t: number;
}

const vector = (step: number): readonly [number, number] =>
  WAYS.find(({ cells }) => cells === step)?.step ?? [1, 0];
/** Traffic keeps left. */
const left = ([dx, dz]: readonly [number, number]): readonly [number, number] => {
  const size = LANE / Math.hypot(dx, dz);
  return [dz * size, -dx * size];
};

const place = (car: Car, terrain: Terrain): Placement => {
  const centre = [(car.cell % GRID) + 0.5, Math.floor(car.cell / GRID) + 0.5] as const;
  const [a, b] = [vector(car.from), vector(car.to)];
  const [la, lb] = [left(a), left(b)];
  const axis = (k: 0 | 1) => {
    const start = centre[k] - a[k] * 0.5 + la[k];
    const end = centre[k] + b[k] * 0.5 + lb[k];
    const bend =
      car.from === car.to
        ? (start + end) / 2
        : car.from === -car.to
          ? centre[k] + a[k] * 0.45
          : centre[k] + la[k] + lb[k];
    const u = 1 - car.t;
    return {
      at: u * u * start + 2 * u * car.t * bend + car.t * car.t * end,
      slope: 2 * u * (bend - start) + 2 * car.t * (end - bend),
    };
  };
  const [x, z] = [axis(0), axis(1)];
  return {
    model: car.model,
    x: x.at,
    y: 0.022 + (terrain.cells[car.cell] === 'water' ? BRIDGE_RISE : 0),
    z: z.at,
    turn: Math.atan2(x.slope, z.slope),
    scale: SCALE,
  };
};

/** Decorative traffic. It follows the road network but does not affect the simulation. */
export const createTraffic = (models: Models, terrain: Terrain) => {
  const group = new Group();
  const layer = createInstances(models, group);
  let cars: readonly Car[] = [];
  let roads: readonly number[] = [];
  let built: readonly number[] | undefined;
  let torn = '';
  let network: ReadonlySet<number> = new Set();
  let neighbours: Neighbours = () => [];
  let diagonals: CityState['diagonals'];

  const exitFrom = (cell: number, from: number): number => {
    const ways = neighbours(cell)
      .filter((next) => network.has(next) && next !== cell - from)
      .map((next) => next - cell);
    if (ways.length === 0) return -from;
    return ways.includes(from) && Math.random() < 0.6 ? from : pick(ways, Math.random());
  };
  const spawn = (): Car => {
    const cell = pick(roads, Math.random());
    const behind = neighbours(cell).find((next) => network.has(next));
    const from = behind === undefined ? 1 : cell - behind;
    return {
      model: pick(FLEET, Math.random()),
      speed: 0.9 + Math.random() * 0.25,
      cell,
      from,
      to: exitFrom(cell, from),
      t: Math.random(),
    };
  };

  const update = (state: CityState, dt: number): void => {
    const gaps = state.broken.map(({ cell }) => cell).join();
    if (state.roads !== built || state.diagonals !== diagonals || gaps !== torn) {
      built = state.roads;
      diagonals = state.diagonals;
      neighbours = neighboursIn(state);
      torn = gaps;
      network = openRoads(state);
      roads = [...network];
      cars = cars.filter(
        (car) =>
          network.has(car.cell) &&
          neighbours(car.cell).includes(car.cell + car.to) &&
          network.has(car.cell + car.to),
      );
    }
    const wanted =
      roads.length < 12 || state.population === 0
        ? 0
        : Math.min(320, Math.floor(roads.length / 5), 4 + Math.floor(state.population / 18));
    if (cars.length < wanted) cars = [...cars, spawn()];
    else if (cars.length > wanted) cars = cars.slice(0, wanted);
    const slow = ['snow', 'fog', 'freeze'].includes(state.weather.kind) ? 0.6 : 1;
    for (const car of cars) {
      // Crossing a tile from corner to corner takes longer.
      const length = (Math.hypot(...vector(car.from)) + Math.hypot(...vector(car.to))) / 2;
      car.t += (dt * car.speed * slow) / length;
      if (car.t >= 1) {
        car.t -= Math.floor(car.t);
        car.cell += car.to;
        car.from = car.to;
        car.to = exitFrom(car.cell, car.from);
      }
    }
    layer.update(cars.map((car) => place(car, terrain)));
  };
  return { group, update };
};

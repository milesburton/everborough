import { Group } from 'three';
import { GRID } from '../config.ts';
import { fractal, hash, pick } from '../sim/random.ts';
import { cellIndex, heightAt, inGrid, riverDistance, type Terrain } from '../sim/terrain.ts';
import type { CityState, Facing, Lot, LotSite } from '../sim/types.ts';
import type { ModelId, Models } from './assets.ts';
import { type Part, partsFor } from './catalog.ts';
import type { createGround } from './ground.ts';
import { createInstances, type Placement } from './instances.ts';
import { EAST, openings, tileFor, WEST } from './roads.ts';

/** Bridges stand slightly proud of the roads, so a flooded river runs beneath them. */
export const BRIDGE_RISE = 0.05;
const TINTS = [0xffffff, 0xfff6ea, 0xf0f5ff, 0xfff0ea] as const;
/** The art pack's trees are turquoise. These tints bring them to natural greens. */
const LEAVES = [0xc4ae78, 0xd0b482, 0xb09e70, 0xc8a870] as const;
const isPlant = (model: ModelId): boolean => /^nature\/(tree|plant)/.test(model);

/** Burning buildings blacken as the damage grows. */
const charred = (damage: number): number => {
  const shade = Math.round(255 - Math.min(1, damage) * 165);
  return (shade << 16) | (shade << 8) | shade;
};

const buildingTint = (lot: Lot, part: Part, paint: number): number => {
  if (lot.status === 'ruined') return 0x6b625a;
  if (lot.status === 'burning') return charred(lot.damage ?? 0);
  return part.structure ? paint : 0xffffff;
};

const TURNS: Readonly<Record<Facing, number>> = {
  south: 0,
  east: Math.PI / 2,
  north: Math.PI,
  west: -Math.PI / 2,
};
export const turnFor = (facing: Facing): number => TURNS[facing];

/** Turns a position on a lot, where +z faces the road, into a position on the map. */
export const onLot = (lot: LotSite, x: number, z: number): { readonly x: number; readonly z: number } => {
  const [cos, sin] = [Math.cos(TURNS[lot.facing]), Math.sin(TURNS[lot.facing])];
  return { x: lot.x + 1 + x * cos + z * sin, z: lot.z + 1 - x * sin + z * cos };
};

const lotPlacements = (models: Models, lot: Lot): readonly Placement[] => {
  const facing = turnFor(lot.facing);
  const tint = pick(TINTS, hash(lot.id, Math.floor(lot.variant * 1e5), 701));
  return partsFor(models, lot).map((p) => ({
    model: p.model,
    ...onLot(lot, p.x, p.z),
    y: 0.012,
    turn: facing + p.turn,
    scale: p.scale,
    rise: p.structure && lot.status === 'building' ? 0.04 + lot.progress * 0.96 : 1,
    skin: hash(lot.id, Math.floor(lot.variant * 1e5), 707),
    tint: isPlant(p.model)
      ? pick(LEAVES, hash(lot.id, Math.round(p.x * 100), 708))
      : buildingTint(lot, p, tint),
  }));
};

const roadPlacements = (terrain: Terrain, roads: readonly number[]): readonly Placement[] => {
  const network = new Set(roads);
  return roads.flatMap((cell): readonly Placement[] => {
    const bits = openings(network, cell);
    const [x, z] = [(cell % GRID) + 0.5, Math.floor(cell / GRID) + 0.5];
    if (terrain.cells[cell] === 'water') {
      const along = bits & (EAST | WEST) ? 0 : Math.PI / 2;
      return [
        { model: 'roads/road-bridge', x, y: -0.51 + BRIDGE_RISE, z, turn: along, scale: 1 },
        { model: 'roads/road-straight', x, y: 0.012 + BRIDGE_RISE, z, turn: along, scale: 1 },
      ];
    }
    const tile = tileFor(bits);
    const turn = (tile.quarterTurns * Math.PI) / 2;
    const road: Placement = { model: tile.model, x, y: 0.004, z, turn, scale: 1 };
    const straight = tile.model === 'roads/road-straight';
    if (straight && cell % 3 === 0) {
      const side = 0.44;
      return [
        road,
        {
          model: 'roads/light-curved',
          x: x + Math.sin(turn) * side,
          y: 0.02,
          z: z + Math.cos(turn) * side,
          turn,
          scale: 0.9,
        },
      ];
    }
    return [road];
  });
};

export const lampPositions = (roads: readonly number[]): readonly (readonly [number, number])[] => {
  const network = new Set(roads);
  return roads
    .filter((cell) => cell % 3 === 0 && tileFor(openings(network, cell)).model === 'roads/road-straight')
    .map((cell) => [(cell % GRID) + 0.5, Math.floor(cell / GRID) + 0.5]);
};

const LOWLAND: readonly ModelId[] = [
  'nature/tree_oak',
  'nature/tree_fat',
  'nature/tree_default',
  'nature/tree_fat',
];
const UPLAND: readonly ModelId[] = [
  'nature/tree_pineTallA',
  'nature/tree_pineRoundA',
  'nature/tree_pineTallA',
];

interface Tree extends Placement {
  readonly cell: number;
}

const plantForest = (seed: number): readonly Tree[] => {
  const reach = 45;
  const span = GRID + reach * 2;
  return Array.from(
    { length: span * span },
    (_, i) => [(i % span) - reach, Math.floor(i / span) - reach] as const,
  )
    .filter(([x, z]) => {
      const wood = fractal(seed + 51, x / 11, z / 11);
      return hash(seed, x, z, 702) < (wood > 0.56 ? 0.52 : 0.025) && riverDistance(seed, x, z) > 1.6;
    })
    .map(([x, z]): Tree => {
      const px = x + 0.15 + hash(seed, x, z, 703) * 0.7;
      const pz = z + 0.15 + hash(seed, x, z, 704) * 0.7;
      const height = heightAt(seed, px, pz);
      const roll = hash(seed, x, z, 705);
      return {
        cell: inGrid(x, z) ? cellIndex(x, z) : -1,
        model: pick(height > 1.2 ? UPLAND : LOWLAND, roll),
        x: px,
        y: height,
        z: pz,
        turn: roll * 6.28,
        scale: 0.6 + hash(seed, x, z, 706) * 0.45,
        tint: pick(LEAVES, hash(seed, x, z, 709)),
      };
    })
    .filter((tree) => tree.y < 9);
};

/** Draws the city's lots, roads and woods. It only reads the state it is given. */
/** How tall a lot's building stands, so the pointer can find it. */
export const heightOf = (models: Models, lot: Lot): number =>
  Math.max(
    0.1,
    ...partsFor(models, lot)
      .filter((p) => p.structure)
      .map(
        (p) => (models.get(p.model)?.height ?? 0) * p.scale * (lot.status === 'building' ? lot.progress : 1),
      ),
  );

export const createCityView = (models: Models, terrain: Terrain, ground: ReturnType<typeof createGround>) => {
  const group = new Group();
  const layers = {
    lots: createInstances(models, group),
    roads: createInstances(models, group, { castShadow: false }),
    trees: createInstances(models, group),
  };
  const forest = plantForest(terrain.seed);
  let shown: Pick<CityState, 'roads' | 'lots'> | undefined;
  let treesFor = '';

  const update = (state: CityState): void => {
    if (shown?.roads !== state.roads) layers.roads.update(roadPlacements(terrain, state.roads));
    const changed =
      shown === undefined ||
      state.lots.length !== shown.lots.length ||
      state.lots.some((lot, i) => lot !== shown?.lots[i]);
    if (changed) {
      layers.lots.update(state.lots.flatMap((lot) => lotPlacements(models, lot)));
      ground.update(state.lots);
    }
    const key = `${state.roads.length}/${state.lots.length}`;
    if (key !== treesFor) {
      const taken = new Set([
        ...state.roads,
        ...state.lots.flatMap(({ x, z }) =>
          [0, 1].flatMap((dx) => [0, 1].map((dz) => cellIndex(x + dx, z + dz))),
        ),
      ]);
      layers.trees.update(forest.filter((tree) => !taken.has(tree.cell)));
      treesFor = key;
    }
    shown = state;
  };
  return { group, update };
};

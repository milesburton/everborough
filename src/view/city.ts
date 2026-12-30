import { Color, Group } from 'three';
import { GRID } from '../config.ts';
import { takesRoot } from '../sim/eras.ts';
import { hasTree, MARGIN, patchAt, REGROWTH } from '../sim/forest.ts';
import { districtOf } from '../sim/needs.ts';
import { clamp, hash, pick } from '../sim/random.ts';
import { cellIndex, heightAt, inGrid, type Terrain } from '../sim/terrain.ts';
import type { CityState, Facing, Lot, LotSite } from '../sim/types.ts';
import type { ModelId, Models } from './assets.ts';
import { type Part, partsFor } from './catalog.ts';
import type { createGround } from './ground.ts';
import { createInstances, type Placement } from './instances.ts';
import { EAST, NORTH, openings, SOUTH, tileFor, WEST } from './roads.ts';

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

const MOSS = new Color(0x4d5a3c);
const shade = new Color();

/** How much of a building stands, from its foundations to its roof. */
const standing = (lot: Lot): number => {
  if (lot.status === 'building') return 0.04 + lot.progress * 0.96;
  // Empty buildings hold out for a while, then come down.
  return lot.status === 'abandoned' ? 1 - Math.max(0, lot.progress - 0.3) * 1.35 : 1;
};

const buildingTint = (lot: Lot, part: Part, paint: number): number => {
  if (lot.status === 'ruined') return 0x6b625a;
  // Shutters down and lights out.
  if (lot.shut && part.structure) return 0xbdb6ae;
  if ((lot.dark || lot.outage) && part.structure) return 0xa4a5b4;
  if (lot.status === 'burning') return charred(lot.damage ?? 0);
  if (lot.status === 'abandoned')
    return shade
      .set(part.structure ? paint : 0xffffff)
      .lerp(MOSS, 0.35 + lot.progress * 0.55)
      .getHex();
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
    // Empty buildings settle into the ground, floor by floor.
    y:
      p.structure && lot.status === 'abandoned'
        ? 0.012 - (1 - standing(lot)) * p.scale * (models.get(p.model)?.height ?? 1)
        : 0.012,
    turn: facing + p.turn,
    scale: p.scale,
    rise: p.structure && lot.status === 'building' ? standing(lot) : 1,
    skin: hash(lot.id, Math.floor(lot.variant * 1e5), 707),
    tint: isPlant(p.model)
      ? pick(LEAVES, hash(lot.id, Math.round(p.x * 100), 708))
      : buildingTint(lot, p, tint),
  }));
};

/** Rubble and barriers where the road has been torn open. */
const roadworks = (cell: number, x: number, z: number, ground: number): readonly Placement[] => [
  {
    model: 'nature/rock_largeA',
    x: x - 0.2,
    y: ground,
    z: z + 0.15,
    turn: cell,
    scale: 0.32,
    tint: 0x6b625a,
  },
  {
    model: 'nature/rock_largeB',
    x: x + 0.24,
    y: ground,
    z: z - 0.2,
    turn: cell * 2,
    scale: 0.28,
    tint: 0x7b7168,
  },
  { model: 'roads/construction-cone', x: x + 0.3, y: ground, z: z + 0.32, turn: 0, scale: 1.3 },
];

const roadPlacements = (
  terrain: Terrain,
  roads: readonly number[],
  broken: CityState['broken'],
  /** The streets as they were, so crumbling ones keep their shape. */
  streets: readonly number[] = roads,
): readonly Placement[] => {
  const network = new Set(streets);
  const torn = new Set(broken.map(({ cell }) => cell));
  return roads.flatMap((cell): readonly Placement[] => {
    const barriers = [EAST, NORTH, WEST, SOUTH].flatMap((side, i): readonly Placement[] => {
      const next = cell + ([1, -GRID, -1, GRID][i] as number);
      if (torn.has(cell) || !(openings(network, cell) & side) || !torn.has(next)) return [];
      const turn = i % 2 === 0 ? Math.PI / 2 : 0;
      const [dx, dz] = [
        [0.4, 0],
        [0, -0.4],
        [-0.4, 0],
        [0, 0.4],
      ][i] as [number, number];
      const spot = { x: (cell % GRID) + 0.5 + dx, z: Math.floor(cell / GRID) + 0.5 + dz };
      return [-0.22, 0.22].map((off) => ({
        model: 'roads/construction-barrier' as const,
        x: spot.x + (dz === 0 ? 0 : off),
        y: 0.025,
        z: spot.z + (dx === 0 ? 0 : off),
        turn,
        scale: 1.5,
      }));
    });
    if (torn.has(cell)) {
      const [cx, cz] = [(cell % GRID) + 0.5, Math.floor(cell / GRID) + 0.5];
      // A broken bridge has simply gone.
      return terrain.cells[cell] === 'water' ? [] : roadworks(cell, cx, cz, 0.01);
    }
    return [...barriers, ...roadTile(cell)];
  });

  function roadTile(cell: number): readonly Placement[] {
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
  }
};

export const lampPositions = (
  roads: readonly number[],
  /** Districts with their power cut. */
  dark: ReadonlySet<number> = new Set(),
): readonly (readonly [number, number])[] => {
  const network = new Set(roads);
  return roads
    .filter((cell) => cell % 3 === 0 && tileFor(openings(network, cell)).model === 'roads/road-straight')
    .map((cell) => [(cell % GRID) + 0.5, Math.floor(cell / GRID) + 0.5] as const)
    .filter(([x, z]) => dark.size === 0 || !dark.has(districtOf({ x, z })));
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
  readonly patch: number;
}

const plantTree = (seed: number, x: number, z: number): Tree => {
  const px = x + 0.15 + hash(seed, x, z, 703) * 0.7;
  const pz = z + 0.15 + hash(seed, x, z, 704) * 0.7;
  const height = heightAt(seed, px, pz);
  const roll = hash(seed, x, z, 705);
  return {
    cell: inGrid(x, z) ? cellIndex(x, z) : -1,
    patch: patchAt(x + 0.5, z + 0.5),
    model: pick(height > 1.2 ? UPLAND : LOWLAND, roll),
    x: px,
    y: height,
    z: pz,
    turn: roll * 6.28,
    scale: 0.6 + hash(seed, x, z, 706) * 0.45,
    tint: pick(LEAVES, hash(seed, x, z, 709)),
  };
};

const plantForest = (seed: number): readonly Tree[] => {
  const span = GRID + MARGIN * 2;
  return Array.from(
    { length: span * span },
    (_, i) => [(i % span) - MARGIN, Math.floor(i / span) - MARGIN] as const,
  )
    .filter(([x, z]) => hasTree(seed, x, z))
    .map(([x, z]) => plantTree(seed, x, z));
};

const CHARCOAL = new Color(0x1d1815);
/** Trees blacken as they burn, stand charred for a while, then grow back from saplings. */
const treeNow = (
  tree: Tree,
  fuel: number | undefined,
  burntFor: number | undefined,
  /** Days since the ground was given back to nature. */
  freeFor = Number.POSITIVE_INFINITY,
): Placement => {
  if (freeFor < SAPLING_DAYS)
    return { ...tree, scale: tree.scale * (0.12 + (0.88 * freeFor) / SAPLING_DAYS) };
  if (fuel !== undefined)
    return {
      ...tree,
      tint: shade
        .set(tree.tint ?? 0xffffff)
        .lerp(CHARCOAL, 1 - fuel * 0.75)
        .getHex(),
    };
  if (burntFor === undefined) return tree;
  if (burntFor < CHARRED_DAYS) return { ...tree, tint: 0x1d1815, scale: tree.scale * 0.82 };
  const grown = clamp((burntFor - CHARRED_DAYS) / (REGROWTH - CHARRED_DAYS), 0, 1);
  return { ...tree, scale: tree.scale * (0.2 + grown * 0.8) };
};
const CHARRED_DAYS = 150;
const SAPLING_DAYS = 1100;

/** Draws the city's lots, roads and woods. It only reads the state it is given. */
/** How tall a lot's building stands, so the pointer can find it. */
export const heightOf = (models: Models, lot: Lot): number =>
  Math.max(
    0.1,
    ...partsFor(models, lot)
      .filter((p) => p.structure)
      .map((p) => (models.get(p.model)?.height ?? 0) * p.scale * standing(lot)),
  );

export const createCityView = (models: Models, terrain: Terrain, ground: ReturnType<typeof createGround>) => {
  const group = new Group();
  const layers = {
    lots: createInstances(models, group),
    roads: createInstances(models, group, { castShadow: false }),
    trees: createInstances(models, group),
  };
  const forest = plantForest(terrain.seed);
  const natural = new Set(forest.map((tree) => tree.cell));
  let wildwood: readonly Tree[] = [];
  let wildCells = -1;
  /** Extra trees on ground where the town once stood. */
  const growWildwood = (reclaimed: CityState['reclaimed']): void => {
    if (reclaimed.length === wildCells) return;
    wildCells = reclaimed.length;
    wildwood = reclaimed
      .filter(
        ([cell]) => !natural.has(cell) && takesRoot(terrain.seed, cell) && terrain.cells[cell] === 'land',
      )
      .map(([cell]) => plantTree(terrain.seed, cell % GRID, Math.floor(cell / GRID)));
  };
  let shown: Pick<CityState, 'roads' | 'lots' | 'broken'> | undefined;
  let tornCells = '';
  let treesFor = '';
  let blazes: CityState['blazes'] | undefined;

  const update = (state: CityState): void => {
    const torn = state.broken.map(({ cell }) => cell).join();
    if (shown?.roads !== state.roads || torn !== tornCells) {
      layers.roads.update(roadPlacements(terrain, state.roads, state.broken, state.streets));
      tornCells = torn;
    }
    const changed =
      shown === undefined ||
      state.lots.length !== shown.lots.length ||
      state.lots.some((lot, i) => lot !== shown?.lots[i]);
    if (changed) {
      layers.lots.update(state.lots.flatMap((lot) => lotPlacements(models, lot)));
      ground.update(state.lots);
    }
    // Burnt woods change slowly, so they are only redrawn now and then once the fire is out.
    const season = state.scorched.length + state.reclaimed.length > 0 ? Math.floor(state.day / 20) : 0;
    const key = `${state.roads.length}/${state.lots.length}/${state.scorched.length}/${state.reclaimed.length}/${season}`;
    if (key !== treesFor || blazes !== state.blazes) {
      blazes = state.blazes;
      const burning = new Map(state.blazes.map(({ patch, fuel }) => [patch, fuel]));
      const burnt = new Map(state.scorched.map(([patch, day]) => [patch, state.day - day]));
      const taken = new Set([
        ...state.roads,
        ...state.lots.flatMap(({ x, z }) =>
          [0, 1].flatMap((dx) => [0, 1].map((dz) => cellIndex(x + dx, z + dz))),
        ),
      ]);
      growWildwood(state.reclaimed);
      const freed = new Map(state.reclaimed.map(([cell, day]) => [cell, state.day - day]));
      layers.trees.update(
        [...forest, ...wildwood]
          .filter((tree) => !taken.has(tree.cell))
          .map((tree) => treeNow(tree, burning.get(tree.patch), burnt.get(tree.patch), freed.get(tree.cell))),
      );
      treesFor = key;
    }
    shown = state;
  };
  return { group, update };
};

import { Group } from 'three';
import { GRID } from '../config.ts';
import { type Neighbours, neighboursIn } from '../sim/network.ts';
import { hash, pick } from '../sim/random.ts';
import { homelessIn, surveyStreets } from '../sim/streets.ts';
import type { Terrain } from '../sim/terrain.ts';
import type { CityState } from '../sim/types.ts';
import type { ModelId, Models } from './assets.ts';
import { createInstances, type Placement } from './instances.ts';
import { DIAGONAL_WAYS, EAST, NORTH, openings, SOUTH, WEST } from './roads.ts';
import { onLot } from './stance.ts';

/** One tent stands for this many people. */
const PEOPLE_PER_TENT = 1.6;
const MOST_TENTS = 160;
const CANVAS = [0x5f86b3, 0xc9743a, 0x6f8f5a, 0x8b7a9c, 0xb9a878] as const;
const KERB = 0.42;

/** Boxes, black sacks, paper, tyres and skips, with how often each turns up and how large it is drawn. */
const RUBBISH: readonly (readonly [ModelId, number, number])[] = [
  ['response/box', 0.16, 0xb8935f],
  ['response/scrap', 0.2, 0xe4e1d8],
  ['response/box', 0.17, 0x35373d],
  ['response/dumpster', 0.72, 0xffffff],
  ['response/box', 0.13, 0x2c2e33],
  ['response/scrap', 0.14, 0xc9b78f],
  ['response/tyre', 0.18, 0xffffff],
];

/** The sides of a road tile that have pavement rather than another road. */
const kerbs = (network: Neighbours, cell: number) => {
  const open = openings(network, cell);
  // The pavements of a diagonal do not line up with the sides of the tile.
  if (open & DIAGONAL_WAYS) return [];
  return (
    [
      [EAST, KERB, 0],
      [NORTH, 0, -KERB],
      [WEST, -KERB, 0],
      [SOUTH, 0, KERB],
    ] as const
  ).filter(([side]) => !(open & side));
};

/** Tents and rubbish. They come and go with the state of the streets. */
export const createStreets = (models: Models, terrain: Terrain) => {
  const group = new Group();
  const layer = createInstances(models, group);
  const { seed } = terrain;
  let shown = '';

  const litter = (state: CityState, network: Neighbours): readonly Placement[] => {
    const squalor = surveyStreets(state);
    return state.roads.flatMap((cell): readonly Placement[] => {
      const [x, z] = [(cell % GRID) + 0.5, Math.floor(cell / GRID) + 0.5];
      if (terrain.cells[cell] === 'water') return [];
      const mess = squalor({ x: x - 1, z: z - 1 });
      const sides = kerbs(network, cell);
      if (sides.length === 0) return [];
      return [0, 1, 2].flatMap((i): readonly Placement[] => {
        if (hash(seed, cell, i, 951) > mess * 0.75) return [];
        const [, dx, dz] = pick(sides, hash(seed, cell, i, 952));
        const [model, scale, tint] = pick(RUBBISH, hash(seed, cell, i, 953));
        const slide = (hash(seed, cell, i, 954) - 0.5) * 0.8;
        const turn = hash(seed, cell, i, 955) * 6.28;
        const isBin = model === 'response/dumpster';
        return [
          {
            model,
            x: x + dx + (dx === 0 ? slide : 0),
            y: 0.022,
            z: z + dz + (dz === 0 ? slide : 0),
            turn: isBin ? (dx === 0 ? Math.PI / 2 : 0) : turn,
            scale: scale * (isBin ? 1 : 0.8 + hash(seed, cell, i, 956) * 0.5),
            tint,
          },
        ];
      });
    });
  };

  /** Parks and vacant plots first, then the pavements of the roughest streets. */
  const tents = (state: CityState, network: Neighbours): readonly Placement[] => {
    const wanted = Math.min(MOST_TENTS, Math.round(homelessIn(state) / PEOPLE_PER_TENT));
    if (wanted === 0 || state.neglect < 0.05) return [];
    const squalor = surveyStreets(state);
    const tent = (id: number, x: number, z: number, turn: number): Placement => ({
      model: hash(seed, id, 961) < 0.6 ? 'response/tent-small' : 'response/tent-large',
      x,
      y: 0.03,
      z,
      turn,
      scale: 0.44,
      tint: pick(CANVAS, hash(seed, id, 962)),
    });
    const camps = state.lots
      .filter((lot) => (lot.zone === 'park' && lot.status === 'active') || lot.status === 'empty')
      .map((lot) => ({ lot, rank: squalor(lot) * (0.5 + hash(seed, lot.id, 963)) }))
      .toSorted((a, b) => b.rank - a.rank)
      .flatMap(({ lot }) =>
        [0, 1, 2, 3].map((i) => {
          const id = lot.id * 8 + i;
          const spot = onLot(lot, -0.66 + i * 0.44, 0.55 - hash(seed, id, 964) * 0.35);
          return tent(id, spot.x, spot.z, hash(seed, id, 965) * 6.28);
        }),
      );
    const pavements = state.roads
      .filter((cell) => terrain.cells[cell] !== 'water' && hash(seed, cell, 966) < 0.3)
      .map((cell) => ({ cell, side: kerbs(network, cell)[0] }))
      .flatMap(({ cell, side }) => (side ? [{ cell, side }] : []))
      .map((spot) => ({
        ...spot,
        rank:
          squalor({ x: (spot.cell % GRID) - 1, z: Math.floor(spot.cell / GRID) - 1 }) *
          (0.5 + hash(seed, spot.cell, 967)),
      }))
      .toSorted((a, b) => b.rank - a.rank)
      .slice(0, wanted)
      .map(({ cell, side: [, dx, dz] }) =>
        tent(
          cell + 1e6,
          (cell % GRID) + 0.5 + dx,
          Math.floor(cell / GRID) + 0.5 + dz,
          dx === 0 ? Math.PI / 2 : 0,
        ),
      );
    const inParks = camps.slice(0, Math.ceil(wanted * 0.55));
    return [...inParks, ...pavements.slice(0, wanted - inParks.length)];
  };

  const update = (state: CityState): void => {
    const built = state.lots.filter((lot) => lot.status === 'active').length;
    const key = `${Math.round(state.neglect * 40)}/${state.roads.length}/${built}/${Math.round(state.population / 400)}`;
    if (key === shown) return;
    shown = key;
    const network = neighboursIn(state);
    layer.update(
      state.neglect < 0.02 || state.era === 'wild'
        ? []
        : [...litter(state, network), ...tents(state, network)],
    );
  };
  return { group, update };
};

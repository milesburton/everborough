import { hash, pick } from '../sim/random.ts';
import type { Lot, Service } from '../sim/types.ts';
import type { ModelId, Models } from './assets.ts';

/** One model placed on a lot. The lot's centre is the origin and +z faces the road. */
export interface Part {
  readonly model: ModelId;
  readonly x: number;
  readonly z: number;
  readonly turn: number;
  readonly scale: number;
  /** Rises out of the ground while the lot is being built. */
  readonly structure: boolean;
}

const ids = (pack: string, prefix: string, names: string): readonly ModelId[] =>
  [...names].map((name) => `${pack}/${prefix}${name}` as ModelId);

const HOMES = [
  ids('suburban', 'building-type-', 'acghijmopq'),
  ids('suburban', 'building-type-', 'bdefklnrstu'),
];
const FLATS = ids('commercial', 'building-', 'fghi');
const TOWERS = ids('commercial', 'building-skyscraper-', 'abcde');
const SHOPS = ids('commercial', 'building-', 'abcdh');
const OFFICES = ids('commercial', 'building-', 'ijkl');
const CENTRES = ids('commercial', 'building-', 'lmn');
const WORKS = [
  ids('industrial', 'building-', 'hijkpost'),
  ids('industrial', 'building-', 'abdegr'),
  ids('industrial', 'building-', 'cflmnq'),
];
const GARDEN: readonly ModelId[] = [
  'nature/tree_oak',
  'nature/tree_default',
  'nature/tree_fat',
  'nature/plant_bush',
];
const PARK: readonly ModelId[] = [
  'nature/tree_oak',
  'nature/tree_detailed',
  'nature/tree_default',
  'nature/tree_pineRoundA',
  'nature/plant_bush',
];

const part = (model: ModelId, x: number, z: number, scale: number, turn = 0, structure = false): Part => ({
  model,
  x,
  z,
  turn,
  scale,
  structure,
});

/** The largest scale, up to the limit, at which a model fits the space. */
const scaleToFit = (models: Models, model: ModelId, width: number, depth: number, limit: number): number => {
  const size = models.get(model);
  return size ? Math.min(limit, width / size.width, depth / size.depth) : 1;
};

const single = (models: Models, model: ModelId, limit: number, z = 0): readonly Part[] => [
  part(model, 0, z, scaleToFit(models, model, 1.86, 1.86 - Math.abs(z), limit), 0, true),
];

const pair = (models: Models, choices: readonly ModelId[], lot: Lot, limit: number): readonly Part[] =>
  [-0.49, 0.49].map((x, i) => {
    const model = pick(choices, hash(Math.floor(lot.variant * 1e6), i));
    return part(model, x, 0.35, scaleToFit(models, model, 0.95, 1.2, limit), 0, true);
  });

const greenery = (
  lot: Lot,
  choices: readonly ModelId[],
  spots: readonly (readonly [number, number])[],
  size: number,
) =>
  spots.map(([x, z], i) => {
    const roll = hash(lot.id, i, 601);
    return part(pick(choices, roll), x, z, size * (0.8 + hash(lot.id, i, 602) * 0.45), roll * 40);
  });

const home = (models: Models, lot: Lot): readonly Part[] => {
  const model = pick(HOMES[lot.level - 1] as readonly ModelId[], lot.variant);
  const side = lot.variant * 10 - Math.floor(lot.variant * 10) > 0.5 ? 1 : -1;
  return [
    part(model, -side * 0.08, -0.02, scaleToFit(models, model, 1.6, 1.3, 1.08), 0, true),
    part('suburban/driveway-long', side * 0.62, 0.78, 1.1),
    ...greenery(
      lot,
      GARDEN,
      [
        [-side * 0.8, 0.76],
        [side * 0.78, -0.76],
        [-side * 0.45, -0.82],
      ],
      0.5,
    ),
  ];
};

const works = (models: Models, lot: Lot): readonly Part[] => {
  const model = pick(WORKS[lot.level - 1] as readonly ModelId[], lot.variant);
  if (lot.green)
    return [
      part(model, 0, 0.24, scaleToFit(models, model, 1.8, 1.3, 1.05), 0, true),
      part('response/solar', -0.05, -0.7, 0.98),
      part('nature/tree_oak', 0.84, -0.72, 0.42),
    ];
  const extras: readonly Part[] =
    lot.level === 1
      ? [part('industrial/detail-tank', 0.45, -0.74, 0.7)]
      : [
          part(
            lot.level === 3 ? 'industrial/chimney-large' : 'industrial/chimney-medium',
            -0.7,
            -0.68,
            0.62,
            0,
            true,
          ),
          part('industrial/detail-tank', 0.5, -0.76, 0.7),
        ];
  return [...single(models, model, 1.05, 0.16), ...extras];
};

const FENCES: readonly Part[] = [-0.62, 0, 0.62].flatMap((at) => [
  part('roads/construction-fence', at, 0.93, 1.6, Math.PI / 2),
  part('roads/construction-fence', at, -0.93, 1.6, Math.PI / 2),
]);

/** Stations leave their forecourt clear for the vehicles parked there. */
const STATIONS: Readonly<Partial<Record<Service, readonly [ModelId, number, number]>>> = {
  fire: ['industrial/building-p', 1.75, 1.05],
  hospital: ['commercial/building-k', 1.75, 1.1],
  police: ['commercial/building-e', 1.7, 1],
  army: ['industrial/building-s', 1.85, 0.95],
  airbase: ['industrial/building-k', 1.2, 0.75],
};

/** Where the rocket stands on its lot. */
export const PAD = { x: 0.3, z: 0.15, scale: 1.05 } as const;
/** Where the turbine stands on a solar farm. */
export const FARM_TURBINE = { x: 0.78, z: -0.72, scale: 0.95 } as const;
/** Cooling towers, and where steam leaves them. */
export const COOLING = [
  { x: -0.5, z: -0.48, scale: 0.86 },
  { x: -0.52, z: 0.44, scale: 0.72 },
] as const;
export const TOWER_HEIGHT = 1.7;

/** Sites made of several structures rather than one building. */
const PLANTS: Readonly<Partial<Record<Service, readonly Part[]>>> = {
  launch: [
    part('response/hangar', -0.62, -0.42, 0.32, 0, true),
    part('response/dish', -0.62, 0.55, 0.75, 0.6),
    part('response/gantry', PAD.x, PAD.z - 0.72, 0.72, 0, true),
  ],
  power: [
    ...COOLING.map(({ x, z, scale }) => part('industrial/chimney-large', x, z, scale, 0, true)),
    part('industrial/building-m', 0.44, -0.08, 0.72, 0, true),
    part('industrial/detail-tank', 0.42, 0.78, 0.6),
  ],
  solar: [
    part('response/solar', -0.18, -0.52, 1.05, Math.PI, true),
    part('response/solar', -0.18, 0.44, 1.05, Math.PI, true),
  ],
  substation: [
    part('response/generator', -0.42, -0.2, 0.62, 0, true),
    part('response/generator', 0.42, -0.2, 0.62, 0, true),
    ...[-0.58, 0, 0.58].map((x) => part('roads/electricity-pole', x, -0.76, 1.5, 0, true)),
    ...[-0.58, 0, 0.58].map((x) => part('roads/electricity-pole', x, 0.4, 1.5, 0, true)),
    ...[-0.62, 0, 0.62].map((x) => part('roads/construction-fence', x, 0.88, 1.6, Math.PI / 2)),
  ],
  water: [
    part('industrial/detail-tank-large', -0.47, -0.44, 0.58, 0, true),
    part('industrial/detail-tank-large', 0.47, -0.44, 0.58, Math.PI, true),
    part('industrial/building-q', -0.32, 0.5, 0.5, 0, true),
    part('industrial/water-tower', 0.62, 0.48, 0.62, 0, true),
  ],
  refuse: [
    part('industrial/building-r', 0, -0.5, 0.7, 0, true),
    ...[-0.75, -0.5, -0.25].map((x) => part('response/dumpster', x, 0.24, 1.1, 0.08 * x)),
    part('cars/garbage-truck', 0.5, 0.45, 0.16, Math.PI / 2),
  ],
};

const station = (models: Models, service: Service): readonly Part[] => {
  const [model, width, depth] = STATIONS[service] ?? [];
  if (!model || !width || !depth) return PLANTS[service] ?? [];
  return [part(model, 0, -0.95 + depth / 2, scaleToFit(models, model, width, depth, 1.3), 0, true)];
};

const building = (models: Models, lot: Lot): readonly Part[] => {
  switch (lot.zone) {
    case 'service':
      return station(models, lot.service ?? 'fire');
    case 'park':
      return greenery(
        lot,
        PARK,
        [
          [-0.6, -0.6],
          [0.1, -0.7],
          [0.7, -0.3],
          [-0.75, 0.2],
          [0.55, 0.6],
          [-0.2, 0.7],
        ],
        0.62,
      );
    case 'residential':
      if (lot.level <= 2) return home(models, lot);
      return lot.level === 3
        ? pair(models, FLATS, lot, 1.05)
        : single(models, pick(TOWERS, lot.variant), 1.3);
    case 'commercial':
      if (lot.level === 1) return pair(models, SHOPS, lot, 1);
      if (lot.level === 2) return single(models, pick(OFFICES, lot.variant), 1.2);
      return single(models, pick(lot.level === 3 ? CENTRES : TOWERS, lot.variant), 1.36);
    case 'industrial':
      return works(models, lot);
  }
};

const RUBBLE: readonly Part[] = [
  part('nature/rock_largeA', -0.4, 0.2, 1),
  part('nature/rock_largeB', 0.35, -0.3, 1.1, 1.2),
  part('nature/rock_largeA', 0.2, 0.45, 0.7, 2.4),
  part('roads/construction-barrier', -0.55, 0.9, 1.4),
  part('roads/construction-barrier', 0.45, 0.9, 1.4),
];

/** Engineers at a plant that has stopped working. */
const REPAIRS: readonly Part[] = [
  part('cars/van', -0.35, 0.93, 0.14, Math.PI / 2),
  part('roads/construction-barrier', 0.2, 0.92, 1.4),
  part('roads/construction-barrier', 0.62, 0.92, 1.4),
  part('roads/construction-cone', 0.88, 0.78, 1.3),
];

/** Clean homes and shops have panels in the yard. */
const PANELS: Part = part('response/solar', 0.42, -0.78, 0.5);

/** Saplings push up through an empty building's yard, then through the building. */
const YARD: readonly (readonly [number, number])[] = [
  [-0.8, 0.8],
  [0.82, 0.7],
  [0.1, -0.85],
  [-0.3, 0.1],
  [0.5, 0.05],
];
const saplings = (lot: Lot): readonly Part[] =>
  greenery(lot, PARK, YARD.slice(0, Math.floor(lot.progress * 7)), 0.2 + lot.progress * 0.5);
/** Everything standing on a lot today. */
export const partsFor = (models: Models, lot: Lot): readonly Part[] => {
  switch (lot.status) {
    case 'empty':
      return [];
    case 'ruined':
      return RUBBLE;
    case 'building':
      return lot.zone === 'park' ? building(models, lot) : [...building(models, lot), ...FENCES];
    case 'abandoned':
      return [...building(models, lot), ...saplings(lot)];
    case 'burning':
    case 'active':
      if (lot.outage) return [...building(models, lot), ...REPAIRS];
      return lot.green && lot.zone !== 'industrial' && lot.level < 4
        ? [...building(models, lot), PANELS]
        : building(models, lot);
  }
};

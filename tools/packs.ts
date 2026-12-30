/** Which models each art pack contributes, and where the pack came from. */
export interface Pack {
  readonly id: string;
  readonly title: string;
  readonly version: string;
  readonly url: string;
  readonly sha256: string;
  readonly archive: string;
  readonly models: readonly string[];
  /** Alternative colour schemes supplied with the pack. */
  readonly skins?: readonly string[];
}

const letters = (prefix: string, from: string, to: string): readonly string[] =>
  Array.from(
    { length: to.charCodeAt(0) - from.charCodeAt(0) + 1 },
    (_, i) => `${prefix}${String.fromCharCode(from.charCodeAt(0) + i)}`,
  );

const FILES = 'https://opengameart.org/sites/default/files';

export const PACKS: readonly Pack[] = [
  {
    id: 'suburban',
    title: 'City Kit (Suburban)',
    version: '2.0',
    url: 'https://opengameart.org/content/city-kit-suburban',
    archive: `${FILES}/kenney_city-kit-suburban_2.0.zip`,
    sha256: '5869c35cf30b1c87bdb2d197b6d325eebadd2ef08ea27f04797e8e08d77a9a39',
    models: [...letters('building-type-', 'a', 'u'), 'driveway-long', 'path-long', 'fence-1x4', 'planter'],
    skins: ['a', 'b', 'c'],
  },
  {
    id: 'commercial',
    title: 'City Kit (Commercial)',
    version: '2.1',
    url: 'https://opengameart.org/content/city-kit-commercial',
    archive: `${FILES}/kenney_city-kit-commercial_2.1.zip`,
    sha256: 'f8b09b081c2bb88bcc126e2dec1cb40fd0dad7e7e591b6c26aaefe96fb35276b',
    models: [
      ...letters('building-', 'a', 'n'),
      ...letters('building-skyscraper-', 'a', 'e'),
      'detail-parasol-a',
    ],
    skins: ['a', 'b'],
  },
  {
    id: 'industrial',
    title: 'City Kit (Industrial)',
    version: '2.0',
    url: 'https://opengameart.org/content/city-kit-industrial',
    archive: `${FILES}/kenney_city-kit-industrial_2.0.zip`,
    sha256: '5b381164e5760f3830a2dbee43b972deee38b2a695d091b56e238ab2910c96d2',
    models: [
      ...letters('building-', 'a', 't'),
      'chimney-medium',
      'chimney-large',
      'detail-tank',
      'detail-tank-large',
      'water-tower',
    ],
    skins: ['a', 'b', 'c'],
  },
  {
    id: 'roads',
    title: 'City Kit (Roads)',
    version: '2.2',
    url: 'https://opengameart.org/content/city-kit-roads',
    archive: `${FILES}/kenney_city-kit-roads_2.2.zip`,
    sha256: '374a4552115cbd11b4ec5c930ee31a533562dc78a09af249a655d03f7ea3b959',
    models: [
      'road-straight',
      'road-crossroad-path',
      'road-intersection-path',
      'road-bend-sidewalk',
      'road-end-round',
      'road-bridge',
      'light-curved',
      'traffic-light',
      'electricity-pole',
      'construction-fence',
      'construction-barrier',
      'construction-cone',
    ],
  },
  {
    id: 'cars',
    title: 'Car Kit',
    version: '3.1',
    url: 'https://opengameart.org/content/car-kit',
    archive: `${FILES}/kenney_car-kit_3.1.zip`,
    sha256: 'fac7dacac5c7874348cf19729af3ef205f3d366493edaf0a827d93f4fdf3d0c4',
    models: [
      'sedan',
      'suv',
      'taxi',
      'van',
      'truck',
      'delivery',
      'hatchback-sports',
      'police',
      'garbage-truck',
      'firetruck',
      'ambulance',
    ],
  },
  {
    id: 'nature',
    title: 'Nature Kit',
    version: '2.1',
    url: 'https://opengameart.org/content/nature-kit',
    archive: `${FILES}/Nature%20Kit%20%282.1%29.zip`,
    sha256: 'fa7974a0d342bfe63c38664ba9f8ec1a4aab8ea25f099bdc56870e33588c4d9d',
    models: [
      'tree_oak',
      'tree_default',
      'tree_detailed',
      'tree_fat',
      'tree_pineRoundA',
      'tree_pineTallA',
      'rock_largeA',
      'rock_largeB',
      'plant_bush',
    ],
  },
];

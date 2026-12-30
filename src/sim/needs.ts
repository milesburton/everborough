import { GRID } from '../config.ts';
import { capacity, landValue } from './economy.ts';
import { clamp, hash } from './random.ts';
import { squalorAt } from './streets.ts';
import type { CityState, Lot, Reason, Service } from './types.ts';

/** Services people expect to have near home. */
export type Cover = 'fire' | 'police' | 'hospital' | 'refuse' | 'substation';
export const COVERS: readonly Cover[] = ['fire', 'police', 'hospital', 'refuse', 'substation'];

/** How far each station reaches, in tiles, and the population at which people start to expect it. */
export const COVER: Readonly<Record<Cover, { readonly reach: number; readonly from: number }>> = {
  fire: { reach: 20, from: 180 },
  police: { reach: 24, from: 600 },
  hospital: { reach: 26, from: 900 },
  refuse: { reach: 28, from: 1200 },
  substation: { reach: 24, from: 1800 },
};
/** How far people travel to work and to the shops. */
export const WORK_REACH = 30;
export const SHOP_REACH = 18;
/** The share of residents who want a job, and the shop jobs each resident supports. */
const WORKERS = 0.48;
const SHOPPING = 0.26;

const DISTRICT = 20;
const ACROSS = Math.ceil(GRID / DISTRICT);
const NAMES = [
  'Ashcombe',
  'Millbrook',
  'Eastmoor',
  'Harrow Hill',
  'Thornbury',
  'Kingsgate',
  'Fenwick',
  'Larkfield',
  'Oakhurst',
  'Stonebridge',
  'Whitley',
  'Marlow Park',
  'Copperfield',
  'Danesway',
  'Elmstead',
  'Foxley',
  'Greystones',
  'Hazelwood',
  'Inglewood',
  'Juniper Green',
  'Knightsbury',
  'Lower Tarn',
  'Meadowbank',
  'Netherby',
  'Orchard End',
  'Pinewell',
  'Quarry Hill',
  'Rushmere',
  'Southwick',
  'Tanners Row',
  'Upper Tarn',
  'Vale End',
  'Westering',
  'Yarrow',
  'Bramley',
  'Coldharbour',
] as const;

export const districtAt = (x: number, z: number): number =>
  clamp(Math.floor(z / DISTRICT), 0, ACROSS - 1) * ACROSS + clamp(Math.floor(x / DISTRICT), 0, ACROSS - 1);

export const districtOf = (lot: Pick<Lot, 'x' | 'z'>): number => districtAt(lot.x + 1, lot.z + 1);

/** Every seed shuffles the names, so each city has its own map. */
export const districtName = (seed: number, district: number): string => {
  const order = NAMES.map((name, i) => ({ name, rank: hash(seed, i, 901) })).toSorted(
    (a, b) => a.rank - b.rank,
  );
  return order[district % order.length]?.name ?? 'the borough';
};

const between = (a: Pick<Lot, 'x' | 'z'>, b: Pick<Lot, 'x' | 'z'>): number =>
  Math.hypot(a.x - b.x, a.z - b.z);
const isHome = (lot: Lot): boolean => lot.zone === 'residential' && capacity(lot) > 0;
const isWork = (lot: Lot): boolean =>
  (lot.zone === 'commercial' || lot.zone === 'industrial') && capacity(lot) > 0;
const sum = (lots: readonly Lot[]): number => lots.reduce((total, lot) => total + capacity(lot), 0);

export const stationsOf = (lots: readonly Lot[], service: Service, planned = false): readonly Lot[] =>
  lots.filter(
    (lot) => lot.service === service && (lot.status === 'active' || (planned && lot.status === 'building')),
  );

export const covers = (stations: readonly Lot[], cover: Cover, lot: Pick<Lot, 'x' | 'z'>): boolean =>
  stations.some((station) => between(station, lot) <= COVER[cover].reach);

/** The expected services that a lot does without. */
export const missingCover = (state: Pick<CityState, 'lots' | 'population'>, lot: Lot): readonly Cover[] =>
  COVERS.filter(
    (cover) => state.population >= COVER[cover].from && !covers(stationsOf(state.lots, cover), cover, lot),
  );

/** Land value, adjusted for whether help is close by. Homes and shops need it to grow. */
export const appeal = (
  state: Pick<CityState, 'seed' | 'lots' | 'population' | 'neglect'>,
  lot: Lot,
): number => {
  const value = landValue(state.seed, lot, state.lots, state.population);
  if (lot.zone === 'industrial') return value;
  const expected = COVERS.filter((cover) => state.population >= COVER[cover].from).length;
  const missing = missingCover(state, lot).length;
  return clamp(
    value + (expected - missing) * 0.03 - missing * 0.07 - squalorAt(state, lot) * 0.3 - (lot.dark ? 0.2 : 0),
    0,
    1.7,
  );
};

/** Homes out of reach of a service, counting stations being built. */
export const homesWithout = (lots: readonly Lot[], cover: Cover): readonly Lot[] => {
  const stations = stationsOf(lots, cover, true);
  return lots.filter((lot) => isHome(lot) && !covers(stations, cover, lot));
};

/** Residents of the given homes within reach of a new station here. */
export const peopleReached = (without: readonly Lot[], cover: Cover, site: Pick<Lot, 'x' | 'z'>): number =>
  without.reduce(
    (total, home) => (between(site, home) <= COVER[cover].reach ? total + capacity(home) : total),
    0,
  );

/** People, counted at home, who would gain cover from a station here. */
export const peopleHelped = (lots: readonly Lot[], cover: Cover, site: Pick<Lot, 'x' | 'z'>): number =>
  peopleReached(homesWithout(lots, cover), cover, site);

/** Workers without a job nearby, less any jobs to spare (negative when jobs go begging). */
export const jobShortage = (lots: readonly Lot[], at: Pick<Lot, 'x' | 'z'>): number => {
  const near = lots.filter((lot) => between(lot, at) <= WORK_REACH);
  return Math.round(sum(near.filter(isHome)) * WORKERS - sum(near.filter(isWork)));
};

/** Residents whose nearby shops are too few. */
export const shopShortage = (lots: readonly Lot[], at: Pick<Lot, 'x' | 'z'>): number => {
  const near = lots.filter((lot) => between(lot, at) <= SHOP_REACH);
  const people = sum(near.filter(isHome));
  return Math.round(Math.max(0, people - sum(near.filter((lot) => lot.zone === 'commercial')) / SHOPPING));
};

export interface District {
  readonly id: number;
  readonly x: number;
  readonly z: number;
  readonly residents: number;
  /** Residents without work nearby. */
  readonly workless: number;
  /** Jobs nearby that nobody local can fill. */
  readonly vacancies: number;
  /** Residents without enough shops nearby. */
  readonly shopless: number;
  /** Residents out of reach of each service. */
  readonly without: Readonly<Record<Cover, number>>;
}

/** What life is like in each built-up district. */
export const surveyDistricts = (state: Pick<CityState, 'lots' | 'population'>): readonly District[] => {
  const groups = Map.groupBy(
    state.lots.filter((lot) => isHome(lot) || isWork(lot)),
    districtOf,
  );
  const stations = COVERS.map((cover) => stationsOf(state.lots, cover, true));
  return [...groups].map(([id, lots]): District => {
    const homes = lots.filter(isHome);
    const residents = sum(homes);
    const middle = homes.length > 0 ? homes : lots;
    const at = {
      x: middle.reduce((total, lot) => total + lot.x, 0) / middle.length,
      z: middle.reduce((total, lot) => total + lot.z, 0) / middle.length,
    };
    const shortage = jobShortage(state.lots, at);
    const without = (i: number): number => {
      const cover = COVERS[i] as Cover;
      return state.population < COVER[cover].from
        ? 0
        : sum(homes.filter((home) => !covers(stations[i] as readonly Lot[], cover, home)));
    };
    return {
      id,
      x: at.x + 1,
      z: at.z + 1,
      residents,
      workless: clamp(shortage, 0, Math.round(residents * WORKERS)),
      vacancies: Math.max(0, -shortage),
      shopless: Math.min(residents, shopShortage(state.lots, at)),
      without: {
        fire: without(0),
        police: without(1),
        hospital: without(2),
        refuse: without(3),
        substation: without(4),
      },
    };
  });
};

export interface Need {
  readonly kind: Cover | 'work' | 'shops';
  readonly people: number;
  readonly district: number;
  readonly x: number;
  readonly z: number;
}

/** The most pressing local shortages, worst first. Missing help counts for more than missing shops. */
export const needsOf = (districts: readonly District[]): readonly Need[] => {
  const weight = {
    hospital: 1.5,
    fire: 1.5,
    police: 1.1,
    substation: 1,
    refuse: 0.8,
    work: 1,
    shops: 0.6,
  } as const;
  return districts
    .flatMap(({ id, x, z, workless, shopless, without }): readonly Need[] =>
      (
        [
          ['fire', without.fire],
          ['police', without.police],
          ['hospital', without.hospital],
          ['refuse', without.refuse],
          ['substation', without.substation],
          ['work', workless],
          ['shops', shopless],
        ] as const
      ).map(([kind, people]) => ({ kind, people, district: id, x, z })),
    )
    .filter(({ people }) => people >= 20)
    .toSorted((a, b) => b.people * weight[b.kind] - a.people * weight[a.kind]);
};

const people = (n = 0): string => `${n.toLocaleString('en-GB')} ${n === 1 ? 'person' : 'people'}`;

/** A need, in words. */
export const needText = (seed: number, { kind, people: n, district }: Need): string => {
  const lacks = {
    fire: 'too far from a fire station',
    police: 'too far from a police station',
    hospital: 'too far from a hospital',
    refuse: 'too far from a refuse centre',
    substation: 'too far from a substation',
    work: 'without work nearby',
    shops: 'without enough shops nearby',
  } as const;
  return `${districtName(seed, district)}: ${people(n)} ${lacks[kind]}`;
};

/** Why something was built, in words. */
export const reasonText = (seed: number, { kind, people: n, district }: Reason): string => {
  const place = district === undefined ? 'the borough' : districtName(seed, district);
  switch (kind) {
    case 'homes':
      return n
        ? `${n.toLocaleString('en-GB')} jobs near ${place} had nobody to fill them`
        : 'More people want to move here';
    case 'work':
      return n ? `${people(n)} in ${place} had no work nearby` : 'The borough needed more industry';
    case 'shops':
      return n
        ? `${people(n)} in ${place} had too few shops nearby`
        : 'The borough needed more shops and offices';
    case 'fire':
    case 'police':
    case 'hospital':
    case 'refuse':
    case 'substation': {
      const name = {
        fire: 'fire station',
        police: 'police station',
        hospital: 'hospital',
        refuse: 'refuse centre',
        substation: 'substation',
      }[kind];
      if (kind === 'refuse' && !n) return 'The borough was running out of room for its rubbish';
      return n
        ? `${people(n)} in and around ${place} were too far from a ${name}`
        : `The borough had no ${name}`;
    }
    case 'power':
      return 'The borough was running short of power';
    case 'water':
      return 'The borough was running short of water';
    case 'army':
      return 'A town this size needs rescue teams and diggers for major disasters';
    case 'airbase':
      return 'A city this size needs helicopters and jets';
    case 'park':
      return 'Green space makes a neighbourhood more desirable';
    case 'bridge':
      return 'Room to grow was running out on this side of the water';
    case 'launch':
      return 'People have started to wonder what else is out there';
    case 'player':
      return 'You decided to build here';
    case 'founding':
      return 'Part of the original town centre';
  }
};

import { DAYS_PER_MONTH } from '../config.ts';
import { CAPACITY, capacity, MAX_LEVEL, valueNeeded } from '../sim/economy.ts';
import { LAUNCH_EVERY } from '../sim/eras.ts';
import { isExposed } from '../sim/grid.ts';
import {
  appeal,
  COVER,
  COVERS,
  type Cover,
  districtName,
  districtOf,
  jobShortage,
  missingCover,
  reasonText,
  shopShortage,
} from '../sim/needs.ts';
import { FLEETS, SERVICE_NAMES } from '../sim/response.ts';
import { isPricedOut, STREET_WORDS, squalorAt, streetLevel } from '../sim/streets.ts';
import type { CityState, Lot, Service, Zone } from '../sim/types.ts';
import {
  cleanOutput,
  isFreezing,
  outputOf,
  suppliesOf,
  type Utility,
  usesBorehole,
} from '../sim/utilities.ts';

export interface Row {
  readonly label: string;
  readonly value: string;
  readonly tone?: 'good' | 'bad';
}

export interface Description {
  readonly title: string;
  readonly place: string;
  readonly rows: readonly Row[];
  /** Why it is here, and what happened to it last. */
  readonly why: readonly string[];
}

const NAMES: Readonly<Record<Exclude<Zone, 'service'>, readonly string[]>> = {
  residential: ['Homes', 'Small house', 'Family house', 'Flats', 'Apartment tower'],
  commercial: ['Shops and offices', 'Local shops', 'Offices', 'Commercial centre', 'Office tower'],
  industrial: ['Industry', 'Workshop', 'Factory', 'Heavy industry'],
  park: ['Park', 'Park'],
};
const CAUSES = {
  fire: 'fire',
  wildfire: 'a wildfire',
  tornado: 'a tornado',
  flood: 'flooding',
  earthquake: 'an earthquake',
  meteor: 'a meteor',
  saucer: 'the alien saucer',
} as const;
const COVER_NAMES: Readonly<Record<Cover, string>> = {
  fire: 'fire',
  police: 'police',
  hospital: 'hospital',
  refuse: 'refuse',
  substation: 'substation',
};

const number = (n: number): string => Math.round(n).toLocaleString('en-GB');
const count = (n: number, one: string): string => `${number(n)} ${one}${n === 1 ? '' : 's'}`;

export const titleOf = (lot: Lot): string =>
  lot.service
    ? SERVICE_NAMES[lot.service]
    : (NAMES[lot.zone as Exclude<Zone, 'service'>][lot.status === 'empty' ? 0 : lot.level] ?? 'Building');

/** Four bands that match the land value each size of building needs. */
export const wealth = (value: number): string =>
  value < 0.18 ? 'Poor' : value < 0.5 ? 'Modest' : value < 0.84 ? 'Comfortable' : 'Wealthy';

const upperFirst = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

const list = (words: readonly string[]): string =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

const FAILURES = { cold: 'Frozen', heat: 'Overheated', storm: 'Storm damage', flood: 'Under water' } as const;
/** Whether a plant is working, and ready for bad weather. */
const conditionRows = (state: CityState, lot: Lot): readonly Row[] => {
  if (!isExposed(lot)) return [];
  const ready: Row = { label: 'Weatherproof', value: lot.proofed ? 'Yes' : 'No' };
  if (!lot.outage) return [ready];
  const wait = count(Math.max(1, lot.outage.until - state.day), 'day');
  return [
    { label: 'Out of action', value: `${FAILURES[lot.outage.cause]}, ${wait} to go`, tone: 'bad' },
    ready,
  ];
};

const heatingRow = (state: CityState, lot: Lot): readonly Row[] =>
  isFreezing(state, lot)
    ? [{ label: 'Heating', value: lot.dark ? 'Off with the power' : 'Boiler has failed', tone: 'bad' }]
    : [];

const coverRow = (state: CityState, lot: Lot): readonly Row[] => {
  const expected = COVERS.filter((cover) => state.population >= COVER[cover].from);
  if (expected.length === 0) return [];
  const missing = missingCover(state, lot);
  return [
    missing.length === 0
      ? { label: 'Help nearby', value: upperFirst(list(expected.map((c) => COVER_NAMES[c]))), tone: 'good' }
      : { label: 'Too far from', value: upperFirst(list(missing.map((c) => COVER_NAMES[c]))), tone: 'bad' },
  ];
};

/** What a building is waiting for before it can grow. */
const outlook = (state: CityState, lot: Lot): Row => {
  const label = 'Outlook';
  if (lot.zone === 'park' || lot.zone === 'service') return { label, value: 'Finished' };
  const next = lot.level + 1;
  if (next > MAX_LEVEL[lot.zone]) return { label, value: 'As large as it gets' };
  const value = appeal(state, lot);
  if (value < valueNeeded(lot.zone, next)) {
    const missing = missingCover(state, lot);
    const fix =
      missing.length > 0 && lot.zone !== 'industrial'
        ? `Held back: no ${list(missing.map((c) => COVER_NAMES[c]))} cover`
        : 'Needs a more desirable area to grow';
    return { label, value: fix };
  }
  if (state.demand[lot.zone] <= 0) return { label, value: 'Could grow, but there is no demand' };
  return { label, value: `Ready to become ${(NAMES[lot.zone][next] ?? '').toLowerCase()}`, tone: 'good' };
};

const streetRow = (state: CityState, lot: Lot): readonly Row[] => {
  const level = streetLevel(squalorAt(state, lot));
  return level === 0
    ? []
    : [
        {
          label: 'Streets',
          value: STREET_WORDS[level] ?? '',
          ...(level > 1 ? { tone: 'bad' as const } : {}),
        },
      ];
};

const PLANT_OF: Readonly<Partial<Record<Service, Utility>>> = {
  power: 'power',
  solar: 'power',
  water: 'water',
  refuse: 'refuse',
};
export const amountOf = (utility: Utility, amount: number): string =>
  utility === 'power' ? `${(amount / 1000).toFixed(1)} MW` : `${number(amount)} people`;

/** What a power station, water works or refuse centre is doing for the city. */
const plantRows = (state: CityState, lot: Lot, utility: Utility): readonly Row[] => {
  const { need, own, region, short } = suppliesOf(state)[utility];
  const output = outputOf(state, lot);
  return [
    ...conditionRows(state, lot),
    { label: utility === 'power' ? 'Supplies' : 'Serves up to', value: amountOf(utility, output) },
    ...(lot.service === 'solar'
      ? [{ label: 'Sun and wind', value: `${Math.round(cleanOutput(state) * 100)}% today` }]
      : utility === 'water'
        ? [
            {
              label: 'Source',
              value: usesBorehole(state.seed, lot) ? 'Boreholes: too far from the river' : 'The river',
            },
          ]
        : []),
    { label: 'City needs', value: amountOf(utility, need) },
    short > 0
      ? { label: 'City supply', value: `${Math.ceil(short * 100)}% short`, tone: 'bad' }
      : own + region < need
        ? { label: 'City supply', value: 'Topped up from the region' }
        : { label: 'City supply', value: 'Enough', tone: 'good' },
  ];
};

const activeRows = (state: CityState, lot: Lot): readonly Row[] => {
  if (lot.shut)
    return [
      {
        label: lot.zone === 'residential' ? 'Empty' : 'Shut',
        value: isPricedOut(state, lot) ? 'Driven out by high taxes' : 'Closed until the area improves',
        tone: 'bad',
      },
      ...streetRow(state, lot),
    ];
  if (lot.dark)
    return [
      {
        label: 'Power',
        value: state.blackout === undefined ? 'Cut off for now' : 'Waiting for the grid',
        tone: 'bad',
      },
      ...heatingRow(state, lot),
      { label: lot.zone === 'residential' ? 'Residents' : 'Jobs', value: number(capacity(lot)) },
      ...coverRow(state, lot),
    ];
  const area: Row = { label: 'Area', value: wealth(appeal(state, lot)) };
  switch (lot.zone) {
    case 'residential': {
      const short = jobShortage(state.lots, lot);
      const shops = shopShortage(state.lots, lot);
      return [
        { label: 'Residents', value: number(capacity(lot)) },
        ...heatingRow(state, lot),
        area,
        short > 0
          ? { label: 'Work nearby', value: `${count(short, 'job')} short`, tone: 'bad' }
          : { label: 'Work nearby', value: 'Plenty', tone: 'good' },
        shops > 20
          ? { label: 'Shops nearby', value: 'Too few', tone: 'bad' }
          : { label: 'Shops nearby', value: 'Enough', tone: 'good' },
        ...streetRow(state, lot),
        ...coverRow(state, lot),
        outlook(state, lot),
      ];
    }
    case 'commercial':
      return [
        { label: 'Jobs', value: number(capacity(lot)) },
        area,
        ...streetRow(state, lot),
        ...coverRow(state, lot),
        outlook(state, lot),
      ];
    case 'industrial': {
      const spoiled = state.lots.filter(
        (other) => other.zone === 'residential' && Math.hypot(other.x - lot.x, other.z - lot.z) < 6,
      ).length;
      return [
        { label: 'Jobs', value: number(capacity(lot)) },
        lot.green
          ? { label: 'Smoke', value: 'None: it runs on clean power', tone: 'good' }
          : spoiled > 0
            ? { label: 'Smoke', value: `Bothers ${count(spoiled, 'home')}`, tone: 'bad' }
            : { label: 'Smoke', value: 'No homes affected', tone: 'good' },
        outlook(state, lot),
      ];
    }
    case 'park': {
      const helped = state.lots.filter(
        (other) => other.zone !== 'park' && Math.hypot(other.x - lot.x, other.z - lot.z) < 7,
      ).length;
      return [{ label: 'Improves', value: `${count(helped, 'plot')} nearby`, tone: 'good' }];
    }
    case 'service': {
      const service = lot.service ?? 'fire';
      if (service === 'launch')
        return [
          {
            label: 'Next rocket',
            value: `In ${LAUNCH_EVERY - ((state.day - state.eraSince) % LAUNCH_EVERY)} days`,
          },
          { label: 'Still to leave', value: number(state.population) },
        ];
      const utility = lot.service && PLANT_OF[lot.service];
      if (utility) return plantRows(state, lot, utility);
      const out = state.units.filter((unit) => unit.home === lot.id).length;
      const fleet = Object.values(FLEETS[service]).reduce((total, n) => total + n, 0);
      const cover = COVERS.find((c) => c === service);
      const people = cover
        ? state.lots
            .filter(
              (o) => o.zone === 'residential' && Math.hypot(o.x - lot.x, o.z - lot.z) <= COVER[cover].reach,
            )
            .reduce((total, o) => total + capacity(o), 0)
        : undefined;
      return [
        ...conditionRows(state, lot),
        ...(fleet > 0
          ? [{ label: 'Crews', value: out > 0 ? `${out} of ${fleet} out` : `All ${fleet} ready` }]
          : []),
        ...(people === undefined ? [] : [{ label: 'Protects', value: `${number(people)} residents` }]),
      ];
    }
  }
};

const dateOf = (day: number): string => `year ${Math.floor(day / (DAYS_PER_MONTH * 12)) + 1}`;

const latest = (lot: Lot): string | undefined => {
  if (lot.work === 'upgraded') return `Rebuilt larger in ${dateOf(lot.since)} as demand grew.`;
  if (lot.work === 'rebuilt') return `Rebuilt after a disaster in ${dateOf(lot.since)}.`;
  if (lot.work === 'greened') return `Rebuilt to run on clean power in ${dateOf(lot.since)}.`;
  return lot.work === 'renewed' ? `An ageing building was replaced in ${dateOf(lot.since)}.` : undefined;
};

const statusRows = (state: CityState, lot: Lot): readonly Row[] => {
  switch (lot.status) {
    case 'abandoned':
      return [
        { label: 'Empty since', value: dateOf(lot.since) },
        {
          label: 'Condition',
          value: lot.progress < 0.1 ? 'As they left it' : lot.progress < 0.5 ? 'Overgrown' : 'Falling down',
        },
      ];
    case 'empty': {
      const wanted = lot.zone === 'park' || lot.zone === 'service' ? 1 : state.demand[lot.zone];
      return [
        wanted > 0
          ? { label: 'Vacant', value: 'Waiting for a builder' }
          : { label: 'Vacant', value: 'No demand at the moment', tone: 'bad' },
      ];
    }
    case 'building': {
      const size = CAPACITY[lot.zone][lot.level] ?? 0;
      const use = lot.zone === 'residential' ? 'resident' : 'job';
      return [
        { label: 'Under construction', value: `${Math.floor(lot.progress * 100)}%` },
        ...(size > 0 ? [{ label: 'Will hold', value: count(size, use) }] : []),
      ];
    }
    case 'burning':
      return [
        { label: 'On fire', value: `${Math.floor((lot.damage ?? 0) * 100)}% damaged`, tone: 'bad' },
        { label: 'Cause', value: lot.cause ? CAUSES[lot.cause] : 'unknown' },
      ];
    case 'ruined':
      return [
        { label: 'Destroyed by', value: lot.cause ? CAUSES[lot.cause] : 'an accident', tone: 'bad' },
        lot.trapped
          ? { label: 'To rescue', value: number(lot.trapped), tone: 'bad' }
          : { label: 'Clearing rubble', value: `${Math.floor(lot.progress * 100)}%` },
      ];
    case 'active':
      return activeRows(state, lot);
  }
};

/** Everything worth knowing about one plot. */
export const describeLot = (state: CityState, lot: Lot): Description => {
  const last = lot.status === 'active' ? latest(lot) : undefined;
  return {
    title: titleOf(lot),
    place: districtName(state.seed, districtOf(lot)),
    rows: statusRows(state, lot),
    why: [...(lot.why ? [`Why here: ${reasonText(state.seed, lot.why)}.`] : []), ...(last ? [last] : [])],
  };
};

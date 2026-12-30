import { capacity } from '../sim/economy.ts';
import {
  appeal,
  COVER,
  type Cover,
  covers,
  jobShortage,
  SHOP_REACH,
  shopShortage,
  stationsOf,
  surveyDistricts,
  WORK_REACH,
} from '../sim/needs.ts';
import { crimeScenes, STREET_WORDS, streetLevel, surveyStreets } from '../sim/streets.ts';
import type { CityState, Lot, Service } from '../sim/types.ts';
import { peopleInTheDark, suppliesOf, type Utility, useOf } from '../sim/utilities.ts';
import { amountOf, wealth } from './describe.ts';

/** Map overlays: what to colour each plot, and what the colours mean. Pure, so they can be tested. */

export type LayerId =
  'power' | 'water' | 'refuse' | 'streets' | 'value' | 'work' | 'shops' | 'fire' | 'police' | 'hospital';

export const LAYER_GROUPS: readonly {
  readonly label: string;
  readonly layers: readonly (readonly [LayerId, string])[];
}[] = [
  {
    label: 'Utilities',
    layers: [
      ['power', 'Power'],
      ['water', 'Water'],
      ['refuse', 'Bin collections'],
    ],
  },
  {
    label: 'Neighbourhoods',
    layers: [
      ['streets', 'Streets and crime'],
      ['value', 'Wealth'],
      ['work', 'Work nearby'],
      ['shops', 'Shops nearby'],
    ],
  },
  {
    label: 'Emergency cover',
    layers: [
      ['fire', 'Fire'],
      ['police', 'Police'],
      ['hospital', 'Hospitals'],
    ],
  },
];
export const layerName = (id: LayerId): string =>
  LAYER_GROUPS.flatMap(({ layers }) => layers).find(([layer]) => layer === id)?.[1] ?? '';

/** Blue is good and red is bad, never green against red. Checked for colour-blind viewers. */
const GOOD = 0x2f7fc6;
const FAIR = 0x9cc7ea;
const POOR = 0xf6d9a8;
const WORSE = 0xe8962e;
const BAD = 0xa3271b;
/** The buildings that do the supplying, and anything shut. */
const INK = 0x17212b;

export interface Reading {
  readonly keys: readonly { readonly label: string; readonly colour: number }[];
  readonly summary: string;
  /** For each plot, the position of its key, or undefined if the overlay has nothing to say about it. */
  readonly marks: readonly (number | undefined)[];
}

const people = (n: number): string => `${n.toLocaleString('en-GB')} ${n === 1 ? 'resident' : 'residents'}`;
const residentsOf = (lots: readonly Lot[]): number =>
  lots.reduce((sum, lot) => (lot.zone === 'residential' ? sum + capacity(lot) : sum), 0);
const percent = (share: number): string => `${Math.ceil(share * 100)}%`;

const supplyText = (state: CityState, utility: Utility, whenShort: string): string => {
  const { need, own, region, short } = suppliesOf(state)[utility];
  const used = `The city needs ${amountOf(utility, need).replace(' people', ' people’s worth')}`;
  if (short > 0) return `${used} and is ${percent(short)} short. ${whenShort}`;
  return own + region < need ? `${used}, and is buying some in at a high price.` : `${used}, and has enough.`;
};

const readPower = (state: CityState): Reading => {
  const stations = stationsOf(state.lots, 'substation');
  const isExpected = state.population >= COVER.substation.from;
  const dark = peopleInTheDark(state);
  return {
    keys: [
      { label: 'Power on', colour: GOOD },
      { label: 'On, but too far from a substation', colour: WORSE },
      { label: 'Cut off, or a plant out of action', colour: BAD },
      { label: 'Plants and substations', colour: INK },
    ],
    summary:
      state.blackout !== undefined
        ? 'The grid is down. Districts come back one at a time, hospitals first.'
        : `${supplyText(state, 'power', 'Districts are being switched off in turn.')}${dark > 0 ? ` ${dark.toLocaleString('en-GB')} people are without power.` : ''}`,
    marks: state.lots.map((lot) => {
      if (lot.outage && lot.service !== 'water') return 2;
      if (lot.status !== 'active') return undefined;
      if (lot.service === 'power' || lot.service === 'solar' || lot.service === 'substation') return 3;
      if (lot.dark) return 2;
      if (useOf(lot, 'power') === 0) return undefined;
      return isExpected && !covers(stations, 'substation', lot) ? 1 : 0;
    }),
  };
};

/** A shortage of water is shared by the whole city, so this shows who uses it, not who goes without. */
const readWater = (state: CityState): Reading => ({
  keys: [
    { label: 'Light use', colour: 0xb9d7f0 },
    { label: 'Medium use', colour: 0x5c9fd8 },
    { label: 'Heavy use', colour: 0x1a4f86 },
    { label: 'Water works', colour: INK },
    { label: 'Out of action', colour: BAD },
  ],
  summary: supplyText(state, 'water', 'Taps run slowly everywhere.'),
  marks: state.lots.map((lot) => {
    if (lot.service === 'water') return lot.outage ? 4 : lot.status === 'active' ? 3 : undefined;
    const use = useOf(lot, 'water');
    return use === 0 ? undefined : use < 15 ? 0 : use < 100 ? 1 : 2;
  }),
});

const STATIONS: Readonly<Record<Exclude<Cover, 'substation'>, readonly [one: string, many: string]>> = {
  fire: ['a fire station', 'Fire stations'],
  police: ['a police station', 'Police stations'],
  hospital: ['a hospital', 'Hospitals'],
  refuse: ['a refuse centre', 'Refuse centres'],
};

const readCover = (state: CityState, cover: Exclude<Cover, 'substation'>): Reading => {
  const [one, many] = STATIONS[cover];
  const stations = stationsOf(state.lots, cover as Service);
  const marks = state.lots.map((lot) => {
    if (lot.service === cover) return lot.status === 'active' ? 2 : undefined;
    return capacity(lot) === 0 ? undefined : covers(stations, cover, lot) ? 0 : 1;
  });
  const without = residentsOf(state.lots.filter((_, i) => marks[i] === 1));
  const reach =
    state.population < COVER[cover].from
      ? `Nobody expects ${one} until the town has ${COVER[cover].from.toLocaleString('en-GB')} people.`
      : without > 0
        ? `${people(without)} live too far from ${one}.`
        : `Everybody lives close enough to ${one}.`;
  return {
    keys: [
      { label: 'Close enough', colour: GOOD },
      { label: 'Too far away', colour: WORSE },
      { label: many, colour: INK },
    ],
    summary:
      cover === 'refuse' && suppliesOf(state).refuse.short > 0
        ? `${reach} ${supplyText(state, 'refuse', 'Bins overflow everywhere.')}`
        : reach,
    marks,
  };
};

const readStreets = (state: CityState): Reading => {
  const squalor = surveyStreets(state);
  const crimes = crimeScenes(state).length;
  const shut = state.lots.filter((lot) => lot.shut).length;
  return {
    keys: [
      ...STREET_WORDS.map((label, i) => ({ label, colour: [GOOD, FAIR, POOR, WORSE, BAD][i] as number })),
      { label: 'Shut or empty', colour: INK },
    ],
    summary: `${crimes === 0 ? 'No crimes' : crimes === 1 ? '1 crime' : `${crimes} crimes`} being attended, and ${shut} ${shut === 1 ? 'building' : 'buildings'} shut or empty.`,
    marks: state.lots.map((lot) => {
      if (lot.shut) return STREET_WORDS.length;
      return capacity(lot) === 0 ? undefined : streetLevel(squalor(lot));
    }),
  };
};

const WEALTH = ['Wealthy', 'Comfortable', 'Modest', 'Poor'] as const;
const readValue = (state: CityState): Reading => {
  const marks = state.lots.map((lot) =>
    capacity(lot) === 0 || lot.zone === 'industrial'
      ? undefined
      : WEALTH.indexOf(wealth(appeal(state, lot)) as (typeof WEALTH)[number]),
  );
  const poor = marks.filter((mark) => mark === 3).length;
  const all = marks.filter((mark) => mark !== undefined).length;
  return {
    keys: WEALTH.map((label, i) => ({ label, colour: [GOOD, FAIR, WORSE, BAD][i] as number })),
    summary: `${poor.toLocaleString('en-GB')} of ${all.toLocaleString('en-GB')} homes and shops are in poor areas. Parks, the river and help close by raise an area. Smoke and run-down streets lower it.`,
    marks,
  };
};

/** How short a neighbourhood is, as a share of the people living within reach. */
const readNearby = (
  state: CityState,
  reach: number,
  shortage: (lots: readonly Lot[], at: Lot) => number,
  isSource: (lot: Lot) => boolean,
  /** The shortage that goes unnoticed, then the share of people nearby that makes it a bad one. */
  [fine, bad]: readonly [number, number],
  without: string,
  words: { readonly plenty: string; readonly few: string; readonly none: string; readonly source: string },
): Reading => {
  const homes = state.lots.filter((lot) => lot.zone === 'residential' && capacity(lot) > 0);
  // Only places that matter are passed on, because every home is compared with all of them.
  const busy = state.lots.filter((lot) => capacity(lot) > 0);
  const marks = state.lots.map((lot) => {
    if (capacity(lot) === 0) return undefined;
    if (isSource(lot)) return 3;
    if (lot.zone !== 'residential') return undefined;
    const short = shortage(busy, lot);
    if (short <= fine) return 0;
    const near = residentsOf(homes.filter((o) => Math.hypot(o.x - lot.x, o.z - lot.z) <= reach));
    return short / Math.max(1, near) < bad ? 1 : 2;
  });
  return {
    keys: [
      { label: words.plenty, colour: GOOD },
      { label: words.few, colour: WORSE },
      { label: words.none, colour: BAD },
      { label: words.source, colour: INK },
    ],
    summary: without,
    marks,
  };
};

/** The same count as the city report. */
const goingWithout = (state: CityState, kind: 'workless' | 'shopless', what: string): string => {
  const total = surveyDistricts(state).reduce((sum, district) => sum + district[kind], 0);
  return total > 0
    ? `${people(total)} have ${what} nearby.`
    : 'There is enough within reach of almost every home.';
};

export const readLayer = (state: CityState, id: LayerId): Reading => {
  switch (id) {
    case 'power':
      return readPower(state);
    case 'water':
      return readWater(state);
    case 'streets':
      return readStreets(state);
    case 'value':
      return readValue(state);
    case 'work':
      return readNearby(
        state,
        WORK_REACH,
        jobShortage,
        (lot) => lot.zone === 'commercial' || lot.zone === 'industrial',
        [0, 0.12],
        goingWithout(state, 'workless', 'no work'),
        { plenty: 'Enough work', few: 'A few jobs short', none: 'Far too few jobs', source: 'Workplaces' },
      );
    case 'shops':
      return readNearby(
        state,
        SHOP_REACH,
        shopShortage,
        (lot) => lot.zone === 'commercial',
        [20, 0.4],
        goingWithout(state, 'shopless', 'too few shops'),
        {
          plenty: 'Enough shops',
          few: 'Not quite enough',
          none: 'Far too few',
          source: 'Shops and offices',
        },
      );
    case 'refuse':
    case 'fire':
    case 'police':
    case 'hospital':
      return readCover(state, id);
  }
};

export type Zone = 'residential' | 'commercial' | 'industrial' | 'park' | 'service';
export type Service =
  | 'fire'
  | 'hospital'
  | 'police'
  | 'army'
  | 'airbase'
  | 'launch'
  | 'power'
  | 'solar'
  | 'substation'
  | 'water'
  | 'refuse';
export type LotStatus = 'empty' | 'building' | 'active' | 'burning' | 'ruined' | 'abandoned';
export type Era = 'village' | 'town' | 'city' | 'clean' | 'launch' | 'departure' | 'wild';
/** Which side of the lot meets the road. */
export type Facing = 'north' | 'south' | 'east' | 'west';
export type Cause = 'fire' | 'tornado' | 'flood' | 'earthquake' | 'meteor' | 'saucer' | 'wildfire';

/** Why something was built, kept short because every lot carries one. */
export interface Reason {
  readonly kind:
    | 'homes'
    | 'work'
    | 'shops'
    | 'fire'
    | 'police'
    | 'hospital'
    | 'army'
    | 'airbase'
    | 'park'
    | 'bridge'
    | 'launch'
    | 'power'
    | 'substation'
    | 'water'
    | 'refuse'
    | 'player'
    | 'founding';
  readonly people?: number;
  /** The district whose need it answers. */
  readonly district?: number;
}

export interface LotSite {
  /** The top-left cell. Every lot is two by two tiles. */
  readonly x: number;
  readonly z: number;
  readonly facing: Facing;
}

export interface Lot extends LotSite {
  readonly id: number;
  readonly zone: Zone;
  /** 0 is bare ground. Higher levels are denser buildings. */
  readonly level: number;
  /** Chooses which model is shown, so it changes when the lot is rebuilt. */
  readonly variant: number;
  readonly status: LotStatus;
  /** How far building, clearing rubble or falling apart has got. */
  readonly progress: number;
  /** The day the current status began. */
  readonly since: number;
  readonly cause?: Cause;
  /** Why this land was chosen. */
  readonly why?: Reason;
  /** What prompted the latest building work. */
  readonly work?: 'upgraded' | 'renewed' | 'rebuilt' | 'greened';
  /** Rebuilt to run on clean power. */
  readonly green?: true;
  /** What a service lot provides. */
  readonly service?: Service;
  /** How fierce a fire is, 0 to 1. */
  readonly heat?: number;
  /** How badly a burning building is damaged, 0 to 1. */
  readonly damage?: number;
  /** People waiting to be rescued from the rubble. */
  readonly trapped?: number;
  /** Closed or empty, because the area is run down or taxes are too high. */
  readonly shut?: true;
  /** Without power today. */
  readonly dark?: true;
  /** Plants only: out of action. */
  readonly outage?: Outage;
  /** Plants only: protected against the weather. */
  readonly proofed?: true;
}

export type UnitKind =
  'engine' | 'ambulance' | 'police' | 'truck' | 'digger' | 'helicopter' | 'bomber' | 'jet';

/** Where a water bomber is in its round of filling up and dropping. */
export interface Flight {
  readonly stage: 'approach' | 'scoop' | 'attack' | 'drop';
  readonly heading: number;
  /** How full the tank is, 0 to 1. */
  readonly water: number;
  /** The stretch of river it fills up from: where it joins, and which way it flies. */
  readonly run: { readonly start: number; readonly way: 1 | -1 };
}

/** A vehicle on a call. Vehicles waiting at their station are not listed. */
export interface Unit {
  readonly id: number;
  readonly kind: UnitKind;
  /** The station's lot, or 0 for help from outside the borough. */
  readonly home: number;
  /** The lot it was sent to, 0 for the saucer, a woodland patch as -(patch + 1), or a broken road. */
  readonly target: number;
  readonly mode: 'out' | 'working' | 'back';
  /** Road cells still to drive, nearest first. Empty for aircraft. */
  readonly route: readonly number[];
  readonly x: number;
  readonly z: number;
  /** Water bombers only. */
  readonly flight?: Flight;
}

export type DisasterKind = 'fire' | 'wildfire' | 'earthquake' | 'meteor' | 'saucer';

/** A patch of burning woodland, with the fuel it has left, 0 to 1. */
export interface Blaze {
  readonly patch: number;
  readonly fuel: number;
}

export interface Breakage {
  readonly cell: number;
  /** How far mending has got, 0 to 1. */
  readonly repair: number;
}

export interface Loan {
  readonly id: number;
  readonly owed: number;
  readonly daily: number;
}

/** The scar an earthquake leaves in the ground. */
export interface Fault {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  readonly magnitude: number;
  readonly day: number;
}

export interface Disaster {
  readonly kind: DisasterKind;
  readonly since: number;
  readonly until: number;
  readonly x: number;
  readonly z: number;
  readonly heading: number;
  /** Earthquakes only, on the usual scale. */
  readonly magnitude?: number;
  /** Only the saucer has this. It leaves at 0. */
  readonly health: number;
  /** The lot under the saucer's beam today. */
  readonly beam?: number;
}

export interface Tally {
  readonly rescued: number;
  readonly saved: number;
  readonly lost: number;
  readonly rebuilt: number;
}

export type WeatherKind =
  | 'clear'
  | 'cloudy'
  | 'fog'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'tornado'
  | 'flood'
  | 'freeze'
  | 'heatwave'
  | 'drought';

/** A plant that weather has put out of action, and when it should be working again. */
export interface Outage {
  readonly cause: 'cold' | 'heat' | 'storm' | 'flood';
  readonly until: number;
}

export interface Funnel {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface Weather {
  readonly kind: WeatherKind;
  readonly since: number;
  readonly until: number;
  /** How severe a freeze, heatwave or drought is, 0 to 1. */
  readonly force?: number;
  /** River level, from -1 (almost dry) through 0 (normal) to 1 (full flood). */
  readonly river: number;
  /** Snow lying on the ground, 0 to 1. */
  readonly snow: number;
  readonly funnel?: Funnel;
  /** The lot hit by lightning today. */
  readonly strike?: number;
}

export interface Demand {
  readonly residential: number;
  readonly commercial: number;
  readonly industrial: number;
}

export interface NewsItem {
  readonly day: number;
  readonly text: string;
  /** Where it happened. */
  readonly x?: number;
  readonly z?: number;
  /** Set when this explains a decision to build. */
  readonly plan?: true;
}

export interface CityState {
  readonly version: 2;
  readonly seed: number;
  readonly day: number;
  readonly funds: number;
  readonly autoMayor: boolean;
  readonly roads: readonly number[];
  /** Roads that join corner to corner. See network.ts. Cities without any leave this out. */
  readonly diagonals?: readonly number[];
  readonly lots: readonly Lot[];
  readonly population: number;
  readonly jobs: { readonly commercial: number; readonly industrial: number };
  readonly demand: Demand;
  readonly weather: Weather;
  readonly disaster?: Disaster;
  /** Whether disasters strike by themselves. */
  readonly disasters: boolean;
  readonly units: readonly Unit[];
  readonly blazes: readonly Blaze[];
  /** Burnt woodland patches, and the day each went out. */
  readonly scorched: readonly (readonly [number, number])[];
  readonly era: Era;
  /** The day the era began. */
  readonly eraSince: number;
  /** How many times people have settled here. */
  readonly generation: number;
  /** Homes and workplaces standing when people began to leave. */
  readonly exodus?: { readonly homes: number; readonly work: number };
  /** The street plan when the last people left. */
  readonly streets?: readonly number[];
  /** The day of the last rocket launch. */
  readonly launched?: number;
  /** Ground given back to nature, and the day it happened. */
  readonly reclaimed: readonly (readonly [number, number])[];
  /** New settlers have been invited. */
  readonly settling?: true;
  readonly fault?: Fault;
  /** Road cells the ground has torn open. */
  readonly broken: readonly Breakage[];
  /** Percent. */
  readonly taxRate: number;
  readonly loans: readonly Loan[];
  /** Spending on street services, as a percentage of the usual. */
  readonly care: number;
  /** How far street services have fallen behind, 0 to 1. */
  readonly neglect: number;
  /** Until this day the region covers any shortage of power, water and refuse collection. */
  readonly grace: number;
  /** How close the power grid is to collapse, 0 to 1. */
  readonly strain: number;
  /** The day the whole grid went down. Set until every district is back. */
  readonly blackout?: number;
  /** 0: off. 1: people are asked to save. 2: industry and offices are closed too. */
  readonly rationing: 0 | 1 | 2;
  /** The city has been through a deep freeze, and remembers it. */
  readonly froze?: true;
  /** The day of the last emergency grant. */
  readonly rescued?: number;
  /** Goals met, by id. */
  readonly goals: readonly string[];
  /** The most people the city has ever had. */
  readonly peak: number;
  readonly tally: Tally;
  readonly news: readonly NewsItem[];
}

/** Everything that changes the city goes through a command, whoever sends it. */
export type Command =
  | {
      readonly type: 'buildRoad';
      readonly cells: readonly number[];
      readonly diagonals?: readonly number[];
      readonly why?: Reason;
    }
  | { readonly type: 'zone'; readonly sites: readonly LotSite[]; readonly zone: Zone; readonly why?: Reason }
  | {
      readonly type: 'rezone';
      readonly lots: readonly number[];
      readonly zone: Exclude<Zone, 'service'>;
      readonly why?: Reason;
    }
  | { readonly type: 'demolish'; readonly cells: readonly number[] }
  | { readonly type: 'placeService'; readonly site: LotSite; readonly service: Service }
  | {
      readonly type: 'cancelBuild';
      readonly roads: readonly number[];
      readonly diagonals?: readonly number[];
      readonly lots: readonly number[];
    }
  | { readonly type: 'setAutoMayor'; readonly enabled: boolean }
  | { readonly type: 'invite' }
  | { readonly type: 'setTax'; readonly rate: number }
  | { readonly type: 'setCare'; readonly percent: number }
  | { readonly type: 'setRationing'; readonly level: 0 | 1 | 2 }
  | { readonly type: 'weatherproof' }
  | { readonly type: 'takeLoan'; readonly amount: number }
  | { readonly type: 'repayLoan'; readonly loan: number }
  | { readonly type: 'setWeather'; readonly kind: WeatherKind }
  | { readonly type: 'buildService'; readonly lot: number; readonly service: Service; readonly why?: Reason }
  | { readonly type: 'startDisaster'; readonly kind: DisasterKind }
  | { readonly type: 'setDisasters'; readonly enabled: boolean };

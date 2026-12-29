export type Zone = 'residential' | 'commercial' | 'industrial' | 'park';
export type LotStatus = 'empty' | 'building' | 'active' | 'ruined';
/** Which side of the lot meets the road. */
export type Facing = 'north' | 'south';
export type Cause = 'fire' | 'tornado' | 'flood';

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
  readonly progress: number;
  /** The day the current status began. */
  readonly since: number;
  readonly cause?: Cause;
}

export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'storm' | 'snow' | 'tornado' | 'flood';

export interface Funnel {
  readonly x: number;
  readonly z: number;
  readonly heading: number;
}

export interface Weather {
  readonly kind: WeatherKind;
  readonly since: number;
  readonly until: number;
  /** River level, from 0 (normal) to 1 (full flood). */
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
}

export interface CityState {
  readonly version: 1;
  readonly seed: number;
  readonly day: number;
  readonly funds: number;
  readonly autoMayor: boolean;
  readonly roads: readonly number[];
  readonly lots: readonly Lot[];
  readonly population: number;
  readonly jobs: { readonly commercial: number; readonly industrial: number };
  readonly demand: Demand;
  readonly weather: Weather;
  readonly news: readonly NewsItem[];
}

/** Everything that changes the city goes through a command, whoever sends it. */
export type Command =
  | { readonly type: 'buildRoad'; readonly cells: readonly number[] }
  | { readonly type: 'zone'; readonly sites: readonly LotSite[]; readonly zone: Zone }
  | { readonly type: 'bulldoze'; readonly lot: number }
  | { readonly type: 'setAutoMayor'; readonly enabled: boolean }
  | { readonly type: 'setWeather'; readonly kind: WeatherKind };

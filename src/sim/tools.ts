import { attempt } from './commands.ts';
import { COST } from './economy.ts';
import { areaBetween, cellsIn, cellsOf, diagonalPath, faceRoad, roadPath, sitesIn } from './lots.ts';
import { COVERS, peopleHelped } from './needs.ts';
import { SERVICE_NAMES } from './response.ts';
import type { Terrain } from './terrain.ts';
import type { CityState, Command, Service, Zone } from './types.ts';

export type Tool =
  | { readonly kind: 'road' }
  | { readonly kind: 'diagonal' }
  | { readonly kind: 'zone'; readonly zone: Exclude<Zone, 'service'> }
  | { readonly kind: 'service'; readonly service: Service }
  | { readonly kind: 'demolish' };

export interface Spot {
  readonly x: number;
  readonly z: number;
}

/** What letting go of the mouse would do. */
export interface Proposal {
  readonly command?: Command;
  /** The cells to highlight. */
  readonly cells: readonly number[];
  readonly cost: number;
  readonly summary: string;
  readonly problem?: string;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

const draft = (
  state: CityState,
  terrain: Terrain,
  tool: Tool,
  from: Spot,
  to: Spot,
): { readonly command?: Command; readonly cells: readonly number[]; readonly summary: string } => {
  const roads = new Set(state.roads);
  switch (tool.kind) {
    case 'road': {
      const cells = roadPath(from, to);
      return {
        command: { type: 'buildRoad', cells },
        cells,
        summary: count(cells.filter((cell) => !roads.has(cell)).length, 'road tile'),
      };
    }
    case 'diagonal': {
      const { cells, diagonals } = diagonalPath(from, to);
      return {
        command: { type: 'buildRoad', cells, diagonals },
        cells,
        summary: count(cells.filter((cell) => !roads.has(cell)).length, 'road tile'),
      };
    }
    case 'zone': {
      // A click zones one plot, so give it room for a two by two lot.
      const click = from.x === to.x && from.z === to.z;
      const near = click ? nearestSite(state, terrain, from) : undefined;
      const sites = click ? (near ? [near] : []) : sitesIn(terrain, roads, state.lots, areaBetween(from, to));
      if (sites.length === 0) return { cells: cellsIn(areaBetween(from, to)), summary: 'No plots' };
      const summary = count(sites.length, 'plot');
      return { command: { type: 'zone', zone: tool.zone, sites }, cells: sites.flatMap(cellsOf), summary };
    }
    case 'service': {
      const site = nearestSite(state, terrain, to);
      const cells = site ? cellsOf(site) : cellsOf(to);
      const command: Command | undefined = site && { type: 'placeService', site, service: tool.service };
      const cover = COVERS.find((c) => c === tool.service);
      const gain = site && cover ? peopleHelped(state.lots, cover, site) : undefined;
      const reach = gain === undefined ? '' : ` for ${gain.toLocaleString('en-GB')} more residents`;
      return { ...(command ? { command } : {}), cells, summary: `${SERVICE_NAMES[tool.service]}${reach}` };
    }
    case 'demolish': {
      const area = cellsIn(areaBetween(from, to));
      const inside = new Set(area);
      const lots = state.lots.filter((lot) => cellsOf(lot).some((cell) => inside.has(cell)));
      const tiles = area.filter((cell) => roads.has(cell));
      return {
        command: { type: 'demolish', cells: area },
        cells: [...new Set([...area, ...lots.flatMap(cellsOf)])],
        summary: `${count(lots.length, 'plot')}, ${count(tiles.length, 'road tile')}`,
      };
    }
  }
};

/** The free roadside lot under a spot, trying all four ways to cover it. */
const nearestSite = (state: CityState, terrain: Terrain, { x, z }: Spot) => {
  const roads = new Set(state.roads);
  return [0, 1]
    .flatMap((dx) => [0, 1].map((dz) => faceRoad(roads, x - dx, z - dz)))
    .filter((site) => site !== undefined)
    .find((site) => {
      const outcome = attempt({ ...state, funds: COST.lot }, terrain, {
        type: 'zone',
        zone: 'park',
        sites: [site],
      });
      return 'state' in outcome;
    });
};

/** Turns a drag with a tool into a command, with its cost or what is wrong with it. */
export const propose = (state: CityState, terrain: Terrain, tool: Tool, from: Spot, to: Spot): Proposal => {
  const { command, cells, summary } = draft(state, terrain, tool, from, to);
  if (!command) return { cells, cost: 0, summary, problem: 'Choose free, flat land beside a road' };
  const outcome = attempt(state, terrain, command);
  return 'problem' in outcome
    ? { cells, summary, cost: outcome.cost, problem: outcome.problem }
    : { command, cells, summary, cost: outcome.cost };
};

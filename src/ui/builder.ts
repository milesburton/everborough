import type { Terrain } from '../sim/terrain.ts';
import { type Proposal, propose, type Spot, type Tool } from '../sim/tools.ts';
import type { CityState, Command } from '../sim/types.ts';
import type { createView } from '../view/scene.ts';

const REFUSED = 0xd8432f;
const COLOURS = {
  road: 0xffffff,
  diagonal: 0xffffff,
  residential: 0x4fa14a,
  commercial: 0x2f7fc6,
  industrial: 0xe0a02a,
  park: 0x8fd14f,
  service: 0xffd23d,
  demolish: 0xf0862e,
} as const;

const colourOf = (tool: Tool): number => COLOURS[tool.kind === 'zone' ? tool.zone : tool.kind];

interface Work {
  readonly roads: readonly number[];
  readonly diagonals: readonly number[];
  readonly lots: readonly number[];
}

interface BuilderOptions {
  readonly canvas: HTMLElement;
  readonly view: Awaited<ReturnType<typeof createView>>;
  readonly terrain: Terrain;
  readonly state: () => CityState;
  readonly send: (command: Command) => boolean;
  readonly say: (text: string, isProblem: boolean) => void;
  readonly toolChanged: (tool: Tool | undefined) => void;
  readonly undoChanged: (available: boolean) => void;
}

/** Turns pointer drags into building commands, with a preview before anything is spent. */
export const createBuilder = (options: BuilderOptions) => {
  const { canvas, view, terrain, state, send, say } = options;
  let tool: Tool | undefined;
  let from: Spot | undefined;
  let at: Spot | undefined;
  let history: readonly Work[] = [];

  const describe = ({ summary, cost, problem }: Proposal): string =>
    problem ? `${summary}: ${problem.toLowerCase()}` : `${summary}, £${cost.toLocaleString('en-GB')}`;

  const refresh = (): Proposal | undefined => {
    if (!tool || !at) {
      view.overlay.show([], 0);
      return undefined;
    }
    const proposal = propose(state(), terrain, tool, from ?? at, at);
    view.overlay.show(proposal.cells, proposal.problem ? REFUSED : colourOf(tool));
    say(describe(proposal), Boolean(proposal.problem));
    return proposal;
  };

  const remember = (before: CityState, after: CityState): void => {
    const oldRoads = new Set(before.roads);
    const oldDiagonals = new Set(before.diagonals);
    const oldLots = new Set(before.lots.map((lot) => lot.id));
    const work = {
      roads: after.roads.filter((cell) => !oldRoads.has(cell)),
      diagonals: (after.diagonals ?? []).filter((one) => !oldDiagonals.has(one)),
      lots: after.lots.map((lot) => lot.id).filter((id) => !oldLots.has(id)),
    };
    if (work.roads.length + work.diagonals.length + work.lots.length > 0)
      history = [...history, work].slice(-20);
    options.undoChanged(history.length > 0);
  };

  const use = (next: Tool | undefined): void => {
    tool = next;
    from = undefined;
    at = undefined;
    view.setBuilding(Boolean(next));
    canvas.classList.toggle('building', Boolean(next));
    options.toolChanged(next);
  };

  const undo = (): void => {
    const last = history.at(-1);
    if (!last) return;
    const done = send({ type: 'cancelBuild', ...last });
    history = history.slice(0, -1);
    options.undoChanged(history.length > 0);
    say(done ? 'Undone and refunded' : 'Too late to undo that', !done);
  };

  canvas.addEventListener('pointerdown', (event) => {
    if (!tool || event.button !== 0 || !event.isPrimary) return;
    from = view.pick(event.clientX, event.clientY);
    at = from;
    refresh();
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!tool || !event.isPrimary) return;
    const spot = view.pick(event.clientX, event.clientY);
    if (spot?.x === at?.x && spot?.z === at?.z) return;
    at = spot;
    refresh();
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!tool || event.button !== 0 || !from) return;
    at = view.pick(event.clientX, event.clientY) ?? at;
    const proposal = refresh();
    from = undefined;
    if (!proposal?.command) return;
    const before = state();
    if (!send(proposal.command)) return;
    remember(before, state());
    const shown = describe(proposal);
    refresh();
    say(`Done: ${shown}`, false);
  });
  // A second finger means the player wants to move the camera, not build.
  canvas.addEventListener('pointerdown', (event) => {
    if (event.isPrimary) return;
    from = undefined;
    refresh();
  });
  const drop = (): void => {
    from = undefined;
    refresh();
  };
  canvas.addEventListener('pointercancel', drop);
  window.addEventListener('blur', drop);

  return { use, undo, current: () => tool };
};

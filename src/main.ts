import './style.css';
import { GRID } from './config.ts';
import { advance, createCity, createTown, createWorld, tick } from './sim/city.ts';
import { applyCommand } from './sim/commands.ts';
import { isEnding, isWilderness } from './sim/eras.ts';
import { openGoals } from './sim/goals.ts';
import { newSeed, TEST_SEED } from './sim/landscape.ts';
import { needsOf, needText, surveyDistricts } from './sim/needs.ts';
import type { CityState, Command } from './sim/types.ts';
import { createSaves, MAX_CITIES } from './storage.ts';
import { createBuilder } from './ui/builder.ts';
import { describeLot } from './ui/describe.ts';
import { createHud, type Start } from './ui/hud.ts';
import { type LayerId, readLayer } from './ui/layers.ts';
import { createToolbar } from './ui/toolbar.ts';
import { createView } from './view/scene.ts';

const DAYS_PER_SECOND = 2;
const DAY_NIGHT_SECONDS = 260;
const FOUNDING_DAYS = 560;

const saves = createSaves(() => localStorage);
saves.migrate();

const parameters = new URLSearchParams(location.search);
const wantedSeed = Number.parseInt(parameters.get('seed') ?? '', 10);
const seed = Number.isFinite(wantedSeed) ? wantedSeed : (saves.list()[0]?.seed ?? newSeed(Math.random()));
const saved = saves.load(seed);
const world = createWorld(seed);

const firstVisit = !Number.isFinite(wantedSeed) && saves.list().length === 0;
const fresh = (): CityState =>
  parameters.get('start') === 'build'
    ? createTown(seed, world)
    : advance(createCity(seed), world, FOUNDING_DAYS);

let state: CityState = saved?.state ?? fresh();
let speed = saved?.session?.speed ?? 1;
let hour = saved?.session?.hour ?? 10;
let alwaysDay = saved?.session?.alwaysDay ?? false;
let selected: number | undefined;

/** Applies a command. Returns whether it changed anything. */
const send = (command: Command): boolean => {
  const before = state;
  state = applyCommand(state, world.terrain, command);
  return state !== before;
};
/** Whether a first-time visitor has picked how to start. */
let chosen = false;
let leaving = false;
const save = (): void => {
  // Until a first-time visitor picks a start, the city behind the dialog is only a backdrop.
  if (leaving || (firstVisit && !chosen)) return;
  const camera = view
    ? { position: view.camera.position.toArray(), target: view.controls.target.toArray() }
    : saved?.session?.camera;
  const ok = saves.save(state, { hour, speed, alwaysDay, ...(camera ? { camera } : {}) });
  hud.showSaves(saves.list(), seed, ok, MAX_CITIES);
};
const setSpeed = (value: number): void => {
  speed = value;
  hud.showSpeed(value);
};
/** Opens another city, keeping any other settings in the address. */
const open = (next: number, start?: Start): void => {
  save();
  leaving = true;
  // The test map always starts afresh. Any other new city has a seed of its own.
  if (start && next === TEST_SEED) saves.forget(next);
  parameters.set('seed', String(next));
  parameters.delete('start');
  if (start) parameters.set('start', start);
  location.assign(`${location.pathname}?${parameters}`);
};

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const hud = createHud({
  setSpeed,
  setWeather: (kind) => send({ type: 'setWeather', kind }),
  setAlwaysDay: (on) => {
    alwaysDay = on;
  },
  startDisaster: (kind) => send({ type: 'startDisaster', kind }),
  setDisasters: (enabled) => send({ type: 'setDisasters', enabled }),
  newCity: (start, testMap) => {
    if (firstVisit && start === 'watch' && !chosen && !testMap) {
      chosen = true;
      save();
    } else open(testMap ? TEST_SEED : newSeed(Math.random()), start);
  },
  setAutoMayor: (enabled) => send({ type: 'setAutoMayor', enabled }),
  undo: () => builder?.undo(),
  setTax: (rate) => send({ type: 'setTax', rate }),
  setCare: (percent) => send({ type: 'setCare', percent }),
  takeLoan: (amount) => send({ type: 'takeLoan', amount }),
  setRationing: (level) => send({ type: 'setRationing', level }),
  weatherproof: () => send({ type: 'weatherproof' }),
  invite: () => send({ type: 'invite' }),
  repayLoan: (loan) => send({ type: 'repayLoan', loan }),
  building: (on) => {
    if (!on) builder?.use(undefined);
  },
  openCity: (next) => open(next),
  goTo: (x, z) => {
    const { disaster, weather } = state;
    const high =
      disaster?.kind === 'saucer' ||
      disaster?.kind === 'meteor' ||
      disaster?.kind === 'wildfire' ||
      weather.funnel !== undefined;
    view?.goTo(x, z, high);
  },
  zoom: (factor) => view?.zoom(factor),
  showLayer: (id) => showLayer(id),
});

let layer: LayerId | undefined;
let lastLayer: LayerId = 'power';
/** When the overlay should next be worked out. */
let layerDue = 0;
let layerFor: CityState | undefined;
const showLayer = (id: LayerId | undefined): void => {
  layer = id;
  if (id) lastLayer = id;
  layerDue = 0;
  layerFor = undefined;
  if (id) return;
  view?.paint([], undefined);
  hud.showLegend(undefined);
};
/** Keeps the overlay up to date. The slower it is to work out, the less often that happens. */
const refreshLayer = (now: number): void => {
  if (layer && isWilderness(state)) showLayer(undefined);
  if (!layer || now < layerDue || layerFor === state) return;
  const began = performance.now();
  const reading = readLayer(state, layer);
  view?.paint(
    state.lots,
    reading.marks.map((mark) => (mark === undefined ? undefined : reading.keys[mark]?.colour)),
  );
  hud.showLegend(layer, reading);
  layerFor = state;
  layerDue = now + Math.max(700, (performance.now() - began) * 60);
};
setInterval(save, 10_000);
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save();
});

let view: Awaited<ReturnType<typeof createView>> | undefined;
let builder: ReturnType<typeof createBuilder> | undefined;

const start = async (): Promise<void> => {
  const scene = await createView(canvas, world, hud.progress);
  view = scene;
  const camera = saved?.session?.camera;
  if (camera) scene.restore(camera.position, camera.target);
  if (!saved && !state.autoMayor) scene.goTo(GRID / 2, GRID / 2);
  setSpeed(speed);
  hud.showAlwaysDay(alwaysDay);
  save();

  const toolbar = createToolbar(document.getElementById('tools') as HTMLElement, (tool) =>
    builder?.use(tool),
  );
  builder = createBuilder({
    canvas,
    view: scene,
    terrain: world.terrain,
    state: () => state,
    send,
    say: hud.showHint,
    toolChanged: (tool) => {
      const help = toolbar.show(tool);
      hud.showHint(tool ? help : '');
      selected = undefined;
    },
    undoChanged: hud.setUndo,
  });
  const { setProgress } = toolbar;
  toolbar.show(undefined);
  hud.showBuild(!state.autoMayor);

  let pressed = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', ({ clientX, clientY }) => {
    pressed = { x: clientX, y: clientY };
  });
  canvas.addEventListener('pointerup', ({ clientX, clientY, button }) => {
    if (button !== 0 || builder?.current() || Math.hypot(clientX - pressed.x, clientY - pressed.y) > 5)
      return;
    const lot = scene.pickLot(clientX, clientY, state.lots);
    // Tapping the same building again closes its card.
    selected = lot && lot.id !== selected ? lot.id : undefined;
  });
  let pointer: { readonly x: number; readonly y: number } | undefined;
  canvas.addEventListener('pointermove', ({ clientX, clientY, pointerType, buttons }) => {
    pointer = pointerType === 'mouse' && buttons === 0 ? { x: clientX, y: clientY } : undefined;
  });
  canvas.addEventListener('pointerleave', () => {
    pointer = undefined;
  });

  /** Shows the building under the mouse, or the one last clicked. */
  const inspect = (): void => {
    if (builder?.current()) {
      hud.showLot(undefined);
      return;
    }
    const hovered = pointer && scene.pickLot(pointer.x, pointer.y, state.lots);
    const lot = hovered ?? state.lots.find((candidate) => candidate.id === selected);
    hud.showLot(lot && describeLot(state, lot), hovered ? pointer : undefined);
  };
  const reportNeeds = (): void => {
    const needs = needsOf(surveyDistricts(state)).slice(0, 5);
    hud.updateReport(
      state,
      needs.map((need) => ({ text: needText(state.seed, need), x: need.x, z: need.z })),
      state.news
        .filter((item) => item.plan)
        .slice(0, 6)
        .map((item) => ({ text: item.text, x: item.x ?? GRID / 2, z: item.z ?? GRID / 2 })),
    );
  };

  window.addEventListener('keydown', (event) => {
    const field = event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement;
    if (field || document.querySelector('dialog[open]')) return;
    if ((event.ctrlKey || event.metaKey) && event.code === 'KeyZ') {
      event.preventDefault();
      builder?.undo();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Escape') builder?.use(undefined);
    if (event.code === 'KeyM' && !isWilderness(state)) showLayer(layer ? undefined : lastLayer);
    const shortcut = toolbar.forKey(event.key, builder?.current());
    if (shortcut) {
      hud.showBuild(true);
      builder?.use(shortcut.tool);
    }
    if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) setSpeed(speed === 0 ? 1 : 0);
  });

  let last = performance.now();
  let owed = 0;
  let inspected = 0;
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    owed += dt * speed * DAYS_PER_SECOND;
    for (; owed >= 1; owed -= 1) state = tick(state, world);
    if (speed > 0) hour = (hour + (dt * 24) / DAY_NIGHT_SECONDS) % 24;
    scene.render(state, alwaysDay ? 11 : hour, dt, speed > 0, owed);
    hud.update(state, alwaysDay ? 11 : hour);
    // Working out stats for every frame would be wasteful, and nobody reads that fast.
    if (now - inspected > 120) {
      inspected = now;
      inspect();
      if (hud.isReportOpen()) reportNeeds();
      hud.showGoals(
        (isEnding(state) ? [] : openGoals(state)).map((goal) => ({
          title: goal.title,
          reward: goal.reward,
          progress: goal.progress(state),
        })),
      );
      refreshLayer(now);
      setProgress(state);
      hud.updateFinances(state);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  hud.ready();
  if (firstVisit) hud.askStart(true);
  if (parameters.has('debug')) {
    Object.assign(window, {
      city: {
        get state() {
          return state;
        },
        send,
        skip: (days: number) => {
          state = advance(state, world, days);
        },
        setHour: (value: number) => {
          hour = value;
        },
        setSpeed,
        view: scene,
      },
    });
  }
};

start().catch((error: unknown) => {
  console.error(error);
  hud.fail('This browser could not start the 3D view. Check that WebGL 2 is turned on.');
});

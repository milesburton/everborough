import './style.css';
import { advance, createCity, createWorld, tick } from './sim/city.ts';
import { applyCommand } from './sim/commands.ts';
import type { CityState, Command } from './sim/types.ts';
import { createSaves, MAX_CITIES } from './storage.ts';
import { createHud } from './ui/hud.ts';
import { createView } from './view/scene.ts';

const DAYS_PER_SECOND = 2;
const DAY_NIGHT_SECONDS = 260;
const FOUNDING_DAYS = 560;

const saves = createSaves(() => localStorage);
saves.migrate();

const parameters = new URLSearchParams(location.search);
const wantedSeed = Number.parseInt(parameters.get('seed') ?? '', 10);
const seed = Number.isFinite(wantedSeed)
  ? wantedSeed
  : (saves.list()[0]?.seed ?? Math.floor(Math.random() * 1e6));
const saved = saves.load(seed);
const world = createWorld(seed);

let state: CityState = saved?.state ?? advance(createCity(seed), world, FOUNDING_DAYS);
let speed = saved?.session?.speed ?? 1;
let hour = saved?.session?.hour ?? 10;
let alwaysDay = saved?.session?.alwaysDay ?? false;
let selected: number | undefined;

const send = (command: Command): void => {
  state = applyCommand(state, world.terrain, command);
};
const save = (): void => {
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
const open = (next: number): void => {
  save();
  parameters.set('seed', String(next));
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
  newCity: () => open(Math.floor(Math.random() * 1e6)),
  openCity: open,
  goTo: (x, z) => {
    const { disaster, weather } = state;
    const high = disaster?.kind === 'saucer' || disaster?.kind === 'meteor' || weather.funnel !== undefined;
    view?.goTo(x, z, high);
  },
  zoom: (factor) => view?.zoom(factor),
});
setInterval(save, 10_000);
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) save();
});

let view: Awaited<ReturnType<typeof createView>> | undefined;

const start = async (): Promise<void> => {
  const scene = await createView(canvas, world, hud.progress);
  view = scene;
  const camera = saved?.session?.camera;
  if (camera) {
    scene.camera.position.fromArray([...camera.position]);
    scene.controls.target.fromArray([...camera.target]);
  }
  setSpeed(speed);
  hud.showAlwaysDay(alwaysDay);
  save();

  let pressed = { x: 0, y: 0 };
  canvas.addEventListener('pointerdown', ({ clientX, clientY }) => {
    pressed = { x: clientX, y: clientY };
  });
  canvas.addEventListener('pointerup', ({ clientX, clientY, button }) => {
    if (button !== 0 || Math.hypot(clientX - pressed.x, clientY - pressed.y) > 5) return;
    const spot = scene.pick(clientX, clientY);
    selected = state.lots.find(
      (lot) => spot && spot.x >= lot.x && spot.x < lot.x + 2 && spot.z >= lot.z && spot.z < lot.z + 2,
    )?.id;
  });
  window.addEventListener('keydown', (event) => {
    if (event.code === 'Space' && !(event.target instanceof HTMLButtonElement)) setSpeed(speed === 0 ? 1 : 0);
  });

  let last = performance.now();
  let owed = 0;
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    owed += dt * speed * DAYS_PER_SECOND;
    for (; owed >= 1; owed -= 1) state = tick(state, world);
    if (speed > 0) hour = (hour + (dt * 24) / DAY_NIGHT_SECONDS) % 24;
    scene.render(state, alwaysDay ? 11 : hour, dt, speed > 0, owed);
    hud.update(state, alwaysDay ? 11 : hour);
    hud.showLot(state.lots.find((lot) => lot.id === selected));
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  hud.ready();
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

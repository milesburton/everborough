import './style.css';
import { SAVE_KEY } from './config.ts';
import { advance, createCity, createWorld, tick } from './sim/city.ts';
import { applyCommand } from './sim/commands.ts';
import { deserialise, serialise } from './sim/save.ts';
import type { CityState, Command } from './sim/types.ts';
import { createHud } from './ui/hud.ts';
import { createView } from './view/scene.ts';

const DAYS_PER_SECOND = 2;
const DAY_NIGHT_SECONDS = 260;
const FOUNDING_DAYS = 560;

const storage = {
  read: (): string | null => {
    try {
      return localStorage.getItem(SAVE_KEY);
    } catch {
      return null;
    }
  },
  write: (text: string): void => {
    try {
      localStorage.setItem(SAVE_KEY, text);
    } catch {
      // The city still runs without a save, for example in private browsing.
    }
  },
};

const parameters = new URLSearchParams(location.search);
const wantedSeed = Number.parseInt(parameters.get('seed') ?? '', 10);
const saved = deserialise(storage.read());
const seed = Number.isFinite(wantedSeed) ? wantedSeed : (saved?.seed ?? Math.floor(Math.random() * 1e6));
const world = createWorld(seed);

let state: CityState = saved?.seed === seed ? saved : advance(createCity(seed), world, FOUNDING_DAYS);
let speed = 1;
let hour = 10;
let alwaysDay = false;
let selected: number | undefined;

const send = (command: Command): void => {
  state = applyCommand(state, world.terrain, command);
};
const save = (): void => storage.write(serialise(state));
const setSpeed = (value: number): void => {
  speed = value;
  hud.showSpeed(value);
};

const canvas = document.querySelector('canvas') as HTMLCanvasElement;
const hud = createHud({
  setSpeed,
  setWeather: (kind) => send({ type: 'setWeather', kind }),
  setAlwaysDay: (on) => {
    alwaysDay = on;
  },
  newCity: () => {
    window.removeEventListener('pagehide', save);
    clearInterval(autosave);
    storage.write('');
    location.assign(`${location.pathname}?seed=${Math.floor(Math.random() * 1e6)}`);
  },
  zoom: (factor) => view?.zoom(factor),
});
const autosave = setInterval(save, 15_000);
window.addEventListener('pagehide', save);

let view: Awaited<ReturnType<typeof createView>> | undefined;

const start = async (): Promise<void> => {
  const scene = await createView(canvas, world, hud.progress);
  view = scene;
  setSpeed(1);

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
    scene.render(state, alwaysDay ? 11 : hour, dt, speed > 0);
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

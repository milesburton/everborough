import {
  Box3,
  NeutralToneMapping,
  PCFShadowMap,
  Plane,
  Ray,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { World } from '../sim/city.ts';
import { isEnding } from '../sim/eras.ts';
import type { CityState, Lot } from '../sim/types.ts';
import { coldness, dryness, heatOf } from '../sim/weather.ts';
import { loadModels } from './assets.ts';
import { createBend, installBend } from './bend.ts';
import { createCamera } from './camera.ts';
import { createCityView, heightOf } from './city.ts';
import { createEffects } from './effects.ts';
import { createFaultView } from './fault.ts';
import { createGround } from './ground.ts';
import { createAtmosphere } from './materials.ts';
import { createOverlay } from './overlay.ts';
import { createPlan } from './plan.ts';
import { createResponse } from './response.ts';
import { createSky } from './sky.ts';
import { createStreets } from './streets.ts';
import { createTraffic } from './traffic.ts';

const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

/** The 3D view. It reads city states and never changes them. */
export const createView = async (
  canvas: HTMLCanvasElement,
  world: World,
  onProgress: (done: number) => void,
) => {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = NeutralToneMapping;
  renderer.toneMappingExposure = 0.9;

  const scene = new Scene();
  const bend = createBend(world.terrain.seed);
  installBend(bend);
  const atmosphere = createAtmosphere();
  const models = await loadModels(atmosphere, onProgress);
  const ground = createGround(world.terrain.seed, atmosphere);
  const city = createCityView(models, world.terrain, ground);
  const traffic = createTraffic(models, world.terrain);
  const streets = createStreets(models, world.terrain);
  const effects = createEffects(atmosphere);
  const response = createResponse(models, world.terrain, atmosphere, effects.dot);
  const sky = createSky(scene, atmosphere);
  const view = createCamera(canvas, bend);
  const overlay = createOverlay();
  const plan = createPlan(atmosphere);
  const faults = createFaultView(world.terrain.seed);
  scene.add(
    ground.group,
    city.group,
    traffic.group,
    streets.group,
    effects.group,
    response.group,
    faults.group,
    overlay.group,
  );

  const resize = (): void => {
    const { clientWidth, clientHeight } = canvas;
    renderer.setSize(clientWidth, clientHeight, false);
    view.camera.aspect = clientWidth / Math.max(1, clientHeight);
    view.camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  /** Steps the quality down when frames stay slow: sharpness first, then shadows. */
  const pace = { slow: 0, step: 0 };
  const keepPace = (dt: number): void => {
    pace.slow = dt > 0.03 ? pace.slow + dt : Math.max(0, pace.slow - dt * 2);
    if (pace.slow < 3 || pace.step >= 2 || document.hidden) return;
    pace.slow = 0;
    pace.step += 1;
    if (pace.step === 1) renderer.setPixelRatio(Math.min(1, window.devicePixelRatio) * 0.8);
    else sky.setShadows(false);
    resize();
  };

  const render = (state: CityState, hour: number, dt: number, moving: boolean, ahead: number): void => {
    keepPace(dt);
    atmosphere.uTime.value += dt;
    view.update(dt);
    const distance = view.camera.position.distanceTo(view.controls.target);
    atmosphere.uCentre.value.copy(view.controls.target);
    city.update(state);
    streets.update(state);
    traffic.update(state, moving ? dt : 0);
    const pixels = renderer.domElement.height * 1.45;
    const flash = effects.update(state, dt, { distance, pixels });
    const shaking = response.update(state, dt, ahead, pixels, calm.matches);
    const shake = calm.matches ? 0 : shaking;
    atmosphere.uShake.value = shake;
    atmosphere.uPower.value = isEnding(state)
      ? Math.min(1, (state.population / Math.max(1, state.peak)) * 1.6)
      : 1;
    faults.update(state, ahead);
    const smoke = Math.min(1, state.blazes.length / 20);
    plan.update(dt, calm.matches);
    // Overlays are read by daylight in clear air, whatever it is like outside.
    const isPlan = plan.isOn();
    const weather = isPlan ? { ...state.weather, kind: 'clear' as const } : state.weather;
    sky.update(
      isPlan ? 11 : hour,
      weather,
      view.controls.target,
      distance,
      dt,
      calm.matches || isPlan ? 0 : flash,
      isPlan ? 0 : smoke,
      {
        cold: coldness(state),
        dry: Math.min(1, heatOf(state) * 0.4 + dryness(state)),
      },
    );
    // The shake moves only this frame, so it never drifts the camera.
    const still = view.camera.position.clone();
    const wobble = shake * Math.min(0.5, distance * 0.012);
    const time = atmosphere.uTime.value;
    view.camera.position.x += Math.sin(time * 41) * wobble;
    view.camera.position.y += Math.sin(time * 53) * wobble * 0.6;
    renderer.render(scene, view.camera);
    view.camera.position.copy(still);
  };

  const raycaster = new Raycaster();
  const floor = new Plane(new Vector3(0, 1, 0), 0);
  const aim = (clientX: number, clientY: number): void => {
    const bounds = canvas.getBoundingClientRect();
    const pointer = new Vector2(
      ((clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((clientY - bounds.top) / bounds.height) * 2,
    );
    // The camera may have moved since the last frame was drawn.
    view.camera.updateMatrixWorld();
    raycaster.setFromCamera(pointer, view.camera);
  };
  /** The grid position under a point on the page. */
  const pick = (clientX: number, clientY: number): { readonly x: number; readonly z: number } | undefined => {
    aim(clientX, clientY);
    const hit = raycaster.ray.intersectPlane(floor, new Vector3());
    if (!hit) return undefined;
    const [x, z] = bend.from(hit.x, hit.z);
    return { x: Math.floor(x), z: Math.floor(z) };
  };

  const box = new Box3();
  const corner = new Vector3();
  const straightened = new Ray();
  /** The ray as it passes a plot on the square map. Distances along it stay the same. */
  const straighten = ({ origin, direction }: Ray, lot: Lot): Ray => {
    const [x, z] = [lot.x + 1, lot.z + 1];
    const [atX, atZ] = bend.to(x, z);
    const [east, south] = [bend.to(x + 1, z), bend.to(x, z + 1)];
    const [a, b, c, d] = [east[0] - atX, south[0] - atX, east[1] - atZ, south[1] - atZ];
    const size = a * d - b * c;
    const undo = (u: number, v: number) => [(d * u - b * v) / size, (a * v - c * u) / size] as const;
    const [ox, oz] = undo(origin.x - atX, origin.z - atZ);
    const [dx, dz] = undo(direction.x, direction.z);
    straightened.origin.set(x + ox, origin.y, z + oz);
    straightened.direction.set(dx, direction.y, dz);
    return straightened;
  };
  const heights = new WeakMap<Lot, number>();
  /** The nearest building under a point on the page, or the plot if it is bare. */
  const pickLot = (clientX: number, clientY: number, lots: readonly Lot[]): Lot | undefined => {
    aim(clientX, clientY);
    const { ray } = raycaster;
    return lots.reduce<{ readonly lot: Lot; readonly gap: number } | undefined>((nearest, lot) => {
      const height = heights.get(lot) ?? heightOf(models, lot);
      heights.set(lot, height);
      box.min.set(lot.x + 0.08, 0, lot.z + 0.08);
      box.max.set(lot.x + 1.92, height, lot.z + 1.92);
      const local = straighten(ray, lot);
      const hit = local.intersectBox(box, corner);
      const gap = hit ? hit.distanceTo(local.origin) / local.direction.length() : Number.POSITIVE_INFINITY;
      return gap < (nearest?.gap ?? Number.POSITIVE_INFINITY) ? { lot, gap } : nearest;
    }, undefined)?.lot;
  };

  /** Moves the camera over a spot, keeping the angle. */
  const goTo = (x: number, z: number, high = false): void => {
    const offset = view.camera.position.clone().sub(view.controls.target);
    if (high) offset.setY(Math.hypot(offset.x, offset.z) * 0.32);
    offset.setLength(high ? 44 : Math.min(offset.length(), 26));
    const [toX, toZ] = bend.to(x, z);
    view.controls.target.set(toX, 0, toZ);
    view.camera.position.copy(view.controls.target).add(offset);
    view.controls.update();
  };

  /** Puts the camera back exactly where it was. */
  const restore = (position: readonly number[], target: readonly number[]): void => {
    view.camera.position.fromArray([...position]);
    view.controls.target.fromArray([...target]);
    view.controls.update();
  };

  const setBuilding = (on: boolean): void => {
    view.setBuilding(on);
    overlay.setActive(on);
  };

  return {
    render,
    overlay,
    paint: plan.paint,
    setBuilding,
    goTo,
    restore,
    bend,
    pick,
    pickLot,
    zoom: view.zoom,
    camera: view.camera,
    controls: view.controls,
    info: renderer.info,
  };
};

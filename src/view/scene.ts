import {
  NeutralToneMapping,
  PCFShadowMap,
  Plane,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { World } from '../sim/city.ts';
import type { CityState } from '../sim/types.ts';
import { loadModels } from './assets.ts';
import { createCamera } from './camera.ts';
import { createCityView } from './city.ts';
import { createEffects } from './effects.ts';
import { createGround } from './ground.ts';
import { createAtmosphere } from './materials.ts';
import { createSky } from './sky.ts';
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
  const atmosphere = createAtmosphere();
  const models = await loadModels(atmosphere, onProgress);
  const ground = createGround(world.terrain.seed, atmosphere);
  const city = createCityView(models, world.terrain, ground);
  const traffic = createTraffic(models, world.terrain);
  const effects = createEffects(atmosphere);
  const sky = createSky(scene, atmosphere);
  const view = createCamera(canvas);
  scene.add(ground.group, city.group, traffic.group, effects.group);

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

  const render = (state: CityState, hour: number, dt: number, moving: boolean): void => {
    keepPace(dt);
    atmosphere.uTime.value += dt;
    view.update(dt);
    const distance = view.camera.position.distanceTo(view.controls.target);
    atmosphere.uCentre.value.copy(view.controls.target);
    city.update(state);
    traffic.update(state, moving ? dt : 0);
    const pixels = renderer.domElement.height * 1.45;
    const flash = effects.update(state, dt, { distance, pixels });
    sky.update(hour, state.weather, view.controls.target, distance, dt, calm.matches ? 0 : flash);
    renderer.render(scene, view.camera);
  };

  const raycaster = new Raycaster();
  const floor = new Plane(new Vector3(0, 1, 0), 0);
  /** The grid position under a point on the page. */
  const pick = (clientX: number, clientY: number): { readonly x: number; readonly z: number } | undefined => {
    const box = canvas.getBoundingClientRect();
    const pointer = new Vector2(
      ((clientX - box.left) / box.width) * 2 - 1,
      1 - ((clientY - box.top) / box.height) * 2,
    );
    raycaster.setFromCamera(pointer, view.camera);
    const hit = raycaster.ray.intersectPlane(floor, new Vector3());
    return hit ? { x: Math.floor(hit.x), z: Math.floor(hit.z) } : undefined;
  };

  return { render, pick, zoom: view.zoom, camera: view.camera, controls: view.controls, info: renderer.info };
};

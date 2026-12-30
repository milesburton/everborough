import { MOUSE, PerspectiveCamera, TOUCH, Vector3 } from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { GRID } from '../config.ts';
import { clamp } from '../sim/random.ts';
import type { Bend } from './bend.ts';

const PAN: Readonly<Record<string, readonly [number, number]>> = {
  KeyW: [0, -1],
  ArrowUp: [0, -1],
  KeyS: [0, 1],
  ArrowDown: [0, 1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0],
};

/** Drag to move, wheel or pinch to zoom, right-drag to turn, plus WASD, Q/E and Page Up/Down. */
export const createCamera = (canvas: HTMLElement, bend: Bend) => {
  const camera = new PerspectiveCamera(38, 1, 0.5, 900);
  const middle = GRID / 2;
  camera.position.set(middle + 24, 30, middle + 38);
  const controls = new MapControls(camera, canvas);
  controls.target.set(middle, 0, middle);
  controls.enableDamping = true;
  controls.dampingFactor = 0.09;
  controls.minDistance = 5;
  controls.maxDistance = 130;
  controls.minPolarAngle = 0.12;
  controls.maxPolarAngle = 1.36;
  controls.zoomToCursor = true;
  controls.update();
  const held = new Set<string>();
  const typing = (target: EventTarget | null) =>
    target instanceof HTMLElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(target.tagName);
  window.addEventListener('keydown', (event) => {
    if (!typing(event.target) && !event.ctrlKey && !event.metaKey) held.add(event.code);
  });
  window.addEventListener('keyup', (event) => held.delete(event.code));
  window.addEventListener('blur', () => held.clear());

  const zoom = (factor: number): void => {
    const offset = camera.position.clone().sub(controls.target);
    offset.setLength(
      Math.min(controls.maxDistance, Math.max(controls.minDistance, offset.length() * factor)),
    );
    camera.position.copy(controls.target).add(offset);
  };
  const turn = (angle: number): void => {
    const offset = camera.position
      .clone()
      .sub(controls.target)
      .applyAxisAngle(new Vector3(0, 1, 0), angle);
    camera.position.copy(controls.target).add(offset);
  };

  const update = (dt: number): void => {
    const distance = camera.position.distanceTo(controls.target);
    const forward = controls.target.clone().sub(camera.position).setY(0).normalize();
    const side = new Vector3(-forward.z, 0, forward.x);
    const step = distance * dt * 0.9;
    for (const code of held) {
      const way = PAN[code];
      if (way) {
        const move = side
          .clone()
          .multiplyScalar(way[0] * step)
          .addScaledVector(forward, -way[1] * step);
        camera.position.add(move);
        controls.target.add(move);
      }
      if (code === 'KeyQ') turn(-dt * 1.3);
      if (code === 'KeyE') turn(dt * 1.3);
      if (code === 'NumpadAdd' || code === 'PageUp') zoom(1 - dt * 1.4);
      if (code === 'NumpadSubtract' || code === 'PageDown') zoom(1 + dt * 1.4);
    }
    const [x, z] = bend.from(controls.target.x, controls.target.z);
    const [inX, inZ] = [clamp(x, -5, GRID + 5), clamp(z, -5, GRID + 5)];
    const [keptX, keptZ] =
      inX === x && inZ === z ? [controls.target.x, controls.target.z] : bend.to(inX, inZ);
    const kept = new Vector3(keptX, 0, keptZ);
    camera.position.add(kept.clone().sub(controls.target));
    controls.target.copy(kept);
    controls.update();
    camera.position.y = Math.max(camera.position.y, 1.2);
  };
  /** While building, the left button and a single finger draw instead of moving the view. */
  const setBuilding = (on: boolean): void => {
    controls.mouseButtons.LEFT = on ? null : MOUSE.PAN;
    controls.touches.ONE = on ? null : TOUCH.PAN;
  };
  return { camera, controls, update, zoom, setBuilding };
};

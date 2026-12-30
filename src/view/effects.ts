import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  NormalBlending,
  Points,
  ShaderMaterial,
  type Texture,
  Vector2,
  Vector3,
} from 'three';
import { patchCentre, REGROWTH } from '../sim/forest.ts';
import { districtOf } from '../sim/needs.ts';
import { hash } from '../sim/random.ts';
import { heightAt } from '../sim/terrain.ts';
import type { CityState } from '../sim/types.ts';
import { COOLING, TOWER_HEIGHT } from './catalog.ts';
import { lampPositions } from './city.ts';
import type { Atmosphere } from './materials.ts';
import { onLot } from './stance.ts';

const random = (count: number, size: number, salt: number): Float32Array =>
  Float32Array.from({ length: count * size }, (_, i) => hash(salt, i));

const softDot = (): Texture => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  if (context) {
    const fade = context.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, 'rgba(255,255,255,1)');
    fade.addColorStop(0.4, 'rgba(255,255,255,.45)');
    fade.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = fade;
    context.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
};

const cloud = (attributes: Readonly<Record<string, readonly [Float32Array, number]>>): BufferGeometry => {
  const geometry = new BufferGeometry();
  for (const [name, [values, size]] of Object.entries(attributes))
    geometry.setAttribute(name, new BufferAttribute(values, size));
  return geometry;
};

const DOT =
  'uniform sampler2D map; varying vec4 tone; void main(){ gl_FragColor = tone * texture2D(map, gl_PointCoord); }';

const createRain = (atmosphere: Atmosphere) => {
  const drops = 3200;
  const seeds = random(drops, 3, 1);
  const position = Float32Array.from(
    { length: drops * 6 },
    (_, i) => seeds[Math.floor(i / 6) * 3 + (i % 3)] as number,
  );
  const tail = Float32Array.from({ length: drops * 2 }, (_, i) => i % 2);
  const uniforms = { ...atmosphere, uAmount: { value: 0 }, uSize: { value: 40 } };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute float tail; uniform float uTime, uSize; uniform vec3 uCentre; varying float fade;
      void main(){ vec3 p = fract(position + vec3(-uTime * .12, -uTime * 1.5, 0.)) - vec3(.5, 0., .5);
      p = p * vec3(uSize, uSize * .55, uSize) + vec3(uCentre.x, 0., uCentre.z);
      p += tail * vec3(.03, .42, 0.) * uSize * .055; fade = 1. - tail;
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader:
      'uniform float uAmount; varying float fade; void main(){ gl_FragColor = vec4(.78, .86, .95, .42 * fade * uAmount); }',
  });
  const mesh = new LineSegments(cloud({ position: [position, 3], tail: [tail, 1] }), material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
};

const createSnow = (atmosphere: Atmosphere, map: Texture) => {
  const uniforms = { ...atmosphere, uAmount: { value: 0 }, uSize: { value: 40 }, map: { value: map } };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `uniform float uTime, uSize, uAmount; uniform vec3 uCentre; varying vec4 tone;
      void main(){ vec3 p = fract(position + vec3(uTime * .02 + sin(uTime * .7 + position.y * 40.) * .008, -uTime * .13 * (.7 + position.x * .6), uTime * .01)) - vec3(.5, 0., .5);
      p = p * vec3(uSize, uSize * .5, uSize) + vec3(uCentre.x, 0., uCentre.z);
      vec4 view = viewMatrix * vec4(p, 1.); tone = vec4(1., 1., 1., .9 * uAmount);
      gl_PointSize = clamp(uSize * 5. / -view.z, 1.5, 9.); gl_Position = projectionMatrix * view; }`,
    fragmentShader: DOT,
  });
  const mesh = new Points(cloud({ position: [random(3500, 3, 2), 3] }), material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
};

const createFunnel = (atmosphere: Atmosphere, map: Texture) => {
  const uniforms = {
    ...atmosphere,
    uAt: { value: new Vector3() },
    uAmount: { value: 0 },
    uPixels: { value: 600 },
    map: { value: map },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: `#include <common>
      uniform float uTime, uAmount, uPixels; uniform vec3 uAt; varying vec4 tone;
      void main(){ float h = fract(position.x + uTime * .1 * (.5 + position.z)); float r = .35 + pow(h, 1.7) * 4.2;
      r *= .8 + position.z * .35; float a = position.y * 6.283 - uTime * (7. / (.5 + r * .55));
      vec3 p = uAt + vec3(cos(a) * r + sin(uTime * 1.3 + h * 5.) * h * 1.3, h * 15., sin(a) * r + cos(uTime * 1.1 + h * 4.) * h * 1.1);
      if (position.z > .86) { float d = 1. + position.x * 2.6; p = uAt + vec3(cos(a) * d, position.y * .9, sin(a) * d); }
      vec4 view = viewMatrix * vec4(bend(p), 1.); float shade = .27 + .2 * position.z + h * .14;
      tone = vec4(vec3(shade, shade * .97, shade * .95), uAmount * .34 * (1. - smoothstep(.75, 1., h)));
      gl_PointSize = uPixels * (.55 + h * 1.5) / -view.z; gl_Position = projectionMatrix * view; }`,
    fragmentShader: DOT,
  });
  const mesh = new Points(cloud({ position: [random(2600, 3, 3), 3] }), material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
};

const PUFFS = 30;
const BLAZE_PUFFS = 26;
const STEAM_PUFFS = 12;

const createSmoke = (atmosphere: Atmosphere, map: Texture, scale = 1, shade = 0.16) => {
  const uniforms = {
    ...atmosphere,
    uPixels: { value: 600 },
    uScale: { value: scale },
    uShade: { value: shade },
    uWind: { value: new Vector2(1.4, 0) },
    map: { value: map },
  };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    vertexShader: `#include <common>
      attribute vec2 puff; uniform float uTime, uPixels, uScale, uShade; uniform vec2 uWind; varying vec4 tone;
      void main(){ float fire = puff.y; bool flame = fire > .5 && fract(puff.x * 15.) < .6;
      float life = fract(puff.x + uTime * (flame ? .9 : .2));
      vec3 p = position + uScale * (flame
        ? vec3(sin(puff.x * 40. + uTime * 5.) * .12, life * 1.1, cos(puff.x * 31. + uTime * 4.) * .12)
        : vec3(sin(puff.x * 40. + uTime) * .3 + life * uWind.x, .4 + life * (fire > .5 ? 5.5 : 2.4), cos(puff.x * 31.) * .4 + life * uWind.y));
      vec4 view = viewMatrix * vec4(bend(p), 1.);
      tone = flame ? vec4(mix(vec3(1., .82, .25), vec3(.95, .25, .05), life), 1. - life * .8)
        : vec4(vec3(uShade), (1. - life) * .42);
      gl_PointSize = uScale * uPixels * (flame ? .62 * (1. - life * .6) : .45 + life * 1.3) / -view.z;
      gl_Position = projectionMatrix * view; }`,
    fragmentShader: DOT,
  });
  const mesh = new Points(
    cloud({ position: [new Float32Array(3), 3], puff: [new Float32Array(2), 2] }),
    material,
  );
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, uniforms };
};

const createLamps = (atmosphere: Atmosphere, map: Texture) => {
  const uniforms = { ...atmosphere, uPixels: { value: 600 }, map: { value: map } };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: `#include <common>
      uniform float uNight, uPixels, uPower; varying vec4 tone;
      void main(){ vec4 view = viewMatrix * vec4(bend(position), 1.); tone = vec4(1., .74, .38, uNight * .6 * uPower);
      gl_PointSize = uPixels * .75 / -view.z; gl_Position = projectionMatrix * view; }`,
    fragmentShader: DOT,
  });
  const mesh = new Points(cloud({ position: [new Float32Array(3), 3] }), material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
};

/** Rain, snow, tornado, smoke, street lamps and lightning. */
export const createEffects = (atmosphere: Atmosphere) => {
  const group = new Group();
  const dot = softDot();
  const rain = createRain(atmosphere);
  const snow = createSnow(atmosphere, dot);
  const funnel = createFunnel(atmosphere, dot);
  const smoke = createSmoke(atmosphere, dot);
  const inferno = createSmoke(atmosphere, dot, 1.9);
  const steam = createSmoke(atmosphere, dot, 0.62, 0.86);
  const lamps = createLamps(atmosphere, dot);
  const bolt = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf3f6ff, transparent: true }));
  bolt.visible = false;
  bolt.frustumCulled = false;
  group.add(rain.mesh, snow.mesh, funnel.mesh, smoke.mesh, inferno.mesh, steam.mesh, lamps.mesh, bolt);

  let roads: readonly number[] = [];
  let diagonals: CityState['diagonals'];
  let unlit = '';
  let stations = '';
  let ruins = '';
  let struckOn = -1;
  let flash = 0;

  const strike = (state: CityState): void => {
    const lot = state.lots.find((candidate) => candidate.id === state.weather.strike);
    if (!lot || state.day === struckOn) return;
    struckOn = state.day;
    flash = 1;
    const points = Array.from({ length: 12 }, (_, i) => {
      const drift = i === 0 ? 0 : 1.6;
      return new Vector3(
        lot.x + 1 + (hash(state.day, i, 1) - 0.5) * drift,
        i * 1.9,
        lot.z + 1 + (hash(state.day, i, 2) - 0.5) * drift,
      );
    });
    bolt.geometry.setFromPoints(points);
  };

  /** Steam from the cooling towers of power stations that still burn fuel. */
  const updateSteam = (state: CityState): void => {
    const running = state.lots.filter(
      (lot) => lot.service === 'power' && lot.status === 'active' && !lot.green && !lot.outage,
    );
    const key = running.map((lot) => lot.id).join();
    if (key === stations) return;
    stations = key;
    steam.mesh.visible = running.length > 0;
    const puffs = running.flatMap((lot) =>
      COOLING.flatMap((tower) =>
        Array.from({ length: STEAM_PUFFS }, (_, i) => ({
          at: onLot(lot, tower.x, tower.z),
          height: TOWER_HEIGHT * tower.scale - 0.25,
          phase: i / STEAM_PUFFS,
        })),
      ),
    );
    steam.mesh.geometry.setAttribute(
      'position',
      new BufferAttribute(new Float32Array(puffs.flatMap(({ at, height }) => [at.x, height, at.z])), 3),
    );
    steam.mesh.geometry.setAttribute(
      'puff',
      new BufferAttribute(new Float32Array(puffs.flatMap(({ phase }) => [phase, 0])), 2),
    );
  };

  let blazes: CityState['blazes'] | undefined;
  let scorched: CityState['scorched'] | undefined;
  /** Flames and smoke over burning woods, and the scorched ground beneath. */
  const updateWoods = (state: CityState): void => {
    if (state.blazes === blazes && state.scorched === scorched) return;
    blazes = state.blazes;
    scorched = state.scorched;
    const map = atmosphere.uBurn.value;
    const data = map.image.data as Uint8Array;
    data.fill(0);
    for (const [patch, day] of scorched)
      data[patch * 2] = Math.round(255 * Math.max(0, 1 - (state.day - day) / (REGROWTH * 0.6)));
    for (const { patch, fuel } of blazes) {
      data[patch * 2] = Math.round(255 * (1 - fuel));
      data[patch * 2 + 1] = Math.round(255 * Math.min(1, fuel * 1.6));
    }
    map.needsUpdate = true;
    inferno.mesh.visible = blazes.length > 0;
    if (state.disaster?.kind === 'wildfire') {
      const { heading } = state.disaster;
      inferno.uniforms.uWind.value.set(Math.cos(heading) * 4.2, Math.sin(heading) * 4.2);
    }
    const puffs = blazes.flatMap(({ patch }) =>
      Array.from({ length: BLAZE_PUFFS }, (_, i) => ({ patch, i })),
    );
    const spots = puffs.flatMap(({ patch, i }) => {
      const centre = patchCentre(patch);
      const x = centre.x + (hash(patch, i, 8) - 0.5) * 3;
      const z = centre.z + (hash(patch, i, 9) - 0.5) * 3;
      return [x, heightAt(state.seed, x, z) + 0.35, z];
    });
    inferno.mesh.geometry.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
    inferno.mesh.geometry.setAttribute(
      'puff',
      new BufferAttribute(new Float32Array(puffs.flatMap(({ patch, i }) => [hash(patch, i, 10), 1])), 2),
    );
  };

  const update = (
    state: CityState,
    dt: number,
    view: { readonly distance: number; readonly pixels: number },
  ): number => {
    const { kind, funnel: at } = state.weather;
    const ease = (uniform: { value: number }, target: number) => {
      uniform.value += (target - uniform.value) * Math.min(1, dt * 1.8);
    };
    ease(
      rain.uniforms.uAmount,
      kind === 'storm' || kind === 'flood' ? 1 : kind === 'rain' ? 0.75 : kind === 'tornado' ? 0.35 : 0,
    );
    ease(snow.uniforms.uAmount, kind === 'snow' ? 1 : kind === 'freeze' ? 0.45 : 0);
    ease(funnel.uniforms.uAmount, at ? 1 : 0);
    rain.uniforms.uSize.value = snow.uniforms.uSize.value = Math.max(14, view.distance * 1.5);
    rain.mesh.visible = rain.uniforms.uAmount.value > 0.01;
    snow.mesh.visible = snow.uniforms.uAmount.value > 0.01;
    funnel.mesh.visible = funnel.uniforms.uAmount.value > 0.01;
    if (at) {
      const goal = new Vector3(at.x, 0, at.z);
      const spot = funnel.uniforms.uAt.value;
      if (spot.distanceTo(goal) > 12) spot.copy(goal);
      else spot.lerp(goal, Math.min(1, dt * 4));
    }
    for (const { uniforms } of [funnel, smoke, inferno, steam, lamps]) uniforms.uPixels.value = view.pixels;

    const dark = new Set(state.lots.filter((lot) => lot.dark).map(districtOf));
    const cut = [...dark].join();
    if (state.roads !== roads || state.diagonals !== diagonals || cut !== unlit) {
      roads = state.roads;
      diagonals = state.diagonals;
      unlit = cut;
      const spots = lampPositions(state, dark).flatMap(([x, z]) => [x, 0.56, z]);
      lamps.mesh.geometry.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
    }
    updateSteam(state);
    const burning = state.lots.filter(
      (lot) => lot.status === 'burning' || (lot.status === 'ruined' && state.day - lot.since < 30),
    );
    const key = burning.map((lot) => `${lot.id}${lot.status}`).join();
    if (key !== ruins) {
      ruins = key;
      smoke.mesh.visible = burning.length > 0;
      const puffs = burning.flatMap((lot) =>
        Array.from({ length: PUFFS }, (_, i) => ({ lot, phase: i / PUFFS })),
      );
      smoke.mesh.geometry.setAttribute(
        'position',
        new BufferAttribute(
          new Float32Array(
            puffs.flatMap(({ lot }, i) => [
              lot.x + 1 + (hash(lot.id, i, 5) - 0.5) * 1.2,
              lot.status === 'burning' ? 0.5 + hash(lot.id, i, 6) * 0.8 : 0.2,
              lot.z + 1 + (hash(lot.id, i, 7) - 0.5) * 1.2,
            ]),
          ),
          3,
        ),
      );
      smoke.mesh.geometry.setAttribute(
        'puff',
        new BufferAttribute(
          new Float32Array(puffs.flatMap(({ lot, phase }) => [phase, lot.status === 'burning' ? 1 : 0])),
          2,
        ),
      );
    }
    updateWoods(state);
    if (state.weather.strike !== undefined) strike(state);
    flash = Math.max(0, flash - dt * 3);
    bolt.visible = flash > 0.35;
    return flash;
  };
  return { group, update, dot };
};

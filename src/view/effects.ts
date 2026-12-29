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
  Vector3,
} from 'three';
import { hash } from '../sim/random.ts';
import type { CityState } from '../sim/types.ts';
import { lampPositions } from './city.ts';
import type { Atmosphere } from './materials.ts';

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
    vertexShader: `uniform float uTime, uAmount, uPixels; uniform vec3 uAt; varying vec4 tone;
      void main(){ float h = fract(position.x + uTime * .1 * (.5 + position.z)); float r = .35 + pow(h, 1.7) * 4.2;
      r *= .8 + position.z * .35; float a = position.y * 6.283 - uTime * (7. / (.5 + r * .55));
      vec3 p = uAt + vec3(cos(a) * r + sin(uTime * 1.3 + h * 5.) * h * 1.3, h * 15., sin(a) * r + cos(uTime * 1.1 + h * 4.) * h * 1.1);
      if (position.z > .86) { float d = 1. + position.x * 2.6; p = uAt + vec3(cos(a) * d, position.y * .9, sin(a) * d); }
      vec4 view = viewMatrix * vec4(p, 1.); float shade = .27 + .2 * position.z + h * .14;
      tone = vec4(vec3(shade, shade * .97, shade * .95), uAmount * .34 * (1. - smoothstep(.75, 1., h)));
      gl_PointSize = uPixels * (.55 + h * 1.5) / -view.z; gl_Position = projectionMatrix * view; }`,
    fragmentShader: DOT,
  });
  const mesh = new Points(cloud({ position: [random(2600, 3, 3), 3] }), material);
  mesh.frustumCulled = false;
  return { mesh, uniforms };
};

const PUFFS = 14;

const createSmoke = (atmosphere: Atmosphere, map: Texture) => {
  const uniforms = { ...atmosphere, uPixels: { value: 600 }, map: { value: map } };
  const material = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    vertexShader: `attribute vec2 puff; uniform float uTime, uPixels; varying vec4 tone;
      void main(){ float life = fract(puff.x + uTime * .22); float fire = puff.y;
      vec3 p = position + vec3(sin(puff.x * 40. + uTime) * .25 + life * .9, life * (fire > .5 ? 3.4 : 2.2), cos(puff.x * 31.) * .3);
      vec4 view = viewMatrix * vec4(p, 1.); float hot = fire * (1. - smoothstep(.0, .3, life));
      tone = vec4(mix(vec3(.2), vec3(1., .5, .12), hot), (1. - life) * (.3 + hot * .5));
      gl_PointSize = uPixels * (.3 + life * .8) / -view.z; gl_Position = projectionMatrix * view; }`,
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
    vertexShader: `uniform float uNight, uPixels; varying vec4 tone;
      void main(){ vec4 view = viewMatrix * vec4(position, 1.); tone = vec4(1., .74, .38, uNight * .6);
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
  const lamps = createLamps(atmosphere, dot);
  const bolt = new Line(new BufferGeometry(), new LineBasicMaterial({ color: 0xf3f6ff, transparent: true }));
  bolt.visible = false;
  bolt.frustumCulled = false;
  group.add(rain.mesh, snow.mesh, funnel.mesh, smoke.mesh, lamps.mesh, bolt);

  let roads: readonly number[] = [];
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
    ease(snow.uniforms.uAmount, kind === 'snow' ? 1 : 0);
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
    for (const { uniforms } of [funnel, smoke, lamps]) uniforms.uPixels.value = view.pixels;

    if (state.roads !== roads) {
      roads = state.roads;
      const spots = lampPositions(roads).flatMap(([x, z]) => [x, 0.56, z]);
      lamps.mesh.geometry.setAttribute('position', new BufferAttribute(new Float32Array(spots), 3));
    }
    const burning = state.lots.filter((lot) => lot.status === 'ruined' && state.day - lot.since < 30);
    const key = burning.map((lot) => lot.id).join();
    if (key !== ruins) {
      ruins = key;
      smoke.mesh.visible = burning.length > 0;
      const puffs = burning.flatMap((lot) =>
        Array.from({ length: PUFFS }, (_, i) => ({ lot, phase: i / PUFFS })),
      );
      smoke.mesh.geometry.setAttribute(
        'position',
        new BufferAttribute(new Float32Array(puffs.flatMap(({ lot }) => [lot.x + 1, 0.2, lot.z + 1])), 3),
      );
      smoke.mesh.geometry.setAttribute(
        'puff',
        new BufferAttribute(
          new Float32Array(puffs.flatMap(({ lot, phase }) => [phase, lot.cause === 'fire' ? 1 : 0])),
          2,
        ),
      );
    }
    if (state.weather.strike !== undefined) strike(state);
    flash = Math.max(0, flash - dt * 3);
    bolt.visible = flash > 0.35;
    return flash;
  };
  return { group, update };
};

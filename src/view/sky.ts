import {
  BackSide,
  Color,
  DirectionalLight,
  Fog,
  Group,
  HemisphereLight,
  Mesh,
  type Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
} from 'three';
import { smoothstep } from '../sim/random.ts';
import type { Weather, WeatherKind } from '../sim/types.ts';
import type { Atmosphere } from './materials.ts';

/** How grey the sky is, from 0 (clear) to 1, and how close the fog comes. */
const GLOOM: Readonly<Record<WeatherKind, readonly [number, number]>> = {
  clear: [0, 1],
  cloudy: [0.4, 0.9],
  fog: [0.6, 0.26],
  rain: [0.68, 0.72],
  storm: [0.92, 0.62],
  snow: [0.55, 0.6],
  tornado: [0.9, 0.7],
  flood: [0.8, 0.66],
  freeze: [0.42, 0.7],
  heatwave: [0, 0.8],
  drought: [0.06, 0.95],
};

const HIGH = { day: new Color(0x3f86cf), night: new Color(0x0b1430), dusk: new Color(0x4a5a98) };
const LOW = { day: new Color(0xbfe0f2), night: new Color(0x26345c), dusk: new Color(0xf0a36c) };
const GREY = { day: new Color(0x9aa6b1), night: new Color(0x222a38) };

const COLD = { high: new Color(0x8fb4d6), low: new Color(0xe3eef7) };
const HOT = { high: new Color(0x7fa6c4), low: new Color(0xf3dfb4) };

const SMOKE = { high: new Color(0x9a5a38), low: new Color(0xe08a45) };

/** 0 by day, 1 at night. */
export const nightness = (hour: number): number =>
  1 - smoothstep(5.2, 7.4, hour) + smoothstep(18.2, 20.6, hour);

export const createSky = (scene: Scene, atmosphere: Atmosphere) => {
  const uniforms = {
    high: { value: new Color() },
    low: { value: new Color() },
    sun: { value: new Vector3(0, 1, 0) },
    stars: { value: 0 },
    glare: { value: 1 },
  };
  const dome = new Mesh(
    new SphereGeometry(400, 32, 16),
    new ShaderMaterial({
      uniforms,
      side: BackSide,
      depthWrite: false,
      fog: false,
      vertexShader:
        'varying vec3 dir; void main(){ dir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: `uniform vec3 high, low, sun; uniform float stars, glare; varying vec3 dir;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.98, 78.23, 37.71))) * 43758.54); }
        void main(){ vec3 d = normalize(dir); vec3 c = mix(low, high, smoothstep(-.02, .5, d.y));
        c += glare * vec3(1., .85, .6) * (pow(max(dot(d, sun), 0.), 900.) * 2. + pow(max(dot(d, sun), 0.), 14.) * .16);
        c += stars * step(.9975, h(floor(d * 190.))) * smoothstep(.02, .3, d.y);
        gl_FragColor = vec4(c, 1.); #include <colorspace_fragment>
        }`.replace(' #include', '\n#include'),
    }),
  );
  const sun = new DirectionalLight(0xffffff, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.03;
  const bounce = new HemisphereLight(0xffffff, 0x9a9f86, 1);
  const lights = new Group();
  lights.add(sun, sun.target, bounce, dome);
  scene.add(lights);
  const fog = new Fog(0xffffff, 50, 260);
  scene.fog = fog;
  const mood = { gloom: 0, clear: 1, smoke: 0, cold: 0, heat: 0 };

  const update = (
    hour: number,
    weather: Weather,
    centre: Vector3,
    distance: number,
    dt: number,
    flash: number,
    smoke: number,
    climate: { readonly cold: number; readonly dry: number },
  ): void => {
    const [gloom, clear] = GLOOM[weather.kind];
    const ease = Math.min(1, dt * 0.9);
    mood.gloom += (gloom - mood.gloom) * ease;
    mood.clear += (clear - mood.clear) * ease;
    mood.smoke += (smoke - mood.smoke) * ease * 0.6;
    mood.cold += ((weather.kind === 'freeze' ? 1 : 0) - mood.cold) * ease;
    const parched = weather.kind === 'heatwave' ? 1 : weather.kind === 'drought' ? 0.5 : 0;
    mood.heat += (parched - mood.heat) * ease;
    const night = nightness(hour);
    const dusk =
      Math.max(0, 1 - Math.abs(hour - 6.4) / 1.3, 1 - Math.abs(hour - 19.2) / 1.5) * (1 - mood.gloom);

    uniforms.high.value.copy(HIGH.day).lerp(HIGH.dusk, dusk).lerp(HIGH.night, night);
    uniforms.low.value
      .copy(LOW.day)
      .lerp(LOW.dusk, dusk)
      .lerp(LOW.night, night * (1 - dusk * 0.4));
    const grey = GREY.day.clone().lerp(GREY.night, night);
    uniforms.high.value.lerp(grey, mood.gloom * 0.9);
    uniforms.low.value.lerp(grey, mood.gloom * 0.8);
    uniforms.high.value
      .lerp(COLD.high, mood.cold * 0.7 * (1 - night))
      .lerp(HOT.high, mood.heat * 0.6 * (1 - night));
    uniforms.low.value
      .lerp(COLD.low, mood.cold * 0.8 * (1 - night))
      .lerp(HOT.low, mood.heat * 0.8 * (1 - night));
    // Smoke from a wildfire turns the whole sky orange.
    uniforms.high.value.lerp(SMOKE.high, mood.smoke * (0.85 - night * 0.45));
    uniforms.low.value.lerp(SMOKE.low, mood.smoke * (0.9 - night * 0.5));
    uniforms.stars.value = night * (1 - mood.gloom) * (1 - mood.smoke);
    uniforms.glare.value = (1 - night) * (1 - mood.gloom);

    const swing = ((night > 0.5 ? (hour + 12) % 24 : hour) - 12) / 6.8;
    const direction = new Vector3(Math.sin(swing) * 0.9, Math.max(0.32, Math.cos(swing)), 0.55).normalize();
    uniforms.sun.value.copy(direction);
    const reach = Math.min(75, Math.max(12, distance * 1.05));
    sun.position.copy(centre).addScaledVector(direction, 110);
    sun.target.position.copy(centre);
    const { camera } = sun.shadow;
    camera.left = camera.bottom = -reach;
    camera.right = camera.top = reach;
    camera.near = 10;
    camera.far = 230;
    camera.updateProjectionMatrix();
    sun.color
      .set(0xfff3dd)
      .lerp(new Color(0xffb07a), dusk)
      .lerp(new Color(0x8fa8e8), night)
      .lerp(new Color(0xcfe4ff), mood.cold * 0.6 * (1 - night))
      .lerp(new Color(0xffe2a0), mood.heat * 0.6 * (1 - night))
      .lerp(new Color(0xff8a45), mood.smoke * 0.7);
    sun.intensity = (3.1 * (1 - night) + 0.75 * night) * (1 - mood.gloom * 0.72) * (1 - mood.smoke * 0.4);
    bounce.intensity = (1.9 * (1 - night) + 0.85 * night) * (1 + mood.gloom * 0.25) + flash * 3.2;
    bounce.color.copy(uniforms.high.value).lerp(new Color(0xffffff), 0.55);

    fog.color.copy(uniforms.low.value);
    fog.near = (distance * 0.7 + 40) * mood.clear * (1 - mood.smoke * 0.45);
    fog.far = (distance * 1.8 + 190) * mood.clear * (1 - mood.smoke * 0.35);
    dome.position.copy(centre);

    atmosphere.uNight.value = night;
    atmosphere.uCloud.value = Math.min(1, mood.gloom * 1.6) * (1 - night) * (mood.gloom < 0.6 ? 1 : 0.4);
    const raining = ['rain', 'storm', 'flood', 'tornado'].includes(weather.kind);
    atmosphere.uWet.value += ((raining ? 1 : 0) - atmosphere.uWet.value) * ease * 0.6;
    atmosphere.uSnow.value += (Math.min(1, weather.snow * 1.3) - atmosphere.uSnow.value) * ease;
    atmosphere.uIce.value += (climate.cold - atmosphere.uIce.value) * ease * 0.6;
    atmosphere.uDry.value += (climate.dry - atmosphere.uDry.value) * ease * 0.6;
    atmosphere.uRiver.value += (weather.river - atmosphere.uRiver.value) * ease;
  };
  const setShadows = (on: boolean): void => {
    sun.castShadow = on;
  };
  return { update, setShadows };
};

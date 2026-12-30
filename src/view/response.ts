import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  NormalBlending,
  Points,
  ShaderMaterial,
  type Texture,
  Vector3,
} from 'three';
import { GRID } from '../config.ts';
import { METEOR_FALL, shaking } from '../sim/disasters.ts';
import { cleanShare, FADING_DAYS, launchSite } from '../sim/eras.ts';
import { FAULT_REACH } from '../sim/fault.ts';
import { hash } from '../sim/random.ts';
import { drive, FLEETS, flies, SPEED, targetSpot } from '../sim/response.ts';
import { heightAt, type Terrain } from '../sim/terrain.ts';
import type { CityState, Lot, Unit, UnitKind } from '../sim/types.ts';
import type { ModelId, Models } from './assets.ts';
import { PAD } from './catalog.ts';
import { BRIDGE_RISE, onLot, turnFor } from './city.ts';
import { createInstances, type Placement } from './instances.ts';
import type { Atmosphere } from './materials.ts';

const MODELS: Readonly<Record<UnitKind, ModelId>> = {
  engine: 'cars/firetruck',
  ambulance: 'cars/ambulance',
  police: 'cars/police',
  truck: 'response/army-truck',
  digger: 'response/army-digger',
  helicopter: 'response/helicopter',
  jet: 'response/jet',
};
const GROUND_SCALE = 0.16;
const HELICOPTER_HEIGHT = 8.6;
const JET_HEIGHT = 11;
const SAUCER_HEIGHT = 10;
const LANE = 0.15;

type Triple = readonly [number, number, number];

/** A stream of droplets or tracer fire from one point to another. */
interface Stream {
  readonly from: Triple;
  readonly to: Triple;
  readonly colour: Triple;
  readonly arc: number;
  readonly size: number;
}

const WATER: Triple = [0.72, 0.88, 1];
const TRACER: Triple = [1, 0.85, 0.35];
const STEAM: Triple = [0.86, 0.86, 0.88];
const DUST: Triple = [0.62, 0.52, 0.4];
const FIREBALL: Triple = [1, 0.48, 0.12];
const PER_STREAM = 18;
const MAX_STREAMS = 60;
const MAX_BEACONS = 80;

const createStreams = (atmosphere: Atmosphere, map: Texture) => {
  const uniforms = { ...atmosphere, uPixels: { value: 600 }, map: { value: map } };
  const count = MAX_STREAMS * PER_STREAM;
  const geometry = new BufferGeometry();
  const attribute = (name: string, size: number) => {
    const made = new BufferAttribute(new Float32Array(count * size), size);
    geometry.setAttribute(name, made);
    return made;
  };
  const from = attribute('position', 3);
  const to = attribute('goal', 3);
  const colour = attribute('paint', 3);
  const shape = attribute('shape', 3);
  const mesh = new Points(
    geometry,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: NormalBlending,
      vertexShader: `attribute vec3 goal, paint, shape; uniform float uTime, uPixels; varying vec4 tone;
        void main(){ float t = fract(shape.x + uTime * 1.5); vec3 p = mix(position, goal, t);
        p.y += sin(t * 3.1416) * shape.y; p += (fract(vec3(shape.x * 7., shape.x * 13., shape.x * 23.)) - .5) * t * .35;
        vec4 view = viewMatrix * vec4(p, 1.); tone = vec4(paint, .8 * (1. - t * .5));
        gl_PointSize = uPixels * shape.z / -view.z; gl_Position = projectionMatrix * view; }`,
      fragmentShader:
        'uniform sampler2D map; varying vec4 tone; void main(){ gl_FragColor = tone * texture2D(map, gl_PointCoord); }',
    }),
  );
  mesh.frustumCulled = false;
  const update = (streams: readonly Stream[]): void => {
    streams.slice(0, MAX_STREAMS).forEach((stream, s) => {
      for (let i = 0; i < PER_STREAM; i += 1) {
        const at = s * PER_STREAM + i;
        from.setXYZ(at, ...stream.from);
        to.setXYZ(at, ...stream.to);
        colour.setXYZ(at, ...stream.colour);
        shape.setXYZ(at, i / PER_STREAM, stream.arc, stream.size);
      }
    });
    geometry.setDrawRange(0, Math.min(streams.length, MAX_STREAMS) * PER_STREAM);
    for (const one of [from, to, colour, shape]) one.needsUpdate = true;
  };
  return { mesh, uniforms, update };
};

const createBeacons = (atmosphere: Atmosphere, map: Texture) => {
  const uniforms = { ...atmosphere, uPixels: { value: 600 }, uSteady: { value: 0 }, map: { value: map } };
  const geometry = new BufferGeometry();
  const spots = new BufferAttribute(new Float32Array(MAX_BEACONS * 3), 3);
  geometry.setAttribute('position', spots);
  const mesh = new Points(
    geometry,
    new ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      vertexShader: `uniform float uTime, uPixels, uNight, uSteady; varying vec4 tone;
        void main(){ vec4 view = viewMatrix * vec4(position, 1.);
        float beat = mix(step(.5, fract(uTime * 1.4 + float(gl_VertexID) * .37)), .6, uSteady);
        tone = vec4(.2, .45, 1., (.35 + .65 * beat) * (.75 + .25 * uNight));
        gl_PointSize = max(uPixels * .55 / -view.z, 5.); gl_Position = projectionMatrix * view; }`,
      fragmentShader:
        'uniform sampler2D map; varying vec4 tone; void main(){ gl_FragColor = tone * texture2D(map, gl_PointCoord); }',
    }),
  );
  mesh.frustumCulled = false;
  const update = (points: readonly Triple[]): void => {
    points.slice(0, MAX_BEACONS).forEach((point, i) => {
      spots.setXYZ(i, ...point);
    });
    geometry.setDrawRange(0, Math.min(points.length, MAX_BEACONS));
    spots.needsUpdate = true;
  };
  return { mesh, uniforms, update };
};

/** Vehicles waiting outside their station. */
const parkedAt = (lot: Lot, units: readonly Unit[]): readonly Placement[] => {
  if (!lot.service || lot.status !== 'active') return [];
  const fleet = Object.entries(FLEETS[lot.service]) as readonly (readonly [UnitKind, number])[];
  const waiting = fleet.flatMap(([kind, total]) => {
    const out = units.filter((unit) => unit.home === lot.id && unit.kind === kind).length;
    return Array.from({ length: Math.max(0, total - out) }, () => kind);
  });
  const air = lot.service === 'airbase';
  return waiting.map((kind, i) => {
    const column = waiting.length === 1 ? 0 : i / (waiting.length - 1) - 0.5;
    const x = column * (air ? 1.2 : 1.45);
    const z = air ? 0.62 - (i % 2) * 0.42 : 0.72;
    return {
      model: MODELS[kind],
      ...onLot(lot, x, z),
      y: kind === 'jet' ? 0.13 : kind === 'helicopter' ? 0.16 : 0.02,
      turn: turnFor(lot.facing),
      scale: air ? 0.36 : GROUND_SCALE,
    };
  });
};

interface Pose {
  x: number;
  y: number;
  z: number;
  turn: number;
}

const TURBINES = 30;
/** Breezy spots in the hills round the city, for wind turbines. */
const windySpots = (
  seed: number,
): readonly { readonly x: number; readonly z: number; readonly y: number }[] =>
  Array.from({ length: 500 }, (_, i) => {
    const angle = hash(seed, i, 931) * Math.PI * 2;
    const reach = GRID * (0.4 + hash(seed, i, 932) * 0.16);
    const [x, z] = [GRID / 2 + Math.cos(angle) * reach, GRID / 2 + Math.sin(angle) * reach];
    return { x, z, y: heightAt(seed, x, z) };
  })
    .filter(({ y }) => y > 0.6 && y < 8)
    .reduce<{ x: number; z: number; y: number }[]>((kept, spot) => {
      if (
        kept.length < TURBINES &&
        kept.every((other) => Math.hypot(other.x - spot.x, other.z - spot.z) > 4.5)
      )
        kept.push(spot);
      return kept;
    }, []);
const TURBINE_SCALE = 2.1;
const HUB = { x: -0.24, y: 1.68 } as const;

/** Days a rocket takes to climb out of sight, and when the next one is rolled out. */
const CLIMB_DAYS = 9;
const ROLLOUT_DAY = 7;

/** Draws emergency vehicles, aircraft, the saucer and the meteor. */
export const createResponse = (models: Models, terrain: Terrain, atmosphere: Atmosphere, dot: Texture) => {
  const group = new Group();
  const layer = createInstances(models, group);
  const streams = createStreams(atmosphere, dot);
  const beacons = createBeacons(atmosphere, dot);
  group.add(streams.mesh, beacons.mesh);
  const terrainWidth = Math.sqrt(terrain.cells.length);
  const poses = new Map<number, Pose>();
  const saucer = new Vector3();
  const breezy = windySpots(terrain.seed);
  let saucerSeen = -1;

  const groundPose = (unit: Unit, ahead: number): Pose => {
    const moving = unit.mode !== 'working';
    const now = moving ? drive(unit, SPEED[unit.kind] * ahead) : unit;
    const [next] = now.route;
    const old = poses.get(unit.id);
    const [dx, dz] =
      next === undefined
        ? [0, 0]
        : [(next % terrainWidth) + 0.5 - now.x, Math.floor(next / terrainWidth) + 0.5 - now.z];
    const turn = Math.abs(dx) + Math.abs(dz) > 0.01 ? Math.atan2(dx, dz) : (old?.turn ?? 0);
    const cell = Math.floor(now.z) * terrainWidth + Math.floor(now.x);
    const rise = terrain.cells[cell] === 'water' ? BRIDGE_RISE : 0;
    return { x: now.x + Math.cos(turn) * LANE, y: 0.024 + rise, z: now.z - Math.sin(turn) * LANE, turn };
  };

  const airPose = (state: CityState, unit: Unit, dt: number): Pose => {
    const jet = unit.kind === 'jet';
    const target = targetSpot(state, unit.target);
    const time = atmosphere.uTime.value;
    const angle = time * 1.7 + unit.id * 2.4;
    const working = unit.mode === 'working';
    const centre = jet ? { x: saucer.x, z: saucer.z } : (target ?? unit);
    const reach = jet ? 5 : 0.7;
    const goal = working
      ? {
          x: centre.x + Math.cos(angle * (jet ? 1 : 0.35)) * reach,
          z: centre.z + Math.sin(angle * (jet ? 1 : 0.35)) * reach,
        }
      : { x: unit.x, z: unit.z };
    const height = jet ? JET_HEIGHT + Math.sin(angle * 0.7) : HELICOPTER_HEIGHT;
    const old = poses.get(unit.id) ?? { x: unit.x, y: height * 0.3, z: unit.z, turn: 0 };
    const ease = Math.min(1, dt * (jet ? 3.2 : 2.4));
    const [x, z] = [old.x + (goal.x - old.x) * ease, old.z + (goal.z - old.z) * ease];
    const moved = Math.hypot(x - old.x, z - old.z);
    const wanted = moved > dt * 0.4 ? Math.atan2(x - old.x, z - old.z) : old.turn;
    const swing = Math.atan2(Math.sin(wanted - old.turn), Math.cos(wanted - old.turn));
    return {
      x,
      y: old.y + (height - old.y) * Math.min(1, dt * 1.2),
      z,
      turn: old.turn + swing * Math.min(1, dt * 5),
    };
  };

  /** Returns how hard the ground is shaking, 0 to 1. */
  const update = (state: CityState, dt: number, ahead: number, pixels: number, steady: boolean): number => {
    const { disaster, day } = state;
    streams.uniforms.uPixels.value = beacons.uniforms.uPixels.value = pixels;
    beacons.uniforms.uSteady.value = steady ? 1 : 0;
    const time = atmosphere.uTime.value;
    const placements: Placement[] = [];
    const flows: Stream[] = [];
    const lights: Triple[] = [];

    if (disaster?.kind === 'saucer') {
      const goal = new Vector3(disaster.x, SAUCER_HEIGHT + Math.sin(time * 1.4) * 0.35, disaster.z);
      if (saucerSeen !== disaster.since) saucer.copy(goal);
      saucerSeen = disaster.since;
      saucer.lerp(goal, Math.min(1, dt * 2.2));
      placements.push({
        model: 'response/saucer',
        x: saucer.x,
        y: saucer.y,
        z: saucer.z,
        turn: time * 1.2,
        scale: 3.4,
      });
      if (disaster.beam !== undefined)
        placements.push({
          model: 'response/saucer-beam',
          x: saucer.x,
          y: 0,
          z: saucer.z,
          turn: time * 2,
          scale: 1.5,
          rise: saucer.y / 1.5,
        });
      if (disaster.health < 0.5)
        flows.push({
          from: [saucer.x, saucer.y + 1, saucer.z],
          to: [saucer.x + 1, saucer.y + 5, saucer.z],
          colour: [0.25, 0.25, 0.27],
          arc: 0,
          size: 1.6,
        });
    }

    // Turbines go up as industry is cleaned, and come down one by one once everyone has gone.
    const clean = ['clean', 'launch', 'departure', 'wild'].includes(state.era);
    const faded = state.era === 'wild' ? (day - state.eraSince) / FADING_DAYS : 0;
    const share = !clean ? 0 : state.era === 'clean' ? cleanShare(state) : 1 - faded;
    const still = state.era === 'wild';
    for (const [i, spot] of breezy.slice(0, Math.max(0, Math.round(breezy.length * share))).entries()) {
      const turn = 0.5 + hash(i, 933) * 0.5;
      placements.push({ model: 'response/turbine', ...spot, turn, scale: TURBINE_SCALE });
      placements.push({
        model: 'response/turbine-blades',
        x: spot.x + Math.cos(turn) * HUB.x * TURBINE_SCALE,
        y: spot.y + HUB.y * TURBINE_SCALE,
        z: spot.z - Math.sin(turn) * HUB.x * TURBINE_SCALE,
        turn,
        spin: still || steady ? i : time * (1.3 + hash(i, 934) * 0.5) + i,
        scale: TURBINE_SCALE,
      });
    }

    const site = launchSite(state.lots);
    if (site && (site.status === 'building' || site.status === 'active')) {
      const { x, z } = onLot(site, PAD.x, PAD.z);
      const rocket = {
        model: 'response/rocket',
        x,
        z,
        turn: turnFor(site.facing),
        scale: PAD.scale,
      } as const;
      const since = state.launched === undefined ? 99 : day + ahead - state.launched;
      if (site.status === 'building' && site.progress > 0.6)
        placements.push({ ...rocket, y: 0.05, rise: (site.progress - 0.6) / 0.4 });
      else if (site.status === 'active' && since >= ROLLOUT_DAY) placements.push({ ...rocket, y: 0.05 });
      if (since < CLIMB_DAYS) {
        const height = 0.05 + 0.75 * since * since;
        placements.push({ ...rocket, y: height });
        flows.push({ from: [x, height, z], to: [x, height - 3.2, z], colour: FIREBALL, arc: 0, size: 1.5 });
        flows.push({
          from: [x, height - 1.5, z],
          to: [x + 1.4, Math.max(0.2, height - 9), z + 0.8],
          colour: STEAM,
          arc: 0,
          size: 2.6,
        });
        if (since < 3.5)
          for (const [dx, dz] of [
            [3, 0],
            [-3, 0],
            [0, 3],
            [0, -3],
          ] as const)
            flows.push({ from: [x, 0.3, z], to: [x + dx, 0.9, z + dz], colour: STEAM, arc: 0.5, size: 2.2 });
      }
    }

    const age = disaster ? day - disaster.since + ahead : 0;
    if (disaster?.kind === 'meteor' && age < METEOR_FALL) {
      const left = 1 - age / METEOR_FALL;
      const at: Triple = [disaster.x + left * 40, left * 32, disaster.z - left * 28];
      placements.push({
        model: 'nature/rock_largeB',
        x: at[0],
        y: at[1],
        z: at[2],
        turn: time * 3,
        scale: 3.6,
        tint: 0xff9a5a,
      });
      for (const spread of [0, 0.6, -0.6])
        flows.push({
          from: at,
          to: [at[0] + 9 + spread, at[1] + 13, at[2] - 6 + spread],
          colour: FIREBALL,
          arc: spread,
          size: 3.4,
        });
    }

    // Dust rises along the fault while it moves.
    const force = disaster?.kind === 'earthquake' ? shaking(age) : 0;
    if (disaster && force > 0.12)
      for (let i = 0; i < 26; i += 1) {
        const along = (i / 25 - 0.5) * 2 * FAULT_REACH * 0.9;
        const x = disaster.x + Math.cos(disaster.heading) * along;
        const z = disaster.z + Math.sin(disaster.heading) * along;
        const ground = heightAt(state.seed, x, z);
        flows.push({
          from: [x, ground + 0.1, z],
          to: [x + 0.8, ground + 1.6 + force * 2.4, z + 0.5],
          colour: DUST,
          arc: 0.3,
          size: 0.9 + force * 0.8,
        });
      }

    const seen = new Set<number>();
    for (const unit of state.units) {
      seen.add(unit.id);
      const pose = flies(unit.kind) ? airPose(state, unit, dt) : groundPose(unit, ahead);
      poses.set(unit.id, pose);
      const target = unit.mode === 'working' ? targetSpot(state, unit.target) : undefined;
      const scale = unit.kind === 'jet' ? 1.1 : unit.kind === 'helicopter' ? 1 : GROUND_SCALE;
      placements.push({ model: MODELS[unit.kind], ...pose, scale });
      if (unit.kind === 'helicopter')
        placements.push({ model: 'response/helicopter-rotor', ...pose, turn: time * 24, scale });
      if (['engine', 'ambulance', 'police'].includes(unit.kind) && unit.mode !== 'back')
        lights.push([pose.x, 0.3, pose.z]);
      if (unit.mode !== 'working') continue;
      if (unit.kind === 'engine' && target)
        flows.push({
          from: [pose.x, 0.25, pose.z],
          to: [target.x, 0.9, target.z],
          colour: WATER,
          arc: 1.1,
          size: 0.16,
        });
      if (unit.kind === 'helicopter' && target)
        flows.push({
          from: [pose.x, pose.y - 0.2, pose.z],
          to: [target.x, heightAt(state.seed, target.x, target.z) + 0.4, target.z],
          colour: WATER,
          arc: 0,
          size: unit.target < 0 ? 0.9 : 0.5,
        });
      if (unit.kind === 'jet' && hash(unit.id, Math.floor(time * 2)) < 0.5)
        flows.push({
          from: [pose.x, pose.y, pose.z],
          to: [saucer.x, saucer.y + 0.8, saucer.z],
          colour: TRACER,
          arc: 0,
          size: 0.3,
        });
    }
    for (const id of poses.keys()) if (!seen.has(id)) poses.delete(id);

    layer.update([...placements, ...state.lots.flatMap((lot) => parkedAt(lot, state.units))]);
    streams.update(flows);
    beacons.update(lights);

    if (disaster?.kind === 'earthquake') return shaking(age);
    return disaster?.kind === 'meteor' && age >= METEOR_FALL ? Math.max(0, 1 - (age - METEOR_FALL) / 3) : 0;
  };
  return { group, update };
};

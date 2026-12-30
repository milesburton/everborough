import {
  BufferAttribute,
  Color,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
} from 'three';
import { GRID } from '../config.ts';
import { clamp, fractal, noise, smoothstep } from '../sim/random.ts';
import { heightAt, riverDistance } from '../sim/terrain.ts';
import type { Lot, Zone } from '../sim/types.ts';
import { type Atmosphere, NOISE, weathered } from './materials.ts';

const MARGIN = 70;
const SIZE = GRID + MARGIN * 2;

const plane = (step: number): PlaneGeometry => {
  const geometry = new PlaneGeometry(SIZE, SIZE, SIZE / step, SIZE / step);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(GRID / 2, 0, GRID / 2);
  return geometry;
};

const GRASS = new Color(0x7fae52);
const MEADOW = new Color(0x9fc065);
const SAND = new Color(0xd3c08c);
const ROCK = new Color(0x8b8a86);

const createLand = (seed: number, atmosphere: Atmosphere): Mesh => {
  const geometry = plane(0.5);
  const position = geometry.getAttribute('position');
  const colours = new Float32Array(position.count * 3);
  const colour = new Color();
  for (let i = 0; i < position.count; i += 1) {
    const [x, z] = [position.getX(i), position.getZ(i)];
    const height = heightAt(seed, x, z);
    position.setY(i, height);
    colour
      .copy(GRASS)
      .lerp(MEADOW, fractal(seed + 41, x / 9, z / 9))
      .lerp(ROCK, smoothstep(6, 11, height + noise(seed + 42, x / 4, z / 4) * 3))
      .lerp(SAND, 1 - smoothstep(-0.1, 1.1, riverDistance(seed, x, z)));
    colour.toArray(colours, i * 3);
  }
  geometry.setAttribute('color', new BufferAttribute(colours, 3));
  geometry.computeVertexNormals();
  const mesh = new Mesh(
    geometry,
    weathered(new MeshStandardMaterial({ vertexColors: true, roughness: 1 }), atmosphere, { scorch: true }),
  );
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
};

const createWater = (seed: number, atmosphere: Atmosphere): Mesh => {
  const geometry = plane(1);
  const position = geometry.getAttribute('position');
  const bank = Float32Array.from({ length: position.count }, (_, i) =>
    clamp(riverDistance(seed, position.getX(i), position.getZ(i)), -9, 9),
  );
  geometry.setAttribute('bank', new BufferAttribute(bank, 1));
  const material = new MeshStandardMaterial({
    color: 0x3c8fb5,
    roughness: 0.3,
    metalness: 0,
    transparent: true,
    opacity: 0.88,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, atmosphere);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float bank; uniform float uRiver; varying float vBank; varying vec3 vSpot;',
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.y += -.3 + uRiver * .348; vBank = bank; vSpot = transformed;',
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uTime, uRiver, uIce, uPlan; varying float vBank; varying vec3 vSpot;\n${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vBank > max(1.6, uRiver * 5. - 1. + n21(vSpot.xz * .9) - .5)) discard;
        float ripple = n21(vSpot.xz * vec2(2.2, 5.) + uTime * vec2(.8, .1)) * .6 + n21(vSpot.xz * vec2(5., 11.) + uTime * vec2(1.4, -.3)) * .6;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.2, .15, .08), max(0., uRiver) * .8) + smoothstep(.72, 1.05, ripple) * .11 * (1. - max(0., uRiver) * .75) * (1. - uIce);
        diffuseColor.rgb += smoothstep(-1.4, .3, vBank) * .14;
        // Ice spreads from the banks, with cracks and drifted snow on top.
        float sheet = smoothstep(-.12, .12, uIce * 7. - 1.2 + vBank + (n21(vSpot.xz * .8) - .5) * 1.6);
        float crack = smoothstep(.035, .0, abs(n21(vSpot.xz * .7) - .5)) * .5;
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.66, .8, .88), vec3(.93, .96, 1.), smoothstep(.35, .7, n21(vSpot.xz * .45))) - crack * vec3(.3, .2, .12), sheet);
        diffuseColor.a = mix(diffuseColor.a, 1., sheet);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.52, .6, .66), uPlan * .85);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(normal + vec3(n21(vSpot.xz * 3. + uTime) - .5, n21(vSpot.zx * 3. - uTime) - .5, 0.) * .1);`,
      );
  };
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
};

const PAD: Readonly<Record<Zone, number>> = {
  residential: 0x8fbd5c,
  commercial: 0xa9adb8,
  industrial: 0x9a968f,
  park: 0x79b04c,
  service: 0xb4b7bf,
};
const VACANT: Readonly<Record<Zone, number>> = {
  residential: 0x9db86a,
  commercial: 0x8fa6b5,
  industrial: 0xc0aa6e,
  park: 0x79b04c,
  service: 0xb4b7bf,
};
const EARTH = 0x9c7f5c;
const SCORCHED = 0x4d4640;

const WEEDS = new Color(0x86ad55);
const blend = new Color();

const padColour = (lot: Lot): number => {
  if (lot.status === 'ruined') return SCORCHED;
  // Weeds take over the yards.
  if (lot.status === 'abandoned')
    return blend
      .set(PAD[lot.zone])
      .lerp(WEEDS, Math.min(1, 0.15 + lot.progress * 1.1))
      .getHex();
  if (lot.status === 'building') return lot.zone === 'park' ? PAD.park : EARTH;
  return lot.status === 'empty' ? VACANT[lot.zone] : PAD[lot.zone];
};

export const createGround = (seed: number, atmosphere: Atmosphere) => {
  const group = new Group();
  const geometry = new PlaneGeometry(1.98, 1.98).rotateX(-Math.PI / 2);
  const material = weathered(new MeshStandardMaterial({ roughness: 1 }), atmosphere);
  const pads = new InstancedMesh(geometry, material, (GRID * GRID) / 4);
  pads.receiveShadow = true;
  pads.frustumCulled = false;
  pads.count = 0;
  group.add(createLand(seed, atmosphere), createWater(seed, atmosphere), pads);
  const dummy = new Object3D();
  const colour = new Color();
  const update = (lots: readonly Lot[]): void => {
    lots.forEach((lot, i) => {
      dummy.position.set(lot.x + 1, 0.012, lot.z + 1);
      dummy.updateMatrix();
      pads.setMatrixAt(i, dummy.matrix);
      pads.setColorAt(i, colour.set(padColour(lot)));
    });
    pads.count = lots.length;
    pads.instanceMatrix.needsUpdate = true;
    if (pads.instanceColor) pads.instanceColor.needsUpdate = true;
  };
  return { group, update };
};

import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial } from 'three';
import { FAULT_REACH } from '../sim/disasters.ts';
import { clamp, hash, noise } from '../sim/random.ts';
import { heightAt } from '../sim/terrain.ts';
import type { CityState, Fault } from '../sim/types.ts';

const STEP = 0.45;
/** Days until the ground has been repaired. */
const HEALING = 540;
const SOIL = new Color(0x6d5138);
const DEPTHS = new Color(0x120d0a);

/** A jagged ribbon along the fault. Each vertex carries how far it stands off the middle line. */
const createCrack = (seed: number, fault: Fault): BufferGeometry => {
  const count = Math.floor((FAULT_REACH * 2) / STEP);
  const [cos, sin] = [Math.cos(fault.heading), Math.sin(fault.heading)];
  const power = (fault.magnitude - 4.5) / 2;
  const at = (i: number) => {
    const along = i * STEP - FAULT_REACH;
    const taper = Math.sqrt(Math.max(0, 1 - (along / FAULT_REACH) ** 2));
    const wander =
      (noise(seed + fault.day, i / 9, 1) - 0.5) * 3.2 + (hash(seed, fault.day, i, 821) - 0.5) * 0.55;
    const x = fault.x + cos * along - sin * wander;
    const z = fault.z + sin * along + cos * wander;
    const width = taper * power * (0.16 + hash(seed, fault.day, i, 822) * 0.34);
    return { x, z, width, height: heightAt(seed, x, z) };
  };
  const points = Array.from({ length: count + 1 }, (_, i) => at(i));
  // Across the crack: soil, edge, middle, edge, soil.
  const rails = [-1.9, -1, 0, 1, 1.9];
  const position = points.flatMap((p) =>
    rails.flatMap((r) => [p.x, p.height + (Math.abs(r) > 1 ? 0.04 : 0.047), p.z]),
  );
  const spread = points.flatMap((p) => rails.flatMap((r) => [-sin * r * p.width, cos * r * p.width]));
  const colour = points.flatMap(() => rails.flatMap((r) => (Math.abs(r) > 1 ? SOIL : DEPTHS).toArray()));
  const index = points.slice(1).flatMap((point, i) => {
    // The crack stops at the river.
    if (point.height < -0.05 || (points[i]?.height ?? 0) < -0.05) return [];
    return rails.slice(1).flatMap((_, r) => {
      const [a, b] = [i * rails.length + r, (i + 1) * rails.length + r];
      return [a, a + 1, b, b, a + 1, b + 1];
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('spread', new BufferAttribute(new Float32Array(spread), 2));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  geometry.setAttribute(
    'normal',
    new BufferAttribute(
      Float32Array.from({ length: position.length }, (_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  geometry.setIndex(index);
  return geometry;
};

/** Draws the scar of the last earthquake, opening during the shock and healing over the years. */
export const createFaultView = (seed: number) => {
  const group = new Group();
  const uOpen = { value: 0 };
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: 2 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOpen = uOpen;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 spread; uniform float uOpen;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.xz += spread * uOpen;');
  };
  let mesh: Mesh | undefined;
  let shown = -1;
  const update = (state: CityState, ahead: number): void => {
    const { fault, day } = state;
    const age = fault ? day - fault.day + ahead : HEALING;
    if (fault && age < HEALING && shown !== fault.day) {
      if (mesh) {
        group.remove(mesh);
        mesh.geometry.dispose();
      }
      mesh = new Mesh(createCrack(seed, fault), material);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
      shown = fault.day;
    }
    group.visible = age < HEALING;
    uOpen.value = clamp(age / 5, 0, 1) * clamp((HEALING - age) / 300, 0, 1);
  };
  return { group, update };
};

import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial } from 'three';
import { GRID } from '../config.ts';
import { FAULT_REACH, faultLine, OPENING_DAYS } from '../sim/fault.ts';
import { cellsOf } from '../sim/lots.ts';
import { clamp } from '../sim/random.ts';
import { heightAt } from '../sim/terrain.ts';
import type { CityState, Fault } from '../sim/types.ts';

/** Days until the open country has closed up again. Roads and plots are filled in as they are mended. */
const HEALING = 540;
const SOIL = new Color(0x6d5138);
const DEPTHS = new Color(0x0d0907);
// Across the crack: soil, edge, middle, edge, soil.
const RAILS = [-1.8, -1, 0, 1, 1.8];

/** A jagged ribbon along the fault. Each vertex carries how far it stands off the middle line. */
const createCrack = (seed: number, fault: Fault): BufferGeometry => {
  const [cos, sin] = [Math.cos(fault.heading), Math.sin(fault.heading)];
  const points = faultLine(seed, fault).map((p) => ({ ...p, height: heightAt(seed, p.x, p.z) }));
  const position = points.flatMap((p) =>
    RAILS.flatMap((r) => [p.x, p.height + (Math.abs(r) > 1 ? 0.04 : 0.047), p.z]),
  );
  const spread = points.flatMap((p) =>
    RAILS.flatMap((r) => [-sin * r * p.width, cos * r * p.width, p.along]),
  );
  const colour = points.flatMap(() => RAILS.flatMap((r) => (Math.abs(r) > 1 ? SOIL : DEPTHS).toArray()));
  const index = points.slice(1).flatMap((point, i) => {
    // The crack stops at the river.
    if (point.height < -0.05 || (points[i]?.height ?? 0) < -0.05) return [];
    return RAILS.slice(1).flatMap((_, r) => {
      const [a, b] = [i * RAILS.length + r, (i + 1) * RAILS.length + r];
      return [a, a + 1, b, b, a + 1, b + 1];
    });
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('spread', new BufferAttribute(new Float32Array(spread), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colour), 3));
  geometry.setAttribute(
    'gape',
    new BufferAttribute(new Float32Array(points.length * RAILS.length).fill(1), 1),
  );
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

/** Draws the last earthquake's crack, opening from the epicentre and closing where it is mended. */
export const createFaultView = (seed: number) => {
  const group = new Group();
  const uniforms = { uReach: { value: 0 }, uFade: { value: 1 } };
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 1, side: 2 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute vec3 spread; attribute float gape; uniform float uReach, uFade;',
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.xz += spread.xy * gape * uFade * clamp((uReach - spread.z) / 5., 0., 1.);`,
      );
  };
  let mesh: Mesh | undefined;
  let shown = -1;
  let seen: Pick<CityState, 'broken' | 'lots' | 'roads'> | undefined;

  /** Closes the crack under mended roads and rebuilt plots. */
  const mend = (state: CityState, fault: Fault): void => {
    const gape = mesh?.geometry.getAttribute('gape');
    if (!gape) return;
    const torn = new Map(state.broken.map(({ cell, repair }) => [cell, 1 - repair]));
    const roads = new Set(state.roads);
    const built = new Set(
      state.lots.filter((lot) => lot.status === 'active' || lot.status === 'building').flatMap(cellsOf),
    );
    const settled = state.day - fault.day > OPENING_DAYS + 1;
    faultLine(seed, fault).forEach(({ x, z }, i) => {
      const cell = Math.floor(z) * GRID + Math.floor(x);
      const open = !settled ? 1 : roads.has(cell) ? (torn.get(cell) ?? 0) : built.has(cell) ? 0 : 1;
      for (let r = 0; r < RAILS.length; r += 1) gape.setX(i * RAILS.length + r, open);
    });
    gape.needsUpdate = true;
  };

  const update = (state: CityState, ahead: number): void => {
    const { fault, day } = state;
    const age = fault ? day - fault.day + ahead : HEALING;
    group.visible = age < HEALING;
    if (!fault || age >= HEALING) return;
    if (shown !== fault.day) {
      if (mesh) {
        group.remove(mesh);
        mesh.geometry.dispose();
      }
      mesh = new Mesh(createCrack(seed, fault), material);
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      group.add(mesh);
      shown = fault.day;
      seen = undefined;
    }
    if (
      seen?.broken !== state.broken ||
      seen.roads !== state.roads ||
      seen.lots.length !== state.lots.length ||
      day % 5 === 0
    ) {
      mend(state, fault);
      seen = state;
    }
    uniforms.uReach.value = clamp(age / OPENING_DAYS, 0, 1) * (FAULT_REACH + 5);
    uniforms.uFade.value = clamp((HEALING - age) / 300, 0, 1);
  };
  return { group, update };
};

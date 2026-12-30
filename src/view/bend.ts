import { ShaderChunk } from 'three';
import { GRID } from '../config.ts';
import { isVaried } from '../sim/landscape.ts';
import { hash } from '../sim/random.ts';
import { layoutOf } from '../sim/streetplan.ts';

/** Curves the whole map as it is drawn. The simulation keeps its square tiles. */
export interface Bend {
  readonly isStraight: boolean;
  /** Where a place on the square map is drawn. */
  readonly to: (x: number, z: number) => readonly [number, number];
  /** Which place on the square map is drawn here. */
  readonly from: (x: number, z: number) => readonly [number, number];
  /** The same curve for shaders, as `vec2 bend(vec2)`. */
  readonly glsl: string;
}

const CENTRE = GRID / 2;
/** Beyond this many tiles from the centre the sweep stops growing, so that the hills never fold over. */
const REACH = 55;

const STRAIGHT: Bend = {
  isStraight: true,
  to: (x, z) => [x, z],
  from: (x, z) => [x, z],
  glsl: 'vec2 bend(vec2 p){ return p; }',
};

const float = (value: number): string => value.toExponential(8);
const pair = (values: readonly [number, number]): string => `vec2(${values.map(float).join()})`;

export const createBend = (seed: number): Bend => {
  if (!isVaried(seed)) return STRAIGHT;
  const layout = layoutOf(seed);
  if (layout === 'grid') return STRAIGHT;
  const roll = (salt: number): number => hash(seed, salt, 991);
  const between = (low: number, high: number, salt: number): number => low + (high - low) * roll(salt);
  const polar = (size: number, salt: number): readonly [number, number] => {
    const angle = roll(salt) * Math.PI * 2;
    return [Math.cos(angle) * size, Math.sin(angle) * size];
  };
  const isOld = layout === 'old';
  // Two wide sweeps that keep corners square, and waves that wind the streets.
  const sweep = polar(isOld ? 0.0026 : 0.0036, 1);
  const swirl = polar(0.00002, 2);
  const pace = [between(0.1, 0.15, 3), between(0.1, 0.15, 4)] as const;
  const start = [roll(5) * 6.28, roll(6) * 6.28] as const;
  const slope = isOld ? 0.24 : 0.14;
  const size = [slope / pace[0], slope / pace[1]] as const;

  const to = (x: number, z: number): readonly [number, number] => {
    const [u, v] = [x - CENTRE, z - CENTRE];
    const far = (u * u + v * v) / REACH ** 2;
    const fade = 1 / Math.sqrt(1 + far * far);
    const [u2, v2] = [(u * u - v * v) * fade, 2 * u * v * fade];
    const root = Math.sqrt(fade);
    const [u3, v3] = [(u2 * u - v2 * v) * root, (u2 * v + v2 * u) * root];
    return [
      x +
        sweep[0] * u2 -
        sweep[1] * v2 +
        swirl[0] * u3 -
        swirl[1] * v3 +
        size[0] * (Math.sin(v * pace[0] + start[0]) - Math.sin(start[0])),
      z +
        sweep[0] * v2 +
        sweep[1] * u2 +
        swirl[0] * v3 +
        swirl[1] * u3 +
        size[1] * (Math.sin(u * pace[1] + start[1]) - Math.sin(start[1])),
    ];
  };

  // The map never moves a place as fast as you move across it, so repeating this closes in on the answer.
  const from = (x: number, z: number): readonly [number, number] => {
    let [px, pz] = [x, z];
    for (let i = 0; i < 40; i += 1) {
      const [bx, bz] = to(px, pz);
      px += x - bx;
      pz += z - bz;
      if (Math.abs(x - bx) + Math.abs(z - bz) < 1e-5) break;
    }
    return [px, pz];
  };

  const glsl = /* glsl */ `
vec2 bendTurn(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 bend(vec2 p){
  vec2 w = p - ${float(CENTRE)}; float far = dot(w, w) / ${float(REACH ** 2)}; float fade = inversesqrt(1. + far * far);
  vec2 two = bendTurn(w, w) * fade; vec2 three = bendTurn(two, w) * sqrt(fade);
  return p + bendTurn(${pair(sweep)}, two) + bendTurn(${pair(swirl)}, three)
    + ${pair(size)} * (sin(w.yx * ${pair(pace)} + ${pair(start)}) - sin(${pair(start)}));
}`;
  return { isStraight: false, to, from, glsl };
};

const swap = (chunk: 'project_vertex' | 'worldpos_vertex', line: string, next: string): void => {
  if (ShaderChunk[chunk].includes(next)) return;
  if (!ShaderChunk[chunk].includes(line)) throw new Error(`Three.js has changed ${chunk}`);
  ShaderChunk[chunk] = ShaderChunk[chunk].replace(line, next);
};

/**
 * Puts the curve into the steps that every material shares. Call it once, before making any materials.
 * A page only ever shows one city, so there is only ever one curve.
 */
export const installBend = ({ glsl, isStraight }: Bend): void => {
  ShaderChunk.common += `\n${glsl}\nvec3 bend(vec3 p){ p.xz = bend(p.xz); return p; }\n`;
  if (isStraight) return;
  swap(
    'project_vertex',
    'mvPosition = modelViewMatrix * mvPosition;',
    'mvPosition = modelMatrix * mvPosition; mvPosition.xyz = bend(mvPosition.xyz); mvPosition = viewMatrix * mvPosition;',
  );
  swap(
    'worldpos_vertex',
    'worldPosition = modelMatrix * worldPosition;',
    'worldPosition = modelMatrix * worldPosition; worldPosition.xyz = bend(worldPosition.xyz);',
  );
  // Walls turn with the street, so their light and shade must too.
  ShaderChunk.defaultnormal_vertex += /* glsl */ `
{
  vec4 spot = vec4(position, 1.);
  #ifdef USE_INSTANCING
    spot = instanceMatrix * spot;
  #endif
  spot = modelMatrix * spot;
  vec2 along = normalize(bend(spot.xz + vec2(.5, 0.)) - bend(spot.xz - vec2(.5, 0.)));
  vec3 facing = transformedNormal * mat3(viewMatrix);
  facing.xz = mat2(along.x, along.y, -along.y, along.x) * facing.xz;
  transformedNormal = mat3(viewMatrix) * facing;
}
`;
};

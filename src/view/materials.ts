import {
  DataTexture,
  type IUniform,
  LinearFilter,
  type MeshStandardMaterial,
  RGFormat,
  type Texture,
  Vector3,
} from 'three';
import { GRID } from '../config.ts';
import { MARGIN, PATCH, PATCHES_ACROSS } from '../sim/forest.ts';
import { planMap } from './plan.ts';

/** Values shared by every material, so weather and time of day touch the whole scene at once. */
export interface Atmosphere {
  readonly uTime: IUniform<number>;
  readonly uNight: IUniform<number>;
  readonly uSnow: IUniform<number>;
  readonly uCloud: IUniform<number>;
  readonly uWet: IUniform<number>;
  readonly uRiver: IUniform<number>;
  /** Ice on the river, 0 to 1. */
  readonly uIce: IUniform<number>;
  /** Grass and leaves scorched by heat or drought, 0 to 1. */
  readonly uDry: IUniform<number>;
  readonly uCentre: IUniform<Vector3>;
  /** Street lighting, from 1 down to 0 as a town empties. */
  readonly uPower: IUniform<number>;
  /** How hard the ground is shaking. */
  readonly uShake: IUniform<number>;
  /** The woods: red is how scorched each patch is, green how fiercely it burns. */
  readonly uBurn: IUniform<DataTexture>;
  /** How far an overlay has replaced the usual colours, 0 to 1. */
  readonly uPlan: IUniform<number>;
  readonly uPlanMap: IUniform<DataTexture>;
}

const burnMap = (): DataTexture => {
  const map = new DataTexture(
    new Uint8Array(PATCHES_ACROSS ** 2 * 2),
    PATCHES_ACROSS,
    PATCHES_ACROSS,
    RGFormat,
  );
  map.magFilter = LinearFilter;
  map.minFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
};

export const createAtmosphere = (): Atmosphere => ({
  uTime: { value: 0 },
  uNight: { value: 0 },
  uSnow: { value: 0 },
  uCloud: { value: 0 },
  uWet: { value: 0 },
  uRiver: { value: 0 },
  uIce: { value: 0 },
  uDry: { value: 0 },
  uCentre: { value: new Vector3() },
  uPower: { value: 1 },
  uShake: { value: 0 },
  uBurn: { value: burnMap() },
  uPlan: { value: 0 },
  uPlanMap: { value: planMap() },
});

export const NOISE = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n21(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1,0)), f.x), mix(h21(i + vec2(0,1)), h21(i + vec2(1,1)), f.x), f.y); }
`;

/** Adds lying snow, drifting cloud shadow, wet darkening and, for buildings, windows that light at night. */
export const weathered = (
  material: MeshStandardMaterial,
  atmosphere: Atmosphere,
  {
    windows = false,
    skins = [],
    scorch = false,
  }: { readonly windows?: boolean; readonly skins?: readonly Texture[]; readonly scorch?: boolean } = {},
): MeshStandardMaterial => {
  material.onBeforeCompile = (shader) => {
    Object.assign(
      shader.uniforms,
      atmosphere,
      Object.fromEntries(skins.map((value, i) => [`skin${i}`, { value }])),
    );
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vSpot; varying vec3 vFace;
uniform float uTime, uShake;
${skins.length > 0 ? 'attribute float skin; varying float vSkin;' : ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `#ifdef USE_INSTANCING
          float sway = uShake * transformed.y * .05;
          transformed.x += sin(uTime * 17. + instanceMatrix[3].x * .9) * sway;
          transformed.z += cos(uTime * 14. + instanceMatrix[3].z * .8) * sway;
        #endif
        #include <project_vertex>
        mat4 place = modelMatrix;
        #ifdef USE_INSTANCING
          place = modelMatrix * instanceMatrix;
        #endif
        vSpot = (place * vec4(transformed, 1.)).xyz;
        vFace = mat3(place) * objectNormal;
        ${skins.length > 0 ? 'vSkin = skin;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vSpot; varying vec3 vFace;
        uniform float uTime, uNight, uSnow, uCloud, uWet, uShake, uDry, uPlan;
        uniform sampler2D uPlanMap;
        ${scorch ? 'uniform sampler2D uBurn;' : ''}
        ${skins.length > 0 ? 'varying float vSkin;' : ''}
        ${skins.map((_, i) => `uniform sampler2D skin${i};`).join(' ')}
        float glow = 0.;
        ${NOISE}`,
      )
      .replace(
        '#include <map_fragment>',
        skins.length > 0
          ? `vec4 paint = texture2D(map, vMapUv);
        ${skins.map((_, i) => `if (vSkin > ${i}.5) paint = texture2D(skin${i}, vMapUv);`).join('\n        ')}
        diffuseColor *= paint;`
          : '#include <map_fragment>',
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float up = normalize(vFace).y;
        ${
          windows
            ? `float glass = smoothstep(.3, .5, 1. - diffuseColor.r / max(diffuseColor.b, .001)) * smoothstep(.3, .42, diffuseColor.b) * (1. - smoothstep(.3, .6, abs(up)));
        vec3 room = floor(vSpot * vec3(3.1, 2.45, 3.1) + .13);
        float lit = h21(room.xz + room.y * 7.7);
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_COLOR_ALPHA )
          // Shut and unpowered buildings are tinted darker, and their windows stay unlit.
          lit *= step(.62, vColor.g);
        #endif
        glow = glass * step(uShake * 1.3 * h21(room.xy + floor(uTime * 7.)), lit * .8) * step(.5, lit) * (.45 + .55 * fract(lit * 9.));`
            : ''
        }
        // Anything greener than it is red or blue turns to straw.
        float leaf = smoothstep(.04, .2, diffuseColor.g - max(diffuseColor.b, diffuseColor.r * .72));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .47, .2) * (.55 + diffuseColor.g), leaf * uDry * (.55 + .45 * n21(vSpot.xz * .35)));
        diffuseColor.rgb *= 1. - uCloud * .38 * smoothstep(.42, .68, n21(vSpot.xz * .055 + uTime * vec2(.06, .02)));
        diffuseColor.rgb *= 1. - uWet * .22;
        ${
          scorch
            ? `vec2 burn = texture2D(uBurn, (vSpot.xz + ${MARGIN}.) / ${(PATCHES_ACROSS * PATCH).toFixed(1)}).rg;
        float ash = burn.r * (.72 + .5 * n21(vSpot.xz * 1.3));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.045, .038, .034), clamp(ash, 0., .92));
        float ember = n21(vSpot.xz * 5. + uTime * .6) * .6 + n21(vSpot.xz * 13. - uTime * .9) * .4;
        glow = burn.g * smoothstep(.5, .82, ember);`
            : ''
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .94, 1.), uSnow * smoothstep(.5, .85, up) * (.75 + .25 * n21(vSpot.xz * 3.)));
        // An overlay turns the scene to pale grey and colours each plot, keeping enough shade to read shapes by.
        vec2 tile = vSpot.xz / ${GRID.toFixed(1)};
        vec4 mark = texture2D(uPlanMap, tile) * step(0., min(tile.x, tile.y)) * step(max(tile.x, tile.y), 1.);
        float shade = dot(diffuseColor.rgb, vec3(.3, .59, .11));
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.3 + .4 * shade), mark.rgb * (.8 + .4 * shade), step(.5, mark.a)), uPlan);
        glow *= 1. - uPlan;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += ${scorch ? 'glow * vec3(1., .26, .03) * 1.5' : 'glow * uNight * vec3(1., .62, .24) * .8'};`,
      );
  };
  material.customProgramCacheKey = () => `weathered-${windows}-${skins.length}-${scorch}`;
  return material;
};

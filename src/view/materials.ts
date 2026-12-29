import { type IUniform, type MeshStandardMaterial, type Texture, Vector3 } from 'three';

/** Values shared by every material, so weather and time of day touch the whole scene at once. */
export interface Atmosphere {
  readonly uTime: IUniform<number>;
  readonly uNight: IUniform<number>;
  readonly uSnow: IUniform<number>;
  readonly uCloud: IUniform<number>;
  readonly uWet: IUniform<number>;
  readonly uRiver: IUniform<number>;
  readonly uCentre: IUniform<Vector3>;
}

export const createAtmosphere = (): Atmosphere => ({
  uTime: { value: 0 },
  uNight: { value: 0 },
  uSnow: { value: 0 },
  uCloud: { value: 0 },
  uWet: { value: 0 },
  uRiver: { value: 0 },
  uCentre: { value: new Vector3() },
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
  { windows = false, skins = [] }: { readonly windows?: boolean; readonly skins?: readonly Texture[] } = {},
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
${skins.length > 0 ? 'attribute float skin; varying float vSkin;' : ''}`,
      )
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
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
        uniform float uTime, uNight, uSnow, uCloud, uWet;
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
        glow = glass * step(.5, lit) * (.45 + .55 * fract(lit * 9.));`
            : ''
        }
        diffuseColor.rgb *= 1. - uCloud * .38 * smoothstep(.42, .68, n21(vSpot.xz * .055 + uTime * vec2(.06, .02)));
        diffuseColor.rgb *= 1. - uWet * .22;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9, .94, 1.), uSnow * smoothstep(.5, .85, up) * (.75 + .25 * n21(vSpot.xz * 3.)));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += glow * uNight * vec3(1., .62, .24) * .8;`,
      );
  };
  material.customProgramCacheKey = () => `weathered-${windows}-${skins.length}`;
  return material;
};

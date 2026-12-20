/**
 * Sun and air shared by the sky, the sea and every material, so the whole scene agrees on where the light comes
 * from and how distance looks. Importing this module replaces Three.js' flat fog with:
 *  - a light haze that starts close by and lies thickest just above the water,
 *  - the old far fog that hides the edge of the sea,
 *  - air that glows warm towards the sun and stays blue away from it.
 */
import { ShaderChunk, Vector3 } from 'three';

/** Where the light falls from: the left and slightly behind the camera, so it rakes across the textures. */
export const SUN_DIR = new Vector3(-0.7, 0.6, 0.52).normalize();

/**
 * Where the sun is seen. The sailing camera always looks north and only shows the lowest 8 degrees of sky, so the
 * disc hangs low on the left there; SUN_DIR keeps the same side but shines from higher up and lights the fronts.
 */
export const SUN_SKY = new Vector3(-0.4, 0.092, -0.91).normalize();

/** The fog colour is also the sky's horizon. */
export const FOG = { color: '#c6e3ec', near: 80, far: 215 };

const g3 = (v: Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;

/** GLSL shared by everything that shows air. Colours are in display space, like Three.js' own fog. */
export const AIR_GLSL = /* glsl */ `
  const vec3 AIR_SUN = ${g3(SUN_SKY)};
  // Warm glow around the sun; it dies out when the storm darkens the air.
  vec3 airTint(vec3 col, vec3 dir) {
    float s = max(dot(normalize(dir * vec3(1.0, 1.6, 1.0)), AIR_SUN), 0.0);
    float glow = (0.5 * pow(s, 5.0) + 0.4 * pow(s, 30.0)) * smoothstep(0.35, 0.85, col.g);
    return mix(col, vec3(1.0, 0.925, 0.79), glow);
  }
  float airAmount(float depth, float near, float far, float height) {
    float haze = 0.3 * smoothstep(8.0, near * 1.5, depth) * exp(-max(height, 0.0) * 0.07);
    return 1.0 - (1.0 - smoothstep(near, far, depth)) * (1.0 - haze);
  }
`;

ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogView;
#endif`;

ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogView = mvPosition.xyz;
#endif`;

ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogNear;
  uniform float fogFar;
  varying vec3 vFogView;
  ${AIR_GLSL}
#endif`;

ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  vec3 fogDir = vFogView * mat3(viewMatrix); // back to world space
  float fogFactor = airAmount(-vFogView.z, fogNear, fogFar, cameraPosition.y + fogDir.y);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, airTint(fogColor, normalize(fogDir)), fogFactor);
#endif`;

/**
 * Sun and air shared by the sky, the sea and every material, so the whole scene agrees on where the light comes
 * from and how distance looks. Importing this module replaces Three.js' flat fog with:
 *  - a light haze that starts close by and lies thickest just above the water,
 *  - the old far fog that hides the edge of the sea,
 *  - air that glows warm towards the sun and stays blue away from it.
 * The values change with the time of day (daytime.ts).
 */
import { ShaderChunk, ShaderLib, Vector3 } from 'three';

/** Where the light falls from. By day: the left and slightly behind the camera, so it rakes across the textures. */
export const SUN_DIR = new Vector3(-0.7, 0.6, 0.52).normalize();

/** The fog colour of a clear day; it is also the sky's horizon. */
export const FOG = { color: '#c6e3ec', near: 80, far: 215 };

/**
 * Shared by reference: `Float32Array`s survive the copy Three.js makes of its built-in uniforms, so writing to these
 * once reaches every material.
 *  - airSun: where the sun (at night the moon) is seen,
 *  - airGlow: colour (display space) and strength of the glow around it,
 *  - beaconAt, beaconDir: lamp of the lighthouse and its strength, and where one of its two beams points.
 */
export const AIR = {
  sun: new Float32Array([-0.4, 0.092, -0.91]),
  glow: new Float32Array([1, 0.925, 0.79, 1]),
  beacon: new Float32Array([0, 9, 0, 0]),
  beaconDir: new Float32Array([1, 0, 0]),
};
export const AIR_UNIFORMS = { airSun: { value: AIR.sun }, airGlow: { value: AIR.glow }, beaconAt: { value: AIR.beacon }, beaconDir: { value: AIR.beaconDir } };

/** GLSL shared by everything that shows air. Colours are in display space, like Three.js' own fog. */
export const AIR_GLSL = /* glsl */ `
  uniform vec3 airSun;
  uniform vec4 airGlow;
  uniform vec4 beaconAt;
  uniform vec3 beaconDir;
  // Glow around the sun; its strength drops when the storm darkens the air.
  vec3 airTint(vec3 col, vec3 dir) {
    float s = max(dot(normalize(dir * vec3(1.0, 1.6, 1.0)), airSun), 0.0);
    return mix(col, airGlow.rgb, min(1.0, (0.5 * pow(s, 5.0) + 0.4 * pow(s, 30.0)) * airGlow.w));
  }
  // Light from the lighthouse: two narrow beams, back to back, both tilted down at the sea.
  float beaconLight(vec3 at) {
    if (beaconAt.w < 0.01) return 0.0;
    vec3 v = at - beaconAt.xyz;
    float d = length(v);
    vec3 dir = beaconDir;
    if (dot(v.xz, dir.xz) < 0.0) dir.xz = -dir.xz;
    return beaconAt.w * exp((dot(v, dir) / d - 1.0) * 260.0) * smoothstep(4.0, 16.0, d) / (1.0 + d * d * 0.00025);
  }
  float airAmount(float depth, float near, float far, float height) {
    float haze = 0.3 * smoothstep(8.0, near * 1.5, depth) * exp(-max(height, 0.0) * 0.07);
    return 1.0 - (1.0 - smoothstep(near, far, depth)) * (1.0 - haze);
  }
`;

for (const shader of Object.values(ShaderLib)) if ('fogColor' in shader.uniforms) Object.assign(shader.uniforms, AIR_UNIFORMS);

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
  gl_FragColor.rgb *= 1.0 + vec3(2.7, 2.4, 1.8) * beaconLight(cameraPosition + fogDir);
  float fogFactor = airAmount(-vFogView.z, fogNear, fogFar, cameraPosition.y + fogDir.y);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, airTint(fogColor, normalize(fogDir)), fogFactor);
#endif`;

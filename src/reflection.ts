/**
 * Mirror image of the islands, the monument and the ship in the sea (full version only). A second camera below the
 * water draws the objects on REFLECT_LAYER into a small texture every other frame; the sea shader bends it with its waves.
 */
import { Camera, LinearFilter, Matrix4, PerspectiveCamera, Plane, SRGBColorSpace, Vector3, Vector4, WebGLRenderTarget, type Object3D, type Scene, type WebGLRenderer } from 'three';

export const REFLECT_LAYER = 1;

/** Puts an object and everything in it on the mirror layer (on top of the normal one). */
export const reflective = (root: Object3D) => root.traverse((o) => o.layers.enable(REFLECT_LAYER));

export function createReflection(height = 440) {
  const target = new WebGLRenderTarget(1, height, { minFilter: LinearFilter, magFilter: LinearFilter });
  // Drawn in display space like the screen itself, so every material can reuse the shader it already has.
  target.texture.colorSpace = SRGBColorSpace;
  (target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true;
  const eye = new PerspectiveCamera();
  eye.layers.set(REFLECT_LAYER);
  const matrix = new Matrix4();
  const forward = new Vector3();
  const plane = new Plane();
  const clip = new Vector4();
  const q = new Vector4();
  const bias = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  let frame = 0;

  return {
    texture: target.texture,
    /** World position on the sea → texture coordinates (projective). */
    matrix,
    render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
      if (frame++ % 2) return;
      const w = Math.round(height * camera.aspect);
      if (target.width !== w) target.setSize(w, height);
      camera.updateMatrixWorld();
      camera.getWorldDirection(forward);
      eye.position.set(camera.position.x, -camera.position.y, camera.position.z);
      eye.up.set(0, 1, 0);
      eye.lookAt(eye.position.x + forward.x, eye.position.y - forward.y, eye.position.z + forward.z);
      eye.near = camera.near;
      eye.far = 190;
      eye.fov = camera.fov;
      eye.aspect = camera.aspect;
      eye.updateProjectionMatrix();
      eye.updateMatrixWorld();
      matrix.copy(bias).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

      // Cut away everything below the water: the near plane becomes the sea (Lengyel's oblique near plane).
      plane.set(new Vector3(0, 1, 0), 0.05).applyMatrix4(eye.matrixWorldInverse);
      clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
      const p = eye.projectionMatrix.elements;
      q.set((Math.sign(clip.x) + p[8]) / p[0], (Math.sign(clip.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
      clip.multiplyScalar(2 / clip.dot(q));
      p[2] = clip.x;
      p[6] = clip.y;
      p[10] = clip.z + 1;
      p[14] = clip.w;
      eye.projectionMatrixInverse.copy(eye.projectionMatrix).invert();

      const background = scene.background;
      const alpha = renderer.getClearAlpha();
      const shadows = renderer.shadowMap.needsUpdate;
      scene.background = null;
      renderer.setClearAlpha(0);
      renderer.shadowMap.needsUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, eye as Camera);
      renderer.setRenderTarget(null);
      renderer.setClearAlpha(alpha);
      renderer.shadowMap.needsUpdate = shadows;
      scene.background = background;
    },
  };
}

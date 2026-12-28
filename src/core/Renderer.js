import * as THREE from 'three';

/**
 * Persistent WebGLRenderer wrapper.
 * Architecture invariant: maintain ONE persistent WebGLRenderer across scene transitions.
 */
export class PersistentRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });

    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this._onResize = this._handleResize.bind(this);
    this._camera = null;
    window.addEventListener('resize', this._onResize);
  }

  attachCamera(camera) {
    this._camera = camera;
    this._handleResize();
  }

  _handleResize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);

    if (this._camera) {
      this._camera.aspect = width / Math.max(height, 1);
      this._camera.updateProjectionMatrix();
    }
  }

  render(scene, camera) {
    this.renderer.render(scene, camera);
  }

  get info() {
    return this.renderer.info;
  }

  dispose() {
    window.removeEventListener('resize', this._onResize);
    this.renderer.dispose();
  }
}

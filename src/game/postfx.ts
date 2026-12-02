import * as THREE from 'three';
import {
  BloomEffect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, SMAAEffect, VignetteEffect,
} from 'postprocessing';

/**
 * Screen effects: bloom makes muzzle flashes, tracers, pickups and explosions glow,
 * a touch of saturation and a soft vignette give the picture its mood.
 */
export class PostFX {
  enabled = true;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private effectPass: EffectPass;
  private cam = new THREE.PerspectiveCamera();

  constructor(private renderer: THREE.WebGLRenderer) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
    this.renderPass = new RenderPass(new THREE.Scene(), this.cam);
    const bloom = new BloomEffect({ luminanceThreshold: 1.05, luminanceSmoothing: 0.25, intensity: 1.1, mipmapBlur: true, radius: 0.7 });
    const hue = new HueSaturationEffect({ saturation: 0.12 });
    const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.38 });
    this.effectPass = new EffectPass(this.cam, new SMAAEffect(), bloom, hue, vignette);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.effectPass);
  }

  setSize(w: number, h: number): void {
    this.composer.setSize(w, h, false);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, dt: number): void {
    if (!this.enabled) {
      this.renderer.render(scene, camera);
      return;
    }
    this.renderPass.mainScene = scene;
    this.renderPass.mainCamera = camera;
    this.effectPass.mainCamera = camera;
    this.composer.render(dt);
  }
}

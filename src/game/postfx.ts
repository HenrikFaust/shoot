import * as THREE from 'three';
import {
  BloomEffect, BrightnessContrastEffect, DepthOfFieldEffect, EffectComposer, EffectPass, HueSaturationEffect, RenderPass, SMAAEffect, VignetteEffect,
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
  private dof: DepthOfFieldEffect;
  private dofPass: EffectPass;
  /** blur the background in menus so the crew pops (0 = off) */
  focus = 0;
  /** menus get less bloom and a slightly darker, punchier picture than matches */
  menu = false;
  private bloom!: BloomEffect;
  private bc!: BrightnessContrastEffect;

  constructor(private renderer: THREE.WebGLRenderer) {
    this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType });
    this.renderPass = new RenderPass(new THREE.Scene(), this.cam);
    const bloom = new BloomEffect({ luminanceThreshold: 1.05, luminanceSmoothing: 0.25, intensity: 1.1, mipmapBlur: true, radius: 0.7 });
    this.bloom = bloom;
    this.bc = new BrightnessContrastEffect({ brightness: 0, contrast: 0 });
    const hue = new HueSaturationEffect({ saturation: 0.12 });
    const vignette = new VignetteEffect({ offset: 0.32, darkness: 0.38 });
    this.effectPass = new EffectPass(this.cam, new SMAAEffect(), bloom, this.bc, hue, vignette);
    this.dof = new DepthOfFieldEffect(this.cam, { worldFocusDistance: 7, worldFocusRange: 5, bokehScale: 1.4 });
    this.dofPass = new EffectPass(this.cam, this.dof);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.dofPass);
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
    this.dofPass.mainCamera = camera;
    this.dofPass.enabled = this.focus > 0;
    this.bloom.intensity = this.menu ? 0.35 : 1.1;
    this.bc.brightness = this.menu ? -0.07 : 0;
    this.bc.contrast = this.menu ? 0.1 : 0;
    if (this.focus > 0) {
      this.dof.cocMaterial.worldFocusDistance = this.focus;
      // gentle: the animated map scenery behind the crew should still read
      this.dof.cocMaterial.worldFocusRange = this.focus * 1.5;
    }
    this.composer.render(dt);
  }
}

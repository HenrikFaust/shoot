import { Vector2 } from 'three';

type Side = 'move' | 'aim';
const STICK_R = 60;

/** Keyboard + mouse on desktop, two virtual sticks on touch screens. */
export class Input {
  readonly isTouch: boolean;
  mouseX = 0;
  mouseY = 0;
  mouseDown = false;
  mouseActive = false;
  /** right stick, y = screen down (= world +z) */
  readonly aimStick = new Vector2();
  aimActive = false;
  onPause: () => void = () => {};

  private moveStick = new Vector2();
  private keys = new Set<string>();
  private reloadQueued = false;
  private superQueued = false;
  private grenadeQueued = false;
  private tapFireQueued = false;
  private lastTouch = 0;
  private ids: Record<Side, number | null> = { move: null, aim: null };
  private origin: Record<Side, { x: number; y: number; t: number; maxLen: number }> = {
    move: { x: 0, y: 0, t: 0, maxLen: 0 },
    aim: { x: 0, y: 0, t: 0, maxLen: 0 },
  };
  private els: Record<Side, HTMLElement>;

  constructor(touchLayer: HTMLElement, stickL: HTMLElement, stickR: HTMLElement, reloadBtn: HTMLElement) {
    this.isTouch = window.matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
    this.els = { move: stickL, aim: stickR };

    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'KeyR') this.reloadQueued = true;
      if (e.code === 'KeyE' || e.code === 'KeyQ' || e.code === 'Space') this.superQueued = true;
      if (e.code === 'KeyG' || e.code === 'KeyF') this.grenadeQueued = true;
      if (e.code === 'Escape' || e.code === 'KeyP') this.onPause();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });

    const touchedRecently = () => performance.now() - this.lastTouch < 1000;
    window.addEventListener('mousemove', (e) => {
      if (touchedRecently()) return;
      this.mouseX = e.clientX;
      this.mouseY = e.clientY;
      this.mouseActive = true;
    });
    window.addEventListener('mousedown', (e) => {
      if (!touchedRecently() && e.button === 2) this.superQueued = true;
      if (touchedRecently() || e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest('button, .screen')) return;
      this.mouseDown = true;
    });
    window.addEventListener('mouseup', () => (this.mouseDown = false));
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    const opts = { passive: false } as const;
    touchLayer.addEventListener('touchstart', this.onTouchStart, opts);
    touchLayer.addEventListener('touchmove', this.onTouchMove, opts);
    touchLayer.addEventListener('touchend', this.onTouchEnd, opts);
    touchLayer.addEventListener('touchcancel', this.onTouchEnd, opts);

    reloadBtn.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.reloadQueued = true;
    }, opts);
    reloadBtn.addEventListener('click', () => (this.reloadQueued = true));
  }

  private onTouchStart = (e: TouchEvent) => {
    e.preventDefault();
    this.lastTouch = performance.now();
    for (const t of Array.from(e.changedTouches)) {
      const side: Side = t.clientX < window.innerWidth / 2 ? 'move' : 'aim';
      if (this.ids[side] !== null) continue;
      this.ids[side] = t.identifier;
      this.origin[side] = { x: t.clientX, y: t.clientY, t: performance.now(), maxLen: 0 };
      const el = this.els[side];
      el.classList.add('active');
      el.style.left = `${t.clientX}px`;
      el.style.top = `${t.clientY}px`;
      if (side === 'aim') {
        this.aimActive = true;
        this.aimStick.set(0, 0);
      }
    }
  };

  private onTouchMove = (e: TouchEvent) => {
    e.preventDefault();
    this.lastTouch = performance.now();
    for (const t of Array.from(e.changedTouches)) {
      const side = this.sideOf(t.identifier);
      if (!side) continue;
      const o = this.origin[side];
      let dx = (t.clientX - o.x) / STICK_R;
      let dy = (t.clientY - o.y) / STICK_R;
      const len = Math.hypot(dx, dy);
      if (len > 1) {
        dx /= len;
        dy /= len;
      }
      o.maxLen = Math.max(o.maxLen, Math.min(1, len));
      (side === 'move' ? this.moveStick : this.aimStick).set(dx, dy);
      const knob = this.els[side].firstElementChild as HTMLElement;
      knob.style.transform = `translate(${dx * STICK_R}px, ${dy * STICK_R}px)`;
    }
  };

  private onTouchEnd = (e: TouchEvent) => {
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const side = this.sideOf(t.identifier);
      if (!side) continue;
      this.ids[side] = null;
      const el = this.els[side];
      el.classList.remove('active');
      el.style.left = el.style.top = '';
      (el.firstElementChild as HTMLElement).style.transform = '';
      if (side === 'move') this.moveStick.set(0, 0);
      else {
        const o = this.origin.aim;
        // quick tap on the right side = auto-aim shot
        if (performance.now() - o.t < 250 && o.maxLen < 0.3) this.tapFireQueued = true;
        this.aimActive = false;
        this.aimStick.set(0, 0);
      }
    }
  };

  private sideOf(id: number): Side | null {
    if (this.ids.move === id) return 'move';
    if (this.ids.aim === id) return 'aim';
    return null;
  }

  readMove(out: Vector2): Vector2 {
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const z = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    out.set(x + this.moveStick.x, z + this.moveStick.y);
    if (out.lengthSq() < 0.02) out.set(0, 0);
    if (out.lengthSq() > 1) out.normalize();
    return out;
  }

  mouseNdc(out: Vector2): Vector2 {
    return out.set((this.mouseX / window.innerWidth) * 2 - 1, -(this.mouseY / window.innerHeight) * 2 + 1);
  }

  consumeReload(): boolean {
    const r = this.reloadQueued;
    this.reloadQueued = false;
    return r;
  }

  consumeGrenade(): boolean {
    const r = this.grenadeQueued;
    this.grenadeQueued = false;
    return r;
  }

  bindGrenadeButton(el: HTMLElement): void {
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); this.grenadeQueued = true; }, { passive: false });
    el.addEventListener('click', () => (this.grenadeQueued = true));
  }

  consumeSuper(): boolean {
    const r = this.superQueued;
    this.superQueued = false;
    return r;
  }

  /** wires the on-screen super button */
  bindSuperButton(el: HTMLElement): void {
    el.addEventListener('touchstart', (e) => { e.preventDefault(); e.stopPropagation(); this.superQueued = true; }, { passive: false });
    el.addEventListener('click', () => (this.superQueued = true));
  }

  consumeTapFire(): boolean {
    const r = this.tapFireQueued;
    this.tapFireQueued = false;
    return r;
  }

  reset(): void {
    this.mouseDown = false;
    this.reloadQueued = false;
    this.tapFireQueued = false;
  }
}

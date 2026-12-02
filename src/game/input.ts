import { Vector2 } from 'three';
import { toLocal, viewport } from '../viewport';

type Side = 'move' | 'aim';
type AimBtn = 'grenade' | 'super';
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
  /** -1 none, 0/1 pick that slot, 2 toggle */
  private swapQueued = -1;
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
      if (e.code === 'Digit1') this.swapQueued = 0;
      if (e.code === 'Digit2') this.swapQueued = 1;
      if (e.code === 'KeyX' || e.code === 'Tab') {
        e.preventDefault();
        this.swapQueued = 2;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') this.onPause();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });

    // iOS sends fake mouse events after a long touch; only a real mouse (pointerType 'mouse') may aim
    const touchedRecently = () => performance.now() - this.lastTouch < 1000;
    const touchSeen = () => {
      this.lastTouch = performance.now();
      this.mouseActive = false;
      this.mouseDown = false;
    };
    window.addEventListener('touchstart', touchSeen, { capture: true, passive: true });
    window.addEventListener('touchend', touchSeen, { capture: true, passive: true });
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || touchedRecently()) return;
      [this.mouseX, this.mouseY] = toLocal(e.clientX, e.clientY);
      this.mouseActive = true;
    });
    window.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || touchedRecently()) return;
      if (e.button === 2) this.superQueued = true;
      if (e.button !== 0) return;
      if (e.target instanceof Element && e.target.closest('button, .screen')) return;
      this.mouseDown = true;
    });
    window.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'mouse') this.mouseDown = false;
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    let wheelAt = 0;
    window.addEventListener('wheel', (e) => {
      if (Math.abs(e.deltaY) < 4 || performance.now() - wheelAt < 250) return;
      if (e.target instanceof Element && e.target.closest('.screen, #shell')) return;
      wheelAt = performance.now();
      this.swapQueued = 2;
    }, { passive: true });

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
      const [x, y] = toLocal(t.clientX, t.clientY);
      const side: Side = x < viewport.w / 2 ? 'move' : 'aim';
      if (this.ids[side] !== null) continue;
      this.ids[side] = t.identifier;
      this.origin[side] = { x, y, t: performance.now(), maxLen: 0 };
      const el = this.els[side];
      el.classList.add('active');
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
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
      const [x, y] = toLocal(t.clientX, t.clientY);
      let dx = (x - o.x) / STICK_R;
      let dy = (y - o.y) / STICK_R;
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
    return out.set((this.mouseX / viewport.w) * 2 - 1, -(this.mouseY / viewport.h) * 2 + 1);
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

  /**
   * Grenade and super buttons work like a third stick: tap = auto aim,
   * press and drag = aim yourself, release to throw / fire.
   */
  readonly btnAim: Record<AimBtn, { active: boolean; v: Vector2; id: number | null; x: number; y: number; maxLen: number }> = {
    grenade: { active: false, v: new Vector2(), id: null, x: 0, y: 0, maxLen: 0 },
    super: { active: false, v: new Vector2(), id: null, x: 0, y: 0, maxLen: 0 },
  };
  private releasedAim: Record<AimBtn, Vector2 | null> = { grenade: null, super: null };

  private bindAimButton(el: HTMLElement, kind: AimBtn, queue: () => void): void {
    const st = this.btnAim[kind];
    const opts = { passive: false } as const;
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.lastTouch = performance.now();
      const t = e.changedTouches[0];
      if (st.id !== null) return;
      [st.x, st.y] = toLocal(t.clientX, t.clientY);
      st.id = t.identifier;
      st.active = true;
      st.maxLen = 0;
      st.v.set(0, 0);
    }, opts);
    el.addEventListener('touchmove', (e) => {
      e.preventDefault();
      e.stopPropagation();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== st.id) continue;
        const [x, y] = toLocal(t.clientX, t.clientY);
        let dx = (x - st.x) / STICK_R, dy = (y - st.y) / STICK_R;
        const len = Math.hypot(dx, dy);
        if (len > 1) { dx /= len; dy /= len; }
        st.maxLen = Math.max(st.maxLen, Math.min(1, len));
        st.v.set(dx, dy);
      }
    }, opts);
    const end = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== st.id) continue;
        st.id = null;
        st.active = false;
        // dragged back to the middle = cancel
        if (st.maxLen > 0.3 && st.v.length() < 0.2) continue;
        this.releasedAim[kind] = st.maxLen > 0.3 ? st.v.clone() : null;
        queue();
      }
    };
    el.addEventListener('touchend', end, opts);
    el.addEventListener('touchcancel', end, opts);
    el.addEventListener('click', () => {
      if (performance.now() - this.lastTouch < 600) return;
      this.releasedAim[kind] = null;
      queue();
    });
  }

  /** Direction the button was dragged to before release (null = tap / keyboard). */
  takeAim(kind: AimBtn): Vector2 | null {
    const v = this.releasedAim[kind];
    this.releasedAim[kind] = null;
    return v;
  }

  bindGrenadeButton(el: HTMLElement): void {
    this.bindAimButton(el, 'grenade', () => (this.grenadeQueued = true));
  }

  consumeSuper(): boolean {
    const r = this.superQueued;
    this.superQueued = false;
    return r;
  }

  /** wires the on-screen super button */
  bindSuperButton(el: HTMLElement): void {
    this.bindAimButton(el, 'super', () => (this.superQueued = true));
  }

  consumeSwap(): number {
    const r = this.swapQueued;
    this.swapQueued = -1;
    return r;
  }

  /** The weapon switcher at the top: swipe sideways or tap to swap. */
  bindSwapControl(el: HTMLElement): void {
    let sx = 0, sy = 0, id: number | null = null;
    const opts = { passive: false } as const;
    el.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.lastTouch = performance.now();
      const t = e.changedTouches[0];
      id = t.identifier;
      [sx, sy] = toLocal(t.clientX, t.clientY);
    }, opts);
    el.addEventListener('touchmove', (e) => { e.preventDefault(); e.stopPropagation(); }, opts);
    el.addEventListener('touchend', (e) => {
      e.preventDefault();
      e.stopPropagation();
      for (const t of Array.from(e.changedTouches)) {
        if (t.identifier !== id) continue;
        id = null;
        const [x, y] = toLocal(t.clientX, t.clientY);
        if (Math.abs(x - sx) > 18 || Math.hypot(x - sx, y - sy) < 14) this.swapQueued = 2;
      }
    }, opts);
    el.addEventListener('click', () => {
      if (performance.now() - this.lastTouch > 600) this.swapQueued = 2;
    });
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
    this.swapQueued = -1;
  }
}

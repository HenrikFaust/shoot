/**
 * Logical screen size. Upright phones get the whole page turned 90° (CSS on
 * html.rot) so the game always plays sideways, even with rotation lock on.
 */
export const viewport = { w: window.innerWidth, h: window.innerHeight, rotated: false };

export function measureViewport(touch: boolean): void {
  const W = window.innerWidth, H = window.innerHeight;
  const rotated = touch && H > W && W < 600;
  viewport.rotated = rotated;
  viewport.w = rotated ? H : W;
  viewport.h = rotated ? W : H;
  const root = document.documentElement;
  root.classList.toggle('rot', rotated);
  root.classList.toggle('short', viewport.h <= 380);
  const app = document.getElementById('app');
  if (!app) return;
  app.style.width = rotated ? `${H}px` : '';
  app.style.height = rotated ? `${W}px` : '';
  app.style.left = rotated ? `${W}px` : '';
}

/** Screen (client) coordinates to coordinates inside the turned page. */
export function toLocal(x: number, y: number): [number, number] {
  return viewport.rotated ? [y, window.innerWidth - x] : [x, y];
}

/** An element's rectangle inside the turned page. */
export function localRect(el: Element): { left: number; top: number; width: number; height: number } {
  const r = el.getBoundingClientRect();
  if (!viewport.rotated) return { left: r.left, top: r.top, width: r.width, height: r.height };
  return { left: r.top, top: window.innerWidth - r.right, width: r.height, height: r.width };
}

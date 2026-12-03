import type { Game } from '../game/Game';
import { TILE } from '../game/map';

/** Small top-down map in the HUD: walls, team, visible enemies, pickups. */
export class Minimap {
  private base: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scale = 4;
  private frame = 0;

  constructor(private canvas: HTMLCanvasElement, private game: Game) {
    const m = game.map;
    canvas.width = m.w * this.scale;
    canvas.height = m.h * this.scale;
    this.ctx = canvas.getContext('2d')!;
    this.base = document.createElement('canvas');
    this.base.width = canvas.width;
    this.base.height = canvas.height;
    this.rebake();
  }

  /** Redraw the walls (after a round layout changed). */
  rebake(): void {
    const m = this.game.map;
    const g = this.base.getContext('2d')!;
    g.clearRect(0, 0, this.base.width, this.base.height);
    g.fillStyle = 'rgba(20, 28, 44, 0.78)';
    g.fillRect(0, 0, this.base.width, this.base.height);
    for (let z = 0; z < m.h; z++) {
      for (let x = 0; x < m.w; x++) {
        const c = m.cell(x, z);
        if (c === 0 || c === 7) continue;
        g.fillStyle = c === 6 ? 'rgba(63, 174, 73, 0.8)' : c === 2 ? '#a77d47' : c === 3 ? '#e8a25a' : '#c7d0de';
        g.fillRect(x * this.scale, z * this.scale, this.scale, this.scale);
      }
    }
  }

  draw(): void {
    if (this.frame++ % 2) return;
    const g = this.ctx, s = this.scale / TILE, game = this.game;
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
    g.drawImage(this.base, 0, 0);
    // crates that broke since the start
    for (const p of game.pickups) {
      if (!p.active) continue;
      g.fillStyle = p.kind === 'health' ? '#5fe08a' : p.kind === 'armor' ? '#4f93ff' : '#ffd23f';
      g.fillRect(p.pos.x * s - 1.5, p.pos.z * s - 1.5, 3, 3);
    }
    for (const a of game.actors) {
      if (!a.alive || (a.team === 1 && !a.visible[0])) continue;
      g.fillStyle = a.isPlayer ? '#ffd23f' : a.team === 0 ? '#4f93ff' : '#ff5a5a';
      g.beginPath();
      g.arc(a.pos.x * s, a.pos.z * s, a.isPlayer ? 3.5 : 2.6, 0, Math.PI * 2);
      g.fill();
      if (a.isPlayer) {
        g.strokeStyle = '#ffd23f';
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(a.pos.x * s, a.pos.z * s);
        g.lineTo((a.pos.x + Math.sin(a.facing) * 5) * s, (a.pos.z + Math.cos(a.facing) * 5) * s);
        g.stroke();
      }
    }
  }
}

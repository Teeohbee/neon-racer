import { Graphics } from "pixi.js";
import { hash01 } from "./fx-math";
import { FEATURE } from "./palette";

export const DISSOLVE = { blocks: 72, life: 1.15, cell: 13, spread: 60, drag: 2.6 };

interface Block {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: number;
  life: number;
  max: number;
  seed: number;
}

const COLORS = [FEATURE.danger, FEATURE.danger, FEATURE.dangerCore];

/** A car the line has caught, breaking into the same blocks the line is made of and blown back towards it. */
export function createDissolve() {
  const view = new Graphics();
  let blocks: Block[] = [];
  return {
    view,
    add(x: number, y: number, color: number, angle: number) {
      for (let i = 0; i < DISSOLVE.blocks; i++) {
        const a = angle + Math.PI + (Math.random() - 0.5) * 2.4;
        const speed = 60 + 520 * Math.random() ** 1.6;
        const life = DISSOLVE.life * (0.35 + 0.65 * Math.random());
        blocks.push({
          x: x + (Math.random() - 0.5) * DISSOLVE.spread,
          y: y + (Math.random() - 0.5) * DISSOLVE.spread,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          size: DISSOLVE.cell * (0.5 + 1.1 * Math.random()),
          color: Math.random() < 0.35 ? color : COLORS[Math.floor(Math.random() * COLORS.length)]!,
          life,
          max: life,
          seed: Math.floor(Math.random() * 1e6),
        });
      }
    },
    update(dt: number, t: number) {
      view.clear();
      const keep = Math.exp(-DISSOLVE.drag * dt);
      const tick = Math.floor(t * 18);
      blocks = blocks.filter((b) => (b.life -= dt) > 0);
      for (const b of blocks) {
        b.vx *= keep;
        b.vy *= keep;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        const k = b.life / b.max;
        if (hash01(tick, b.seed) > 0.35 + k) continue;
        const wide = hash01(tick, b.seed, 3) < 0.15 ? 2.6 : 1;
        const grid = 4;
        const x = Math.round(b.x / grid) * grid;
        const y = Math.round(b.y / grid) * grid;
        view.rect(x - (b.size * wide) / 2, y - b.size / 2, b.size * wide, b.size * (wide > 1 ? 0.35 : 0.8)).fill({ color: b.color, alpha: Math.min(1, k * 1.6) });
      }
    },
  };
}

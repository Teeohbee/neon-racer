import { Graphics } from "pixi.js";
import { CAR_LENGTH, CAR_WIDTH } from "./car-art";
import type { CarView } from "./types";

export const TRAIL = { life: 0.85, step: 0.03, from: 160, full: 520, width: 4, alpha: 0.9 };

/** The scorching ribbon a boost leaves down the middle. */
const HOT = { wide: 26, core: 7, color: 0xfff0c0 };

interface Mark {
  x: number;
  y: number;
  nx: number;
  ny: number;
  t: number;
  upper: boolean;
  hot: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** How brightly a car's lights streak: nothing when crawling, full at racing speed. */
export const streakLevel = (speed: number) => clamp01((speed - TRAIL.from) / (TRAIL.full - TRAIL.from));

export function createLightTrails() {
  const view = new Graphics();
  const upperView = new Graphics();
  const marks = new Map<string, Mark[]>();

  return {
    view,
    /** Streaks left on a bridge deck, to draw above it. */
    upperView,
    update(cars: readonly CarView[], t: number) {
      view.clear();
      upperView.clear();
      const seen = new Set<string>();
      for (const car of cars) {
        if (!car.alive || car.frozen) continue;
        seen.add(car.id);
        let list = marks.get(car.id);
        if (!list) marks.set(car.id, (list = []));
        const c = Math.cos(car.angle);
        const s = Math.sin(car.angle);
        const here = { x: car.x - (c * CAR_LENGTH) / 2, y: car.y - (s * CAR_LENGTH) / 2, nx: -s, ny: c, t, upper: car.upper === true, hot: car.boosting };
        const last = list[list.length - 1];
        // A respawn moves the car far in one frame, and a streak must not follow it there.
        if (last && Math.hypot(last.x - here.x, last.y - here.y) > 120) list.length = 0;
        if (!last || t - last.t >= TRAIL.step) list.push(here);
        while (list.length && t - list[0]!.t > TRAIL.life) list.shift();
        const level = streakLevel(car.speed);
        if (level <= 0 || list.length < 2) continue;
        const points = [...list, here];
        for (let i = 1; i < points.length; i++) {
          const b = points[i]!;
          if (!b.hot) continue;
          const a = points[i - 1]!;
          const k = 1 - (t - b.t) / TRAIL.life;
          const g = b.upper ? upperView : view;
          for (const [width, color, alpha] of [[HOT.wide, car.color, 0.3], [HOT.core, HOT.color, 0.75]] as const) {
            g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: width * (0.3 + 0.7 * k), color, alpha: alpha * k * k, cap: "round" });
          }
        }
        for (const side of [-1, 1]) {
          const off = side * (CAR_WIDTH / 2 - 3);
          for (let i = 1; i < points.length; i++) {
            const a = points[i - 1]!;
            const b = points[i]!;
            const k = 1 - (t - b.t) / TRAIL.life;
            const g = b.upper ? upperView : view;
            g.moveTo(a.x + a.nx * off, a.y + a.ny * off).lineTo(b.x + b.nx * off, b.y + b.ny * off);
            g.stroke({ width: TRAIL.width * (0.35 + 0.65 * k), color: car.color, alpha: TRAIL.alpha * level * k * k });
          }
        }
      }
      for (const id of marks.keys()) if (!seen.has(id)) marks.delete(id);
    },
  };
}

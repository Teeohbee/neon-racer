import { Container, Sprite, type Texture } from "pixi.js";
import { CAR_LENGTH, CAR_WIDTH } from "./car-art";
import { mixColor } from "./neon";
import type { CarView } from "./types";

export const SMOKE = { pool: 90, every: 0.035, life: 0.75, from: 16, to: 62, alpha: 0.3, slowest: 120 };

interface Puff {
  sprite: Sprite;
  age: number;
  vx: number;
  vy: number;
  spin: number;
}

export const smokeSize = (age: number) => SMOKE.from + (SMOKE.to - SMOKE.from) * Math.sqrt(Math.min(1, age / SMOKE.life));
export const smokeFade = (age: number) => SMOKE.alpha * Math.max(0, 1 - age / SMOKE.life);

/** Smoke off the back tyres of a sliding car, lit by its colour. */
export function createTyreSmoke(puff: Texture) {
  const view = new Container();
  const pool: Puff[] = Array.from({ length: SMOKE.pool }, () => {
    const sprite = new Sprite(puff);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    view.addChild(sprite);
    return { sprite, age: Infinity, vx: 0, vy: 0, spin: 0 };
  });
  const due = new Map<string, number>();
  let next = 0;

  const emit = (car: CarView) => {
    const c = Math.cos(car.angle);
    const s = Math.sin(car.angle);
    for (const side of [-1, 1]) {
      const p = pool[next]!;
      next = (next + 1) % pool.length;
      p.age = 0;
      p.vx = c * car.speed * 0.18 + (Math.random() - 0.5) * 50;
      p.vy = s * car.speed * 0.18 + (Math.random() - 0.5) * 50;
      p.spin = (Math.random() - 0.5) * 3;
      p.sprite.position.set(car.x - (c * CAR_LENGTH) / 2.4 - s * side * (CAR_WIDTH / 2), car.y - (s * CAR_LENGTH) / 2.4 + c * side * (CAR_WIDTH / 2));
      p.sprite.rotation = Math.random() * Math.PI * 2;
      p.sprite.tint = mixColor(0xd8dcec, car.color, 0.45);
    }
  };

  return {
    view,
    update(cars: readonly CarView[], dt: number) {
      for (const car of cars) {
        if (!car.alive || car.frozen || !car.drifting || car.speed < SMOKE.slowest) {
          due.delete(car.id);
          continue;
        }
        let wait = (due.get(car.id) ?? 0) - dt;
        if (wait <= 0) {
          emit(car);
          wait = SMOKE.every;
        }
        due.set(car.id, wait);
      }
      for (const p of pool) {
        p.age += dt;
        p.sprite.visible = p.age < SMOKE.life;
        if (!p.sprite.visible) continue;
        p.sprite.x += p.vx * dt;
        p.sprite.y += p.vy * dt;
        p.sprite.rotation += p.spin * dt;
        p.sprite.scale.set(smokeSize(p.age) / puff.width);
        p.sprite.alpha = smokeFade(p.age);
      }
    },
  };
}

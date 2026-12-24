import { Container, Graphics, Sprite, type Texture } from "pixi.js";
import { billow, createDebris, DEBRIS, FIRE, fireAlpha, fireColor, flashAlpha, launchSpeed, RING, ringAlpha, ringRadius, smokeAlpha, stepDebris } from "./explosion-math";
import { coreColor, mixColor } from "./neon";
import { puffTexture, softLightTexture, waveTexture } from "./textures";

const SLOTS = 6;
const BUCKETS = 3;
const PUFFS = 14;
const SHARDS = 16;
const STREAK = { width: 3, core: 1.3 };
const SCORCH = { life: 7, size: 210, embers: 2.2 };
const FLARE = { life: 0.24, length: 1500, height: 34 };
/** How much of the car's own speed its wreckage keeps. */
const CARRY = 0.55;

interface Puff {
  fire: Sprite;
  smoke: Sprite;
  dx: number;
  dy: number;
  reach: number;
  size: number;
  delay: number;
  spin: number;
}

interface Shard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  spin: number;
  w: number;
  h: number;
  life: number;
  max: number;
}

interface Blast {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: number;
  core: number;
  scale: number;
  age: number;
  count: number;
  fire: Container;
  puffs: Puff[];
  shards: Shard[];
  wave: Sprite;
  flash: Sprite;
  flare: Sprite;
  scorch: Sprite;
  embers: Sprite;
}

export interface BlastStart {
  x: number;
  y: number;
  color: number;
  scale?: number;
  vx?: number;
  vy?: number;
  upper?: boolean;
}

export interface ExplosionLayers {
  /** On the road surface, under everything. */
  ground: Container;
  /** Fire and smoke, under the cars so nobody loses theirs in it. */
  fire: Container;
  /** The same, for blasts on a bridge. */
  upperFire: Container;
}

export interface Explosions {
  /** Wreckage and the wave, over everything. */
  readonly view: Container;
  explode(start: BlastStart): void;
  update(dt: number): void;
  destroy(): void;
}

const centred = (texture: Texture, add = false) => {
  const s = new Sprite(texture);
  s.anchor.set(0.5);
  s.visible = false;
  if (add) s.blendMode = "add";
  return s;
};

export function createExplosions(layers: ExplosionLayers): Explosions {
  const puffTex = puffTexture();
  const soft = softLightTexture();
  const waveTex = waveTexture();
  const view = new Container();
  const g = new Graphics();
  g.blendMode = "add";
  const shardG = new Graphics();
  const debris = createDebris(SLOTS * DEBRIS.count);
  const hot = new Uint8Array(SLOTS * DEBRIS.count);

  const blasts: Blast[] = Array.from({ length: SLOTS }, () => {
    const fire = new Container();
    fire.visible = false;
    const puffs = Array.from({ length: PUFFS }, () => ({ fire: centred(puffTex, true), smoke: centred(puffTex), dx: 0, dy: 0, reach: 0, size: 0, delay: 0, spin: 0 }));
    fire.addChild(...puffs.map((p) => p.smoke), ...puffs.map((p) => p.fire));
    layers.fire.addChild(fire);
    const scorch = centred(puffTex);
    const embers = centred(puffTex, true);
    layers.ground.addChild(scorch, embers);
    const wave = centred(waveTex, true);
    const flash = centred(soft, true);
    const flare = centred(soft, true);
    fire.addChildAt(flash, 0);
    view.addChild(wave, flare);
    return { x: 0, y: 0, vx: 0, vy: 0, color: 0, core: 0, scale: 0, age: Infinity, count: 0, fire, puffs, shards: [], wave, flash, flare, scorch, embers };
  });
  view.addChild(shardG, g);

  const place = (s: Sprite, x: number, y: number, w: number, alpha: number, h = w) => {
    s.visible = alpha > 0.005;
    if (!s.visible) return;
    s.position.set(x, y);
    s.scale.set(w / s.texture.width, h / s.texture.height);
    s.alpha = Math.min(1, alpha);
  };

  const streaks = (b: Blast, from: number, bucket: number, core: boolean) => {
    let any = false;
    for (let k = from; k < from + b.count; k++) {
      const life = debris.life[k]!;
      if (life <= 0 || (!core && hot[k])) continue;
      if (Math.min(BUCKETS, Math.ceil((life / debris.max[k]!) * BUCKETS)) !== bucket) continue;
      const x = debris.x[k]!;
      const y = debris.y[k]!;
      g.moveTo(x, y).lineTo(x - debris.vx[k]! * DEBRIS.streak, y - debris.vy[k]! * DEBRIS.streak);
      any = true;
    }
    if (!any) return;
    const alpha = bucket / BUCKETS;
    g.stroke(core ? { width: STREAK.core, color: b.core, alpha, cap: "round" } : { width: STREAK.width, color: b.color, alpha, cap: "round" });
  };

  const drawShards = (b: Blast, dt: number) => {
    const keep = Math.exp(-1.9 * dt);
    b.shards = b.shards.filter((p) => (p.life -= dt) > 0);
    for (const p of b.shards) {
      p.vx *= keep;
      p.vy *= keep;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.angle += p.spin * dt;
      const fade = Math.min(1, (p.life / p.max) * 2.5);
      const c = Math.cos(p.angle);
      const s = Math.sin(p.angle);
      const quad = [[-p.w, -p.h], [p.w, -p.h * 0.4], [p.w * 0.7, p.h], [-p.w, p.h * 0.6]].flatMap(([x, y]) => [p.x + x! * c - y! * s, p.y + x! * s + y! * c]);
      g.moveTo(p.x, p.y).lineTo(p.x - p.vx * 0.09, p.y - p.vy * 0.09).stroke({ width: p.h * 1.2, color: FIRE.flame, alpha: 0.4 * fade * Math.min(1, p.life / p.max), cap: "round" });
      shardG.poly(quad, true).fill({ color: b.color, alpha: fade }).stroke({ width: 1.2, color: b.core, alpha: fade });
    }
  };

  const drawBlast = (b: Blast, from: number, dt: number) => {
    const { x, y, scale, age } = b;
    const drift = CARRY * 0.35 * (1 - Math.exp(-2.2 * age)) / 2.2;
    const fx = x + b.vx * drift;
    const fy = y + b.vy * drift;
    b.fire.visible = age < FIRE.smoke + 0.1;
    for (const p of b.puffs) {
      const own = age - p.delay;
      const out = p.reach * scale * billow(own, FIRE.life);
      const px = fx + p.dx * out;
      const py = fy + p.dy * out;
      const size = p.size * scale * billow(own, FIRE.life * 0.8);
      place(p.fire, px, py, size, own < 0 ? 0 : (p.reach ? 0.42 : 0.7) * fireAlpha(own));
      p.fire.rotation += p.spin * dt;
      p.smoke.rotation -= p.spin * 0.6 * dt;
      p.fire.tint = fireColor(own + p.reach * 0.0022, b.color);
      place(p.smoke, px + p.dx * age * 26, py + p.dy * age * 26, size * (1.15 + age * 0.4), 0.8 * smokeAlpha(own));
    }
    place(b.flash, x, y, 2 * RING.flashRadius * scale, flashAlpha(age));
    place(b.flare, x, y, FLARE.length * scale, 0.8 * Math.max(0, 1 - age / FLARE.life), FLARE.height * scale);
    place(b.wave, x, y, 2 * ringRadius(age, scale), 0.9 * ringAlpha(age));
    const mark = Math.max(0, 1 - age / SCORCH.life);
    place(b.scorch, fx, fy, SCORCH.size * scale, 0.85 * Math.min(1, age * 8) * Math.min(1, mark * 2));
    place(b.embers, fx, fy, SCORCH.size * 0.8 * scale, 0.9 * Math.max(0, 1 - age / SCORCH.embers) ** 2);
    drawShards(b, dt);
    for (let bucket = 1; bucket <= BUCKETS; bucket++) {
      streaks(b, from, bucket, false);
      streaks(b, from, bucket, true);
    }
  };

  return {
    view,
    explode({ x, y, color, scale = 1, vx = 0, vy = 0, upper = false }) {
      const slot = blasts.reduce((pick, b, i) => (b.age > blasts[pick]!.age ? i : pick), 0);
      const b = blasts[slot]!;
      const from = slot * DEBRIS.count;
      Object.assign(b, { x, y, vx, vy, color, core: coreColor(color), scale, age: 0, count: Math.max(1, Math.min(DEBRIS.count, Math.round(DEBRIS.count * scale))) });
      (upper ? layers.upperFire : layers.fire).addChild(b.fire);
      b.wave.tint = mixColor(color, 0xffffff, 0.25);
      b.flash.tint = FIRE.hot;
      b.flare.tint = coreColor(color);
      b.scorch.tint = 0x000000;
      b.scorch.rotation = Math.random() * Math.PI * 2;
      b.embers.tint = mixColor(color, FIRE.flame, 0.5);
      b.embers.rotation = b.scorch.rotation;
      b.puffs.forEach((p, k) => {
        const a = (k / PUFFS) * Math.PI * 2 + Math.random();
        p.dx = Math.cos(a);
        p.dy = Math.sin(a);
        p.reach = k ? 30 + Math.random() * 100 : 0;
        p.size = k ? 90 + Math.random() * 110 : 200;
        p.delay = k ? Math.random() * 0.06 : 0;
        p.smoke.tint = FIRE.soot;
        p.spin = (Math.random() - 0.5) * 1.6;
        p.fire.rotation = p.smoke.rotation = Math.random() * Math.PI * 2;
      });
      b.shards = Array.from({ length: Math.round(SHARDS * scale) }, () => {
        const a = Math.random() * Math.PI * 2;
        const speed = 140 + Math.random() * 520;
        const life = 0.7 + Math.random() * 0.8;
        return { x, y, vx: Math.cos(a) * speed + vx * CARRY, vy: Math.sin(a) * speed + vy * CARRY, angle: a, spin: (Math.random() - 0.5) * 26, w: 4 + Math.random() * 8, h: 2 + Math.random() * 4, life, max: life };
      });
      for (let k = from; k < from + DEBRIS.count; k++) debris.life[k] = 0;
      for (let k = from; k < from + b.count; k++) {
        const a = Math.random() * Math.PI * 2;
        const speed = launchSpeed(Math.random()) * Math.sqrt(scale);
        const life = (DEBRIS.lifeMin + Math.random() * (DEBRIS.lifeMax - DEBRIS.lifeMin)) * (0.6 + 0.4 * scale);
        debris.x[k] = x;
        debris.y[k] = y;
        debris.vx[k] = Math.cos(a) * speed + vx * CARRY;
        debris.vy[k] = Math.sin(a) * speed + vy * CARRY;
        debris.life[k] = life;
        debris.max[k] = life;
        hot[k] = Math.random() < DEBRIS.hot ? 1 : 0;
      }
    },
    update(dt) {
      g.clear();
      shardG.clear();
      blasts.forEach((b, slot) => {
        if (b.age >= SCORCH.life) return;
        b.age += dt;
        const from = slot * DEBRIS.count;
        stepDebris(debris, from, from + b.count, dt);
        drawBlast(b, from, dt);
      });
    },
    destroy() {
      view.destroy({ children: true });
      for (const b of blasts) for (const c of [b.fire, b.scorch, b.embers]) c.destroy({ children: true });
      for (const t of [puffTex, soft, waveTex]) t.destroy(true);
    },
  };
}

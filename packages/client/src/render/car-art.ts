import { Container, Sprite, Texture } from "pixi.js";
import { PLAYER_COLORS } from "./palette";

export const CAR_LENGTH = 40;
export const CAR_WIDTH = 20;

const DENSITY = 6;
const PAD = 4;
const GLOW = 128;

type Half = readonly (readonly [number, number])[];

interface Design {
  /** One side of the hull from nose to tail; the other side mirrors it. */
  hull: Half;
  canopy: Half;
  lamps: Half;
  boxes?: readonly (readonly [x: number, y: number, w: number, h: number])[];
}

const DESIGNS: readonly Design[] = [
  { hull: [[20, 1.5], [9, 6], [-4, 7], [-8, 10], [-18, 10], [-20, 6]], canopy: [[8, 0], [3, 4], [-7, 4.5], [-10, 0]], lamps: [[15, 3]] },
  { hull: [[10, 0], [12, 3.5], [20, 5.5], [20, 9], [4, 10], [-16, 10], [-20, 7]], canopy: [[5, 0], [2, 5], [-8, 5], [-11, 0]], lamps: [[18, 7.2]] },
  { hull: [[20, 0], [20, 6], [17, 9.5], [5, 9], [0, 7.6], [-7, 10], [-20, 10]], canopy: [[3, 0], [1, 6], [-9, 6], [-12, 0]], lamps: [[18, 5.5]] },
  { hull: [[20, 1], [7, 4], [-9, 10], [-18, 10], [-19, 5], [-15, 0]], canopy: [[9, 0], [4, 2.6], [-6, 4], [-9, 0]], lamps: [[16, 1.6]] },
  { hull: [[20, 2.4], [7, 3.6], [-3, 6.2], [-20, 5]], canopy: [[4, 0], [1, 3.2], [-6, 3.2], [-9, 0]], lamps: [[17.5, 7]], boxes: [[17, 6.5, 4, 7], [9, 8.2, 8, 3.6], [-13, 8, 10, 4], [-19, 5, 2.5, 10]] },
  { hull: [[20, 0], [20, 6], [18, 9.6], [-18, 9.6], [-20, 8]], canopy: [[12, 0], [12, 6.5], [6, 7], [6, 0]], lamps: [[18.5, 6.4]] },
];

function trace(ctx: CanvasRenderingContext2D, half: Half) {
  ctx.beginPath();
  half.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  for (const [x, y] of [...half].reverse()) ctx.lineTo(x, -y);
  ctx.closePath();
}

function layer(draw: (ctx: CanvasRenderingContext2D) => void): Texture {
  const c = document.createElement("canvas");
  c.width = (CAR_LENGTH + PAD * 2) * DENSITY;
  c.height = (CAR_WIDTH + PAD * 2) * DENSITY;
  const ctx = c.getContext("2d")!;
  ctx.scale(DENSITY, DENSITY);
  ctx.translate(CAR_LENGTH / 2 + PAD, CAR_WIDTH / 2 + PAD);
  ctx.lineJoin = "round";
  draw(ctx);
  const texture = Texture.from(c);
  texture.source.autoGenerateMipmaps = true;
  return texture;
}

const boxes = (d: Design, each: (x: number, y: number, w: number, h: number) => void) => {
  for (const [x, y, w, h] of d.boxes ?? []) for (const side of [-1, 1]) each(x - w / 2, y * side - h / 2, w, h);
};

function paintLayer(d: Design): Texture {
  return layer((ctx) => {
    const g = ctx.createLinearGradient(-20, 0, 20, 0);
    g.addColorStop(0, "#8a8a8a");
    g.addColorStop(0.45, "#c4c4c4");
    g.addColorStop(1, "#ffffff");
    ctx.fillStyle = g;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.6;
    ctx.save();
    ctx.strokeStyle = "#05060c";
    ctx.lineWidth = 5;
    boxes(d, (x, y, w, h) => ctx.strokeRect(x, y, w, h));
    trace(ctx, d.hull);
    ctx.stroke();
    ctx.restore();
    boxes(d, (x, y, w, h) => ctx.fillRect(x, y, w, h));
    trace(ctx, d.hull);
    ctx.fill();
    ctx.save();
    ctx.clip();
    const side = ctx.createLinearGradient(0, -10, 0, 10);
    side.addColorStop(0, "rgba(0,0,0,0.42)");
    side.addColorStop(0.3, "rgba(0,0,0,0)");
    side.addColorStop(0.7, "rgba(0,0,0,0)");
    side.addColorStop(1, "rgba(0,0,0,0.42)");
    ctx.fillStyle = side;
    ctx.fillRect(-20, -10, 40, 20);
    ctx.restore();
    trace(ctx, d.hull);
    ctx.stroke();
  });
}

function trimLayer(d: Design): Texture {
  return layer((ctx) => {
    ctx.strokeStyle = "rgba(255,255,255,0.4)";
    ctx.lineWidth = 0.7;
    trace(ctx, d.hull);
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    for (const [x, y] of d.lamps) for (const side of [-1, 1]) ctx.fillRect(x - 1.6, y * side - 1.3, 3.2, 2.6);
  });
}

function canopyLayer(d: Design): Texture {
  return layer((ctx) => {
    trace(ctx, d.canopy);
    ctx.fillStyle = "#0a0d18";
    ctx.fill();
    ctx.save();
    ctx.clip();
    const g = ctx.createLinearGradient(-6, -6, 6, 6);
    g.addColorStop(0.35, "rgba(150,200,255,0)");
    g.addColorStop(0.5, "rgba(190,225,255,0.6)");
    g.addColorStop(0.62, "rgba(150,200,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(-20, -10, 40, 20);
    ctx.restore();
  });
}

function glowTexture(): Texture {
  const c = document.createElement("canvas");
  c.width = GLOW;
  c.height = GLOW;
  const ctx = c.getContext("2d")!;
  const r = GLOW / 2;
  const g = ctx.createRadialGradient(r, r, 0, r, r, r);
  g.addColorStop(0, "rgba(255,255,255,0.95)");
  g.addColorStop(0.35, "rgba(255,255,255,0.5)");
  g.addColorStop(0.7, "rgba(255,255,255,0.12)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GLOW, GLOW);
  return Texture.from(c);
}

export interface CarBody {
  readonly view: Container;
  /** Light on the road under the car, to draw beneath every car. */
  readonly glow: Container;
  paint(color: number): void;
  /** Slides the cabin towards the outside of a bend, -1 to 1. */
  lean(amount: number): void;
}

export interface Garage {
  build(color: number): CarBody;
  /** Just the hull, as an after-image. */
  ghost(color: number): Sprite;
  destroy(): void;
}

export const designFor = (color: number) => {
  const at = (PLAYER_COLORS as readonly number[]).indexOf(color);
  return at < 0 ? 0 : at % DESIGNS.length;
};

export function createGarage(): Garage {
  const art = DESIGNS.map((d) => ({ paint: paintLayer(d), trim: trimLayer(d), canopy: canopyLayer(d) }));
  const glow = glowTexture();
  const part = (texture: Texture) => {
    const s = new Sprite(texture);
    s.anchor.set(0.5);
    s.scale.set(1 / DENSITY);
    return s;
  };

  return {
    build(color) {
      const view = new Container();
      const under = new Sprite(glow);
      under.anchor.set(0.5);
      under.scale.set((CAR_LENGTH * 2.3) / GLOW, (CAR_WIDTH * 3.1) / GLOW);
      under.alpha = 0.55;
      const look = art[designFor(color)]!;
      const hull = part(look.paint);
      const trim = part(look.trim);
      const canopy = part(look.canopy);
      view.addChild(under, hull, trim, canopy);
      const paint = (c: number) => {
        const next = art[designFor(c)]!;
        hull.texture = next.paint;
        trim.texture = next.trim;
        canopy.texture = next.canopy;
        hull.tint = c;
        under.tint = c;
      };
      paint(color);
      return {
        view,
        glow: under,
        paint,
        lean(amount) {
          canopy.y = amount * 1.6;
        },
      };
    },
    ghost(color) {
      const s = part(art[designFor(color)]!.paint);
      s.tint = color;
      s.blendMode = "add";
      return s;
    },
    destroy() {
      for (const look of art) for (const t of Object.values(look)) t.destroy(true);
      glow.destroy(true);
    },
  };
}

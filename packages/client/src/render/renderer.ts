import { Application, Container, Graphics, RenderLayer, Text, TilingSprite } from "pixi.js";
import { pointAt, SUDDEN_DEATH_AT, TRACK_WIDTH, VIEW, WORLD, type Camera, type Hazard, type Point, type Track } from "@neon/sim";
import { flat, offsetLoop } from "./geometry";
import { chevronAlpha, CHEVRONS, drawBoostChevrons, drawDangerLine, drawTrackEdges, drawTrackSurface, drawVoid } from "./features";
import { createBloom } from "./bloom";
import { createBloomSwell, impactSwell } from "./bloom-swell";
import { createBoostFx } from "./boost-fx";
import { drawHologram } from "./hologram";
import { drawBridgeDecks, drawBridgeShadows } from "./bridge";
import { CAR_LENGTH, CAR_WIDTH, createGarage, type CarBody } from "./car-art";
import { createLightTrails } from "./light-trails";
import { stackLabels, type LabelBox } from "./labels";
import { createContactTracker } from "./contacts";
import { drawDeadRoad } from "./dead-road";
import { createDissolve } from "./dissolve";
import { createExplosions } from "./explosions";
import { FALL_POP } from "./explosion-math";
import { createFallLayer } from "./fall-layer";
import type { FallStart } from "./falling";
import { calm, falloff, hit, release, settle, shakeCamera } from "./impact";
import { createLighting } from "./lighting";
import { createReflections } from "./reflections";
import { createGlitchFx } from "./glitch";
import { createPostFx } from "./postfx";
import { createScenery } from "./scenery";
import { createWeather } from "./weather";
import { createWarpGrid, WARP } from "./warp-grid";
import { reducedMotion } from "./motion";
import { neonStroke } from "./neon";
import { HAZARD_COLORS, LIGHT, UI } from "./palette";
import { createRefraction } from "./refraction";
import { drawSlipstream } from "./slipstream";
import { grainTexture, puffTexture } from "./textures";
import { createTyreSmoke } from "./tyre-smoke";
import { viewRect } from "../view-rect";
import type { AimView, CarView, FrameView, Renderer, SketchView } from "./types";

const TRAIL_LIFE = 1.4;
const TRAIL_STEP = 7;
const TRAIL_BUCKETS = 6;
const HAZARD_FADE = 0.6;
const SLAM = 0.4;
const CLASH = 0.14;
const ICE_RING = 38;
const GROUND_MARGIN = 3000;
const DEFAULT_EDGES: readonly [number, number] = [UI.edgeLeft, UI.edgeRight];

interface TrailPoint {
  x: number;
  y: number;
  t: number;
}

interface TrailRun {
  sides: [TrailPoint[], TrailPoint[]];
}

interface CarTrails {
  runs: TrailRun[];
  active: TrailRun | null;
  color: number;
}

interface CarSprite {
  root: Container;
  body: CarBody;
  angle: number;
  lean: number;
  lift: number;
  ice: Graphics;
  tail: Graphics;
  you: Graphics;
  label: Text;
  color: number;
  name: string;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  color: number;
}

interface Fit {
  base: number;
  sw: number;
  sh: number;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function fitView(app: Application): Fit {
  const sw = app.screen.width;
  const sh = app.screen.height;
  const r = viewRect(sw, sh);
  return { base: r.base, sw, sh, vw: r.w, vh: r.h, vx: r.x, vy: r.y };
}

function drawRoadSurface(g: Graphics, points: Point[], fill: { color: number; alpha: number }) {
  if (points.length < 3) return;
  g.poly(flat(points), true).stroke({ width: TRACK_WIDTH, color: fill.color, alpha: fill.alpha, join: "round" });
}

function drawRoadEdges(g: Graphics, points: Point[], edgeWidth: number, edges: [number, number], edgeAlpha = 1) {
  if (points.length < 3) return;
  const sides = [offsetLoop(points, -TRACK_WIDTH / 2), offsetLoop(points, TRACK_WIDTH / 2)];
  sides.forEach((side, k) => {
    const color = edges[k]!;
    g.poly(side, true).stroke({ width: edgeWidth * 4, color, alpha: 0.16 * edgeAlpha, join: "round" });
    g.poly(side, true).stroke({ width: edgeWidth, color, alpha: edgeAlpha, join: "round" });
  });
}

function drawTrackMarkings(g: Graphics, track: Track) {
  for (let s = 200; s < track.length - 100; s += 400) {
    const [x, y, a] = pointAt(track, s);
    const c = Math.cos(a);
    const n = Math.sin(a);
    const tip: Point = [x + c * 18, y + n * 18];
    g.moveTo(x - c * 10 - n * 22, y - n * 10 + c * 22)
      .lineTo(tip[0], tip[1])
      .lineTo(x - c * 10 + n * 22, y - n * 10 - c * 22)
      .stroke({ width: 3, color: UI.roadMark, alpha: 0.9, cap: "round", join: "round" });
  }

  const [sx, sy, sa] = pointAt(track, 0);
  const tx = Math.cos(sa);
  const ty = Math.sin(sa);
  const nx = -ty;
  const ny = tx;
  const cells = 10;
  const cell = TRACK_WIDTH / cells;
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < cells; i++) {
      if ((i + row) % 2) continue;
      const along = (row - 1) * cell;
      const across = -TRACK_WIDTH / 2 + i * cell;
      const ox = sx + tx * along + nx * across;
      const oy = sy + ty * along + ny * across;
      g.poly([ox, oy, ox + tx * cell, oy + ty * cell, ox + tx * cell + nx * cell, oy + ty * cell + ny * cell, ox + nx * cell, oy + ny * cell], true).fill({ color: UI.startLine, alpha: 0.85 });
    }
  }
  g.moveTo(sx - nx * TRACK_WIDTH * 0.5, sy - ny * TRACK_WIDTH * 0.5)
    .lineTo(sx + nx * TRACK_WIDTH * 0.5, sy + ny * TRACK_WIDTH * 0.5)
    .stroke({ width: 3, color: UI.startLine });
}

function drawGrid(g: Graphics) {
  g.rect(-GROUND_MARGIN, -GROUND_MARGIN, WORLD.width + GROUND_MARGIN * 2, WORLD.height + GROUND_MARGIN * 2).fill({ color: UI.ground });
  const minor = 100;
  for (let x = 0; x <= WORLD.width; x += minor) {
    g.moveTo(x, 0).lineTo(x, WORLD.height);
  }
  for (let y = 0; y <= WORLD.height; y += minor) {
    g.moveTo(0, y).lineTo(WORLD.width, y);
  }
  g.stroke({ width: 1.5, color: UI.grid, alpha: 0.55 });
  for (let x = 0; x <= WORLD.width; x += 500) g.moveTo(x, 0).lineTo(x, WORLD.height);
  for (let y = 0; y <= WORLD.height; y += 500) g.moveTo(0, y).lineTo(WORLD.width, y);
  g.stroke({ width: 2.5, color: UI.gridMajor, alpha: 0.6 });
  g.rect(0, 0, WORLD.width, WORLD.height).stroke({ width: 8, color: UI.worldFrame, alpha: 0.5 });
}

function dashedCircle(g: Graphics, x: number, y: number, r: number, phase: number) {
  const dashes = Math.max(8, Math.round((Math.PI * 2 * r) / 28));
  const step = (Math.PI * 2) / dashes;
  for (let i = 0; i < dashes; i++) {
    const a0 = phase + i * step;
    g.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r).arc(x, y, r, a0, a0 + step * 0.55);
  }
}

function drawIce(g: Graphics) {
  g.circle(0, 0, ICE_RING).fill({ color: UI.ice, alpha: 0.18 }).stroke({ width: 3, color: UI.ice, alpha: 0.9 });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.moveTo(Math.cos(a) * (ICE_RING - 8), Math.sin(a) * (ICE_RING - 8)).lineTo(Math.cos(a) * (ICE_RING + 9), Math.sin(a) * (ICE_RING + 9));
  }
  g.stroke({ width: 2, color: UI.ice, alpha: 0.8 });
}

function drawTailLamps(g: Graphics) {
  const x = -CAR_LENGTH / 2 - 1;
  const hw = CAR_WIDTH / 2;
  g.roundRect(x - 2, -hw + 2, 4, 6, 1.5).roundRect(x - 2, hw - 8, 4, 6, 1.5).fill({ color: LIGHT.tail });
}

function drawYou(g: Graphics) {
  g.moveTo(-9, -10).lineTo(0, 0).lineTo(9, -10).stroke({ width: 3, color: 0xffffff, join: "round", cap: "round" });
}

export function createRenderer(app: Application): Renderer {
  const root = new Container();
  const litLayer = new Container();
  const fxRoot = new Container();
  const fxLayer = new Container();
  const labelLayer = new Container();
  const letterbox = new Graphics();

  const bloom = createBloom(app, fxRoot);
  const swell = createBloomSwell(bloom.levels);

  const grid = new Graphics();
  drawGrid(grid);
  const roadG = new Graphics();
  const grainTex = grainTexture();
  const grain = new TilingSprite({ texture: grainTex, width: WORLD.width + GROUND_MARGIN * 2, height: WORLD.height + GROUND_MARGIN * 2 });
  grain.position.set(-GROUND_MARGIN, -GROUND_MARGIN);
  grain.alpha = UI.grain;
  const trailsG = new Graphics();
  const hazardZoneG = new Graphics();
  grainTex.source.addressMode = "repeat";
  const voidG = new Graphics();
  const sceneryDeck = new Container();
  const sceneryTall = new Container();
  const sceneryGlow = new Container();
  const scenery = createScenery({ deck: sceneryDeck, tall: sceneryTall, glow: sceneryGlow });
  const warp = createWarpGrid();
  litLayer.addChild(grid, sceneryDeck, grain, warp.view, voidG, sceneryTall, roadG, trailsG, hazardZoneG);
  const lighting = createLighting(app);

  const edgesG = new Graphics();
  const hazardG = new Graphics();
  const sketchG = new Graphics();
  const carsLayer = new Container();
  const slipstreamG = new Graphics();
  const aimG = new Graphics();
  const sparksG = new Graphics();
  const boostLayers = Array.from({ length: CHEVRONS }, () => new Graphics());
  const dangerG = new Graphics();
  const deadG = new Graphics();
  const glitch = createGlitchFx();
  const garage = createGarage();
  const boostFx = createBoostFx({ length: CAR_LENGTH, width: CAR_WIDTH }, garage.ghost);
  fxLayer.addChild(sceneryGlow, edgesG, ...boostLayers, deadG, dangerG, hazardG, glitch.marks, sketchG, slipstreamG, boostFx.view, carsLayer, aimG, sparksG);
  const reflections = createReflections();
  fxLayer.addChildAt(reflections.view, 0);
  const scorchLayer = new Container();
  litLayer.addChildAt(scorchLayer, litLayer.getChildIndex(roadG) + 1);
  const fireLayer = new Container();
  const upperFireLayer = new Container();
  const explosions = createExplosions({ ground: scorchLayer, fire: fireLayer, upperFire: upperFireLayer });
  const dissolve = createDissolve();
  fxLayer.addChild(explosions.view, dissolve.view);
  const lightTrails = createLightTrails();
  fxLayer.addChildAt(lightTrails.view, fxLayer.getChildIndex(slipstreamG));
  const falls = createFallLayer((color) => garage.build(color).view, (x, y, color) => {
    explosions.explode({ x, y, color, scale: FALL_POP });
    warp.shockwave(x, y, -FALL_POP);
    swell.kick(FALL_POP);
    lighting.flash(x, y, color, 1.2);
  });
  fxLayer.addChildAt(falls.view, fxLayer.getChildIndex(carsLayer));
  const bridgeShadow = new Graphics();
  litLayer.addChildAt(bridgeShadow, litLayer.getChildIndex(roadG) + 1);
  const bridgeDeck = new Graphics();
  const upperCars = new Container();
  fxLayer.addChildAt(bridgeDeck, fxLayer.getChildIndex(carsLayer) + 1);
  fxLayer.addChildAt(dangerG, fxLayer.getChildIndex(bridgeDeck) + 1);
  fxLayer.addChildAt(upperCars, fxLayer.getChildIndex(dangerG) + 1);
  fxLayer.addChildAt(lightTrails.upperView, fxLayer.getChildIndex(upperCars));
  const glows = new RenderLayer();
  const upperGlows = new RenderLayer();
  fxLayer.addChildAt(glows, fxLayer.getChildIndex(lightTrails.view));
  fxLayer.addChildAt(upperGlows, fxLayer.getChildIndex(lightTrails.upperView));
  const puffTex = puffTexture(96);
  const tyreSmoke = createTyreSmoke(puffTex);
  fxLayer.addChildAt(tyreSmoke.view, fxLayer.getChildIndex(slipstreamG));
  fxLayer.addChildAt(fireLayer, fxLayer.getChildIndex(glows));
  fxLayer.addChildAt(upperFireLayer, fxLayer.getChildIndex(upperGlows));
  fxRoot.addChild(fxLayer);
  const weather = createWeather();
  root.addChild(litLayer, lighting.view, bloom.view, weather.view, labelLayer, letterbox);
  app.stage.addChild(root);
  const refraction = createRefraction();
  const still = reducedMotion();
  const postfx = createPostFx(root, glitch, refraction);
  root.addChildAt(postfx.vignette, root.getChildIndex(letterbox));
  root.addChildAt(glitch.card, root.getChildIndex(letterbox));
  labelLayer.addChild(glitch.glyphs);

  const cars = new Map<string, CarSprite>();
  const trails = new Map<string, CarTrails>();
  const boosting = new Set<string>();
  let clashes: { x: number; y: number; size: number; turn: number; age: number }[] = [];
  const arming = new Set<number>();
  let slams: { x: number; y: number; radius: number; color: number; age: number }[] = [];
  let sparks: Spark[] = [];
  let currentTrack: Track | null = null;
  let currentEdges: readonly [number, number] = DEFAULT_EDGES;
  let camera: Camera = { x: WORLD.width / 2, y: WORLD.height / 2, scale: 1 };
  let lastFitKey = "";
  let lastTime = performance.now();
  let lastCars: readonly CarView[] = [];
  let jolt = calm();
  const trackContacts = createContactTracker(HAZARD_COLORS.block);
  const impactAt = (x: number, y: number, strength: number) => {
    const felt = strength * falloff(x - camera.x, y - camera.y, (VIEW.width * camera.scale) / 2);
    jolt = hit(jolt, felt);
    postfx.pulse(felt * 0.6);
    swell.kick(impactSwell(felt));
    warp.shockwave(x, y, strength * WARP.impact);
  };

  const applyCamera = (fit: Fit) => {
    const zoom = fit.base / camera.scale;
    for (const layer of [litLayer, fxLayer, labelLayer]) {
      layer.scale.set(zoom);
      layer.position.set(fit.sw / 2 - camera.x * zoom, fit.sh / 2 - camera.y * zoom);
    }
  };

  const updateLetterbox = (fit: Fit) => {
    const key = `${fit.sw}x${fit.sh}`;
    if (key === lastFitKey) return;
    lastFitKey = key;
    letterbox.clear();
    const { vx, vy, vw, vh, sw, sh } = fit;
    if (vy > 0) letterbox.rect(0, 0, sw, vy).rect(0, vy + vh, sw, sh - vy - vh);
    if (vx > 0) letterbox.rect(0, vy, vx, vh).rect(vx + vw, vy, sw - vx - vw, vh);
    letterbox.fill({ color: UI.letterbox });
    letterbox.rect(vx, vy, vw, vh).stroke({ width: 1, color: UI.viewFrame, alpha: 0.8 });
  };

  const spriteFor = (car: CarView): CarSprite => {
    let sprite = cars.get(car.id);
    if (!sprite) {
      const spriteRoot = new Container();
      const body = garage.build(car.color);
      const ice = new Graphics();
      drawIce(ice);
      const tail = new Graphics();
      drawTailLamps(tail);
      const you = new Graphics();
      drawYou(you);
      spriteRoot.addChild(ice, body.view, tail, you);
      carsLayer.addChild(spriteRoot);
      glows.attach(body.glow);
      const label = new Text({ text: car.name, style: { fontFamily: "ui-monospace, Menlo, monospace", fontSize: 15, fill: car.color, fontWeight: "700", stroke: { color: 0x05060c, width: 4, join: "round" } } });
      label.anchor.set(0.5, 1);
      labelLayer.addChild(label);
      sprite = { root: spriteRoot, body, angle: car.angle, lean: 0, lift: 0, ice, tail, you, label, color: car.color, name: car.name };
      cars.set(car.id, sprite);
    }
    if (sprite.name !== car.name) {
      sprite.label.text = car.name;
      sprite.name = car.name;
    }
    if (sprite.color !== car.color) {
      sprite.label.style.fill = car.color;
      sprite.body.paint(car.color);
      sprite.color = car.color;
    }
    return sprite;
  };

  const updateCars = (views: CarView[], t: number, dt: number) => {
    const seen = new Set<string>();
    const boxes: LabelBox[] = [];
    const ui = camera.scale;
    for (const car of views) {
      seen.add(car.id);
      const sprite = spriteFor(car);
      const visible = car.alive && !falls.has(car.id);
      sprite.root.visible = visible;
      sprite.label.visible = visible;
      if (!visible) continue;
      const layer = car.upper ? upperCars : carsLayer;
      if (sprite.root.parent !== layer) {
        layer.addChild(sprite.root);
        (car.upper ? upperGlows : glows).attach(sprite.body.glow);
      }
      sprite.root.position.set(car.x, car.y);
      sprite.body.view.rotation = car.angle;
      sprite.body.view.tint = car.frozen ? UI.ice : 0xffffff;
      const turn = dt > 0 ? Math.atan2(Math.sin(car.angle - sprite.angle), Math.cos(car.angle - sprite.angle)) / dt : 0;
      sprite.angle = car.angle;
      sprite.lean += (Math.max(-1, Math.min(1, (-turn * car.speed) / 1600)) - sprite.lean) * Math.min(1, dt * 9);
      sprite.body.lean(sprite.lean);
      sprite.ice.visible = car.frozen;
      sprite.tail.visible = !car.frozen;
      sprite.tail.rotation = car.angle;
      sprite.tail.alpha = 0.3 + 0.7 * lighting.brakeOf(car.id);
      sprite.ice.rotation = t * 0.6;
      sprite.you.visible = car.isYou;
      sprite.you.tint = car.color;
      sprite.you.scale.set(ui);
      sprite.you.position.set(0, -(30 + 4 * Math.sin(t * 5)) * ui);
      sprite.label.scale.set(ui);
      boxes.push({ id: car.id, x: car.x, y: car.y - (car.isYou ? 44 : 26) * ui, w: sprite.label.width + 6 * ui, h: 15 * ui, first: car.isYou });
    }
    const lifts = stackLabels(boxes);
    for (const box of boxes) {
      const sprite = cars.get(box.id)!;
      sprite.lift += (lifts.get(box.id)! - sprite.lift) * Math.min(1, dt * 18);
      sprite.label.position.set(box.x, box.y - sprite.lift);
    }
    for (const [id, sprite] of cars) {
      if (seen.has(id)) continue;
      sprite.root.destroy({ children: true });
      sprite.label.destroy();
      cars.delete(id);
    }
  };

  const updateTrails = (views: CarView[], t: number) => {
    for (const car of views) {
      let entry = trails.get(car.id);
      if (!entry) {
        entry = { runs: [], active: null, color: car.color };
        trails.set(car.id, entry);
      }
      entry.color = car.color;
      if (!car.drifting || !car.alive || car.frozen) {
        entry.active = null;
        continue;
      }
      if (!entry.active) {
        entry.active = { sides: [[], []] };
        entry.runs.push(entry.active);
      }
      const c = Math.cos(car.angle);
      const s = Math.sin(car.angle);
      const rx = car.x - c * (CAR_LENGTH / 2 - 6);
      const ry = car.y - s * (CAR_LENGTH / 2 - 6);
      const half = CAR_WIDTH / 2 - 2;
      const wheels: [number, number][] = [
        [rx + s * half, ry - c * half],
        [rx - s * half, ry + c * half],
      ];
      entry.active.sides.forEach((side, k) => {
        const [wx, wy] = wheels[k]!;
        const last = side[side.length - 1];
        if (!last || Math.hypot(wx - last.x, wy - last.y) >= TRAIL_STEP) side.push({ x: wx, y: wy, t });
      });
    }

    trailsG.clear();
    for (const [id, entry] of trails) {
      for (const run of entry.runs) {
        for (const side of run.sides) {
          while (side.length && t - side[0]!.t > TRAIL_LIFE) side.shift();
          strokeTrail(side, entry.color, t);
        }
      }
      entry.runs = entry.runs.filter((run) => run === entry.active || run.sides[0].length > 0);
      if (!entry.runs.length && !views.some((v) => v.id === id)) trails.delete(id);
    }
  };

  const strokeTrail = (side: TrailPoint[], color: number, t: number) => {
    if (side.length < 2) return;
    const bucketOf = (p: TrailPoint) => Math.ceil(clamp01(1 - (t - p.t) / TRAIL_LIFE) * TRAIL_BUCKETS);
    let bucket = bucketOf(side[1]!);
    trailsG.moveTo(side[0]!.x, side[0]!.y);
    for (let i = 1; i < side.length; i++) {
      const p = side[i]!;
      const b = bucketOf(p);
      if (b !== bucket) {
        trailsG.stroke({ width: 5, color, alpha: (bucket / TRAIL_BUCKETS) * 0.85, cap: "round", join: "round" });
        const prev = side[i - 1]!;
        trailsG.moveTo(prev.x, prev.y);
        bucket = b;
      }
      trailsG.lineTo(p.x, p.y);
    }
    trailsG.stroke({ width: 5, color, alpha: (bucket / TRAIL_BUCKETS) * 0.85, cap: "round", join: "round" });
  };

  const drawHazard = (h: Hazard, now: number, carsById: Map<string, CarView>) => {
    const color = HAZARD_COLORS[h.kind];
    const target = h.targetId ? carsById.get(h.targetId) : undefined;
    const x = target?.x ?? h.x;
    const y = target?.y ?? h.y;
    const fade = clamp01((h.expiresAt - now) / HAZARD_FADE);
    const radius = h.kind === "freeze" ? ICE_RING + 8 : h.radius;

    if (now < h.armsAt) {
      drawHologram({ line: hazardG, zone: hazardZoneG }, h, x, y, radius, color, now);
      return;
    }

    if (h.kind === "block") {
      const sides = 8;
      const pts: number[] = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
        pts.push(x + Math.cos(a) * radius, y + Math.sin(a) * radius);
      }
      hazardZoneG.poly(pts, true).fill({ color, alpha: 0.45 * fade });
      neonStroke(hazardG, (g) => g.poly(pts, true), { width: 6, color, alpha: fade, join: "round" });
      hazardG.poly(pts.map((v, i) => (i % 2 ? y + (v - y) * 0.6 : x + (v - x) * 0.6)), true).stroke({ width: 3, color, alpha: 0.7 * fade });
      return;
    }

    if (h.kind === "slow") {
      hazardZoneG.circle(x, y, radius).fill({ color, alpha: 0.25 * fade });
      neonStroke(hazardG, (g) => g.circle(x, y, radius), { width: 3, color, alpha: 0.65 * fade });
      const ripple = (now * 0.8) % 1;
      hazardG.circle(x, y, radius * ripple).stroke({ width: 2, color, alpha: 0.5 * (1 - ripple) * fade });
      return;
    }

    hazardZoneG.circle(x, y, radius).fill({ color: UI.ice, alpha: 0.3 * fade });
    neonStroke(hazardG, (g) => g.circle(x, y, radius), { width: 5, color, alpha: fade });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + now;
      hazardG.moveTo(x + Math.cos(a) * radius, y + Math.sin(a) * radius).lineTo(x + Math.cos(a) * (radius + 14), y + Math.sin(a) * (radius + 14));
    }
    hazardG.stroke({ width: 3, color, alpha: fade, cap: "round" });
  };

  const drawSketch = (sketch: SketchView | undefined) => {
    sketchG.clear();
    if (!sketch) return;
    const px = camera.scale;
    if (sketch.preview && sketch.preview.length >= 3) {
      const color = sketch.valid ? UI.valid : UI.invalid;
      drawRoadSurface(sketchG, sketch.preview, { color, alpha: 0.12 });
      drawRoadEdges(sketchG, sketch.preview, 3 * px, [color, color], 0.9);
    }
    if (sketch.points.length >= 2) {
      const pts = flat(sketch.points);
      sketchG.poly(pts, false).stroke({ width: 10 * px, color: UI.sketchStroke, alpha: 0.15, join: "round", cap: "round" });
      sketchG.poly(pts, false).stroke({ width: 2.5 * px, color: UI.sketchStroke, alpha: 0.95, join: "round", cap: "round" });
    }
    const first = sketch.points[0];
    if (first) sketchG.circle(first[0], first[1], 6 * px).fill({ color: UI.sketchStroke });
  };

  const drawAims = (aims: (AimView | null | undefined)[], now: number) => {
    aimG.clear();
    for (const aim of aims) if (aim) drawAim(aim, now);
  };

  const drawAim = (aim: AimView, now: number) => {
    const color = HAZARD_COLORS[aim.kind];
    const alpha = aim.ready ? 0.9 : 0.3;
    const px = camera.scale;
    if (aim.ready) aimG.circle(aim.x, aim.y, aim.radius).stroke({ width: 3 * px, color, alpha });
    else dashedCircle(aimG, aim.x, aim.y, aim.radius, now);
    if (!aim.ready) aimG.stroke({ width: 3 * px, color, alpha });
    const arm = (aim.tint === undefined ? 12 : 24) * px;
    aimG.moveTo(aim.x - arm, aim.y).lineTo(aim.x + arm, aim.y).moveTo(aim.x, aim.y - arm).lineTo(aim.x, aim.y + arm).stroke({ width: 2 * px, color: aim.tint ?? color, alpha: aim.tint === undefined ? alpha : 1 });
  };

  /** The kick as a car hits a boost pad: sparks thrown back and light on the road. */
  const launch = (car: CarView) => {
    const x = car.x - Math.cos(car.angle) * CAR_LENGTH * 0.5;
    const y = car.y - Math.sin(car.angle) * CAR_LENGTH * 0.5;
    for (let i = 0; i < 30; i++) {
      const a = car.angle + Math.PI + (Math.random() - 0.5) * 1.1;
      const speed = 200 + Math.random() * 620;
      const max = 0.25 + Math.random() * 0.4;
      sparks.push({ x, y, vx: Math.cos(a) * speed + Math.cos(car.angle) * car.speed * 0.4, vy: Math.sin(a) * speed + Math.sin(car.angle) * car.speed * 0.4, life: max, max, color: i % 3 ? LIGHT.boost : car.color });
    }
    lighting.flash(car.x, car.y, LIGHT.boost, 0.9);
  };

  /** A hazard turning solid lands with a thump. */
  const slam = (h: Hazard) => {
    const color = HAZARD_COLORS[h.kind];
    slams.push({ x: h.x, y: h.y, radius: h.radius, color, age: 0 });
    lighting.flash(h.x, h.y, color, 1.1);
    warp.shockwave(h.x, h.y, 0.5);
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const speed = 160 + Math.random() * 260;
      const max = 0.2 + Math.random() * 0.25;
      sparks.push({ x: h.x + Math.cos(a) * h.radius, y: h.y + Math.sin(a) * h.radius, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: max, max, color });
    }
  };

  const updateSlams = (hazards: readonly Hazard[], now: number, dt: number) => {
    const present = new Set(hazards.map((h) => h.id));
    for (const h of hazards) {
      if (now < h.armsAt) arming.add(h.id);
      else if (arming.delete(h.id) && !h.targetId) slam(h);
    }
    for (const id of arming) if (!present.has(id)) arming.delete(id);
    slams = slams.filter((p) => (p.age += dt) < SLAM);
    for (const p of slams) {
      const k = p.age / SLAM;
      hazardG.circle(p.x, p.y, p.radius).fill({ color: 0xffffff, alpha: 0.55 * (1 - k) ** 3 });
      neonStroke(hazardG, (g) => g.circle(p.x, p.y, p.radius * (1 + 0.4 * (1 - (1 - k) ** 3))), { width: 14 * (1 - k) + 1, color: p.color, alpha: (1 - k) ** 1.5 });
    }
  };

  /** Metal on metal: a spiked flash where two cars, or a car and a block, meet. */
  const clash = (x: number, y: number, strength: number) => {
    clashes.push({ x, y, size: 26 + 60 * strength, turn: Math.random() * Math.PI, age: 0 });
    lighting.flash(x, y, LIGHT.headlight, 0.25 + 0.5 * strength);
  };

  const updateClashes = (dt: number) => {
    clashes = clashes.filter((c) => (c.age += dt) < CLASH);
    for (const c of clashes) {
      const k = 1 - c.age / CLASH;
      const spikes: number[] = [];
      for (let i = 0; i < 12; i++) {
        const a = c.turn + (i / 12) * Math.PI * 2;
        const r = c.size * (i % 2 ? 0.16 : i % 4 ? 0.6 : 1) * (0.4 + 0.6 * k);
        spikes.push(c.x + Math.cos(a) * r, c.y + Math.sin(a) * r);
      }
      sparksG.poly(spikes, true).fill({ color: LIGHT.headlight, alpha: k });
    }
  };

  const updateLaunches = (views: CarView[]) => {
    for (const car of views) {
      const on = car.alive && car.boosting && !car.frozen;
      if (on && !boosting.has(car.id)) launch(car);
      if (on) boosting.add(car.id);
      else boosting.delete(car.id);
    }
  };

  const updateSparks = (dt: number) => {
    sparksG.clear();
    sparks = sparks.filter((p) => (p.life -= dt) > 0);
    for (const p of sparks) {
      const drag = Math.exp(-3 * dt);
      p.vx *= drag;
      p.vy *= drag;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      neonStroke(sparksG, (g) => g.moveTo(p.x, p.y).lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04), { width: 3, color: p.color, alpha: p.life / p.max, cap: "round" });
    }
  };

  return {
    render(frame: FrameView) {
      const wall = performance.now();
      const dt = Math.min(0.1, (wall - lastTime) / 1000);
      lastTime = wall;
      const t = wall / 1000;
      const halted = jolt.stop > 0;
      jolt = settle(jolt, dt);
      const fit = fitView(app);
      glitch.screen({ x: fit.vx, y: fit.vy, w: fit.vw, h: fit.vh }, dt, t);
      postfx.refresh();
      swell.update(dt);
      if (halted) return;

      camera = shakeCamera(frame.camera, still ? 0 : jolt.trauma, t);
      updateLetterbox(fit);
      applyCamera(fit);

      scenery.setTrack(frame.track, frame.trackName);
      const edges = scenery.edges() ?? DEFAULT_EDGES;
      if (frame.track !== currentTrack || edges !== currentEdges) {
        currentTrack = frame.track;
        currentEdges = edges;
        if (currentTrack) {
          drawTrackSurface(roadG, currentTrack, grainTex, UI.grain);
          drawTrackMarkings(roadG, currentTrack);
          drawVoid(voidG, currentTrack);
          drawTrackEdges(edgesG, currentTrack, edges);
          drawBoostChevrons(boostLayers, currentTrack);
          drawBridgeShadows(bridgeShadow, currentTrack);
          drawBridgeDecks(bridgeDeck, currentTrack, edges);
        } else {
          for (const g of [roadG, voidG, edgesG, bridgeShadow, bridgeDeck, ...boostLayers]) g.clear();
        }
      }

      const carsById = new Map(frame.cars.map((c) => [c.id, c]));
      hazardG.clear();
      hazardZoneG.clear();
      for (const h of frame.hazards) drawHazard(h, frame.now, carsById);
      updateSlams(frame.hazards, frame.now, dt);

      lastCars = frame.cars;
      updateTrails(frame.cars, t);
      updateLaunches(frame.cars);
      boostFx.update(frame.cars, t, dt);
      updateCars(frame.cars, t, dt);
      lightTrails.update(frame.cars, t);
      tyreSmoke.update(frame.cars, dt);
      glitch.world({ dt, t, camera, zoom: fit.base / camera.scale, screen: { w: fit.sw, h: fit.sh }, locate: (id) => carsById.get(id) });
      const corrupt = glitch.leader(frame.cars, frame.track, frame.dangerLine, dt);
      for (const [id, sprite] of cars) sprite.label.text = id === corrupt?.id ? corrupt.text : sprite.name;
      drawSlipstream(slipstreamG, frame.cars, t);
      drawSketch(frame.sketch);
      drawAims([frame.aim, ...(frame.aims ?? [])], t);
      const contacts = trackContacts(frame.cars, frame.hazards, frame.now, frame.contact === true, dt);
      sparks.push(...contacts.sparks);
      for (const c of contacts.impacts) {
        impactAt(c.x, c.y, c.strength);
        clash(c.x, c.y, c.strength);
      }
      updateSparks(dt);
      updateClashes(dt);
      explosions.update(dt);
      dissolve.update(dt, t);
      falls.update(dt);
      grid.visible = !scenery.active;
      warp.update(camera, frame.cars, dt);
      scenery.update(camera, t, dt, { w: fit.sw, h: fit.sh, zoom: fit.base / camera.scale }, lighting.view.texture);
      const skyFlashes = weather.update(frame.sketch ? null : scenery.weather(), { x: fit.vx, y: fit.vy, w: fit.vw, h: fit.vh, zoom: fit.base / camera.scale }, camera, t, { seed: frame.trackName ?? "", now: frame.now });
      boostLayers.forEach((g, k) => (g.alpha = chevronAlpha(k, t)));
      const sudden = frame.dangerLine != null && frame.now > SUDDEN_DEATH_AT;
      drawDeadRoad(deadG, frame.track, frame.dangerLine, t);
      drawDangerLine(dangerG, frame.track, frame.dangerLine, t, sudden);
      const extraLights = scenery.lights();
      for (const f of skyFlashes) {
        const zoom = fit.base / camera.scale;
        extraLights.push({ x: camera.x + (f.x - fit.sw / 2) / zoom, y: camera.y + (f.y - fit.sh / 2) / zoom, size: 1400 * camera.scale, color: f.color, alpha: 0.55 * f.alpha });
      }
      reflections.update({ wet: !frame.sketch && scenery.weather()?.rain === true, track: frame.track, edges, cars: frame.cars, lights: extraLights, brakeOf: lighting.brakeOf, t });
      const zoomNow = fit.base / camera.scale;
      refraction.update(dt, zoomNow, (x, y) => [fit.sw / 2 + (x - camera.x) * zoomNow, fit.sh / 2 + (y - camera.y) * zoomNow]);
      postfx.update({ w: fit.sw, h: fit.sh }, { x: fit.vx, y: fit.vy, w: fit.vw, h: fit.vh }, dt);
      lighting.update({ edges, ambient: scenery.ambient(), extra: extraLights, dangerLine: frame.dangerLine ?? null, sudden, t, camera, base: fit.base, sw: fit.sw, sh: fit.sh, track: frame.track, cars: frame.cars, hazards: frame.hazards, now: frame.now, aim: frame.aim ?? frame.aims?.[0], bright: frame.sketch !== undefined, dt });
      bloom.render(fit.sw, fit.sh);
      jolt = release(jolt);
    },

    screenToWorld(sx: number, sy: number): Point {
      const [px, py] = postfx.shown(sx, sy);
      const fit = fitView(app);
      const zoom = fit.base / camera.scale;
      return [camera.x + (px - fit.sw / 2) / zoom, camera.y + (py - fit.sh / 2) / zoom];
    },

    burst(x: number, y: number, color: number) {
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2;
        const speed = 180 + Math.random() * 420;
        const max = 0.35 + Math.random() * 0.35;
        sparks.push({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: max, max, color });
      }
      lighting.flash(x, y, color);
    },

    explode(x: number, y: number, color: number, by?: "line") {
      const car = lastCars.find((c) => c.color === color && Math.hypot(c.x - x, c.y - y) < 200);
      const speed = car?.speed ?? 0;
      explosions.explode({ x, y, color, vx: Math.cos(car?.angle ?? 0) * speed, vy: Math.sin(car?.angle ?? 0) * speed, upper: car?.upper });
      if (by === "line") dissolve.add(x, y, color, car?.angle ?? 0);
      if (!still) refraction.add(x, y, 1);
      warp.shockwave(x, y, 1);
      swell.kick(1);
      lighting.flash(x, y, color, 2.2);
    },

    impact: impactAt,

    shockwave(x: number, y: number, strength: number) {
      warp.shockwave(x, y, strength);
    },

    fall(car: FallStart) {
      falls.add(car);
    },

    pulse(strength: number) {
      postfx.pulse(strength);
    },

    danger(level: number) {
      postfx.danger(level);
    },

    hack(h: Hazard) {
      glitch.hack({ id: h.id, x: h.x, y: h.y, radius: h.kind === "freeze" ? ICE_RING + 8 : h.radius, color: HAZARD_COLORS[h.kind], targetId: h.targetId });
    },

    signalLost() {
      glitch.signalLost();
    },

    glitch(strength: number, duration?: number) {
      glitch.glitch(strength, duration);
    },

    destroy() {
      app.stage.removeChild(root);
      postfx.destroy();
      refraction.destroy();
      glitch.destroy();
      bloom.destroy();
      scenery.destroy();
      weather.destroy();
      lighting.destroy();
      reflections.destroy();
      boostFx.destroy();
      garage.destroy();
      warp.destroy();
      explosions.destroy();
      root.destroy({ children: true });
      fxRoot.destroy({ children: true });
      grainTex.destroy(true);
      puffTex.destroy(true);
      cars.clear();
      trails.clear();
      sparks = [];
    },
  };
}

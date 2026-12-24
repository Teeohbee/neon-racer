import { TRACK_WIDTH, VIEW } from "@neon/sim";
import type { GapSample } from "../features";
import { range, type Rng } from "./rng";

const HALF = TRACK_WIDTH / 2;
/** The furthest any point on screen is from the middle, per unit of camera scale. */
const REACH = Math.hypot(VIEW.width, VIEW.height) / 2;
const ROAD_MARGIN = 45;
const MIN_HEIGHT = 0.02;
const ALLEY = 9;
const TIER_FROM = 0.1;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Obstacle {
  x: number;
  y: number;
  r: number;
}

export interface Block extends Rect {
  base: number;
  top: number;
  seed: number;
  tint: number;
}

export interface Tower extends Rect {
  height: number;
  blocks: Block[];
}

export type Cut<T> = { axis: "x" | "y"; at: number; lo: Cut<T>; hi: Cut<T> } | { leaf: T };

export interface SkylineStyle {
  /** Tallest a building gets, as a share of the camera's height. */
  cap: number;
  /** Blocks stop splitting below this size. */
  plot: number;
  /** Share of windows lit. */
  lit: number;
}

export const DEFAULT_SKYLINE: SkylineStyle = { cap: 0.3, plot: 250, lit: 0.42 };

/** How far a building may rise and still never lean over something `distance` away, wherever the camera is. */
export const heightWithin = (distance: number, cap: number) => Math.max(0, Math.min(cap, (distance - ROAD_MARGIN) / REACH));

export function clearanceOf(rect: Rect, obstacles: readonly Obstacle[]): number {
  let best = Infinity;
  for (const o of obstacles) {
    const dx = Math.max(rect.x - o.x, 0, o.x - rect.x - rect.w);
    const dy = Math.max(rect.y - o.y, 0, o.y - rect.y - rect.h);
    best = Math.min(best, Math.hypot(dx, dy) - o.r);
  }
  return best;
}

export function roadObstacles(track: { xs: readonly number[]; ys: readonly number[] }, gaps: GapSample[][]): Obstacle[] {
  const road = track.xs.map((x, i) => ({ x, y: track.ys[i]!, r: HALF }));
  const drops = gaps.flatMap((run) => run.map((p) => ({ x: p.x, y: p.y, r: HALF + Math.max(...p.sides) })));
  return [...road, ...drops];
}

/** Visits leaves so that anything nearer the camera comes after whatever it can hide. */
export function farFirst<T>(tree: Cut<T>, x: number, y: number, visit: (leaf: T) => void): void {
  if ("leaf" in tree) {
    visit(tree.leaf);
    return;
  }
  const inLo = (tree.axis === "x" ? x : y) < tree.at;
  farFirst(inLo ? tree.hi : tree.lo, x, y, visit);
  farFirst(inLo ? tree.lo : tree.hi, x, y, visit);
}

export function mapCut<T, U>(tree: Cut<T>, fn: (leaf: T) => Cut<U>): Cut<U> {
  if ("leaf" in tree) return fn(tree.leaf);
  return { ...tree, lo: mapCut(tree.lo, fn), hi: mapCut(tree.hi, fn) };
}

interface TowerKit {
  rng: Rng;
  style: SkylineStyle;
  obstacles: readonly Obstacle[];
  blocked(rect: Rect): boolean;
}

export function raise(plate: Rect & { tint: number }, kit: TowerKit): Cut<Tower | null> {
  const { rng, style } = kit;
  const split = (r: Rect, depth: number): Cut<Tower | null> => {
    if (depth < 6 && (r.w > style.plot || r.h > style.plot) && (Math.max(r.w, r.h) > style.plot * 1.6 || rng() < 0.75)) {
      const f = range(rng, 0.36, 0.64);
      if (r.w > r.h) {
        const at = r.x + r.w * f;
        return { axis: "x", at, lo: split({ ...r, w: r.w * f }, depth + 1), hi: split({ ...r, x: at, w: r.w * (1 - f) }, depth + 1) };
      }
      const at = r.y + r.h * f;
      return { axis: "y", at, lo: split({ ...r, h: r.h * f }, depth + 1), hi: split({ ...r, y: at, h: r.h * (1 - f) }, depth + 1) };
    }
    return { leaf: tower(r) };
  };
  const tower = (r: Rect): Tower | null => {
    const roll = rng();
    const seed = rng();
    const step = range(rng, 0.14, 0.26);
    const rect = { x: r.x + ALLEY, y: r.y + ALLEY, w: r.w - ALLEY * 2, h: r.h - ALLEY * 2 };
    if (Math.min(rect.w, rect.h) < 50) return null;
    const height = heightWithin(clearanceOf(rect, kit.obstacles), style.cap) * (0.3 + 0.7 * roll);
    if (height < MIN_HEIGHT || kit.blocked(rect)) return null;
    const tiered = height > TIER_FROM && seed > 0.35 && Math.min(rect.w, rect.h) > 90;
    const shoulder = tiered ? height * range(rng, 0.45, 0.75) : height;
    const blocks: Block[] = [{ ...rect, base: 0, top: shoulder, seed, tint: plate.tint }];
    if (tiered) {
      const inset = Math.min(rect.w, rect.h) * step;
      blocks.push({ x: rect.x + inset, y: rect.y + inset, w: rect.w - inset * 2, h: rect.h - inset * 2, base: shoulder, top: height, seed: (seed * 7.3) % 1, tint: plate.tint });
    }
    return { ...rect, height, blocks };
  };
  return split(plate, 0);
}

import type { Graphics } from "pixi.js";
import { pointAt, TRACK_WIDTH, type Track } from "@neon/sim";
import { hash01 } from "./fx-math";
import { FEATURE } from "./palette";

export const DEAD = { reach: 1500, share: 0.3, step: 34, ramp: 260, dark: 0.86, columns: 9 };
const HALF = TRACK_WIDTH / 2 + 16;

/** How dark the road is this far behind the line: untouched at the line, dead further back, and fading in again at the far end. */
export function deadAlpha(behind: number, reach: number): number {
  if (behind <= 0 || behind >= reach) return 0;
  const near = Math.min(1, behind / DEAD.ramp);
  const far = Math.min(1, (reach - behind) / (reach * 0.35));
  return DEAD.dark * near * far;
}

/** The road the line has eaten: its lights go out in ragged tiles, and a few still spit red static. */
export function drawDeadRoad(g: Graphics, track: Track | null, line: number | null | undefined, t: number) {
  g.clear();
  if (!track || line === null || line === undefined) return;
  const reach = Math.min(DEAD.reach, track.length * DEAD.share);
  const tick = Math.floor(t * 9);
  const across = (HALF * 2) / DEAD.columns;
  const first = Math.floor((line - reach) / DEAD.step);
  const last = Math.floor(line / DEAD.step);
  const corner = (s: number, offset: number): [number, number] => {
    const [x, y, a] = pointAt(track, s);
    return [x - Math.sin(a) * offset, y + Math.cos(a) * offset];
  };
  for (let row = first; row <= last; row++) {
    const from = row * DEAD.step;
    const to = Math.min(line, from + DEAD.step + 0.5);
    const behind = line - from;
    const base = deadAlpha(behind, reach);
    if (base <= 0.01) continue;
    g.poly([...corner(from, -HALF), ...corner(to, -HALF), ...corner(to, HALF), ...corner(from, HALF)], true).fill({ color: 0x05060c, alpha: base });
    for (let col = 0; col < DEAD.columns; col++) {
      const h = hash01(row, col, 41);
      const left = -HALF + col * across;
      const tile = () => g.poly([...corner(from, left), ...corner(to, left), ...corner(to, left + across), ...corner(from, left + across)], true);
      if (behind < DEAD.ramp && h > behind / DEAD.ramp) continue;
      if (h < 0.4 && behind < DEAD.ramp * 1.6) tile().fill({ color: 0x05060c, alpha: 0.7 });
      if (hash01(row, col, tick) < 0.022) tile().fill({ color: FEATURE.danger, alpha: 0.55 * base });
    }
  }
}

import { gridSlots, pointAt, VIEW, type Camera, type Track } from "@neon/sim";
import type { CarView } from "../render/types";

/** Camera moves for when nobody is driving. The race's own framing is never touched. */

export const OPENING = { arrive: 1.2, flyover: 2.35, pull: 1.4, lead: 1800, height: 1.25, close: 0.45 };
const WINNER = { ease: 1.1, scale: 0.48, creep: 0.025, drop: 0.12 };
const ARRIVE = { seconds: 0.8, from: 420 };
const PRESHOW = { scale: 0.42, sway: 14, middle: 125 };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => {
  const k = clamp01(v);
  return k * k * k * (k * (k * 6 - 15) + 10);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const between = (a: Camera, b: Camera, k: number): Camera => ({ x: mix(a.x, b.x, k), y: mix(a.y, b.y, k), scale: mix(a.scale, b.scale, k) });

/** A match opens on a flight back down the road, right up to the cars on the grid, then pulls out; later rounds skip the flight. */
export function openingShot(race: Camera, track: Track, gridS: number, elapsed: number, first: boolean): Camera {
  const close = race.scale * OPENING.close;
  if (first && elapsed < OPENING.arrive) {
    const k = smooth(elapsed / OPENING.arrive);
    const [x, y] = pointAt(track, gridS + OPENING.lead * (1 - k));
    return { x, y, scale: mix(OPENING.height, close, k) };
  }
  const [from, until] = first ? [OPENING.arrive, OPENING.flyover] : [0, OPENING.pull];
  if (elapsed >= until) return race;
  const [x, y] = pointAt(track, gridS);
  return between({ x, y, scale: close }, race, smooth((elapsed - from) / (until - from)));
}

/** After a round, close in on the winner, a little above centre so the caption has the bottom. */
export function winnerShot(race: Camera, winner: { x: number; y: number } | null, elapsed: number): Camera {
  if (!winner) return race;
  const scale = race.scale * (WINNER.scale - WINNER.creep * Math.min(3, Math.max(0, elapsed - WINNER.ease)));
  return between(race, { x: winner.x, y: winner.y + VIEW.height * scale * WINNER.drop, scale }, smooth(elapsed / WINNER.ease));
}

/** Frame a subject right of centre, leaving the left for a panel. */
export const onRight = (camera: Camera, share: number): Camera => ({ ...camera, x: camera.x - share * VIEW.width * camera.scale });

/** The pre-show: whoever has joined drives onto the grid of the track they're about to race. `age` is seconds since each joined. */
export function preShow(track: Track, players: readonly { id: string; name: string; color: number; age: number }[], t: number): { camera: Camera; cars: CarView[] } {
  const slots = gridSlots(track, players.length);
  const [x, y, angle] = pointAt(track, -PRESHOW.middle);
  const sway = Math.sin(t * 0.25) * PRESHOW.sway;
  return {
    camera: { x: x + Math.cos(angle) * sway, y: y + Math.sin(angle) * sway, scale: PRESHOW.scale + Math.sin(t * 0.17) * 0.015 },
    cars: players.map(({ age, ...p }, i) => {
      const slot = slots[i]!;
      const left = (1 - clamp01(age / ARRIVE.seconds)) ** 3;
      const back = left * ARRIVE.from;
      return { ...p, x: slot.x - Math.cos(slot.angle) * back, y: slot.y - Math.sin(slot.angle) * back, angle: slot.angle, speed: left * 900, s: slot.s, drifting: false, boosting: false, alive: true, frozen: false, isYou: false };
    }),
  };
}

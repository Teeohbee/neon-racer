import type { Camera, Hazard } from "@neon/sim";
import { lerpAngle } from "../net/interpolation";
import type { CarView } from "../render/types";

export const REPLAY = { seconds: 4, speed: 0.45, hold: 0.9 };

export interface ReplayFrame {
  cars: CarView[];
  camera: Camera;
  line: number | null;
  hazards: Hazard[];
  now: number;
}

type Moment = () => void;

/** Keeps the last few seconds of a race and plays them back, slowed down and looping, behind the results. */
export function createReplay() {
  let frames: { t: number; frame: ReplayFrame }[] = [];
  let moments: { t: number; fire: Moment }[] = [];
  let loop = -1;
  let head = 0;

  return {
    record(t: number, frame: ReplayFrame) {
      frames.push({ t, frame });
      while (frames[0]!.t < t - REPLAY.seconds) frames.shift();
      while (moments.length && moments[0]!.t < frames[0]!.t) moments.shift();
    },
    /** Something to set off again whenever playback reaches this point, like an explosion. */
    mark(t: number, fire: Moment) {
      moments.push({ t, fire });
    },
    ready: () => frames.length > 1,
    clear() {
      frames = [];
      moments = [];
      loop = -1;
    },
    play(elapsed: number): { frame: ReplayFrame; moments: Moment[]; cut: boolean } | null {
      if (frames.length < 2) return null;
      const from = frames[0]!.t;
      const span = frames.at(-1)!.t - from;
      const length = span / REPLAY.speed + REPLAY.hold;
      const round = Math.floor(elapsed / length);
      const cut = round !== loop;
      if (cut) head = from;
      loop = round;
      const t = from + Math.min(span, (elapsed - round * length) * REPLAY.speed);
      const due = moments.filter((m) => m.t >= head && m.t < t).map((m) => m.fire);
      head = Math.max(head, t);
      const next = Math.max(1, frames.findIndex((f) => f.t >= t));
      const a = frames[next - 1]!;
      const b = frames[next]!;
      return { frame: blend(a.frame, b.frame, b.t > a.t ? (t - a.t) / (b.t - a.t) : 1), moments: due, cut };
    },
  };
}

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

function blend(a: ReplayFrame, b: ReplayFrame, k: number): ReplayFrame {
  const before = new Map(a.cars.map((c) => [c.id, c]));
  return {
    ...b,
    now: mix(a.now, b.now, k),
    camera: { x: mix(a.camera.x, b.camera.x, k), y: mix(a.camera.y, b.camera.y, k), scale: mix(a.camera.scale, b.camera.scale, k) },
    cars: b.cars.map((c) => {
      const p = before.get(c.id);
      return p ? { ...c, alive: p.alive, x: mix(p.x, c.x, k), y: mix(p.y, c.y, k), angle: lerpAngle(p.angle, c.angle, k) } : c;
    }),
  };
}

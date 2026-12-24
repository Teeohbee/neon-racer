import { describe, expect, it } from "vitest";
import { createReplay, REPLAY } from "../src/shell/replay";

const car = (x: number, alive = true) => ({ id: "a", name: "A", color: 1, x, y: 0, angle: 0, speed: 0, drifting: false, boosting: false, alive, frozen: false, isYou: false });
const frame = (x: number) => ({ cars: [car(x)], camera: { x, y: 0, scale: 1 }, line: x - 100, hazards: [], now: x / 60 });

function recorded(frames: number) {
  const replay = createReplay();
  for (let i = 0; i < frames; i++) replay.record(i / 60, frame(i));
  return replay;
}

describe("the replay", () => {
  it("has nothing to show until something was recorded", () => {
    expect(createReplay().play(0)).toBeNull();
  });

  it("keeps only the last few seconds", () => {
    expect(recorded(1200).play(0)!.frame.cars[0]!.x).toBeGreaterThanOrEqual(1199 - REPLAY.seconds * 60);
  });

  it("plays back slower than life, drawing between recorded frames", () => {
    const replay = recorded(300);
    const a = replay.play(0)!.frame.cars[0]!.x;
    const b = replay.play(0.5)!.frame.cars[0]!.x;
    expect(b - a).toBeCloseTo(0.5 * REPLAY.speed * 60, 1);
    expect(replay.play(0.5 + 1 / 240)!.frame.cars[0]!.x).toBeGreaterThan(b);
  });

  it("fires each moment once a loop, when playback reaches it", () => {
    const replay = createReplay();
    const seen: string[] = [];
    for (let i = 0; i < 120; i++) {
      if (i === 60) replay.mark(i / 60, () => seen.push("bang"));
      replay.record(i / 60, frame(i));
    }
    const step = 1 / 60;
    const loop = 119 / 60 / REPLAY.speed + REPLAY.hold;
    for (let t = 0; t < loop - step; t += step) for (const fire of replay.play(t)!.moments) fire();
    expect(seen).toEqual(["bang"]);
    for (let t = loop; t < loop * 2 - step; t += step) for (const fire of replay.play(t)!.moments) fire();
    expect(seen).toEqual(["bang", "bang"]);
  });

  it("says when it has gone back to the start", () => {
    const replay = recorded(120);
    const loop = 119 / 60 / REPLAY.speed + REPLAY.hold;
    expect(replay.play(1)!.cut).toBe(true);
    expect(replay.play(1.1)!.cut).toBe(false);
    expect(replay.play(loop + 0.1)!.cut).toBe(true);
  });

  it("forgets the last round when cleared", () => {
    const replay = recorded(60);
    replay.clear();
    expect(replay.play(0)).toBeNull();
  });
});

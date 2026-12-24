import { buildTrack, pointAt, PRESET_TRACKS } from "@neon/sim";
import { describe, expect, it } from "vitest";
import { onRight, openingShot, OPENING, winnerShot } from "../src/shell/shots";

const track = buildTrack(PRESET_TRACKS[3]!.points, PRESET_TRACKS[3]!.features);
const race = { x: 1000, y: 800, scale: 1.2 };

describe("the opening shot", () => {
  it("starts down the road and is back on the race's own framing before GO", () => {
    const start = openingShot(race, track, 0, 0, true);
    const [x, y] = pointAt(track, OPENING.lead);
    expect(Math.hypot(start.x - x, start.y - y)).toBeLessThan(1);
    expect(openingShot(race, track, 0, OPENING.arrive, true).scale).toBeLessThan(race.scale * 0.6);
    expect(openingShot(race, track, 0, OPENING.flyover, true)).toEqual(race);
    expect(OPENING.flyover).toBeLessThan(2.4);
  });

  it("opens later rounds close on the grid and settles sooner", () => {
    expect(openingShot(race, track, 0, 0, false).scale).toBeLessThan(race.scale * 0.6);
    expect(openingShot(race, track, 0, OPENING.pull, false)).toEqual(race);
    expect(OPENING.pull).toBeLessThan(OPENING.flyover);
  });

  it("never jumps between frames", () => {
    for (const first of [true, false]) {
      let last = openingShot(race, track, 0, 0, first);
      for (let t = 1 / 60; t < 3; t += 1 / 60) {
        const next = openingShot(race, track, 0, t, first);
        expect(Math.hypot(next.x - last.x, next.y - last.y)).toBeLessThan(120);
        expect(Math.abs(next.scale - last.scale)).toBeLessThan(0.05);
        last = next;
      }
    }
  });
});

describe("the winner shot", () => {
  it("leaves the race's framing smoothly and closes in on the winner", () => {
    const winner = { x: 1400, y: 500 };
    expect(winnerShot(race, winner, 0)).toEqual(race);
    const late = winnerShot(race, winner, 3);
    expect(late.scale).toBeLessThan(race.scale * 0.7);
    expect(Math.abs(late.x - winner.x)).toBeLessThan(5);
  });

  it("stays put when nobody survived", () => {
    expect(winnerShot(race, null, 2)).toEqual(race);
  });
});

it("moves the subject right of a panel without changing the zoom", () => {
  const framed = onRight({ x: 0, y: 0, scale: 0.5 }, 0.2);
  expect(framed.x).toBeLessThan(0);
  expect(framed.scale).toBe(0.5);
});

import { describe, expect, it } from "vitest";
import { DEAD, deadAlpha } from "../src/render/dead-road";

describe("road the line has eaten", () => {
  it("never darkens the road at or ahead of the line", () => {
    expect(deadAlpha(0, DEAD.reach)).toBe(0);
    expect(deadAlpha(-50, DEAD.reach)).toBe(0);
  });

  it("goes dark behind the line, then lights up again by the far end", () => {
    expect(deadAlpha(DEAD.ramp, DEAD.reach)).toBeCloseTo(DEAD.dark);
    expect(deadAlpha(DEAD.reach * 0.95, DEAD.reach)).toBeLessThan(DEAD.dark / 3);
    expect(deadAlpha(DEAD.reach, DEAD.reach)).toBe(0);
  });
});

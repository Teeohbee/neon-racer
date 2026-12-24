import { describe, expect, it } from "vitest";
import { RING } from "../src/render/explosion-math";
import { WAVE, wavePush } from "../src/render/refraction";

describe("shockwave bend", () => {
  it("starts from nothing, so the picture never jumps, and ends flat", () => {
    expect(wavePush(0, 1)).toBe(0);
    expect(wavePush(RING.life, 1)).toBe(0);
    expect(wavePush(RING.life * 3, 1)).toBe(0);
  });

  it("peaks early and never exceeds its limit", () => {
    expect(wavePush(0.05, 1)).toBeGreaterThan(wavePush(0.3, 1));
    for (let t = 0; t < RING.life; t += 0.01) expect(wavePush(t, 1)).toBeLessThanOrEqual(WAVE.push);
  });
});

import { buildTrack, PRESET_TRACKS, VIEW } from "@neon/sim";
import { describe, expect, it } from "vitest";
import { districtFor } from "../src/render/scenery/districts";
import { buildLayout } from "../src/render/scenery/layout";
import { seeded } from "../src/render/scenery/rng";
import { clearanceOf, DEFAULT_SKYLINE, farFirst, heightWithin, mapCut, raise, roadObstacles, type Cut, type Tower } from "../src/render/scenery/skyline";

const cityOf = (index: number) => {
  const preset = PRESET_TRACKS[index]!;
  const track = buildTrack(preset.points, preset.features);
  const district = districtFor(preset.name)!;
  const layout = buildLayout(track, preset.name, district);
  const obstacles = roadObstacles(track, layout.gaps);
  const tree = mapCut(layout.blocks, (plate) => raise(plate, { rng: seeded(preset.name), style: { ...DEFAULT_SKYLINE, ...district.skyline }, obstacles, blocked: () => false }));
  const towers: Tower[] = [];
  farFirst(tree, 0, 0, (t) => t && towers.push(t));
  return { obstacles, towers };
};

describe("skyline", () => {
  it.each(PRESET_TRACKS.map((p, i) => [p.name, i] as const))("never leans a building over the road or a drop on %s", (_, index) => {
    const { obstacles, towers } = cityOf(index);
    const furthest = Math.hypot(VIEW.width, VIEW.height) / 2;
    expect(towers.length).toBeGreaterThan(50);
    for (const t of towers) expect(t.height * furthest).toBeLessThan(clearanceOf(t, obstacles));
  });

  it("keeps a building flat when the road is right beside it", () => {
    expect(heightWithin(20, 0.4)).toBe(0);
  });

  it("caps a building's height far from the road", () => {
    expect(heightWithin(5000, 0.4)).toBe(0.4);
  });

  it("draws what is nearest the camera last, from either side", () => {
    const tree: Cut<string> = { axis: "x", at: 100, lo: { leaf: "west" }, hi: { axis: "y", at: 50, lo: { leaf: "north-east" }, hi: { leaf: "south-east" } } };
    const order = (x: number, y: number) => {
      const seen: string[] = [];
      farFirst(tree, x, y, (leaf) => seen.push(leaf));
      return seen;
    };
    expect(order(0, 0)).toEqual(["south-east", "north-east", "west"]);
    expect(order(200, 90)).toEqual(["west", "north-east", "south-east"]);
  });
});

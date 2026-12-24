import { describe, expect, it } from "vitest";
import { stackLabels, type LabelBox } from "../src/render/labels";

const box = (id: string, x: number, y: number, first = false): LabelBox => ({ id, x, y, w: 60, h: 15, first });
const settled = (boxes: LabelBox[]) => {
  const lifts = stackLabels(boxes);
  return boxes.map((b) => ({ ...b, y: b.y - lifts.get(b.id)! }));
};
const overlaps = (a: LabelBox, b: LabelBox) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < b.h;

describe("stackLabels", () => {
  it("leaves names alone when they don't touch", () => {
    expect([...stackLabels([box("a", 0, 0), box("b", 200, 0)]).values()]).toEqual([0, 0]);
  });

  it("separates every name in a bunched pack", () => {
    const names = settled([box("a", 0, 0), box("b", 10, 4), box("c", 25, -3), box("d", 40, 2), box("e", 60, 1), box("f", 5, 9)]);
    for (const a of names) for (const b of names) if (a !== b) expect(overlaps(a, b), `${a.id} over ${b.id}`).toBe(false);
  });

  it("keeps your own name in place and moves the others", () => {
    const lifts = stackLabels([box("them", 0, 10), box("you", 0, 0, true)]);
    expect(lifts.get("you")).toBe(0);
    expect(lifts.get("them")).toBeGreaterThan(0);
  });
});

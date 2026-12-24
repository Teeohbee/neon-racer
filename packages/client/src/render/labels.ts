export interface LabelBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  first?: boolean;
}

/** How far to lift each name so none overlap, in the same units as the boxes. `first` ones stay put.
 *  Order goes by id, so names don't swap places as the pack shuffles. */
export function stackLabels(boxes: readonly LabelBox[]): Map<string, number> {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  const lifts = new Map<string, number>();
  const order = [...boxes].sort((a, b) => Number(b.first ?? false) - Number(a.first ?? false) || (a.id < b.id ? -1 : 1));
  for (const box of order) {
    let y = box.y;
    for (let tries = 0; tries < boxes.length; tries++) {
      const hit = placed.find((p) => Math.abs(p.x - box.x) < (p.w + box.w) / 2 && y > p.y - p.h && y - box.h < p.y);
      if (!hit) break;
      y = hit.y - hit.h;
    }
    placed.push({ x: box.x, y, w: box.w, h: box.h });
    lifts.set(box.id, box.y - y);
  }
  return lifts;
}

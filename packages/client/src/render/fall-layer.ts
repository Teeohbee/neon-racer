import { Container, Graphics } from "pixi.js";
import { fallPose, type FallPose, type FallStart } from "./falling";

const TRAIL = 22;

interface Falling {
  start: FallStart;
  body: Container;
  elapsed: number;
  path: FallPose[];
}

export function createFallLayer(build: (color: number) => Container, landed?: (x: number, y: number, color: number) => void) {
  const view = new Container();
  const trailG = new Graphics();
  trailG.blendMode = "add";
  view.addChild(trailG);
  let falls: Falling[] = [];

  /** The car's lights streaking down after it, narrowing with depth. */
  const drawTrail = (f: Falling) => {
    for (let i = 1; i < f.path.length; i++) {
      const a = f.path[i - 1]!;
      const b = f.path[i]!;
      const k = i / f.path.length;
      trailG.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 16 * b.scale * k + 1, color: f.start.color, alpha: 0.55 * k * b.alpha, cap: "round" });
    }
  };

  return {
    view,
    add(start: FallStart) {
      const body = build(start.color);
      view.addChild(body);
      falls.push({ start, body, elapsed: 0, path: [] });
    },
    has(id: string) {
      return falls.some((f) => f.start.id === id);
    },
    update(dt: number) {
      trailG.clear();
      falls = falls.filter((f) => {
        f.elapsed += dt;
        const pose = fallPose(f.start, f.elapsed);
        if (pose.done) {
          landed?.(pose.x, pose.y, f.start.color);
          f.body.destroy({ children: true });
          return false;
        }
        f.path.push(pose);
        if (f.path.length > TRAIL) f.path.shift();
        drawTrail(f);
        f.body.position.set(pose.x, pose.y);
        f.body.rotation = pose.angle;
        f.body.scale.set(pose.scale);
        f.body.alpha = pose.alpha;
        return true;
      });
    },
  };
}

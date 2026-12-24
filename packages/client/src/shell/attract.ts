import type { Application, Ticker } from "pixi.js";
import { VIEW, botInput, bridgeAt, buildTrack, fellOffAt, gridSlots, newBotMind, pointAt, PRESET_TRACKS, RUNNERS, speedOf, stepCamera, stepWorldCar, type Camera, type CarState, type Track } from "@neon/sim";
import { TrackFollower } from "../net/track-follower";
import { onBoostPad } from "../render/boost-fx";
import { GLITCH } from "../render/glitch-math";
import { PLAYER_COLORS } from "../render/palette";
import { createRenderer } from "../render/renderer";
import type { CarView } from "../render/types";
import { ATTRACT, attractShot } from "./attract-plan";
import { blendCar, createFixedStep } from "./fixed-step";

const DT = 1 / 60;
const MAX_FRAME = 0.1;
const SCALE = 0.72;
/** The menu covers the left, so the race is framed this share of the picture to the right. */
const OFFSET = 0.17;
const RESPAWN_BACK = 220;
const DRIFT_LATERAL = 120;
// A few Runners picked at random, so the title screen shows the bots you'll race.
const FIELD = [...RUNNERS].sort(() => Math.random() - 0.5);

export function startAttract(app: Application, onTrack: (name: string) => void = () => {}): { stop(): void } {
  const renderer = createRenderer(app);
  const firstTrack = Math.floor(Math.random() * PRESET_TRACKS.length);
  const field = FIELD.slice(0, ATTRACT.cars);
  const minds = field.map(() => newBotMind());
  let elapsed = 0;
  const clock = createFixedStep(DT, MAX_FRAME);
  let round = -1;
  let track: Track;
  let trackName = "";
  let cars: CarState[] = [];
  // Each car's state one step back, to draw between: a car that respawns starts both at its new spot.
  let prev: CarState[] = [];
  let camera: Camera = { x: 0, y: 0, scale: SCALE };
  const follower = new TrackFollower();

  const load = (index: number) => {
    const preset = PRESET_TRACKS[index]!;
    track = buildTrack(preset.points, preset.features);
    trackName = preset.name;
    onTrack(trackName);
    renderer.glitch(GLITCH.phase);
    cars = gridSlots(track, field.length).map((s) => ({ x: s.x, y: s.y, angle: s.angle, vx: 0, vy: 0 }));
    prev = cars;
    camera = { x: cars[0]!.x, y: cars[0]!.y, scale: SCALE };
  };

  const step = () => {
    const respawned = new Set<number>();
    prev = cars;
    cars = cars.map((car, i) => {
      const id = field[i]!.name;
      const near = follower.near(id);
      const next = stepWorldCar(car, botInput(car, track, field[i]!.style, Math.random, { near, mind: minds[i] }), DT, { track, hazards: [], now: elapsed, carId: id, near }).car;
      const at = follower.follow(track, id, next.x, next.y);
      if (!fellOffAt(track, at)) return next;
      const [x, y, angle] = pointAt(track, at.s - RESPAWN_BACK);
      respawned.add(i);
      return { x, y, angle, vx: 0, vy: 0 };
    });
    if (respawned.size) prev = prev.map((p, i) => (respawned.has(i) ? cars[i]! : p));
  };

  const view = (car: CarState, i: number): CarView => ({
    id: field[i]!.name,
    name: field[i]!.name,
    color: PLAYER_COLORS[i % PLAYER_COLORS.length]!,
    x: car.x,
    y: car.y,
    angle: car.angle,
    speed: speedOf(car),
    drifting: Math.abs(-car.vx * Math.sin(car.angle) + car.vy * Math.cos(car.angle)) > DRIFT_LATERAL,
    boosting: onBoostPad(track, car.x, car.y, follower.near(field[i]!.name)),
    s: follower.near(field[i]!.name),
    upper: bridgeAt(track, follower.near(field[i]!.name) ?? 0),
    alive: true,
    frozen: false,
    isYou: false,
  });

  const tick = (ticker: Ticker) => {
    const frame = Math.min(MAX_FRAME, ticker.deltaMS / 1000);
    const shot = attractShot(elapsed, firstTrack, PRESET_TRACKS.length, field.length);
    if (shot.round !== round) {
      round = shot.round;
      load(shot.track);
    }
    const t = clock.advance(frame, () => {
      step();
      elapsed += DT;
    });
    const drawn = cars.map((car, i) => blendCar(prev[i] ?? car, car, t));
    camera = stepCamera(camera, drawn[shot.focus]!, frame, SCALE);
    const framed = { ...camera, x: camera.x - OFFSET * VIEW.width * camera.scale };
    renderer.render({ camera: framed, track, trackName, cars: drawn.map(view), hazards: [], now: elapsed, aim: null, dangerLine: null, contact: true });
  };

  app.ticker.add(tick);
  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      app.ticker.remove(tick);
      renderer.destroy();
    },
  };
}

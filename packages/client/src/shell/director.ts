import { buildTrack, PRESET_TRACKS, type Camera, type Phase, type Track } from "@neon/sim";
import type { CarView, FrameView, Renderer } from "../render/types";
import { GLITCH } from "../render/glitch-math";
import { reducedMotion } from "../render/motion";
import { signedGap } from "../ui/race-watch";
import { createReplay, type ReplayFrame } from "./replay";
import { onRight, openingShot, preShow, winnerShot } from "./shots";

const LOBBY_SHARE = { local: 0.18, online: 0.31 };
const RESULTS = { scale: 0.85, share: 0.17 };
/** Building a district stalls a few frames, so scrolling past tracks doesn't build each one. */
const SETTLE = 0.25;
/** Keep filming this long after a round is won, so the replay shows the last car go. */
const RECORD_AFTER = 1.2;

const gridMiddle = (track: Track, cars: readonly CarView[]) => {
  const from = cars[0]?.s ?? 0;
  const gaps = cars.map((c) => signedGap(c.s ?? from, from, track.length));
  return from + (Math.min(0, ...gaps) + Math.max(0, ...gaps)) / 2;
};

/** Points the pirate stream's camera whenever nobody is driving: the lobby, the countdown and the results. */
export function createDirector(renderer: Renderer, kind: keyof typeof LOBBY_SHARE) {
  const replay = createReplay();
  const still = reducedMotion();
  const luck = Math.random();
  let phase: Phase | null = null;
  let since = performance.now();
  let wanted = { name: "", at: 0 };
  let preview: { name: string; track: Track } | null = null;
  const joined = new Map<string, number>();
  const clock = () => performance.now() / 1000;
  const elapsed = () => (performance.now() - since) / 1000;

  const previewOf = (names: readonly string[]) => {
    const name = names[Math.floor(luck * names.length)] ?? PRESET_TRACKS[0]!.name;
    if (wanted.name !== name) wanted = { name, at: clock() };
    if (!preview || (preview.name !== name && clock() - wanted.at >= SETTLE)) {
      const preset = PRESET_TRACKS.find((t) => t.name === name) ?? PRESET_TRACKS[0]!;
      if (preview) renderer.glitch(GLITCH.phase);
      preview = { name: preset.name, track: buildTrack(preset.points, preset.features) };
    }
    return preview;
  };

  return {
    enter(next: Phase) {
      phase = next;
      since = performance.now();
      if (next === "countdown") replay.clear();
    },
    lobby(tracks: readonly string[], players: readonly { id: string; name: string; color: number }[], now: number): FrameView {
      const { name, track } = previewOf(tracks);
      const t = clock();
      for (const id of joined.keys()) if (!players.some((p) => p.id === id)) joined.delete(id);
      const arrivals = players.map((p) => {
        if (!joined.has(p.id)) joined.set(p.id, t);
        return { ...p, age: still ? Infinity : t - joined.get(p.id)! };
      });
      const shot = preShow(track, arrivals, still ? 0 : t);
      return { camera: onRight(shot.camera, LOBBY_SHARE[kind]), track, trackName: name, cars: shot.cars, hazards: [], now };
    },
    /** The race's camera, or a move away from it while nobody is driving. */
    camera(race: Camera, track: Track | null, cars: readonly CarView[], shot: { countdown: number; round: number; winner: string | null }): Camera {
      if (still || !track) return race;
      if (phase === "countdown") return openingShot(race, track, gridMiddle(track, cars), shot.countdown, shot.round <= 1);
      if (phase === "roundEnd") return winnerShot(race, cars.find((c) => c.id === shot.winner && c.alive) ?? null, elapsed());
      return race;
    },
    record(frame: ReplayFrame) {
      if (phase === "race" || (phase === "roundEnd" && elapsed() < RECORD_AFTER)) replay.record(clock(), frame);
    },
    /** Do something now, and again each time the replay reaches this moment. */
    capture(moment: () => void) {
      moment();
      replay.mark(clock(), moment);
    },
    filmed: () => replay.ready(),
    results(track: Track | null, trackName: string, winner: string | null): FrameView | null {
      const shown = track && replay.play(elapsed());
      if (!shown) return null;
      if (shown.cut && !still) renderer.glitch(GLITCH.phase);
      for (const fire of shown.moments) fire();
      const { cars, hazards, now, line, camera } = shown.frame;
      const star = cars.find((c) => c.id === winner && c.alive) ?? camera;
      return { camera: onRight({ x: star.x, y: star.y, scale: RESULTS.scale }, RESULTS.share), track, trackName, cars, hazards, now, dangerLine: line };
    },
  };
}

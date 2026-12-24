import { h } from "../dom";
import { formatClock } from "./viewers";
import { hash01 } from "./stream-seed";
import "./rails.css";

const SEGMENTS = 32;
const HOT_FROM = 0.8;
const BEAT_MS = 125;

let excitement = 0;

/** How worked up the stream is, 0 to 1: it drives the meter beside the picture. */
export const setExcitement = (level: number) => void (excitement = Math.max(0, Math.min(1, level)));

export function meterLevel(beat: number, excited: number): number {
  const wobble = hash01(9, beat) * 0.22;
  return Math.min(1, 0.3 + wobble + excited * 0.5);
}

/** Dresses the bars a wide screen leaves either side of the picture as part of the broadcast. */
export function mountRails(ui: HTMLElement): void {
  const clock = h("div", { class: "rail-clock" });
  const segments = Array.from({ length: SEGMENTS }, (_, i) => h("i", { class: i / SEGMENTS >= HOT_FROM ? "hot" : "" }));
  ui.before(
    h("div", { class: "rail left", ariaHidden: "true" }, h("div", { class: "rail-mark" }, "Neon", h("b", {}, "//"), "Pirate.tv"), clock),
    h("div", { class: "rail right", ariaHidden: "true" }, h("div", { class: "rail-meter" }, ...segments)),
  );
  let beat = 0;
  window.setInterval(() => {
    beat++;
    clock.textContent = formatClock(performance.now() / 1000);
    const level = meterLevel(beat, excitement);
    segments.forEach((s, i) => s.classList.toggle("lit", i / SEGMENTS < level));
  }, BEAT_MS);
}

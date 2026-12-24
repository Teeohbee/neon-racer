import { h } from "../dom";
import { placeOf } from "./places";

/** The caption over the race behind the title: which track, and where in the city. */
export function createNowShowing() {
  const el = h("div", { class: "title-now" });
  return {
    el,
    show(track: string) {
      el.replaceChildren(h("div", { class: "title-now-place" }, placeOf(track)), h("div", { class: "title-now-name nr-display" }, track));
      el.classList.remove("cut");
      void el.offsetWidth;
      el.classList.add("cut");
    },
  };
}

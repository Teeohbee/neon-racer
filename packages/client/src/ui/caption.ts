import { h } from "../dom";
import "./caption.css";

/** The broadcast's title card: a big name with a line of context, wiped on over the picture. */
export function createCaption(parent: HTMLElement) {
  const el = h("div", { class: "caption" });
  parent.append(el);
  return {
    show(title: string, context: string) {
      el.replaceChildren(h("div", { class: "caption-title nr-display" }, title), h("div", { class: "caption-context" }, context));
    },
    hide() {
      el.replaceChildren();
    },
  };
}

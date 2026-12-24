import type { PlayerInfo } from "@neon/sim";
import { h } from "../dom";
import "./podium.css";

const AWARD_FIRST = 2.4;
const AWARD_GAP = 1.8;
const LONG_NAME = 9;
const VERY_LONG_NAME = 13;
const LONG_TITLE = 14;

export interface PodiumEntry {
  name: string;
  color: string;
  value: string;
}

export interface AwardCard {
  title: string;
  blurb: string;
  stat: string;
  winner: PodiumEntry;
}

export function finalStandings(players: PlayerInfo[], winner: string | null): PlayerInfo[] {
  return [...players].sort((a, b) => b.score - a.score || Number(b.id === winner) - Number(a.id === winner));
}

export function awardDelay(index: number): number {
  return AWARD_FIRST + index * AWARD_GAP;
}

export function nameFit(name: string): "" | "long" | "very-long" {
  const length = [...name].length;
  return length > VERY_LONG_NAME ? "very-long" : length > LONG_NAME ? "long" : "";
}

export interface PodiumSounds {
  click?: () => void;
  reveal?: () => void;
}

export function createPodium(parent: HTMLElement, sounds: PodiumSounds = {}) {
  const layer = h("div", { class: "podium-layer" });
  const actions = h("div", { class: "podium-actions" });
  parent.append(layer);
  actions.addEventListener("click", (e) => {
    if (e.target instanceof Element && e.target.closest("button:not(:disabled)")) sounds.click?.();
  });
  layer.addEventListener("animationstart", (e) => {
    if (e.animationName === "award-reveal") sounds.reveal?.();
  });

  const table = (entries: PodiumEntry[]) =>
    h(
      "ol",
      {},
      ...entries.map((e, i) =>
        h("li", { class: "result-row", style: `--c:${e.color}; --i:${i}` }, h("span", { class: "result-place" }, String(i + 1)), h("span", { class: "result-name", title: e.name }, e.name), h("span", { class: "result-value" }, e.value)),
      ),
    );

  return {
    round(round: number, winner: PodiumEntry | null, results: PodiumEntry[]) {
      layer.replaceChildren(
        h(
          "div",
          { class: "podium round" },
          h(
            "div",
            { class: "round-call" },
            h("div", { class: "round-kicker" }, winner ? `Round ${round} goes to` : `Round ${round}`),
            winner
              ? h("div", { class: `round-name nr-display ${nameFit(winner.name)}`, style: `--c:${winner.color}` }, winner.name)
              : h("div", { class: "round-name nr-display nobody" }, "Nobody survived"),
          ),
          table(results),
        ),
      );
    },
    match(title: string, subtitle: string, standings: PodiumEntry[], awards: AwardCard[], replaying: boolean) {
      actions.replaceChildren();
      layer.replaceChildren(
        h(
          "div",
          { class: "podium match" },
          h("div", { class: "match-desk" }, h("h1", { class: [...title].length > LONG_TITLE ? "long" : "" }, title), h("p", { class: "match-rules" }, subtitle), table(standings), actions),
          replaying ? h("div", { class: "match-replay nr-tag" }, "Replay") : null,
          awards.length
            ? h(
                "div",
                { class: "podium-awards" },
                ...awards.map((a, i) =>
                  h(
                    "div",
                    { class: "award", style: `--c:${a.winner.color}; animation-delay:${awardDelay(i)}s` },
                    h("div", { class: "award-title" }, a.title),
                    h("div", { class: "award-winner" }, a.winner.name),
                    h("div", { class: "award-stat" }, a.stat),
                    h("div", { class: "award-blurb" }, a.blurb),
                  ),
                ),
              )
            : null,
        ),
      );
    },
    actions(...children: HTMLElement[]) {
      actions.replaceChildren(...children);
    },
    hide() {
      layer.replaceChildren();
    },
  };
}

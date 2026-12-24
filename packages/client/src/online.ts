import type { Application, Ticker } from "pixi.js";
import {
  boostAt,
  bridgeAt,
  buildTrack,
  COUNTDOWN_SECONDS,
  describeProblem,
  EMOTES,
  HAZARD_KINDS,
  HAZARD_SPECS,
  isFrozen,
  nearestOnTrack,
  pointAt,
  MAX_PLAYERS,
  smoothLoop,
  stepWorldCar,
  SLOW_FACTOR,
  SUDDEN_DEATH_AT,
  TICK_RATE,
  TRACK_WIDTH,
  validateDrawing,
  WORLD,
  VIEW,
  type Award,
  type Camera,
  type CarSnap,
  type CarState,
  type EliminationReason,
  type Emote,
  type GameEvent,
  type HazardKind,
  type Point,
  type ServerMsg,
  type Track,
  type TrackProblem,
} from "@neon/sim";
import { h } from "./dom";
import { TrackFollower } from "./net/track-follower";
import { createDirector } from "./shell/director";
import { createCaption } from "./ui/caption";
import { placeOf } from "./ui/places";
import { isLegEnd, matchStandings, rematchLabel, stillWaiting, tallyLine } from "./ui/match-end";
import { createKeyboard, isTyping } from "./input";
import { connect } from "./net/connection";
import { createDrafting } from "./net/drafting";
import { CameraLead } from "./net/camera-lead";
import { SnapshotBuffer } from "./net/interpolation";
import { createNetStats } from "./net/net-stats";
import { Predictor } from "./net/prediction";
import { css, HAZARD_COLORS, playerColor } from "./render/palette";
import { EMOTE_GLYPHS, EMOTE_KEYS, floatEmote } from "./ui/emotes";
import { report, setPerfExtra, setReportContext } from "./report";
import { hazardIcon } from "./ui/hazard-icons";
import { IMPACT } from "./render/impact";
import { PULSE } from "./render/envelopes";
import { GLITCH } from "./render/glitch-math";
import { createRenderer } from "./render/renderer";
import type { CarView, SketchView } from "./render/types";
import { createMinimap } from "./minimap";
import { displaySettingsWidget } from "./display-widget";
import { createSketchTool } from "./sketch";
import { audio, audioSettingsWidget, dangerLevel, screenPan, type Mood } from "./audio";
import { countdownLabel, createCountdown } from "./ui/countdown";
import { formatDelta, formatScore } from "./ui/format";
import { createPodium } from "./ui/podium";
import { createStreamHud } from "./ui/stream-hud";
import { bindLobbyShell, copyInvite } from "./shell/lobby-shell";
import { cupPicker, trackPicker, trackThumbs, winPicker } from "./ui/lobby-settings";
import "./online.css";

type RoomMsg = Extract<ServerMsg, { t: "room" }>;

const DT = 1 / TICK_RATE;
const STATE_EVERY = 3;
const SKETCH_FLUSH_EVERY = 6;
const DRIFT_LATERAL = 120;
const HAZARD_LABELS: Record<HazardKind, string> = { block: "Block", slow: "Slow", freeze: "Freeze" };
const HAZARD_EFFECTS: Record<HazardKind, string> = {
  block: `Wall · ${HAZARD_SPECS.block.duration}s`,
  slow: `Slows ${Math.round((1 - SLOW_FACTOR) * 100)}% · ${HAZARD_SPECS.slow.duration}s`,
  freeze: `Freezes a car · ${HAZARD_SPECS.freeze.duration}s`,
};
const YOUR_OUT_REASONS: Record<EliminationReason, string> = { line: "The line caught you", fell: "You fell off", left: "You left" };
const HAZARD_HELP_KEY = "neon-racer:hazard-help-seen";
const worldCamera: Camera = { x: WORLD.width / 2, y: WORLD.height / 2, scale: WORLD.width / VIEW.width };
const BUMP_DV = 150;
const BUMP_FULL = 500;
const BUMP_GAP_MS = 150;
const MOODS: Record<RoomMsg["phase"], Mood> = { lobby: "lobby", sketch: "lobby", countdown: "race", race: "race", roundEnd: "race", matchEnd: "lobby" };

export interface OnlineOptions {
  room: string;
  name: string;
}

export function startOnline(app: Application, ui: HTMLElement, opts: OnlineOptions, onExit: (reason?: string) => void): () => void {
  const renderer = createRenderer(app);
  const director = createDirector(renderer, "online");
  const conn = connect(opts.room, opts.name);
  const connectedAt = performance.now();
  const keyboard = createKeyboard();
  const tool = createSketchTool(app.canvas, (x, y) => renderer.screenToWorld(x, y));
  const buffer = new SnapshotBuffer();
  const netStats = createNetStats();
  setPerfExtra(netStats.take);
  const cameraLead = new CameraLead();
  const follower = new TrackFollower();
  const predictor = new Predictor({ x: 0, y: 0, angle: 0, vx: 0, vy: 0 });
  const drafting = createDrafting(() => audio.sfx.slipstream());
  const audioWidget = audioSettingsWidget();
  const displayWidget = displaySettingsWidget();
  const minimap = createMinimap(ui);

  let you = "";
  let info: RoomMsg | null = null;
  let track: Track | null = null;
  let trackName = "";
  let watched: Point[] = [];
  let watchedPreview: Point[] | null = null;
  let localProblems: TrackProblem[] = [];
  let serverProblems: TrackProblem[] = [];
  let drawPreview: Point[] | null = null;
  let local: CarState | null = null;
  let myAlive = false;
  let hazardHelpSeen = localStorage.getItem(HAZARD_HELP_KEY) === "1";
  let resetFromSnap = false;
  let roundWinner: string | null = null;
  let roundResults: { id: string; delta: number }[] = [];
  let matchWinner: string | null = null;
  let awards: Award[] = [];
  let cupWinner: string | null = null;
  let hazardKind: HazardKind = "block";
  let mouse: Point | null = null;
  let steps = 0;
  let acc = 0;
  let sketchDirty = false;
  let sentCount = 0;
  let sentFirst: Point | undefined;
  let lastCountdown = -1;
  let ended = false;
  let roomReceivedAt = performance.now();
  let heard: { cars: CarView[]; camera: Camera; line: number | null } | null = null;
  let onBoost = false;
  let lastVelocity: { vx: number; vy: number } | null = null;
  let lastBumpAt = 0;
  const hazardsSeen = new Map<number, boolean>();

  const root = h("div", { class: "online" });
  const top = h("div", { class: "online-top" });
  const topInfo = h("div", { class: "online-top-info" });
  top.append(topInfo, audioWidget.el, h("button", { class: "leave", onclick: () => leave() }, "Leave"));
  audioWidget.el.after(displayWidget.el);
  const center = h("div", { class: "online-center" });
  const bottom = h("div", { class: "online-bottom" });
  const live = { timer: h("span"), goal: h("span"), sudden: h("div", { class: "sudden" }), cooldowns: new Map<HazardKind, HTMLElement>() };
  const thumbs = trackThumbs();
  root.append(top, center, bottom);
  const countdown = createCountdown(root);
  const caption = createCaption(root);
  const podium = createPodium(root, { click: audio.sfx.click, reveal: audio.sfx.reveal });
  const stream = createStreamHud(root, top, (id) => shortName(id));
  const uiClick = (e: MouseEvent) => {
    if (e.target instanceof Element && e.target.closest("button:not(:disabled)")) audio.sfx.click();
  };
  center.addEventListener("click", uiClick);
  bottom.addEventListener("click", uiClick);
  ui.append(root);
  const unbindShell = bindLobbyShell(root, { active: () => info?.phase === "lobby" || info?.phase === "matchEnd", leave: () => leave() });

  const player = (id: string | null | undefined) => info?.players.find((p) => p.id === id);
  const nameOf = (id: string | null | undefined) => player(id)?.name ?? "Someone";
  const shortName = (id: string | null | undefined) => {
    const p = player(id);
    return p ? p.name : "Someone";
  };
  const entry = (id: string, value: string) => ({ name: shortName(id), color: css(playerColor(player(id)?.color ?? 0)), value });
  const isDrawer = () => info?.phase === "sketch" && info.drawerId === you;
  const serverNow = () => buffer.serverNow(performance.now());

  const leave = (reason?: string) => {
    if (ended) return;
    ended = true;
    onExit(reason);
  };

  conn.onClose((e) => {
    report("disconnect", { code: e.code, reason: e.reason || undefined, phase: info?.phase, round: info?.round, connectedS: Math.round((performance.now() - connectedAt) / 1000) });
    leave("Disconnected from the server");
  });
  conn.onMessage((msg) => {
    switch (msg.t) {
      case "welcome":
        you = msg.you;
        history.replaceState(null, "", `?room=${msg.code}`);
        setReportContext({ room: msg.code, player: you });
        break;
      case "error":
        report("server_error", { message: msg.message, room: opts.room });
        leave(msg.message);
        break;
      case "room": {
        const prev = info?.phase;
        info = msg;
        roomReceivedAt = performance.now();
        if (prev !== msg.phase) {
          setReportContext({ phase: msg.phase });
          enterPhase();
        }
        drawUI();
        break;
      }
      case "sketch":
        if (msg.reset) watched = [];
        watched = [...watched, ...msg.points];
        watchedPreview = watched.length >= 10 ? smoothLoop(watched) : null;
        break;
      case "problems":
        serverProblems = msg.problems;
        drawUI();
        break;
      case "track":
        track = buildTrack(msg.raw, msg.features);
        trackName = msg.name;
        buffer.clear();
        resetFromSnap = true;
        break;
      case "snap":
        onSnap(msg);
        break;
      case "event":
        onEvent(msg.event);
        break;
    }
  });

  function enterPhase() {
    if (!info) return;
    if (info.phase === "sketch") {
      watched = [];
      watchedPreview = null;
      serverProblems = [];
      localProblems = [];
      drawPreview = null;
      track = null;
      roundWinner = null;
      sentCount = 0;
      sentFirst = undefined;
      tool.clear();
      if (info.drawerId === you) tool.enable();
      else tool.disable();
    } else {
      tool.disable();
    }
    if (info.phase === "lobby") {
      matchWinner = null;
      cupWinner = null;
      awards = [];
      track = null;
    }
    if (info.phase === "countdown") {
      renderer.glitch(GLITCH.phase);
      roundResults = [];
      resetFromSnap = true;
    }
    director.enter(info.phase);
    root.dataset.phase = info.phase;
    if (info.phase === "countdown") caption.show(info.round > 1 ? `Round ${info.round}` : trackName, info.round > 1 ? trackName : placeOf(trackName));
    else caption.hide();
    stream.phase(info.phase, info.code);
    if (info.phase === "race") audio.sfx.go();
    if (info.phase !== "countdown") countdown.show(info.phase === "race" ? "GO" : null);
    if (info.phase === "roundEnd") podium.round(info.round, roundWinner ? entry(roundWinner, "") : null, roundResults.map((r) => entry(r.id, formatDelta(r.delta))));
    else if (info.phase === "matchEnd") {
      renderer.glitch(GLITCH.matchEnd);
      const rules = info.win.kind === "laps" ? `${info.win.laps} laps of ${trackName}` : `First to ${info.win.target} on ${trackName}`;
      const tally = tallyLine(info.players);
      const replaying = director.filmed();
      const standings = matchStandings(info, matchWinner).map((s) => entry(s.id, s.score));
      if (info.cup) {
        const title = isLegEnd(info) ? `${shortName(matchWinner)} takes leg ${info.leg}` : `${shortName(cupWinner)} wins the cup!`;
        const subtitle = [`Leg ${info.leg} of ${info.cup} · ${rules}`, tally].filter(Boolean).join(". ");
        podium.match(title, subtitle, standings, isLegEnd(info) ? [] : awards.map(({ id, ...a }) => ({ ...a, winner: entry(id, "") })), replaying);
      } else {
        podium.match(`${shortName(matchWinner)} wins!`, [rules, tally].filter(Boolean).join(". "), standings, awards.map(({ id, ...a }) => ({ ...a, winner: entry(id, "") })), replaying);
      }
    } else podium.hide();
    if (info.phase !== "race") audio.danger(0);
  }

  function onSnap(snap: Extract<ServerMsg, { t: "snap" }>) {
    netStats.snap(buffer.push(snap, performance.now()));
    hazardSounds(snap);
    const mine = snap.cars.find((c) => c.id === you);
    if (!mine) {
      myAlive = false;
      return;
    }
    if (resetFromSnap) {
      local = carOf(mine);
      predictor.reset(carOf(mine));
      cameraLead.reset();
      resetFromSnap = false;
    }
    myAlive = mine.alive;
    if (info?.mode === "contact" && mine.alive && snap.phase === "race") netStats.corrected(predictor.reconcile(carOf(mine), mine.ack, DT, { ...stepContext(), now: snap.now }));
    if (mine.alive && snap.phase === "race") netStats.roundTrip(ticksInFlight() * DT * 1000);
  }

  function onEvent(event: GameEvent) {
    stream.event(event);
    switch (event.kind) {
      case "emote": {
        const color = css(playerColor(player(event.id)?.color ?? 0));
        stream.emote(nameOf(event.id), color, EMOTE_GLYPHS[event.emote]);
        floatEmote(root, event.emote, nameOf(event.id), color);
        break;
      }
      case "eliminated": {
        const car = buffer.latest()?.cars.find((c) => c.id === event.id);
        const color = playerColor(player(event.id)?.color ?? 0);
        if (car && event.reason === "fell") director.capture(() => renderer.fall({ ...car, color }));
        else if (car) director.capture(() => renderer.explode(car.x, car.y, color, event.reason === "line" ? "line" : undefined));
        if (car) renderer.impact(car.x, car.y, event.id === you ? IMPACT.eliminatedYou : IMPACT.eliminated);
        if (event.id === you) {
          myAlive = false;
          renderer.pulse(PULSE.eliminated);
          renderer.signalLost();
          audio.sfx.eliminated(event.reason);
          audio.danger(0);
          stream.alert(hazardHelpSeen ? YOUR_OUT_REASONS[event.reason] : `${YOUR_OUT_REASONS[event.reason]} - drop hazards with 1/2/3 + click, emote with 4-7`);
        } else {
          audio.sfx.eliminated(event.reason, { you: false, pan: car && heard ? screenPan(car, heard.camera) : 0 });
        }
        break;
      }
      case "roundScored":
        roundResults = event.results;
        stream.dismissAlert();
        break;
      case "roundWon":
        roundWinner = event.id;
        if (event.id === you) audio.sfx.roundWin();
        break;
      case "matchWon":
        matchWinner = event.id;
        audio.sfx.matchWin();
        break;
      case "awards":
        awards = event.awards;
        break;
      case "cupWon":
        cupWinner = event.id;
        break;
    }
    drawUI();
  }

  function stepContext() {
    const latest = buffer.latest();
    return { track, hazards: latest?.hazards ?? [], now: serverNow(), carId: you, draft: drafting.own(you), near: follower.near(you) };
  }

  function step() {
    steps++;
    if (info?.phase === "race" && myAlive && track && local) {
      const input = keyboard.read();
      drafting.step(you, info.mode === "ghost" ? local : predictor.state, buffer.sample(performance.now())?.cars ?? [], DT);
      if (info.mode === "ghost") {
        // The server meets this position a round trip on from the newest snapshot, so time hazards for then.
        local = stepWorldCar(local, input, DT, { ...stepContext(), now: (buffer.latest()?.now ?? 0) + ticksInFlight() * DT }).car;
        if (steps % STATE_EVERY === 0) conn.send({ t: "state", seq: steps, car: local });
      } else {
        const entry = predictor.step(input, DT, stepContext());
        conn.send({ t: "input", seq: entry.seq, input: entry.input });
      }
    }
    if (sketchDirty && steps % SKETCH_FLUSH_EVERY === 0) flushSketch();
  }

  function flushSketch() {
    sketchDirty = false;
    const points = tool.points;
    const reset = points[0] !== sentFirst || points.length < sentCount;
    conn.send({ t: "sketch", points: reset ? points : points.slice(sentCount), reset });
    sentCount = points.length;
    sentFirst = points[0];
  }

  tool.onChange((points) => {
    if (!isDrawer()) return;
    sketchDirty = true;
    serverProblems = [];
    drawPreview = points.length >= 10 ? smoothLoop(points) : null;
    localProblems = points.length >= 10 ? validateDrawing(points) : [];
    drawUI();
  });

  const onKey = (e: KeyboardEvent) => {
    if (isTyping(e.target)) return;
    if (isDrawer()) {
      if (e.key === "Enter") {
        flushSketch();
        conn.send({ t: "submit" });
      }
      if (e.key === "c" || e.key === "C") tool.clear();
    }
    const index = ["1", "2", "3"].indexOf(e.key);
    if (index >= 0) {
      hazardKind = HAZARD_KINDS[index]!;
      drawUI();
    }
    const emote = EMOTES[EMOTE_KEYS.indexOf(e.key as (typeof EMOTE_KEYS)[number])];
    if (emote && info?.phase === "race" && !myAlive) sendEmote(emote);
  };
  const onPointerMove = (e: PointerEvent) => {
    const rect = app.canvas.getBoundingClientRect();
    mouse = renderer.screenToWorld(e.clientX - rect.left, e.clientY - rect.top);
  };
  const onPointerDown = (e: PointerEvent) => {
    if (info?.phase !== "race" || myAlive || !mouse || e.button !== 0) return;
    if (serverNow() >= (buffer.latest()?.cooldowns[you]?.[hazardKind] ?? 0)) audio.sfx.hazardPlaced();
    conn.send({ t: "hazard", kind: hazardKind, x: mouse[0], y: mouse[1] });
    learnHazards();
  };
  const sendEmote = (emote: Emote) => {
    conn.send({ t: "emote", emote });
    learnHazards();
  };
  // The knockout help shows until the player has dropped a hazard or emoted once, then never again on this browser.
  const learnHazards = () => {
    if (hazardHelpSeen) return;
    hazardHelpSeen = true;
    localStorage.setItem(HAZARD_HELP_KEY, "1");
    drawUI();
  };
  window.addEventListener("keydown", onKey);
  app.canvas.addEventListener("pointermove", onPointerMove);
  app.canvas.addEventListener("pointerdown", onPointerDown);

  const tick = (ticker: Ticker) => {
    acc = Math.min(acc + ticker.deltaMS / 1000, DT * 10);
    while (acc >= DT) {
      step();
      acc -= DT;
    }
    render(ticker.deltaMS / 1000);
    updateLive();
    updateAudio();
    stream.update(track, heard, serverNow());
  };
  app.ticker.add(tick);

  function render(frameDt: number) {
    const phase = info?.phase ?? "lobby";
    const now = serverNow();
    if (phase === "sketch") {
      heard = null;
      const sketch: SketchView = isDrawer()
        ? { points: tool.points, preview: drawPreview, valid: localProblems.length === 0 }
        : { points: watched, preview: watchedPreview, valid: true };
      renderer.render({ camera: worldCamera, track: null, trackName: null, cars: [], hazards: [], now, sketch });
      minimap.update(null, [], null);
      return;
    }
    const between =
      phase === "lobby" && info
        ? director.lobby(info.tracks, info.players.map((p) => ({ id: p.id, name: p.name, color: playerColor(p.color) })), now)
        : phase === "matchEnd"
          ? director.results(track, trackName, matchWinner)
          : null;
    const sampled = between ? null : buffer.sample(performance.now());
    if (phase === "race") netStats.frame(buffer.starved(performance.now()));
    if (!sampled) {
      heard = null;
      renderer.render(between ?? { camera: worldCamera, track: null, trackName: null, cars: [], hazards: [], now });
      minimap.update(null, [], null);
      return;
    }
    const hazards = sampled.snap.hazards;
    const cars = sampled.cars.map((c) => carView(c, hazards, now));
    drafting.paint(cars, performance.now() / 1000);
    const cooldown = buffer.latest()?.cooldowns[you]?.[hazardKind] ?? 0;
    const aim =
      phase === "race" && !myAlive && mouse
        ? { x: mouse[0], y: mouse[1], kind: hazardKind, radius: HAZARD_SPECS[hazardKind].radius, ready: now >= cooldown }
        : null;
    // Your car is drawn ahead of the snapshots, where your inputs will put it, so draw the line and camera that far
    // ahead too: the line the server will judge you against, and a frame that keeps you in it when you lead.
    // Watching, everything is drawn as the snapshots have it, the camera easing back there once you are out.
    const ahead = phase === "race" && myAlive;
    const line = ahead ? buffer.lineAhead(ticksInFlight()) : sampled.line;
    const raced = cameraLead.frame(sampled.camera, ahead ? buffer.cameraAhead(ticksInFlight()) : null, frameDt);
    const counted = phase === "countdown" ? COUNTDOWN_SECONDS - Math.max(0, (info?.remaining ?? 0) - (performance.now() - roomReceivedAt) / 1000) : 0;
    const camera = director.camera(raced, track, cars, { countdown: counted, round: info?.round ?? 1, winner: roundWinner });
    director.record({ cars, camera: raced, line, hazards, now });
    heard = { cars, camera, line };
    renderer.render({ camera, track, trackName: track ? trackName : null, cars, hazards, now, aim, dangerLine: line, contact: info?.mode === "contact" });
    minimap.update(phase === "roundEnd" ? null : track, cars, camera, line);
  }

  /** Ticks of your driving the server hasn't applied yet as of the newest snapshot: inputs (contact) or states (ghost). */
  function ticksInFlight(): number {
    const ack = buffer.latest()?.cars.find((c) => c.id === you)?.ack ?? 0;
    return (info?.mode === "contact" ? predictor.lastSeq : steps) - ack;
  }

  function carView(snap: CarSnap, hazards: Extract<ServerMsg, { t: "snap" }>["hazards"], now: number): CarView {
    const mine = snap.id === you && myAlive && local;
    const car = mine ? (info?.mode === "contact" ? predictor.rendered : local!) : snap;
    const lateral = -car.vx * Math.sin(car.angle) + car.vy * Math.cos(car.angle);
    const frozen = isFrozen(snap.id, hazards, now);
    const p = player(snap.id);
    const at = track ? follower.follow(track, snap.id, car.x, car.y) : null;
    return {
      id: snap.id,
      name: p ? p.name : "",
      color: playerColor(p?.color ?? 0),
      x: car.x,
      y: car.y,
      angle: car.angle,
      // A frozen car holds its speed for when it thaws, but stands still meanwhile.
      speed: frozen ? 0 : Math.hypot(car.vx, car.vy),
      drifting: !frozen && Math.abs(lateral) > DRIFT_LATERAL,
      boosting: snap.alive && !!at && at.dist <= TRACK_WIDTH / 2 && boostAt(track!, at.s),
      s: at?.s,
      upper: !!at && bridgeAt(track!, at.s),
      alive: snap.alive,
      frozen,
      isYou: snap.id === you,
    };
  }

  function raceStanding(me: CarView): number {
    const alive = heard!.cars.filter((c) => c.alive);
    const line = heard!.line;
    if (!track || line === null || alive.length < 2) return 1;
    const L = track.length;
    const ahead = (c: CarView) => (((c.s ?? nearestOnTrack(track!, c.x, c.y).s) - line) % L + L) % L;
    const mine = ahead(me);
    return alive.filter((c) => c !== me && ahead(c) < mine).length / (alive.length - 1);
  }

  function updateAudio() {
    const phase = info?.phase ?? "lobby";
    const racing = phase === "race" && heard !== null;
    const now = serverNow();
    audio.music.setMood(phase === "race" && now > SUDDEN_DEATH_AT ? "suddenDeath" : MOODS[phase]);
    audio.engines.update(heard && (phase === "race" || phase === "countdown") ? heard.cars : [], heard?.camera ?? worldCamera);
    const me = heard?.cars.find((c) => c.isYou && c.alive);
    if (!racing || !me) {
      audio.music.setIntensity(phase === "race" ? 0.3 : phase === "countdown" ? 0.25 : 0.2);
      audio.danger(0);
      renderer.danger(0);
      onBoost = false;
      lastVelocity = null;
      return;
    }
    audio.music.setIntensity(0.4 + 0.6 * raceStanding(me));
    const line = track && heard!.line !== null ? pointAt(track, heard!.line) : null;
    const danger = line ? dangerLevel(Math.hypot(me.x - line[0], me.y - line[1])) : 0;
    audio.danger(danger);
    renderer.danger(danger);
    if (track) {
      const boosting = me.boosting;
      if (boosting && !onBoost) {
        audio.sfx.boost();
        renderer.pulse(PULSE.boost);
      }
      onBoost = boosting;
    }
    detectBump(now);
  }

  function detectBump(now: number) {
    const state = info?.mode === "contact" ? predictor.state : local;
    if (!state || isFrozen(you, buffer.latest()?.hazards ?? [], now)) {
      lastVelocity = null;
      return;
    }
    const prev = lastVelocity;
    lastVelocity = { vx: state.vx, vy: state.vy };
    if (!prev) return;
    const dv = Math.hypot(state.vx - prev.vx, state.vy - prev.vy);
    const t = performance.now();
    if (dv < BUMP_DV || t - lastBumpAt < BUMP_GAP_MS) return;
    lastBumpAt = t;
    audio.sfx.bump(Math.min(1, dv / BUMP_FULL));
  }

  function hazardSounds(snap: Extract<ServerMsg, { t: "snap" }>) {
    const live = new Set<number>();
    for (const hz of snap.hazards) {
      live.add(hz.id);
      const armed = snap.now >= hz.armsAt;
      const seen = hazardsSeen.get(hz.id);
      if (seen === undefined && !armed) {
        audio.sfx.hazardArming(hz.armsAt - snap.now);
        renderer.hack(hz);
      }
      if (armed && seen === false) audio.sfx.hazardActivate(hz.kind, heard ? screenPan(hz, heard.camera) : 0);
      hazardsSeen.set(hz.id, armed);
    }
    for (const id of hazardsSeen.keys()) if (!live.has(id)) hazardsSeen.delete(id);
  }

  function updateLive() {
    if (!info) return;
    const remaining = Math.max(0, info.remaining - (performance.now() - roomReceivedAt) / 1000);
    live.timer.textContent = `${Math.ceil(remaining)}s`;
    if (info.phase === "countdown") {
      const n = Math.ceil(remaining);
      countdown.show(countdownLabel(remaining));
      if (n !== lastCountdown && n > 0) audio.sfx.countdownTick();
      lastCountdown = n;
    }
    live.goal.textContent = info.win.kind === "laps" ? `Lap ${buffer.latest()?.lap ?? 1}/${info.win.laps}` : `First to ${info.win.target}`;
    const now = serverNow();
    live.sudden.textContent = info.phase === "race" && now > SUDDEN_DEATH_AT ? "SUDDEN DEATH - the line is closing in" : "";
    const cooldowns = buffer.latest()?.cooldowns[you];
    for (const [kind, el] of live.cooldowns) {
      const left = Math.max(0, (cooldowns?.[kind] ?? 0) - now);
      el.style.setProperty("--charge", String(1 - left / HAZARD_SPECS[kind].cooldown));
      el.classList.toggle("ready", left === 0);
      el.querySelector(".hz-wait")!.textContent = left > 0 ? `${Math.ceil(left)}s` : "";
    }
  }

  function drawUI() {
    if (!info) {
      center.replaceChildren(h("div", { class: "panel" }, "Connecting…"));
      return;
    }
    const players = [...info.players].sort((a, b) => b.score - a.score);
    const snapCars = new Map(buffer.latest()?.cars.map((c) => [c.id, c]) ?? []);
    const racing = info.phase === "race" || info.phase === "roundEnd";

    topInfo.replaceChildren(
      h("div", { class: "code" }, `Room ${info.code}`),
      h("div", { class: "round" }, info.phase !== "lobby" ? `Round ${info.round} · ` : "", info.phase !== "lobby" ? live.goal : null),
      h(
        "div",
        { class: "scores" },
        ...players.map((p) =>
          h(
            "span",
            { class: `score${racing && snapCars.get(p.id)?.alive === false ? " out" : ""}`, style: `--c:${css(playerColor(p.color))}`, title: `${p.name} ${formatScore(p.score)}` },
            h("span", { class: "name" }, p.name),
            h("span", { class: "pts" }, formatScore(p.score)),
          ),
        ),
      ),
    );

    center.replaceChildren(...centerPanel());
    bottom.replaceChildren(...hazardBar());
  }

  function centerPanel(): HTMLElement[] {
    const i = info!;
    switch (i.phase) {
      case "lobby": {
        const me = player(you);
        const isHost = i.hostId === you;
        const slots = Array.from({ length: MAX_PLAYERS }, (_, n) => i.players[n] ?? null);
        return [
          h(
            "div",
            { class: "panel lobby" },
            h(
              "div",
              { class: "lobby-head" },
              h("h1", {}, `Room ${i.code}`),
              h("button", { class: "link", onclick: () => copyInvite(location.href) }, "Copy invite link"),
            ),
            h(
              "div",
              { class: "lobby-cols" },
              h(
                "div",
                { class: "lobby-settings" },
                h(
                  "div",
                  { class: "modes" },
                  "Mode: ",
                  h(
                    "span",
                    { class: "seg" },
                    ...(["contact", "ghost"] as const).map((mode) =>
                      h(
                        "button",
                        { class: i.mode === mode ? "on" : "", disabled: !isHost, onclick: () => conn.send({ t: "mode", mode }) },
                        mode === "ghost" ? "Ghost (no contact)" : "Contact (bumping)",
                      ),
                    ),
                  ),
                ),
                winPicker(i.win, isHost, (win) => conn.send({ t: "winCondition", ...win })),
                cupPicker(i.cup, isHost, (legs) => conn.send({ t: "cup", legs })),
                trackPicker(i.tracks, isHost, thumbs, (names) => {
                  if (!info) return;
                  info = { ...info, tracks: names };
                  conn.send({ t: "tracks", names });
                  drawUI();
                }),
              ),
              h(
                "div",
                { class: "lobby-players" },
                h(
                  "ul",
                  { class: "players slots" },
                  ...slots.map((p) =>
                    p
                      ? h(
                          "li",
                          { style: `--c:${css(playerColor(p.color))}` },
                          h("span", { class: "dot" }),
                          h("span", { class: "name" }, `${p.name}${p.id === i.hostId ? " ★" : ""}${p.id === you ? " (you)" : ""}${p.wins ? ` · 🏆${p.wins}` : ""}`),
                          h("span", { class: p.ready ? "ready yes" : "ready" }, p.bot ? "bot" : p.ready ? "ready" : "not ready"),
                          p.bot && isHost ? h("button", { class: "remove", title: "Remove bot", onclick: () => conn.send({ t: "removeBot", id: p.id }) }, "×") : null,
                        )
                      : h(
                          "li",
                          { class: "open" },
                          h("span", { class: "dot" }),
                          h("span", { class: "name" }, "Open slot"),
                          isHost ? h("span", { class: "add-bot" }, h("button", { title: "Add a Runner", onclick: () => conn.send({ t: "addBot" }) }, "+ bot")) : null,
                        ),
                  ),
                ),
                h("button", { class: `big${me?.ready ? " on" : ""}`, onclick: () => conn.send({ t: "ready", ready: !me?.ready }) }, me?.ready ? "Ready ✓" : "Ready up"),
                h("p", { class: "hint" }, i.players.length < 2 ? (isHost ? "Invite someone or add a bot to race." : "Waiting for at least one more racer…") : "Starts when everyone is ready."),
              ),
            ),
          ),
        ];
      }
      case "sketch": {
        const problems = serverProblems.length ? serverProblems : localProblems;
        return [
          h(
            "div",
            { class: "panel slim" },
            isDrawer()
              ? h("div", {}, h("b", {}, "Draw the track! "), "Drag a loop, or click, move and click. ", h("b", {}, "Enter"), " to race · ", h("b", {}, "C"), " to clear · ", live.timer)
              : h("div", {}, `${nameOf(i.drawerId)} is drawing the track… `, live.timer),
            isDrawer() && problems.length ? h("ul", { class: "problems" }, ...problems.map((p) => h("li", {}, describeProblem(p)))) : null,
          ),
        ];
      }
      case "countdown":
      case "race":
        return [live.sudden];
      case "roundEnd":
        return [];
      case "matchEnd":
      {
        const mine = player(you)?.rematch === true;
        const waiting = stillWaiting(i.players);
        podium.actions(
          h("button", { class: `big${mine ? " on" : ""}`, onclick: () => conn.send({ t: "rematch", in: !mine }) }, mine ? "In ✓" : rematchLabel(i)),
          ...(i.hostId === you ? [h("button", { onclick: () => conn.send({ t: "again" }) }, "Change settings")] : []),
          h("button", { onclick: () => leave() }, "Leave"),
          h("p", { class: "hint" }, waiting ? `Waiting for ${waiting} more…` : "Starting…"),
        );
      }
        return [];
    }
  }

  function hazardBar(): HTMLElement[] {
    live.cooldowns.clear();
    if (info?.phase !== "race" || myAlive) return [];
    return [
      h(
        "div",
        { class: "hazards" },
        hazardHelpSeen ? null : h("span", { class: "hint" }, "Click the track to drop it"),
        h(
          "div",
          { class: "hazard-row" },
          ...HAZARD_KINDS.map((kind, idx) => {
            const el = h(
              "button",
              { class: `hazard${kind === hazardKind ? " on" : ""}`, style: `--c:${css(HAZARD_COLORS[kind])}`, ariaPressed: String(kind === hazardKind), onclick: () => ((hazardKind = kind), drawUI()) },
              h("span", { class: "hz-key" }, String(idx + 1)),
              hazardIcon(kind),
              h("span", { class: "hz-name" }, HAZARD_LABELS[kind]),
              h("span", { class: "hz-effect" }, HAZARD_EFFECTS[kind]),
              h("span", { class: "hz-wait" }),
            );
            live.cooldowns.set(kind, el);
            return el;
          }),
        ),
        h(
          "div",
          { class: "emote-row" },
          ...EMOTES.map((emote, idx) =>
            h("button", { class: "emote-btn", title: `Key ${EMOTE_KEYS[idx]}`, onclick: () => sendEmote(emote) }, EMOTE_GLYPHS[emote], h("span", { class: "hz-key" }, EMOTE_KEYS[idx])),
          ),
        ),
      ),
    ];
  }

  drawUI();

  return () => {
    ended = true;
    setReportContext({ room: undefined, player: undefined, phase: undefined });
    setPerfExtra(null);
    unbindShell();
    app.ticker.remove(tick);
    window.removeEventListener("keydown", onKey);
    app.canvas.removeEventListener("pointermove", onPointerMove);
    app.canvas.removeEventListener("pointerdown", onPointerDown);
    conn.close();
    audio.engines.stop();
    audio.danger(0);
    audioWidget.dispose();
    displayWidget.dispose();
    minimap.dispose();
    stream.dispose();
    keyboard.dispose();
    tool.dispose();
    renderer.destroy();
    root.remove();
  };
}

function carOf(c: CarState): CarState {
  return { x: c.x, y: c.y, angle: c.angle, vx: c.vx, vy: c.vy };
}

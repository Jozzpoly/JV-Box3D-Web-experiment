// Who else drives on this ground (2026-12-23, Opus Code).
//
// The Owner, 16 Oct 2026: "jedna gra w wielu oknach, ale każde okno inna kamera/perspektywa, inny npc". Two windows on one
// set of settings used to be two lonely cars. Now every JV window tells the others where its car stands, down to each wheel
// and arm, and draws the cars it hears of on its own ground. One mechanism gives three things: a second camera on the car he
// drives, a friend's car beside his, and his car on the phone.
//
// It travels the way a cursor or a figure does ("gdzie": where I am now): fleeting, never a step, never saved. A message has
// room for 900 characters, so a pose is packed: every part of the rig as 16-bit numbers around the chassis, about 480
// characters. Each window still computes its own physics: cars pass through one another, and that is said to the driver.
//
// What comes here was written by somebody else's window, possibly a stranger's: a message that does not hold together is
// dropped, never drawn. This file is the pure core: no DOM, no clock of its own.

import {
  VEHICLE_VISUAL_FRAME_CONTRACT_VERSION,
  type VehicleVisualFrameV1,
  type VehicleVisualPartTransformV1,
  type VehicleVisualRotationV1,
  type VehicleVisualSegmentV1,
  type VehicleVisualVector3V1,
} from "./runtime/vehicle-visual-frame.js";
import { M6_VISUAL_PART_IDS, M6_VISUAL_SEGMENT_IDS } from "./vehicle/m6/m6-visual-contract.js";

export const JASKINIA_POSE_FORMAT = "jv-slad/1";
/** Windows on one screen hear a moving car this often; across the net the host thins it out by itself. */
export const JASKINIA_POSE_EVERY_MS = 33;
/** A standing car says that it is still there. */
export const JASKINIA_POSE_AT_REST_MS = 1000;
/** A neighbour not heard for this long is gone (a closed laptop says no goodbye). */
export const JASKINIA_NEIGHBOUR_LOST_MS = 7000;

// a part lies within 6.5 m of the chassis at 0.2 mm; a rig torn apart by absurd settings stops at that distance
const PART_STEP_M = 0.0002;
const INT16 = 32767;
const BYTES = 12 + M6_VISUAL_PART_IDS.length * 14 + M6_VISUAL_SEGMENT_IDS.length * 12;
const FAR_M = 1_000_000;
// two cars side by side with a hand's breadth between the wheels, and where the next ones go
const CAR_ROOM_M = 3;
/** several may come at the same moment and make room to the same side: then the later one goes on */
const STEPS_ASIDE = 6;
/** Only a car that has just appeared makes room. Later nobody moves it, whatever they say about when they came. */
const MAKES_ROOM_MS = 6000;
const START_SIDES_M = [0, 3.8, -3.8, 7.6, -7.6, 11.4, -11.4, 15.2, -15.2] as const;

export interface CarPose {
  /** The place he drives in: cars of another place are not drawn. */
  readonly place: string;
  /** A new start (R) is a new generation: the car jumps there, it does not fly. */
  readonly generation: number;
  /** Time of the car's own physics, in ms: what the receiver plays the pose by, whatever the net does. */
  readonly timeMs: number;
  readonly speedKmh: number;
  /** Since when the car has been on this ground, by the wall clock of its own computer: who came later makes room. */
  readonly since?: number;
  readonly frame: VehicleVisualFrameV1;
}

const clampInt16 = (value: number): number => Math.max(-INT16, Math.min(INT16, Math.round(value)));

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text);
}

function fromBase64(text: string): Uint8Array | null {
  let raw: string;
  try {
    raw = atob(text);
  } catch {
    return null;
  }
  if (raw.length !== BYTES) return null;
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

/** The rig as numbers; null when it is not the one both sides know. */
function poseBytes(frame: VehicleVisualFrameV1): Uint8Array | null {
  const parts = new Map(frame.parts.map((part) => [part.partId, part.transform]));
  const segments = new Map(frame.segments.map((segment) => [segment.segmentId, segment]));
  const chassis = parts.get(M6_VISUAL_PART_IDS[0]);
  if (chassis === undefined) return null;
  const at = chassis.position;
  if (![at.x, at.y, at.z].every((value) => Number.isFinite(value) && Math.abs(value) < FAR_M)) return null;
  const bytes = new Uint8Array(BYTES);
  const view = new DataView(bytes.buffer);
  let offset = 0;
  for (const value of [at.x, at.y, at.z]) {
    view.setInt32(offset, Math.round(value * 1000), true);
    offset += 4;
  }
  // around the rounded chassis, not the exact one: the receiver knows only the rounded
  const origin = { x: Math.round(at.x * 1000) / 1000, y: Math.round(at.y * 1000) / 1000, z: Math.round(at.z * 1000) / 1000 };
  const point = (value: VehicleVisualVector3V1): void => {
    for (const axis of ["x", "y", "z"] as const) {
      view.setInt16(offset, clampInt16((value[axis] - origin[axis]) / PART_STEP_M), true);
      offset += 2;
    }
  };
  for (const id of M6_VISUAL_PART_IDS) {
    const transform = parts.get(id);
    if (transform === undefined) return null;
    point(transform.position);
    for (const axis of ["x", "y", "z", "w"] as const) {
      view.setInt16(offset, clampInt16(transform.rotation[axis] * INT16), true);
      offset += 2;
    }
  }
  for (const id of M6_VISUAL_SEGMENT_IDS) {
    const segment = segments.get(id);
    if (segment === undefined) return null;
    point(segment.start);
    point(segment.end);
  }
  return bytes;
}

const poseMessage = (pose: CarPose, bytes: Uint8Array): Record<string, unknown> => ({
  auto: JASKINIA_POSE_FORMAT,
  m: pose.place,
  g: pose.generation,
  t: Math.round(pose.timeMs),
  v: Math.round(pose.speedKmh * 10) / 10,
  ...(pose.since === undefined ? {} : { od: Math.round(pose.since) }),
  p: toBase64(bytes),
});

/** One pose as the plain JSON that goes out; null when the rig is not the one both sides know. */
export function packPose(pose: CarPose): Record<string, unknown> | null {
  const bytes = poseBytes(pose.frame);
  return bytes === null ? null : poseMessage(pose, bytes);
}

/** A car that stands trembles a little in its physics: under a millimetre it is standing. */
function stands(before: Uint8Array | null, after: Uint8Array): boolean {
  if (before === null) return false;
  const a = new DataView(before.buffer);
  const b = new DataView(after.buffer);
  for (let offset = 0; offset < 12; offset += 4) if (Math.abs(a.getInt32(offset, true) - b.getInt32(offset, true)) > 1) return false;
  // a millimetre of rounding in the chassis shifts every part by five steps the other way
  for (let offset = 12; offset < BYTES; offset += 2) if (Math.abs(a.getInt16(offset, true) - b.getInt16(offset, true)) > 9) return false;
  return true;
}

const distance = (a: VehicleVisualVector3V1, b: VehicleVisualVector3V1): number => Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);

function segmentBetween(segmentId: string, start: VehicleVisualVector3V1, end: VehicleVisualVector3V1): VehicleVisualSegmentV1 {
  // the renderer refuses a segment without length; a strut squeezed to nothing keeps a hair's breadth
  const lengthMeters = distance(start, end);
  if (lengthMeters > 1e-6) return { segmentId, start, end, lengthMeters };
  const apart = { x: start.x, y: start.y + 0.001, z: start.z };
  return { segmentId, start, end: apart, lengthMeters: distance(start, apart) };
}

function unit(x: number, y: number, z: number, w: number): VehicleVisualRotationV1 | null {
  const size = Math.hypot(x, y, z, w);
  return size > 0.5 && size < 2 ? { x: x / size, y: y / size, z: z / size, w: w / size } : null;
}

const count = (value: unknown, max: number): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max;

/** What another window said, read with distrust: anything that does not hold together is null. */
export function unpackPose(message: unknown): CarPose | null {
  if (typeof message !== "object" || message === null) return null;
  const m = message as Record<string, unknown>;
  if (m["auto"] !== JASKINIA_POSE_FORMAT || typeof m["m"] !== "string" || m["m"].length > 40 || typeof m["p"] !== "string") return null;
  if (!count(m["g"], 1e9) || m["g"] < 1 || !count(m["t"], 1e12)) return null;
  const speedKmh = typeof m["v"] === "number" && Number.isFinite(m["v"]) ? Math.max(-9999, Math.min(9999, m["v"])) : 0;
  const bytes = m["p"].length > 2000 ? null : fromBase64(m["p"]);
  if (bytes === null) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  const origin = [0, 0, 0];
  for (let axis = 0; axis < 3; axis += 1) {
    origin[axis] = view.getInt32(offset, true) / 1000;
    offset += 4;
  }
  const point = (): VehicleVisualVector3V1 => {
    const read = (axis: number): number => {
      const value = origin[axis]! + view.getInt16(offset, true) * PART_STEP_M;
      offset += 2;
      return value;
    };
    const x = read(0);
    const y = read(1);
    const z = read(2);
    return { x, y, z };
  };
  const parts: VehicleVisualPartTransformV1[] = [];
  for (const partId of M6_VISUAL_PART_IDS) {
    const position = point();
    const [x, y, z, w] = [0, 2, 4, 6].map((shift) => view.getInt16(offset + shift, true) / INT16) as [number, number, number, number];
    offset += 8;
    const rotation = unit(x, y, z, w);
    if (rotation === null) return null;
    parts.push({ partId, transform: { position, rotation } });
  }
  const segments = M6_VISUAL_SEGMENT_IDS.map((id) => {
    const start = point();
    return segmentBetween(id, start, point());
  });
  return {
    place: m["m"],
    generation: m["g"],
    timeMs: m["t"],
    speedKmh,
    since: count(m["od"], 1e14) ? m["od"] : 0,
    frame: { contractVersion: VEHICLE_VISUAL_FRAME_CONTRACT_VERSION, generation: m["g"], stepIndex: Math.round((m["t"] * 60) / 1000), parts, segments },
  };
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const mixPoint = (a: VehicleVisualVector3V1, b: VehicleVisualVector3V1, k: number): VehicleVisualVector3V1 => ({
  x: mix(a.x, b.x, k),
  y: mix(a.y, b.y, k),
  z: mix(a.z, b.z, k),
});

function mixRotation(a: VehicleVisualRotationV1, b: VehicleVisualRotationV1, k: number): VehicleVisualRotationV1 {
  // the shorter way round; between two poses 30 to 100 ms apart a straight blend is as good as an arc, except for a wheel
  // that turned half round meanwhile, where there is no right answer and the newer pose wins
  const same = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const sign = same < 0 ? -1 : 1;
  return unit(mix(a.x, b.x * sign, k), mix(a.y, b.y * sign, k), mix(a.z, b.z * sign, k), mix(a.w, b.w * sign, k)) ?? b;
}

/** The car between two poses it was heard in. */
export function blendFrames(a: VehicleVisualFrameV1, b: VehicleVisualFrameV1, k: number): VehicleVisualFrameV1 {
  if (k <= 0) return a;
  if (k >= 1) return b;
  return {
    ...b,
    parts: b.parts.map((part, index) => {
      const before = a.parts[index]!.transform;
      return {
        partId: part.partId,
        transform: { position: mixPoint(before.position, part.transform.position, k), rotation: mixRotation(before.rotation, part.transform.rotation, k) },
      };
    }),
    segments: b.segments.map((segment, index) => {
      const before = a.segments[index]!;
      return segmentBetween(segment.segmentId, mixPoint(before.start, segment.start, k), mixPoint(before.end, segment.end, k));
    }),
  };
}

export interface CameraLook {
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number | null;
}

export interface NeighbourNow {
  readonly id: string;
  /** Who drives it, as the house says it, never as the message itself would like. */
  readonly label: string;
  /** Another window on this very screen, not another person or device. */
  readonly here: boolean;
  /** Driven by the same keys with other settings, to be compared: it stands on the same start and nobody makes room for it. */
  readonly ghost: boolean;
  /** The colour the host gave it (barwa), the same as in its sliders and charts; null: this window picks one. */
  readonly colour: string | null;
  readonly speedKmh: number;
  readonly frame: VehicleVisualFrameV1;
}

export interface JaskiniaCompanyMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

export interface JaskiniaCompany {
  /** The scene is open under this key: from now on the window hears of the others. A new key starts afresh. */
  readonly open: (key: string, view: unknown, windowId?: string | null) => JaskiniaCompanyMessage[];
  readonly receive: (message: Readonly<Record<string, unknown>>, nowMs: number) => void;
  /** The car drawn here just now; what comes back goes to the others. */
  readonly drive: (pose: CarPose, nowMs: number) => JaskiniaCompanyMessage[];
  /** Where his own car stands; null for a camera. */
  readonly mine: () => VehicleVisualVector3V1 | null;
  /** Everybody on this ground as they stand at this moment. */
  readonly around: (nowMs: number) => readonly NeighbourNow[];
  /** Whose car the camera is on; null: his own. While it is on somebody, his own car waits and is not on the ground. */
  readonly watched: (nowMs: number) => NeighbourNow | null;
  readonly isCamera: () => boolean;
  /** The next car, then his own again. */
  readonly watchNext: (nowMs: number) => JaskiniaCompanyMessage[];
  readonly watchOwn: () => JaskiniaCompanyMessage[];
  /** How this window looked at its car last time, and what it should remember from now on; the host keeps it for this window. */
  readonly look: () => CameraLook | null;
  /** How many scenes have opened in this window so far. */
  readonly openings: () => number;
  readonly remember: (look: CameraLook) => JaskiniaCompanyMessage[];
  /** How far beside the start his car should stand so as not to stand inside another; 0 when the start is free. */
  readonly aside: (start: VehicleVisualVector3V1, nowMs: number) => number;
  /** True when his car, still standing where it started, stands inside one that was here before: then it starts again, aside. */
  readonly shouldStepAside: (nowMs: number, moved: boolean) => boolean;
}

interface Heard {
  readonly pose: CarPose;
  readonly at: number;
}

interface Neighbour {
  readonly id: string;
  label: string;
  here: boolean;
  /** a car with other settings under the same keys (cien): it is compared with this one, so both start from the very same place */
  ghost: boolean;
  colour: string | null;
  poses: Heard[];
  /** when it last said anything, also that it stands */
  seenAt: number;
  /** how far apart the poses come, smoothed: the picture runs that much behind, so there is always a next pose to go to */
  gap: number;
  /** the moment of the car's own time that is shown, and when it was shown */
  shown: { time: number; at: number } | null;
}

const record = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/**
 * How much of a compared car is drawn over his own: nothing while they stand in the same place, so at the start his car is
 * clean, and more and more of it as the two drive apart. That is also the moment when there is something to compare.
 */
export function ghostOpacity(ghost: VehicleVisualVector3V1, own: VehicleVisualVector3V1): number {
  const apart = Math.hypot(ghost.x - own.x, ghost.y - own.y, ghost.z - own.z);
  return 0.45 * Math.max(0, Math.min(1, (apart - 0.5) / 2.5));
}

export function createJaskiniaCompany(wallClock: () => number = () => Date.now()): JaskiniaCompany {
  const neighbours = new Map<string, Neighbour>();
  let key: string | null = null;
  let place: string | null = null;
  let camera = false;
  let chosen: string | null = null;
  let sequence = 0;
  let lastSentAt = Number.NEGATIVE_INFINITY;
  let lastBytes: Uint8Array | null = null;
  let lastGeneration = 0;
  let own: VehicleVisualVector3V1 | null = null;
  let onGround = false;
  let since = 0;
  let stepsLeft = 0;
  let steppedFrom = 0;
  let appearedAt: number | null = null;
  let windowId: string | null = null;
  let kept: CameraLook | null = null;
  let opened = 0;
  // every window that has said anything on this scene, also one that only watches: with nobody there, the car says little
  const listeners = new Set<string>();

  const label = (from: Record<string, unknown>, id: string): string => {
    const said = typeof from["imie"] === "string" && from["imie"] !== "" ? from["imie"] : typeof from["kto"] === "string" ? from["kto"] : "";
    if (!id.includes(":") && said !== "" && said !== "ja") return said.slice(0, 24); // a window that is compared goes by its own name
    if (said === "ja" || !id.includes(":")) return "auto z okna obok";
    const name = said.replace(/^agent-/, "").slice(0, 24);
    return name === "" ? "gość" : name.charAt(0).toUpperCase() + name.slice(1);
  };

  const hear = (from: Record<string, unknown>, nowMs: number): void => {
    const id = typeof from["o"] === "string" ? from["o"] : null;
    if (id === null || id.length > 80) return;
    if (listeners.size < 200) listeners.add(id);
    const pose = unpackPose(from["x"]);
    if (pose === null) {
      neighbours.delete(id); // it stands here without a car: a window that only watches, or another tool on the same settings
      return;
    }
    let one = neighbours.get(id);
    if (one === undefined) {
      if (neighbours.size >= 24 && id.includes(":")) return; // a crowd of strangers must not push his own window out
      one = { id, label: "", here: false, ghost: false, colour: null, poses: [], seenAt: nowMs, gap: JASKINIA_POSE_EVERY_MS, shown: null };
      neighbours.set(id, one);
    }
    one.label = label(from, id);
    one.here = !id.includes(":");
    one.ghost = from["cien"] === true;
    one.colour = typeof from["barwa"] === "string" && /^#[0-9a-f]{6}$/i.test(from["barwa"]) ? from["barwa"] : null;
    one.seenAt = nowMs;
    const last = one.poses.at(-1);
    if (last !== undefined) {
      const older = last.pose;
      const back = older.timeMs - pose.timeMs;
      // a new start, another place, or the car's clock went far back (a reloaded window): the past is of no use
      if (older.generation !== pose.generation || older.place !== pose.place || back > 1500) {
        one.poses = [];
        one.shown = null;
      } else if (back >= 0) return; // the same moment told twice, or one that came too late
      else if (pose.timeMs - older.timeMs < 300) one.gap = one.gap * 0.85 + (pose.timeMs - older.timeMs) * 0.15; // a rest is no gap
    }
    one.poses.push({ pose, at: nowMs });
    if (one.poses.length > 40) one.poses.shift();
  };

  const now = (one: Neighbour, nowMs: number): NeighbourNow | null => {
    const last = one.poses.at(-1);
    if (last === undefined || nowMs - one.seenAt > JASKINIA_NEIGHBOUR_LOST_MS) return null;
    if (place !== null && last.pose.place !== place) return null;
    // this clock minus the car's clock, by the message that came fastest: the others were late, not the car. Only the recent
    // ones count, because a car whose page is slow falls behind its own time
    const leads = one.poses.slice(-12).map((heard) => heard.at - heard.pose.timeMs);
    const lead = Math.min(...leads);
    // how far behind to run: one gap between two poses, and as much more as this net jerks
    const behind = Math.max(45, one.gap * 1.2 + (Math.max(...leads) - lead) * 0.9);
    // The picture has a clock of its own that hurries or waits by at most 15% to stay the right distance behind: a net that
    // jerks must not make the car jerk. Only when it is far off (a page that slept) does it leap.
    const right = nowMs - lead - behind;
    const passed = one.shown === null ? 0 : nowMs - one.shown.at;
    const off = one.shown === null ? Number.POSITIVE_INFINITY : right - (one.shown.time + passed);
    // and it never runs past the last pose: when the net stops for a moment, the car waits there and goes on from there
    const time = Math.min(last.pose.timeMs, Math.abs(off) > 600 ? right : one.shown!.time + passed * (1 + Math.max(-0.15, Math.min(0.15, off / 200))));
    one.shown = { time, at: nowMs };
    let before = one.poses[0]!;
    let after = last;
    for (const heard of one.poses) {
      if (heard.pose.timeMs <= time) before = heard;
      else {
        after = heard;
        break;
      }
    }
    if (before.pose.timeMs > after.pose.timeMs) after = before;
    const span = after.pose.timeMs - before.pose.timeMs;
    const k = span <= 0 ? 1 : (time - before.pose.timeMs) / span;
    return {
      id: one.id,
      label: one.label,
      here: one.here,
      ghost: one.ghost,
      colour: one.colour,
      speedKmh: mix(before.pose.speedKmh, after.pose.speedKmh, Math.max(0, Math.min(1, k))),
      frame: blendFrames(before.pose.frame, after.pose.frame, k),
    };
  };

  const around = (nowMs: number): readonly NeighbourNow[] => {
    const list: NeighbourNow[] = [];
    for (const one of [...neighbours.values()]) {
      const seen = now(one, nowMs);
      if (seen !== null) list.push(seen);
      else if (nowMs - one.seenAt > JASKINIA_NEIGHBOUR_LOST_MS) neighbours.delete(one.id);
    }
    // the car from the window beside first: that is the one he drives
    return list.sort((a, b) => Number(b.here) - Number(a.here) || (a.id < b.id ? -1 : 1));
  };

  const say = (what: Record<string, unknown> | null): JaskiniaCompanyMessage[] =>
    key === null ? [] : [{ type: "praca", co: "gdzie", klucz: key, gdzie: what }];

  /** His car leaves the ground when he only watches: beside the car he films there must not stand another, empty one. */
  const leaveGround = (): JaskiniaCompanyMessage[] => {
    if (!onGround) return [];
    onGround = false;
    lastSentAt = Number.NEGATIVE_INFINITY;
    return say(null);
  };

  const look = (): JaskiniaCompanyMessage[] => {
    sequence += 1;
    return key === null ? [] : [{ type: "praca", co: "widok", id: `jv-widok-${String(sequence)}`, klucz: key, widok: { kamera: camera, ...(kept === null ? {} : { kat: kept }) } }];
  };

  const watchOwn = (): JaskiniaCompanyMessage[] => {
    if (!camera) return [];
    camera = false;
    kept = null; // the angle of the film is not the angle he drives by
    chosen = null;
    since = wallClock(); // coming down from the camera, he is the one who comes later
    stepsLeft = STEPS_ASIDE;
    appearedAt = null;
    return look();
  };
  const near = (a: VehicleVisualVector3V1, b: VehicleVisualVector3V1): boolean => Math.hypot(a.x - b.x, a.z - b.z) < CAR_ROOM_M;

  return {
    open(nextKey, view, id = null) {
      neighbours.clear();
      listeners.clear();
      since = wallClock();
      stepsLeft = STEPS_ASIDE;
      steppedFrom = 0;
      appearedAt = null;
      windowId = id;
      key = nextKey;
      onGround = false;
      lastSentAt = Number.NEGATIVE_INFINITY;
      lastBytes = null;
      camera = record(view)?.["kamera"] === true;
      const angle = record(record(view)?.["kat"]);
      const number = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
      opened += 1;
      kept = angle !== null && number(angle["yaw"]) && number(angle["pitch"]) ? { yaw: angle["yaw"], pitch: angle["pitch"], distance: number(angle["distance"]) ? angle["distance"] : null } : null;
      chosen = null;
      sequence += 1;
      // a window that only watches says that it is here: the car it looks at then speaks as often as a film needs
      return [{ type: "praca", co: "obecni", id: `jv-obecni-${String(sequence)}`, klucz: nextKey }, ...(camera ? say(null) : [])];
    },
    receive(message, nowMs) {
      if (key === null) return;
      if (message["type"] === "result") {
        if (message["ok"] === true && Array.isArray(message["data"])) for (const one of message["data"] as unknown[]) {
          const from = record(one);
          if (from !== null) hear(from, nowMs);
        }
        return;
      }
      if (message["type"] !== "praca-obecni" || message["klucz"] !== key || typeof message["kto"] !== "string") return;
      const from = record(message["gdzie"]);
      if (from === null) {
        neighbours.delete(message["kto"]);
        listeners.delete(message["kto"]);
      } else hear({ ...from, o: message["kto"] }, nowMs);
    },
    drive(pose, nowMs) {
      place = pose.place;
      own = pose.frame.parts[0]?.transform.position ?? null;
      if (pose.generation !== lastGeneration) {
        lastGeneration = pose.generation;
        lastBytes = null; // a new start is told at once, wherever the car stands
        lastSentAt = Math.min(lastSentAt, nowMs - JASKINIA_POSE_EVERY_MS);
      }
      if (key === null || camera) return leaveGround();
      appearedAt ??= nowMs;
      const passed = nowMs - lastSentAt;
      if (passed < (listeners.size === 0 ? JASKINIA_POSE_AT_REST_MS : JASKINIA_POSE_EVERY_MS)) return [];
      const bytes = poseBytes(pose.frame);
      if (bytes === null) return leaveGround();
      if (passed < JASKINIA_POSE_AT_REST_MS && stands(lastBytes, bytes)) return [];
      lastSentAt = nowMs;
      lastBytes = bytes;
      onGround = true;
      return say(poseMessage({ ...pose, since }, bytes));
    },
    mine: () => (camera ? null : own),
    around,
    isCamera: () => camera,
    watched(nowMs) {
      if (!camera) return null;
      const list = around(nowMs);
      return list.find((one) => one.id === chosen) ?? list[0] ?? null;
    },
    watchNext(nowMs) {
      const list = around(nowMs);
      const index = camera ? list.findIndex((one) => one.id === (chosen ?? list[0]?.id)) + 1 : 0;
      const next = list[index];
      if (next === undefined) return watchOwn();
      if (!camera) kept = null;
      camera = true;
      chosen = next.id;
      return [...leaveGround(), ...look()];
    },
    watchOwn,
    look: () => kept,
    openings: () => opened,
    remember(next) {
      if (kept !== null && kept.yaw === next.yaw && kept.pitch === next.pitch && kept.distance === next.distance) return [];
      kept = next;
      return look();
    },
    aside(start, nowMs) {
      const cars = around(nowMs).filter((car) => !car.ghost).map((car) => car.frame.parts[0]!.transform.position);
      return START_SIDES_M.find((side) => cars.every((car) => !near(car, { ...start, z: start.z + side }))) ?? 0;
    },
    shouldStepAside(nowMs, moved) {
      // once it has said that it goes, it waits for the new start before it looks again
      if (stepsLeft <= 0 || camera || own === null || appearedAt === null || steppedFrom === lastGeneration) return false;
      if (moved || nowMs - appearedAt > MAKES_ROOM_MS) {
        stepsLeft = 0; // he drives already: nobody takes his car away
        return false;
      }
      for (const one of neighbours.values()) {
        if (one.ghost) continue;
        const there = one.poses.at(-1)?.pose;
        const at = there?.frame.parts[0]?.transform.position;
        if (there === undefined || at === undefined || there.place !== place || !near(at, own)) continue;
        // Both windows compare the same two numbers, so exactly one of them goes, whatever the clocks of the two computers
        // say. When both came in the same millisecond, the names of the windows decide.
        const other = there.since ?? 0;
        if (other > since || (other === since && (windowId ?? "") <= one.id.slice(one.id.indexOf(":") + 1))) continue;
        stepsLeft -= 1;
        steppedFrom = lastGeneration;
        return true;
      }
      return false;
    },
  };
}

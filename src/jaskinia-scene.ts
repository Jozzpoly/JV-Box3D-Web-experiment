// The settings of the car as one shared scene (2026-12-23, Opus Code).
//
// The Owner, 26 Nov 2026, about every window keeping its own blind copy of a world: "to tutaj się wydaje najgorsze tak
// naprawdę". And about the native sliders: "jv core miało w chuj suwaków bardzo ważnych dla mnie, jv web całkowicie tego
// nie ruszało". Since 21 Nov JV could read them from the Jaskinia settings, but no face he uses ever answered it, so for
// him the sliders were dead. Now JV does what every tool of the house does: it opens a living work ("praca") and becomes
// one more window on it. The panel „Pod ręką”, a second window, his phone, an invited friend and an agent all hold the
// same settings, with steps, undo and a link; the car takes each change on its next physics step.
//
// This file is the pure core: messages in, messages out, no DOM. The scene is plain JSON (JASKINIA_SCENE_FORMAT); every
// value says its own name, unit and slider range, so no window has to know JV. A range is a suggestion for a slider, never
// a clamp (his rule of 2026-07-09); what the solver cannot take is corrected in the scene too, so the panel shows what the
// car really drives with.

export const JASKINIA_SCENE_FORMAT = "jv-nastawy/1";

interface SceneValueOf<T extends number | string> {
  /** Where the value lies in the scene, e.g. ["zawieszenie", "sztywnosc_hz"]. */
  readonly path: readonly string[];
  readonly label: string;
  /** The value the car was built with: the panel offers the way back to it. */
  readonly built: T;
  /** The value in force now. */
  readonly get: () => T;
  /** Takes a value and returns the one in force; null when it was refused. */
  readonly set: (value: T) => T | null;
}

/** A quantity with a slider. */
export interface JaskiniaSceneNumber extends SceneValueOf<number> {
  readonly unit: string;
  readonly slider: Readonly<{ min: number; max: number; step: number }>;
}

/** One of a few, e.g. the place where the car starts. */
export interface JaskiniaSceneChoice extends SceneValueOf<string> {
  readonly choices: readonly (readonly [value: string, label: string])[];
}

export type JaskiniaSceneValue = JaskiniaSceneNumber | JaskiniaSceneChoice;

export interface JaskiniaSceneMessage {
  readonly type: string;
  readonly [field: string]: unknown;
}

export interface JaskiniaScene {
  /** The host said it keeps living works. */
  readonly begin: () => JaskiniaSceneMessage[];
  /** The values are known (they come from the native receipt, a moment after the page). */
  readonly provide: (values: readonly JaskiniaSceneValue[], groups: Readonly<Record<string, string>>) => JaskiniaSceneMessage[];
  readonly receive: (message: Readonly<Record<string, unknown>>) => JaskiniaSceneMessage[];
  /** Something in the game changed a value (its own Moc / Hamulec tab): the scene hears it as a step of his hand. */
  readonly changedHere: () => JaskiniaSceneMessage[];
  /** Ctrl+Z and Ctrl+Shift+Z pressed in the game: the last step of the scene back, or forward again. */
  readonly step: (which: "cofnij" | "ponow") => JaskiniaSceneMessage[];
  readonly isOpen: () => boolean;
  /** Under which key the scene is open and how this window looked at it last time; null before that (jaskinia-company.ts). */
  readonly opened: () => Readonly<{ key: string; view: unknown; windowId: string | null }> | null;
}

type Json = Record<string, unknown>;
const isGroup = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

function at(state: unknown, path: readonly string[]): unknown {
  let value = state;
  for (const key of path) {
    if (!isGroup(value)) return undefined;
    value = value[key];
  }
  return value;
}

/** A copy of the state with one value put in or taken out; undefined when the way there does not exist. */
function withValue(state: unknown, path: readonly string[], value: unknown, remove: boolean): unknown {
  const [key, ...rest] = path;
  if (key === undefined) return remove ? undefined : value;
  if (!isGroup(state)) return undefined;
  if (rest.length === 0) {
    if (!remove) return { ...state, [key]: value };
    return Object.fromEntries(Object.entries(state).filter(([name]) => name !== key));
  }
  const inside = withValue(state[key], rest, value, remove);
  return inside === undefined ? undefined : { ...state, [key]: inside };
}

/** The whole patch, or undefined when it speaks of something this small client does not keep (then it asks for the state). */
function patched(state: unknown, patch: unknown): unknown {
  if (!Array.isArray(patch)) return undefined;
  let next = state;
  for (const change of patch as unknown[]) {
    if (!isGroup(change) || "i" in change || !Array.isArray(change["s"])) return undefined;
    const path = change["s"] as unknown[];
    if (!path.every((key) => typeof key === "string")) return undefined;
    next = withValue(next, path as string[], change["j"], !("j" in change));
    if (next === undefined) return undefined;
  }
  return next;
}

export function createJaskiniaScene(name: string): JaskiniaScene {
  let values: readonly JaskiniaSceneValue[] = [];
  let groups: Readonly<Record<string, string>> = {};
  let hosted = false;
  let key: string | null = null;
  let view: unknown = null;
  let windowId: string | null = null;
  let version = 0;
  let state: unknown = null;
  let sequence = 0;
  let applying = false;
  let reading = false;
  const pending = new Map<string, "open" | "state" | "change" | "step">();
  // What was set here and the scene has not confirmed yet. When the scene moved on in the same moment (an agent, a second
  // window), it is read again and these go on top of it: a click in the game is never lost to somebody else's change.
  const wishes = new Map<JaskiniaSceneValue, number | string>();
  let sent: Map<JaskiniaSceneValue, number | string> | null = null;

  const ask = (kind: "open" | "state" | "change" | "step", co: string, fields: Json): JaskiniaSceneMessage => {
    sequence += 1;
    const id = `jv-scena-${String(sequence)}`;
    pending.set(id, kind);
    return { type: "praca", id, co, ...(key === null ? {} : { klucz: key }), ...fields };
  };

  const open = (): JaskiniaSceneMessage[] => {
    if (!hosted || values.length === 0 || key !== null || [...pending.values()].includes("open")) return [];
    // its own name, so that two sets of settings can be told apart and he can call one „Drift”
    let start: unknown = { nazwa: name };
    const about: Record<string, unknown> = { nazwa: { nazwa: "Nazwa zestawu" } };
    for (const [group, label] of Object.entries(groups)) about[group] = { nazwa: label };
    for (const value of values) {
      // the order of the values is the order he sees: a group stands where its first value does
      const group = value.path.length > 1 ? value.path[0] : undefined;
      if (group !== undefined && !(group in (start as Json))) start = { ...(start as Json), [group]: {} };
      start = withValue(start, value.path, value.get(), false);
      about[value.path.join(".")] = "choices" in value
        ? { nazwa: value.label, wybor: value.choices, domyslna: value.built }
        : {
          nazwa: value.label,
          od: value.slider.min,
          do: value.slider.max,
          krok: value.slider.step,
          poza: true, // he may type any number; the range is only where the slider ends
          domyslna: value.built,
          ...(value.unit === "" ? {} : { jedn: value.unit }),
        };
    }
    return [ask("open", "otworz", { v: 1, nazwa: name, format: JASKINIA_SCENE_FORMAT, czyta: [JASKINIA_SCENE_FORMAT], poczatek: start, opis: about })];
  };

  const readAgain = (): JaskiniaSceneMessage[] => {
    if (reading || key === null) return [];
    reading = true;
    return [ask("state", "stan", {})];
  };

  /** Sends the wishes, one word at a time: what comes while the scene is answering goes after the answer. */
  const tellScene = (after: boolean): JaskiniaSceneMessage[] => {
    if (key === null || reading || sent !== null) return [];
    const patch: Json[] = [];
    for (const [value, wanted] of wishes) {
      const there = at(state, value.path);
      if (there === wanted) wishes.delete(value);
      else patch.push({ s: [...value.path], ...(there === undefined ? {} : { b: there }), j: wanted });
    }
    if (patch.length === 0) return [];
    state = patched(state, patch) ?? state;
    sent = new Map(wishes);
    return [ask("change", "zmien", { latka: patch, w: version, nazwa: null, ciag: null, samo: false, po: after })];
  };

  /** One value from the scene to the car: null when it is not of its kind or was refused. */
  const give = (value: JaskiniaSceneValue, wanted: unknown): number | string | null => {
    if ("choices" in value) return typeof wanted === "string" ? value.set(wanted) : null;
    return typeof wanted === "number" && Number.isFinite(wanted) ? value.set(wanted) : null;
  };

  /** Everything the scene says goes to the car; what the car could not take comes back to the scene, with the reason said once. */
  const applyScene = (): JaskiniaSceneMessage[] => {
    const corrected: string[] = [];
    applying = true;
    try {
      for (const value of values) {
        const wanted = at(state, value.path);
        if (wishes.has(value) || wanted === undefined || wanted === value.get()) continue;
        const applied = give(value, wanted);
        if (applied === wanted) continue;
        wishes.set(value, value.get());
        const why = applied !== null ? "solver tego nie zniesie, przyjęte" : "choices" in value ? "tego tu nie ma, zostaje" : "to nie jest liczba, zostaje";
        corrected.push(`${value.label}: ${why} ${String(value.get()).replace(".", ",")}`);
      }
    } finally {
      applying = false;
    }
    if (corrected.length === 0) return tellScene(false);
    return [{ type: "event", text: corrected.join("; ").slice(0, 200), level: "uwaga" }, ...tellScene(true)];
  };

  const adopt = (data: Json): JaskiniaSceneMessage[] => {
    key = typeof data["klucz"] === "string" ? data["klucz"] : null;
    version = typeof data["w"] === "number" ? data["w"] : 0;
    state = data["stan"] ?? null;
    if (data["widok"] !== undefined) view = data["widok"];
    if (typeof data["okno"] === "string") windowId = data["okno"];
    return key === null ? [] : applyScene();
  };

  return {
    isOpen: () => key !== null,
    opened: () => (key === null ? null : { key, view, windowId }),
    begin() {
      // a reloaded or changed host page: the work is opened anew
      hosted = true;
      key = null;
      reading = false;
      sent = null;
      wishes.clear();
      pending.clear();
      return open();
    },
    provide(next, names) {
      values = next;
      groups = names;
      return open();
    },
    step(which) {
      return key === null ? [] : [ask("step", which, { klawisz: true })];
    },
    changedHere() {
      if (applying || key === null) return [];
      for (const value of values) {
        const here = value.get();
        if (at(state, value.path) !== here || wishes.has(value)) wishes.set(value, here);
      }
      return tellScene(false);
    },
    receive(message) {
      const type = message["type"];
      if (type === "result") {
        const kind = typeof message["id"] === "string" ? pending.get(message["id"]) : undefined;
        if (kind === undefined) return [];
        pending.delete(message["id"] as string);
        const data = message["ok"] === true && isGroup(message["data"]) ? message["data"] : null;
        if (kind === "step") {
          // what changed comes by itself; only a step that somebody has built on since is worth a word
          const conflict = data !== null && data["spor"] !== null && data["spor"] !== undefined;
          return conflict ? [{ type: "event", text: "Tego kroku nie da się już cofnąć: ktoś zmienił to samo później", level: "uwaga" }] : [];
        }
        if (kind === "open") {
          return data === null
            ? [{ type: "event", text: `Nastawy zostają tylko w tym oknie: ${String(message["error"] ?? "brak odpowiedzi").slice(0, 140)}`, level: "uwaga" }]
            : adopt(data);
        }
        if (kind === "state") {
          reading = false;
          return data === null ? [] : adopt(data);
        }
        // a change from here: it is in, or the scene went on meanwhile and is read again, with the wishes put on top of it
        const flown = sent;
        sent = null;
        if (data === null) {
          wishes.clear(); // the host refused it: the scene stays the truth
          return readAgain();
        }
        if (data["nieaktualne"] === true || typeof data["w"] !== "number") return readAgain();
        for (const [value, wanted] of flown ?? []) if (wishes.get(value) === wanted) wishes.delete(value);
        if (data["w"] === version + 1) version = data["w"];
        else if (data["w"] > version) return readAgain();
        return tellScene(false);
      }
      if (key === null || message["klucz"] !== key) return [];
      if (type === "praca-calosc") return adopt({ ...message });
      if (type === "praca-zmiana") {
        if (reading) return []; // it is already in the state on its way here
        const next = sent !== null || message["w"] !== version + 1 ? undefined : patched(state, message["latka"]);
        if (next === undefined) return readAgain();
        state = next;
        version += 1;
        return applyScene();
      }
      return [];
    },
  };
}

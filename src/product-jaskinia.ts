// JV in a Jaskinia window (2026-11-21, Opus Code). The owner, 2026-11-21: JV may be changed boldly and adapted to
// what Jaskinia needs ("nie bójcie się tam ruszać i mieszać, dostosowywać pod nasze potrzeby").
//
// Optional and silent by default. Nothing happens unless the page that framed JV says hi with the Jaskinia window
// contract ({jaskinia: 1, type: "hi"}). Then JV says who it is (hello), what is happening (state), live numbers
// (signals), events and owner flags (Ctrl+.). When the host speaks generation 2 (okno/2), JV also reads its two knobs
// from the Jaskinia settings (jv.moc, jv.hamulec and the native JV core knobs of m6-live-parameters.ts) and applies
// them live, re-reading them whenever the host says something changed. Values are taken as given: any finite number,
// only a negative one of a quantity the solver cannot take negative is clamped, and every clamp or refusal is reported
// back as an event (the Owner's rule from the native JV, 2026-07-09: sliders allow absurd values on purpose).
//
// Generation 1 is the old Jaskinia Studio instrument contract (hello, state, signals, event, flag), so the same page
// talks to both hosts. Opened directly (not in a frame), JV is unchanged: no listener reacts and no message leaves.
// Known limit of this first version: knobs flow from Jaskinia to JV only; a change made in the JV tab is reported in
// state.data, not written back as a Jaskinia setting.
//
// Input programs (2026-11-21, for the owner's "the same input on two windows"): JV says in hello that it can play and
// record (umie: ["play", "record"]). The host sends play {id, program: "wejscie/1"}; JV puts the vehicle at its start
// in a fresh world and drives the program on the fixed physics step, live input ignored, then answers
// played {id, ok: true, przebieg: "przebieg/1"} (or ok: false with the reason). record {id} answers
// recorded {id, ok, program, obciete}: what was driven since the last start, as a program that replays it exactly.
// Two windows given one program differ only by their knobs (src/input/input-program.ts, src/app/drive-director.ts).
//
// The settings as a shared scene (2026-12-23): a host that says it keeps living works (umie: ["praca"]) gets them from
// src/jaskinia-scene.ts instead of the settings read above; this file only carries the messages. Keys: windows he bound
// together in Jaskinia hand their keys to one another (type "wejscie"), so two cars with different settings can be driven
// by one hand. Ctrl+Z in the game takes back the last step of the scene, as in every tool of the house.
//
// Who else drives here (2026-12-23): on an open scene the windows also tell one another where their cars are
// (jaskinia-company.ts). A host that knows it may open a second window as a camera: umie: ["kamera"].

import {
  INPUT_PROGRAM_SCHEMA,
  InputProgramError,
  parseInputProgram,
  PROGRAM_STEPS_PER_SECOND,
  type InputProgram,
  type ParsedInputProgram,
} from "./input/input-program.js";
import type { ProgramOutcome } from "./app/drive-director.js";
import type { JaskiniaCompany, JaskiniaCompanyMessage } from "./jaskinia-company.js";
import type { JaskiniaScene, JaskiniaSceneValue } from "./jaskinia-scene.js";

export const JASKINIA_KNOB_POWER = "jv.moc";
export const JASKINIA_KNOB_BRAKE = "jv.hamulec";
export const JASKINIA_SIGNALS_EVERY_MS = 250;
export const JASKINIA_SIGNAL_SPEED = "prędkość km/h";
export const JASKINIA_SIGNAL_FPS = "klatki/s";
export const JASKINIA_STATE_EVERY_MS = 1000;

export interface JaskiniaVehicleAccess {
  readonly get: () => { readonly power: number; readonly brake: number };
  /** Any finite multiplier >= 0 (a negative one becomes 0); returns the value in force, or null when refused. */
  readonly setPower: (value: number) => number | null;
  readonly setBrake: (value: number) => number | null;
}

export interface JaskiniaKnobAccess {
  /** The world's own knobs, read from the Jaskinia settings next to jv.moc and jv.hamulec. */
  readonly names: readonly string[];
  readonly label: (name: string) => string;
  readonly current: (name: string) => number | undefined;
  readonly set: (
    name: string,
    value: unknown,
  ) => { readonly applied: number | null; readonly clamped: boolean; readonly reason: string | null };
}

export interface JaskiniaProgramAccess {
  /** Puts the vehicle at its start again and drives this program; `done` hears once how it went. */
  readonly play: (program: ParsedInputProgram, done: (outcome: ProgramOutcome) => void) => void;
  /** What was driven since the last start, as a program that replays it; null when nothing was. */
  readonly recording: (name: string) => { readonly program: InputProgram; readonly truncated: boolean } | null;
  /** Ends the program that plays now and gives the vehicle back to the hand, where it is and as fast as it goes. */
  readonly stop?: () => void;
}

export interface JaskiniaBridgeDeps {
  readonly name: string;
  readonly version: string;
  readonly location: () => string;
  readonly speedKmh: () => number;
  readonly fps: () => number | null;
  readonly vehicle: JaskiniaVehicleAccess;
  readonly knobs: JaskiniaKnobAccess;
  readonly format: (value: number) => string;
  /** Optional: a world without it says nothing about programs and refuses play and record with a reason. */
  readonly program?: JaskiniaProgramAccess;
  /** Optional: the settings as a living work of the house (jaskinia-scene.ts). */
  readonly scene?: JaskiniaScene;
  /** Optional: hears every drive that a new start is about to forget (drive-director.ts, onDriven). */
  readonly driven?: (listener: (program: InputProgram, truncated: boolean) => void) => void;
  /** Optional: the host says how many pixels on the right of this window lie under its own panel. */
  readonly covered?: (right: number) => void;
  /** Optional: several windows are compared and set off together, so this car goes back to its start with the values it has now. */
  readonly fromTheStart?: () => void;
  /** The page around this core can hand its keys over and press the keys of a bound window. */
  readonly keys?: boolean;
  /** Optional: the cars of the other windows on the same scene (jaskinia-company.ts). */
  readonly company?: JaskiniaCompany;
  /** The clock the company is drawn by; without it nobody else is heard. */
  readonly now?: () => number;
}

/** What the browser wiring needs around the scene: when its values are known, and when the game itself changes one. */
export interface JaskiniaSceneWiring {
  readonly values: () => Promise<{
    readonly values: readonly JaskiniaSceneValue[];
    readonly groups: Readonly<Record<string, string>>;
  }>;
  readonly subscribe: (listener: () => void) => () => void;
  /** Hears once how to send what the car says to the other windows. */
  readonly speak?: (send: (messages: readonly JaskiniaCompanyMessage[]) => void) => void;
}

export interface JaskiniaOutgoing {
  readonly type: string;
  readonly [field: string]: unknown;
}

export interface JaskiniaBridge {
  readonly receive: (message: unknown) => JaskiniaOutgoing[];
  readonly tick: (nowMs: number) => JaskiniaOutgoing[];
  readonly flag: () => JaskiniaOutgoing[];
  readonly isActive: () => boolean;
  /** The host repeats drives (umie: ["przejazd"]), so Shift+R is his. */
  readonly repeats: () => boolean;
}

/** The value of one knob in a Jaskinia answer: undefined when the answer does not carry it. */
function knobValue(values: unknown, name: string): unknown {
  if (typeof values !== "object" || values === null) return undefined;
  const entry = (values as Record<string, unknown>)[name];
  if (typeof entry !== "object" || entry === null) return undefined;
  return (entry as Record<string, unknown>)["wartosc"];
}

/** Where Jaskinia says the value comes from ("domyslna" = the knob's declared default, "wartosc", "zestaw", ...). */
function knobSource(values: unknown, name: string): unknown {
  if (typeof values !== "object" || values === null) return undefined;
  const entry = (values as Record<string, unknown>)[name];
  return typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>)["skad"] : undefined;
}

const decimal = (value: number): string => String(Math.round(value * 1000) / 1000).replace(".", ",");
const seconds = (steps: number): string => (steps / PROGRAM_STEPS_PER_SECOND).toFixed(1).replace(".", ",");
/** The host's request id, echoed back as it came: a string or a number, anything else is null. */
const requestId = (value: unknown): string | number | null =>
  typeof value === "string" || (typeof value === "number" && Number.isFinite(value)) ? value : null;

/** Pure core: a message from the host in, messages for the host out. No DOM, so it is tested in Node. */
export function createJaskiniaBridge(deps: JaskiniaBridgeDeps): JaskiniaBridge {
  let active = false;
  let repeats = false;
  let readsSettings = false;
  let visible = true;
  let pendingRead: string | null = null;
  let readSequence = 0;
  // Knobs belong to the world: JV first asks the host who it is (read ja) and then reads the settings for its own
  // guest thing (dla), so a value set for JV does not change the whole Place. Opened by bare address (no guest
  // thing), it reads the Place-wide values.
  let pendingWhoAmI: string | null = null;
  let scope: string | null = null;
  let lastSignalsAt = Number.NEGATIVE_INFINITY;
  let lastStateAt = Number.NEGATIVE_INFINITY;
  let lastStateText = "";
  // A program ends later than the message that started it: its answer waits here for the next tick.
  const outbox: JaskiniaOutgoing[] = [];
  let companyKey: string | null = null;
  const greeted = new Set<string>();
  const clock = (): number => deps.now?.() ?? 0;
  /** The scene has opened, or another one stands in this window now: the others are asked who is here. */
  const meet = (): JaskiniaOutgoing[] => {
    const opened = deps.scene?.opened() ?? null;
    if (deps.company === undefined || deps.now === undefined || opened === null || opened.key === companyKey) return [];
    companyKey = opened.key;
    return deps.company.open(opened.key, opened.view, opened.windowId);
  };
  const round = (value: number): number => Math.round(value * 100) / 100;

  const speed = (): number => Math.round(Math.abs(deps.speedKmh()));
  const stateText = (): string => {
    const vehicle = deps.vehicle.get();
    return `${deps.location()} · ${String(speed())} km/h · Moc ${deps.format(vehicle.power)} · Hamulec ${deps.format(vehicle.brake)}`;
  };
  const state = (): JaskiniaOutgoing => {
    const vehicle = deps.vehicle.get();
    lastStateText = stateText();
    return {
      type: "state",
      text: lastStateText,
      data: {
        lokacja: deps.location(),
        predkosc_kmh: speed(),
        moc: vehicle.power,
        hamulec: vehicle.brake,
        pokretla: Object.fromEntries(
          deps.knobs.names.flatMap((name) => {
            const value = deps.knobs.current(name);
            return value === undefined ? [] : [[name, value]];
          }),
        ),
        wersja: deps.version,
        // whose cars this window sees and whose it films: for an agent, and for whoever asks what is on the picture
        ...(companyKey === null || deps.company === undefined ? {} : {
          auto: ((at) => (at === null ? null : { x: round(at.x), y: round(at.y), z: round(at.z) }))(deps.company.mine()),
          kamera: deps.company.isCamera() ? (deps.company.watched(clock())?.label ?? "") : null,
          kat: deps.company.look(),
          obok: deps.company.around(clock()).slice(0, 12).map((car) => {
            const at = car.frame.parts[0]!.transform.position;
            return { kto: car.label, km_h: Math.round(car.speedKmh), x: round(at.x), y: round(at.y), z: round(at.z) };
          }),
        }),
      },
    };
  };
  const readKnobs = (): JaskiniaOutgoing[] => {
    if (!readsSettings || pendingRead !== null || pendingWhoAmI !== null) return [];
    readSequence += 1;
    pendingRead = `jv-pokretla-${String(readSequence)}`;
    return [{
      type: "read",
      id: pendingRead,
      what: "ustawienia",
      nazwy: [JASKINIA_KNOB_POWER, JASKINIA_KNOB_BRAKE, ...deps.knobs.names],
      ...(scope === null ? {} : { dla: scope }),
    }];
  };
  const askWhoAmI = (): JaskiniaOutgoing[] => {
    readSequence += 1;
    pendingWhoAmI = `jv-ja-${String(readSequence)}`;
    return [{ type: "read", id: pendingWhoAmI, what: "ja" }];
  };
  const apply = (values: unknown): JaskiniaOutgoing[] => {
    const changed: string[] = [];
    const warnings: string[] = [];
    const vehicle = deps.vehicle.get();
    const multipliers: Array<[string, string, number, (value: number) => number | null]> = [
      [JASKINIA_KNOB_POWER, "Moc", vehicle.power, deps.vehicle.setPower],
      [JASKINIA_KNOB_BRAKE, "Hamulec", vehicle.brake, deps.vehicle.setBrake],
    ];
    for (const [name, label, before, set] of multipliers) {
      const requested = knobValue(values, name);
      if (requested === undefined || requested === before) continue;
      if (typeof requested !== "number" || !Number.isFinite(requested)) {
        warnings.push(`${label}: to nie jest skończona liczba`);
        continue;
      }
      const applied = set(requested);
      if (applied === null) {
        warnings.push(`${label}: odmowa`);
        continue;
      }
      if (applied !== requested) warnings.push(`${label}: ${decimal(requested)} przycięte do ${decimal(applied)}, bo ujemne rozbiłoby solver`);
      if (applied !== before) changed.push(`${label} ${deps.format(applied)}`);
    }
    for (const name of deps.knobs.names) {
      const requested = knobValue(values, name);
      const before = deps.knobs.current(name);
      if (requested === undefined || requested === before) continue;
      const result = deps.knobs.set(name, requested);
      if (result.applied === null) {
        warnings.push(`${deps.knobs.label(name)}: ${result.reason ?? "odmowa"}`);
        continue;
      }
      if (result.clamped) warnings.push(`${deps.knobs.label(name)}: ${result.reason ?? "przycięte"}`);
      // The first time JV hears a knob that Jaskinia still holds at its declared default, that is setting up, not a
      // change: applied quietly (the default was computed from the same native receipt), so the speech band is not
      // flooded with numbers nobody touched (seen in the window under a live address, 21 XI).
      const settingUp = before === undefined && knobSource(values, name) === "domyslna";
      if (result.applied !== before && !settingUp) changed.push(`${deps.knobs.label(name)} ${decimal(result.applied)}`);
    }
    const out: JaskiniaOutgoing[] = [];
    if (changed.length > 0) out.push({ type: "event", text: `Z ustawień Jaskini: ${changed.join(", ")}`.slice(0, 200), level: "info" });
    if (warnings.length > 0) out.push({ type: "event", text: warnings.join("; ").slice(0, 200), level: "uwaga" });
    if (changed.length > 0) out.push(state());
    return out;
  };
  const play = (id: string | number | null, raw: unknown): JaskiniaOutgoing[] => {
    if (deps.program === undefined) {
      return [{ type: "played", id, ok: false, error: "ten świat nie odtwarza programów" }];
    }
    let program: ParsedInputProgram;
    try {
      program = parseInputProgram(raw);
    } catch (error: unknown) {
      const reason = error instanceof InputProgramError ? error.message : "program nieczytelny";
      return [
        { type: "played", id, ok: false, error: reason },
        { type: "event", text: `Program odrzucony: ${reason}`.slice(0, 200), level: "uwaga" },
      ];
    }
    const title = program.name === "" ? "Program" : `Program „${program.name}”`;
    // warunki: na czym ten przejazd naprawdę jedzie (miejsce startu, Moc i Hamulec z zakładki gry, pokrętła JV core,
    // wersja), z chwili startu programu. Gospodarz porówna je w oknach A i B bez względu na to, skąd przyszły, także z guzika
    // w samej grze, którego suwaki Jaskini nie widzą (prośba Opusa czatu z 21 XI, sonda „B szybsze o 35%” przy „tych samych”).
    const vehicle = deps.vehicle.get();
    const warunki = {
      lokacja: deps.location(),
      moc: vehicle.power,
      hamulec: vehicle.brake,
      pokretla: Object.fromEntries(deps.knobs.names.flatMap((name) => {
        const value = deps.knobs.current(name);
        return value === undefined ? [] : [[name, value]];
      })),
      wersja: deps.version,
    };
    deps.program.play(program, (outcome) => {
      if (outcome.ok) {
        const end = outcome.run.koniec;
        outbox.push(
          { type: "played", id, ok: true, przebieg: { ...outcome.run, warunki } },
          {
            type: "event",
            text: `${title} przejechany: ${seconds(program.totalSteps)} s, na końcu ${String(Math.round(Math.abs(end.v_kmh)))} km/h, ${decimal(Math.round(end.odleglosc_m * 10) / 10)} m od startu`.slice(0, 200),
            level: "info",
          },
          state(),
        );
      } else {
        outbox.push(
          { type: "played", id, ok: false, error: outcome.error },
          { type: "event", text: `${title}: ${outcome.error}`.slice(0, 200), level: "uwaga" },
        );
      }
    });
    return [{ type: "event", text: `${title}: od startu, ${seconds(program.totalSteps)} s`.slice(0, 200), level: "info" }];
  };
  const record = (id: string | number | null): JaskiniaOutgoing[] => {
    if (deps.program === undefined) {
      return [{ type: "recorded", id, ok: false, error: "ten świat nie nagrywa przejazdów" }];
    }
    const recording = deps.program.recording(`Przejazd w ${deps.name}`);
    if (recording === null) {
      return [{ type: "recorded", id, ok: false, error: "od ostatniego startu nic jeszcze nie przejechano" }];
    }
    return [{ type: "recorded", id, ok: true, program: recording.program, obciete: recording.truncated }];
  };

  // a host that repeats drives (umie: ["przejazd"]) gets each one handed over when a new start ends it
  deps.driven?.((program, truncated) => {
    if (active && repeats) outbox.push({ type: "recorded", ok: true, program, obciete: truncated });
  });

  return {
    isActive: () => active,
    repeats: () => active && repeats,
    receive(message) {
      if (typeof message !== "object" || message === null) return [];
      const m = message as Record<string, unknown>;
      if (m["jaskinia"] !== 1 || typeof m["type"] !== "string") return [];
      const type = m["type"];
      if (type === "hi") {
        active = true;
        const contracts: unknown[] = Array.isArray(m["umowy"]) ? (m["umowy"] as unknown[]) : [];
        const generation = m["v"];
        repeats = Array.isArray(m["umie"]) && (m["umie"] as unknown[]).includes("przejazd");
        const keepsWorks = deps.scene !== undefined && Array.isArray(m["umie"]) && (m["umie"] as unknown[]).includes("praca");
        // one source of truth: where the settings are a scene, they are not read from the Place as well
        readsSettings = !keepsWorks && typeof generation === "number" && generation >= 2 && contracts.includes("okno/2");
        pendingRead = null;
        pendingWhoAmI = null;
        scope = null;
        companyKey = null;
        return [
          // "rzeczy": a generation-2 host sends "changed" only to guests that ask for it; "remark": owner notes (gen 1);
          // umie: what this world can do on the host's request (a host that does not know the field skips it)
          {
            type: "hello",
            name: deps.name,
            version: deps.version,
            wants: ["remark", "rzeczy"],
            // programy: schematy programu, które ten świat gra; gospodarz wysyła play tylko z takim schematem, a świat
            // sterowany kierowcą (JV) i świat autonomiczny mówią każdy swoje (świat mówi sam za siebie, 25 XI 2026)
            ...(deps.program === undefined && deps.keys !== true ? {} : { umie: [...(deps.program === undefined ? [] : ["play", "record", ...(deps.program.stop === undefined ? [] : ["stop"])]), ...(deps.keys === true ? ["wejscie"] : []), ...(deps.company === undefined ? [] : ["kamera"])] }),
            ...(deps.program === undefined ? {} : { programy: [INPUT_PROGRAM_SCHEMA] }),
          },
          state(),
          ...(readsSettings ? askWhoAmI() : []),
          ...(keepsWorks && deps.scene !== undefined ? deps.scene.begin() : []),
        ];
      }
      if (!active) return [];
      if (deps.company !== undefined && (type === "praca-obecni" || (type === "result" && String(m["id"]).startsWith("jv-obecni-")))) {
        deps.company.receive(m, clock());
        return [];
      }
      if (deps.scene !== undefined && (type.startsWith("praca-") || (type === "result" && String(m["id"]).startsWith("jv-scena-")))) {
        const answer = deps.scene.receive(m);
        return [...answer, ...meet()];
      }
      if (type === "visible") {
        visible = m["visible"] !== false;
        return [];
      }
      if (type === "zakryte") {
        const right = Number(m["prawo"]);
        deps.covered?.(Number.isFinite(right) ? Math.max(0, Math.min(4000, right)) : 0);
        return [];
      }
      if (type === "od-startu") {
        deps.fromTheStart?.();
        return [];
      }
      if (type === "changed") return readKnobs();
      if (type === "state?") return [state()];
      if (type === "play") return play(requestId(m["id"]), m["program"]);
      if (type === "record") return record(requestId(m["id"]));
      if (type === "stop") {
        deps.program?.stop?.();
        return [];
      }
      if (type === "result" && pendingWhoAmI !== null && m["id"] === pendingWhoAmI) {
        pendingWhoAmI = null;
        const data = m["ok"] === true && typeof m["data"] === "object" && m["data"] !== null ? (m["data"] as Record<string, unknown>) : null;
        const guest = data !== null && typeof data["gosc"] === "object" && data["gosc"] !== null ? (data["gosc"] as Record<string, unknown>)["rzecz"] : null;
        scope = typeof guest === "string" && /^[0-9a-z]{26}$/.test(guest) ? guest : null;
        return readKnobs();
      }
      if (type === "result" && pendingRead !== null && m["id"] === pendingRead) {
        pendingRead = null;
        if (m["ok"] !== true) {
          return [{ type: "event", text: `Ustawienia Jaskini nieczytelne: ${String(m["error"] ?? "brak odpowiedzi").slice(0, 120)}`, level: "uwaga" }];
        }
        const data = m["data"];
        return apply(typeof data === "object" && data !== null ? (data as Record<string, unknown>)["wartosci"] : null);
      }
      return [];
    },
    tick(nowMs) {
      // a program's answer goes out even from a hidden window: the host is waiting for it
      const out: JaskiniaOutgoing[] = outbox.splice(0);
      if (!active || !visible) return out;
      if (companyKey !== null && deps.company !== undefined) for (const car of deps.company.around(clock())) {
        if (car.here || greeted.has(car.label) || greeted.size > 40) continue;
        greeted.add(car.label);
        out.push({ type: "event", text: `Jedzie tu też: ${car.label}. Auta przenikają się, każde liczy swoją fizykę.`, level: "info" });
      }
      if (nowMs - lastSignalsAt >= JASKINIA_SIGNALS_EVERY_MS) {
        lastSignalsAt = nowMs;
        // The host shows a signal's name as it comes, under the window: names for a person, not for code (the first
        // two-window screenshot, 21 XI, showed "predkosc_kmh" and "klatki_na_s"). state.data keeps its machine keys.
        const values: Record<string, number> = { [JASKINIA_SIGNAL_SPEED]: Math.round(Math.abs(deps.speedKmh()) * 10) / 10 };
        const fps = deps.fps();
        if (fps !== null && Number.isFinite(fps)) values[JASKINIA_SIGNAL_FPS] = Math.round(fps);
        out.push({ type: "signals", values });
      }
      if (nowMs - lastStateAt >= JASKINIA_STATE_EVERY_MS && stateText() !== lastStateText) {
        lastStateAt = nowMs;
        out.push(state());
      }
      return out;
    },
    flag() {
      return active ? [{ type: "flag" }, state()] : [];
    },
  };
}

/** Browser wiring. Returns a function that removes everything it installed. */
export function installJaskiniaWindow(
  deps: Omit<JaskiniaBridgeDeps, "fps" | "keys" | "now">,
  win: Window = window,
  sceneWiring?: JaskiniaSceneWiring,
): () => void {
  if (win.parent === win) return () => {};
  let frames = 0;
  let windowStart = 0;
  let fps: number | null = null;
  let raf = 0;
  const countFrame = (now: number): void => {
    if (windowStart === 0) windowStart = now;
    frames += 1;
    if (now - windowStart >= 1000) {
      fps = (frames * 1000) / (now - windowStart);
      frames = 0;
      windowStart = now;
    }
    raf = win.requestAnimationFrame(countFrame);
  };
  const bridge = createJaskiniaBridge({ ...deps, fps: () => fps, keys: true, now: () => win.performance.now() });
  const send = (messages: readonly JaskiniaOutgoing[]): void => {
    for (const message of messages) win.parent.postMessage({ jaskinia: 1, ...message }, "*");
  };
  sceneWiring?.speak?.(send);
  // keys of the windows bound with this one: ours go out while the host asks for them, theirs are pressed here
  let handsOver = false;
  const held = new Map<string, KeyboardEventInit>();
  // V chooses whose car this window looks at, so it never goes on; a camera keeps its own C too, or a reset of one view would
  // turn the other he has just set
  const viewKey = (code: string): boolean => code === "KeyV" || (code === "KeyC" && deps.company?.isCamera() === true);
  const press = (kind: "keydown" | "keyup", keys: Record<string, unknown>): void => {
    const code = String(keys["code"] ?? "");
    if (viewKey(code)) return;
    const init: KeyboardEventInit = { code, key: String(keys["key"] ?? ""), shiftKey: keys["shift"] === true, repeat: keys["repeat"] === true, bubbles: true, cancelable: true };
    if (kind === "keydown") held.set(code, init);
    else held.delete(code);
    win.dispatchEvent(new KeyboardEvent(kind, init));
  };
  const release = (): void => {
    for (const init of [...held.values()]) press("keyup", { ...init, shift: false });
  };
  const onInput = (message: Record<string, unknown>): void => {
    if (typeof message["nadaje"] === "boolean") {
      handsOver = message["nadaje"];
      if (!handsOver) release();
    } else if (message["co"] === "keydown" || message["co"] === "keyup") press(message["co"], message);
    else if (message["co"] === "puszczone") release();
  };
  const onMessage = (event: MessageEvent): void => {
    if (event.source !== win.parent) return;
    const data = event.data as unknown;
    if (typeof data === "object" && data !== null && (data as Record<string, unknown>)["jaskinia"] === 1 && (data as Record<string, unknown>)["type"] === "wejscie") {
      onInput(data as Record<string, unknown>);
      return;
    }
    const wasActive = bridge.isActive();
    send(bridge.receive(data));
    if (!wasActive && bridge.isActive()) raf = win.requestAnimationFrame(countFrame);
  };
  const writing = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement && (target.matches("input, select, textarea") || target.isContentEditable);
  const onKey = (event: KeyboardEvent): void => {
    if (event.ctrlKey && event.key === ".") send(bridge.flag());
    if (!event.isTrusted || writing(event.target)) return;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === "KeyZ" && deps.scene?.isOpen() === true) {
      event.preventDefault();
      send(deps.scene.step(event.shiftKey ? "ponow" : "cofnij"));
    } else if (handsOver && !viewKey(event.code) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      // Shift+R is the host's: the same drive again. The game's own R must not start the car anew first
      if (event.code === "KeyR" && event.shiftKey && bridge.repeats()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      send([{ type: "wejscie", co: "keydown", key: event.key, code: event.code, shift: event.shiftKey, repeat: event.repeat }]);
    }
  };
  // a key that goes up always goes out, whatever is held with it: a car that never hears it drives on by itself
  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.isTrusted && handsOver) send([{ type: "wejscie", co: "keyup", key: event.key, code: event.code, shift: event.shiftKey, repeat: false }]);
  };
  const onBlur = (): void => {
    if (handsOver) send([{ type: "wejscie", co: "puszczone" }]);
  };
  // his hand is in this window: „Pod ręką” shows these settings now
  const onPointer = (event: PointerEvent): void => {
    if (event.isTrusted && deps.scene?.isOpen() === true) send([{ type: "praca", co: "dotyk" }]);
  };
  win.addEventListener("message", onMessage);
  win.addEventListener("keydown", onKey);
  win.addEventListener("keyup", onKeyUp);
  win.addEventListener("blur", onBlur);
  win.addEventListener("pointerdown", onPointer, true);
  let unsubscribeScene: () => void = () => {};
  if (deps.scene !== undefined && sceneWiring !== undefined) {
    const scene = deps.scene;
    unsubscribeScene = sceneWiring.subscribe(() => send(scene.changedHere()));
    sceneWiring.values().then(
      ({ values, groups }) => send(scene.provide(values, groups)),
      (error: unknown) => console.error(error),
    );
  }
  const timer = win.setInterval(() => send(bridge.tick(win.performance.now())), JASKINIA_SIGNALS_EVERY_MS);
  return () => {
    win.removeEventListener("message", onMessage);
    win.removeEventListener("keydown", onKey);
    win.removeEventListener("keyup", onKeyUp);
    win.removeEventListener("blur", onBlur);
    win.removeEventListener("pointerdown", onPointer, true);
    unsubscribeScene();
    win.clearInterval(timer);
    if (raf !== 0) win.cancelAnimationFrame(raf);
  };
}

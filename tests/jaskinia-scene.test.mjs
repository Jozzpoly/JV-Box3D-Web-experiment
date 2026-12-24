// The settings of the car as a shared scene: the pure core of src/jaskinia-scene.ts (2026-12-23, Opus Code).
// The host here is the smallest honest one: it keeps a state and a version, takes a patch only from the version it stands
// on, and tells the window what others did. Every test has its control.
import test from "node:test";
import assert from "node:assert/strict";
import { createJaskiniaScene, JASKINIA_SCENE_FORMAT } from "../.test-dist/jaskinia-scene.js";
import { createJaskiniaBridge } from "../.test-dist/product-jaskinia.js";

const get = (state, path) => path.reduce((x, k) => (x == null ? undefined : x[k]), state);
const put = (state, path, value) => { const next = structuredClone(state); let x = next; for (const k of path.slice(0, -1)) x = x[k]; x[path.at(-1)] = value; return next; };

function car() {
  const now = { moc: 1.5, tarcie: 0.9, grawitacja: 9.81 }, sets = [];
  const value = (name, path, label, extra = {}) => ({
    path, label, unit: "", slider: { min: 0, max: 3, step: 0.01 }, built: now[name], get: () => now[name],
    set: (v) => { const a = extra.floor === undefined ? v : Math.max(extra.floor, v); now[name] = a; sets.push([name, a]); return a; },
  });
  return { now, sets, values: [value("moc", ["moc"], "Moc", { floor: 0 }), value("tarcie", ["opony", "tarcie"], "Tarcie opon", { floor: 0 }), value("grawitacja", ["swiat", "grawitacja"], "Grawitacja")] };
}

// answer: how the host replies to what the window says; "later" keeps the replies back until flush()
function house({ later = false, saved = null } = {}) {
  const c = car(), scene = createJaskiniaScene("Nastawy auta"), h = { c, scene, state: saved, w: 7, said: [], waiting: [], events: [] };
  const reply = (id, data, error) => { const m = error === undefined ? { type: "result", id, ok: true, data } : { type: "result", id, ok: false, error }; if (later) h.waiting.push(m); else hear(scene.receive(m)); };
  function hear(out) {
    for (const m of out) {
      h.said.push(m);
      if (m.type === "event") { h.events.push(m.text); continue; }
      if (m.co === "otworz") { h.state ??= m.poczatek; reply(m.id, { klucz: "p-auto01", stan: h.state, w: h.w }); }
      else if (m.co === "stan") reply(m.id, { klucz: "p-auto01", stan: h.state, w: h.w });
      else if (m.co === "zmien") {
        if (m.w !== h.w) { reply(m.id, { nieaktualne: true }); continue; }
        for (const o of m.latka) { assert.deepEqual(get(h.state, o.s), o.b, "the patch says what it replaces"); h.state = put(h.state, o.s, o.j); }
        h.w += 1; reply(m.id, { w: h.w });
      }
    }
  }
  h.hear = hear;
  h.start = () => { hear(scene.begin()); hear(scene.provide(c.values, { opony: "Opony", swiat: "Świat" })); };
  h.flush = () => { while (h.waiting.length) hear(scene.receive(h.waiting.shift())); };
  // somebody else moves a slider: an agent, a second window, a friend
  h.other = (path, value) => { const b = get(h.state, path); h.state = put(h.state, path, value); h.w += 1; hear(scene.receive({ type: "praca-zmiana", klucz: "p-auto01", w: h.w, latka: [{ s: path, b, j: value }] })); };
  h.click = (name, value) => { c.now[name] = value; hear(scene.changedHere()); };
  h.same = () => c.values.every((v) => get(h.state, v.path) === v.get());
  return h;
}

test("a new scene starts from what the car drives with, and says the name and range of every value", () => {
  const h = house(); h.start(); const open = h.said[0];
  assert.equal(open.format, JASKINIA_SCENE_FORMAT);
  assert.deepEqual(open.poczatek, { nazwa: "Nastawy auta", opony: { tarcie: 0.9 }, swiat: { grawitacja: 9.81 }, moc: 1.5 });
  assert.deepEqual(open.opis["opony.tarcie"], { nazwa: "Tarcie opon", od: 0, do: 3, krok: 0.01, poza: true, domyslna: 0.9 });
  assert.equal(open.opis.opony.nazwa, "Opony");
  assert.deepEqual(h.c.sets, [], "opening it touches nothing: the accepted car stays exactly as built");
});

test("it opens once, whichever comes first: the host or the values", () => {
  const h = house(); h.hear(h.scene.begin()); assert.equal(h.said.length, 0, "nothing to say before the values are known"); h.hear(h.scene.provide(h.c.values, {})); h.hear(h.scene.provide(h.c.values, {})); assert.equal(h.said.filter((m) => m.co === "otworz").length, 1);
  const b = house(); b.hear(b.scene.provide(b.c.values, {})); assert.equal(b.said.length, 0, "a page opened without Jaskinia stays silent"); b.hear(b.scene.begin()); assert.equal(b.scene.isOpen(), true);
});

test("a saved scene sets the car, and a slider moved anywhere reaches it while it drives", () => {
  const h = house({ saved: { moc: 2, opony: { tarcie: 0.2 }, swiat: { grawitacja: 9.81 } } }); h.start();
  assert.deepEqual(h.c.sets, [["moc", 2], ["tarcie", 0.2]], "only what differs is touched"); h.other(["swiat", "grawitacja"], 1.6); assert.equal(h.c.now.grawitacja, 1.6); assert.ok(h.same()); assert.deepEqual(h.events, []);
});

test("absurd values are taken as they are; only what the solver cannot take is corrected, in the scene too and with a word", () => {
  const h = house(); h.start(); h.other(["swiat", "grawitacja"], -40); assert.equal(h.c.now.grawitacja, -40); h.other(["moc"], 900); assert.equal(h.c.now.moc, 900); assert.deepEqual(h.events, []);
  h.other(["opony", "tarcie"], -5); assert.equal(h.c.now.tarcie, 0); assert.equal(h.state.opony.tarcie, 0, "the panel shows what the car drives with"); assert.match(h.events[0], /Tarcie opon.*przyjęte 0/); assert.ok(h.same());
  h.other(["moc"], "szybko"); assert.equal(h.c.now.moc, 900); assert.equal(h.state.moc, 900); assert.equal(h.events.length, 2);
});

test("a click in the game is a step of the scene, and what the scene sets is not sent back as one", () => {
  const h = house(); h.start(); h.click("moc", 2); assert.equal(h.state.moc, 2); const m = h.said.at(-1); assert.deepEqual([m.co, m.samo, m.po], ["zmien", false, false]);
  const ile = h.said.length; h.other(["moc"], 1); h.hear(h.scene.changedHere()); assert.equal(h.said.length, ile, "no echo"); assert.ok(h.same());
});

test("Ctrl+Z in the car goes to the house as the key it was, so the later of a window and a step goes back", () => {
  const h = house(); h.start(); const [m] = h.scene.step("cofnij"); assert.deepEqual([m.type, m.co, m.klawisz], ["praca", "cofnij", true]);
});

test("the host says how much of the picture lies under its panel; nonsense counts as nothing", () => {
  const seen = [], bridge = createJaskiniaBridge({ name: "JV Web", version: "x", location: () => "Plac", speedKmh: () => 0, fps: () => 60, vehicle: { get: () => ({ power: 1, brake: 1 }), setPower: (v) => v, setBrake: (v) => v }, knobs: { names: [], label: (n) => n, current: () => undefined, set: () => ({ applied: null, clamped: false, reason: null }) }, format: String, covered: (right) => seen.push(right) });
  bridge.receive({ jaskinia: 1, type: "hi", v: 1 }); for (const prawo of [300, 0, -5, "x", 1e9]) assert.deepEqual(bridge.receive({ jaskinia: 1, type: "zakryte", prawo }), []); assert.deepEqual(seen, [300, 0, 0, 0, 4000]);
});

test("compared cars set off together: the host asks for the start, once for each asking, and a car without that hand lets it pass", () => {
  const deps = { name: "JV Web", version: "x", location: () => "Plac", speedKmh: () => 0, fps: () => 60, vehicle: { get: () => ({ power: 1, brake: 1 }), setPower: (v) => v, setBrake: (v) => v }, knobs: { names: [], label: (n) => n, current: () => undefined, set: () => ({ applied: null, clamped: false, reason: null }) }, format: String };
  let starts = 0; const bridge = createJaskiniaBridge({ ...deps, fromTheStart: () => { starts += 1; } }); bridge.receive({ jaskinia: 1, type: "hi", v: 1 }); assert.deepEqual([bridge.receive({ jaskinia: 1, type: "od-startu" }), bridge.receive({ jaskinia: 1, type: "od-startu" }), starts], [[], [], 2]);
  const bare = createJaskiniaBridge(deps); bare.receive({ jaskinia: 1, type: "hi", v: 1 }); assert.deepEqual(bare.receive({ jaskinia: 1, type: "od-startu" }), []);
});

test("a click at the very moment somebody else moves something is not lost, nor is the other's change", () => {
  const h = house({ later: true }); h.start(); h.flush(); h.click("moc", 2); // on its way
  h.other(["opony", "tarcie"], 0.3); h.click("moc", 1.25); h.click("grawitacja", 3); h.flush();
  assert.deepEqual([h.c.now.moc, h.c.now.tarcie, h.c.now.grawitacja], [1.25, 0.3, 3]); assert.ok(h.same(), JSON.stringify([h.state, h.c.now]));
});

test("a place is one of a few: the scene moves the car there, and a place this build does not have is refused with a word", () => {
  const h = house(), places = []; let here = "plac";
  h.c.values.push({ path: ["miejsce"], label: "Miejsce startu", built: "plac", choices: [["plac", "Plac"], ["offroad", "Offroad"]], get: () => here, set: (v) => { if (!["plac", "offroad"].includes(v)) return null; if (v !== here) places.push(v); here = v; return v; } });
  h.start(); assert.deepEqual(h.said[0].opis.miejsce, { nazwa: "Miejsce startu", wybor: [["plac", "Plac"], ["offroad", "Offroad"]], domyslna: "plac" });
  h.other(["miejsce"], "offroad"); assert.deepEqual(places, ["offroad"]); h.other(["miejsce"], "skan"); assert.equal(here, "offroad"); assert.equal(h.state.miejsce, "offroad"); assert.match(h.events[0], /Miejsce startu: tego tu nie ma/);
});

test("random sessions: whatever the order of clicks, changes and late answers, the car and the scene end the same", () => {
  let seed = 11; const r = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; }, places = [["moc", ["moc"]], ["tarcie", ["opony", "tarcie"]], ["grawitacja", ["swiat", "grawitacja"]]];
  for (let k = 0; k < 400; k++) {
    const h = house({ later: true }); h.start();
    for (let i = 0; i < 25; i++) { const [name, path] = places[r(3)], v = r(40) / 10, what = r(4); if (what === 0) h.click(name, v); else if (what === 1 && h.scene.isOpen()) h.other(path, name === "grawitacja" ? v - 2 : v - 1); else if (h.waiting.length) h.hear(h.scene.receive(h.waiting.shift())); }
    h.flush(); assert.ok(h.same(), "session " + k + ": " + JSON.stringify([h.state, h.c.now]));
  }
});

test("through the window bridge: only a host that keeps works gets the scene, and then the settings are not read twice", () => {
  const make = () => { const c = car(), scene = createJaskiniaScene("Nastawy auta"); scene.provide(c.values, {}); return createJaskiniaBridge({ name: "JV Web", version: "x", location: () => "Plac", speedKmh: () => 0, fps: () => 60, vehicle: { get: () => ({ power: 1.5, brake: 1 }), setPower: (v) => v, setBrake: (v) => v }, knobs: { names: [], label: (n) => n, current: () => undefined, set: () => ({ applied: null, clamped: false, reason: null }) }, format: String, scene }); };
  const types = (l) => l.map((m) => m.type + (m.co ? ":" + m.co : m.what ? ":" + m.what : ""));
  assert.deepEqual(types(make().receive({ jaskinia: 1, type: "hi", v: 2, umowy: ["okno/2"], umie: ["praca"] })), ["hello", "state", "praca:otworz"]);
  assert.deepEqual(types(make().receive({ jaskinia: 1, type: "hi", v: 2, umowy: ["okno/2"] })), ["hello", "state", "read:ja"], "an older host gets what it got before");
  assert.deepEqual(types(make().receive({ jaskinia: 1, type: "hi", v: 1 })), ["hello", "state"]);
});

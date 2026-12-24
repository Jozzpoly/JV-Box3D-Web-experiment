// Who else drives on this ground: the pure core of src/jaskinia-company.ts (2026-12-23, Opus Code). The page in the middle is
// the smallest honest one: it passes on what a window says under the name the house gives it. Every test has its control.
import test from "node:test";
import assert from "node:assert/strict";
import { blendFrames, createJaskiniaCompany, ghostOpacity, JASKINIA_NEIGHBOUR_LOST_MS, packPose, unpackPose } from "../.test-dist/jaskinia-company.js";
import { assertM6VisualFrameCoverage, M6_VISUAL_PART_IDS, M6_VISUAL_SEGMENT_IDS } from "../.test-dist/vehicle/m6/m6-visual-contract.js";

let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), span = (w) => (rnd() - 0.5) * 2 * w;
const quat = () => { const q = [span(1), span(1), span(1), span(1)], n = Math.hypot(...q) || 1; return { x: q[0] / n, y: q[1] / n, z: q[2] / n, w: q[3] / n }; };
/** A whole rig around the chassis; the same shape for the same numbers. */
function rig({ x = 0, y = 0.6, z = 0, generation = 1, step = 0, spin = 0, wild = false } = {}) {
  const near = (i) => ({ x: x + (wild ? span(3) : Math.cos(i) * 1.2), y: y + (wild ? span(1) : 0.1 * (i % 3)), z: z + (wild ? span(3) : Math.sin(i) * 0.9) });
  const turn = { x: 0, y: 0, z: Math.sin(spin / 2), w: Math.cos(spin / 2) };
  const parts = M6_VISUAL_PART_IDS.map((partId, i) => ({ partId, transform: { position: i === 0 ? { x, y, z } : near(i), rotation: wild ? quat() : i % 4 === 2 ? turn : { x: 0, y: 0, z: 0, w: 1 } } }));
  const segments = M6_VISUAL_SEGMENT_IDS.map((segmentId, i) => { const start = near(i), end = { x: start.x + 0.1, y: start.y + 0.4, z: start.z }; return { segmentId, start, end, lengthMeters: Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z) }; });
  return { contractVersion: 1, generation, stepIndex: step, parts, segments };
}
const pose = (o = {}) => ({ place: o.place ?? "plac", generation: o.generation ?? 1, timeMs: o.timeMs ?? 0, speedKmh: o.speedKmh ?? 36, frame: rig(o) });
const at = (frame) => frame.parts[0].transform.position;

test("C1. a pose fits in one word of the house and comes back within a millimetre", () => {
  let far = 0, turned = 0, longest = 0;
  for (let i = 0; i < 500; i += 1) {
    const sent = pose({ x: span(900), y: span(80), z: span(900), generation: 1 + (i % 9), timeMs: i * 1e7, speedKmh: span(900), wild: true }), message = packPose(sent), back = unpackPose(JSON.parse(JSON.stringify(message)));
    longest = Math.max(longest, JSON.stringify(message).length);
    assertM6VisualFrameCoverage(back.frame);
    assert.deepEqual([back.place, back.generation, back.timeMs], [sent.place, sent.generation, sent.timeMs]);
    back.frame.parts.forEach((part, k) => { const a = part.transform, b = sent.frame.parts[k].transform; far = Math.max(far, Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z)); turned = Math.max(turned, 1 - Math.abs(a.rotation.x * b.rotation.x + a.rotation.y * b.rotation.y + a.rotation.z * b.rotation.z + a.rotation.w * b.rotation.w)); });
  }
  assert.ok(far < 0.0012, `a part strayed by ${far} m`); assert.ok(turned < 1e-7, `a part turned by ${turned}`); assert.ok(longest < 640, `the word has ${longest} characters, and the house takes 900`);
  assert.equal(packPose({ ...pose(), frame: { ...rig(), parts: rig().parts.slice(1) } }), null, "another rig is not sent"); assert.equal(packPose(pose({ x: Number.NaN })), null);
});

test("C2. a stranger's window may say anything: what does not hold together is dropped, and nothing that comes through can stop the drawing", () => {
  const good = packPose(pose({ wild: true })), junk = [null, 5, "x", [], {}, { auto: 1 }, { ...good, p: "" }, { ...good, p: "%%%" }, { ...good, p: good.p.slice(4) }, { ...good, g: 0 }, { ...good, g: 1.5 }, { ...good, t: -1 }, { ...good, t: Number.NaN }, { ...good, m: 7 }, { ...good, m: "x".repeat(50) }, { ...good, auto: "jv-slad/2" }];
  for (const x of junk) assert.equal(unpackPose(x), null, JSON.stringify(x)?.slice(0, 60));
  assert.notEqual(unpackPose({ ...good, v: "fast", extra: { deep: [1] } }), null, "what it does not know, it passes over");
  let through = 0;
  for (let i = 0; i < 3000; i += 1) {
    const raw = Uint8Array.from(atob(good.p), (c) => c.charCodeAt(0)); for (let k = 0; k < 1 + (i % 40); k += 1) raw[Math.floor(rnd() * raw.length)] = Math.floor(rnd() * 256);
    const back = unpackPose({ ...good, p: btoa(String.fromCharCode(...raw)) }); if (back === null) continue;
    through += 1; assertM6VisualFrameCoverage(back.frame); assertM6VisualFrameCoverage(blendFrames(back.frame, rig({ generation: 1 }), rnd()));
  }
  assert.ok(through > 500, `only ${through} came through, so the test proved little`);
});

/** Two or more windows on one scene. post: how long a word travels, null when it is lost; every: the page lets a word out this often. Words keep their order, as on a socket. */
function ground(names, { post = () => 0, every = 0 } = {}) {
  const g = { now: 1000, queue: [], said: {}, windows: {} }, out = {}, came = {};
  const pass = (from, words) => { for (const m of words) { if (m.co !== "gdzie") continue; (g.said[from] ||= []).push({ at: g.now, x: m.gdzie }); if (m.gdzie !== null && g.now - (out[from] ?? -1e9) < every) continue; out[from] = g.now; for (const to of Object.keys(names)) if (to !== from) { const late = post(); if (late !== null) g.queue.push({ at: (came[from + to] = Math.max(came[from + to] ?? 0, g.now + late)), to, m: { type: "praca-obecni", klucz: "p-1", kto: from, gdzie: { o: from, ...names[from], x: m.gdzie } } }); } } };
  g.open = (id, view) => { const c = createJaskiniaCompany(() => 1.8e12 + g.now); g.windows[id] = c; pass(id, c.open("p-1", view, id.slice(id.indexOf(":") + 1))); return c; };
  g.drive = (id, p) => pass(id, g.windows[id].drive(p, g.now)); g.press = (id) => pass(id, g.windows[id].watchNext(g.now));
  g.leave = (id) => { for (const to of Object.keys(g.windows)) if (to !== id) g.windows[to].receive({ type: "praca-obecni", klucz: "p-1", kto: id, gdzie: null }, g.now); };
  g.tick = (ms = 1000 / 60) => { g.now += ms; const due = g.queue.filter((q) => q.at <= g.now).sort((a, b) => a.at - b.at); g.queue = g.queue.filter((q) => q.at > g.now); for (const q of due) g.windows[q.to]?.receive(q.m, g.now); };
  return g;
}
const JA = { kto: "ja", imie: null };

test("C3. a second camera follows a moving car smoothly, on one screen and across a net that jerks and loses", () => {
  for (const [where, post, every, most, rough] of [["one screen", () => 0, 0, 0.13, 0.2], ["a good net", () => 25 + rnd() * 15, 90, 0.3, 0.3], ["a net that jerks and loses", () => (rnd() < 0.03 ? null : 40 + rnd() * 120), 90, 0.45, 1.1]]) {
    const g = ground({ a: JA, b: { kto: "jozz", imie: null } }, { post, every }); g.open("a"); const cam = g.open("b", { kamera: true }); g.queue.push({ at: g.now, to: "a", m: { type: "praca-obecni", klucz: "p-1", kto: "b", gdzie: { o: "b", ...JA, x: null } } });
    let before = null, worst = 0, late = 0, seen = 0;
    for (let i = 0; i < 600; i += 1) {
      g.tick(); g.drive("a", pose({ x: i / 6, timeMs: (i * 1000) / 60, step: i, spin: i / 3 })); // 10 m/s
      const w = cam.watched(g.now); if (i < 120) { before = w && at(w.frame).x; continue; }
      assert.ok(w, `${where}: the car is seen`); const x = at(w.frame).x; seen += 1; worst = Math.max(worst, Math.abs((x - before) * 6 - 1)); late = Math.max(late, i / 60 - x / 10); assert.ok(x >= before - 1e-3, `${where}: the car never goes back`); before = x;
    }
    assert.ok(seen > 400); assert.ok(late < most, `${where}: ${late.toFixed(3)} s behind`); assert.ok(worst < rough, `${where}: a step off by ${(worst * 100).toFixed(0)}%`);
  }
});

test("C4. a new start is a jump: the car is never drawn on the way back", () => {
  const g = ground({ a: JA, b: JA }); g.open("a"); const b = g.open("b", { kamera: true }), places = new Set();
  for (let i = 0; i < 60; i += 1) { g.tick(); g.drive("a", pose({ x: 80 + i / 6, timeMs: (i * 1000) / 60 })); }
  for (let i = 0; i < 40; i += 1) { g.tick(); g.drive("a", pose({ x: 0, generation: 2, timeMs: (i * 1000) / 60 })); places.add(Math.round(at(b.watched(g.now).frame).x)); }
  assert.deepEqual([...places].filter((x) => x > 0 && x < 80), [], "nothing between"); assert.ok(places.has(0));
});

test("C5. a window that only watches has no car of its own on the ground, looks at the car beside first and goes on to the next, then home", () => {
  const g = ground({ w1: JA, "k9:w": { kto: "agent-fable", imie: null }, w2: JA }); g.open("w1"); g.open("k9:w"); const cam = g.open("w2");
  const all = (i, own = true) => { g.drive("w1", pose({ x: i, timeMs: i * 16 })); g.drive("k9:w", pose({ x: -i, z: 9, timeMs: i * 16 })); if (own) g.drive("w2", pose({ x: 500, timeMs: i * 16 })); g.tick(); };
  for (let i = 1; i < 90; i += 1) all(i);
  assert.equal(cam.watched(g.now), null, "control: it drives its own car"); assert.deepEqual(cam.around(g.now).map((x) => [x.label, x.here]), [["auto z okna obok", true], ["Fable", false]]);
  assert.equal(g.windows.w1.around(g.now).length, 2, "and the others see it");
  g.press("w2"); for (let i = 90; i < 120; i += 1) all(i); assert.equal(cam.watched(g.now).label, "auto z okna obok"); assert.deepEqual(g.windows.w1.around(g.now).map((x) => x.label), ["Fable"], "its empty car is gone from the ground"); assert.equal(g.said.w2.at(-1).x, null);
  g.press("w2"); assert.equal(cam.watched(g.now).label, "Fable"); g.press("w2"); assert.equal(cam.watched(g.now), null); for (let i = 120; i < 190; i += 1) all(i); assert.equal(g.windows.w1.around(g.now).length, 2, "home again: his car is back on the ground");
  g.press("w2"); g.leave("w1"); assert.equal(cam.watched(g.now).label, "Fable", "the car it filmed has gone: the next one"); g.leave("k9:w"); assert.equal(cam.watched(g.now), null); assert.equal(cam.isCamera(), true, "nobody is left, but it stays a camera: a reloaded window comes back");
});

test("C6. a car says little when it stands or when nobody listens, and nothing is late when it starts again", () => {
  const g = ground({ a: JA, b: JA }); g.open("a"); let i = 0; const go = (n, x) => { const from = (g.said.a ||= []).length; for (let k = 0; k < n; k += 1, i += 1) { g.tick(); g.drive("a", pose({ x: x(k), timeMs: (i * 1000) / 60, spin: 0 })); } return g.said.a.length - from; };
  assert.ok(go(300, (k) => k / 6) <= 6, "nobody here: once a second"); const b = g.open("b", { kamera: true }); g.queue.push({ at: g.now, to: "a", m: { type: "praca-obecni", klucz: "p-1", kto: "b", gdzie: { o: "b", ...JA, x: null } } }); g.tick();
  const live = go(300, (k) => 50 + k / 6); assert.ok(live > 120 && live < 160, `about thirty a second, was ${live / 5}`);
  assert.ok(go(300, (k) => 100 + Math.sin(k) * 0.0002) <= 7, "a trembling car stands"); let first = 0; for (let k = 1; k < 40 && !first; k += 1, i += 1) { g.tick(); g.drive("a", pose({ x: 100 + k / 6, timeMs: (i * 1000) / 60, spin: 0 })); if (at(b.watched(g.now).frame).x > 100.3) first = k; }
  assert.ok(first > 0 && first < 14, `the picture starts ${first} frames after the car`);
});

test("C7. the name over a car comes from the house, not from the car", () => {
  const g = ground({ w1: JA, "k1:a": { kto: null, imie: null }, "k2:a": { kto: null, imie: "Ola" }, "k3:a": { kto: "jozz", imie: null }, w9: JA }); for (const id of ["w1", "k1:a", "k2:a", "k3:a"]) g.open(id); const c = g.open("w9");
  for (let i = 0; i < 70; i += 1) { g.tick(); for (const id of ["w1", "k1:a", "k2:a", "k3:a"]) g.drive(id, pose({ x: i, timeMs: i * 16 })); }
  assert.deepEqual(c.around(g.now).map((x) => x.label), ["auto z okna obok", "gość", "Ola", "Jozz"]);
});

test("C8. a car that fell silent, one from another place and a word for another scene are not on this ground", () => {
  const g = ground({ a: JA, b: JA, c: JA }); g.open("a"); g.open("c"); const b = g.open("b"); g.drive("b", pose({ x: 1 }));
  for (let i = 0; i < 70; i += 1) { g.tick(); g.drive("a", pose({ x: i, timeMs: i * 16 })); g.drive("c", pose({ x: i, timeMs: i * 16, place: "offroad" })); }
  assert.equal(b.around(g.now).length, 1, "only the one on the same place"); b.receive({ type: "praca-obecni", klucz: "p-2", kto: "z", gdzie: { o: "z", ...JA, x: packPose(pose()) } }, g.now); assert.equal(b.around(g.now).length, 1);
  g.now += JASKINIA_NEIGHBOUR_LOST_MS + 1; assert.equal(b.around(g.now).length, 0, "a closed laptop says no goodbye"); assert.deepEqual(createJaskiniaCompany().drive(pose(), 5), [], "before the scene is open nothing goes out");
});

test("C9. nobody starts inside another car: who comes later makes room, who stood there first is left alone, and who drives is never moved", () => {
  const start = { x: 0, y: 1, z: 0 }, g = ground({ w5: JA, w1: JA, "k2:w9": { kto: null, imie: null } }), here = (id, o = {}) => g.drive(id, pose({ timeMs: 16, ...o }));
  g.open("w5"); here("w5"); for (let i = 0; i < 260; i += 1) { g.tick(); here("w5", { timeMs: i * 16 }); }
  const b = g.open("w1"); here("w1"); for (let i = 0; i < 70; i += 1) { here("w5", { timeMs: 5000 + i * 16 }); g.tick(); } assert.equal(g.windows.w5.shouldStepAside(g.now, false), false, "the first one stays, whatever the names of the windows"); assert.equal(b.shouldStepAside(g.now, false), true, "the later one goes"); assert.equal(b.shouldStepAside(g.now, false), false, "and is not asked again before it has started anew");
  assert.equal(b.aside(start, g.now), 3.8); here("w1", { z: 3.8, generation: 2 }); g.tick();
  const c = g.open("k2:w9"); here("k2:w9"); for (let i = 0; i < 70; i += 1) { here("w5", { timeMs: 7000 + i * 16 }); here("w1", { z: 3.8, generation: 2, timeMs: i * 16 }); g.tick(); } assert.equal(c.shouldStepAside(g.now, false), true); assert.equal(c.aside(start, g.now), -3.8, "both places are taken, so the third"); assert.equal(c.aside({ x: 40, y: 1, z: 0 }, g.now), 0, "control: a free start is a free start");
  for (const [first, second] of [["wa", "wb"], ["wb", "wa"], ["wa", "k7:wb"], ["k7:wb", "wa"]]) { // one page opened with two windows: neither was here before
    const h = ground({ [first]: JA, [second]: JA }), two = [h.open(first), h.open(second)]; h.drive(first, pose({ timeMs: 16 })); h.drive(second, pose({ timeMs: 16 })); h.tick(); assert.deepEqual(two.map((x) => x.shouldStepAside(h.now, false)).sort(), [false, true], `${first} ${second}: exactly one of them moves`);
  }
  // three at one door in the same moment, each hearing of the others only when they speak: they end on three different places
  for (let round = 0; round < 12; round += 1) {
    const ids = ["m0", "n5:mb", "n6:ma", "n7:mc"], q = ground(Object.fromEntries(ids.map((id) => [id, JA])), { post: () => rnd() * 60 }), z = {}, gen = {}, back = {}; let k = 0;
    for (const id of ids) { z[id] = 0; gen[id] = 1; } q.open("m0"); for (let i = 0; i < 90; i += 1) { q.drive("m0", pose({ timeMs: i * 16 })); q.tick(); }
    const come = Object.fromEntries(ids.slice(1).map((id) => [id, 90 + Math.floor(rnd() * 30)]));
    for (k = 90; k < 400; k += 1) { q.drive("m0", pose({ timeMs: k * 16 })); for (const id of ids.slice(1)) { if (k < come[id]) continue; if (k === come[id]) { q.open(id); } if (k < (back[id] ?? 0)) continue; if (k === back[id]) { gen[id] += 1; z[id] = q.windows[id].aside(start, q.now); } q.drive(id, pose({ timeMs: k * 16, z: z[id], generation: gen[id] })); if (q.windows[id].shouldStepAside(q.now, false)) back[id] = k + 6 + Math.floor(rnd() * 20); } q.tick(); }
    assert.equal(new Set(Object.values(z)).size, 4, `round ${round}: ${JSON.stringify(z)}`); assert.equal(z.m0, 0);
  }
  const d = ground({ x1: JA, x2: JA }); d.open("x1"); d.drive("x1", pose({ timeMs: 16 })); d.tick(); const late = d.open("x2"); d.drive("x2", pose({ timeMs: 16 })); for (let i = 0; i < 70; i += 1) { d.drive("x1", pose({ timeMs: 100 + i * 16 })); d.tick(); } assert.equal(late.shouldStepAside(d.now, true), false, "he has driven off already"); assert.equal(late.shouldStepAside(d.now, false), false, "and coming back over the start he keeps his car");
  const s = ground({ z1: JA, "k9:z": { kto: null, imie: null } }), stays = s.open("z1"); for (let i = 0; i < 420; i += 1) { s.drive("z1", pose({ timeMs: i * 16 })); s.tick(); } // seven seconds later a stranger parks in it and says he was here first, or says nothing
  for (const od of [undefined, 1, 0]) { stays.receive({ type: "praca-obecni", klucz: "p-1", kto: "k9:z", gdzie: { o: "k9:z", kto: null, imie: null, x: { ...packPose(pose({ timeMs: 9e6 })), ...(od === undefined ? {} : { od }) } } }, s.now); assert.equal(stays.shouldStepAside(s.now, false), false, "nobody moves a car that stands"); }
  for (let i = 0; i < 40; i += 1) stays.receive({ type: "praca-obecni", klucz: "p-1", kto: `x${i}:w`, gdzie: { o: `x${i}:w`, kto: null, imie: null, x: packPose(pose({ x: 50 + i, timeMs: 5 })) } }, s.now); stays.receive({ type: "praca-obecni", klucz: "p-1", kto: "w2", gdzie: { o: "w2", ...JA, x: packPose(pose({ x: 9, timeMs: 5 })) } }, s.now); const crowd = stays.around(s.now); assert.ok(crowd.length <= 25 && crowd[0].here, "a crowd of strangers does not push out the window beside");
  const cam = ground({ y1: JA, y2: JA }); cam.open("y1"); const film = cam.open("y2", { kamera: true }); for (let i = 1; i < 20; i += 1) { cam.drive("y1", pose({ timeMs: i * 16 })); cam.drive("y2", pose({ timeMs: 16 })); cam.tick(); } assert.equal(film.shouldStepAside(cam.now, false), false, "a camera has nothing to move"); film.watchOwn(); cam.drive("y2", pose({ timeMs: 16 })); assert.equal(film.shouldStepAside(cam.now, false), true, "coming down from the camera he is the later one");
});

test("C10. a car that is compared (the same keys, other settings) starts from the very same place, goes by the name of its window, and nobody makes room for it", () => {
  const word = (from, x) => ({ jaskinia: 1, type: "praca-obecni", klucz: "k", kto: from.o, gdzie: { ...from, x } });
  for (const cien of [true, false]) {
    const c = createJaskiniaCompany(() => 5000); c.open("k", null, "w2"); c.drive({ ...pose(), since: 5000 }, 1000);
    c.receive(word({ o: "w1", kto: "ja", imie: "Gra B", ...(cien ? { cien: true } : {}) }, packPose({ ...pose({ timeMs: 5 }), since: 10 })), 1000);
    const [car] = c.around(1000); assert.deepEqual([car.label, car.here, car.ghost], ["Gra B", true, cien]);
    assert.equal(c.shouldStepAside(1010, false), !cien, "one that is not compared makes room, as before"); assert.equal(c.aside({ x: 0, y: 0, z: 0 }, 1010) === 0, cien);
  }
  const c = createJaskiniaCompany(() => 1); c.open("k", null, "w2"); c.receive(word({ o: "abc:w1", kto: "gość", imie: "Ola" }, { ...packPose(pose()), cien: true }), 5); assert.equal(c.around(5)[0].ghost, false, "a stranger's own word does not make it one");
});

test("C11. a ghost is not drawn over his own car: it comes out as the two drive apart, and never covers what is behind it", () => {
  const at0 = { x: 0, y: 0.6, z: 0 }, seen = [0, 0.4, 0.5, 1.5, 3, 50].map((x) => ghostOpacity({ ...at0, x }, at0));
  assert.deepEqual(seen.slice(0, 3), [0, 0, 0]); assert.ok(seen[3] > 0.1 && seen[3] < seen[4]); assert.deepEqual([seen[4], seen[5]], [0.45, 0.45]); assert.equal(ghostOpacity({ ...at0, y: 9 }, at0), 0.45, "one that flew up is apart too");
});

test("C12. the host names the colour of a compared car (barwa): a ghost, its line in a chart and its marks at the sliders are one colour; anything else is left to this window", () => {
  const word = (from, x) => ({ jaskinia: 1, type: "praca-obecni", klucz: "k", kto: from.o, gdzie: { ...from, x } });
  const colours = ["#6aa8ff", "#45D0A4", "red", "#fff", 7, undefined, "#6aa8ff;x"].map((barwa) => {
    const c = createJaskiniaCompany(() => 1); c.open("k", null, "w2");
    c.receive(word({ o: "w1", kto: "ja", imie: "Gra B", cien: true, ...(barwa === undefined ? {} : { barwa }) }, packPose({ ...pose({ timeMs: 5 }), since: 10 })), 5);
    return c.around(5)[0].colour;
  });
  assert.deepEqual(colours, ["#6aa8ff", "#45D0A4", null, null, null, null, null]);
});

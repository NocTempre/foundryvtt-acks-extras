/**
 * The token palette's pure model, and the cases of its registration that a real
 * seat cannot reach. What a Judge sees and stores through the palette editor
 * and a token's HUD (the registered statuses, their images and change rows,
 * the order, the Judge's own statuses, a status toggled onto a token) is
 * `tools/e2e/lib/status-palette.spec.mjs`'s.
 *
 * The first half is the Foundry-free model (`status-palette.mjs`): ids, the
 * stored shape, and which status is on the palette at which place, plus the
 * static effect id. The second drives `status-effects.mjs` against a stand-in
 * for `CONFIG.statusEffects`, the system's lists and the settings read, for
 * what a seat cannot set up: no system loaded, a system list that changes, the
 * system's own setting on, off or unreadable, a package that registers a
 * status later, a dropped effect's fields, a status entry's rows copied, the
 * wrap of `shouldApplyChange` (its refusal, its throw), the exact membership
 * of the palette's groups, the ids Foundry's own list once used, a system
 * condition the catalogue lacks, and the closure and static id of every status
 * that implies another, which no surface shows for each.
 */
import assert from "node:assert/strict";
import {
  CUSTOM_EFFECT_FIELDS, PALETTE_SOURCES, isArranged, isDefaultPalette, normalizeCustom, normalizePalette,
  paletteSetting, resolvePalette, slugStatusId, statusIdError,
} from "../scripts/lib/status-palette.mjs";
import { CONDITION_IDS, CONDITIONS, conditionSet } from "../scripts/lib/conditions.mjs";
import { LANG_PREFIX } from "../scripts/lib/constants.mjs";
import { BROUGHT, IMPLYING_IDS, actorOf, conditionChanges, coreConditions, effectOf, implyingEffect } from "./core-conditions-fixture.mjs";
import { passed, test as ok } from "./suite.mjs";

const known = (id, extra = {}) => ({ id, source: "condition", name: id, img: `${id}.svg`, defaultOn: true, keep: true, ...extra });
const KNOWN = [
  known("alpha"),
  known("bravo"),
  known("charlie"),
  known("tracker", { source: "system", defaultOn: false, keep: false }),
  known("outside", { source: "foreign", defaultOn: false, keep: false }),
];
const onIds = (palette) => palette.filter((e) => e.on).map((e) => e.id);
const byId = (palette, id) => palette.find((e) => e.id === id);

/* --- ids ------------------------------------------------------------------- */

ok("a status id is a letter, then letters, digits and hyphens", () => {
  for (const id of ["ab", "warded", "Fire-Shield", "a1", "x".repeat(40)]) assert.equal(statusIdError(id), null, id);
  for (const id of ["", "a", "1up", "-ab", "two words", "dotted.id", "x".repeat(41), null, 7]) {
    assert.equal(statusIdError(id), "shape", String(id));
  }
});

ok("an id the status list already answers to is reserved, and a known one is taken", () => {
  for (const id of ["fill", "length", "push", "constructor"]) assert.equal(statusIdError(id), "reserved", id);
  assert.equal(statusIdError("alpha", ["alpha"]), "taken");
  assert.equal(statusIdError("alpha", new Set(["bravo"])), null);
});

ok("a name becomes a free id", () => {
  assert.equal(slugStatusId("Warded by Flame!"), "warded-by-flame");
  assert.equal(slugStatusId("Émigré"), "emigre");
  assert.equal(slugStatusId("  9 Lives "), "status-9-lives");
  assert.equal(slugStatusId(""), "status");
  assert.equal(slugStatusId("Q"), "status-q");
  // A taken or reserved slug is numbered until it is free.
  assert.equal(slugStatusId("Warded", ["warded", "warded-2"]), "warded-3");
  assert.equal(slugStatusId("Fill"), "fill-2");
  assert.equal(statusIdError(slugStatusId("x".repeat(80), ["x".repeat(32)])), null);
});

/* --- the stored shape -------------------------------------------------------- */

ok("anything stored is read as one shape", () => {
  for (const raw of [undefined, null, {}, [], "text", { layout: "alpha", off: 4, custom: {} }]) {
    assert.deepEqual(normalizePalette(raw), { layout: [], off: [], custom: [] });
  }
  assert.deepEqual(
    normalizePalette({ layout: ["alpha", "alpha", "", 3, "bravo"], off: ["bravo", "charlie", "charlie"] }),
    { layout: ["alpha", "bravo"], off: ["charlie"], custom: [] },
  );
});

ok("a status of the Judge's own keeps its id, name, icon and the effect fields, and nothing else", () => {
  const made = normalizeCustom({
    id: " warded ", name: " Warded ", img: " w.svg ", stray: 1,
    effect: { system: { changes: [{ key: "system.x", type: "add", value: "1" }] }, duration: { value: 3, units: "rounds" }, flags: { a: 1 } },
  });
  assert.deepEqual(made, {
    id: "warded", name: "Warded", img: "w.svg",
    effect: { system: { changes: [{ key: "system.x", type: "add", value: "1" }] }, duration: { value: 3, units: "rounds" } },
  });
  assert.deepEqual(Object.keys(normalizeCustom({ id: "plain", name: "Plain", img: "p.svg", effect: {} })), ["id", "name", "img"]);
  assert.deepEqual([...CUSTOM_EFFECT_FIELDS].sort(), ["description", "duration", "system", "tint"]);
  for (const bad of [null, {}, { id: "1x", name: "N", img: "i" }, { id: "ok", name: " ", img: "i" }, { id: "ok", name: "N", img: "" }]) {
    assert.equal(normalizeCustom(bad), null);
  }
  // Two entries with one id: the first stands.
  const { custom } = normalizePalette({ custom: [{ id: "ab", name: "One", img: "1" }, { id: "ab", name: "Two", img: "2" }, { id: "9", name: "N", img: "i" }] });
  assert.deepEqual(custom, [{ id: "ab", name: "One", img: "1" }]);
});

/* --- which status is on the palette, and where -------------------------------- */

ok("with nothing stored each status takes its source's default, in the order it is known", () => {
  const palette = resolvePalette({}, KNOWN);
  assert.deepEqual(onIds(palette), ["alpha", "bravo", "charlie"]);
  assert.deepEqual(palette.map((e) => e.order), [0, 1, 2, null, null]);
  // Off and not needed by id: not registered at all.
  assert.deepEqual(palette.filter((e) => !e.registered).map((e) => e.id), ["tracker", "outside"]);
  assert.equal(isArranged({}), false);
  assert.equal(isDefaultPalette({}), true);
});

ok("an arranged palette is in the stored order, and takes a status its source keeps off", () => {
  const setting = { layout: ["outside", "charlie", "alpha"], off: ["bravo"] };
  const palette = resolvePalette(setting, KNOWN);
  assert.deepEqual(onIds(palette), ["outside", "charlie", "alpha"]);
  assert.equal(byId(palette, "outside").registered, true);
  // Off, but code toggles it by id: still registered.
  assert.deepEqual([byId(palette, "bravo").on, byId(palette, "bravo").registered], [false, true]);
  assert.equal(isArranged(setting), true);
  assert.equal(isDefaultPalette(setting), false);
});

ok("a status that became known after the arrangement was stored takes its default, after the arranged ones", () => {
  const palette = resolvePalette({ layout: ["charlie", "alpha"], off: ["bravo"] }, [...KNOWN, known("delta"), known("late", { defaultOn: false, keep: false })]);
  assert.deepEqual(onIds(palette), ["charlie", "alpha", "delta"]);
  assert.equal(byId(palette, "late").on, false);
});

ok("an id that is no longer known drops out, and the first of two with one id stands", () => {
  const palette = resolvePalette({ layout: ["gone", "bravo"], off: ["vanished"] }, [...KNOWN, known("alpha", { name: "second" })]);
  assert.deepEqual(onIds(palette), ["bravo", "alpha", "charlie"]);
  assert.equal(byId(palette, "alpha").name, "alpha");
  assert.equal(palette.length, KNOWN.length);
});

/* --- storing an edited palette ------------------------------------------------ */

ok("an edited palette is stored as its order, and only the defaults taken off are listed", () => {
  const edited = [
    { id: "outside", on: true, defaultOn: false },
    { id: "alpha", on: true, defaultOn: true },
    { id: "bravo", on: false, defaultOn: true },
    { id: "charlie", on: false, defaultOn: true },
    { id: "tracker", on: false, defaultOn: false },
  ];
  const setting = paletteSetting(edited, [{ id: "mine", name: "Mine", img: "m.svg" }]);
  assert.deepEqual(setting, { layout: ["outside", "alpha"], off: ["bravo", "charlie"], custom: [{ id: "mine", name: "Mine", img: "m.svg" }] });
  // What is stored resolves back to what was edited.
  assert.deepEqual(onIds(resolvePalette(setting, KNOWN)), ["outside", "alpha"]);
});

ok("a palette the Judge has not ordered stores no order, unless a status is on only by the Judge's hand", () => {
  const unordered = [
    { id: "alpha", on: true, defaultOn: true },
    { id: "bravo", on: false, defaultOn: true },
    { id: "charlie", on: true, defaultOn: true },
  ];
  const setting = paletteSetting(unordered, [], { arranged: false });
  assert.deepEqual(setting, { layout: [], off: ["bravo"], custom: [] });
  assert.equal(isArranged(setting), false);
  assert.deepEqual(onIds(resolvePalette(setting, KNOWN)), ["alpha", "charlie"]);
  const forced = paletteSetting([...unordered, { id: "outside", on: true, defaultOn: false }], [], { arranged: false });
  assert.deepEqual(forced.layout, ["alpha", "charlie", "outside"]);
  assert.deepEqual(paletteSetting(null), { layout: [], off: [], custom: [] });
});

ok("every source the editor groups by is one a known status can carry", () => {
  assert.deepEqual([...PALETTE_SOURCES], ["condition", "state", "custom", "system", "foreign"]);
});

/* --- the list a token's HUD reads ---------------------------------------------- */

const stored = { value: {} };
// The system's world settings, read by namespace and key; `unreadable` makes them throw as before they register.
const system = { "core-status-effects": false, "unreadable": false };
globalThis.game = {
  settings: {
    get: (namespace, key) => {
      if (namespace !== "acks") return stored.value;
      if (system.unreadable) throw new Error("not registered");
      return system[key];
    },
  },
};
// The system's own lists, in the shape core 14.2.0 gives them. The figures are invented.
const CORE_CHANGES = [{ key: "system.invented.mod", type: "add", value: 7 }];
// The ids the system ships and the catalogue holds with no name of its own, apart from the tracker's two.
const SHIPPED_BY_CATALOGUE = CONDITION_IDS.filter((id) => CONDITIONS[id].img === undefined && !["readied", "delayed"].includes(id));
const CORE_CONDITIONS = [
  // The ids the catalogue also holds: the eleven carry changes (invented), the rest carry none.
  ...coreConditions(),
  ...SHIPPED_BY_CATALOGUE.filter((id) => coreConditions().every((entry) => !(entry.id === id))).map((id) => ({ id, name: `core.${id}`, img: `core/${id}.svg` })),
  { id: "coreonly", name: "ACKS.conditions.coreonly", img: "sys/coreonly.svg", system: { changes: CORE_CHANGES } },
];
const CORE_COMBAT_STATES = [
  { id: "overnumbering", name: "ACKS.combatStates.overnumbering", img: "icons/svg/regen.svg", hud: false },
  { id: "done", name: "ACKS.combatStates.done", img: "icons/svg/cancel.svg", hud: false },
  { id: "readied", name: "ACKS.combatStates.readied", img: "icons/svg/ice-aura.svg", hud: false },
  { id: "delayed", name: "ACKS.combatStates.delayed", img: "icons/svg/clockwork.svg", hud: false },
];
globalThis.CONFIG = {
  // What the system's `init` has already written when the module takes the palette: its conditions, its
  // combat states, the Foundry ids it always keeps, and (its setting on) the rest of Foundry's list.
  statusEffects: [
    ...CORE_CONDITIONS,
    ...CORE_COMBAT_STATES,
    { id: "dead", name: "EFFECT.StatusDead", img: "core/dead.svg" },
    { id: "fly", name: "EFFECT.StatusFlying", img: "core/fly.svg" },
    { id: "blind", name: "EFFECT.StatusBlind", img: "core/blind.svg" },
    { id: "stun", name: "EFFECT.StatusStunned", img: "core/stun.svg", order: 9 },
  ],
  specialStatusEffects: {},
  ACKS: { conditions: CORE_CONDITIONS, combatStates: CORE_COMBAT_STATES },
  // Foundry's own answer: a change applies in the phase that asks for it.
  ActiveEffect: { documentClass: class { shouldApplyChange(change, options) { return change.phase === options?.phase; } } },
};
const fx = await import("../scripts/lib/status-effects.mjs");
const config = (id) => CONFIG.statusEffects.find((s) => s.id === id);
const store = (value) => { stored.value = value; return fx.applyStatusPalette(); };
fx.registerStatusEffects();

ok("the palette's groups: States hold the module's own marks, Conditions hold the rest, the tracker's four marks sit under Combat tracker", () => {
  const all = new Map(fx.knownStatuses().map((s) => [s.id, s]));
  const under = (source) => [...all.values()].filter((s) => s.source === source).map((s) => s.id).sort();
  assert.deepEqual(under("state"), [
    "acks-extras.latched", "acks-extras.nonlethal", "acks-extras.running", "acks-extras.swallowed", "acks-extras.temporary", "captured", "casting", "countercharging", "cover-chest-high", "cover-waist-high", "dead", "defending",
    "diseased", "frostbitten", "invisible", "retreating", "surrendered", "withdrawing",
  ]);
  assert.deepEqual(under("system"), ["coreonly", "delayed", "done", "overnumbering", "readied"]);
  assert.deepEqual(under("condition"), CONDITION_IDS.filter((id) => !CONDITIONS[id].state && !["readied", "delayed"].includes(id)).sort());
  for (const id of ["immune", "resistant", "subjacent", "vomiting", "concentrating-and-stationary"]) assert.equal(all.get(id).source, "condition", id);
  // Every mark the module files under States, and Readied and Delayed, is on the palette by default; the system's other two are not.
  for (const id of [...under("state"), "readied", "delayed"]) assert.deepEqual([all.get(id).defaultOn, all.get(id).keep], [true, true], id);
  assert.deepEqual(["done", "overnumbering"].map((id) => all.get(id).defaultOn), [false, false]);
  // The three ids the catalogue renamed are not known, and the two it added are known once.
  for (const old of ["concentratingStationary", "covered", "coveredGreater"]) assert.equal(all.has(old), false, old);
  assert.equal(fx.knownStatuses().filter((s) => s.id === "vomiting" || s.id === "concentrating-and-stationary").length, 2);
  assert.deepEqual([config("vomiting").name, config("vomiting").img], ["core.vomiting", "core/vomiting.svg"]);
});

ok("with no system loaded a catalogue id is still known and registered, under the module's own key and with no image", () => {
  const was = CONFIG.ACKS;
  delete CONFIG.ACKS;
  try {
    const all = new Map(fx.knownStatuses().map((s) => [s.id, s]));
    const id = "hungry";
    assert.deepEqual([all.get(id).name, all.get(id).img, all.get(id).source], [`${LANG_PREFIX}.condition.${id}`, undefined, "condition"]);
    assert.deepEqual([all.get("casting").img, all.get("casting").source], [CONDITIONS.casting.img, "state"]);
    assert.equal(all.get("readied").source, "condition", "with no tracker list the tracker's marks are filed with the conditions");
    assert.equal(all.get("hungry").data, undefined);
  } finally {
    CONFIG.ACKS = was;
  }
});

/** The static `_id` each state that brings a condition carries. Effects are stored under them, so they never change. */
const PINNED_IDS = {
  "acks-extras.running": "qn2xySQEtEI1NrAX",
  "charging": "hkopszYi2vJpXKTu",
  "countercharging": "tZVR3XNWjv7KUztM",
  "retreating": "398ND2NgK48N4MSl",
  "starving": "C8KaxEtSpHQuGU0L",
  "underfed": "2vi1eW1piPFCKnzh",
  "cowering": "PiZFYBNLjLaOkCZw",
  "drowning": "G7CXB9pmKNmaMJhw",
  "grabbed": "RhU8i0HIFH02yFKl",
  "helpless": "t0tfcfBOWeBan1qG",
  "mesmerized": "PbPjymAWBzhJfZ8v",
  "paralyzed": "2hiDZOqi86kIC7Kg",
  "petrified": "NjYC1OcqM8Jc8LWU",
  "prone": "durTu2d71qAZB5A1",
  "restrained": "83gTk6sW0ZvIAAYm",
  "slumbering": "j7Ly7eMEU4Uhh4pG",
  "stuck": "GJS3pb53fJkIzJlV",
  "surprised": "1w6HeNl28GYgHcDd",
  "unconscious": "5BZwyoP7rimg5ueH",
  "webbed": "dv3OQHikQcce91E7",
  "wrestled": "1Vfp1npv4oG68jeV",
};
/** Every catalogue id that implies another: each registers its closure and a static id. */
const IMPLYING_CATALOGUE = Object.entries(CONDITIONS).filter(([, c]) => c.implies?.length).map(([id]) => id);
/** The change rows a state's entry should carry: its own, then each brought condition's, read from the mock list. */
const mergedChanges = (id) => [
  ...(CORE_CONDITIONS.find((entry) => entry.id === id)?.system?.changes ?? []),
  ...conditionChanges(BROUGHT[id]),
];

ok("the static id is a pure function of the status id: 16 letters and digits, pinned, and distinct", () => {
  for (const [id, pinned] of Object.entries(PINNED_IDS)) {
    assert.equal(fx.conditionEffectId(id), pinned, id);
    assert.equal(fx.conditionEffectId(id), fx.conditionEffectId(id), "the same twice");
  }
  assert.equal(new Set(Object.values(PINNED_IDS)).size, Object.keys(PINNED_IDS).length);
  // Hyphens, one letter and a long id still give a valid document id.
  for (const id of ["a", "a-b-c", "x".repeat(40)]) assert.match(fx.conditionEffectId(id), /^[a-z0-9]{16}$/i, id);
});

ok("a system condition the catalogue lacks is registered and off the HUD, with the figures it carries", () => {
  assert.equal(config("coreonly").hud, false);
  assert.deepEqual(config("coreonly").system.changes, CORE_CHANGES);
  const entry = fx.knownStatuses().find((s) => s.id === "coreonly");
  assert.deepEqual([entry.source, entry.defaultOn, entry.keep], ["system", false, true]);
  assert.equal(fx.readStatusPalette().find((e) => e.id === "coreonly").on, false);
});

ok("every catalogue id that implies another registers its closure and a static id; those bringing a changed condition also carry the merged changes in order", () => {
  const bringing = fx.knownStatuses().filter((entry) => entry.data?._id).map((entry) => entry.id);
  assert.deepEqual(bringing.sort(), Object.keys(PINNED_IDS).sort());
  assert.deepEqual([...IMPLYING_CATALOGUE].sort(), Object.keys(PINNED_IDS).sort());
  for (const id of IMPLYING_CATALOGUE) {
    assert.deepEqual(config(id).statuses, [...conditionSet([id])].filter((status) => status !== id), `${id}: its closure`);
    assert.equal(config(id)._id, PINNED_IDS[id], id);
  }
  for (const id of IMPLYING_IDS) {
    assert.deepEqual(config(id).statuses, [BROUGHT[id]], id);
    assert.equal(config(id)._id, PINNED_IDS[id], id);
    assert.deepEqual(config(id).system.changes, mergedChanges(id), `${id}: its own changes, then the brought condition's`);
    const ofModule = CONDITIONS[id].img !== undefined;
    assert.deepEqual([config(id).name, config(id).img], ofModule ? [`${LANG_PREFIX}.condition.${id}`, CONDITIONS[id].img] : [`core.${id}`, `core/${id}.svg`], id);
  }
  // A state the system's list does not ship still carries what it brings.
  assert.equal(CORE_CONDITIONS.some((entry) => entry.id === "countercharging"), false);
  assert.deepEqual(config("countercharging").system.changes, conditionChanges("disordered"));
  // The brought condition's own entry is unchanged.
  assert.deepEqual([config("disordered").statuses, config("disordered")._id], [undefined, undefined]);
});

ok("registering a state copies the system's rows: changing the registered entry leaves the system's list as it was", () => {
  const rows = config("charging").system.changes;
  rows[0].value = 999_999;
  rows.push({ key: "system.invented.mod", type: "add", value: 1 });
  assert.deepEqual(CORE_CONDITIONS.find((entry) => entry.id === "charging").system.changes, conditionChanges("charging"));
  assert.deepEqual(CORE_CONDITIONS.find((entry) => entry.id === "disordered").system.changes, conditionChanges("disordered"));
  store({});
  assert.deepEqual(config("charging").system.changes, mergedChanges("charging"));
});

ok("a state whose closure takes away acting, and one that brings only conditions with no change, carry the closure and a static id and merge no changes", () => {
  // Slumbering brings Blinded, which carries changes in the list, and Helpless, which forbids acting: the statuses ride, no Blinded change does.
  assert.ok(CONDITIONS.slumbering.implies.includes("blinded"));
  assert.deepEqual(config("slumbering").statuses, ["blinded", "deafened", "helpless", "mute", "vulnerable"]);
  assert.deepEqual([config("slumbering")._id, config("slumbering").system], [PINNED_IDS.slumbering, undefined]);
  // Prone carries changes of its own and brings a condition that has none.
  assert.ok(CONDITIONS.prone.implies.length);
  assert.deepEqual([config("prone")._id, config("prone").statuses], [PINNED_IDS.prone, ["vulnerable"]]);
  assert.deepEqual(config("prone").system.changes, conditionChanges("prone"));
  // The folded Defend has no palette entry of its own.
  const folded = ["defending", "Shield"].join("");
  assert.equal(fx.knownStatuses().some((s) => s.id === folded), false);
  assert.equal(config(folded), undefined);
});

ok("the changes follow the system's list at registration: with the brought condition's changes gone, the state keeps its id and statuses and merges no change", () => {
  const was = CONFIG.ACKS.conditions;
  CONFIG.ACKS.conditions = was.map((entry) => (entry.id === "hungry" ? { id: entry.id, name: entry.name, img: entry.img } : entry));
  try {
    assert.equal(fx.knownStatuses().filter((entry) => entry.data?._id).length, IMPLYING_CATALOGUE.length);
    const now = (id) => fx.knownStatuses().find((entry) => entry.id === id).data;
    for (const id of ["starving", "underfed"]) {
      const own = CORE_CONDITIONS.find((entry) => entry.id === id)?.system?.changes;
      assert.deepEqual([now(id)._id, now(id).statuses, now(id).system?.changes], [PINNED_IDS[id], ["hungry"], own], `${id}: its own changes, no Hungry change`);
    }
    assert.deepEqual(now("charging").system.changes, mergedChanges("charging"));
  } finally {
    CONFIG.ACKS.conditions = was;
  }
  assert.equal(fx.knownStatuses().filter((entry) => entry.data?._id).length, IMPLYING_CATALOGUE.length);
});

ok("Foundry's shouldApplyChange is wrapped once: its refusal stands, a repeat of one condition's change is refused, and a throw leaves its answer", () => {
  const apply = CONFIG.ActiveEffect.documentClass.prototype.shouldApplyChange;
  fx.registerStatusEffects();
  assert.equal(CONFIG.ActiveEffect.documentClass.prototype.shouldApplyChange, apply, "wrapped once, not again");
  const ask = (effect, change, phase = "initial", asked = "initial") => apply.call(effect, { ...change, phase }, { phase: asked });
  const hand = effectOf("disordered");
  const charge = implyingEffect("charging");
  actorOf("character", [hand, charge]);
  const acOf = (effect) => effect.system.changes.find((change) => change.key === "system.ac.mod");
  assert.equal(ask(hand, acOf(hand)), true, "the first of Disordered's change counts");
  assert.equal(ask(charge, acOf(charge)), false, "the later copy does not");
  assert.equal(ask(charge, charge.system.changes[0]), true, "the charge's own figure still counts");
  assert.equal(ask(hand, acOf(hand), "final", "initial"), false, "Foundry's refusal stands, though the change would count");
  // A throw in this module's part: the logged error, and Foundry's answer.
  const errors = [];
  const logged = console.error;
  console.error = (...args) => errors.push(args);
  try {
    const broken = { system: { changes: [] }, get statuses() { throw new Error("test failure"); } };
    assert.equal(ask(broken, { key: "system.ac.mod" }), true);
    assert.equal(ask(broken, { key: "system.ac.mod" }, "final", "initial"), false, "a refusal is returned before the part runs");
  } finally {
    console.error = logged;
  }
  assert.equal(errors.length, 1);
});

ok("the system's setting off: only the Foundry statuses the system always keeps are on the palette and registered", () => {
  system["core-status-effects"] = false;
  const palette = store({});
  const foreign = palette.filter((e) => e.source === "foreign");
  assert.ok(foreign.some((e) => !e.on) && foreign.every((e) => e.on === ["fly", "burrow", "hover"].includes(e.id)));
  for (const id of ["stun", "blind"]) {
    assert.deepEqual([fx.knownStatuses().find((s) => s.id === id).defaultOn, config(id)], [false, undefined], id);
  }
  // The system keeps `fly` on its list whatever its setting says, so it is registered here and on the HUD.
  assert.deepEqual([fx.knownStatuses().find((s) => s.id === "fly").keep, config("fly").hud], [true, undefined]);
});

ok("the system's setting on: Foundry's statuses are on by default, and the ids the system always keeps are on with or without it", () => {
  system["core-status-effects"] = true;
  try {
    const known = new Map(fx.knownStatuses().map((s) => [s.id, s]));
    for (const id of ["stun", "blind"]) assert.deepEqual([known.get(id).source, known.get(id).defaultOn, known.get(id).keep], ["foreign", true, false], id);
    assert.deepEqual([known.get("fly").source, known.get("fly").defaultOn, known.get("fly").keep], ["foreign", true, true]);
    store({});
    assert.deepEqual([config("stun").hud, config("blind").hud, config("fly").hud], [undefined, undefined, undefined]);
    // Foundry's own entry carries over, order and all, as the palette places it.
    assert.deepEqual([config("stun").name, config("stun").img], ["EFFECT.StatusStunned", "core/stun.svg"]);
    // The engine's own `dead` and `invisible` are the module's whichever way the setting reads.
    assert.equal(config("dead").img, "icons/svg/skull.svg");
    // A setting that cannot be read answers off.
    system.unreadable = true;
    assert.equal(fx.knownStatuses().find((s) => s.id === "stun").defaultOn, false);
  } finally {
    system.unreadable = false;
    system["core-status-effects"] = false;
    store({});
  }
});

ok("the ids Foundry's list once used for a condition are no longer reserved or rewritten", () => {
  const known = new Set(fx.knownStatuses().map((s) => s.id));
  const taken = fx.takenStatusIds();
  assert.deepEqual([...taken].sort(), [...known].sort());
  for (const id of ["deaf", "fear", "paralysis", "restrain", "sleep", "bless", "silence"]) assert.equal(taken.has(id), false, id);
  // Foundry's own `blind` is a status like any other the system's list carried.
  assert.ok(taken.has("blind"));
});

ok("a status another package registers afterwards stays, on the palette by default and registered off it", () => {
  CONFIG.statusEffects.push({ id: "modmark", name: "Mod Mark", img: "mod/mark.svg", extra: true });
  store({});
  assert.deepEqual(config("modmark"), { id: "modmark", name: "Mod Mark", img: "mod/mark.svg", extra: true });
  const entry = fx.knownStatuses().find((s) => s.id === "modmark");
  assert.deepEqual([entry.source, entry.defaultOn, entry.keep], ["foreign", true, true]);
  store({ layout: ["prone"], off: ["modmark"] });
  assert.equal(config("modmark").hud, false);
  store({});
  assert.equal(config("modmark").hud, undefined);
});

ok("a status of the Judge's own is registered with the effect it carries, and stays registered off the palette", () => {
  const mine = {
    id: "warded", name: "Warded", img: "w.svg",
    effect: { system: { changes: [{ key: "system.x", type: "add", value: "1" }] }, duration: { value: 3, units: "rounds" } },
  };
  store({ custom: [mine] });
  assert.deepEqual(config("warded"), { ...mine.effect, id: "warded", name: "Warded", img: "w.svg" });
  assert.equal(fx.knownStatuses().find((s) => s.id === "warded").source, "custom");
  assert.ok(fx.takenStatusIds().has("warded"));
  // Off the palette it stays registered: an effect on a token still names it.
  store({ off: ["warded"], custom: [mine] });
  assert.equal(config("warded").hud, false);
  store({});
});

ok("a changed arrangement rewrites the list with no canvas to redraw", () => {
  stored.value = { layout: ["dead", "prone"] };
  fx.onStatusPaletteChange();
  assert.deepEqual([config("dead").order, config("prone").order], [0, 1]);
  stored.value = {};
  fx.onStatusPaletteChange();
  assert.equal(config("dead").order, undefined);
});

console.log(`\n${passed} status palette checks passed.`);

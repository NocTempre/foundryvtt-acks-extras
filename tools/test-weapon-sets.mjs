/**
 * Weapon sets and the switch between them: the two sets a character keeps, the
 * plan a gesture makes (steps, costs, waivers, the proof of the end state), the
 * movement gate, and the writes a switch makes. Every item, container, cost
 * table and waiver row below is INVENTED; the costs are run both ways round
 * so no expectation mirrors a printed figure, and each assertion reads the cost
 * from the table it registered.
 *
 * What this pins: a slot naming something the actor does not hold reads empty;
 * a step answers the cost in force and keeps the table's apart from it (a read
 * waiver frees a covered step, a character entitled to a waiver whose row was
 * missing or not read as waived gets a blank, a draw from a container reads its `gear.access`);
 * a total is blank where any step is; a blocking violation always refuses; a
 * movement condition refuses a player only for a step that costs an action, and
 * warns a Judge; under dropping each outgoing weapon is paired with an incoming
 * one from the sheath side in one `drop` step, as sheathing pairs; a waiver row
 * not read as waived blanks the steps it would cover like a missing row; two batches, outgoing first; a dropped weapon is away until
 * picked up; a stack row away is replaced by its resting twin.
 *
 * Run: npm test
 */
import assert from "node:assert";

globalThis.acksExtras ??= {};
const SETTINGS_STATE = { enforceMode: "resolve" };
globalThis.game = {
  settings: { get: (_m, k) => (k === "defaultHandBudget" ? 2 : SETTINGS_STATE[k]) },
  i18n: {
    has: () => false,
    localize: (x) => x,
    format: (k, d = {}) => (Object.keys(d).length ? `${k} ${JSON.stringify(d)}` : k),
  },
  modules: { get: () => ({ active: false }) },
  users: { activeGM: null },
  user: { isGM: false },
};
class StubApplicationV2 {
  constructor(options = {}) { this.options = options; }
  render() { return this; }
  close() { return this; }
}
class ForcedDeletion {}
globalThis.foundry = {
  utils: {
    deepClone: (x) => JSON.parse(JSON.stringify(x)),
    randomID: () => "rand0000",
    hasProperty: (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o) !== undefined,
    getProperty: (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o),
    mergeObject: (a, b) => ({ ...a, ...b }),
  },
  data: { operators: { ForcedDeletion } },
  applications: { api: { ApplicationV2: StubApplicationV2, HandlebarsApplicationMixin: (Base) => class extends Base {}, DialogV2: class {} }, handlebars: { loadTemplates: () => {} }, instances: new Map() },
};
globalThis.CONST = { ACTIVE_EFFECT_CHANGE_TYPES: { custom: 0, multiply: 10, add: 20, subtract: 20, downgrade: 30, upgrade: 40, override: 50 } };
globalThis.ui = { notifications: { warn() {}, info() {} } };
globalThis.Hooks = { on() {}, once() {}, callAll() {} };

const S = new URL("../scripts/", import.meta.url);
const WS = await import(new URL("equipment/weapon-sets.mjs", S));
const { weaponSets, activeSet, rememberSet, setSlot, planSwitch, switchWeaponSet, movementGate, pickUp, GESTURES, DROPPED } = WS;
const { RULEDATA_DOC } = await import(new URL("equipment/overlays/scavenged.mjs", S));
const { registerTable, unregisterTable, PRIORITY } = await import(new URL("lib/tables.mjs", S));
const { useWeaponFixture } = await import(new URL("weapon-fixture.mjs", import.meta.url));
const { ACTOR_FLAGS } = await import(new URL("equipment/constants.mjs", S));
const { buildApi } = await import(new URL("equipment/api.mjs", S));
const { recoverThrown } = await import(new URL("equipment/ammo.mjs", S));
useWeaponFixture();

let pass = 0;
const check = (label, cond) => {
  assert.ok(cond, label);
  pass++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/* ------------------------------ the invented world ------------------------------ */

const MOD = "acks-extras";
const setPath = (obj, path, value) => {
  const keys = path.split(".");
  const last = keys.pop();
  let at = obj;
  for (const k of keys) at = at[k] ??= {};
  if (value instanceof ForcedDeletion) delete at[last];
  else at[last] = value;
};

/** A live-enough item: its state is mutable and `update` applies a dotted change like the server would. */
const item = (id, name, type, { equipped = false, flags = {}, quantity, sysType, system = {} } = {}) => {
  const it = {
    id,
    name,
    type,
    parent: null,
    effects: [],
    flags: { [MOD]: { ...flags } },
    system: {
      equipped,
      cost: 0,
      weight6: 0,
      ...(type === "weapon"
        ? { damage: { base: { formula: "1d9" }, alternate: { formula: "" } }, bonus: { attack: 0, damage: 0 }, melee: true, missile: false, customTags: [], special: {} }
        : type === "armor"
          ? { type: sysType ?? "shield", ac: { value: 1 } }
          : {}),
      ...(quantity !== undefined ? { quantity } : {}),
      ...system,
    },
    getFlag: (m, k) => it.flags[m]?.[k],
    unsetFlag: async (m, k) => void delete it.flags[m]?.[k],
    toObject: () => structuredClone({ name: it.name, type: it.type, system: it.system, flags: it.flags }),
    apply(change) {
      for (const [k, v] of Object.entries(change)) if (k !== "_id") setPath(it, k, v);
    },
    update: async (change) => it.apply(change),
    delete: async () => {
      const at = it.parent.items.indexOf(it);
      if (at >= 0) it.parent.items.splice(at, 1);
    },
  };
  return it;
};
const weapon = (id, name, over = {}) => item(id, name, "weapon", { ...over, system: { melee: !over.missile, missile: !!over.missile, ...(over.system ?? {}) } });
const shield = (id, over = {}) => item(id, "Shield", "armor", { ...over, sysType: "shield" });
const suit = (id, name, over = {}) => item(id, name, "armor", { ...over, sysType: "heavy" });
const pack = (id, access) => item(id, "Satchel", "item", { flags: { gear: { access, holds: true, capacity: 5 } } });
const ability = (id, cookbookId, effects) => ({
  id,
  name: "Invented Ability",
  type: "ability",
  system: {},
  flags: { [MOD]: { cookbook: { id: cookbookId, cite: "XX 5" }, extras: { effects } } },
  getFlag: (m, k) => ability.flagsOf?.[m]?.[k],
});
const abilityItem = (id, cookbookId, effects) => {
  const a = ability(id, cookbookId, effects);
  a.getFlag = (m, k) => a.flags[m]?.[k];
  return a;
};

const world = (items, { flags = {}, statuses = [], owner = true } = {}) => {
  const rows = [...items];
  rows.get = (id) => rows.find((i) => i.id === id);
  const written = [];
  const a = {
    id: "actor1",
    type: "character",
    documentName: "Actor",
    items: rows,
    system: {},
    effects: [],
    appliedEffects: [],
    statuses: new Set(statuses),
    isOwner: owner,
    flags: { [MOD]: { ...flags } },
    getFlag: (m, k) => a.flags[m]?.[k],
    setFlag: async (m, k, v) => void (a.flags[m][k] = structuredClone(v)),
    unsetFlag: async (m, k) => void delete a.flags[m][k],
    written,
    updateEmbeddedDocuments: async (_kind, changes) => {
      written.push(changes.map((c) => ({ ...c })));
      for (const c of changes) rows.get(c._id)?.apply(c);
    },
  };
  for (const i of rows) i.parent = a;
  return a;
};

const COSTS = { sheatheDraw: "free", drop: "action", pickUp: "action", readyShield: "free" };
const TABLES = [COSTS, { sheatheDraw: "action", drop: "free", pickUp: "free", readyShield: "action" }];
const putTable = (table, priority = PRIORITY.WORLD) => registerTable({ id: RULEDATA_DOC, tables: { weaponSwitch: table }, cites: { weaponSwitch: "XX p. 7" } }, { priority, source: "test" });
const clearTable = () => unregisterTable(RULEDATA_DOC);
const costId = (table, step) => table[step] ?? null;
const stepsOf = (plan) => plan.steps.map((s) => s.step).join();
const ids = (xs) => xs.map((x) => x.item?.id ?? x.id).join();

const SW = "acksSw", SH = "acksSh";
/** Sword and shield in hand; a bow and a two-handed sword resting; both sets saved. */
const fighter = (extra = [], options = {}) => {
  const sword = weapon("sw", "Sword", { equipped: true, flags: { hand: "main" } });
  const sh = shield("sh", { equipped: true });
  const bow = weapon("bw", "Short Bow", { missile: true });
  const big = weapon("tw", "Two-Handed Sword");
  return world([sword, sh, bow, big, ...extra], {
    flags: { weaponSets: { melee: { main: "sw", off: "sh", grip: null }, ranged: { main: "bw", off: null, grip: null } } },
    ...options,
  });
};

/* --------------------------------- reading the sets --------------------------------- */

{
  const a = fighter();
  check("the actor flag key is weaponSets", ACTOR_FLAGS.WEAPON_SETS === "weaponSets");
  check("a set reads as its ids", same(weaponSets(a).melee, { main: "sw", off: "sh", grip: null }) && weaponSets(a).ranged.main === "bw");
  check("the melee set is active while its items are drawn", activeSet(a) === "melee");

  a.items.get("sw").system.equipped = false;
  check("a set is active only when every item it names is equipped", activeSet(a) === null);
  a.items.get("sw").system.equipped = true;

  a.flags[MOD].weaponSets.melee.off = "gone";
  check("a slot naming nothing the actor holds reads as empty", weaponSets(a).melee.off === null && activeSet(a) === "melee");
  check("a read writes nothing", a.written.length === 0);

  a.flags[MOD].weaponSets.ranged = { main: "bw", off: "sw", grip: "2h" };
  check("a two-handed main weapon empties the off slot and has no grip", weaponSets(a).ranged.off === null && weaponSets(a).ranged.grip === null);
  a.flags[MOD].weaponSets.melee = { main: "sh", off: "sw" };
  check("a shield is no main-hand weapon, and a main slot naming it reads empty, leaving the off hand to a weapon", weaponSets(a).melee.main === null && weaponSets(a).melee.off === "sw");
  check("no sets saved reads two empty sets", same(weaponSets(world([])), { melee: { main: null, off: null, grip: null }, ranged: { main: null, off: null, grip: null } }));
}

/* ------------------------------- writing the sets: slot rules ------------------------------- */

{
  const dagger = weapon("dg", "Dagger");
  const sword = weapon("sw", "Sword");
  const big = weapon("tw", "Two-Handed Sword");
  const sh = shield("sh");
  const a = world([sword, dagger, big, sh]);
  let r = await setSlot(a, "melee", "main", "sw");
  check("a weapon goes in the main slot and the flag is written", r.ok && a.flags[MOD].weaponSets.melee.main === "sw");
  r = await setSlot(a, "melee", "off", "sh");
  check("a shield goes in the off slot", r.ok && weaponSets(a).melee.off === "sh");
  check("the other set is untouched", weaponSets(a).ranged.main === null);
  r = await setSlot(a, "melee", "main", "sh");
  check("a shield is refused the main slot", !r.ok && r.reason === "notOffered");
  r = await setSlot(a, "melee", "off", "tw");
  check("a weapon that takes both hands is refused the off slot", !r.ok && r.reason === "notOffered");
  r = await setSlot(a, "melee", "off", "sw");
  check("the same item cannot hold both hands", !r.ok && r.reason === "twice");
  r = await setSlot(a, "melee", "off", "missing");
  check("an item the actor does not hold is refused", !r.ok && r.reason === "notHeld");
  r = await setSlot(a, "melee", "grip", "2h");
  check("a grip is refused while the off hand is full", !r.ok && r.reason === "noGrip");
  await setSlot(a, "melee", "off", null);
  r = await setSlot(a, "melee", "grip", "2h");
  check("a versatile main weapon alone takes a grip", r.ok && weaponSets(a).melee.grip === "2h");
  r = await setSlot(a, "melee", "grip", "3h");
  check("a grip that is none is refused", !r.ok && r.reason === "badGrip");
  await setSlot(a, "melee", "off", "dg");
  check("naming an off hand clears the grip", weaponSets(a).melee.grip === null);
  r = await setSlot(a, "melee", "main", "tw");
  check("a main weapon that takes both hands empties the off slot", r.ok && weaponSets(a).melee.main === "tw" && weaponSets(a).melee.off === null);
  r = await setSlot(a, "melee", "off", "dg");
  check("and an off hand beside it is refused", !r.ok && r.reason === "bothHands");
  r = await setSlot(a, "melee", "grip", "1h");
  check("a two-handed weapon has no grip to choose", !r.ok && r.reason === "noGrip");
  r = await setSlot(a, "tertiary", "main", "sw");
  check("a set that is none is refused", !r.ok && r.reason === "unknownSet");
  r = await setSlot(a, "melee", "hand", "sw");
  check("a slot that is none is refused", !r.ok && r.reason === "unknownSlot");
  const before = a.flags[MOD].weaponSets;
  const stranger = world([sword], { owner: false });
  r = await setSlot(stranger, "melee", "main", "sw");
  check("a seat that does not own the actor writes nothing", !r.ok && r.reason === "notOwner" && !stranger.flags[MOD].weaponSets && before === a.flags[MOD].weaponSets);
}

/* ----------------------------------- remembering a set ----------------------------------- */

{
  const sword = weapon("sw", "Sword", { equipped: true, flags: { grip: "2h" } });
  const a = world([sword, shield("sh"), weapon("dg", "Dagger")]);
  let r = await rememberSet(a, "melee");
  check("a versatile weapon alone in the hands is remembered with the grip it is held in", r.ok && same(weaponSets(a).melee, { main: "sw", off: null, grip: "2h" }));
  a.items.get("sh").system.equipped = true;
  r = await rememberSet(a, "ranged");
  check("what is in both hands is remembered, the shield at the off hand and no grip beside it", same(weaponSets(a).ranged, { main: "sw", off: "sh", grip: null }));
  a.items.get("sw").system.equipped = false;
  a.items.get("sh").system.equipped = false;
  await rememberSet(a, "ranged");
  check("empty hands remember an empty set", same(weaponSets(a).ranged, { main: null, off: null, grip: null }));
  check("a seat that does not own the actor remembers nothing", (await rememberSet(world([sword], { owner: false }), "melee")).reason === "notOwner");
}

/* ------------------------------ planning: the gestures, both tables ------------------------------ */

for (const table of TABLES) {
  putTable(table);
  const tag = JSON.stringify(table);

  // Melee to ranged: sword and shield out, a bow in. The bow takes both hands.
  let a = fighter();
  let plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check(`sheathe and draw: the sword is sheathed as the bow is drawn, the shield slung (${tag})`, stepsOf(plan) === "sheatheDraw,readyShield" && ids(plan.outgoing) === "sw,sh" && ids(plan.incoming) === "bw");
  check("each step reads its table cost, and its page", plan.steps[0].cost === costId(table, "sheatheDraw") && plan.steps[1].cost === costId(table, "readyShield") && plan.steps.every((s) => s.cite === "XX p. 7" && !s.waived && !s.unread));
  const expected = [costId(table, "sheatheDraw"), costId(table, "readyShield")];
  check("the total counts the action steps, or reads free", plan.total === (expected.filter((c) => c === "action").length || "free"));
  check("the pair names the weapon out and the weapon in", same(plan.steps[0].items.map((i) => i.id), ["sw", "bw"]));
  check("a shield leaving the hand is slung and a weapon sheathed", plan.outgoing.map((o) => o.how).join() === "sheathe,sling");
  check("the planned hands hold no blocking violation", plan.violations.length === 0 && plan.valid && !plan.empty);

  // Drop and draw: a weapon drops as the weapon from the sheath side is drawn, one step; a shield is still slung.
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("drop and draw: the sword is dropped as the bow is drawn, the shield slung", stepsOf(plan) === "drop,readyShield" && plan.outgoing.map((o) => o.how).join() === "drop,sling");
  check("the drop names the weapon out and the weapon in", same(plan.steps[0].items.map((i) => i.id), ["sw", "bw"]) && ids(plan.incoming) === "bw");
  check("the pair reads the drop's table cost and its page, and no draw is left over", plan.steps[0].cost === costId(table, "drop") && plan.steps[0].cite === "XX p. 7" && !plan.steps.some((s) => s.step === "draw"));
  check("so the total counts the drop and the shield", plan.total === ([costId(table, "drop"), costId(table, "readyShield")].filter((c) => c === "action").length || "free"));

  // More weapons in than out: the pair, then a lone draw nothing printed covers.
  a = world(
    [weapon("s1", "Sword", { equipped: true, flags: { hand: "main" } }), weapon("d1", "Dagger"), weapon("d2", "Hand Axe")],
    { flags: { weaponSets: { ranged: { main: "d1", off: "d2" } } } },
  );
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("one weapon out and two in: one drop carrying a draw, then the second weapon's lone draw", stepsOf(plan) === "drop,draw" && same(plan.steps[0].items.map((i) => i.id), ["s1", "d1"]) && plan.steps[1].items[0].id === "d2");
  check("the lone draw outside a container is blank, so the total is", plan.steps[0].cost === costId(table, "drop") && plan.steps[1].cost === null && plan.steps[1].cite === null && plan.total === null);

  // One incoming weapon in a container: the sheath-side weapon takes the drop, the other keeps its container's access step.
  const bag = pack("pk", "action");
  a.items.push(bag);
  bag.parent = a;
  a.items.get("d1").flags[MOD].containedIn = "pk";
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("the container's weapon is no partner: the drop pairs the sheath-side one and the draw reads the container", stepsOf(plan) === "drop,draw" && same(plan.steps[0].items.map((i) => i.id), ["s1", "d2"]) && plan.steps[1].items[0].id === "d1" && plan.steps[1].container === "Satchel" && plan.steps[1].cost === "action");
  delete a.items.get("d1").flags[MOD].containedIn;
  a.items.get("d2").flags[MOD].containedIn = "pk";
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("and the other way round", stepsOf(plan) === "drop,draw" && same(plan.steps[0].items.map((i) => i.id), ["s1", "d1"]) && plan.steps[1].items[0].id === "d2" && plan.steps[1].container === "Satchel");

  // Two weapons out, one in: the first drop carries the draw, the second drops alone.
  a = world(
    [weapon("s1", "Sword", { equipped: true, flags: { hand: "main" } }), weapon("d1", "Dagger", { equipped: true, flags: { hand: "off" } }), weapon("bw", "Short Bow", { missile: true })],
    { flags: { weaponSets: { ranged: { main: "bw" } } } },
  );
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("two weapons out and one in under dropping: a drop that carries the draw, and a drop with no partner", stepsOf(plan) === "drop,drop" && plan.steps[0].items.length === 2 && plan.steps[1].items.length === 1 && plan.steps.every((s) => s.cost === costId(table, "drop")));
  a = fighter();

  // A draw from a container reads the container's access.
  for (const access of ["action", "free"]) {
    a = fighter();
    const satchel = pack("pk", access);
    a.items.push(satchel);
    satchel.parent = a;
    a.items.get("bw").flags[MOD].containedIn = "pk";
    plan = planSwitch(a, "ranged", GESTURES.dropDraw);
    const draw = plan.steps.find((s) => s.step === "draw");
    check(`a draw from a container costs its access (${access})`, draw.cost === access && draw.container === "Satchel" && !draw.waived);
    check("so the total reads", plan.total === ([costId(table, "drop"), costId(table, "readyShield"), access].filter((c) => c === "action").length || "free"));
    plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
    check("a weapon in a container takes no sheathed partner", stepsOf(plan) === "sheathe,readyShield,draw");
  }
  a = fighter();
  const noAccess = pack("pk", "");
  a.items.push(noAccess);
  noAccess.parent = a;
  a.items.get("bw").flags[MOD].containedIn = "pk";
  check("a container that reads no access leaves the draw blank", planSwitch(a, "ranged", GESTURES.dropDraw).steps.find((s) => s.step === "draw").cost === null);

  // A two-handed incoming weapon: the stored off hand is not read.
  a = fighter();
  a.flags[MOD].weaponSets.ranged = { main: "tw", off: "sh", grip: null };
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("a two-handed incoming weapon: the sword and the shield out, the shield not kept", ids(plan.incoming) === "tw" && plan.outgoing.length === 2 && plan.stays.length === 0 && stepsOf(plan) === "sheatheDraw,readyShield");

  // The shield alone coming in, beside a staying sword.
  a = fighter();
  a.items.get("sh").system.equipped = false;
  plan = planSwitch(a, "melee", GESTURES.sheatheDraw);
  check("a weapon already in hand stays: no step, no write for it, and only the shield is readied", stepsOf(plan) === "readyShield" && ids(plan.stays) === "sw" && ids(plan.incoming) === "sh" && plan.steps[0].cost === costId(table, "readyShield"));

  // A set already in hand is no switch.
  a = fighter();
  plan = planSwitch(a, "melee", GESTURES.dropDraw);
  check("the set already in hand plans no step, free", plan.steps.length === 0 && plan.total === "free" && plan.outgoing.length === 0 && plan.incoming.length === 0);

  // The pair counts one action however many weapons: two out, one in.
  a = world(
    [weapon("s1", "Sword", { equipped: true, flags: { hand: "main" } }), weapon("d1", "Dagger", { equipped: true, flags: { hand: "off" } }), weapon("bw", "Short Bow", { missile: true })],
    { flags: { weaponSets: { ranged: { main: "bw" } } } },
  );
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("two weapons out and one in: one pair, one lone sheathe the page prints no cost for", stepsOf(plan) === "sheatheDraw,sheathe" && plan.steps[1].cost === null && plan.total === null);
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("under dropping the same two out and one in is a drop carrying the draw and a drop alone", stepsOf(plan) === "drop,drop" && plan.steps[0].items.length === 2);
}
clearTable();

// A Judge's override may carry the sheathe step, and it reads like any other.
putTable({ sheatheDraw: "free", sheathe: "action", drop: "free", pickUp: "free", readyShield: "free" }, PRIORITY.OVERRIDE);
{
  const a = world(
    [weapon("s1", "Sword", { equipped: true }), weapon("d1", "Dagger", { equipped: true, flags: { hand: "off" } }), weapon("bw", "Short Bow", { missile: true })],
    { flags: { weaponSets: { ranged: { main: "bw" } } } },
  );
  const plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("an override's sheathe cost is read, so the total counts it", plan.steps[1].cost === "action" && plan.total === 1 && plan.steps[0].judge === true && plan.steps[0].cite === null);
}
clearTable();

/* ----------------------------------- nothing imported ----------------------------------- */

{
  const a = fighter();
  const plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("nothing imported: every table step is blank, with the shipped page reference", plan.steps.every((s) => s.cost === null && s.cite === "ACKS-EQUIPMENT.weaponSwitch.cite") && plan.total === null);
  check("and the plan still proves its end state", plan.violations.length === 0 && ids(plan.incoming) === "bw");
  const drop = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("so a drop and draw is blank throughout", drop.steps.length === 2 && drop.steps.every((s) => s.cost === null) && drop.total === null);
}

/* ------------------------------ waivers, and the entitled whose row was never read ------------------------------ */

const FSS = "def.prof.fightingStyleSpecialization";
const row = (waives, over = {}) => ({ type: "modifier", target: "swapWaiver", waives, waived: true, ...over });
for (const table of TABLES) {
  putTable(table);
  const tag = JSON.stringify(table);

  let a = fighter([abilityItem("fx", FSS, [row("weapon"), row("shield")])]);
  let plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check(`a waiver that was read frees the steps it covers, and names the ability and its page (${tag})`, plan.steps.every((s) => s.cost === "free") && plan.total === "free" && plan.steps.every((s) => s.waivedBy[0]?.cite === "XX 5"));
  check("a step is waived only where the table cost was not already free", plan.steps.every((s) => s.waived === (costId(table, s.step) !== "free")) && plan.steps.every((s) => s.tableCost === costId(table, s.step)));
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("a drop that carries its draw is outside the waiver, and the shield it covers is free", stepsOf(plan) === "drop,readyShield" && plan.steps[0].cost === costId(table, "drop") && !plan.steps[0].waived && plan.steps[0].waivedBy.length === 0 && plan.steps[1].cost === "free");
  // A lone draw it covers, beside the drop that carries its partner's.
  const spare = fighter([abilityItem("fx", FSS, [row("weapon"), row("shield")]), weapon("dg", "Dagger"), weapon("ax", "Hand Axe")]);
  spare.flags[MOD].weaponSets.ranged = { main: "dg", off: "ax" };
  plan = planSwitch(spare, "ranged", GESTURES.dropDraw);
  check("a lone draw it covers is free", stepsOf(plan) === "drop,readyShield,draw" && plan.steps[0].cost === costId(table, "drop") && plan.steps[2].cost === "free" && plan.steps[2].waived);

  a = fighter([abilityItem("fx", FSS, [row("shield")])]);
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("a waiver of one kind leaves the other's steps at their cost, and the unread kind blank", plan.steps[0].cost === null && plan.steps[0].unread === true && plan.steps[0].cite === "ACKS-EQUIPMENT.weaponSwitch.waiverCite" && plan.steps[1].cost === "free");

  // Entitled, nothing read: the covered steps are blank, never the unwaived cost.
  a = fighter([abilityItem("fx", FSS, [])]);
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("entitled and unread: the steps the waiver would cover are blank, not the table's cost", plan.steps.every((s) => s.cost === null && s.unread && s.tableCost === costId(table, s.step)) && plan.total === null);
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("a drop, which no waiver covers, still reads its cost", plan.steps[0].step === "drop" && plan.steps[0].cost === costId(table, "drop") && !plan.steps[0].unread);
  check("and the shield it does cover is blank", plan.steps[1].step === "readyShield" && plan.steps[1].cost === null && plan.steps[1].unread);

  // Entitlement is the stamp, never the name.
  const namesake = abilityItem("fy", "invented.other", []);
  namesake.name = "Fighting Style Specialization";
  a = fighter([namesake]);
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("an ability that carries the name and not the stamp entitles nothing", plan.steps.every((s) => !s.unread && s.cost === costId(table, s.step)));

  // A row present but not read as waived is unread, like a missing row: the covered steps are blank.
  a = fighter([abilityItem("fx", FSS, [row("weapon", { waived: undefined }), row("shield", { waived: false })])]);
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("a row present and not read as waived blanks the steps it would cover", plan.steps.every((s) => s.cost === null && s.unread && !s.waived && s.tableCost === costId(table, s.step)) && plan.total === null);
  a = fighter([abilityItem("fx", FSS, [row("weapon", { waived: "true" }), row("shield", { waived: true, condition: "invented text" })])]);
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("a row that is not strictly true, or sits under a condition, is unread as well", plan.steps.every((s) => s.cost === null && s.unread));
  a = fighter([abilityItem("fx", FSS, [row("weapon", { waived: false }), row("shield")])]);
  plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("each kind is read on its own: the shield's read row frees its step while the weapon's unread row blanks its pair", plan.steps[0].cost === null && plan.steps[0].unread && plan.steps[1].cost === "free" && plan.steps[1].waivedBy.length === 1);

  // A waiver does not reach a draw from a container.
  a = fighter([abilityItem("fx", FSS, [row("weapon"), row("shield")])]);
  const satchel = pack("pk", "action");
  a.items.push(satchel);
  satchel.parent = a;
  a.items.get("bw").flags[MOD].containedIn = "pk";
  plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  check("a draw from a container stays at the container's cost under a waiver", plan.steps.find((s) => s.step === "draw").cost === "action" && !plan.steps.find((s) => s.step === "draw").waived);
}
clearTable();

/* -------------------------------- stacks, and what is away -------------------------------- */

const javelin = (id, quantity, over = {}) => weapon(id, "Javelin", { quantity, ...over });
putTable(COSTS);
{
  // A stack row in a set: drawn like any weapon.
  const a = world([weapon("sw", "Sword", { equipped: true, flags: { hand: "main" } }), javelin("jv", 3)], { flags: { weaponSets: { ranged: { main: "jv" } } } });
  const plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("a stack row is planned as any weapon: drawn into the hand its slot names", ids(plan.incoming) === "jv" && plan.incoming[0].hand === "main" && stepsOf(plan) === "sheatheDraw");
  const done = await switchWeaponSet(a, "ranged", GESTURES.sheatheDraw);
  check("the switch writes the row once, with the hand, for the stack's own hooks to divide", done.done && a.written.length === 2 && a.written[1].length === 1 && a.written[1][0]._id === "jv" && a.written[1][0]["system.equipped"] === true && a.written[1][0]["flags.acks-extras.hand"] === "main");
}
{
  // A stack row away, with a resting twin: the twin is drawn and the slot rebound.
  const a = world(
    [weapon("sw", "Sword", { equipped: true, flags: { hand: "main" } }), javelin("away", 1, { flags: { thrownAway: true } }), javelin("rest", 2)],
    { flags: { weaponSets: { ranged: { main: "away" } } } },
  );
  const plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("an away stack row with a resting twin draws the twin and rebinds the slot, with no pick-up", ids(plan.incoming) === "rest" && same(plan.rebinds, [{ slot: "main", from: "away", to: "rest" }]) && stepsOf(plan) === "sheatheDraw");
  const done = await switchWeaponSet(a, "ranged", GESTURES.sheatheDraw);
  check("the switch writes the twin and rebinds the actor's flag", done.done && a.written[1][0]._id === "rest" && a.flags[MOD].weaponSets.ranged.main === "rest" && !("thrownAway" in (a.written[1][0])));
  check("the away row is left where it was", a.items.get("away").flags[MOD].thrownAway === true && !a.items.get("away").system.equipped);
}
{
  // An away row with no twin is picked up.
  const a = world(
    [weapon("sw", "Sword", { equipped: true, flags: { hand: "main" } }), weapon("axe", "Hand Axe", { flags: { thrownAway: true } })],
    { flags: { weaponSets: { ranged: { main: "axe" } } } },
  );
  const plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("an away item with no twin comes by a pick-up, which takes no sheathed partner", stepsOf(plan) === "sheathe,pickUp" && plan.steps[1].cost === "action" && plan.steps[1].cite === "XX p. 7" && plan.incoming[0].away);
  check("a pick-up is outside the waiver", plan.steps[1].waivedBy.length === 0 && !plan.steps[1].waived);
}

// Drop and draw, then back: the dropped weapon is picked up on the way.
{
  const a = world(
    [weapon("sw", "Sword", { equipped: true, flags: { hand: "main" } }), shield("sh", { equipped: true }), weapon("bw", "Short Bow", { missile: true })],
    { flags: { weaponSets: { melee: { main: "sw", off: "sh" }, ranged: { main: "bw" } } } },
  );
  const out = await switchWeaponSet(a, "ranged", GESTURES.dropDraw);
  const sw = a.items.get("sw");
  const sh = a.items.get("sh");
  check("the switch is two batches, the outgoing first", out.done && a.written.length === 2 && ids(a.written[0].map((c) => ({ id: c._id }))) === "sw,sh" && a.written[1][0]._id === "bw");
  check("a dropped weapon is unequipped, its hand cleared and marked dropped", sw.system.equipped === false && sw.flags[MOD].thrownAway === DROPPED && !("hand" in sw.flags[MOD]));
  check("a shield leaving the hand is unequipped and never marked away", sh.system.equipped === false && !("thrownAway" in sh.flags[MOD]) && !a.written[0][1]["flags.acks-extras.thrownAway"]);
  check("the bow is equipped", a.items.get("bw").system.equipped === true && activeSet(a) === "ranged");
  check("the set it returns is the plan carried out", out.plan.key === "ranged" && out.plan.steps.length === 2 && stepsOf(out.plan) === "drop,readyShield" && out.warnings.length === 0);

  const back = await switchWeaponSet(a, "melee", GESTURES.sheatheDraw);
  check("back to the set: the dropped sword is picked up, the bow sheathed, the shield readied", back.done && stepsOf(back.plan) === "sheathe,pickUp,readyShield");
  check("the picked-up sword is equipped, its drop mark cleared, in the hand its slot names", sw.system.equipped === true && !("thrownAway" in sw.flags[MOD]) && sw.flags[MOD].hand === "main" && sh.system.equipped === true && activeSet(a) === "melee");
  check("the bow is carried again", a.items.get("bw").system.equipped === false);

  // The standalone pick-up shares the macro's path.
  const dropped = weapon("ax", "Hand Axe", { flags: { thrownAway: DROPPED } });
  const b = world([dropped, weapon("ax2", "Dagger", { flags: { thrownAway: true } })]);
  check("pickUp clears the mark and answers true", (await pickUp(b, dropped)) === true && !("thrownAway" in dropped.flags[MOD]));
  check("an item that is not away is no pick-up", (await pickUp(b, b.items.get("ax"))) === false);
  check("a seat that does not own the actor picks nothing up", (await pickUp(world([weapon("z", "Dagger", { flags: { thrownAway: true } })], { owner: false }), { id: "z", parent: { id: "actor1" } })) === false);
  const names = await recoverThrown(b);
  check("the Recover Thrown Weapons path takes the dropped and the thrown alike", same(names, ["Dagger"]) && !("thrownAway" in b.items.get("ax2").flags[MOD]));
}

// A dangling id is an empty slot in a plan too.
{
  const a = fighter();
  a.flags[MOD].weaponSets.melee.off = "gone";
  const plan = planSwitch(a, "melee", GESTURES.sheatheDraw);
  check("a slot whose item is gone is left out of the plan: the shield, no longer the set's, is slung", ids(plan.outgoing) === "sh" && stepsOf(plan) === "readyShield" && plan.incoming.length === 0);
  const none = planSwitch(world([weapon("sw", "Sword")], { flags: { weaponSets: { melee: { main: "gone" } } } }), "melee", GESTURES.sheatheDraw);
  check("a set naming nothing is empty and plans nothing", none.empty && none.steps.length === 0);
}

/* -------------------------------- the refusals, and the gate -------------------------------- */

{
  // A blocking violation always refuses, a Judge included.
  const a = fighter([suit("a1", "Plate", { equipped: true }), suit("a2", "Chain", { equipped: true })]);
  globalThis.game.user = { isGM: true };
  const plan = planSwitch(a, "ranged", GESTURES.sheatheDraw);
  check("a blocking violation in the planned hands is in the plan", plan.violations.length === 1 && plan.violations[0].type === "multipleArmor");
  const r = await switchWeaponSet(a, "ranged", GESTURES.sheatheDraw);
  check("it refuses a Judge too, writes nothing and says why", !r.done && r.refusal.kind === "violation" && r.refusal.messages.length === 1 && a.written.length === 0);
  globalThis.game.user = { isGM: false };

  // A hand held by something no item stands for overflows.
  const b = fighter();
  globalThis.acksExtras.formation = { handsOccupied: () => ({ mapping: 2 }), kitInHand: () => [] };
  const over = planSwitch(b, "ranged", GESTURES.sheatheDraw);
  delete globalThis.acksExtras.formation;
  check("a hand overflow is a blocking violation of the plan", over.violations.some((v) => v.type === "handOverflow"));
}
{
  // Refusals by seat, by set and by state.
  const a = fighter();
  check("a seat that does not own the actor is refused", (await switchWeaponSet(world([], { owner: false }), "melee", GESTURES.dropDraw)).refusal.kind === "notOwner");
  check("a set that is none is refused", (await switchWeaponSet(a, "tertiary", GESTURES.dropDraw)).refusal.kind === "unknown");
  check("a gesture that is none is refused", (await switchWeaponSet(a, "ranged", "kick")).refusal.kind === "unknown");
  check("an empty set is refused", (await switchWeaponSet(world([weapon("sw", "Sword", { equipped: true })]), "melee", GESTURES.dropDraw)).refusal.kind === "empty");
  check("a refusal writes nothing", a.written.length === 0);

  // The in-flight guard: a second gesture while one is under way waits for none.
  const slow = fighter();
  const first = slow.updateEmbeddedDocuments;
  let release;
  let held = false;
  slow.updateEmbeddedDocuments = async (...args) => {
    if (!held) {
      held = true;
      await new Promise((resolve) => (release = resolve));
    }
    return first(...args);
  };
  const one = switchWeaponSet(slow, "ranged", GESTURES.sheatheDraw);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const two = await switchWeaponSet(slow, "melee", GESTURES.sheatheDraw);
  check("a second switch on an actor mid-switch is refused as busy", two.refusal.kind === "busy");
  release();
  const settled = await one;
  check("and the first finishes, after which the actor is free again", settled.done && (await switchWeaponSet(slow, "ranged", GESTURES.sheatheDraw)).done);
}

// The movement gate: a player is blocked only for a step that costs an action; a Judge is warned.
for (const table of TABLES) {
  putTable(table);
  const tag = JSON.stringify(table);
  const cost = (step) => costId(table, step);
  const paralysed = ["cowering"];

  // Drop and draw: the drop's cost and the shield's decide; the drop carries the bow's draw.
  const a = fighter([], { statuses: paralysed });
  const plan = planSwitch(a, "ranged", GESTURES.dropDraw);
  const anAction = plan.steps.some((s) => s.cost === "action");
  globalThis.game.user = { isGM: false };
  let r = await switchWeaponSet(a, "ranged", GESTURES.dropDraw);
  check(`a player under a condition that forbids moving is refused only where a step reads action (${tag})`, anAction === (r.refusal?.kind === "condition") && r.done === !anAction);
  check("the refusal names the conditions", !anAction || same(r.refusal.conditions, ["cowering"]));
  globalThis.game.user = { isGM: true };
  r = await switchWeaponSet(fighter([], { statuses: paralysed }), "ranged", GESTURES.dropDraw);
  check("a Judge is let through, with the warning where a step reads action", r.done && (anAction ? same(r.warnings, [{ kind: "condition", conditions: ["cowering"] }]) : r.warnings.length === 0));
  globalThis.game.user = { isGM: false };
}
clearTable();
{
  const gate = (steps, conditions, isGM) => movementGate({ steps: steps.map((cost) => ({ cost })) }, conditions, { isGM });
  check("the gate: no condition, nothing refused", !gate(["action"], [], false).refused && gate(["action"], [], false).warning === null);
  check("a player with an action step and a condition is refused", gate(["free", "action"], ["x"], false).refused);
  check("a Judge is warned, not refused", !gate(["free", "action"], ["x"], true).refused && gate(["free", "action"], ["x"], true).warning.kind === "condition");
  check("free steps and blank steps block nobody", !gate(["free", "free"], ["x"], false).refused && !gate(["free", null], ["x"], false).refused && gate(["free", null], ["x"], false).warning === null);
}
{
  // A seat that has nothing to do under a condition still switches.
  putTable({ sheatheDraw: "free", drop: "free", pickUp: "free", readyShield: "free" });
  const a = fighter([abilityItem("fx", FSS, [row("weapon"), row("shield")])], { statuses: ["cowering"] });
  globalThis.game.user = { isGM: false };
  const r = await switchWeaponSet(a, "ranged", GESTURES.sheatheDraw);
  check("a player under the condition switches when every step is free", r.done && r.warnings.length === 0 && r.plan.total === "free");
  clearTable();
}

/* ------------------------------------ writes, hands and grips ------------------------------------ */

{
  putTable(COSTS);
  const a = world(
    [weapon("bw", "Short Bow", { missile: true, equipped: true, flags: { hand: "main" } }), weapon("sw", "Sword"), weapon("dg", "Dagger"), shield("sh")],
    { flags: { weaponSets: { melee: { main: "sw", off: null, grip: "2h" }, ranged: { main: "bw" } } } },
  );
  const r = await switchWeaponSet(a, "melee", GESTURES.sheatheDraw);
  const incoming = a.written[1][0];
  check("a versatile main weapon alone has its grip written to the item", r.done && incoming["flags.acks-extras.grip"] === "2h" && incoming["flags.acks-extras.hand"] === "main");
  check("the outgoing weapon has its hand unset in the same write that unequips it", a.written[0][0]._id === "bw" && a.written[0][0]["system.equipped"] === false && a.written[0][0]["flags.acks-extras.hand"] instanceof ForcedDeletion);

  const b = world(
    [weapon("sw", "Sword", { equipped: true }), weapon("dg", "Dagger"), shield("sh", { equipped: true })],
    { flags: { weaponSets: { melee: { main: "sw", off: "dg" }, ranged: { main: "sw", off: "sh" } } } },
  );
  const sw = b.items.get("sw");
  const done = await switchWeaponSet(b, "melee", GESTURES.sheatheDraw);
  check("a weapon staying in the hand its slot names is not written; the off weapon is drawn into the off hand", done.done && b.written.length === 2 && b.written[1].length === 1 && b.written[1][0]["flags.acks-extras.hand"] === "off" && sw.flags[MOD].hand === undefined);
  check("the shield is slung, never marked away", b.items.get("sh").system.equipped === false && !("thrownAway" in b.items.get("sh").flags[MOD]));

  const c = world([weapon("sw", "Sword", { equipped: true })], { flags: { weaponSets: { melee: { main: "sw" } } } });
  const same1 = await switchWeaponSet(c, "melee", GESTURES.dropDraw);
  check("switching to the set already in hand writes nothing", same1.done && c.written.length === 0 && same1.plan.total === "free");
  clearTable();
}

/* ------------------------------------------- the api ------------------------------------------- */

{
  const api = buildApi();
  check("the equipment api carries the sets, the switch and the pick-up", ["weaponSets", "activeSet", "rememberSet", "setSlot", "planSwitch", "switchWeaponSet", "pickUp", "recoverThrown"].every((k) => typeof api[k] === "function"));
  check("and the two keys and the two gestures", same(api.WEAPON_SET_KEYS, ["melee", "ranged"]) && same(Object.keys(api.WEAPON_SET_GESTURES), ["sheatheDraw", "dropDraw"]));
  delete globalThis.acksExtras.equipment;
}

console.log(`test-weapon-sets: ${pass} checks passed.`);

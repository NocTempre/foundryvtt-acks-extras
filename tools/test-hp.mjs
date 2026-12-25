/**
 * The group hit-point tool: the arithmetic that previews core's write
 * (scripts/lib/hp-logic.mjs), whose hit points it may touch, an unlinked
 * token's own hit points and statuses, and how each target is written
 * (scripts/lib/hp.mjs) — through core's `applyDamage`, as a plain update, or
 * into a party token's stash through the party roster.
 */
import assert from "node:assert/strict";
import {
  HP_MODE,
  HP_REASON,
  hpEligibility,
  keepsOwnHitPoints,
  ownHitPointsPatch,
  planHpChange,
  amountAfter,
  combatantDown,
  outOfFight,
  recreatedHitPointsPatch,
  roundHalfEven,
  tokenHasStatus,
  tokenHitPoints,
} from "../scripts/lib/hp-logic.mjs";
import { GROUP_TYPE, KEEP_HIT_POINTS_OPTION, TEMPLATE_TYPE } from "../scripts/lib/constants.mjs";
import * as services from "../scripts/lib/services.mjs";
import {
  adjustHp,
  installRecreatedHitPoints,
  isFlatAmount,
  multiplierLabel,
  resolveTargets,
  restoreHp,
} from "../scripts/lib/hp.mjs";

let n = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

/** Core's `AcksActor#applyDamage` handed a whole amount, as `hp.mjs` hands it, as the oracle. */
function coreApplyDamage(hp, amount, multiplier) {
  const applied = roundHalfEven(amount * multiplier);
  return Math.min(Math.max(hp.value - applied, -99), hp.max);
}

t("damage and healing land where core's applyDamage lands, across values, amounts and multipliers", () => {
  for (const value of [-120, -99, -5, 0, 1, 4, 10, 12]) {
    for (const amount of [0, 1, 3, 7, 25, 200]) {
      for (const multiplier of [0, 0.5, 1, 2, 1.5]) {
        const hp = { value, max: 10 };
        const dmg = planHpChange(hp, { mode: HP_MODE.damage, amount, multiplier });
        assert.equal(dmg.after, coreApplyDamage(hp, amount, multiplier), `damage ${amount}×${multiplier} from ${value}`);
        const heal = planHpChange(hp, { mode: HP_MODE.heal, amount, multiplier });
        assert.equal(heal.after, coreApplyDamage(hp, -amount, multiplier), `heal ${amount}×${multiplier} from ${value}`);
      }
    }
  }
});

t("half damage and half healing round to the nearest whole, a half to the even one (RR 10)", () => {
  assert.equal(planHpChange({ value: 10, max: 10 }, { amount: 7, multiplier: 0.5 }).after, 6);
  assert.equal(planHpChange({ value: 10, max: 10 }, { amount: 5, multiplier: 0.5 }).after, 8);
  assert.equal(planHpChange({ value: 1, max: 10 }, { mode: HP_MODE.heal, amount: 7, multiplier: 0.5 }).after, 5);
});

t("a set is held between core's floor and the maximum, and ignores the multiplier", () => {
  const hp = { value: 4, max: 10 };
  assert.equal(planHpChange(hp, { mode: HP_MODE.set, amount: 7, multiplier: 0 }).after, 7);
  assert.equal(planHpChange(hp, { mode: HP_MODE.set, amount: 30 }).after, 10);
  assert.equal(planHpChange(hp, { mode: HP_MODE.set, amount: -300 }).after, -99);
  assert.equal(planHpChange(hp, { mode: HP_MODE.set, amount: 30 }).clamped, true);
});

t("stop at 0 holds damage at 0 and never raises a value already below it", () => {
  assert.equal(planHpChange({ value: 5, max: 10 }, { amount: 8, floorAtZero: true }).after, 0);
  assert.equal(planHpChange({ value: 5, max: 10 }, { amount: 3, floorAtZero: true }).after, 2);
  assert.equal(planHpChange({ value: -2, max: 10 }, { amount: 3, floorAtZero: true }).after, -2);
  // Only damage is held: healing and a set are untouched by it.
  assert.equal(planHpChange({ value: -2, max: 10 }, { mode: HP_MODE.set, amount: -6, floorAtZero: true }).after, -6);
});

t("a plan says when it crosses 0 in either direction", () => {
  const down = planHpChange({ value: 3, max: 10 }, { amount: 3 });
  assert.deepEqual([down.crossedDown, down.crossedUp, down.delta], [true, false, -3]);
  const up = planHpChange({ value: 0, max: 10 }, { mode: HP_MODE.heal, amount: 2 });
  assert.deepEqual([up.crossedDown, up.crossedUp, up.delta], [false, true, 2]);
  const neither = planHpChange({ value: -1, max: 10 }, { amount: 2 });
  assert.deepEqual([neither.crossedDown, neither.crossedUp], [false, false]);
});

t("a plan needs numbers: no hit points or an unreadable amount plans nothing", () => {
  assert.equal(planHpChange(null, { amount: 3 }), null);
  assert.equal(planHpChange({ value: 3 }, { amount: 3 }), null);
  assert.equal(planHpChange({ value: 3, max: 5 }, { amount: "d6" }), null);
  assert.equal(planHpChange({ value: 3, max: 5 }, { amount: 2, multiplier: "x" }), null);
});

t("a stack, a template, a vehicle and anything without hit points are left out with their reason", () => {
  const hp = { value: 4, max: 8 };
  assert.equal(hpEligibility({ type: "character", system: { hp } }), null);
  assert.equal(hpEligibility({ type: "monster", system: { hp } }), null);
  assert.equal(hpEligibility(null), HP_REASON.missing);
  assert.equal(hpEligibility({ type: GROUP_TYPE, system: { hp } }), HP_REASON.stack);
  assert.equal(hpEligibility({ type: TEMPLATE_TYPE, system: { hp } }), HP_REASON.template);
  assert.equal(hpEligibility({ type: "acks-extras.vehicle", system: {} }), HP_REASON.vehicle);
  assert.equal(hpEligibility({ type: "acks-extras.party", system: {} }), HP_REASON.noHp);
});

t("an unlinked token's own hit points: a live token's actor, else the stash's delta, else the base", () => {
  const base = { system: { hp: { value: 10, max: 10 } } };
  // Stashed data, as `tokenDoc.toObject()` leaves it.
  assert.deepEqual(tokenHitPoints({ actorLink: false, delta: { system: { hp: { value: 0 } } } }, base), { value: 0, max: 10 });
  assert.deepEqual(tokenHitPoints({ actorLink: false, delta: { system: { hp: { value: 3, max: 6 } } } }, base), { value: 3, max: 6 });
  assert.deepEqual(tokenHitPoints({ actorLink: false, delta: { system: {} } }, base), { value: 10, max: 10 });
  // A live token answers through its synthetic actor.
  assert.deepEqual(tokenHitPoints({ actorLink: false, actor: { system: { hp: { value: 2, max: 9 } } } }, base), { value: 2, max: 9 });
  // A linked token is the base actor, whatever its delta says.
  assert.deepEqual(tokenHitPoints({ actorLink: true, delta: { system: { hp: { value: 0 } } } }, base), { value: 10, max: 10 });
  assert.deepEqual(tokenHitPoints(null, base), { value: 10, max: 10 });
  assert.equal(tokenHitPoints({ actorLink: false, delta: {} }, null), null);
  // A token that matches its actor keeps no delta at all.
  assert.deepEqual(tokenHitPoints({ actorLink: false, delta: null }, base), { value: 10, max: 10 });
});

t("a token re-created from data is patched back to that data's own hit points", () => {
  const base = { system: { hp: { value: 10, max: 10 } } };
  assert.deepEqual(ownHitPointsPatch({ actorLink: false, delta: { system: { hp: { value: 2 } } } }, base), { system: { hp: { value: 2, max: 10 } } });
  // No delta: the base actor's, so a roll on creation cannot stand.
  assert.deepEqual(ownHitPointsPatch({ actorLink: false, delta: null }, base), { system: { hp: { value: 10, max: 10 } } });
  assert.deepEqual(ownHitPointsPatch({ actorLink: false, delta: { system: { hp: { value: 4 } } } }, null), { system: { hp: { value: 4 } } });
  assert.equal(ownHitPointsPatch({ actorLink: true, delta: { system: { hp: { value: 2 } } } }, base), null);
  assert.equal(ownHitPointsPatch({ actorLink: false, delta: null }, null), null);
  assert.equal(ownHitPointsPatch(null, base), null);
});

t("a token core re-creates under its own id gets back the hit points its data carried", () => {
  const base = { system: { hp: { value: 9, max: 9 } } };
  const rolled = { system: { hp: { value: 5, max: 5 } } };
  // A teleport, a cut and paste between scenes and an undone deletion each create with keepId.
  const moved = { actorLink: false, delta: { system: { hp: { value: 0, max: 13 } } } };
  assert.deepEqual(recreatedHitPointsPatch(moved, { keepId: true }, rolled, base), { system: { hp: { value: 0, max: 13 } } });
  // A roll that lands on the carried value still replaced the maximum.
  const wounded = { actorLink: false, delta: { system: { hp: { value: 5, max: 13 } } } };
  assert.deepEqual(recreatedHitPointsPatch(wounded, { keepId: true }, rolled, base), { system: { hp: { value: 5, max: 13 } } });
  // A delta keeps only what differs from the actor, so a maximum it shares is the actor's.
  const sparse = { actorLink: false, delta: { system: { hp: { value: 2 } } } };
  const hireling = { system: { hp: { value: 6, max: 6 } } };
  assert.deepEqual(recreatedHitPointsPatch(sparse, { keepId: true }, rolled, hireling), { system: { hp: { value: 2, max: 6 } } });
  // A token that matched its actor shows the actor's again.
  assert.deepEqual(recreatedHitPointsPatch({ actorLink: false, delta: null }, { keepId: true }, rolled, base), {
    system: { hp: { value: 9, max: 9 } },
  });
});

t("a new token, a copy, a linked token and one nothing rolled over keep what the create made", () => {
  const base = { system: { hp: { value: 9, max: 9 } } };
  const rolled = { system: { hp: { value: 5, max: 5 } } };
  const moved = { actorLink: false, delta: { system: { hp: { value: 0, max: 13 } } } };
  // A placement and a pasted copy are new creatures: no keepId, and the roll stands.
  assert.equal(recreatedHitPointsPatch(moved, { action: "create" }, rolled, base), null);
  assert.equal(recreatedHitPointsPatch(moved, undefined, rolled, base), null);
  assert.equal(recreatedHitPointsPatch({ ...moved, actorLink: true }, { keepId: true }, rolled, base), null);
  // Nothing wrote over the data's: a token whose hit points were its actor's gains no copy of them.
  assert.equal(recreatedHitPointsPatch(moved, { keepId: true }, { system: { hp: { value: 0, max: 13 } } }, base), null);
  assert.equal(recreatedHitPointsPatch({ actorLink: false, delta: null }, { keepId: true }, null, base), null);
  assert.equal(recreatedHitPointsPatch({ actorLink: false, delta: { system: {} } }, { keepId: true }, { system: {} }, base), null);
  assert.equal(recreatedHitPointsPatch(null, { keepId: true }, rolled, base), null);
});

t("a token made for a creature its caller already holds gets back the hit points its data carried", () => {
  const base = { system: { hp: { value: 9, max: 9 } } };
  const rolled = { system: { hp: { value: 5, max: 5 } } };
  const keep = { [KEEP_HIT_POINTS_OPTION]: true };
  // A group body's record, wounded before it was recalled.
  const record = { actorLink: false, delta: { system: { hp: { value: 1, max: 12 } } } };
  assert.deepEqual(recreatedHitPointsPatch(record, keep, rolled, base), { system: { hp: { value: 1, max: 12 } } });
  assert.equal(recreatedHitPointsPatch(record, { [KEEP_HIT_POINTS_OPTION]: false }, rolled, base), null);
  assert.equal(recreatedHitPointsPatch(record, keep, { system: { hp: { value: 1, max: 12 } } }, base), null);
  assert.equal(keepsOwnHitPoints({ keepId: true }), true);
  assert.equal(keepsOwnHitPoints(keep), true);
  assert.equal(keepsOwnHitPoints({ keepId: false, [KEEP_HIT_POINTS_OPTION]: false }), false);
  assert.equal(keepsOwnHitPoints({ action: "create" }), false);
  assert.equal(keepsOwnHitPoints(undefined), false);
});

t("the preCreateToken hook writes a re-created token's hit points over the system's roll", () => {
  const listeners = [];
  globalThis.Hooks = { on: (name, fn) => listeners.push([name, fn]) };
  world(actor({ id: "m1", name: "Soldier", hp: { value: 9, max: 9 }, type: "monster" }));
  installRecreatedHitPoints();
  let reads = 0;
  let writes = 0;
  /** Run the hook on a pending token as `_preCreate` leaves it: its delta holds `pending`, by default a roll. */
  const create = (data, options, pending = { value: 5, max: 5 }) => {
    const delta = {
      _source: { system: { hp: { ...pending } } },
      updateSource(patch) {
        writes++;
        Object.assign(this._source.system.hp, patch.system.hp);
      },
    };
    const tokenDoc = {
      _source: { delta: null },
      get delta() {
        reads++;
        return delta;
      },
    };
    for (const [name, fn] of listeners) if (name === "preCreateToken") fn(tokenDoc, data, options, "u1");
    return delta._source.system.hp;
  };
  const data = { actorId: "m1", actorLink: false, delta: { system: { hp: { value: 0, max: 13 } } } };
  // The options of the teleport's create, as core 14.369 passes them inside its batch.
  assert.deepEqual(create(data, { action: "create", documentName: "Token", dryRun: true, keepId: true }), { value: 0, max: 13 });
  // A group body deployed from its record.
  assert.deepEqual(create(data, { action: "create", documentName: "Token", [KEEP_HIT_POINTS_OPTION]: true }), { value: 0, max: 13 });
  // Nothing rolled over it: no write.
  writes = 0;
  assert.deepEqual(create(data, { keepId: true }, { value: 0, max: 13 }), { value: 0, max: 13 });
  assert.equal(writes, 0);
  // A new token keeps its roll, and its delta is never read: reading one builds it.
  reads = 0;
  assert.deepEqual(create(data, { action: "create", documentName: "Token" }), { value: 5, max: 5 });
  assert.equal(reads, 0);
  delete globalThis.Hooks;
});

t("an unlinked token's statuses lay its delta's effects over the base actor's by id", () => {
  const base = {
    statuses: new Set(["dead"]),
    effects: [{ id: "e1", statuses: new Set(["dead"]), disabled: false }],
  };
  const stash = (effects) => ({ actorLink: false, delta: { effects } });
  assert.equal(tokenHasStatus(stash([]), base, "dead"), true);
  // The delta's copy of the same effect, disabled, is what the token has.
  assert.equal(tokenHasStatus(stash([{ _id: "e1", statuses: ["dead"], disabled: true }]), base, "dead"), false);
  assert.equal(tokenHasStatus(stash([{ _id: "e2", statuses: ["dead"] }]), { effects: [] }, "dead"), true);
  assert.equal(tokenHasStatus(stash([{ _id: "e2", statuses: ["prone"] }]), { effects: [] }, "dead"), false);
  assert.equal(tokenHasStatus({ actorLink: false, actor: { statuses: new Set() } }, base, "dead"), false);
  assert.equal(tokenHasStatus({ actorLink: true }, base, "dead"), true);
});

t("an amount is flat only as a whole number; a multiplier prints nothing at ×1", () => {
  assert.equal(isFlatAmount("7"), true);
  assert.equal(isFlatAmount(" -3 "), true);
  assert.equal(isFlatAmount("2d6"), false);
  assert.equal(isFlatAmount("1.5"), false);
  assert.equal(multiplierLabel(1), "");
  assert.equal(multiplierLabel(0.5), "×½");
  assert.equal(multiplierLabel(2), "×2");
  assert.equal(multiplierLabel(0), "×0");
});

/* --- The writes, over mock documents --- */

const writes = [];

/** A world actor or a token's synthetic actor with core's two write paths. */
function actor({ id, name, hp, type = "character", token = null }) {
  const doc = {
    id,
    name,
    type,
    img: "",
    uuid: token ? `Scene.s1.Token.${token}.Actor.${id}` : `Actor.${id}`,
    isToken: Boolean(token),
    system: { hp: { ...hp } },
    async applyDamage(amount, multiplier) {
      writes.push(["applyDamage", doc.uuid, amount, multiplier]);
      doc.system.hp.value = coreApplyDamage(doc.system.hp, amount, multiplier);
    },
    async update(changes) {
      writes.push(["update", doc.uuid, changes]);
      doc.system.hp.value = changes["system.hp.value"];
    },
  };
  return doc;
}

function world(...actors) {
  const map = new Map(actors.map((a) => [a.id, a]));
  globalThis.game = { actors: map, user: { isGM: true } };
}

t("linked tokens of one actor make one row; an unlinked token is its own row", () => {
  const hero = actor({ id: "a1", name: "Hero", hp: { value: 10, max: 10 } });
  const goblin = actor({ id: "a2", name: "Goblin", hp: { value: 4, max: 4 }, type: "monster", token: "t9" });
  world(hero);
  services.resetServices();
  const rows = resolveTargets({
    tokens: [
      { actorLink: true, actor: hero, name: "Hero" },
      { document: { actorLink: true, actor: hero, name: "Hero" } },
      { actorLink: false, actor: goblin, name: "Goblin 1" },
    ],
  });
  assert.deepEqual(rows.map((r) => [r.key, r.name]), [["Actor.a1", "Hero"], ["Scene.s1.Token.t9.Actor.a2", "Goblin 1"]]);
});

t("a stack becomes its bodies on the map, and is one row left out while none is", () => {
  const group = { id: "g1", uuid: "Actor.g1", name: "Guards", type: GROUP_TYPE, img: "", system: { hp: { value: 5, max: 5 } } };
  /** A deployed body: an unlinked token flagged with its group's uuid. */
  const body = (n, groupUuid = group.uuid) => ({
    actorLink: false,
    name: `Guard ${n}`,
    actor: actor({ id: `b${n}`, name: "Guard", hp: { value: 5, max: 5 }, type: "monster", token: `t${n}` }),
    getFlag: (scope, key) => (scope === "acks-extras" && key === "group" ? groupUuid : undefined),
  });
  world();
  services.resetServices();
  game.scenes = [{ tokens: [body(1), body(2, "Actor.other")] }, { tokens: [body(3)] }];
  const rows = resolveTargets({ actors: [group] });
  assert.deepEqual(rows.map((r) => [r.key, r.name, r.reason]), [
    ["Scene.s1.Token.t1.Actor.b1", "Guard 1", null],
    ["Scene.s1.Token.t3.Actor.b3", "Guard 3", null],
  ]);
  // Through a party, the bodies carry the party's name.
  services.register("party-roster", {
    list: () => [{ id: "p1", name: "The Party" }],
    partyOf: () => null,
    members: () => [{ actorId: "g1", actor: group, name: "Guards", document: null, hp: { value: 5, max: 5 } }],
  });
  assert.deepEqual(resolveTargets({ parties: ["p1"] }).map((r) => [r.name, r.partyName]), [
    ["Guard 1", "The Party"],
    ["Guard 3", "The Party"],
  ]);
  game.scenes = [];
  assert.deepEqual(resolveTargets({ actors: [group] }).map((r) => [r.key, r.reason]), [["Actor.g1", HP_REASON.stack]]);
});

t("a stack reaches the bodies of the groups inside it, and the group inside reaches its own only", () => {
  const warband = { id: "g1", uuid: "Actor.g1", name: "Warband", type: GROUP_TYPE, img: "", system: { hp: { value: 5, max: 5 }, unit: { parentGroupUuid: "" } } };
  const gang = { id: "g2", uuid: "Actor.g2", name: "Gang", type: GROUP_TYPE, img: "", system: { hp: { value: 5, max: 5 }, unit: { parentGroupUuid: "Actor.g1" } } };
  const body = (n, groupUuid) => ({
    actorLink: false,
    name: `Body ${n}`,
    actor: actor({ id: `b${n}`, name: "Body", hp: { value: 5, max: 5 }, type: "monster", token: `t${n}` }),
    getFlag: (scope, key) => (scope === "acks-extras" && key === "group" ? groupUuid : undefined),
  });
  world();
  game.actors = [warband, gang];
  services.resetServices();
  game.scenes = [{ tokens: [body(1, warband.uuid), body(2, gang.uuid), body(3, "Actor.other")] }];
  assert.deepEqual(resolveTargets({ actors: [warband] }).map((r) => r.name), ["Body 1", "Body 2"], "the warband's tool reaches its gang's body");
  assert.deepEqual(resolveTargets({ actors: [gang] }).map((r) => r.name), ["Body 2"], "the gang's tool reaches its own only");
  game.scenes = [{ tokens: [body(3, "Actor.other")] }];
  assert.deepEqual(resolveTargets({ actors: [warband] }).map((r) => r.reason), [HP_REASON.stack], "nothing on the map leaves the stack row");
});

t("a party token becomes its members, and a stashed unlinked member is written into the stash", async () => {
  const hero = actor({ id: "a1", name: "Hero", hp: { value: 10, max: 10 } });
  world(hero);
  services.resetServices();
  const stash = { value: 6, max: 6 };
  services.register("party-roster", {
    list: () => [{ id: "p1", name: "The Party" }],
    partyOf: (token) => (token.isParty ? "p1" : null),
    members: () => [
      { actorId: "a1", actor: hero, name: "Hero", document: hero, hp: { value: 10, max: 10 } },
      { actorId: "a3", actor: { type: "monster", system: { hp: { value: 6, max: 6 } } }, name: "Mule", document: null, hp: { ...stash } },
    ],
    async changeStashedHp(party, actorId, change) {
      const after = planHpChange({ ...stash }, change).after;
      writes.push(["stash", party, actorId, after]);
      const before = stash.value;
      stash.value = after;
      return { ok: true, before, after, max: stash.max };
    },
  });
  const rows = resolveTargets({ tokens: [{ isParty: true }] });
  assert.deepEqual(rows.map((r) => r.key), ["Actor.a1", "party.p1.a3"]);
  assert.equal(rows[1].partyName, "The Party");
  writes.length = 0;
  const results = await adjustHp(rows.map((target) => ({ target, amount: 7 })), { mode: HP_MODE.damage });
  assert.deepEqual(writes, [["applyDamage", "Actor.a1", 7, 1], ["stash", "p1", "a3", -1]]);
  assert.deepEqual(results.map((r) => [r.before, r.after, r.crossedDown]), [[10, 3, false], [6, -1, true]]);
});

t("damage held at 0 and a set are written as updates; the rest through core; no change writes nothing", async () => {
  const hero = actor({ id: "a1", name: "Hero", hp: { value: 5, max: 10 } });
  world(hero);
  services.resetServices();
  const [row] = resolveTargets({ actors: [hero] });
  writes.length = 0;
  await adjustHp([{ target: row, amount: 8 }], { mode: HP_MODE.damage, floorAtZero: true });
  assert.deepEqual(writes, [["update", "Actor.a1", { "system.hp.value": 0 }]]);
  writes.length = 0;
  // The floor does not bind here, so core writes it.
  await adjustHp([{ target: row, amount: -4 }], { mode: HP_MODE.damage, floorAtZero: true });
  assert.deepEqual(writes, [["applyDamage", "Actor.a1", -4, 1]]);
  writes.length = 0;
  await adjustHp([{ target: row, amount: 9 }], { mode: HP_MODE.set });
  assert.deepEqual(writes, [["update", "Actor.a1", { "system.hp.value": 9 }]]);
  writes.length = 0;
  await adjustHp([{ target: row, amount: 5, multiplier: 0 }], { mode: HP_MODE.damage });
  assert.deepEqual(writes, []);
});

t("undo sets each written target back, and a deleted actor fails without stopping the rest", async () => {
  const hero = actor({ id: "a1", name: "Hero", hp: { value: 10, max: 10 } });
  const gone = actor({ id: "a2", name: "Gone", hp: { value: 10, max: 10 } });
  world(hero, gone);
  services.resetServices();
  const rows = resolveTargets({ actors: [gone, hero] });
  game.actors.delete("a2");
  const results = await adjustHp(rows.map((target) => ({ target, amount: 4 })), { mode: HP_MODE.damage });
  assert.deepEqual(results.map((r) => [r.ok, r.why ?? null]), [[false, "gone"], [true, null]]);
  assert.equal(hero.system.hp.value, 6);
  writes.length = 0;
  const restored = await restoreHp(results);
  assert.equal(hero.system.hp.value, 10);
  assert.deepEqual(writes, [["update", "Actor.a1", { "system.hp.value": 10 }]]);
  assert.deepEqual(restored.map((r) => [r.before, r.after]), [[6, 10]]);
});

t("roundHalfEven takes a half to the even whole, in both directions and below zero", () => {
  for (const [x, whole] of [[0.5, 0], [1.5, 2], [2.5, 2], [3.5, 4], [4.5, 4], [-0.5, 0], [-1.5, -2], [-2.5, -2], [2.4, 2], [2.6, 3], [-2.4, -2], [-2.6, -3], [7, 7], [0, 0]]) {
    assert.equal(roundHalfEven(x), whole, String(x));
  }
  assert.ok(Number.isNaN(roundHalfEven(NaN)), "no number stays none");
  assert.equal(roundHalfEven("2.5"), 2, "a figure as text is read");
});

t("amountAfter applies the save's fraction, then the stages, then rounds once, and never floors", () => {
  const half = (rolled) => amountAfter(rolled, { fraction: 0.5 });
  assert.equal(half(5).applied, 2, "an odd amount's half rounds to the even whole below");
  assert.equal(half(7).applied, 4, "and to the even whole above");
  assert.equal(half(6).applied, 3, "an even amount halves exactly");
  assert.equal(half(1).applied, 0, "no floor holds the amount at one");
  assert.deepEqual(amountAfter(9, {}), { rolled: 9, applied: 9, steps: [] }, "the whole amount changes nothing");
  assert.deepEqual(half(5), { rolled: 5, applied: 2, steps: [{ key: "fraction", before: 5, after: 2.5 }, { key: "round", before: 2.5, after: 2 }] });
  // 3 halved is 1.5, then a stage of 3 makes 4.5: one rounding at the end gives 4, where rounding the half first would give 6.
  const staged = amountAfter(3, { fraction: 0.5, stages: [{ key: "defense", label: "Defense", factor: 3 }] });
  assert.equal(staged.applied, 4, "the stage comes before the rounding");
  assert.deepEqual(staged.steps, [
    { key: "fraction", before: 3, after: 1.5 },
    { key: "defense", label: "Defense", before: 1.5, after: 4.5 },
    { key: "round", before: 4.5, after: 4 },
  ]);
  assert.equal(amountAfter(9, { fraction: 0.5, stages: [{ factor: 0.5 }] }).applied, 2, "9 / 2 / 2 is 2.25");
  assert.equal(amountAfter(5, { stages: [(x) => x - 6] }).applied, -1, "a stage as a function, and no floor at zero");
  assert.deepEqual(amountAfter(4, { stages: [{ key: "none", factor: 1 }] }).steps, [], "a stage that changes nothing is not a step");
  assert.deepEqual(amountAfter(4, { fraction: 0, stages: [{ factor: 5 }] }), { rolled: 4, applied: 0, steps: [{ key: "fraction", before: 4, after: 0 }] }, "a fraction of none leaves none");
  assert.equal(amountAfter("8", { fraction: 0.25 }).applied, 2, "a rolled total as text is read");
  assert.deepEqual(amountAfter("x"), { rolled: "x", applied: null, steps: [] }, "no number rolled, none applied");
  assert.equal(amountAfter(5, { fraction: "n/a" }).applied, 5, "a fraction that is no number is not applied");
});

t("planHpChange halves an amount as a spell's save does", () => {
  const hp = { value: 20, max: 30 };
  assert.equal(planHpChange(hp, { amount: 5, multiplier: 0.5 }).after, 20 - amountAfter(5, { fraction: 0.5 }).applied);
});

t("a creature marked surrendered or captured is out of the fight and not down", () => {
  const fighter = (...statuses) => ({ token: { actorLink: false, actor: { statuses: new Set(statuses), system: { hp: { value: 5, max: 5 } } } } });
  for (const mark of ["surrendered", "captured"]) assert.deepEqual([outOfFight(fighter(mark)), combatantDown(fighter(mark))], [true, false], mark);
  assert.equal(outOfFight(fighter("prone")), false);
  assert.equal(outOfFight(null), false);
});

for (const [name, fn] of tests) {
  await fn();
  n++;
  console.log(`ok - ${name}`);
}
console.log(`\n${n} tests passed`);

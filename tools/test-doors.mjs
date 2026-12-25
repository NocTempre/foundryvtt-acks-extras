// @ts-check
/**
 * Forcing a dungeon door (`scripts/formation/doors.mjs`, RR 266-267): what a
 * bash adds up to, how many spikes a door holds and what an axe needs. Every
 * figure and door below is INVENTED; the real ones arrive through the importer.
 */
import assert from "node:assert/strict";
import { batterPlan, bashPlan, bashStrBonus, bashStrength, doorRows, doorState } from "../scripts/formation/doors.mjs";
import { PRIORITY, registerTable, resetTables } from "../scripts/lib/tables.mjs";
import { passed, test as t } from "./suite.mjs";

const FIGURES = {
  doorSpikeMax: 3, bashStrengthFactor: 5, bashPairBonus: 3, bashCrowbarBonus: 1, bashSizeBonus: 7, bashSizePenalty: 6,
  bashSpikePenalty: 2, bashBotchBand: 2, bashReboundDamage: 1,
  doors: [
    { ordinal: 1, label: "Reed screen", batter: { count: 2, unit: "round", tool: "hatchet" } },
    { ordinal: 2, label: "Oak slab", batter: { count: 4, unit: "turn", tool: "hatchet" } },
    { ordinal: 3, label: "Glass wall", batter: null },
    { ordinal: 4, label: "" },
  ],
};
const wall = (/** @type {Record<string, unknown>} */ door) => /** @type {never} */ ({ door: 1, getFlag: () => door });
const planOf = (/** @type {Partial<Parameters<typeof bashPlan>[0]>} */ bash) => bashPlan({ target: 15, strMod: 0, pair: false, crowbar: false, sizeSteps: 0, spikes: 0, extra: 0, ...bash });
const valuesOf = (/** @type {Parameters<typeof planOf>[0]} */ bash) => Object.fromEntries(/** @type {{key: string, value: number}[]} */ (planOf(bash).parts).map((part) => [part.key, part.value]));

t("with nothing imported a bash names what it lacks and is not thrown", () => {
  resetTables();
  const plan = planOf({ strMod: 2, crowbar: true });
  assert.deepEqual([plan.ready, plan.needs, plan.missing], [false, null, ["bashStrengthFactor", "bashCrowbarBonus", "bashBotchBand", "bashReboundDamage"]]);
  assert.deepEqual([bashStrBonus(2), bashStrBonus(0), doorRows()], [null, 0, []]);
});

registerTable({ id: "formation", tables: FIGURES }, { priority: PRIORITY.WORLD });

t("Strength counts by its factor, down as well as up", () => {
  assert.deepEqual([valuesOf({ strMod: 2 }), valuesOf({ strMod: -1 }), valuesOf({})], [{ str: 10 }, { str: -5 }, {}]);
});

t("a pair uses the stronger arm and adds its bonus, and a crowbar adds its own", () => {
  const who = (/** @type {number} */ mod) => /** @type {never} */ ({ system: { scores: { str: { mod } } } });
  assert.deepEqual([bashStrength(who(1), who(3)), bashStrength(who(1)), bashStrength(null)], [3, 1, 0]);
  assert.deepEqual(valuesOf({ strMod: 1, pair: true, crowbar: true }), { str: 5, pair: 3, crowbar: 1 });
});

t("each size above a man helps and each below hinders", () => {
  assert.deepEqual([valuesOf({ sizeSteps: 2 }), valuesOf({ sizeSteps: -1 })], [{ size: 14 }, { size: -6 }]);
});

t("the first spike costs nothing and each further one does", () => {
  assert.deepEqual([valuesOf({ spikes: 1 }), valuesOf({ spikes: 3 })], [{}, { spikes: -4 }]);
  assert.deepEqual([doorState(wall({ spikes: 2 })).spikes, doorState(wall({ spikes: 9 })).spikes], [2, 3], "a door holds no more than its limit");
});

t("the die needed is the throw less every modifier", () => {
  const plan = planOf({ strMod: 1, pair: true, extra: -2 });
  assert.deepEqual([plan.modifier, plan.needs, plan.ready], [6, 9, true]);
});

t("an axe takes a door's own rounds or turns, and a door too solid none", () => {
  const at = (/** @type {string} */ kind) => {
    const plan = batterPlan(wall({ kind }));
    return plan.ok ? plan.rounds : plan.reason;
  };
  assert.deepEqual([at("1:Reed screen"), at("2:Oak slab"), at("3:Glass wall"), at("9:Gone"), doorRows().length], [2, 40, "tooSolid", "noRow", 3]);
});

console.log(`doors: ${passed} assertions passed`);

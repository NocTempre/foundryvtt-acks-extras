/**
 * The magic-item roll service (`scripts/magic-items/roll-service.mjs`) and the
 * feature's entry (`module.mjs`) against invented tables: where a roll starts,
 * how a list is named and cited (the list's own sub cite before its table's, no
 * page once a Judge has overridden it), the refusals, and the contract the
 * feature publishes. Every caption, cite and item below is made up.
 */
import { PRIORITY, registerTable, resetTables, expectedTables } from "../scripts/lib/tables.mjs";
import * as services from "../scripts/lib/services.mjs";
import { COOKBOOK_ITEMS_CONTRACT, MAGIC_ITEM_DOC, MAGIC_ITEM_ROLL_CONTRACT } from "../scripts/magic-items/constants.mjs";
import { MAGIC_ITEM_DOC_ID } from "../scripts/importer/magic-item-binding.mjs";
import { judgeEdit, undoJudgeEdit } from "./judge-edit-mock.mjs";
import { holds as check, passed as pass, same as eq } from "./suite.mjs";

// The feature's entry registers on Hooks; collect the callbacks and run them by hand.
const hooks = { init: [], setup: [] };
globalThis.Hooks = { once: (name, fn) => hooks[name]?.push(fn) };
globalThis.game = { modules: { get: () => null } };
const { acksExtras } = await import("../scripts/namespace.mjs");
const service = await import("../scripts/magic-items/roll-service.mjs");
await import("../scripts/magic-items/module.mjs");
const { startOf, describeList, starts, rollMagicItem, readTables, foundryRoller } = service;

eq("the feature's document id is the importer's", MAGIC_ITEM_DOC, MAGIC_ITEM_DOC_ID);

/* --- where a roll starts -------------------------------------------------------- */
eq("from wins over everything", startOf({ from: "a.b", style: "heroic", rarity: "x" }), { ok: true, from: "a.b" });
eq("classic with a category starts at that list", startOf({ style: "classic", category: "kk" }), { ok: true, from: "classic.kk" });
eq("classic with none starts at the type list", startOf({ style: "classic" }), { ok: true, from: "classicType.bands" });
eq("heroic with a rarity starts at the rarity list", startOf({ style: "heroic", rarity: "rr" }), { ok: true, from: "heroic.rr" });
eq("gritty reads the same rarity lists", startOf({ style: "gritty", rarity: "rr" }), { ok: true, from: "heroic.rr" });
eq("heroic with no rarity is refused", startOf({ style: "heroic" }), { ok: false, reason: "rarity-required" });
eq("gritty with no rarity is refused", startOf({ style: "gritty" }), { ok: false, reason: "rarity-required" });
eq("an unknown style is refused", startOf({ style: "zz" }), { ok: false, reason: "unknown-style" });
eq("nothing at all is refused", startOf(), { ok: false, reason: "unknown-style" });

/* --- the registry ---------------------------------------------------------------- */
const world = () => ({
  id: MAGIC_ITEM_DOC,
  source: { book: "test" },
  cites: { classicType: "ZZ p.1", classic: "ZZ p.2-8", heroic: "ZZ p.3-7" },
  subCites: { classic: { kk: "ZZ p.2; TT p.9" } },
  tables: {
    classicType: { bands: [{ min: 1, max: 2, item: "Zq Kk", hop: "classic.kk" }, { min: 3, max: 4, item: "Zq Nn", hop: "classic.nn" }] },
    classic: {
      kk: [{ min: 1, max: 10, item: "Xx ten" }],
      nn: [{ min: 1, max: 6, item: "Xx six" }],
    },
    heroic: { rr: [{ min: 1, max: 20, item: "Xx twenty" }] },
    captions: { "classicType.bands": "Zq Kinds", "classic.kk": "Zq Kk", "classic.nn": "Zq Nn", "heroic.rr": "Zq Rr" },
  },
});
resetTables();
eq("no document reads as null", readTables(), null);
eq("nothing imported refuses the roll", await rollMagicItem({ style: "classic" }), { ok: false, reason: "not-imported", start: null, steps: [], item: null, rolls: [] });

registerTable(world(), { priority: PRIORITY.WORLD });
const r = (...totals) => ({ roller: (expr) => ({ total: totals.shift(), sides: Number(expr.slice(2)) }) });

{
  const out = await rollMagicItem({ style: "classic", ...r(2, 7) });
  eq("a classic roll walks the type list then the category", [out.ok, out.start, out.steps.map((s) => s.list), out.item.text], [true, "classicType.bands", ["classicType.bands", "classic.kk"], "Xx ten"]);
  eq("a step carries its caption", out.steps.map((s) => s.caption), ["Zq Kinds", "Zq Kk"]);
  eq("a single-list table cites its list's pages", out.steps[0].cite, "ZZ p.1");
  eq("a list's own sub cite is preferred to its table's, several books' pages kept", out.steps[1].cite, "ZZ p.2; TT p.9");
  eq("neither is overridden", out.steps.map((s) => s.overridden), [false, false]);
}
{
  const out = await rollMagicItem({ style: "classic", category: "nn", ...r(3) });
  eq("a list with no sub cite falls back to its table's cite", [out.steps[0].cite, out.steps[0].caption], ["ZZ p.2-8", "Zq Nn"]);
  eq("a named category is one step", [out.steps.length, out.item.text], [1, "Xx six"]);
}
{
  const out = await rollMagicItem({ style: "gritty", rarity: "rr", ...r(20) });
  eq("heroic and gritty are one step", [out.steps.length, out.item.text, out.steps[0].die], [1, "Xx twenty", "1d20"]);
  eq("a list with no caption read has a null one", describeList("heroic.zz").caption, null);
}
eq("a rarity is required", (await rollMagicItem({ style: "heroic" })).reason, "rarity-required");
eq("an unknown style is refused with nothing rolled", (await rollMagicItem({ style: "q", ...r(1) })).steps, []);
{
  const out = await rollMagicItem({ from: "classic.nope", ...r(1) });
  eq("a start that is not imported keeps the error", [out.ok, out.reason, out.error], [false, "not-imported", { code: "not-imported", list: "classic.nope" }]);
}
{
  const out = await rollMagicItem({ from: "classic.kk", roller: () => ({ total: 99, sides: 10 }) });
  eq("a roller out of range is refused", [out.ok, out.reason, out.start], [false, "roll-out-of-range", "classic.kk"]);
}
{
  const out = await rollMagicItem({ style: "classic", tables: {}, ...r(1) });
  eq("tables passed in override the registry", [out.ok, out.reason], [false, "not-imported"]);
}

/* --- an override has no page ------------------------------------------------------ */
judgeEdit({ id: MAGIC_ITEM_DOC, tables: { classic: { kk: [{ min: 1, max: 4, item: "Xx hand" }] } } });
{
  eq("a table a Judge overrode is overridden with no cite", describeList("classic.kk"), { caption: "Zq Kk", cite: null, overridden: true });
  eq("the table is the override's unit, so its other lists are too", describeList("classic.nn").overridden, true);
  eq("a table nobody overrode is not", [describeList("heroic.rr").overridden, describeList("heroic.rr").cite], [false, "ZZ p.3-7"]);
  const out = await rollMagicItem({ from: "classic.kk", ...r(3) });
  eq("the roll reads the override's bands", [out.steps[0].die, out.item.text, out.steps[0].overridden, out.steps[0].cite], ["1d4", "Xx hand", true, null]);
}

/* --- the lists a roll may start at -------------------------------------------------- */
undoJudgeEdit(MAGIC_ITEM_DOC);
{
  const s = starts();
  eq("classic categories are labelled by their captions", s.classic.map((e) => [e.id, e.caption]), [["classic.kk", "Zq Kk"], ["classic.nn", "Zq Nn"]]);
  eq("the rarity lists are listed", s.heroic.map((e) => e.id), ["heroic.rr"]);
  eq("the type list is offered when read", s.classicType.id, "classicType.bands");
  eq("nothing imported offers nothing", starts({}), { classicType: null, classic: [], heroic: [] });
}

/* --- the Foundry roller -------------------------------------------------------------- */
{
  globalThis.Roll = class { constructor(expr) { this.expr = expr; this.dice = [{ faces: Number(expr.slice(2)) }]; } async evaluate() { this.total = 3; return this; } };
  const rolls = [];
  const got = await foundryRoller(rolls)("1d12");
  eq("the sides are the first die's faces", [got.total, got.sides, rolls.length, got.roll === rolls[0]], [3, 12, 1, true]);
  const out = await rollMagicItem({ from: "heroic.rr" });
  eq("the default roller keeps the Rolls it made", [out.ok, out.rolls.length, out.rolls[0].expr], [true, 1, "1d20"]);
  delete globalThis.Roll;
}

/* --- an arm is typed on a setting's column ------------------------------------------------ */
{
  const armsTables = () => ({
    classic: {
      kk: [
        { min: 1, max: 4, item: "Zq tine +1", arms: { grid: "armsZz" } },
        { min: 5, max: 6, item: "Zq weapon +1", arms: { kind: "weaponKinds.bands" } },
        { min: 7, max: 8, item: "Zq shield +1", arms: { name: true } },
        { min: 9, max: 10, item: "Zq plain" },
      ],
    },
    weaponKinds: { bands: [{ min: 1, max: 5, item: "Zq A", arms: { grid: "armsZz" } }, { min: 6, max: 6, item: "Zq B" }] },
    armsZz: { s1: [{ min: 1, max: 3, type: "Zz tine" }, { min: 4, max: 6, type: "Zz prong" }], s2: [{ min: 1, max: 6, type: "Zz lance" }] },
  });
  const calls = [];
  const rigged = (...totals) => ({ roller: (expr) => { calls.push(expr); return { total: totals.shift(), sides: Number(expr.slice(2)) }; } });
  const roll = (totals, extra = {}) => { calls.length = 0; return rollMagicItem({ from: "classic.kk", tables: armsTables(), ...extra, ...rigged(...totals) }); };

  const grid = await roll([2, 5], { armsSetting: "s1" });
  eq("a grid row is typed on the setting's column", [grid.ok, grid.item.armsType, grid.item.arms, calls], [true, "Zz prong", { grid: "armsZz" }, ["1d10", "1d6"]]);
  eq("the type's roll is not a step, so the card and the deal read what they did", [grid.steps.length, grid.steps.map((s) => s.list)], [1, ["classic.kk"]]);
  eq("the item's fields stay the row's own", Object.keys(grid.item.fields), ["item"]);

  const kind = await roll([5, 3, 2], { armsSetting: "s2" });
  eq("a generic weapon row rolls the kind list, then the column of the grid it landed on", [kind.item.armsType, kind.item.arms, calls], ["Zz lance", { kind: "weaponKinds.bands" }, ["1d10", "1d6", "1d6"]]);

  const noSetting = await roll([2]);
  eq("without a setting nothing extra is rolled and the item carries its link only", [noSetting.item.armsType, noSetting.item.arms, calls], [undefined, { grid: "armsZz" }, ["1d10"]]);
  eq("a blank setting is no setting", [(await roll([2], { armsSetting: "" })).item.armsType, calls], [undefined, ["1d10"]]);

  const named = await roll([7], { armsSetting: "s1" });
  eq("a named arm rolls nothing and has no type", [named.item.armsType, named.item.arms, calls], [undefined, { name: true }, ["1d10"]]);
  const plain = await roll([9], { armsSetting: "s1" });
  eq("a row with no link has neither field", [plain.ok, "arms" in plain.item, "armsType" in plain.item, calls], [true, false, false, ["1d10"]]);

  const badKind = await roll([5, 6], { armsSetting: "s1" });
  eq("a kind that names no grid leaves the roll ok with no type", [badKind.ok, badKind.item.text, badKind.item.armsType], [true, "Zq weapon +1", undefined]);
  const badDie = await rollMagicItem({ from: "classic.kk", tables: armsTables(), armsSetting: "s1", roller: (expr) => ({ total: 2, sides: expr === "1d10" ? 10 : 20 }) });
  eq("a die that is not the one asked for leaves the roll ok with no type", [badDie.ok, badDie.item.text, badDie.item.armsType], [true, "Zq tine +1", undefined]);
  const noColumn = await roll([2, 1], { armsSetting: "s9" });
  eq("a setting the grid does not print leaves the roll ok with no type", [noColumn.ok, noColumn.item.armsType], [true, undefined]);
  const noGrids = armsTables();
  delete noGrids.armsZz;
  const lost = await rollMagicItem({ from: "classic.kk", tables: noGrids, armsSetting: "s1", ...rigged(2) });
  eq("a grid that is not imported leaves the roll ok with no type", [lost.ok, lost.item.armsType], [true, undefined]);

  globalThis.Roll = class { constructor(expr) { this.expr = expr; this.dice = [{ faces: Number(expr.slice(2)) }]; } async evaluate() { this.total = 2; return this; } };
  const real = await rollMagicItem({ from: "classic.kk", tables: armsTables(), armsSetting: "s1" });
  eq("the default roller keeps the type's Rolls after the chain's", [real.item.armsType, real.rolls.map((x) => x.expr)], ["Zz tine", ["1d10", "1d6"]]);
  delete globalThis.Roll;
}

/* --- the entry ----------------------------------------------------------------------- */
for (const fn of hooks.init) fn();
check("the roll is published under its contract name", services.get(MAGIC_ITEM_ROLL_CONTRACT)?.roll === rollMagicItem);
eq("the contract name is the documented one", MAGIC_ITEM_ROLL_CONTRACT, "magic-item-roll");
check("the api carries the roll and the starts", acksExtras.magicItems.roll === rollMagicItem && JSON.stringify(await acksExtras.magicItems.starts()) === JSON.stringify(starts()));
check("the api carries the entry point and the window", typeof acksExtras.magicItems.rollAndPost === "function" && typeof acksExtras.magicItems.openRoller === "function");
{
  const out = await services.get(MAGIC_ITEM_ROLL_CONTRACT).roll({ from: "heroic.rr", ...r(5) });
  eq("the contract roll is deterministic with a roller and keeps uuid null", [out.ok, out.item.text, out.item.uuid], [true, "Xx twenty", null]);
}
/* --- a linked row fills uuid through the cookbook-items contract ----------------------- */
eq("the provider contract name is the documented one", COOKBOOK_ITEMS_CONTRACT, "cookbook-items");
{
  const linked = { classic: { kk: [{ min: 1, max: 5, item: "Xx linked", ref: "zz.item1" }, { min: 6, max: 10, item: "Xx loose", ref: null }] } };
  const asked = [];
  const roll5 = (extra = {}) => rollMagicItem({ from: "classic.kk", tables: linked, ...r(extra.total ?? 2) });
  const none = await roll5();
  eq("with no provider the uuid stays null and the ref is kept", [none.item.ref, none.item.uuid], ["zz.item1", null]);
  eq("the ref is not one of the item's fields", Object.keys(none.item.fields), ["item"]);

  services.register(COOKBOOK_ITEMS_CONTRACT, { documentOf: async (id) => { asked.push(id); return id === "zz.item1" ? { uuid: "Item.abc123" } : null; } });
  const got = await roll5();
  eq("an injected provider fills the uuid of a linked row", [got.item.ref, got.item.uuid, asked], ["zz.item1", "Item.abc123", ["zz.item1"]]);
  const loose = await roll5({ total: 8 });
  eq("a row with no ref asks nothing and keeps a null uuid", [loose.item.ref, loose.item.uuid, asked.length], [null, null, 1]);

  services.register(COOKBOOK_ITEMS_CONTRACT, { documentOf: async () => null });
  eq("a ref the provider has no document for leaves the uuid null", (await roll5()).item.uuid, null);
  services.register(COOKBOOK_ITEMS_CONTRACT, { documentOf: async () => { throw new Error("gone"); } });
  eq("a provider that throws leaves the uuid null and the roll ok", [(await roll5()).ok, (await roll5()).item.uuid], [true, null]);
  eq("a provider with no documentOf is ignored", (services.register(COOKBOOK_ITEMS_CONTRACT, {}), (await roll5()).item.uuid), null);
  services.register(COOKBOOK_ITEMS_CONTRACT, undefined);
}

/* --- what a scroll and a map hold ------------------------------------------------------ */
{
  const { contentRows, contentHtml } = await import("../scripts/magic-items/contents-words.mjs");
  const { chainCard } = await import("../scripts/magic-items/card-model.mjs");
  /** @type {(key: string, data?: object) => string} */
  const loc = (key, data) => (data ? `${key}(${Object.values(data).join("|")})` : key);
  const one = (/** @type {object} */ extra) => [{ min: 1, max: 4, ...extra }];
  const tables = {
    classic: { kk: one({ item: "Xx leaf", holds: { kind: "scroll", name: "Xx leaf", levels: 5 } }), rr: one({ item: "Xx rite", holds: { kind: "scroll", name: "Xx rite", ritual: 9 } }), mm: one({ item: "Xx chart", holds: { kind: "map", name: "Xx chart", types: ["X"], times: 7, count: "1d3" } }) },
    scrollLanguages: { bands: [{ min: 1, max: 2, item: "Zq", notArcane: true }, { min: 3, max: 4, item: "Xq" }] },
    scrollSpellLevels: { col1: [{ min: 1, max: 4, level: "3" }], col2: [{ min: 1, max: 4, level: "1" }] },
    treasureMaps: { contents: [{ min: 1, max: 1, place: "near", clues: "0" }, { min: 2, max: 2, place: "far", clues: "1" }], clueSpecifics: [{ min: 1, max: 1, detail: "some", content: "beasts", obscurity: "plain" }, { min: 2, max: 2, detail: "much", content: "doors", obscurity: "veiled", mask: "clueCode" }], clueCode: one({ type: "knots", text: "untie <it>" }) },
    captions: { "scrollSpellLevels.col1": "3+", "scrollSpellLevels.col2": "1" },
  };
  const spells = () => Promise.resolve([["a3", 3, false], ["b3", 3, false], ["c1", 1, false], ["r9", 9, true]].map(([name, level, ritual]) => ({ name, uuid: `U.${name}`, ritual, levels: { arcane: level, divine: name === "a3" ? level : null } })));
  /** @typedef {{fields: Record<string, unknown>}} Drawn */
  /** @typedef {{tradition: string, language: Drawn, spells: {level: number, name: string, picked: {die: string} | null}[], place: Drawn, clues: {hidden: Drawn}[]}} Part */
  /** @type {(from: string, ...totals: number[]) => Promise<{ok: boolean, contents: {holds: object, parts: Part[]}}>} */
  const roll = (from, ...totals) => rollMagicItem({ from, tables, spells, roller: (/** @type {string} */ expr) => ({ total: totals.shift(), sides: Number(expr.split("d", 2)[1]) }) });

  const leaf = await roll("classic.kk", 1, 1, 1, 4, 2, 2, 1, 3);
  const [part] = leaf.contents.parts;
  eq("an arcane scroll throws again for a language it is not written in", [part.tradition, part.language.fields.item], ["arcane", "Xq"]);
  eq("levels are thrown on the list for what is left until none is", part.spells.map((s) => [s.level, s.name]), [[3, "b3"], [1, "c1"], [1, "c1"]]);
  eq("a level one spell fits needs no throw", part.spells.map((s) => s.picked?.die ?? null), ["1d2", null, null]);
  const prayer = (await roll("classic.kk", 1, 2, 1, 1, 1, 1)).contents.parts[0];
  eq("a divine scroll keeps its language, and a level no spell answers stays blank", [prayer.language.fields.item, prayer.spells.map((s) => s.name)], ["Zq", ["a3", "", ""]]);
  eq("a ritual is a ritual spell of its level", (await roll("classic.rr", 1, 1, 4)).contents.parts[0].spells.map((s) => [s.level, s.name]), [[9, "r9"]]);
  check("the card lists what it holds with every throw", JSON.stringify(chainCard(leaf, { loc })).includes(JSON.stringify({ name: "b3", total: "1d2 = 2" }).slice(1, -1)));
  check("the item's words link each spell in a secret block", /^<section class="secret".*@UUID\[U\.b3\]\{b3\}/u.test(contentHtml(leaf.contents, 0, loc)));

  const chart = await roll("classic.mm", 1, 2, 2, 2, 1, 2, 2, 3, 1, 1);
  eq("the row's count is thrown, and each map has its own place and clues", chart.contents.parts.map((p) => [p.place.fields.place, p.clues.length]), [["far", 1], ["near", 0]]);
  eq("a hidden clue is thrown on the list its row names", chart.contents.parts[0].clues[0].hidden.fields.type, "knots");
  eq("a clue's row names all four throws", contentRows(chart.contents, loc)[2].total, "1, 2, 2, 3");
  check("a map's words are escaped", contentHtml(chart.contents, 0, loc).includes("untie &lt;it&gt;"));
}

for (const fn of hooks.setup) fn();
eq("the feature declares what it reads", expectedTables().find((e) => e.docId === MAGIC_ITEM_DOC)?.tableIds, ["classicType", "classic", "heroic", "captions"]);

console.log(`test-magic-item-roll: ${pass} checks passed.`);

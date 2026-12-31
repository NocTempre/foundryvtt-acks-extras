// @ts-check
/* global game, ui */
/**
 * Importing runtime: the printed builds of the spells a world already holds
 * (`transforms/printed-builds.mjs`). A spell is read again from its own page and
 * takes its build beside what a hand changed on it: an effect row, a part of its
 * shape or a build of the hand's own stands. The shelf's spells and the copies
 * characters carry are written alike; one given its build before is a repair's.
 */
import { pausePoint } from "../import-run.mjs";
import { MODULE_ID } from "../constants.mjs";
import { FLAG_SPELL, SPELL_TYPE } from "../../magic/constants.mjs";
import { SPELL_CHARTS, chart } from "../../magic/piece-library.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { PRINTED_ORIGIN } from "../../lib/magic-vocab.mjs";
import { sameWork } from "../../magic/printed-rows.mjs";
import { ensure } from "../../lib/tables.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { readLeaves, sameValue } from "../held-edits.mjs";
import { REPAIR } from "../refresh.mjs";
import { bindPrintedBuild, builtByHand, givenBuild, printedBuildNames } from "../transforms/printed-builds.mjs";
import * as spellRecords from "../transforms/spell-records.mjs";
import { notice } from "../notice.mjs";
import { repairFromPress } from "./entry-import.mjs";
import { spellEntries } from "./state.mjs";
import { importedDocs, stillHeld } from "./target.mjs";
import { bindSpellRead } from "./variations.mjs";

/** @typedef {import("../../magic/spell-pieces.mjs").SpellFlag} SpellFlag */
/** @typedef {import("../transforms/printed-builds.mjs").SpellItem} SpellItem */
/** @typedef {{type: string, uuid: string, flags: Record<string, {cookbook?: {id?: string}}>}} SpellDoc */

/** Only what a build says is written, so the policy guards the rows and the leaves and nothing else. */
const POLICY = Object.freeze({ flags: REPAIR.spell.flags, mergeByOrigin: REPAIR.spell.mergeByOrigin, readStamped: REPAIR.spell.readStamped });

/** The core line each part of a spell's shape is shown on. */
const CORE_LINES = Object.freeze(["range", "duration", "save"]);

/** @typedef {{fromItem: (item: object) => {toObject: () => object}}} SpellModel */

/** A spell flag as the sheet reads it, so two that say the same compare alike. */
const cleaned = (/** @type {SpellModel} */ model, /** @type {unknown} */ spell) => /** @type {Record<string, unknown>} */ (model.fromItem({ flags: { [MODULE_ID]: { [FLAG_SPELL]: spell } } }).toObject());

const effectsOf = (/** @type {object | undefined} */ spell) => {
  /** @type {unknown} */
  const rows = Reflect.get(spell ?? {}, "effects");
  return /** @type {Record<string, unknown>[]} */ (rows ?? []);
};

/**
 * The part of a build a held spell takes: its effect rows, its build, and each part of its shape no hand has changed since the page was read.
 * @param {SpellDoc} doc
 * @param {SpellItem} plain the spell as its page gives it
 * @param {{item: SpellItem, change: SpellFlag, model: SpellModel}} given
 */
function takenOn(doc, plain, { item, change, model }) {
  const [held, page] = [Reflect.get(doc.flags[MODULE_ID] ?? {}, FLAG_SPELL), plain.flags[MODULE_ID]?.spell].map((spell) => cleaned(model, spell));
  const edited = new Set(Object.keys(change).filter((part) => !["effects", "build", "retired"].includes(part) && !sameValue(held?.[part], page?.[part])));
  const taken = Object.fromEntries(Object.entries(change).filter(([part]) => !edited.has(part)));
  const { effects: _rows, ...leaves } = taken;
  // An effect of the hand's own that does what one of the build's does stands in its place.
  const hand = effectsOf(held).filter(({ origin }) => !origin);
  const doubled = effectsOf(change).filter((row) => row["origin"] === PRINTED_ORIGIN && hand.some((own) => sameWork(own, row))).map(({ key }) => key);
  if (doubled.length > 0) Object.assign(taken, { effects: effectsOf(change).filter(({ key }) => !doubled.includes(key)), retired: [...new Set([...[held?.["retired"] ?? []].flat(), ...[change.retired ?? []].flat(), ...doubled])] });
  const lines = Object.fromEntries(CORE_LINES.filter((part) => part in taken && item.system[part] !== undefined).map((part) => [part, item.system[part]]));
  return { type: SPELL_TYPE, system: lines, flags: { [MODULE_ID]: { cookbook: { read: { spell: readLeaves([leaves]) } }, [FLAG_SPELL]: taken } } };
}

/**
 * Every imported spell a printed build is for that has not been given it: the shelf's, then those characters carry.
 * @param {Map<string, {name?: string}>} entries
 */
async function waiting(entries) {
  const printed = printedBuildNames();
  const read = /** @type {(type: string, query: object) => Promise<unknown>} */ (/** @type {unknown} */ (importedDocs));
  const shelf = /** @type {SpellDoc[]} */ (await read("Item", { type: SPELL_TYPE }));
  const carried = /** @type {SpellDoc[]} */ (/** @type {unknown} */ ([...game.actors].flatMap(({ items }) => [...items].filter((item) => /** @type {{type: string}} */ (item).type === SPELL_TYPE))));
  return [...shelf, ...carried].filter((doc) => printed(entries.get(doc.flags[MODULE_ID]?.cookbook?.id ?? "")?.name ?? "") && !givenBuild(doc) && !builtByHand(doc));
}

/**
 * GM: give the world's spells the builds printed for them.
 * @param {{quiet?: boolean}} [options] `quiet` inside the import chain
 * @returns {Promise<number>} how many took one
 */
export async function importSpellBuilds({ quiet = false } = {}) {
  if (!game.user.isGM) {
    if (!quiet) notifyGuidance("warn", notice("gmItems"));
    return 0;
  }
  await ensure(SPELL_CHARTS);
  if (!automationOn("automateSpellBuild") || Object.keys(chart("blastEffects")).length === 0) return 0;
  const entries = new Map(/** @type {Iterable<[string, {name?: string}]>} */ (spellEntries()));
  // The model stands on Foundry, and this file loads without it.
  const { default: model } = /** @type {{default: SpellModel}} */ (/** @type {unknown} */ (await import("../../magic/spell-extras.mjs")));
  let given = 0;
  let closed = 0;
  const unread = new Set();
  const open = new Set();
  for (const doc of await waiting(entries)) {
    await pausePoint();
    if (!stillHeld(doc)) continue;
    const id = doc.flags[MODULE_ID]?.cookbook?.id ?? "";
    const entry = entries.get(id);
    if (!entry) continue;
    const took = new Set();
    const wrote = await repairFromPress(doc, id, async (/** @type {object} */ node) => {
      const plain = /** @type {SpellItem} */ (/** @type {unknown} */ (await bindSpellRead(entry, node, id)));
      const { item, change, unsettled } = await bindPrintedBuild(id, plain);
      if (unsettled) open.add(entry.name);
      if (change) took.add(id);
      else unread.add(entry.name);
      // A repair drops every imported row its build leaves out, so the page's own are said again.
      return change ? takenOn(doc, plain, { item, change, model }) : { type: SPELL_TYPE, flags: { [MODULE_ID]: { [FLAG_SPELL]: { effects: effectsOf(plain.flags[MODULE_ID]?.spell) } } } };
    }, POLICY, null, /** @type {(press: object, id: string) => object | null} */ (/** @type {unknown} */ (spellRecords.nodeOf)));
    if (typeof wrote === "string") closed++;
    else if (took.size > 0) given++;
  }
  // A build that does not read is told even inside the chain, or its spell would look like the rest.
  if (!quiet || (given > 0 && unread.size + open.size > 0)) ui.notifications.info(notice("spellBuilds", { n: given, left: closed, names: [...unread].join(", ") || "0", open: [...open].join(", ") || "0" }));
  return given;
}

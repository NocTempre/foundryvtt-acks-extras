// @ts-check
/* global CONFIG, Hooks, canvas, foundry, game */
/**
 * Where the sludge lies: a Region behavior that holds the figures of one
 * stretch of it and the picture its window shows. The figures are filled from
 * the imported table as the behavior is made, and each may be typed over in the
 * Region's own form. A blank one reads the table.
 */
import { MODULE_ID, SLUDGE_BEHAVIOR_TYPE } from "./constants.mjs";
import { unswitched } from "../lib/automations.mjs";
import { behaviorsUnder } from "../lib/regions.mjs";
import { citeOf, ensure, optTable, peeking } from "../lib/tables.mjs";
import { actorTokens, makeLoc, numOrNull } from "../lib/util.mjs";
import { getFormationForActor, getPartyToken } from "./formation-model.mjs";
import { isParty } from "./party-record.mjs";
import { SLUDGE_FIGURES } from "./sludge-logic.mjs";

/** @typedef {import("./sludge-logic.mjs").Figures} Figures */
/** @typedef {{uuid: string, system: Partial<Figures> & {picture?: string}, update: (data: object) => Promise<unknown>}} SludgeBehavior */

export const SLUDGE_PREFIX = "ACKS-FORMATION.sludge";
const DOC = "cityTravel";
const TABLE = "sewerSludge";
const loc = makeLoc(SLUDGE_PREFIX);

/** The page the figures come from, "" where none is imported. */
export const sludgeCite = () => citeOf(DOC, TABLE) ?? "";

/** The imported figures in hand. */
export const sludgeLoaded = () => ensure(DOC, [TABLE]);

/**
 * The figures of a stretch of sludge, each its own or, blank there, the imported one.
 * @param {SludgeBehavior | null} [behavior]
 * @returns {Figures}
 */
export function sludgeFigures(behavior = null) {
  const table = /** @type {Record<string, unknown> | null} */ (optTable(DOC, TABLE)) ?? {};
  const held = /** @type {Record<string, unknown>} */ (behavior?.system ?? {});
  const figures = Object.fromEntries(SLUDGE_FIGURES.map((key) => [key, numOrNull(held[key]) ?? numOrNull(table[key])]));
  const onset = [held["onset"], table["onset"]].find((said) => typeof said === "string" && said !== "") ?? "";
  return /** @type {Figures} */ ({ ...figures, onset });
}

/**
 * The sludge a token stands in, or null.
 * @param {unknown} token
 * @returns {SludgeBehavior | null}
 */
export function sludgeUnder(token) {
  const [first] = behaviorsUnder(/** @type {Parameters<typeof behaviorsUnder>[0]} */ (token), SLUDGE_BEHAVIOR_TYPE);
  return /** @type {SludgeBehavior | null} */ (/** @type {unknown} */ (first?.behavior ?? null));
}

/**
 * The sludge somebody stands in, by their own token on the scene in view or else by their party's.
 * @param {{id: string | null, token?: unknown}} actor
 * @returns {SludgeBehavior | null}
 */
export function sludgeOf(actor) {
  const own = actor.token ?? actorTokens(/** @type {Parameters<typeof actorTokens>[0]} */ (/** @type {unknown} */ (actor))).find((one) => one.parent.isView);
  if (own) return sludgeUnder(own);
  /** @type {unknown} */
  const formation = getFormationForActor(actor.id);
  return isParty(formation) ? sludgeUnder(getPartyToken(formation)) : null;
}

/** The behavior class, built when asked so a Node import needs no `foundry`. */
function buildBehavior() {
  const { fields } = foundry.data;
  const Base = /** @type {new () => object} */ (/** @type {unknown} */ (foundry.data.regionBehaviors.RegionBehaviorType));
  return class SludgeBehaviorType extends Base {
    static LOCALIZATION_PREFIXES = [SLUDGE_PREFIX];

    static defineSchema() {
      return {
        picture: new fields.FilePathField({ required: true, blank: true, initial: "", categories: ["IMAGE"] }),
        ...Object.fromEntries(SLUDGE_FIGURES.map((key) => [key, new fields.NumberField({ required: true, nullable: true, initial: null })])),
        onset: new fields.StringField({ required: true, blank: true, initial: "" }),
      };
    }
  };
}

/**
 * Write the imported figures a new stretch of sludge was made without.
 * @param {SludgeBehavior} behavior
 */
async function fill(behavior) {
  await sludgeLoaded();
  const figures = /** @type {Record<string, unknown>} */ (sludgeFigures(behavior));
  const held = /** @type {Record<string, unknown>} */ (behavior.system);
  const blank = Object.entries(figures).filter(([key, value]) => (held[key] ?? "") === "" && value !== null && value !== "");
  if (blank.length > 0) await behavior.update({ system: Object.fromEntries(blank) });
}

/** Register the behavior sub-type and its fill. Once, at `init`. */
export function registerSludgePlace() {
  Object.assign(CONFIG.RegionBehavior.dataModels, { [SLUDGE_BEHAVIOR_TYPE]: buildBehavior() });
  Object.assign(CONFIG.RegionBehavior.typeIcons, { [SLUDGE_BEHAVIOR_TYPE]: "fa-solid fa-droplet" });
  // A throw reads the figures at once, so every seat has them in hand while the scene it views holds sludge.
  Hooks.on("canvasReady", unswitched(() => {
    if (canvas.scene?.regions.some(({ behaviors }) => behaviors.some(({ type }) => /** @type {string} */ (type) === SLUDGE_BEHAVIOR_TYPE))) void sludgeLoaded();
  }));
  Hooks.on("createRegionBehavior", unswitched((behavior, _options, userId) => {
    if (/** @type {string} */ (behavior.type) !== SLUDGE_BEHAVIOR_TYPE) return;
    void sludgeLoaded();
    if (userId !== game.user.id) return;
    fill(/** @type {SludgeBehavior} */ (/** @type {unknown} */ (behavior))).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the sludge could not be filled in`, error);
    });
  }));
}

/** What acrobatics and moving quietly are looked up as. */
const HINDERED = Object.freeze(["kw:acrobatics", "kw:sneaking"]);

/**
 * What the sludge does to its wader's throws, as `rollModsOf` shapes an entry; none while its figures load.
 * @param {Actor.Implementation} actor
 * @returns {object[]}
 */
export function sludgeRollEntries(actor) {
  const place = sludgeOf(actor);
  const value = place ? peeking(() => sludgeFigures(place)).throws : null;
  if (value === null || value === 0) return [];
  return [{ effect: null, id: "sludge", label: loc("name"), cite: sludgeCite(), sourceAlignment: null, part: { on: "throw", key: "sludge", refs: [...HINDERED], value } }];
}

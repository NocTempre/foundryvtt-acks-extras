// @ts-check
/**
 * What the class document and the library hold that a build's parts are read
 * against, and what those parts say in the confirm dialog (`builder-powers.mjs`,
 * `buildParts`).
 */
import { ATTRIBUTES } from "../lib/vocab.mjs";
import { makeLoc } from "../lib/util.mjs";
import { CHASSIS_KEYS, LANG_PREFIX } from "./constants.mjs";
import { buildPowerRefs } from "./builder-powers.mjs";
import { classByKey, findByRef, findByRefAsync } from "./registry.mjs";

/** @typedef {import("./builder-powers.mjs").Award} Award */
/** @typedef {{awards?: (Award & {toObject?: () => Award})[], keyAttributes?: Iterable<string>}} ClassSystem */

const DERIVED_PREFIX = `${LANG_PREFIX}.builder.derived`;
const loc = /** @type {(key: string, data?: object) => string} */ (makeLoc(DERIVED_PREFIX));

/** @type {(key: string) => {name?: string | undefined, system?: ClassSystem | undefined} | null} */
const classOf = (key) => /** @type {{name?: string, system?: ClassSystem} | null} */ (/** @type {unknown} */ (classByKey(key)));

/**
 * Each chassis's key attributes, off the class that publishes it.
 * @returns {Map<string, string[]>}
 */
export const chassisKeyMap = () => new Map(/** @type {string[]} */ (CHASSIS_KEYS).map((key) => [key, [...(classOf(key)?.system?.keyAttributes ?? [])]]));

/**
 * The class's own awards, and whether it states key attributes.
 * @param {ClassSystem} system
 * @returns {{awards: Award[], hasKeys: boolean}}
 */
export const heldParts = (system) => ({
  awards: (system.awards ?? []).map((award) => award.toObject?.() ?? award),
  hasKeys: [...(system.keyAttributes ?? [])].length > 0,
});

/**
 * The documents of every power a build could be read off, by ref.
 * @param {import("./builder-powers.mjs").Builder | undefined} builder
 * @param {import("./builder-powers.mjs").RaceSystem | null} race
 * @returns {Map<string, unknown>}
 */
export const powerDocs = (builder, race) => new Map(buildPowerRefs(builder, race).map((ref) => [ref, findByRef(ref)]));

/**
 * Load those documents, so `powerDocs` answers every one the library holds.
 * @param {{system: {builder?: import("./builder-powers.mjs").Builder}}} classItem
 * @param {{system?: import("./builder-powers.mjs").RaceSystem} | null} race
 * @returns {Promise<unknown>}
 */
export const powerDocsReady = (classItem, race) => Promise.all(buildPowerRefs(classItem.system.builder, race?.system).map((ref) => findByRefAsync(ref)));

/**
 * One line per part a plan writes.
 * @param {{awards?: Award[], magicItemsAs?: string[], keyAttributes?: string[], stronghold?: {name?: string}}} update
 * @returns {string[]}
 */
export function partLines({ awards, magicItemsAs, keyAttributes, stronghold }) {
  /** @type {Record<string, {label?: string} | undefined>} */
  const attributes = ATTRIBUTES;
  return [
    ...(awards ? [loc("awards", { count: awards.filter((award) => award.derived).length })] : []),
    ...(magicItemsAs ? [loc("magicItemsAs", { classes: magicItemsAs.map((key) => classOf(key)?.name ?? key).join(", ") })] : []),
    ...(keyAttributes ? [loc("keyAttributes", { attributes: keyAttributes.map((key) => attributes[key]?.label ?? key).join(", ") })] : []),
    ...(stronghold ? [loc("stronghold", { name: stronghold.name })] : []),
  ];
}

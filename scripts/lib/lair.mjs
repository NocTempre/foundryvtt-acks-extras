// @ts-check
/**
 * A lair: a place that is the lair of one library monster. The place carries
 * `flags["acks-extras"].lair` (`{of, group, noted}`), which only this file writes:
 * `of` is the monster's cookbook id, `noted` the reason the Judges were last told
 * nothing could be rolled, `group` the encounter group an earlier release's roll made.
 * A roll writes one line on the place's roster, marked `lair`; the bodies are made
 * when the Judge puts them on the map (`location/occupants.mjs`).
 */
import { MODULE_ID, LAIR_LANG_PREFIX } from "./constants.mjs";
import { byCookbookIdAsync, itemCite } from "./library.mjs";
import { LAIR_KEY, NOT_IMPORTED, isLairRow, isShelved, lairOf, planLair } from "./lair-logic.mjs";
import { countCard, countDice, rollCount } from "./occupant-count.mjs";
import { occupantRow } from "./place.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { OCCUPANT_KIND } from "./place-logic.mjs";
import { docOf, escape as esc, makeLoc } from "./util.mjs";
import { keyedLanes } from "./lanes.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { makeVariant, variantByStamp } from "./template-variants.mjs";

/** @typedef {import("./lair-logic.mjs").LairPlace} LairPlace */

/** @typedef {{of: string, group: string, noted: string}} Lair a place's lair flag */

/** @typedef {{count?: string, unit?: string}} Figures the words a refusal may carry */

/** @typedef {{reason: string} & Figures} Refusal */

/** @typedef {{ok: boolean, reason?: string, text?: string, total?: number}} LairRoll */

const loc = makeLoc(LAIR_LANG_PREFIX);

/** The line a lair rolls on unless the caller names another: the wilderness line. */
const DEFAULT_CONTEXT = "wilderness";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */
/** @typedef {import("./template-variants.mjs").VariantCreature} VariantCreature */

/**
 * A place document as `lair-logic.mjs` reads it, whose `getFlag` takes any scope and key.
 * @param {Actor.Stored} place
 * @returns {LairPlace}
 */
const lairPlaceOf = (place) => /** @type {LairPlace} */ (/** @type {unknown} */ (place));

/**
 * What a lair's monster allows on one encounter line (`planLair`), a monster with no type read as typeless.
 * @param {LibraryDoc | VariantCreature | null} monster
 * @param {"dungeon" | "wilderness"} context
 * @returns {ReturnType<typeof planLair>}
 */
const planFor = (monster, context) => planLair(monster ? { type: monster.type ?? "" } : null, context);

/**
 * The library's own actor of the monster a place is the lair of, or the variant
 * of a template it is; null where it is not imported.
 * @param {LairPlace | null} place
 * @returns {Promise<LibraryDoc | VariantCreature | null>}
 */
async function lairMonster(place) {
  const of = lairOf(place)?.of;
  if (!of) return null;
  return (await byCookbookIdAsync("Actor", of, { original: true })) ?? variantByStamp(of);
}

/**
 * The words for a refusal: why a lair rolled nothing, "" for a monster that is not imported.
 * @param {string} reason
 * @param {Figures} [figures]
 * @returns {string}
 */
function lairWhy(reason, { count = "", unit = "" } = {}) {
  if (reason === NOT_IMPORTED) return "";
  return loc(`why.${reason}`, { count, unit });
}

/**
 * The page a monster that is not imported prints on, from the importer's cookbook:
 * "" before the importer has loaded, with no importer, or for an id it does not know.
 * Read through the importer's api, since lib never imports the importer.
 * @param {string} of
 * @returns {string}
 */
function monsterPage(of) {
  try {
    /** @type {unknown} */
    const api = globalThis.acksExtras;
    const importer = isRecord(api) ? api["importer"] : undefined;
    const cite = isRecord(importer) ? importer["cookbookCite"] : undefined;
    if (typeof cite !== "function") return "";
    /** @type {unknown} */
    const page = Reflect.apply(cite, importer, [of]);
    return typeof page === "string" || typeof page === "number" ? String(page) : "";
  } catch {
    return "";
  }
}

/**
 * Tell the Judges once why a lair made nothing, where the reason has words; the reason is written before the post.
 * @param {Actor.Stored} place
 * @param {Lair} lair
 * @param {Refusal} refusal
 */
async function note(place, lair, refusal) {
  if (lair.noted === refusal.reason) return;
  /** @type {Record<string, unknown>} */
  const changes = { [`flags.${MODULE_ID}.${LAIR_KEY}.noted`]: refusal.reason };
  await place.update(changes);
  const why = lairWhy(refusal.reason, refusal);
  if (!why) return;
  await postToJudges({
    content: `<p>${esc(loc("noted", { place: place.name, why }))}</p>`,
    speaker: { alias: loc("speaker") },
  });
}

/**
 * A roster row as plain data: the row's own `toObject` where it has one.
 * @param {unknown} row
 * @returns {Record<string, unknown>}
 */
function plainRow(row) {
  if (!isRecord(row)) return {};
  const toObject = row["toObject"];
  if (typeof toObject !== "function") return row;
  /** @type {unknown} */
  const plain = Reflect.apply(toObject, row, []);
  return isRecord(plain) ? plain : row;
}

/**
 * The place's roster as plain rows.
 * @param {Actor.Stored} place
 * @returns {Record<string, unknown>[]}
 */
function rosterOf(place) {
  /** @type {unknown} */
  const system = place.system;
  const roster = isRecord(system) ? system["roster"] : undefined;
  /** @type {unknown[]} */
  const rows = Array.isArray(roster) ? roster : [];
  return rows.map(plainRow);
}

/**
 * Is this row a lair's group that was deleted? It answers for no residents.
 * @param {Record<string, unknown>} row
 * @returns {boolean}
 */
const isGone = (row) => row["kind"] === OCCUPANT_KIND.GROUP && !docOf(String(row["uuid"]));

/**
 * Does the roster already hold this lair's residents?
 * @param {Actor.Stored} place
 * @returns {boolean}
 */
const isRolled = (place) => rosterOf(place).some((row) => isLairRow(lairPlaceOf(place), row) && !isGone(row));

/**
 * One roll of one lair; `rollLair` queues these per place.
 * @param {Actor.Stored} place
 * @param {{context: "dungeon" | "wilderness"}} options
 * @returns {Promise<LairRoll>}
 */
async function rollOnce(place, { context }) {
  const lair = lairOf(lairPlaceOf(place));
  if (!lair) return { ok: false, reason: "notLair" };
  if (isShelved(lairPlaceOf(place))) return { ok: false, reason: "shelved", text: lairWhy("shelved") };
  if (isRolled(place)) return { ok: false, reason: "rolled", text: lairWhy("rolled") };

  const monster = await lairMonster(lairPlaceOf(place));
  const plan = planFor(monster, context);
  if (!plan.ok) {
    await note(place, lair, plan);
    return { ok: false, reason: plan.reason, text: lairWhy(plan.reason, plan) };
  }
  // A template's variant is no document until it is made, so the line names the creature made of it.
  const creature = monster && "variant" in monster ? await makeVariant(monster) : monster;
  const dice = countDice(creature, { context, state: "lair" });
  const roll = await rollCount(dice.formula);
  if (!roll || !creature) {
    await note(place, lair, { reason: "invalid" });
    return { ok: false, reason: "invalid", text: lairWhy("invalid") };
  }

  // The row of a group the Judge deleted goes with the new row's write.
  const kept = rosterOf(place).filter((row) => !(isLairRow(lairPlaceOf(place), row) && isGone(row)));
  /** @type {Record<string, unknown>} */
  const changes = {
    "system.roster": [...kept, occupantRow(creature, { quantity: roll.total, formula: plan.formula, hidden: true, lair: true })],
    [`flags.${MODULE_ID}.${LAIR_KEY}.noted`]: "",
  };
  await place.update(changes);
  await postToJudges({
    content: countCard({ title: loc("speaker"), subtitle: place.name, lines: [{ name: creature.name ?? "", count: roll.total, source: dice.source, roll }] }),
    speaker: { alias: loc("speaker") },
    rolls: [roll.die],
  });
  return { ok: true, total: roll.total };
}

/** Each place's rolls, which run one at a time. */
const rolls = keyedLanes();

/**
 * Roll how many of its monster a lair holds, once, as a hidden line on its roster.
 * Refused on a compendium place and where the roster already holds the lair's
 * residents; calls for one place run one at a time.
 *
 * @param {Actor.Stored} place the lair
 * @param {object} [options]
 * @param {"dungeon"|"wilderness"} [options.context] the encounter line
 * @returns {Promise<LairRoll>}
 */
export function rollLair(place, { context = DEFAULT_CONTEXT } = {}) {
  return rolls(place.uuid, () => rollOnce(place, { context }));
}

/**
 * A lair whose residents are not on its roster yet, as the place sheet's line shows it:
 * the monster (null where it is not imported, and `monsterCite` is then the page it
 * prints on, "" where the cookbook does not know it), whether a Roll would do anything
 * and why not. Null for a place that is no lair and for one already rolled.
 * @param {Actor.Stored} place
 * @param {{context?: "dungeon"|"wilderness"}} [options]
 */
export async function lairPending(place, { context = DEFAULT_CONTEXT } = {}) {
  const lair = lairOf(lairPlaceOf(place));
  if (!lair || isRolled(place)) return null;
  const monster = await lairMonster(lairPlaceOf(place));
  const plan = planFor(monster, context);
  const shelved = isShelved(lairPlaceOf(place));
  const refused = plan.ok ? "" : lairWhy(plan.reason, plan);
  return {
    monster: monster ? { uuid: monster.uuid, name: monster.name, img: monster.img ?? "", cite: itemCite(monster) } : null,
    monsterCite: monster ? "" : monsterPage(lair.of),
    canRoll: plan.ok && !shelved,
    why: shelved ? lairWhy("shelved") : refused,
  };
}

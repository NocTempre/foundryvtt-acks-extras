// @ts-check
/**
 * A lair: a place that is the lair of one library monster. The place carries
 * `flags["acks-extras"].lair` (`{of, group, noted}`), which only this file writes:
 * `of` is the monster's cookbook id, `group` the encounter group the lair rolled
 * (once), `noted` the reason the Judges were last told nothing could be rolled.
 */
import { MODULE_ID, LAIR_LANG_PREFIX } from "./constants.mjs";
import { byCookbookIdAsync } from "./library.mjs";
import { citeOf, countTip, makeEncounter, rollEncounter } from "./group-encounter.mjs";
import { LAIR_KEY, NOT_IMPORTED, isShelved, lairOf, planLair } from "./lair-logic.mjs";
import { occupantRow } from "./place.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { docOf, escape as esc, makeLoc } from "./util.mjs";
import { keyedLanes } from "./lanes.mjs";
import { isRecord } from "./sheet-rows.mjs";

export { LAIR_KEY, isShelved, lairData, lairForCopy, lairOf, planLair } from "./lair-logic.mjs";

/** @typedef {import("./lair-logic.mjs").LairPlace} LairPlace */

/** @typedef {{of: string, group: string, noted: string}} Lair a place's lair flag */

/** @typedef {{count?: string, unit?: string}} Figures the words a refusal may carry */

/** @typedef {{reason: string} & Figures} Refusal */

/** @typedef {{ok: boolean, reason?: string, text?: string, group?: unknown, total?: number | null}} LairRoll */

const loc = makeLoc(LAIR_LANG_PREFIX);

/** The line a lair rolls on unless the caller names another: the wilderness line. */
const DEFAULT_CONTEXT = "wilderness";

/** @typedef {import("./library.mjs").LibraryDoc} LibraryDoc */

/**
 * A place document as `lair-logic.mjs` reads it, whose `getFlag` takes any scope and key.
 * @param {Actor.Stored} place
 * @returns {LairPlace}
 */
const lairPlaceOf = (place) => /** @type {LairPlace} */ (/** @type {unknown} */ (place));

/**
 * What a lair's monster allows on one encounter line (`planLair`), a monster with no type read as typeless.
 * @param {LibraryDoc | null} monster
 * @param {"dungeon" | "wilderness"} context
 * @returns {ReturnType<typeof planLair>}
 */
const planFor = (monster, context) => planLair(monster ? { type: monster.type ?? "" } : null, context);

/**
 * The library's own actor of the monster a place is the lair of, or null where
 * it is not imported.
 * @param {LairPlace | null} place
 * @returns {Promise<LibraryDoc | null>}
 */
export async function lairMonster(place) {
  const of = lairOf(place)?.of;
  if (!of) return null;
  return byCookbookIdAsync("Actor", of, { original: true });
}

/**
 * The words for a refusal: why a lair made no group, "" for a monster that is not imported.
 * @param {string} reason
 * @param {Figures} [figures]
 * @returns {string}
 */
export function lairWhy(reason, { count = "", unit = "" } = {}) {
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
 * The group a lair holds, or null where it holds none or the Judge deleted it.
 * @param {Lair | null} lair
 * @returns {ReturnType<typeof docOf>}
 */
const heldGroup = (lair) => (lair?.group ? docOf(lair.group) : null);

/**
 * The first stack a group document holds, or undefined.
 * @param {unknown} group
 * @returns {Record<string, unknown> | undefined}
 */
function firstStackOf(group) {
  const system = isRecord(group) ? group["system"] : undefined;
  const stacks = isRecord(system) ? system["stacks"] : undefined;
  /** @type {unknown[]} */
  const held = Array.isArray(stacks) ? stacks : [];
  const first = held[0];
  return isRecord(first) ? first : undefined;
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
 * The place's roster without the rows of the lair's previous group and of the new one.
 * @param {Actor.Stored} place
 * @param {string} previous the uuid the lair held
 * @param {string | null} current the new group's uuid
 * @returns {Record<string, unknown>[]}
 */
function keptRoster(place, previous, current) {
  /** @type {unknown} */
  const system = place.system;
  const roster = isRecord(system) ? system["roster"] : undefined;
  /** @type {unknown[]} */
  const rows = Array.isArray(roster) ? roster : [];
  return rows.map(plainRow).filter((row) => row["uuid"] !== previous && row["uuid"] !== current);
}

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
  const held = heldGroup(lair);
  if (held) return { ok: false, reason: "rolled", group: held, text: lairWhy("rolled") };

  const monster = await lairMonster(lairPlaceOf(place));
  const plan = planFor(monster, context);
  if (!plan.ok) {
    await note(place, lair, plan);
    return { ok: false, reason: plan.reason, text: lairWhy(plan.reason, plan) };
  }

  const group = await makeEncounter(/** @type {Actor} */ (/** @type {unknown} */ (monster)));
  const stackKey = firstStackOf(group)?.["key"];
  const rolled = group && typeof stackKey === "string" ? await rollEncounter(group, stackKey, { context, state: "lair" }) : { ok: false, reason: "made" };
  if (!group || !rolled.ok) {
    // A group that rolled nothing is not left behind to answer for a lair.
    await group?.delete();
    const reason = rolled.reason === "side" ? "invalid" : "failed";
    await note(place, lair, { reason });
    return { ok: false, reason, text: lairWhy(reason) };
  }

  // The previous group's row stays on the roster after the Judge deleted it; it goes with the new row's write.
  /** @type {Record<string, unknown>} */
  const changes = {
    "system.roster": [...keptRoster(place, lair.group, group.uuid), occupantRow(group, { hidden: true })],
    [`flags.${MODULE_ID}.${LAIR_KEY}.group`]: group.uuid,
    [`flags.${MODULE_ID}.${LAIR_KEY}.noted`]: "",
  };
  await place.update(changes);
  return { ok: true, group, total: rolled.total ?? null };
}

/** Each place's rolls, which run one at a time. */
const rolls = keyedLanes();

/**
 * Roll a lair's encounter once. Refused on a compendium place and where the place
 * already holds a group that still exists; calls for one place run one at a time.
 * The caller is a GM's window, since the place and the group are world documents.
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
 * The words a lair's Roll button carries: why it would do nothing, or "".
 * @param {{shelved: boolean, held: boolean, plan: ReturnType<typeof planLair>}} state
 * @returns {string}
 */
function whyNot({ shelved, held, plan }) {
  if (shelved) return lairWhy("shelved");
  if (held) return lairWhy("rolled");
  return plan.ok ? "" : lairWhy(plan.reason, plan);
}

/**
 * What the location sheet shows of a lair: its monster, its group with its count,
 * whether the place is shelved, and whether a Roll would do anything and why not.
 * `monsterCite` is the page the monster prints on, read only while the monster is
 * not imported ("" otherwise, and where the cookbook does not know it). Null for a
 * place that is no lair.
 * @param {Actor.Stored} place
 * @param {{context?: "dungeon"|"wilderness"}} [options]
 */
export async function lairState(place, { context = DEFAULT_CONTEXT } = {}) {
  const lair = lairOf(lairPlaceOf(place));
  if (!lair) return null;
  const monster = await lairMonster(lairPlaceOf(place));
  const held = heldGroup(lair);
  const plan = planFor(monster, context);
  const shelved = isShelved(lairPlaceOf(place));
  const stack = firstStackOf(held);
  const rolled = isRecord(stack?.["rolled"]) ? stack["rolled"] : undefined;
  return {
    monster: monster ? { uuid: monster.uuid, name: monster.name, cite: citeOf(monster) } : null,
    monsterCite: monster ? "" : monsterPage(lair.of),
    group: held ? { uuid: held.uuid, name: held.name, total: rolled?.["total"] ?? null, tip: stack ? countTip(stack, monster ?? undefined) : "" } : null,
    shelved,
    canRoll: plan.ok && !held && !shelved,
    why: whyNot({ shelved, held: Boolean(held), plan }),
  };
}

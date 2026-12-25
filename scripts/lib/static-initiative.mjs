// @ts-check
/* global Hooks, game */
/**
 * Who rolls initiative again in a fight whose initiative is kept (JJ 393). The
 * system's own Initiative persistence setting keeps every count from round to
 * round; this empties the counts of those a chosen rule names as a round opens,
 * so the tracker's Roll All rolls for them alone and a hand can still type any
 * count back. With the system's setting on anything else it does nothing.
 */
import { automated } from "./automations.mjs";
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { notifyGuidance } from "./notify.mjs";
import { groupHolds, storedGroups } from "./patches/initiative-card.mjs";
import { ACTOR_TYPE } from "./vocab.mjs";
import { isPrimaryGM, makeLoc } from "./util.mjs";

/** World setting: who rolls again. */
export const SETTING_STATIC_INITIATIVE = "staticInitiative";

/** The rules, in the page's order; `none` is the page's plain kept initiative. */
export const STATIC_RULES = Object.freeze(["none", "ends", "downed", "casters"]);

/** The combat's flag: the player characters still up as the round before opened. */
const UP_FLAG = "staticUp";

const STATIC_PREFIX = `${LANG_PREFIX}.staticInitiative`;
const loc = makeLoc(STATIC_PREFIX);

/** @typedef {{id: string | null, initiative: number | null, isDefeated?: boolean, name?: string | null, token?: {id?: string | null} | null, actor?: {type?: string, hasPlayerOwner?: boolean, system?: {hp?: {value?: unknown}}} | null}} Row */

/**
 * The rule in force: the setting's, while the system keeps initiative.
 * @returns {string}
 */
function ruleInForce() {
  const settings = /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings);
  return settings.get("acks", "initiativePersistence") === "keep" ? String(settings.get(MODULE_ID, SETTING_STATIC_INITIATIVE)) : "none";
}

/**
 * The rows that rolled with this one: its group's in the tracker, or itself.
 * @param {Row} row
 * @param {Row[]} rows
 * @param {unknown[]} groups
 * @returns {Row[]}
 */
function rolledWith(row, rows, groups) {
  const group = groups.find((g) => groupHolds(g, row.token?.id ?? ""));
  return group ? rows.filter((r) => groupHolds(group, r.token?.id ?? "")) : [row];
}

/**
 * Who rolls again as a round opens.
 * @param {string} rule
 * @param {Row[]} rows  the fight's rows
 * @param {{groups?: unknown[], fallen?: boolean}} [of]  the tracker's groups, and whether a player character has gone down since the round before opened
 * @returns {Row[]}
 */
export function rollsAgain(rule, rows, { groups = [], fallen = false } = {}) {
  const acted = rows.filter((r) => r.initiative !== null && !r.isDefeated);
  if (rule === "downed") return fallen ? acted : [];
  if (rule !== "ends") return [];
  // Turn order breaks a tie, so the rows stay in the order they were given.
  const [first] = acted;
  const last = acted.at(-1);
  return first && last ? [...new Set([first, last].flatMap((r) => rolledWith(r, acted, groups)))] : [];
}

/**
 * The player characters still up: not marked defeated, with a hit point left.
 * @param {Row[]} rows
 * @returns {string[]}
 */
export const stillUp = (rows) => rows.flatMap((r) => (r.id && r.actor?.type === ACTOR_TYPE.character && r.actor.hasPlayerOwner && !r.isDefeated && Number(r.actor.system?.hp?.value) > 0 ? [r.id] : []));

/**
 * Empty these rows' counts and tell the Judge who rolls.
 * @param {Combat.Implementation} combat
 * @param {Row[]} rows
 * @returns {Promise<void>}
 */
async function rollAgain(combat, rows) {
  if (!rows.length) return;
  await combat.updateEmbeddedDocuments("Combatant", rows.map((r) => ({ _id: r.id, initiative: null })));
  notifyGuidance("info", loc("again", { names: rows.map((r) => r.name ?? "").join(", ") }));
}

/**
 * A round opened: empty the counts the rule names, and hold who is up for the next.
 * @param {Combat.Implementation} combat
 * @param {string} rule
 * @param {boolean} played  whether a round came before it
 * @returns {Promise<void>}
 */
async function onRound(combat, rule, played) {
  const rows = /** @type {Row[]} */ (/** @type {unknown} */ (combat.turns));
  /** @type {unknown} */
  const held = combat.flags[MODULE_ID]?.[UP_FLAG];
  const up = stillUp(rows);
  const fallen = Array.isArray(held) && held.some((id) => !up.includes(String(id)));
  if (rule === "downed") await combat.update(/** @type {Combat.UpdateData} */ ({ flags: { [MODULE_ID]: { [UP_FLAG]: up } } }));
  if (played) await rollAgain(combat, rollsAgain(rule, rows, { groups: storedGroups(combat), fallen }));
}

/** Listen for a round opening and for a caster declaring a spell in the tracker. */
export function installStaticInitiative() {
  const failed = (/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | kept initiative could not be rolled again`, error);
  };
  Hooks.on("combatTurnChange", automated("staticInitiative", (combat, prior, current) => {
    if (current.round <= prior.round || !isPrimaryGM()) return;
    const rule = ruleInForce();
    if (rule !== "none") onRound(combat, rule, prior.round > 0).catch(failed);
  }));
  Hooks.on("updateCombatant", (combatant, changes) => {
    const flags = /** @type {{acks?: {prepareSpell?: unknown}} | undefined} */ (changes.flags);
    if (flags?.acks?.prepareSpell !== true || combatant.initiative === null || !isPrimaryGM() || ruleInForce() !== "casters") return;
    const combat = combatant.parent;
    if (combat.started) rollAgain(combat, [/** @type {Row} */ (/** @type {unknown} */ (combatant))]).catch(failed);
  });
}

/**
 * Say what the setting still needs where it was picked with the system not keeping initiative.
 * @param {string} rule
 */
export function staticInitiativePicked(rule) {
  const settings = /** @type {{get: (scope: string, key: string) => unknown}} */ (game.settings);
  if (rule !== "none" && game.user.isGM && settings.get("acks", "initiativePersistence") !== "keep") notifyGuidance("warn", loc("needsKeep"));
}

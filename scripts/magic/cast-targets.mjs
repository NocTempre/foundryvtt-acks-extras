// @ts-check
/**
 * The targets on a cast's card: built from what was picked, added after the cast, and the
 * throws written for them.
 */
import { MODULE_ID } from "./constants.mjs";
import { rowsOf, rowsForMode, rowNeedsThrow, savedAfterThrow, spellSaves, saveGoverns, keyedRows, aimedAtSelf, resistedDamage, awaitsFail, castAt, rowAt } from "./cast-rows.mjs";
import { castAbilitiesOf, castSaveParts } from "./cast-ability-use.mjs";
import { roundsCount, roundsFormulaOf } from "./cast-life.mjs";
import { requestApply, entryId } from "./cast-apply.mjs";
import { cardOf, updateEntry, addTargets, newTargetKey } from "./cast-card.mjs";
import { isModRow, ownSaveRows, spellSaveParts } from "./cast-mods.mjs";
import { modResisted } from "./cast-spared.mjs";
import { waitingInstances, instancesState, splitFor, pendingRequests } from "./cast-throw.mjs";
import { kindOf, rowOpens, rowResisted, livesKind, entryOf } from "./cast-kinds.mjs";
import { targetGate } from "./cast-gates.mjs";
import { byCookbookId, libraryTwinReady } from "../lib/library.mjs";
import { actorToken } from "../lib/patches/attack-throw.mjs";
import { racesReady } from "../lib/actor-read.mjs";
import { spellOfUuid } from "./item-spell.mjs";
import { castGateExtrasOf, rollResist, saveOf } from "./cast-figures.mjs";

/** @typedef {import("./cast-spell.mjs").LetIn} LetIn */
/** @typedef {import("./cast-spell.mjs").TokenRead} TokenRead */

/** The world lookups the rows and the twin need. */
const worldLookups = () => ({ byCookbookId, fromUuidSync: (/** @type {unknown} */ uuid) => fromUuidSync(/** @type {*} */ (uuid)) });

/** A target as the card keeps it. */
const targetOf = (/** @type {*} */ token) => ({ uuid: token.uuid, name: token.name || token.actor?.name || "" });

/**
 * A token's gate for each row a cast opens, whether a Judge let it in (`allowed`, token uuids), and in `passed` what its target keeps of that.
 * @param {TokenRead} token
 * @param {Array<{key: string, row: import("./cast-rows.mjs").SpellRow}>} entered
 * @param {{extras: import("./cast-gates.mjs").GateExtras, level: number|null, allowed: string[]|undefined}} from
 * @returns {{gates: Record<string, ReturnType<typeof targetGate>>, letIn: boolean, passed: {allowed?: LetIn}}}
 */
function gatesOf(token, entered, { extras, level, allowed = [] }) {
  const letIn = allowed.includes(token.uuid);
  const read = entered.map(({ key, row }) => ({ key, row, gate: targetGate({ actor: token.actor, extras, row: /** @type {*} */ (row), level, allowed: letIn }) }));
  const past = read.filter(({ row, gate }) => gate.allowed && !aimedAtSelf(row));
  const why = past[0]?.gate.allowed;
  return { gates: Object.fromEntries(read.map(({ key, gate }) => [key, gate])), letIn, passed: why ? { allowed: { ...why, rows: past.map(({ key }) => key) } } : {} };
}

/**
 * The targets, each with the resist it rolled, and the entries each row opens:
 * a thrown row waits for its throw and the rest wait for their application.
 * Targets the cast is aimed at take the rows that are not the caster's own;
 * the caster, where a row is, takes the rest.
 *
 * `extras` are the gates' figures (`castGateExtrasOf`) and the card's caster level
 * is the level they are read at. A condition row that lasts a number of rounds
 * opens its entry with `life {kind, count, formula, detail}`, the formula rolled
 * once for that target's record (`count` null where it is blank or will not
 * roll). A target a row's gate leaves unaffected has the
 * entry `{state: "exempt", gate}` for that row, a thrown row's included: nothing
 * is rolled, written or recorded for it. A target the spell's gate leaves with
 * no save keeps the failed resist that says so (`rollResist`). The caster's own
 * target is gated by none. With no `extras` nothing is gated. `saveParts` are
 * the caster's abilities' parts on each target's save (`castSaveParts`), with the
 * spell's own save modifier where the seat switched it on (`spellSaveParts`).
 * `items` is the weapon picked for each holder, by token uuid: a row of a kind that
 * names a weapon opens that holder's entry with it. `allowed` are the token uuids a Judge let in past the gates;
 * the target's `allowed` keeps the reason it was refused for and the `rows` that refused it.
 * @param {{rows: import("./cast-rows.mjs").KeyedRow[], [key: string]: unknown}} from
 */
export async function buildTargets({ tokens, card, rows, save, situational, caster, casterToken = null, randomID, extras = null, saveParts = [], items = {}, allowed = [] }) {
  /** @type {*} */
  const targets = {};
  /** @type {*} */
  const entries = {};
  const rolls = [];
  const level = /** @type {*} */ (card).casterLevel?.value ?? null;
  const opens = (/** @type {*} */ r) => (isModRow(r) ? r.blank !== true : kindOf(r.type) ? rowOpens(r) : r.total != null);
  const open = rows.filter(({ key }) => /** @type {*} */ (card).rows[key] && opens(/** @type {*} */ (card).rows[key]));
  // A thrown row's entry opens at its throw, so it is listed with the rows that open one only to be marked exempt.
  const entered = rows.filter(({ key, row }) => /** @type {*} */ (card).rows[key] && (opens(/** @type {*} */ (card).rows[key]) || (rowNeedsThrow(row) && /** @type {*} */ (card).rows[key].blank !== true)));
  const hasSelf = rows.some(({ row }) => aimedAtSelf(row));
  // A condition that lasts a number of rounds opens with its count rolled, once for this target's record and shown on the card; a formula the import left blank, or one that will not roll, opens with no count.
  const opened = async (/** @type {*} */ row) => {
    if (!livesKind(row.type) || row.lasts !== "rounds" || awaitsFail(row)) return {};
    const formula = roundsFormulaOf(row);
    const none = { life: { kind: "rounds", count: null, formula } };
    if (!formula) return none;
    try {
      const roll = await new Roll(formula).evaluate();
      const count = roundsCount(roll.total);
      if (count == null) return none;
      rolls.push(roll);
      return { life: { kind: "rounds", count, formula, detail: String(roll.result ?? roll.total) } };
    } catch {
      return none;
    }
  };
  const add = async (/** @type {string} */ key, /** @type {*} */ target, /** @type {*} */ forRow, gates = null, actor = null, pick = null) => {
    targets[key] = target;
    for (const { key: rowKey, row } of entered) {
      if (!forRow(row)) continue;
      /** @type {*} */
      const gate = gates?.[rowKey];
      if (gate && !gate.affected) entries[entryId(key, rowKey)] = { state: "exempt", gate: gate.why };
      else if (open.some((o) => o.key === rowKey) && !rowNeedsThrow(row)) entries[entryId(key, rowKey)] = { state: "pending", ...(await opened(row)), ...entryOf(row, actor, pick) };
    }
  };
  // A save is rolled only where it governs an entry this cast opens on the target: a damage, heal, condition or modifier row (`modResisted`) that the target takes, no
  // throw decides, no gate exempts and no `none` effect frees from it. A willing recipient's modifier, the caster's own row, a thrown row and a row that is only a card line (its type opens no entry, or its figure was left unread) call for none.
  const saves = spellSaves(save);
  // What the save resists is read from the spell's rows for the mode and picks, as the relay reads it, so a defense joins the throw the same way on both clients.
  const damage = resistedDamage(rows);
  for (const token of /** @type {*} */ (tokens)) {
    const { gates, letIn, passed } = gatesOf(token, entered, { extras: /** @type {*} */ (extras), level, allowed: /** @type {*} */ (allowed) });
    const resists = (/** @type {*} */ { row, key }) => (isModRow(row) ? modResisted(row, /** @type {*} */ (save)) : rowResisted(row, token.actor) && !aimedAtSelf(row) && saveGoverns(row, save)) && /** @type {*} */ (gates)[key].affected;
    const resisting = saves && (open.some((r) => !rowNeedsThrow(r.row) && resists(r)) || entered.some((r) => savedAfterThrow(r.row) && resists(r)));
    const made = resisting
      ? await rollResist(token.actor, save, situational, { against: /** @type {*} */ (caster ? { actor: caster, token: casterToken } : null), bearerToken: token, damage: /** @type {*} */ (damage), parts: /** @type {*} */ (saveParts), ownRows: /** @type {*} */ (ownSaveRows(rows, { level, label: /** @type {*} */ (card).spellName, cite: /** @type {*} */ (card).cite })), gate: /** @type {*} */ (targetGate({ actor: token.actor, extras: /** @type {*} */ (extras), level, allowed: letIn })) })
      : { resist: null, roll: null };
    if (made.roll) rolls.push(made.roll);
    await add(newTargetKey(/** @type {*} */ (randomID)), { ...targetOf(token), resist: made.resist, ...passed }, (/** @type {*} */ row) => !aimedAtSelf(row), /** @type {*} */ (gates), token.actor, /** @type {*} */ (items)?.[token.uuid] ?? null);
  }
  if (hasSelf && caster) await add(newTargetKey(/** @type {*} */ (randomID)), { uuid: /** @type {*} */ (caster).uuid, name: /** @type {*} */ (caster).name, self: true, resist: null }, aimedAtSelf, null, /** @type {*} */ (caster));
  return { targets, entries, rolls };
}

/** The card's targets a throw can be aimed at: every one but the caster's own. */
export const aimedKeys = (/** @type {*} */ card) => Object.entries(card.targets).filter(([, t]) => !t.self).map(([k]) => k);

/**
 * How a thrown row's throws are dealt among the card's targets, by target key, each with at least one. A target the row's gate exempts is
 * thrown at never: the default split deals only among the others, and a throw a typed split assigns to an exempt target is spent.
 * @param {*} card
 * @param {string} rowKey
 * @param {Record<string, unknown>|null} [typed]  the seat's split, by token uuid
 * @returns {Record<string, number>}
 */
export function dealThrows(card, rowKey, typed = null) {
  const keys = aimedKeys(card);
  const count = card.rows[rowKey].count.value;
  const open = keys.filter((k) => card.entries[entryId(k, rowKey)]?.state !== "exempt");
  const dealt = count > 1 && typed ? splitFor(count, keys, typed, keys.map((k) => card.targets[k].uuid)) : splitFor(count, open, null);
  return Object.fromEntries(open.map((k) => [k, dealt[k] ?? 0]).filter(([, n]) => /** @type {*} */ (n) > 0));
}

/**
 * The spell of a card and the keyed row it names, from the caster's own spell, read at the card's invocation level (`castAt`), once the spell's library twin is held.
 * @param {*} card
 * @param {*} rowKey
 */
export async function rowOfCard(card, rowKey) {
  const spell = spellOfUuid(card.spellUuid);
  const caster = fromUuidSync(card.casterUuid);
  await libraryTwinReady(/** @type {*} */ (spell));
  const found = spell ? keyedRows(rowsOf(spell, worldLookups()).rows).find((/** @type {*} */ r) => r.key === rowKey) : null;
  const keyed = found ? { ...found, row: rowAt(found.row, /** @type {*} */ (castAt(card))) } : null;
  return { spell, caster, keyed };
}

/**
 * Write a throw's result to the card: a target the card did not have yet is added
 * with the row's throws allocated to it, and the entry and the card row's figures
 * follow. Run on the client that can edit the card, for its own throw or, from the
 * write relay, for a seat's.
 *
 * @param {*} message  the cast card's chat message
 * @param {object} o
 * @param {string|null} [o.targetKey]  the card's target, or null to add the token as a new one
 * @param {string} o.rowKey
 * @param {object} o.token  the token a new target is made from
 * @param {object[]} o.instances  the instances as the throws left them
 * @param {object} [o.row]  the damage roll's figures to merge into the card's row
 * @param {object|null} [o.allowed]  why a new target a Judge let in was refused
 * @returns {Promise<{targetKey: string, entry: object}>}
 */
export async function writeThrown(message, { targetKey = null, rowKey, token, instances, row = {}, allowed = null }) {
  const key = targetKey || newTargetKey();
  if (!targetKey) {
    await addTargets(message, { [key]: { ...targetOf(token), resist: null, ...(allowed ? { allowed } : {}) } }, {});
    await message.update({ [`flags.${MODULE_ID}.castCard.allocation.${rowKey}.${key}`]: instances.length });
  }
  const entry = { state: instancesState(instances), instances };
  await updateEntry(message, entryId(key, rowKey), entry);
  if (Object.keys(row).length) await message.update({ [`flags.${MODULE_ID}.castCard.rows.${rowKey}`]: { ...cardOf(message).rows[rowKey], ...row } });
  return { targetKey: key, entry };
}

/**
 * The targets and entries a posted card's cast opens on tokens, read from the spell's rows at the card's own levels,
 * and those rows.
 * @param {*} card
 * @param {{spell: object, caster: object, tokens: TokenRead[], allowed?: string[]}} from  `allowed` as `buildTargets` takes it
 */
export async function targetsBuilt(card, { spell, caster, tokens, allowed = [] }) {
  await racesReady();
  const kept = rowsForMode(rowsOf(spell, worldLookups()).rows, card.mode, card.picks, /** @type {*} */ (castAt(card)));
  const built = await buildTargets({ tokens, allowed, card, rows: kept, save: card.save, situational: card.situational, caster, casterToken: actorToken(caster), extras: castGateExtrasOf(spell, worldLookups(), /** @type {*} */ (castAt(card))), saveParts: [...castSaveParts(castAbilitiesOf(caster, spell, worldLookups(), card.mode)), ...spellSaveParts(saveOf(spell, worldLookups()), { level: card.casterLevel?.value ?? null, applied: card.saveMod === true, label: card.spellName })] });
  return { built, kept };
}

/**
 * Build a card's targets from the given tokens and apply what is pending on them.
 * Run on the client that can edit the card: the card's own, or the GM's for a seat
 * that owns the caster (`magicCastWrite`), with the presser's tokens as the
 * argument since targets are per client.
 *
 * @param {*} message  the cast card's chat message
 * @param {object[]} tokens  token documents with an actor
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function applyTargetsFrom(message, tokens) {
  const card = cardOf(message);
  const { spell, caster } = await rowOfCard(card, "");
  if (!spell || !caster) return { ok: false, reason: "noCard" };
  const { built, kept } = await targetsBuilt(card, { spell, caster, tokens: /** @type {*} */ (tokens) });
  // A thrown row waits for its throw at each target, as one cast at them would.
  const seated = { ...card, targets: built.targets, entries: built.entries };
  const splits = Object.fromEntries(kept.filter(({ key, row }) => rowNeedsThrow(row) && card.rows[key]?.count?.value != null).map(({ key }) => [key, dealThrows(seated, key)]));
  for (const [key, split] of Object.entries(splits)) for (const [k, n] of Object.entries(split)) /** @type {*} */ (built.entries)[entryId(k, key)] = { state: "throw", instances: waitingInstances(n) };
  await addTargets(message, built.targets, built.entries);
  if (Object.keys(splits).length) await message.update({ [`flags.${MODULE_ID}.castCard.allocation`]: splits });
  const fresh = cardOf(message);
  for (const targetKey of Object.keys(built.targets)) {
    const requests = pendingRequests(fresh, targetKey);
    if (requests.length) await requestApply(message, targetKey, requests);
  }
  return { ok: true };
}

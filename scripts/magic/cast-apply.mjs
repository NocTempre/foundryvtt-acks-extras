/* global game, ui, fromUuid, fromUuidSync, Roll */
/**
 * Applying a cast: what one rolled amount does to one target, whichever client
 * writes it. The amount is the roll, the save's fraction, the target's defenses
 * against the row's own types, then one rounding (`lib/hp-logic.mjs`
 * `amountAfter`, `lib/defenses.mjs`) and goes to `adjustHp`; a condition is a
 * record of its own on the target, the effect Foundry builds for it (`spell-effect.mjs`); a failed save runs
 * lib's loss path first, so the cast's own grant is never the thing lifted.
 *
 * A seat writes the targets it owns itself. Any other target is written by the
 * GM's client, which a seat reaches through the `magicCastApply` handler on
 * lib's socket transport. That handler authorizes against the server-attested
 * `requestUserId`, checks the request against the cast card and the caster's
 * spell (`checkApplyRequest`, pure), and builds every record from the spell's
 * own rows for the card's mode and picks, never from the request and never from
 * the card's display rows, on whichever client writes. The cast card is the
 * anchor: an entry already written or in flight is refused, so a repeated press
 * applies once. With no GM connected the entry stays pending with its Apply
 * press.
 *
 * The target gates (`cast-gates.mjs`) are recomputed on the writing client from
 * the spell's figures and the card's caster level: the relay refuses an entry the
 * gate exempts (`exempt`), whatever the card holds, and a target that makes no
 * save takes every row as on a failed save, whatever resist the card carries.
 * An entry in state `exempt` is never open, so nothing is rolled, written or
 * recorded for it.
 *
 * A condition row that lasts a next turn or a rolled number of rounds
 * (`cast-life.mjs`) is timed on the writing client from the spell's own row: the
 * rolled count travels in the request and the relay holds it to the formula's
 * reach (`badRounds`), and whether the bearer is a combatant of a begun fight is
 * read there (`deps.fight`), never from the request.
 *
 * A row with no amount of its own (ignite, a condition granted or lifted, a slay,
 * a destroyed weapon) is written through one dispatch, `applyKind`, keyed by its
 * type beside `cast-kinds.mjs`'s card and entry table; an Undo takes back what
 * the entry stored (hit points, records, lifted effects, a destroyed mark).
 *
 * A target's modifier and ward entries are one group: one request writes one
 * buff record (`cast-mods.mjs`) that every entry of the group names, and Undo on
 * one of them takes the record off for all.
 *
 * The card's flag (`cast-card.mjs`) keeps what each entry did, and Undo puts the
 * hit points back and deletes the records by id, only those the cast itself
 * wrote on that target (the spell-effect mark's `castId` and `casterUuid` are the
 * card's). The target's owner undoes an entry where that seat can write both the
 * target and the card; otherwise the GM's client does it through the
 * `magicCastUndo` handler (`checkUndoRequest`, pure), for the target's owner or
 * for the card's author who owns the caster. A request from a seat that does not
 * own the target reaches only what the card's own figures bound: hit points that
 * stand where the entry left them and within the row's reach, and the cast's own
 * records.
 *
 * A damage entry meets the defenses of the actor the writing client resolves,
 * read there and then; the types and the extraordinary mark are the spell's own
 * row's, never the card's or the request's. A heal takes no defense stage. A case
 * the module does not compute is the Judge's: no amount is written and the entry
 * keeps the defense it names.
 */
import { MODULE_ID, FLAG_SPELL } from "./constants.mjs";
import { amountAfter, HP_MODE } from "../lib/hp-logic.mjs";
import { STATUS_TEMPORARY } from "../lib/constants.mjs";
import { holdOnce } from "../lib/hold-once.mjs";
import { throwsSet } from "../lib/throws.mjs";
import { numOrNull } from "../lib/util.mjs";
import { actorDefenseRead, defenseStage } from "../lib/defenses.mjs";
import { rowsOf, rowsForMode, castAt, rowNeedsThrow, savedAfterThrow, throwLeader, throwLanded, saveFractionOf, damageOfRow, resistedDamage, awaitsFail, CAST_MODES } from "./cast-rows.mjs";
import { spellEffectData, spellEffectOf } from "./spell-effect.mjs";
import { isModRow, modParts, modRecordData } from "./cast-mods.mjs";
import { appliesAnyway, modEntry, withSpared } from "./cast-spared.mjs";
import { liftPlan, isDestroyed, chosenWeapon, takesTargets } from "./cast-kinds.mjs";
import { targetCount } from "./cast-range.mjs";
import { lastsOnClock, rowDuration } from "./cast-duration.mjs";
import { actorAlignment, creatureKinds, pastHealing, racesReady } from "../lib/actor-read.mjs";
import { saveSucceeds } from "../lib/saves.mjs";
import { formulaBounds } from "../lib/dice-bounds.mjs";
import { instanceCount, assignedOf } from "./cast-instances.mjs";
import { targetGate, noSaveResist } from "./cast-gates.mjs";
import { lifeOf, lifeEntry, roundsBounds, roundsFormulaOf, hasLife, readsFight } from "./cast-life.mjs";
import { heldFight } from "./cast-fight.mjs";
import { anchorsNeeded } from "./cast-recur.mjs";
import { undoableEntry } from "./cast-card.mjs";
import { dispelEntry, endsClaim, setEnds } from "./cast-dispel.mjs";
import { applySet, carriedChange, handTotal, setClaim, setRefusal, withinReach } from "./cast-amount.mjs";
import { TEMPORARY, applyTemporary, setTemporaryEntry } from "./cast-temporary.mjs";
import { spellOfUuid } from "./item-spell.mjs";
import { splitPowerUuid } from "./power-uuid.mjs";

/** The relay's handler name on lib's socket transport. */
export const CAST_APPLY_HANDLER = "magicCastApply";

/** The undo relay's handler name on lib's socket transport. */
export const CAST_UNDO_HANDLER = "magicCastUndo";

/** The write relay's handler name on lib's socket transport: a card write a seat that cannot edit the card asks the GM's client for. */
export const CAST_WRITE_HANDLER = "magicCastWrite";

/** The ops the write relay carries, in its payload's `op`. */
export const WRITE_OPS = Object.freeze({ throw: "throw", targets: "targets", revert: "revert" });

/** The id of one entry of the card: a target's key and a row's key. */
export const entryId = (targetKey, rowKey) => `${targetKey}_${rowKey}`;

/** The states an entry may be applied from. */
const OPEN_STATES = Object.freeze(["pending", "throw", undefined]);

/** @typedef {{state?: string, rolled?: number, critical?: boolean, applied?: number, steps?: object[], [key: string]: unknown}} Hit One thrown instance of an entry. */

/** Entries being applied on this window, by message and id: a second press before the first lands passes them by. */
const inFlight = new Set();

/**
 * The bounds an amount may fall in. A thrown row keeps the system's floor of
 * one and a critical hit doubles its dice, so its ceiling is doubled; a row
 * with no throw has neither.
 *
 * @param {{formula: string}} spec  a roll spec
 * @param {{critical?: boolean, thrown?: boolean}} o
 * @param {(formula: string) => {min: number, max: number}|null} boundsOf  the extremes of a formula, null where it cannot be read
 * @returns {{min: number, max: number}|null} null where the spec has no formula or its formula cannot be read
 */
export function damageBounds(spec, { critical = false, thrown = false } = {}, boundsOf) {
  if (!spec?.formula) return null;
  const bounds = boundsOf(spec.formula);
  if (!bounds) return null;
  const { min, max } = bounds;
  if (!thrown) return { min, max };
  return { min: Math.max(1, min), max: critical ? max * 2 : max };
}

/**
 * The amount one entry applies: the roll through the target's save, with what
 * each step did. A row whose save leaves a figure the module cannot compute is
 * the Judge's (`judge`), and a row with a throw is not saved against (the
 * throw was its resist) unless it states a save effect of its own. An amount
 * the row multiplies against the target's kinds is multiplied next. A damage row then meets the target's defenses against
 * its own types and extraordinary mark; a heal row meets none. A defense case
 * the module does not compute is also the Judge's, and answers the defense it
 * names as `defense`, with the steps taken before it.
 *
 * @param {object} row  the spell's own row
 * @param {object} card
 * @param {object|null} resist
 * @param {number} rolled
 * @param {{sources?: object[], figures?: object, kinds?: Set<string>}} [defenses]  the target's defenses (`actorDefenses`), resistance's figures (`defenseFigures`) and its creature kinds (`creatureKinds`); absent, the target meets none
 * @returns {{judge: boolean, saved: boolean|null, fraction: number|null, rolled: number, applied: number|null, steps: object[], defense?: object}}
 */
export function amountOf(row, card, resist, rolled, defenses = {}) {
  const made = savedOn(row, card, rowNeedsThrow(row) && !savedAfterThrow(row) ? null : resist);
  if (made.fraction === null) return { judge: true, saved: made.saved, fraction: null, rolled, applied: null, steps: [] };
  const stage = row?.type === "heal" || !defenses.sources ? null : defenseStage(defenses.sources, damageOfRow(row), defenses.figures ?? {});
  const out = amountAfter(rolled, { fraction: made.fraction, stages: [versusStage(row, defenses.kinds), stage] });
  if (out.judge) return { judge: true, saved: made.saved, fraction: made.fraction, rolled, applied: null, steps: out.steps, defense: defenseOf(out.judge) };
  return { judge: false, saved: made.saved, fraction: made.fraction, rolled, applied: out.applied, steps: out.steps };
}

/** How many times over a row's amount lands on a creature of the kinds it names; 1 where it names none. */
const timesOf = (row) => (row.timesVs?.kinds?.length && Number(row.timesVs.times) > 0 ? Number(row.timesVs.times) : 1);

/** The stage that multiplies a row's amount against a target of one of its kinds, or null. */
const versusStage = (row, kinds) => (timesOf(row) !== 1 && row.timesVs.kinds.some((kind) => kinds?.has(kind)) ? { key: "versus", factor: timesOf(row) } : null);

/** What a target's resist leaves of one row of a card's cast (`saveFractionOf`). */
const savedOn = (row, card, resist) => saveFractionOf(row, card.save, resist);

/** How long one row of a card's cast stands (`rowDuration`). */
const standsFor = (row, cast, card) => rowDuration(row, cast, card.casterLevel?.value);

/** Does this row land with another row's throw that has not landed on the target? */
const leaderOut = (rows, row, card, targetKey) => {
  const leader = throwLeader(rows, row);
  return Boolean(leader) && !throwLanded(card.entries?.[entryId(targetKey, leader?.key)]);
};

/** What an entry keeps of a judge stage to name the defense: `{label, band, types, source, cite, why}`. */
const defenseOf = ({ label, band, types, source, cite, why }) => ({ label, band, types: [...(types ?? [])], source, cite: cite ?? null, ...(why ? { why } : {}) });

/**
 * The condition records one condition row leaves on one target: one per
 * condition the row names, or one status-free record for an `anchor`. A
 * condition's record is the effect Foundry builds for it: `built` holds, by
 * status id, what `statusEffectData` returned (`lib/held-condition.mjs`), and a
 * record takes that entry's brought statuses and its `system.changes` whole.
 * A status `built` has no answer for is written as its own status alone. `row`
 * is the spell's own row and `key` its key in the
 * cast; `duration` is the one this client computed or recomputed, never the card's.
 * A row that lasts a next turn or a number of rounds takes its `life`
 * (`cast-life.mjs` `lifeOf`) instead: the clock of one round or the rolled
 * rounds, and lib's turn flag where the bearer holds a turn in a begun fight; a
 * life with no count leaves the record untimed. A condition the row lists in
 * `untimed` is written with no clock and no turn end, and the row's `endsOn` rides
 * on every record it writes, where lib's loss hooks read it.
 */
export function conditionRecords(row, card, { resist, startTime, spell, spellImg, key, duration: cast = card.duration, life = null, anchor = false, built = {} }) {
  const duration = standsFor(row, cast, card);
  const lived = Boolean(life?.rounds);
  const timed = lived || ((lastsOnClock(row) || anchor) && duration && !duration.none);
  const clock = lived ? { value: life.rounds, units: "rounds" } : duration;
  // A row that names no condition (an ignite row) and a recurring row's anchor, whatever the row names, leave one status-free record.
  const statuses = row.type === "conditionGrant" && !anchor ? Array.from(row.conditions ?? []) : [undefined];
  const free = new Set(Array.from(row.untimed ?? []));
  const endsOn = Array.from(row.endsOn ?? []);
  // A light row of the spell's own form sheds its light from the recipient's record; the card's mode says which form was cast.
  const light = row.type === "light" && !row.reversed && card.mode !== CAST_MODES.reversed ? { bands: row.lightBands, cite: card.cite } : undefined;
  return statuses.map((status) => {
    const clocked = timed && !free.has(status);
    const condition = status ? (built?.[status] ?? null) : null;
    return spellEffectData({
      spell: { uuid: card.spellUuid, name: card.spellName, img: spell?.img ?? spellImg },
      caster: { uuid: card.casterUuid },
      castId: card.castId,
      role: "recipient",
      invocationLevel: card.invocationLevel,
      casterLevel: card.casterLevel?.value,
      statuses: status ? (condition?.statuses ?? [status]) : [],
      system: condition?.system,
      condition: condition ?? undefined,
      rowKey: key ?? row.key,
      resist: resist ? { kind: resist.kind, category: resist.category, total: resist.total, target: resist.target, success: resist.success } : undefined,
      duration: clocked ? clock : undefined,
      startTime: clocked ? startTime : undefined,
      turnLife: lived && clocked ? (life.turnLife ?? undefined) : undefined,
      endsOn,
      light,
    });
  });
}

/**
 * What the builder returns for each of `statuses`, by id, for `conditionRecords`:
 * the dependency `conditionData` (`statusEffectData`) read once per status. With
 * no builder in `deps` the map is empty and a record holds its own status alone.
 */
async function builtConditions(statuses, deps) {
  const built = {};
  if (typeof deps.conditionData !== "function") return built;
  for (const status of new Set(statuses)) if (status) built[status] = await deps.conditionData(status);
  return built;
}

/**
 * Is this entry's state one an apply may start from?
 * @param {{state?: string} | null | undefined} entry
 * @returns {boolean}
 */
const isOpen = (entry) => Boolean(entry) && OPEN_STATES.includes(entry.state);

/**
 * The entries of a target's modifier group that are still open and that a
 * request left out. The group is applied whole or not at all, so a request that
 * names one of its entries names them all.
 *
 * @param {object} card
 * @param {string} targetKey
 * @param {Array<{rowKey: string}>} requests
 * @param {Array<{row: object, key: string}>} rows  the spell's keyed rows for the cast
 * @returns {string[]} row keys
 */
export function missingGroupKeys(card, targetKey, requests, rows) {
  const keyed = new Map(rows.map((r) => [r.key, r.row]));
  if (requests.every((r) => !isModRow(keyed.get(r.rowKey)))) return [];
  const named = new Set(requests.map((r) => r.rowKey));
  return rows.filter(({ row, key }) => isModRow(row) && !named.has(key) && isOpen(card.entries?.[entryId(targetKey, key)])).map(({ key }) => key);
}

/**
 * Check the hits a request names for one thrown row of one target. The count is
 * recomputed from the spell's own row at the card's caster level, the card's
 * split of it among the targets may not exceed it, a target's hits may not
 * exceed the hits its entry holds, and each hit is within the bounds of the
 * row's one roll (`boundsOf`, critical or not).
 *
 * @returns {string|null}  the refusal, or null
 */
function checkInstances(card, targetKey, keyed, e, stored, world) {
  if (!Array.isArray(e.instances) || !e.instances.length) return "badAmount";
  const count = instanceCount(keyed.row, card.casterLevel?.value).value;
  if (count == null) return "badRow";
  const split = card.allocation?.[keyed.key];
  if (split && assignedOf(split) > count) return "tooManyInstances";
  const room = Array.isArray(stored?.instances) ? stored.instances.filter((i) => i.state === "pending").length : (split?.[targetKey] ?? count);
  if (e.instances.length > room) return "tooManyInstances";
  for (const hit of e.instances) {
    const bounds = world.boundsOf(keyed, hit?.critical === true);
    const rolled = Number(hit?.rolled);
    if (!bounds || !Number.isFinite(rolled) || rolled < bounds.min || rolled > bounds.max) return "badAmount";
  }
  return null;
}

/**
 * Check the rolled rounds a request names for one condition row that lasts a
 * number of rounds. The count was the casting client's roll, so it cannot be
 * recomputed: it must be a whole number within the reach of the spell's own
 * formula (`world.roundsBoundsOf`). A row whose formula is blank is untimed and
 * takes no count, and a formula that cannot be read takes none either; any other
 * row's `lasts` asks for none.
 *
 * @returns {string|null}  the refusal, or null
 */
function checkRounds(row, e, world) {
  if (row.lasts !== "rounds" || !roundsFormulaOf(row)) return null;
  const bounds = world.roundsBoundsOf?.(row) ?? null;
  const asked = e.rounds;
  if (!bounds) return asked == null ? null : "badRounds";
  const count = Number(asked);
  return asked != null && Number.isInteger(count) && count >= bounds.min && count <= bounds.max ? null : "badRounds";
}

/**
 * Whether a resist's `natural` is one a save's first die can roll: absent (a card posted
 * before the die was kept; the total decides) or a whole number inside `die`, the extremes
 * of the throw's first die as the GM's client recomputed them. A natural given where the
 * die's bounds are unknown does not fit.
 */
const naturalFits = (natural, die) =>
  natural === undefined || natural === null || (Number.isInteger(natural) && Boolean(die) && natural >= die.min && natural <= die.max);

/**
 * Check a relayed request before the GM's client writes anything. Pure: the
 * world's answers arrive in `world`.
 *
 * @param {{requestUserId?: string, messageId?: string, targetKey: string, resist?: import("./cast-card.mjs").SaveRead & {total?: number, natural?: number, success?: boolean, noSave?: boolean} | null, entries: Array<{rowKey: string, rolled?: number, critical?: boolean, set?: unknown, instances?: Hit[]}>}} req  what the seat asks; `set` is an amount typed over
 * @param {object} world
 * @param {{authorId: string}|null} world.message
 * @param {object|null} world.card  the message's cast card
 * @param {boolean} world.ownsCaster  the requesting user owns the card's caster
 * @param {boolean} world.spellOfCaster  the card's spell is an item of its caster
 * @param {Array<{row: object, key: string}>} world.rows  the spell's rows for the card's mode and picks
 * @param {(keyed: {row: object, key: string}, critical: boolean) => {min: number, max: number}|null} world.boundsOf
 * @param {(row: object) => {min: number, max: number}|null} [world.roundsBoundsOf]  the reach of a condition row's own `rounds` formula, null where it cannot be read
 * @param {{target: number|null, min: number, max: number, die?: {min: number, max: number}|null, auto?: boolean}|null} world.resist  the target's save recomputed here, `die` the extremes of its first die (the bounds of a resist's `natural`); `auto` where the target's defenses pass it with no roll
 * @param {{id: string, name: string}|null} [world.item]  the weapon the card names, where it is a weapon of the target's actor
 * @param {((row: object|null) => {affected: boolean, noSave: boolean}|null)|null} [world.gateOf]  the target's gates recomputed here (`cast-gates.mjs`), for a spell's own row or, with null, the spell's gates alone; null for a target no gate reads
 * @returns {{ok: true}|{refused: string}}
 */
export function checkApplyRequest(req, world) {
  const { card, message } = world;
  if (!message || !card?.castId) return { refused: "noCard" };
  // The asking seat's own ownership of the caster is the test, never the card's author: a card the Judge posted for a player's character is that player's to apply.
  if (req.requestUserId && !world.ownsCaster) return { refused: "notOwner" };
  if (!world.spellOfCaster) return { refused: "badSpell" };
  const target = card.targets?.[req.targetKey];
  if (!target) return { refused: "badTarget" };
  const stored = target.resist ?? null;
  const asked = req.resist ?? null;
  if (Boolean(stored) !== Boolean(asked)) return { refused: "badResist" };
  if (stored) {
    const sameFigure = ["total", "natural", "target", "success"].every((k) => stored[k] === asked[k]);
    const ground = world.resist;
    const noSaveHere = world.gateOf?.(null)?.noSave === true;
    // A no-save failure has no roll to bound. It stands only where this client recomputes that the target makes no save, and a rolled save never stands for a target that makes none.
    // An `auto` pass has no roll to bound either. It stands only where this client recomputes it from the target's defenses; the card's word and the request's are never enough.
    const fits
      = stored.noSave || asked.noSave
        ? Boolean(stored.noSave) && Boolean(asked.noSave) && noSaveHere && stored.success === false && stored.total == null
        : noSaveHere
          ? false
          : stored.auto || asked.auto
            ? Boolean(stored.auto) && Boolean(asked.auto) && ground?.auto === true && ground.target === stored.target && stored.success === true && stored.total == null
            : ground && ground.target === stored.target && naturalFits(stored.natural, ground.die) && stored.success === saveSucceeds({ natural: stored.natural, total: stored.total, target: stored.target }) && stored.total >= ground.min && stored.total <= ground.max;
    if (!sameFigure || !fits) return { refused: "badResist" };
  }
  if (!Array.isArray(req.entries) || !req.entries.length) return { refused: "noEntries" };
  for (const e of req.entries) {
    const row = world.rows.find((r) => r.key === e.rowKey);
    if (!row) return { refused: "badRow" };
    // An entry the gate exempts is refused on the recomputed gate, whatever state the card's own word gives it.
    const stored = card.entries?.[entryId(req.targetKey, e.rowKey)];
    if (stored?.state === "exempt" || world.gateOf?.(row.row)?.affected === false) return { refused: "exempt" };
    if (leaderOut(world.rows, row.row, card, req.targetKey)) return { refused: "waitsThrow" };
    // A typed amount is the caster's owner's word, marked on the card for every seat, and no dice bound it.
    if (e.set !== undefined && setRefusal(e, row.row, stored) === null) continue;
    // The spells a hand says ended are among those the entry's own throws met.
    // A modifier the save kept off is the caster's owner's to apply anyway.
    if ((e.ends !== undefined && endsClaim(e, row.row, stored) !== null) || appliesAnyway({ request: e, row: row.row, entry: stored })) continue;
    if (e.set !== undefined || e.ends !== undefined || !OPEN_STATES.includes(stored?.state)) return { refused: "applied" };
    // A kind of the dispatch has no amount, and what its own check holds it to is its kind's (`applyKind`). A modifier or ward row has no amount either: its figure is the spell's, read at the roll.
    const kind = applyKind(row.row.type);
    if (kind) {
      const refused = kind.check?.(row, e, world, { card, targetKey: req.targetKey }) ?? null;
      if (refused) return { refused };
      continue;
    }
    if (isModRow(row.row)) continue;
    // An entry holding instances is applied by its hits; a request that names none, or more than the entry holds, is not its entry.
    if (rowNeedsThrow(row.row) && (Array.isArray(e.instances) || Array.isArray(stored?.instances))) {
      const refused = checkInstances(card, req.targetKey, row, e, stored, world);
      if (refused) return { refused };
      continue;
    }
    if (!withinReach(e, handTotal(card, e.rowKey), () => world.boundsOf(row, e.critical === true))) return { refused: "badAmount" };
  }
  if (req.entries.some((e) => isModRow(world.rows.find((r) => r.key === e.rowKey)?.row))) {
    if (card.item?.targetKey === req.targetKey && !world.item) return { refused: "badItem" };
    if (missingGroupKeys(card, req.targetKey, req.entries, world.rows).length) return { refused: "badGroup" };
  }
  return { ok: true };
}

/**
 * The most hit points an applied entry could have written, from the spell's own
 * row: a thrown row's hits sum, each at its own reach. Null where the row cannot
 * be bounded.
 */
function entryReach(entry, keyed, world) {
  if (!keyed) return null;
  // A typed amount, and a rolled one a hand changed, is its own reach.
  const shown = entry.set ? entry.applied : handTotal(world.card, keyed.key);
  if (shown !== null) return shown;
  if (Array.isArray(entry.instances)) {
    let total = 0;
    for (const hit of entry.instances.filter((i) => i.state === "applied")) {
      const bounds = world.boundsOf(keyed, hit.critical === true);
      if (!bounds) return null;
      total += bounds.max * timesOf(keyed.row);
    }
    return total;
  }
  const most = world.boundsOf(keyed, entry.critical === true)?.max ?? null;
  return most === null ? null : most * timesOf(keyed.row);
}

/**
 * Check a relayed Undo before the GM's client writes anything. Pure: the world's
 * answers arrive in `world`. The seat that owns the target is let through. A
 * seat that owns the caster is let through only for what the card's own
 * figures bound: the entry holds no lifted effect, destroyed mark or timed life,
 * the target's hit points stand where the entry left them, and the entry's change
 * lies in the direction of its row and within that row's reach.
 *
 * @param {object} req  `{requestUserId, messageId, targetKey, rowKey}`
 * @param {object} world
 * @param {{authorId: string}|null} world.message
 * @param {object|null} world.card  the message's cast card
 * @param {boolean} world.ownsCaster  the requesting user owns the card's caster
 * @param {boolean} world.ownsTarget  the requesting user owns the target's actor
 * @param {number|null} [world.targetHp]  the target's hit points as they stand now, null where unread
 * @param {Array<{row: object, key: string}>} [world.rows]  the spell's rows for the card's mode and picks
 * @param {(keyed: {row: object, key: string}, critical: boolean) => {min: number, max: number}|null} [world.boundsOf]
 * @returns {{ok: true}|{refused: "noCard"|"badTarget"|"notUndoable"|"notOwner"|"needsOwner"|"moved"|"overBound"}}
 */
export function checkUndoRequest(req, world) {
  const { card, message } = world;
  if (!message || !card?.castId) return { refused: "noCard" };
  if (!card.targets?.[req.targetKey]) return { refused: "badTarget" };
  const entry = card.entries?.[entryId(req.targetKey, req.rowKey)];
  if (!undoableEntry(entry)) return { refused: "notUndoable" };
  if (world.ownsTarget === true) return { ok: true };
  // The sender's own ownership of the caster is the second authority, never the card's author.
  if (world.ownsCaster !== true) return { refused: "notOwner" };
  if (entry.lifted?.length || entry.destroyed || entry.life) return { refused: "needsOwner" };
  const changes = Number.isFinite(entry.before) && Number.isFinite(entry.after) && entry.before !== entry.after;
  if (!changes) return { ok: true };
  const keyed = world.rows?.find((r) => r.key === req.rowKey) ?? null;
  const reach = world.boundsOf ? entryReach(entry, keyed, world) : null;
  if (reach === null) return { refused: "needsOwner" };
  if (world.targetHp !== entry.after) return { refused: "moved" };
  const heals = keyed.row.type === "heal";
  if (heals ? entry.after < entry.before : entry.after > entry.before) return { refused: "overBound" };
  if (Math.abs(entry.before - entry.after) > reach) return { refused: "overBound" };
  return { ok: true };
}

/** The states a throw leaves an instance in: waiting, hit, or missed. Nothing a throw makes is applied. */
const THROW_STATES = Object.freeze(["throw", "pending", "missed"]);

/** An instance as an order-free string, so two copies of one throw compare equal whatever order their keys came back in. */
const canonical = (value) => JSON.stringify(value, (_key, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

/** The instances an entry stores: its own, or the one throw an entry written before instances waits for. */
function storedInstances(entry) {
  if (Array.isArray(entry?.instances)) return entry.instances;
  return entry?.state === "throw" ? [{ state: "throw" }] : [];
}

/**
 * Check a relayed Throw's write before the GM's client writes the card. Pure:
 * the world's answers arrive in `world`. The throw itself was made on the
 * sender's client, as every owner's throw of their own is; what is checked is
 * that the card has such a throw waiting and the write leaves everything else of
 * the card as it was. For an existing target the stored entry must still wait
 * (an instance in state `throw`), hold as many instances as the payload and
 * agree with it on every instance already resolved. With no target the row must
 * hold no allocation yet, the presser's token must resolve to an actor the row's
 * gate does not exempt, and the payload must carry one instance for each of the
 * row's throws.
 *
 * @param {object} req  `{requestUserId, messageId, rowKey, targetKey, tokenUuid, instances}`; `targetKey` is null where the card has no target for the row
 * @param {object} world
 * @param {{authorId: string}|null} world.message
 * @param {object|null} world.card  the message's cast card
 * @param {boolean} world.ownsCaster  the requesting user owns the card's caster
 * @param {Array<{row: object, key: string}>} world.rows  the spell's rows for the card's mode and picks
 * @param {{actor: object|null}|null} [world.token]  the token `req.tokenUuid` names, read here
 * @param {((row: object) => {affected: boolean}|null)|null} [world.newGateOf]  the row's gate on that token's actor, recomputed here
 * @returns {{ok: true}|{refused: "noCard"|"notOwner"|"badRow"|"badTarget"|"thrown"|"hasTarget"|"exempt"|"badCount"}}
 */
export function checkThrowRequest(req, world) {
  const { card, message } = world;
  if (!message || !card?.castId) return { refused: "noCard" };
  if (req.requestUserId && !world.ownsCaster) return { refused: "notOwner" };
  const keyed = world.rows?.find((r) => r.key === req.rowKey);
  if (!keyed || !rowNeedsThrow(keyed.row) || !card.rows?.[req.rowKey]) return { refused: "badRow" };
  const asked = Array.isArray(req.instances) ? req.instances : null;
  if (req.targetKey) {
    if (!card.targets?.[req.targetKey]) return { refused: "badTarget" };
    const stored = storedInstances(card.entries?.[entryId(req.targetKey, req.rowKey)]);
    if (!asked || stored.every((i) => !(i?.state === "throw")) || asked.length !== stored.length) return { refused: "thrown" };
    const holds = stored.every((was, i) => (was?.state === "throw" ? THROW_STATES.includes(asked[i]?.state) : canonical(was) === canonical(asked[i])));
    return holds ? { ok: true } : { refused: "thrown" };
  }
  if (Object.keys(card.allocation?.[req.rowKey] ?? {}).length) return { refused: "hasTarget" };
  if (!world.token?.actor) return { refused: "badTarget" };
  if (world.newGateOf?.(keyed.row)?.affected === false) return { refused: "exempt" };
  const count = Math.max(1, Number(card.rows[req.rowKey].count?.value ?? 1) || 1);
  if (!asked || asked.length !== count || asked.some((i) => !THROW_STATES.includes(i?.state))) return { refused: "badCount" };
  return { ok: true };
}

/**
 * Check a relayed "Apply to my targets" before the GM's client builds the card's
 * targets. Pure. The tokens are the presser's targeted ones, read here from the
 * uuids the payload names (targets are per client).
 *
 * @param {object} req  `{requestUserId, messageId, tokenUuids}`
 * @param {object} world
 * @param {{authorId: string}|null} world.message
 * @param {object|null} world.card  the message's cast card
 * @param {boolean} world.ownsCaster  the requesting user owns the card's caster
 * @param {Array<{actor: object|null}|null>} world.tokens  what each uuid resolved to
 * @param {number|null} [world.targetCap]  how many distinct tokens the spell takes at the card's levels, null where it names none or the requester is a Judge
 * @returns {{ok: true}|{refused: "noCard"|"notOwner"|"hasTargets"|"badTarget"|"tooMany"}}
 */
export function checkTargetsRequest(req, world) {
  const { card, message } = world;
  if (!message || !card?.castId) return { refused: "noCard" };
  if (req.requestUserId && !world.ownsCaster) return { refused: "notOwner" };
  if (Object.keys(card.targets ?? {}).length) return { refused: "hasTargets" };
  if (!world.tokens?.length || world.tokens.some((t) => !t?.actor)) return { refused: "badTarget" };
  const cap = Number(world.targetCap);
  if (world.targetCap != null && Number.isFinite(cap) && cap > 0 && new Set(world.tokens.map((t) => t.uuid)).size > cap) return { refused: "tooMany" };
  return { ok: true };
}

/**
 * Check a relayed Revert's stamp before the GM's client marks the card
 * reverted. Pure. The revert itself ran on the sender's client, which owns the
 * caster it wrote.
 *
 * @param {object} req  `{requestUserId, messageId}`
 * @param {object} world
 * @param {{authorId: string}|null} world.message
 * @param {object|null} world.card  the message's cast card
 * @param {boolean} world.ownsCaster  the requesting user owns the card's caster
 * @returns {{ok: true}|{refused: "noCard"|"notOwner"|"nothing"}}
 */
export function checkRevertRequest(req, world) {
  const { card, message } = world;
  if (!message || !card?.castId) return { refused: "noCard" };
  if (req.requestUserId && !world.ownsCaster) return { refused: "notOwner" };
  const done = card.procedure;
  if (!done || done.undo === null || done.undo === undefined || done.reverted === true) return { refused: "nothing" };
  return { ok: true };
}

/**
 * Apply the requested entries of one target. Each entry is claimed in flight
 * first and skipped when it is not open; the failed save's loss runs once, before
 * anything is granted; then each row writes its hit points or its records and
 * the card's entry is written whole.
 *
 * @param {object} card
 * @param {string} targetKey
 * @param {Array<{rowKey: string, rolled?: number|null, set?: number}>} requests  a `rolled` that is null or absent reads the entry's own, else none; `set` is an amount typed over the entry, whatever was applied before (`applySet`)
 * @param {object} deps
 * @param {string} deps.messageId
 * @param {Array<{row: object, key: string}>} deps.rows  the spell's keyed rows for the card's mode and picks; the only source of what a record holds
 * @param {{value: number, units: string}|{none: string}} [deps.duration]  the cast's duration as this client computed or recomputed it
 * @param {{id: string, name: string}|null} [deps.item]  the weapon a buff names, for the target the card's `item` names
 * @param {{uuid: string, name: string, img?: string, id?: string|null, cite?: string}} [deps.spell]  read from the spell document
 * @param {string|null} [deps.sourceAlignment]  the caster's alignment key
 * @param {(actor: object, row: object|null, allowed?: boolean) => {affected: boolean, noSave: boolean, why: object}|null} [deps.gate]  the target's gates as they stand (`cast-gates.mjs`), for a spell's own row or, with null, the spell's gates alone, and whether a Judge let the target in; absent, nothing is gated
 * @param {(actor: object) => {sources: object[], figures: object}} [deps.defenses]  the target's defenses and resistance's figures; absent, the actor's own (`actorDefenses`) and the figures it stores (`defenseFigures`)
 * @param {(uuid: string) => Promise<{actor: object, token?: object|null, hpTarget: object|null}|null>} deps.resolve
 * @param {(found: {actor: object, token?: object|null}) => Promise<{combatId: string, combatantId: string}|null>} [deps.fight]  the begun fight the bearer is a combatant of, read on the writing client; absent, a record lasting turns is timed by the clock alone
 * @param {Function} deps.adjustHp  lib's, `(entries, {mode}) -> results`
 * @param {(actor: object, cause: string) => Promise<string[]>} deps.lose
 * @param {(statusId: string) => Promise<{statuses: string[], system?: object}>} [deps.conditionData]  the effect data Foundry builds for a condition (`statusEffectData`); absent, a condition record holds its own status alone
 * @param {(statusId: string) => string[]} [deps.impliedStatuses]  the statuses a condition's entry brings (`impliedStatuses`), read by a lifting row; absent, none
 * @param {(actor: object, datas: object[]) => Promise<string[]>} deps.createRecords  the new records' ids
 * @param {(id: string, entry: object) => Promise<unknown>} deps.writeEntry
 * @param {() => number} deps.now  the world time
 * @param {string|null} [deps.by]
 * @returns {Promise<Array<{id: string, skipped?: string, entry?: object}>>}
 */
export async function applyOnTarget(card, targetKey, requests, deps) {
  const target = card.targets?.[targetKey];
  const found = target ? await deps.resolve(target.uuid) : null;
  const out = [];
  if (!found?.actor) {
    for (const r of requests) out.push({ id: entryId(targetKey, r.rowKey), skipped: "noTarget" });
    return out;
  }
  // The gates are read from the actor written to, as they stand now; the caster's own target has none, and one a Judge let in is refused by none.
  const gateOf = (row) => (target.self ? null : (deps.gate?.(found.actor, row, Boolean(target.allowed)) ?? null));
  // A target that makes no save takes every row as on a failed save, whatever the card's resist says.
  const noSaved = target.resist && gateOf(null)?.noSave === true;
  const resist = noSaved ? noSaveResist(card.save, gateOf(null).why) : (target.resist ?? null);
  const claimed = [];
  for (const r of requests) {
    const id = entryId(targetKey, r.rowKey);
    const key = `${deps.messageId}:${id}`;
    const keyedRow = (deps.rows ?? []).find((k) => k.key === r.rowKey);
    const exempt = card.entries?.[id]?.state === "exempt" || (keyedRow && gateOf(keyedRow.row)?.affected === false);
    if (exempt || leaderOut(deps.rows, keyedRow?.row, card, targetKey)) {
      out.push({ id, skipped: exempt ? "exempt" : "waitsThrow" });
      continue;
    }
    const typed = setClaim(r, keyedRow?.row, card.entries?.[id]);
    const ends = endsClaim(r, keyedRow?.row, card.entries?.[id]);
    const despite = appliesAnyway({ request: r, row: keyedRow?.row, entry: card.entries?.[id] });
    if (inFlight.has(key) || !(typed || ends || despite || OPEN_STATES.includes(card.entries?.[id]?.state))) {
      out.push({ id, skipped: "applied" });
      continue;
    }
    inFlight.add(key);
    claimed.push({ r, id, key, typed, ends, despite });
  }
  try {
    if (resist?.success === false && claimed.some((c) => !c.typed?.again && !c.ends && !c.despite)) await deps.lose(found.actor, "save");
    const group = [];
    for (const { r, id, typed, ends, despite } of claimed) {
      const keyed = (deps.rows ?? []).find((k) => k.key === r.rowKey);
      if (!keyed) {
        out.push({ id, skipped: "noRow" });
        continue;
      }
      if (isModRow(keyed.row)) {
        const { lands, entry } = modEntry({ row: keyed.row, save: card.save, resist, by: deps.by ?? null, despite });
        if (!lands) await deps.writeEntry(id, entry);
        (lands ? group : out).push({ keyed, id, entry });
        continue;
      }
      const existing = card.entries?.[id] ?? {};
      if (ends) {
        const entry = await setEnds({ entry: existing, wanted: ends, found, deps });
        await deps.writeEntry(id, entry);
        out.push({ id, entry, again: true });
        continue;
      }
      if (typed) {
        const entry = keyed.row.healKind === TEMPORARY
          ? await setTemporaryEntry({ amount: typed.amount, found, deps, existing, make: () => temporaryRecords({ card, keyed, deps }) })
          : await applySet({ row: keyed.row, set: typed.amount, existing, rolled: card.rows?.[r.rowKey]?.total, target: found.hpTarget, by: deps.by ?? null, adjustHp: deps.adjustHp });
        await deps.writeEntry(id, entry);
        out.push({ id, entry, again: typed.again });
        continue;
      }
      const rolled = numOrNull(r.rolled) ?? numOrNull(existing.rolled ?? card.rows?.[r.rowKey]?.total) ?? undefined;
      // A thrown row's hits: the request's, else the ones its entry holds; null for any row that is not applied by instances.
      const hits = Array.isArray(r.instances) ? r.instances : rowNeedsThrow(keyed.row) && Array.isArray(existing.instances) ? existing.instances.filter((i) => i.state === "pending") : null;
      const entry = await applyRow({ card, keyed, id, rolled, hits, resist, found, deps, existing, rounds: r.rounds, gate: gateOf(keyed.row) });
      await deps.writeEntry(id, entry);
      out.push({ id, entry });
    }
    // Rows that stand for different times are records of their own, so each ends on its own clock.
    for (const part of Map.groupBy(group, ({ keyed }) => JSON.stringify(standsFor(keyed.row, {}, card))).values()) {
      await applyGroup({ card, targetKey, group: part, resist, found, deps, out });
    }
    // A recurring prompt's own entries (`card.recur`) are never anchored again: their cast wrote its anchors when it applied.
    if (!target.self && !card.recur) await anchorRecurring({ card, targetKey, resist, found, deps, out: out.filter((o) => !o.again), requests });
  } finally {
    for (const { key } of claimed) inFlight.delete(key);
  }
  return out;
}

/**
 * One target's modifier and ward entries: one buff record from the spell's own
 * rows, which every entry of the group names. The weapon is the one the card
 * names for this target, as `deps.item` has checked it; with no parts to write
 * (a blank figure, a row that is a line) the entries are applied with no record.
 */
async function applyGroup({ card, targetKey, group, resist, found, deps, out }) {
  const named = card.item?.targetKey === targetKey ? (deps.item ?? null) : null;
  const level = Number(card.casterLevel?.value);
  const made = modParts(
    group.map((g) => g.keyed),
    { level: Number.isFinite(level) ? level : null, itemId: named?.id ?? null, save: card.save ?? null, kind: card.pickKind?.key ?? null },
  );
  const data = deps.spell
    ? modRecordData(card, made.parts, {
        spell: deps.spell,
        startTime: deps.now(),
        item: named,
        sourceAlignment: deps.sourceAlignment ?? null,
        resist: resist ? { kind: resist.kind, category: resist.category, total: resist.total, target: resist.target, success: resist.success } : undefined,
        duration: standsFor(group[0].keyed.row, deps.duration, card),
        lasting: made.lasting,
        endsOn: made.endsOn,
      })
    : null;
  const recordIds = data ? await deps.createRecords(found.actor, [data]) : [];
  for (const { id, entry: opened } of group) {
    const entry = { ...opened, recordIds: [...recordIds] };
    await deps.writeEntry(id, entry);
    out.push({ id, entry });
  }
}

/**
 * A recurring row's anchor on one bearer (`cast-recur.mjs` `anchorsNeeded`): where
 * the cast leaves the bearer no record the row can recur on, the row writes a
 * status-free recipient record carrying its `rowKey`, `startTime` and its life
 * (the row's `lasts`, else the cast's duration), and the entry names it among its
 * `recordIds`, so an Undo takes it off with the rest.
 */
async function anchorRecurring({ card, targetKey, resist, found, deps, out, requests }) {
  const applied = out.filter((o) => o.entry).map(({ id, entry }) => ({ rowKey: id.slice(targetKey.length + 1), entry }));
  for (const keyed of anchorsNeeded({ rows: deps.rows ?? [], applied })) {
    const entry = applied.find((a) => a.rowKey === keyed.key).entry;
    const asked = requests.find((r) => r.rowKey === keyed.key);
    // A row that waits for a failed save has no life of its own at the cast: its `lasts` is the condition's, written later, and the anchor stands for the cast's duration.
    const life = hasLife(keyed.row) && !awaitsFail(keyed.row) ? lifeOf(keyed.row, { count: asked?.rounds ?? null, fight: readsFight(keyed.row) ? ((await deps.fight?.(found)) ?? null) : null }) : null;
    const records = conditionRecords(keyed.row, card, { resist, startTime: deps.now(), key: keyed.key, duration: deps.duration ?? { none: "noDuration" }, spell: deps.spell, life, anchor: true });
    const ids = await deps.createRecords(found.actor, records);
    const next = { ...entry, recordIds: [...(entry.recordIds ?? []), ...ids] };
    await deps.writeEntry(entryId(targetKey, keyed.key), next);
    const done = out.find((o) => o.id === entryId(targetKey, keyed.key));
    if (done) done.entry = next;
  }
}

/** The life a row of the dispatch takes on one bearer: its next turn, following turn or rolled rounds, read here; null where the row has none. */
async function lifeFor({ row, rounds, found, deps }) {
  return hasLife(row) ? lifeOf(row, { count: rounds ?? null, fight: readsFight(row) ? ((await deps.fight?.(found)) ?? null) : null }) : null;
}

/** Can a saving throw's fraction be applied whole? True where the save failed or governs nothing (1) or negated the row (0); any other fraction has no figure the module computes. */
const wholeOrNone = (made) => made.fraction === 1 || made.fraction === 0;

/**
 * A row of the record family (ignite, the tracked kinds, an affliction's delay) names a recipient and no arithmetic: its record is status-free and lives by the row's own `lasts`, which is what a recurring row of the cast stands on.
 */
async function applyIgnite({ card, keyed, found, deps, existing, base, rounds }) {
  const { row, key } = keyed;
  const life = await lifeFor({ row, rounds, found, deps });
  const records = conditionRecords(row, card, { resist: null, startTime: deps.now(), key, duration: deps.duration ?? { none: "noDuration" }, spell: deps.spell, life });
  const ids = await deps.createRecords(found.actor, records);
  return { ...base, state: "applied", saved: null, recordIds: ids, ...(life ? { life: lifeEntry(life, existing.life?.detail) } : {}) };
}

/**
 * A curse or a change of form: the record of `applyIgnite` on whoever the save did not spare.
 * @param {{keyed: {row: object}, card: {save: Parameters<typeof saveFractionOf>[1]}, resist: Parameters<typeof saveFractionOf>[2], base: object}} ctx
 * @returns {Promise<Record<string, unknown>>}
 */
async function applySavedRecord(ctx) {
  const { fraction, saved } = saveFractionOf(ctx.keyed.row, ctx.card.save, ctx.resist);
  if (fraction === 0) return { ...ctx.base, state: "applied", saved, fraction, recordIds: [] };
  const written = /** @type {object} */ (await applyIgnite(/** @type {Parameters<typeof applyIgnite>[0]} */ (/** @type {unknown} */ (ctx))));
  return { ...written, saved };
}

/**
 * What helps or moves a creature: the record of `applyIgnite` on a recipient, who makes no save, and that of `applySavedRecord` on a target.
 * A moving that is over at once writes nothing; its entry says whether the save avoided it.
 * @param {{keyed: {row: {lasts?: string, appliesTo?: string}}, card: {save: Parameters<typeof saveFractionOf>[1]}, resist: Parameters<typeof saveFractionOf>[2], base: object}} ctx
 * @returns {Promise<Record<string, unknown>>}
 */
async function applyCarried(ctx) {
  const { row } = ctx.keyed;
  if (row.lasts === "instant") {
    const { fraction, saved } = row.appliesTo === "target" ? saveFractionOf(row, ctx.card.save, ctx.resist) : { fraction: 1, saved: null };
    return { ...ctx.base, state: "applied", saved, fraction, recordIds: [] };
  }
  return row.appliesTo === "target" ? applySavedRecord(ctx) : applyIgnite(/** @type {Parameters<typeof applyIgnite>[0]} */ (/** @type {unknown} */ (ctx)));
}

/** The statuses a bearer already holds from one row of one cast: what a recurring failed save does not write twice. */
function heldFromRow(actor, castId, rowKey) {
  const held = new Set();
  for (const e of actor?.effects ?? []) {
    const r = spellEffectOf(e);
    if (r?.role === "recipient" && r.castId === castId && r.rowKey === rowKey) for (const s of Array.from(e.statuses ?? [])) held.add(s);
  }
  return held;
}

/**
 * A condition row: one record per condition it names, timed from the spell's own row; a passed save that negates it writes none.
 * A condition a record of the bearer makes it immune to (`gate.immune`, `cast-gates.mjs`) is left off and named on the entry as `immune`, so a
 * row covered in part writes the rest. A row that waits for a failed recurring save (`awaitsFail`) writes nothing at the cast: the entry is applied
 * with no record and `awaits`, and the anchor (`anchorRecurring`) is its one record. On a recurring prompt (`card.recur`) a `recurSave: fail` row
 * reads the press's save alone: a pass writes nothing, whatever the row's own effect, and a failure writes the conditions the bearer does not already hold from this row.
 */
async function applyConditionGrant({ card, keyed, resist, found, deps, existing, base, rounds, gate }) {
  const { row, key } = keyed;
  const immune = gate?.immune ?? [];
  const left = new Set(immune.map((i) => i.condition));
  const noted = immune.length ? { immune } : {};
  if (awaitsFail(row) && !card.recur) return { ...base, state: "applied", saved: null, awaits: true, recordIds: [], ...noted };
  const failing = row.recurSave === "fail" && card.recur;
  const made = failing ? { fraction: resist?.success === true ? 0 : 1, saved: resist?.success ?? null } : savedOn(row, card, resist);
  if (!wholeOrNone(made)) return { ...base, state: "judge", saved: made.saved };
  if (made.fraction === 0) return { ...base, state: "applied", applied: 0, saved: made.saved, recordIds: [], ...noted };
  const held = failing ? heldFromRow(found.actor, card.castId, key) : new Set();
  const named = Array.from(row.conditions ?? []).filter((c) => !left.has(c));
  const writes = named.filter((c) => !held.has(c));
  const already = named.filter((c) => held.has(c));
  // A next turn or a number of rounds is timed from the spell's own row: the rolled count is the casting client's, the fight is this client's reading of the bearer.
  const life = await lifeFor({ row, rounds, found, deps });
  const built = await builtConditions(writes, deps);
  const records = conditionRecords({ ...row, conditions: writes }, card, { resist, startTime: deps.now(), key, duration: deps.duration ?? { none: "noDuration" }, spell: deps.spell, life, built });
  const ids = records.length ? await deps.createRecords(found.actor, records) : [];
  return { ...base, state: "applied", saved: made.saved, recordIds: ids, ...noted, ...(already.length ? { already } : {}), ...(life ? { life: lifeEntry(life, existing.life?.detail) } : {}) };
}

/**
 * A condition row that lifts: the conditions it names come off the target through lib's `lift`, on this client, and the effects that went are stored whole on the entry so an Undo
 * recreates them under their own ids. What `liftPlan` leaves standing (an effect of statuses its entry does not bring, one a feature manages or holds) is listed on the entry with its reason.
 * Only what is gone from the actor after the lift is stored, since `lift` logs a failure and goes on.
 */
async function applyConditionRemove({ keyed, found, deps, base }) {
  const plan = liftPlan(found.actor.effects, keyed.row.conditions, deps.impliedStatuses);
  const data = plan.lift.map((e) => e.toObject());
  if (plan.statuses.length) await deps.lift(found.actor, plan.statuses);
  const lifted = data.filter((d) => !found.actor.effects.has(d._id));
  return { ...base, state: "applied", saved: null, lifted, listed: plan.listed, recordIds: [] };
}

/**
 * A row that slays: the target's hit points go to zero with no defense stage (a creature at or below zero is left where it is), and a record holding the dead status stays on it; an Undo restores both. A passed save that negates it writes nothing, and a
 * target whose hit points cannot be written is the Judge's.
 */
async function applySlay({ card, keyed, resist, found, deps, base }) {
  const { row, key } = keyed;
  const made = savedOn(row, card, resist);
  if (!wholeOrNone(made) || !found.hpTarget) return { ...base, state: "judge", saved: made.saved };
  if (made.fraction === 0) return { ...base, state: "applied", applied: 0, saved: made.saved, recordIds: [] };
  const before = found.hpTarget.hp?.value ?? null;
  const entry = { ...base, state: "applied", saved: made.saved, recordIds: [], before, after: before, targetUuid: found.hpTarget.key ?? null, applied: 0 };
  if (Number.isFinite(before) && before > 0) {
    // Set, and not dealt: a slaying is no damage for temporary hit points to take.
    const [result] = await deps.adjustHp([{ target: found.hpTarget, amount: 0, multiplier: 1 }], { mode: HP_MODE.set });
    if (!result?.ok) return { ...base, state: "refused", saved: made.saved, before, after: before, why: result?.why ?? "failed" };
    Object.assign(entry, { before: result.before, after: result.after, applied: result.before - result.after });
  }
  if (deps.deadStatus) {
    const built = await builtConditions([deps.deadStatus], deps);
    const records = conditionRecords({ type: "conditionGrant", conditions: [deps.deadStatus], lasts: "instant" }, card, { resist, startTime: deps.now(), key, duration: { none: "noDuration" }, spell: deps.spell, built });
    entry.recordIds = await deps.createRecords(found.actor, records);
  }
  return entry;
}

/** The entries of a card row that destroyed a weapon, other than `id`: what the cast's count of weapons has spent. */
const destroyedCount = (card, rowKey, id) => Object.entries(card.entries ?? {}).filter(([k, e]) => k !== id && k.endsWith(`_${rowKey}`) && e?.state === "applied" && e.destroyed).length;

/**
 * A row that destroys one weapon of its holder: the weapon the entry names (the seat's pick for this holder at the cast, else `pickWeapon`'s default), on a failed save, up to the spell's
 * count of weapons across the whole cast. The weapon is marked destroyed through equipment's `setDestroyed` and never deleted; an Undo clears the mark. A weapon that is gone, no longer a weapon or already destroyed
 * is refused as `badItem` and written as an entry that did nothing, and a holder with none is an applied entry that names no weapon.
 */
async function applyDestroyItem({ card, keyed, id, resist, found, deps, existing, base }) {
  const made = savedOn(keyed.row, card, resist);
  if (!wholeOrNone(made)) return { ...base, state: "judge", saved: made.saved };
  const named = existing.item ?? null;
  if (!named) return { ...base, state: "applied", saved: made.saved, item: null, recordIds: [] };
  const weapon = found.actor.items?.get?.(named.id) ?? null;
  if (!weapon || weapon.type !== "weapon" || isDestroyed(weapon)) return { ...base, state: "refused", saved: made.saved, item: named, why: "badItem" };
  if (made.fraction === 0) return { ...base, state: "applied", saved: true, item: named, recordIds: [] };
  const cap = Number.isFinite(deps.itemCap) ? deps.itemCap : null;
  if (cap !== null && destroyedCount(card, keyed.key, id) >= cap) return { ...base, state: "refused", saved: made.saved, item: named, why: "overCount" };
  await deps.setDestroyed(weapon, true);
  return { ...base, state: "applied", saved: made.saved, item: named, destroyed: named, recordIds: [] };
}

/** What a destroy row's relay check holds the entry to: the weapon the card names is one the target still carries live, or, where the card names none, that the target still has none. */
function checkItem(keyed, _e, world, { card, targetKey }) {
  if (typeof world.weaponOf !== "function") return null;
  const named = card.entries?.[entryId(targetKey, keyed.key)]?.item?.id ?? null;
  return (world.weaponOf(named)?.id ?? null) === named ? null : "badItem";
}

/** A row that writes nothing to a target: its entry is applied and holds no record. A kind whose row is a card line opens no entry, so this is what an entry of one would be. */
async function applyNothing({ base }) {
  return { ...base, state: "applied", saved: null, recordIds: [] };
}

/**
 * A row that ends other spells: a throw against each one standing on the target
 * (`cast-dispel.mjs`), kept from a target that saved; a row that lasts writes the record of `applyIgnite` instead.
 * @param {{card: object, keyed: {row: object}, resist: object | null, found: object, deps: object, base: object}} ctx
 * @returns {Promise<object>}
 */
async function applyDispel(ctx) {
  const { card, keyed, resist, found, deps, base } = ctx;
  if (keyed.row.lasts !== "instant") return applyIgnite(/** @type {Parameters<typeof applyIgnite>[0]} */ (ctx));
  const { fraction, saved } = savedOn(keyed.row, card, resist);
  if (fraction === 0) return { ...base, state: "applied", saved, ends: [], recordIds: [] };
  return dispelEntry({ row: keyed.row, card, caster: { level: null, attack: null, ...deps.dispeller }, found, deps, base: { ...base, saved } });
}

/** The appliers of the record family: one record on the recipient, timed by the row's own `lasts`. */
const RECORDING = Object.freeze({ apply: applyIgnite, check: (keyed, e, world) => checkRounds(keyed.row, e, world) });

/** The appliers of what helps or moves a creature. */
const CARRYING = Object.freeze({ ...RECORDING, apply: applyCarried });

/** The appliers of a record a saving throw may spare its target. */
const SAVED_RECORDING = Object.freeze({ ...RECORDING, apply: applySavedRecord });

/**
 * The row kinds a cast applies with no amount of their own, by type: the one dispatch (`cast-kinds.mjs` holds the same types' card and entry facts). Each entry:
 * `apply(ctx)` writes one row on one target and returns the card's entry, where `ctx` is `{card, keyed, id, resist, found, deps, existing, base, rounds, gate}` (`gate`: the target's gate for this row, null for the caster's own target);
 * `check(keyed, request, world, {card, targetKey})` is what the relay holds a request for it to beyond the common checks (a refusal word, or null).
 * A new kind is added here and in `APPLY_KINDS`; a kind that takes a step instead of an apply (a summoning) is in `APPLY_KINDS` alone.
 */
const APPLIERS = Object.freeze({
  ignite: RECORDING,
  illusion: RECORDING,
  detect: RECORDING,
  light: RECORDING,
  dispel: Object.freeze({ ...RECORDING, apply: applyDispel }),
  createObject: RECORDING,
  capability: CARRYING,
  movement: CARRYING,
  teleport: CARRYING,
  sense: RECORDING,
  wall: RECORDING,
  afflictionDelay: RECORDING,
  curse: SAVED_RECORDING,
  transform: SAVED_RECORDING,
  purify: Object.freeze({ apply: applyNothing }),
  seal: Object.freeze({ apply: applyNothing }),
  conditionGrant: Object.freeze({ apply: applyConditionGrant, check: (keyed, e, world) => checkRounds(keyed.row, e, world) }),
  conditionRemove: Object.freeze({ apply: applyConditionRemove }),
  slay: Object.freeze({ apply: applySlay }),
  destroyItem: Object.freeze({ apply: applyDestroyItem, check: checkItem }),
});

/** The appliers of a row type, or null where the type is not a kind of the dispatch. */
export const applyKind = (type) => (Object.hasOwn(APPLIERS, type) ? APPLIERS[type] : null);

/** The records of one row of temporary hit points on one bearer, for the cast's duration, before they hold their amount. */
async function temporaryRecords({ card, keyed, deps }) {
  const row = { type: "conditionGrant", conditions: [STATUS_TEMPORARY], lasts: "duration" };
  const built = await builtConditions([STATUS_TEMPORARY], deps);
  return conditionRecords(row, card, { resist: null, startTime: deps.now(), key: keyed.key, duration: deps.duration ?? { none: "noDuration" }, spell: deps.spell, built });
}

/** One row on one target: the entry it leaves. `keyed` is the spell's own row, `id` its entry's id. */
async function applyRow({ card, keyed, id, rolled, hits = null, resist, found, deps, existing, rounds = null, gate = null }) {
  const { row } = keyed;
  const by = deps.by ?? null;
  if (row.healKind === TEMPORARY) return applyTemporary({ amount: rolled, found, deps, base: { rolled, by }, make: () => temporaryRecords({ card, keyed, deps }) });
  if (hits) return applyInstances({ card, keyed, hits, resist, found, deps, existing });
  const base = { rolled, by, ...(existing.throw ? { throw: existing.throw } : {}) };
  const kind = applyKind(row.type);
  // A kind has no amount, so a figure the card never held is no "rolled" on its entry.
  if (kind) return kind.apply({ card, keyed, id, resist, found, deps, existing, base: Number.isFinite(rolled) ? base : { ...base, rolled: undefined }, rounds, gate });
  // The defenses are read from the actor this client writes, as they stand now.
  const defenses = { ...(deps.defenses ? deps.defenses(found.actor) : actorDefenseRead(found.actor)), kinds: creatureKinds(found.actor) };
  const amount = amountOf(row, card, resist, rolled, defenses);
  if (amount.judge) return { ...base, state: "judge", saved: amount.saved, ...(amount.defense ? { fraction: amount.fraction, steps: amount.steps, defense: amount.defense } : {}) };
  const entry = { ...base, state: "applied", saved: amount.saved, fraction: amount.fraction, applied: amount.applied, steps: amount.steps };
  const before = found.hpTarget?.hp?.value ?? null;
  if (amount.applied > 0 && found.hpTarget) {
    const mode = row.type === "heal" ? HP_MODE.heal : HP_MODE.damage;
    if (mode === HP_MODE.heal && pastHealing(found.actor)) return { ...entry, state: "refused", before, after: before, why: "pastHealing" };
    /** @type {import("./cast-amount.mjs").CardEntry[]} */
    const [result] = await deps.adjustHp([{ target: found.hpTarget, amount: amount.applied, multiplier: 1 }], { mode, ...(row.type === "heal" ? { nonlethal: true } : {}) });
    if (!result?.ok) return { ...entry, state: "refused", before, after: before, why: result?.why ?? "failed" };
    return { ...entry, before: result.before, after: result.after, ...carriedChange(result), targetUuid: found.hpTarget.key };
  }
  return { ...entry, before, after: before, targetUuid: found.hpTarget?.key ?? null };
}

/**
 * A thrown row's hits on one target as one entry: each hit rounds and meets the
 * target's defenses alone (`amountOf`), the amounts are summed, and one
 * `adjustHp` writes the sum, so one Undo takes it back. A hit the module cannot
 * compute makes the whole entry the Judge's and writes nothing. The entry keeps
 * every instance, the missed ones as they were thrown and each hit with what it
 * applied.
 * @param {{card: object, keyed: {row: object, key: string}, hits: Hit[], resist: object | null, found: {actor: Actor, hpTarget: {key?: string, hp?: {value?: number}} | null}, deps: {by?: string, defenses?: (actor: Actor) => object, adjustHp: (entries: object[], opts: object) => Promise<Array<{ok: boolean, before?: number, after?: number, why?: string}>>}, existing: {instances?: Hit[]}}} ctx
 * @returns {Promise<object>}
 */
async function applyInstances({ card, keyed, hits, resist, found, deps, existing }) {
  const { row } = keyed;
  const by = deps.by ?? null;
  const defenses = { ...(deps.defenses ? deps.defenses(found.actor) : actorDefenseRead(found.actor)), kinds: creatureKinds(found.actor) };
  const amounts = /** @type {Array<{judge?: boolean, saved?: boolean | null, fraction?: number, defense?: object, applied: number, steps?: object[]}>} */ (hits.map((hit) => amountOf(row, card, resist, Number(hit.rolled), defenses)));
  const held = Array.isArray(existing.instances) && existing.instances.length ? existing.instances : hits.map((hit) => ({ ...hit, state: "pending" }));
  const judged = amounts.find((a) => a.judge);
  const first = amounts[0];
  let next = 0;
  const instances = held.map((inst) => {
    if (inst.state !== "pending" || next >= hits.length) return inst;
    const at = next++;
    const made = amounts[at];
    const hit = { ...inst, rolled: Number(hits[at].rolled), critical: hits[at].critical === true };
    // A judged entry writes nothing, so none of its hits reads as applied.
    if (judged) return made.judge ? { ...hit, state: "judge", ...(made.defense ? { defense: made.defense } : {}) } : hit;
    return { ...hit, state: "applied", applied: made.applied, steps: made.steps };
  });
  if (judged) return { by, state: "judge", saved: judged.saved, instances, ...(judged.defense ? { fraction: judged.fraction, defense: judged.defense } : {}) };
  const applied = amounts.reduce((sum, a) => sum + a.applied, 0);
  const entry = { by, state: "applied", saved: first?.saved ?? null, fraction: first?.fraction ?? null, applied, instances };
  const before = found.hpTarget?.hp?.value ?? null;
  if (applied > 0 && found.hpTarget) {
    const [result] = await deps.adjustHp([{ target: found.hpTarget, amount: applied, multiplier: 1 }], { mode: HP_MODE.damage });
    if (!result?.ok) return { ...entry, state: "refused", before, after: before, why: result?.why ?? "failed" };
    return { ...entry, before: result.before, after: result.after, ...carriedChange(result), targetUuid: found.hpTarget.key };
  }
  return { ...entry, before, after: before, targetUuid: found.hpTarget?.key ?? null };
}

/**
 * Take one applied entry back: the hit points return to what they were before,
 * the records it made are deleted by id, the effects it lifted are recreated under
 * their own ids (`restoreRecords`) and the weapon it marked destroyed is cleared
 * (`clearDestroyed`).
 * @param {import("./cast-amount.mjs").CardEntry} entry  an entry the card holds
 * @param {object} deps  `{resolve, restoreHp, deleteRecords(actor, ids), restoreRecords(actor, datas), clearDestroyed(actor, itemId)}` and the card's target
 * @param {{uuid: string}} target
 * @returns {Promise<object>} the entry as it now stands
 */
export async function undoEntry(entry, target, deps) {
  if (entry?.state !== "applied") return entry;
  const found = await deps.resolve(target.uuid);
  if (found?.actor && Number.isFinite(entry.before) && Number.isFinite(entry.after) && (entry.before !== entry.after || entry.temporary) && found.hpTarget) {
    await deps.restoreHp([{ target: found.hpTarget, ok: true, before: entry.before, after: entry.after, ...carriedChange(entry) }]);
  }
  if (found?.actor && entry.recordIds?.length) await deps.deleteRecords(found.actor, entry.recordIds);
  if (found?.actor && entry.lifted?.length) await deps.restoreRecords?.(found.actor, entry.lifted);
  if (found?.actor && entry.destroyed?.id) await deps.clearDestroyed?.(found.actor, entry.destroyed.id);
  return { ...entry, state: "undone" };
}

/**
 * Take one entry back, and with it every applied entry of its target that names
 * the same record: a modifier group's entries share one buff record, so the
 * record is deleted once and all of them are marked undone.
 *
 * @param {object} card
 * @param {string} targetKey
 * @param {string} rowKey  the entry that was pressed
 * @param {object} deps  as `undoEntry`
 * @returns {Promise<Record<string, object>>} the entries to write, by id
 */
export async function undoEntries(card, targetKey, rowKey, deps) {
  const id = entryId(targetKey, rowKey);
  const first = card.entries?.[id];
  const target = card.targets?.[targetKey];
  const out = {};
  if (!first || !target) return out;
  out[id] = await undoEntry(first, target, deps);
  if (first.state !== "applied" || !first.recordIds?.length) return out;
  for (const [otherId, other] of Object.entries(card.entries)) {
    if (otherId === id || !otherId.startsWith(`${targetKey}_`) || other.state !== "applied") continue;
    if (other.recordIds?.some((r) => first.recordIds.includes(r))) out[otherId] = { ...other, state: "undone" };
  }
  return out;
}

/* -------------------------------------------- */
/*  Foundry                                      */
/* -------------------------------------------- */

/**
 * The ids, of those a card names, of effects the cast itself wrote: each one held
 * by `effects` whose spell-effect mark carries the anchor's `castId` and
 * `casterUuid`. With no anchor, none.
 * @param {{get: (id: string) => object|undefined}} effects  an actor's effects
 * @param {string[]} ids
 * @param {{castId: string, casterUuid: string}|null} anchor
 * @returns {string[]}
 */
export function anchoredRecordIds(effects, ids, anchor) {
  if (!anchor?.castId) return [];
  return ids.filter((id) => {
    const mark = spellEffectOf(effects.get(id));
    return Boolean(mark) && mark.castId === anchor.castId && mark.casterUuid === (anchor.casterUuid ?? "");
  });
}

/**
 * What the world says of the spell behind a standing record (`cast-dispel.mjs` `SpellRead`).
 * @param {{spellUuid: string}} record
 * @returns {Promise<{name: string, curse: boolean, self: boolean}>}
 */
async function readStandingSpell({ spellUuid }) {
  await fromUuid(splitPowerUuid(spellUuid).uuid).catch(() => null);
  const spell = spellOfUuid(spellUuid);
  if (!spell) return { name: "", curse: false, self: false };
  const { castGateExtrasOf } = await import("./cast-spell.mjs");
  const { byCookbookId, libraryTwinReady } = await import("../lib/library.mjs");
  await libraryTwinReady(spell);
  const lookups = { byCookbookId, fromUuidSync: (/** @type {string} */ uuid) => fromUuidSync(uuid) };
  const { rows } = /** @type {{rows: Array<{type?: string}>}} */ (rowsOf(spell, lookups));
  const { target } = /** @type {{target?: {model?: string}}} */ (castGateExtrasOf(spell, lookups));
  return { name: spell.name, curse: rows.some((row) => row.type === "curse"), self: target?.model === "self" };
}

/**
 * The dependencies of a live write, on whichever client runs it. `anchor` is the
 * cast's `{castId, casterUuid}`: `deleteRecords` deletes only the effects whose
 * spell-effect mark carries both, so a record id the card names reaches nothing
 * the cast did not write. Without an anchor it deletes none.
 */
export async function liveApplyDeps(messageId, { writeEntry, by = null, anchor = null } = {}) {
  const { adjustHp, restoreHp, resolveTargets } = await import("../lib/hp.mjs");
  const { loseToSave, lift, STATUS_DEAD } = await import("../lib/status-effects.mjs");
  const { statusEffectData, impliedStatuses } = await import("../lib/held-condition.mjs");
  return {
    messageId,
    adjustHp,
    restoreHp,
    lose: loseToSave,
    lift,
    conditionData: statusEffectData,
    impliedStatuses,
    deadStatus: STATUS_DEAD,
    setDestroyed: async (item, on) => (await import("../equipment/actions.mjs")).setDestroyed(item, on),
    clearDestroyed: async (actor, itemId) => {
      const item = actor.items?.get?.(itemId);
      if (item) await (await import("../equipment/actions.mjs")).setDestroyed(item, false);
    },
    // Effects an Undo puts back keep their own ids; one a later write already holds is not made twice.
    restoreRecords: async (actor, datas) => {
      const fresh = datas.filter((d) => d?._id && !actor.effects.has(d._id));
      if (fresh.length) await actor.createEmbeddedDocuments("ActiveEffect", fresh, { keepId: true });
    },
    endRecords: (actor, ids) => actor.deleteEmbeddedDocuments("ActiveEffect", ids),
    spellRead: readStandingSpell,
    now: () => game.time.worldTime,
    by: by ?? game.user.id,
    writeEntry,
    resolve: async (uuid) => {
      const doc = await fromUuid(uuid);
      const token = doc?.documentName === "Token" ? doc : null;
      const actor = token?.actor ?? (doc?.documentName === "Actor" ? doc : null);
      if (!actor) return null;
      const [hpTarget] = resolveTargets(token ? { tokens: [token] } : { actors: [actor] });
      return { actor, token, hpTarget: hpTarget ?? null };
    },
    // The begun fight the bearer is a combatant of, as this client reads it; none where the bearer holds no turn to count.
    fight: async ({ actor, token }) => {
      const held = heldFight(actor, { token });
      return held ? { combatId: held.combat.id, combatantId: held.combatant.id } : null;
    },
    createRecords: async (actor, datas) => (await actor.createEmbeddedDocuments("ActiveEffect", datas)).map((e) => e.id),
    deleteRecords: async (actor, ids) => {
      const own = anchoredRecordIds(actor.effects, ids, anchor);
      if (own.length) await actor.deleteEmbeddedDocuments("ActiveEffect", own);
    },
  };
}

/** The actor a card target names: the target itself where it is an actor (a recurring prompt's bearers are actors), else its token's actor. */
const actorOfTarget = (doc) => (doc?.documentName === "Actor" ? doc : (doc?.actor ?? null));

/** Is this a token of the caster whose spell the card names? The card's token uuid is the seat's word, so it is read only where it checks. */
const tokenOfCaster = (token, caster) => Boolean(token && caster && (token.actor === caster || (token.actor?.uuid && token.actor.uuid === caster.uuid)));

/**
 * The duration the cast's records are timed by, recomputed from the spell and the
 * card's caster level. A `dice` duration cannot be recomputed (the roll was the
 * casting client's), so the card's figure stands where it lies between the
 * formula's extremes in the same units, and the shortest otherwise.
 */
async function recomputeDuration(spell, card) {
  const { castDurationOf } = await import("./cast-spell.mjs");
  const { byCookbookId } = await import("../lib/library.mjs");
  const lookups = { byCookbookId, fromUuidSync: (u) => fromUuidSync(u) };
  const level = card.casterLevel?.value;
  const exact = castDurationOf(spell, lookups, level, undefined, card.mode);
  if (exact?.none !== "noRoll") return exact;
  const low = castDurationOf(spell, lookups, level, (f) => formulaBounds(f)?.min, card.mode);
  const high = castDurationOf(spell, lookups, level, (f) => formulaBounds(f)?.max, card.mode);
  const asked = card.duration;
  const fits = asked && !asked.none && !low.none && !high.none && asked.units === low.units && asked.units === high.units && asked.value >= low.value && asked.value <= high.value;
  return fits ? { value: asked.value, units: asked.units } : low;
}

/**
 * What the cast's records are built from, read off the spell and the caster the
 * card names and never off the card's own display: the spell's keyed rows for the
 * card's mode and picks, the spell as a record names it, the caster's alignment,
 * the duration, and the weapon the card names where it is a weapon of the
 * target's actor. `recompute` takes the duration from the spell again (the GM's
 * client); otherwise the card's own stands (the client that cast it).
 */
async function castInputs(card, targetDoc, { recompute = false } = {}) {
  await racesReady();
  const { byCookbookId, cookbookId, libraryTwinReady } = await import("../lib/library.mjs");
  const { castGateExtrasOf } = await import("./cast-spell.mjs");
  const caster = card ? fromUuidSync(card.casterUuid) : null;
  const spell = card ? spellOfUuid(card.spellUuid) : null;
  // The rows, the gate's extras and the recomputed duration below read the spell's twin synchronously.
  await libraryTwinReady(spell);
  const lookups = { byCookbookId, fromUuidSync: (u) => fromUuidSync(u) };
  const rows = spell ? rowsForMode(rowsOf(spell, lookups).rows, card.mode, card.picks, castAt(card)) : [];
  const pick = card?.item?.id ? actorOfTarget(targetDoc)?.items?.get?.(card.item.id) : null;
  // The gates read the spell's figures as they stand now and the card's caster level.
  const extras = spell ? castGateExtrasOf(spell, lookups, castAt(card)) : null;
  return {
    caster,
    spell,
    rows,
    // The spell's count of targets (and of weapons a destroy row may take across the cast) at the card's caster and invocation levels; null where the import read none.
    itemCap: extras ? targetCount(extras.target, card?.casterLevel?.value ?? null, { reads: extras.reads?.count === true, invocation: castAt(card).invocationLevel }).value : null,
    gate: (actor, row, allowed = false) => targetGate({ actor, extras, row, level: card?.casterLevel?.value ?? null, allowed }),
    dispeller: { level: numOrNull(card?.casterLevel?.value), attack: numOrNull(caster?.system?.attack?.throw), by: Number(card?.throwBy) || 0 },
    item: pick?.type === "weapon" ? { id: pick.id, name: pick.name } : null,
    spellMeta: spell ? { uuid: spell.uuid, name: spell.name, img: spell.img, id: cookbookId(spell) || null, cite: spell.flags[MODULE_ID]?.[FLAG_SPELL]?.cite ?? "" } : null,
    sourceAlignment: caster ? actorAlignment(caster) || null : null,
    duration: spell && recompute ? await recomputeDuration(spell, card) : (card?.duration ?? { none: "noDuration" }),
  };
}

/**
 * The spell and rows a card's request is checked against, read as the live world
 * gives them. `card` stands in for the message's own (a recurring prompt's, with
 * the request's resist and target on it), and `source` is the card the spell, rows,
 * mode, picks and duration are read from (the prompt's original cast card).
 */
export async function worldFor(req, message, { card: given = null, source = null } = {}) {
  const card = given ?? message?.flags?.[MODULE_ID]?.castCard ?? null;
  const user = game.users.get(req.requestUserId);
  const targetDoc = card?.targets?.[req.targetKey] ? fromUuidSync(card.targets[req.targetKey].uuid) : null;
  const inputs = await castInputs(source ?? card, targetDoc, { recompute: true });
  const { caster, spell, rows } = inputs;
  let resist = null;
  const targetActor = actorOfTarget(targetDoc);
  if (targetActor && card?.save?.category) {
    const { saveSpec } = await import("../lib/saves.mjs");
    const { ownSaveRows, spellSaveParts } = await import("./cast-mods.mjs");
    const { castAbilitiesOf, castSaveParts } = await import("./cast-ability-use.mjs");
    const casterToken = card.casterTokenUuid ? fromUuidSync(card.casterTokenUuid) : null;
    const against = caster ? { actor: caster, token: tokenOfCaster(casterToken, caster) ? casterToken : null } : null;
    // What the save resists is the spell's own rows' damage, as the cast read it, so the target's defenses join this throw as they joined that one.
    const spec = saveSpec(targetActor, card.save.category, {
      situational: card.situational ?? null,
      against,
      bearerToken: targetDoc.documentName === "Token" ? targetDoc : null,
      damage: resistedDamage(rows),
      // The caster's abilities, read live as the casting client read them, so the throw's bounds are the same.
      // The spell's own save modifier joins it where the card says the seat switched it on, its figure read from the spell at the card's level.
      parts: [...castSaveParts(castAbilitiesOf(caster, spell, undefined, card.mode)), ...spellSaveParts(spell?.flags[MODULE_ID]?.[FLAG_SPELL]?.save, { level: card.casterLevel?.value ?? null, applied: card.saveMod === true, label: card.spellName })],
      // The spell's own save rows, read for this saver as the casting seat read them.
      ownRows: ownSaveRows(rows, { level: card.casterLevel?.value ?? null, label: card.spellName, cite: card.cite }),
    });
    // An exploding die has no highest total (Foundry's maximized explosion never ends), so its lowest total bounds the throw from below alone.
    const exploding = /^\s*\d*d\d+x/i.test(spec.formula);
    const bounds = formulaBounds(spec.formula.replace(/^(\s*\d*d\d+)x/i, "$1"));
    // The throw's formula opens with its die: that die's extremes bound the `natural` a resist may carry.
    const die = formulaBounds(/^\s*\d*d\d+/i.exec(spec.formula)?.[0] ?? "");
    // A throw whose extremes cannot be read leaves no resist to check a request against.
    if (bounds) resist = { target: spec.target, min: bounds.min, max: exploding ? Infinity : bounds.max, die, auto: Boolean(spec.auto) };
  }
  const { rowSpecOf } = await import("./cast-spell.mjs");
  const specs = new Map();
  for (const keyed of rows) specs.set(keyed.key, caster && spell ? await rowSpecOf(caster, spell, card, keyed) : null);
  return {
    message: message ? { authorId: message.author?.id ?? message.user?.id } : null,
    card,
    ownsCaster: !user || user.isGM || caster?.testUserPermission?.(user, "OWNER") === true,
    ownsTarget: !user || user.isGM || targetActor?.testUserPermission?.(user, "OWNER") === true,
    spellOfCaster: Boolean(spell && caster && spell.parent?.uuid === caster.uuid),
    rows,
    resist,
    // A card its author can edit is believed on a target let in only where a Judge asks, or a Judge posted it.
    gateOf: targetActor && !card.targets[req.targetKey].self ? (row) => inputs.gate(targetActor, row, Boolean(card.targets[req.targetKey].allowed) && (!user || user.isGM || message?.author?.isGM === true)) : null,
    // The weapon a destroy row takes from this target as the world stands now, for the relay to hold against the card's.
    weaponOf: targetActor ? (named) => chosenWeapon(targetActor, named) : null,
    item: inputs.item,
    inputs,
    roundsBoundsOf: (row) => roundsBounds(roundsFormulaOf(row), formulaBounds),
    boundsOf: (keyed, critical) => {
      const spec = specs.get(keyed.key);
      return spec ? damageBounds(spec, { critical, thrown: rowNeedsThrow(keyed.row) }, formulaBounds) : null;
    },
  };
}

/** What `applyOnTarget` reads of a cast, from `castInputs`. */
export const castDeps = (inputs) => ({ rows: inputs.rows, duration: inputs.duration, item: inputs.item, spell: inputs.spellMeta, sourceAlignment: inputs.sourceAlignment, gate: inputs.gate, itemCap: inputs.itemCap, dispeller: inputs.dispeller });

/**
 * The relay's handler, on the GM's client: check, then apply. Answers
 * `{ok}` or `{ok: false, reason}`.
 * @param {object} payload  `{requestUserId, messageId, targetKey, resist, entries}`
 */
export async function magicCastRelay(payload = {}) {
  await throwsSet.load();
  const message = game.messages.get(payload.messageId);
  const world = await worldFor(payload, message);
  const verdict = checkApplyRequest(payload, world);
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const { updateEntry } = await import("./cast-card.mjs");
  const deps = { ...(await liveApplyDeps(payload.messageId, { writeEntry: (id, entry) => updateEntry(message, id, entry), by: payload.requestUserId ?? game.user.id })), ...castDeps(world.inputs) };
  const done = await applyOnTarget(world.card, payload.targetKey, payload.entries, deps);
  return { ok: true, applied: done.filter((d) => d.entry).length };
}

/**
 * Apply one target's entries, on the right client: here when this seat owns the
 * target, through the GM's client when it does not and one is connected, and
 * not at all (the entries stay pending) when no GM can.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function requestApply(message, targetKey, requests) {
  const card = message.flags?.[MODULE_ID]?.castCard;
  const doc = card?.targets?.[targetKey] ? await fromUuid(card.targets[targetKey].uuid) : null;
  if (!doc) return { ok: false, reason: "noTarget" };
  const { updateEntry } = await import("./cast-card.mjs");
  const inputs = await castInputs(card, doc);
  const asked = [...withSpared({ requests, rows: inputs.rows, entryOf: (key) => card.entries?.[entryId(targetKey, key)] }), ...missingGroupKeys(card, targetKey, requests, inputs.rows).map((rowKey) => ({ rowKey }))];
  // Applying here writes the card's entry, which only a seat that can edit the card does; any other asks the GM's client.
  if (game.user.isGM || (doc.actor?.isOwner && message.isOwner)) {
    const deps = { ...(await liveApplyDeps(message.id, { writeEntry: (id, entry) => updateEntry(message, id, entry) })), ...castDeps(inputs) };
    await applyOnTarget(card, targetKey, asked, deps);
    return { ok: true };
  }
  if (!game.users.activeGM) return { ok: false, reason: "noGm" };
  const { executeAsGM } = await import("../lib/sockets.mjs");
  const answer = await executeAsGM(CAST_APPLY_HANDLER, { messageId: message.id, targetKey, resist: card.targets[targetKey].resist ?? null, entries: asked });
  return answer?.ok ? { ok: true } : { ok: false, reason: answer?.reason ?? "noAnswer" };
}

/** The actor a stored card target names, read as the world stands. */
const targetActorOf = (card, targetKey) => actorOfTarget(card?.targets?.[targetKey] ? fromUuidSync(card.targets[targetKey].uuid) : null);

/**
 * Take one entry back on this client: the target's hit points and records and then
 * the card's entries are written here. The records deleted are the cast's own
 * (`anchoredRecordIds`), and the entry is claimed in flight so a second press passes it by.
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
async function undoHere(message, targetKey, rowKey, by) {
  const key = `undo:${message.id}:${entryId(targetKey, rowKey)}`;
  return holdOnce(inFlight, key, { ok: false, reason: "inFlight" }, async () => {
    const card = message.flags?.[MODULE_ID]?.castCard;
    const { updateEntry } = await import("./cast-card.mjs");
    const deps = await liveApplyDeps(message.id, { writeEntry: (id, entry) => updateEntry(message, id, entry), by, anchor: { castId: card.castId, casterUuid: card.casterUuid } });
    const next = await undoEntries(card, targetKey, rowKey, deps);
    for (const [id, entry] of Object.entries(next)) await updateEntry(message, id, entry);
    return { ok: true };
  });
}

/**
 * The relay's Undo handler, on the GM's client: check, then take the entry back.
 * Answers `{ok}` or `{ok: false, reason}`.
 * @param {object} payload  `{requestUserId, messageId, targetKey, rowKey}`
 */
export async function magicCastUndo(payload = {}) {
  const message = game.messages.get(payload.messageId);
  const world = await worldFor(payload, message);
  const card = world.card;
  const found = card?.targets?.[payload.targetKey] ? await fromUuid(card.targets[payload.targetKey].uuid) : null;
  const token = found?.documentName === "Token" ? found : null;
  const actor = token?.actor ?? (found?.documentName === "Actor" ? found : null);
  let targetHp = null;
  if (actor) {
    const { resolveTargets } = await import("../lib/hp.mjs");
    targetHp = resolveTargets(token ? { tokens: [token] } : { actors: [actor] })[0]?.hp?.value ?? null;
  }
  const verdict = checkUndoRequest(payload, { ...world, targetHp });
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  return undoHere(message, payload.targetKey, payload.rowKey, payload.requestUserId ?? game.user.id);
}

/**
 * Take one entry of a card back, on the right client: here when this seat can
 * write both the card and the target's actor, through the GM's client when it
 * cannot, and not at all when no GM is connected (the transport's own notice
 * says so, and the reason is `noGm`).
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function requestUndo(message, targetKey, rowKey) {
  const card = message.flags?.[MODULE_ID]?.castCard;
  if (!card?.targets?.[targetKey]) return { ok: false, reason: "badTarget" };
  if (message.isOwner && targetActorOf(card, targetKey)?.isOwner === true) return undoHere(message, targetKey, rowKey, game.user.id);
  const { executeAsGM } = await import("../lib/sockets.mjs");
  // With no GM connected the transport tells the user and answers nothing.
  const answer = await executeAsGM(CAST_UNDO_HANDLER, { messageId: message.id, targetKey, rowKey });
  return answer?.ok ? { ok: true } : { ok: false, reason: answer === undefined ? "noGm" : (answer.reason ?? "noAnswer") };
}

/** One instance as a throw leaves it, only the fields a throw writes: the sender's word is never carried further than that. */
function instanceOfThrow(i) {
  if (i?.state === "throw") return { state: "throw" };
  const figures = { total: Number(i?.throw?.total), target: Number(i?.throw?.target), hit: i?.throw?.hit === true, critical: i?.throw?.critical === true };
  if (i?.state === "missed") return { state: "missed", throw: figures };
  return { state: "pending", rolled: Number(i?.rolled), critical: i?.critical === true, throw: figures };
}

/** The damage figures a throw adds to the card's row: the three it writes, of the type it writes them as. */
function rowOfThrow(row) {
  const out = {};
  if (typeof row?.formula === "string") out.formula = row.formula;
  if (Number.isFinite(row?.total)) out.total = row.total;
  if (typeof row?.detail === "string") out.detail = row.detail;
  return out;
}

/**
 * The write relay's Throw, on the GM's client: check, then write what the
 * throw left. The caster, the row and the gate come from the documents, and the
 * sender's word is only the throw's instances and the damage roll it made. An
 * existing target keeps every instance already resolved as the card holds it.
 */
async function writeThrow(payload, message) {
  const world = await worldFor(payload, message);
  const doc = !payload.targetKey && typeof payload.tokenUuid === "string" ? await fromUuid(payload.tokenUuid) : null;
  const token = doc?.documentName === "Token" ? doc : null;
  const verdict = checkThrowRequest(payload, { ...world, token, newGateOf: token?.actor ? (row) => world.inputs.gate(token.actor, row) : null });
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const stored = payload.targetKey ? storedInstances(world.card.entries?.[entryId(payload.targetKey, payload.rowKey)]) : [];
  const instances = payload.instances.map((i, n) => (stored[n] && stored[n].state !== "throw" ? stored[n] : instanceOfThrow(i)));
  const { writeThrown } = await import("./cast-spell.mjs");
  const wrote = await writeThrown(message, { targetKey: payload.targetKey || null, rowKey: payload.rowKey, token, instances, row: rowOfThrow(payload.row) });
  return { ok: true, targetKey: wrote.targetKey };
}

/** The write relay's "Apply to my targets", on the GM's client: check, then build the card's targets from the presser's tokens and apply what is pending. */
async function writeTargets(payload, message) {
  const world = await worldFor(payload, message);
  const uuids = Array.isArray(payload.tokenUuids) ? payload.tokenUuids : [];
  const tokens = await Promise.all(uuids.map(async (uuid) => {
    const doc = typeof uuid === "string" ? await fromUuid(uuid) : null;
    return doc?.documentName === "Token" ? doc : null;
  }));
  // The count the press judged (`pressApplyTargets`): the same figure and the same rows. A Judge's request is warned on its own seat, never refused here.
  const byJudge = game.users.get(payload.requestUserId)?.isGM === true;
  const targetCap = byJudge || !takesTargets(world.rows) ? null : world.inputs.itemCap;
  const verdict = checkTargetsRequest(payload, { ...world, tokens, targetCap });
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const { applyTargetsFrom } = await import("./cast-spell.mjs");
  return applyTargetsFrom(message, tokens);
}

/** The write relay's Revert stamp, on the GM's client: check, then mark the card reverted. */
async function writeRevert(payload, message) {
  const world = await worldFor(payload, message);
  const verdict = checkRevertRequest(payload, world);
  if (verdict.refused) return { ok: false, reason: verdict.refused };
  const { markReverted } = await import("./cast-card.mjs");
  await markReverted(message);
  return { ok: true };
}

const WRITERS = { [WRITE_OPS.throw]: writeThrow, [WRITE_OPS.targets]: writeTargets, [WRITE_OPS.revert]: writeRevert };

/**
 * The write relay's handler, on the GM's client: the card writes a seat that
 * owns the caster but cannot edit the card asks for (`WRITE_OPS`). The op's
 * claim is taken before anything is read, so a second request for the same
 * entry, or the same card, passes while the first is under way. Answers `{ok}`
 * or `{ok: false, reason}`; a throw's answer carries the entry's `targetKey`.
 * @param {object} payload  `{requestUserId, op, messageId, ...the op's fields}`
 */
export async function magicCastWrite(payload = {}) {
  const writer = Object.hasOwn(WRITERS, payload.op) ? WRITERS[payload.op] : null;
  if (!writer) return { ok: false, reason: "badOp" };
  const key = payload.op === WRITE_OPS.throw ? `throw:${payload.messageId}:${payload.targetKey ? entryId(payload.targetKey, payload.rowKey) : payload.rowKey}` : `${payload.op}:${payload.messageId}`;
  return holdOnce(inFlight, key, { ok: false, reason: "inFlight" }, () => writer(payload, game.messages.get(payload.messageId)));
}

/**
 * Ask the GM's client for one card write. Answers the handler's `{ok, ...}`, or
 * `{ok: false, reason}` where it refused, nobody answered (`noAnswer`) or none is
 * connected (`noGm`).
 * @param {string} op  one of `WRITE_OPS`
 * @param {object} message  the cast card's chat message
 * @param {object} [fields]  the op's payload
 */
export async function requestWrite(op, message, fields = {}) {
  const { executeAsGM } = await import("../lib/sockets.mjs");
  const answer = await executeAsGM(CAST_WRITE_HANDLER, { op, messageId: message.id, ...fields });
  if (answer?.ok) return answer;
  return { ok: false, reason: answer === undefined ? "noGm" : (answer.reason ?? "noAnswer") };
}

let registered = false;

/** Register the relay's handlers on lib's socket transport. Once, at `init`. */
export async function registerCastRelay() {
  if (registered) return;
  registered = true;
  const { registerHandler } = await import("../lib/sockets.mjs");
  registerHandler(CAST_APPLY_HANDLER, magicCastRelay);
  registerHandler(CAST_UNDO_HANDLER, magicCastUndo);
  registerHandler(CAST_WRITE_HANDLER, magicCastWrite);
}

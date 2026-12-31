/* global game */
/**
 * Scene search's turn-plan activities and the resolution behind them. A member
 * is ASSIGNED to a check by locking a plan entry: `sceneHasty` (a round,
 * `length: "round"`, one turn on the plan) or `sceneMethodical` (a turn), whose
 * option id is the entry's key. The registry carries that and nothing else; this
 * file decides what each member may attempt (`layerOptions`, `layerRefusal`) and
 * what the check does when it resolves.
 *
 * Resolving rolls the member for themself, secretly: the target is the member's
 * own party-check target (`resolveCheck`), the die is `rollCheckFor`'s, and the
 * result goes to the Judges' card, never the table's log. `applyCheck` turns the
 * answer into the entry's next state, which is written to where the entry keeps
 * it; a found check then marks its lots on the scene's pot, shows the entries it
 * reveals and tells the map about a hidden exit.
 *
 * The party-check functions arrive through `configureSceneChecks`, since they
 * live with the formation's whole roll machinery and a suite supplies its own.
 */
import { hasCapability, heldAbility, itemHasCapability } from "../lib/capabilities.mjs";
import { docOf } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { registerTurnActivity } from "../lib/turn-activities.mjs";
import { isHurried } from "../formation/formation-model.mjs";
import { lockLevelOf } from "../formation/trap-rules.mjs";
import { CAPABILITY, CHECK, CODE, LAYER, LAYER_OF_ACTIVITY, REFUSAL, SESSION_REFUSAL } from "./constants.mjs";
import { isRoom, layerOptions, layerRefusal, seatView } from "./scene-logic.mjs";
import { skillConfig, skillFigures } from "./lore-logic.mjs";
import { HAND_STATE, applyCheck, applyHand, capabilitiesWanted, logRowOf } from "./session-logic.mjs";
import { logCheck, plateNamesOf, readOnce, readWorld, reachContext, toolsOf, worldOfPlan, writeEntryState } from "./session.mjs";
import { markSceneFound } from "./haul.mjs";
import { revealExit } from "./seams.mjs";
import { markLotsUnfound } from "../treasure/pot.mjs";

const LANG_ACTIVITY = "ACKS-LOCATION.sceneSearch.activity.";
const LANG_PLACE_PREFIX = "ACKS-LOCATION.sceneSearch.placeModifier";

/** The party-check seams: `{PARTY_CHECKS, resolveCheck, rollCheckFor, citeOf?}` (`citeOf(item)` is the page an imported ability cites),`postRoll(card)` for the Judges' card, `reveal` for `revealSecretDoor`, `planBy` for who locked a plan entry, and `takeOff` for treasure's take-off of a found lot's goods. */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneLayer} SceneLayer */
/** @typedef {import("./constants.mjs").SceneWorld} SceneWorld */
/** @typedef {{id: string|null, name: string}} Searcher */
/** @typedef {{key: string, name: string, source: string, success?: boolean}} ThrowRow */
/** @typedef {import("./session-logic.mjs").Applied} Applied */

/** @typedef {{PARTY_CHECKS: Record<string, unknown>, resolveCheck: (actor: Actor.Stored, cfg: unknown) => {target: number|null}|null, rollCheckFor: (actor: Actor.Stored, cfg: unknown, opts: object) => Promise<{row: {source: string, success?: boolean}}|null>, throwRow: (key: string, actor: Actor.Stored, cfg: unknown) => ThrowRow|null, citeOf?: (item: object) => string}} Checks */

const seams = { checks: /** @type {Checks|null} */ (null), postRoll: null, reveal: null, pot: null, planBy: null, takeOff: null };

/**
 * Supply what resolution needs from outside this feature. Called once at init
 * (and by a suite with its own).
 * @param {object} deps
 * @param {Checks} deps.checks `formation/party-rolls.mjs`, and `abilities/ability-rolls.mjs` `citeOf`
 * @param {(card: {formation: object, actor: object, key: string, layer: string, rolled: object|null, outcome: object}) => *} [deps.postRoll] posts the Judges' card
 * @param {((wall: object) => *)|null} [deps.reveal] `revealSecretDoor`: shows the wall a found exit names
 * @param {((uuid: string) => object|null)|null} [deps.pot] finds a pot pile by uuid (lib `docOf` by default)
 * @param {((formation: object, actorId: string) => string|null)|null} [deps.planBy] the id of the user who locked a member's plan entry (the turn plan's `by`)
 * @param {((pile: object, only: {cardIds: string[]}) => Promise<number>)|null} [deps.takeOff] treasure's `takeOffBodies`: takes the goods of the lots a check found off the bodies that carried them
 */
export function configureSceneChecks({ checks, postRoll = null, reveal = null, pot = null, planBy = null, takeOff = null }) {
  seams.checks = checks;
  seams.postRoll = postRoll;
  seams.reveal = reveal;
  seams.pot = pot;
  seams.planBy = planBy;
  seams.takeOff = takeOff;
}

/**
 * A party check's resolved target for a member, or null where there is none (or the resolver throws).
 * @param {Actor.Stored} actor
 * @param {unknown} cfg
 * @returns {number|null}
 */
function targetOf(actor, cfg) {
  try {
    return seams.checks.resolveCheck(actor, cfg)?.target ?? null;
  } catch {
    return null;
  }
}

/**
 * Does the member hold the searching capability the way the party's own hasty search reads it: a skilled throw, never a stand-in?
 * @param {Actor.Stored} actor
 */
const holdsSearching = (actor) => {
  try {
    return Boolean(seams.checks.resolveCheck(actor, seams.checks.PARTY_CHECKS.searchHasty));
  } catch {
    return false;
  }
};

/**
 * One member as `layerOptions` reads them: `{id, level, capabilities, tools}`,
 * with `capabilities` holding only the tokens these entries can ask for.
 * @param {Actor.Stored} actor
 * @param {SceneEntry[]} entries
 */
export function memberOf(actor, entries) {
  const capabilities = capabilitiesWanted(entries).filter((token) => (token === CAPABILITY.SEARCHING ? holdsSearching(actor) : hasCapability(actor, token)));
  return { id: actor.id, level: lockLevelOf(actor), capabilities, tools: toolsOf(actor) };
}

/**
 * The page the member's ability for a capability cites, or "" (a hand-made ability, or no checks seam to read it).
 * @param {Actor.Stored} actor
 * @param {string} token
 */
function citeOfHeld(actor, token) {
  const held = heldAbility(actor, token);
  return held ? (seams.checks?.citeOf?.(held) ?? "") : "";
}

/**
 * The member's own throw targets for these entries, from the party-check config; the thief's bonus is already inside a target, so `searchBonus` stays null. A skill's figures are `skillFigures`'.
 * @param {Actor.Stored} actor
 * @param {SceneEntry[]} entries
 */
function figuresOf(actor, entries) {
  const { PARTY_CHECKS } = seams.checks;
  const tokens = capabilitiesWanted(entries).filter((token) => token !== CAPABILITY.SEARCHING);
  return {
    hastyTarget: targetOf(actor, PARTY_CHECKS.searchHasty),
    methodicalTarget: targetOf(actor, PARTY_CHECKS.searchMethodical),
    searchBonus: null,
    ...skillFigures(tokens, (token) => ({ target: targetOf(actor, skillConfig(token)), cite: citeOfHeld(actor, token) })),
  };
}

/**
 * `layerOptions`' context for a member at the session's entries.
 * @param {SceneParty} formation
 * @param {SceneWorld} world
 * @param {Actor.Stored} actor
 */
function contextOf(formation, world, actor) {
  return { entries: world.entries, ...reachContext(formation, world.session, actor.id), figures: figuresOf(actor, world.entries) };
}

/**
 * The party-check config an entry's layer rolls: the layer's own skill, else the party's hasty or methodical search.
 * @param {SceneLayer} layer
 * @param {string} name
 */
function rollConfigOf(layer, name) {
  const { PARTY_CHECKS } = seams.checks;
  if (layer.check === CHECK.SKILL) return skillConfig(layer.capability);
  return name === LAYER.HASTY ? PARTY_CHECKS.searchHasty : PARTY_CHECKS.searchMethodical;
}

/**
 * What one member may attempt at every entry the seat can see, for a screen:
 * `[{key, layers: [{layer, mode, refusal, ...}]}]`, `layerOptions`' own rows. The
 * Judge sees every entry; a player sees what `seatView` lets through. A party
 * with no session open offers nothing.
 * @param {SceneParty} formation
 * @param {Actor.Stored} actor
 * @param {{isGM?: boolean}} [seat]
 * @returns {Array<{key: string, layers: ReturnType<typeof layerOptions>}>}
 */
export function sceneOptionsFor(formation, actor, { isGM = Boolean(game.user?.isGM) } = {}) {
  const world = readWorld(formation);
  if (!world) return [];
  const member = memberOf(actor, world.entries);
  const ctx = contextOf(formation, world, actor);
  return seatView(world.entries, { isGM }).map((entry) => ({ key: entry.key, layers: layerOptions(entry, member, ctx) }));
}

/**
 * Did a player's lock name an entry that player cannot see? The party's relay
 * runs the lock on a Judge's client with no word of who asked, so the registry's
 * own refusal cannot tell a player's hand-made request from the Judge's; the
 * plan entry's `by` (the user the lock was made for) says it, and a check never
 * resolves at an entry its locker is not shown. Both presses stamp the entry
 * before resolving it and keep it in the plan, so `by` is still there to read.
 * @param {SceneParty} formation
 * @param {Actor.Stored} actor
 * @param {string} key
 * @param {SceneEntry[]} entries
 * @returns {boolean}
 */
function namedBeyondSight(formation, actor, key, entries) {
  const by = seams.planBy?.(formation, actor.id);
  const user = by ? game.users?.get(by) : null;
  return Boolean(user) && !user.isGM && seatView(entries, { isGM: false }).every((e) => e.key !== key);
}

/**
 * Resolve one member's check at one layer of one entry: roll if it needs a
 * throw, apply the answer, write the entry's state, mark the lots it finds,
 * show what it reveals, log it and post the Judges' card. A refusal writes and
 * rolls nothing.
 *
 * @param {object} args
 * @param {SceneParty} args.formation
 * @param {Actor.Stored} args.actor the searcher
 * @param {string} args.key the entry's key
 * @param {string} args.layer `hasty` or `methodical`
 * @param {object|null} [args.edit] the figures the Judge changed on the override board
 * @returns {Promise<{ok: true, outcome: object, lots: {ids: string[], missing: string[]}|null}|{ok: false, reason: string, outcome?: object}>}
 */
export async function resolveSceneCheck({ formation, actor, key, layer, edit = null }) {
  if (!game.user?.isGM) return { ok: false, reason: SESSION_REFUSAL.NOT_ALLOWED };
  const world = readWorld(formation);
  if (!world) return { ok: false, reason: SESSION_REFUSAL.NO_SESSION };
  const entry = world.entries.find((e) => e.key === key);
  if (!entry || namedBeyondSight(formation, actor, key, world.entries)) return { ok: false, reason: SESSION_REFUSAL.UNKNOWN_ENTRY };
  const member = memberOf(actor, world.entries);
  const ctx = contextOf(formation, world, actor);

  let roll = null;
  let rolled = null;
  const asked = applyCheck({ entries: world.entries, key, layer, member, ctx, roll: null });
  if (asked.outcome.refusal) return { ok: false, reason: asked.outcome.refusal, outcome: asked.outcome };
  if (asked.outcome.code === CODE.NEEDS_ROLL) {
    const extra = placeModifier(world.entries, entry.layers[layer]);
    rolled = await seams.checks.rollCheckFor(actor, rollConfigOf(entry.layers[layer], layer), { extra, edit });
    if (!rolled) return { ok: false, reason: REFUSAL.NOT_IMPORTED };
    rolled.row.source = withPlace(rolled.row.source, extra);
    roll = { passed: rolled.row.success === true };
  }
  const applied = roll ? applyCheck({ entries: world.entries, key, layer, member, ctx, roll }) : asked;
  const lots = await settle(formation, world, entry, applied, { member, actor, at: plateNamesOf(world.entries).get(key) ?? "" });
  const { outcome } = applied;
  const card = await seams.postRoll?.({ formation, actor, key, layer, rolled, outcome });
  await logCheck(formation, logRowOf({ member, key, layer, outcome, card: card?.id ?? null }));
  return { ok: true, outcome, lots };
}

/**
 * Write what an answered check changes: the entry's state, the entries it shows,
 * the lots it finds, with who found them and where, and the hidden exits.
 * @param {SceneParty} formation
 * @param {SceneWorld} world
 * @param {SceneEntry} entry
 * @param {Applied} applied
 * @param {{member: {id: string|null}, actor: Searcher|null, at: string}} finder
 * @returns {Promise<{ids: string[], missing: string[]}|null>} the lots marked
 */
async function settle(formation, world, entry, applied, { member, actor, at }) {
  await writeEntryState(formation, entry, applied.patch);
  for (const shownKey of applied.shown) {
    const other = world.entries.find((e) => e.key === shownKey);
    if (other) await writeEntryState(formation, other, { shown: true });
  }
  let lots = null;
  if (applied.lots.length && world.session.potUuid) {
    const pile = (seams.pot ?? docOf)(world.session.potUuid);
    if (pile) {
      const marked = await markSceneFound(pile, applied.outcome, { takeOff: seams.takeOff, finder: { actorId: member.id, name: actor?.name ?? "", key: entry.key, at } });
      lots = marked.ok ? { ids: marked.ids, missing: marked.missing } : null;
    }
  }
  const scene = world.session.sceneId ? game.scenes?.get(world.session.sceneId) : null;
  for (const wallId of applied.walls) await revealExit(scene, wallId, { reveal: seams.reveal });
  return lots;
}

/**
 * What the Judge adds to every search of the place (RR 265): the room's own modifier, nothing for a proficiency's throw.
 * @param {SceneEntry[]} entries
 * @param {SceneLayer} layer
 * @returns {number}
 */
function placeModifier(entries, layer) {
  if (layer.check !== CHECK.SEARCH) return 0;
  const modifier = Number(entries.find((entry) => isRoom(entry))?.params.searchModifier);
  return Number.isInteger(modifier) ? modifier : 0;
}

/**
 * A throw's source line with the place's own modifier named, where it has one.
 * @param {string} source
 * @param {number} extra
 * @returns {string}
 */
const withPlace = (source, extra) => (extra ? [source, game.i18n.format(`${LANG_PLACE_PREFIX}.source`, { modifier: signed(extra) })].filter(Boolean).join(", ") : source);

/**
 * Set a check by the Judge's hand (`applyHand`): no throw is made, and "found"
 * hands out what the check holds, credited to `actor`. Taking a find back turns
 * its unclaimed lots unfound again. Judge-only.
 * @param {object} args
 * @param {SceneParty} args.formation
 * @param {string} args.key
 * @param {string} args.layer
 * @param {string} args.to a `HAND_STATE`
 * @param {Searcher|null} [args.actor] the member credited, or null
 * @returns {Promise<import("./constants.mjs").Answer>}
 */
export async function setSceneCheck({ formation, key, layer, to, actor = null }) {
  if (!game.user.isGM) return { ok: false, reason: SESSION_REFUSAL.NOT_ALLOWED };
  const world = readWorld(formation);
  if (!world) return { ok: false, reason: SESSION_REFUSAL.NO_SESSION };
  const entry = world.entries.find((e) => e.key === key);
  const applied = applyHand({ entries: world.entries, key, layer, to, actorId: actor?.id ?? null, reach: reachContext(formation, world.session, actor?.id ?? null) });
  if (applied.outcome.refusal) return { ok: false, reason: applied.outcome.refusal };
  const member = { id: actor?.id ?? null };
  if (to !== HAND_STATE.FOUND) {
    const pile = (seams.pot ?? docOf)(world.session.potUuid);
    const back = world.session.lots.filter((lot) => lot.thing === key && (lot.layer === layer || isRoom(entry))).map((lot) => lot.key);
    if (pile && back.length) await markLotsUnfound(pile, back);
  }
  await settle(formation, world, entry, applied, { member, actor, at: plateNamesOf(world.entries).get(key) ?? "" });
  if (to !== HAND_STATE.UNCHECKED) await logCheck(formation, { ...logRowOf({ member, key, layer, outcome: applied.outcome }), hand: true });
  return { ok: true };
}

/**
 * The override board's rows for the scene checks a press would throw: one per
 * member due. The place's own modifier is added to whatever the board holds, and
 * the row's line names it.
 * @param {SceneParty} formation
 * @param {Array<{actorId: string, layer: string, entryKey: string}>} due
 * @returns {ThrowRow[]} `askThrows`' rows, keyed by member
 */
export function sceneThrowRows(formation, due) {
  const world = readWorld(formation);
  if (!world) return [];
  const names = plateNamesOf(world.entries);
  /** @type {ThrowRow[]} */
  const rows = [];
  for (const { actorId, layer, entryKey } of due) {
    const actor = game.actors?.get(actorId);
    const check = world.entries.find((e) => e.key === entryKey)?.layers[layer];
    if (!actor || !check || check.check === CHECK.INSPECT) continue;
    const row = seams.checks?.throwRow(actorId, actor, rollConfigOf(check, layer));
    if (row) rows.push({ ...row, source: withPlace(row.source, placeModifier(world.entries, check)), name: `${actor.name}, ${names.get(entryKey) ?? ""}` });
  }
  return rows;
}

/**
 * The length in whole turns: a hasty check is one, a methodical check its layer's authored turns, else one.
 * @param {SceneLayer} layer
 * @param {string} name
 */
const turnsOf = (layer, name) => (name === LAYER.HASTY ? 1 : (layer.turns ?? 1));

/** Does the seat that asked see Judge-only entries? The user a lock's `ctx` names (`ctx.user`) where it names one, else the seat this runs on: a player's own client refuses a hidden entry here, and a request relayed to a Judge's client is held back at resolution (`namedBeyondSight`). */
const askerIsJudge = (ctx) => Boolean((ctx?.user ?? game.user)?.isGM);

/** @typedef {{formation: SceneParty, user?: {isGM: boolean}, sceneMemo?: Map<string, unknown>}} PlanCtx */

/**
 * The entries the seat that asked sees.
 * @param {PlanCtx} ctx
 * @param {SceneWorld} world
 */
const seenIn = (ctx, world) => readOnce(ctx, "seen", () => seatView(world.entries, { isGM: askerIsJudge(ctx) }));

/**
 * The registry's reason for a refusal: the `scene:` code and what the member lacks. An entry the asker cannot see is refused as unknown.
 * @param {PlanCtx} ctx
 * @param {Actor.Stored} actor
 * @param {string} optionId
 * @param {string} name
 */
function blockedOf(ctx, actor, optionId, name) {
  const { formation } = ctx;
  const world = worldOfPlan(ctx);
  if (!world) return { reason: SESSION_REFUSAL.NO_SESSION, missing: [] };
  const entry = seenIn(ctx, world).find((e) => e.key === optionId);
  if (!entry) return { reason: SESSION_REFUSAL.UNKNOWN_ENTRY, missing: [] };
  if (name === LAYER.HASTY && entry.layers.hasty.check === CHECK.SEARCH && isHurried(formation)) return { reason: "hurried", missing: [] };
  const { member, context } = readOnce(ctx, `member.${actor.id}`, () => ({ member: memberOf(actor, world.entries), context: contextOf(formation, world, actor) }));
  const refused = layerRefusal(entry, name, member, context);
  return refused ? { reason: refused.refusal, missing: refused.missing ?? [] } : null;
}

/**
 * Register `sceneHasty` and `sceneMethodical` with the turn plan's registry.
 * Called once at init on every client: the column and a player's own refusal
 * read them where the plan is shown.
 * @returns {() => void} unregisters both
 */
export function registerSceneActivities() {
  const off = Object.entries(LAYER_OF_ACTIVITY).map(([activity, name]) =>
    registerTurnActivity({
      key: activity,
      pace: name === LAYER.HASTY ? "hasty" : "methodical",
      length: name === LAYER.HASTY ? "round" : "turn",
      label: `${LANG_ACTIVITY}${name}`,
      covers: [(item) => itemHasCapability(item, CAPABILITY.SEARCHING)],
      options: (_actor, ctx) => {
        const world = worldOfPlan(ctx);
        if (!world) return [];
        const seen = seenIn(ctx, world);
        const names = readOnce(ctx, "names", () => plateNamesOf(seen));
        return seen.map((entry) => ({ id: entry.key, label: names.get(entry.key) }));
      },
      turns: (_actor, option, ctx) => {
        const entry = worldOfPlan(ctx)?.entries.find((e) => e.key === option?.id);
        return entry ? turnsOf(entry.layers[name], name) : null;
      },
      blocked: (actor, option, ctx) => (ctx?.formation ? blockedOf(ctx, actor, option?.id, name) : { reason: SESSION_REFUSAL.NO_SESSION, missing: [] }),
      resolve: (actor, option, ctx) => resolveSceneCheck({ formation: ctx.formation, actor, key: option.id, layer: name, edit: ctx.edits?.[actor.id] ?? null }),
    }),
  );
  return () => off.forEach((fn) => fn());
}

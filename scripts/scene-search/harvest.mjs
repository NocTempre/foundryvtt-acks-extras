// @ts-check
/* global game, fromUuidSync, Roll */
/**
 * Harvesting a fallen creature, the Foundry side of `harvest-logic.mjs`: the
 * parts a body's own sheet lists, the turn-plan activity a member takes one
 * through, and the part joining the scene's loot. A part is found by nobody's
 * search: it is on the body until somebody spends the turns to take it.
 *
 * A part leaves the body's sheet only where that sheet is the body's own (an
 * unlinked token's). A body that shares a world actor marks the part taken in
 * the session instead, so the next creature of the kind still has its own.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { abilitiesNamed } from "../lib/capabilities.mjs";
import { venomOn } from "../equipment/item-sheet/poison-fields.mjs";
import { creatureOf } from "../monsters/body-facts.mjs";
import { componentBar } from "../lib/body-worth.mjs";
import { HARVEST_DOC, bodyTables, harvestFigures } from "../lib/harvest.mjs";
import { SIXTHS_PER_STONE, gpText, stoneLabel } from "../lib/figure-text.mjs";
import { optTable } from "../lib/tables.mjs";
import { registerTurnActivity } from "../lib/turn-activities.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { bodyActorOf } from "../treasure/search-logic.mjs";
import { truthsOfDrop } from "../treasure/pot.mjs";
import { HARVEST, LAYER, SESSION_REFUSAL } from "./constants.mjs";
import { partOfOption, partOption, partRefusal, partsOf, takingOf, withPartEdit } from "./harvest-logic.mjs";
import { addSceneLots } from "./haul.mjs";
import { isVisible } from "./scene-logic.mjs";
import { plateNamesOf, readWorld, writeEntryState, writeSession } from "./session.mjs";

/** @typedef {import("./constants.mjs").SceneEntry} SceneEntry */
/** @typedef {import("./constants.mjs").SceneParty} SceneParty */
/** @typedef {import("./constants.mjs").Answer} Answer */
/** @typedef {import("./harvest-logic.mjs").Part} Part */
/** @typedef {{id: string, name: string, type?: string, flags?: Record<string, {spoil?: boolean, poison?: unknown, bodyPart?: import("../lib/body-worth.mjs").BodyPart}|undefined>, system?: {cost?: number, weight6?: number}}} BodyItem */
/** @typedef {{uuid: string, isToken: boolean, flags?: Record<string, {extras?: {types?: string[]}}|undefined>, items: {contents: BodyItem[]}}} BodyActor */
/** @typedef {{id: string|null, name: string, items: {contents: Array<{name: string}>}}} Harvester  A member of the party. */
/** @typedef {(pile: unknown, only: {cardIds: string[]}) => Promise<number>} TakeOff */
/** @typedef {{formation?: SceneParty, user?: {isGM: boolean}}} PlanContext */

const HARVEST_PREFIX = "ACKS-LOCATION.sceneSearch.harvest";
const say = makeLoc(HARVEST_PREFIX);

/**
 * The treasure feature's take-off, handed over at init (`registerHarvestActivity`).
 * @type {{takeOff: TakeOff|null}}
 */
const seams = { takeOff: null };

/**
 * The imported figures, each table null until its import.
 * @returns {import("./harvest-logic.mjs").HarvestFigures}
 */
const figures = () => /** @type {import("./harvest-logic.mjs").HarvestFigures} */ (Object.fromEntries(["parts", "prerequisites", "harvesting"].map((table) => [table, optTable(HARVEST_DOC, table)])));

/** The kinds a part may be, for the Judge's choice: `[{key, label}]`, empty until imported. */
export const partKinds = () => Object.entries(figures().parts ?? {}).map(([key, row]) => ({ key, label: row.label }));

/**
 * The items a body's sheet marks as parts of the creature, and the actor they are on.
 * @param {SceneEntry} entry
 */
function partItems(entry) {
  const actor = /** @type {BodyActor|null} */ (entry.source === "body" ? bodyActorOf(entry.ref, fromUuidSync) : null);
  return { actor, items: actor ? actor.items.contents.filter((item) => item.flags?.[MODULE_ID]?.spoil === true) : [] };
}

/**
 * The Judge's settings of a body's parts, by item id.
 * @param {SceneEntry} entry
 */
const editsOf = (entry) => entry.state.parts ?? {};

/**
 * Every part of one body with the Judge's settings laid over (`partsOf`); none for anything but a body whose sheet is there.
 * @param {SceneEntry} entry
 * @returns {Part[]}
 */
function bodyParts(entry) {
  const { actor, items } = partItems(entry);
  if (!items.length) return [];
  return partsOf({
    items: items.map((item) => ({ id: item.id, name: item.name, value: Number(item.system?.cost) || null, body: item.flags?.[MODULE_ID]?.bodyPart ?? null })),
    types: [...(actor?.flags?.[MODULE_ID]?.extras?.types ?? [])],
    edits: editsOf(entry),
    figures: figures(),
    spent: componentBar(creatureOf(/** @type {never} */ (actor)), bodyTables().bodyRules, true) !== "",
  });
}

/**
 * Parts as one member would take them: a hand without the trade takes longer and gets less.
 * @param {Part[]} parts
 * @param {Harvester|null} actor
 * @returns {Part[]}
 */
export function partsAsTaken(parts, actor) {
  const member = actor ? harvesterOf(actor) : null;
  return parts.map((part) => {
    const { turns, share } = takingOf(part, member);
    return { ...part, turns, value: part.value === null ? null : Math.round(part.value * share * 100) / 100 };
  });
}

/**
 * Whether a player's seat is told a body's parts: the Judge says when somebody knows them.
 * @param {SceneEntry} entry
 */
export const partsKnown = (entry) => entry.state.partsKnown === true;

/**
 * The parts a seat is told of.
 * @param {SceneEntry} entry
 * @param {{isGM: boolean}} seat
 */
export const seatParts = (entry, { isGM }) => (isGM || (isVisible(entry) && partsKnown(entry)) ? bodyParts(entry) : []);

/**
 * A member as `partRefusal` reads them: ranks by proficiency name, and whether they carry craftsman's tools (MM 371).
 * @param {Harvester|null} actor
 */
function harvesterOf(actor) {
  return {
    ranksOf: (/** @type {string} */ name, /** @type {string} */ narrow) => abilitiesNamed(/** @type {import("../lib/capabilities.mjs").AbilityHolder} */ (actor), name).filter((item) => (item.name ?? "").toLowerCase().includes(narrow.toLowerCase())).length,
    hasTools: (actor?.items.contents ?? []).some((item) => /\btools?\b/iu.test(item.name) && /crafts|artisan|surgeon|healer|alchem/iu.test(item.name)),
  };
}

/**
 * Why a member may not take each of a body's parts, by part id; a part they may take answers null.
 * @param {SceneEntry} entry
 * @param {Harvester} actor
 */
export function partRefusals(entry, actor) {
  const member = harvesterOf(actor);
  return new Map(bodyParts(entry).map((part) => [part.id, partRefusal(part, member)]));
}

/**
 * The body and part a plan option names in the world as it stands.
 * @param {SceneParty} formation
 * @param {unknown} option
 */
function resolveOption(formation, option) {
  const named = partOfOption(option);
  const world = named ? readWorld(formation) : null;
  const entry = world?.entries.find((e) => e.key === named?.key) ?? null;
  return { world, entry, part: entry ? bodyParts(entry).find((p) => p.id === named?.partId) : undefined };
}

/**
 * What a special component weighs in the jar that keeps it, in sixths of a stone (MM 372), or null with no figure for it.
 * @param {number|null} value
 * @returns {number|null}
 */
function jarSixths(value) {
  const stoneGp = harvestFigures("storage")?.["jarStoneGp"];
  return typeof stoneGp === "number" && stoneGp > 0 && value !== null ? Math.max(1, Math.round((value / stoneGp) * SIXTHS_PER_STONE)) : null;
}

/** What a special component weighs as loot: what its sheet says, or the jar that keeps it. */
const jarredSixths = (/** @type {BodyItem} */ item, /** @type {number|null} */ value) => {
  const own = item.system?.weight6 ?? 0;
  return own > 0 ? own : jarSixths(value);
};

/**
 * The part as loot: worth what the scene says and what this hand gets of it, and no longer a piece of a creature.
 * @param {BodyItem} item
 * @param {Part} part
 * @param {number} share
 */
async function truthsOfPart(item, part, share) {
  const value = part.value === null ? null : Math.round(part.value * share * 100) / 100;
  const weight6 = part.body ? Math.max(1, Math.round((item.system?.weight6 ?? 1) * share)) : jarredSixths(item, value);
  const truths = await truthsOfDrop(item);
  for (const truth of truths) {
    const data = /** @type {Partial<BodyItem>|null} */ (truth.source.data);
    if (data?.flags?.[MODULE_ID]) data.flags[MODULE_ID] = { ...data.flags[MODULE_ID], spoil: false };
    if (data?.system && value !== null) data.system.cost = value;
    if (data?.system && weight6) {
      data.system.weight6 = weight6;
      Object.assign(truth, { weight6 });
    }
  }
  return truths;
}

/**
 * Put what was taken off a body into the scene's loot, credited to `actor`, and mark it taken.
 * @param {{formation: SceneParty, world: NonNullable<ReturnType<typeof readWorld>>, entry: SceneEntry, actor: Harvester|null, partId: string, truths: Awaited<ReturnType<typeof truthsOfDrop>>, owner?: {actorUuid: string, itemId: string}|null}} args
 * @returns {Promise<Extract<Awaited<ReturnType<typeof addSceneLots>>, {ok: true}>|null>} null where the loot refused it
 */
async function bankTaken({ formation, world, entry, actor, partId, truths, owner = null }) {
  const finder = { actorId: actor?.id ?? null, name: actor?.name ?? "", key: entry.key, at: plateNamesOf(world.entries).get(entry.key) ?? "" };
  const added = await addSceneLots(world.session, formation.id, truths.map((truth) => ({ truth: { ...truth, found: true, finder }, thing: entry.key, layer: LAYER.METHODICAL, owner })));
  if (!added.ok) return null;
  await writeSession(formation, added.session);
  await writeEntryState(formation, entry, { parts: { ...editsOf(entry), [partId]: { ...editsOf(entry)[partId], done: true } } });
  return added;
}

/** The key a body's drawn venom is marked taken under, beside its parts' item ids. */
const VENOM_PART = "venom";

/** A body and the venom it carries, while no one has drawn it. */
export function venomOf(/** @type {SceneEntry} */ entry) {
  const actor = /** @type {BodyActor|null} */ (entry.source === "body" ? bodyActorOf(entry.ref, fromUuidSync) : null);
  if (!actor || editsOf(entry)[VENOM_PART]?.done === true) return null;
  const poison = actor.items.contents.map((item) => venomOn(item)).find(Boolean);
  return poison ? { actor, poison } : null;
}

/**
 * Put a dose drawn from a body into the scene's loot. Judge-only.
 * @param {{formation: SceneParty, key: string, actor: Harvester, dose: unknown}} args
 * @returns {Promise<Answer>}
 */
export async function takeDose({ formation, key, actor, dose }) {
  const world = game.user.isGM ? readWorld(formation) : null;
  const entry = world?.entries.find((e) => e.key === key);
  if (!world || !entry || !venomOf(entry)) return { ok: false, reason: SESSION_REFUSAL.UNKNOWN_ENTRY };
  const added = await bankTaken({ formation, world, entry, actor, partId: VENOM_PART, truths: await truthsOfDrop(dose) });
  return added ? { ok: true } : { ok: false, reason: SESSION_REFUSAL.DEAL_FAILED };
}

/**
 * Take a part off a body into the scene's loot, credited to `actor`. The turns
 * are the caller's: the plan has spent them, or the Judge's hand spends none.
 * Judge-only.
 * @param {object} args
 * @param {SceneParty} args.formation
 * @param {unknown} args.option the plan option (`partOption`)
 * @param {Harvester|null} args.actor
 * @param {boolean} [args.byHand] the Judge's own, which no refusal stops but a part already gone
 * @returns {Promise<Answer>}
 */
export async function harvestPart({ formation, option, actor, byHand = false }) {
  if (!game.user.isGM) return { ok: false, reason: SESSION_REFUSAL.NOT_ALLOWED };
  const { world, entry, part } = resolveOption(formation, option);
  if (!world) return { ok: false, reason: SESSION_REFUSAL.NO_SESSION };
  if (!entry || !part || part.done) return { ok: false, reason: SESSION_REFUSAL.UNKNOWN_ENTRY };
  const refusal = byHand ? null : partRefusal(part, harvesterOf(actor));
  if (refusal) return { ok: false, reason: refusal };
  const { actor: body, items } = partItems(entry);
  const item = items.find((held) => held.id === part.id);
  if (!body || !item) return { ok: false, reason: SESSION_REFUSAL.UNKNOWN_ENTRY };
  const truths = await truthsOfPart(item, part, byHand ? 1 : takingOf(part, harvesterOf(actor)).share);
  const added = await bankTaken({ formation, world, entry, actor, partId: part.id, truths, owner: body.isToken ? { actorUuid: body.uuid, itemId: item.id } : null });
  if (!added) return { ok: false, reason: SESSION_REFUSAL.DEAL_FAILED };
  if (body.isToken) await seams.takeOff?.(docOf(added.session.potUuid), { cardIds: added.cardIds });
  await tellOfJar(part, actor);
  return { ok: true };
}

/**
 * Tell the Judges what keeps a special component just taken: how long it lasts loose, and the jar it needs (MM 372).
 * @param {Part} part
 * @param {Harvester|null} actor
 */
async function tellOfJar(part, actor) {
  const { lossTurns, jarCost } = harvestFigures("storage") ?? {};
  const sixths = jarSixths(part.value);
  if (part.body || typeof lossTurns !== "number" || typeof jarCost !== "number" || sixths === null) return;
  await postToJudges({ content: renderRollCard({ title: say("card.taken"), subtitle: actor?.name ?? "", note: part.name, bare: true, footnote: say("card.jar", { turns: String(lossTurns), gp: gpText(jarCost), stone: stoneLabel(sixths) }) }) });
}

/**
 * The chance each special component of a body loses its worth when the body is carried so far (MM 372), or null until imported.
 * @param {number} feet
 * @returns {number|null}
 */
export function moveChance(feet) {
  const { lossPct, lossFeet } = harvestFigures("storage") ?? {};
  return typeof lossPct === "number" && typeof lossFeet === "number" && lossFeet > 0 ? Math.min(100, Math.floor(feet / lossFeet) * lossPct) : null;
}

/**
 * Carry a body off with its special components in it: each is thrown for at the
 * chance given, and one lost is marked ruined. Judge-only.
 * @param {{formation: SceneParty, key: string, chance: number}} args
 * @returns {Promise<Answer>}
 */
export async function moveBody({ formation, key, chance }) {
  const entry = game.user.isGM ? readWorld(formation)?.entries.find((e) => e.key === key && e.source === "body") : null;
  const parts = entry ? bodyParts(entry).filter((part) => !part.body && !part.done && !part.ruined) : [];
  if (!entry || parts.length === 0) return { ok: false, reason: SESSION_REFUSAL.UNKNOWN_ENTRY };
  const roll = await new Roll(`${parts.length}d100`).evaluate();
  const faces = roll.dice.flatMap((die) => die.results.map(({ result }) => result));
  const lost = new Set(parts.filter((_part, i) => (faces[i] ?? Number.POSITIVE_INFINITY) <= chance).map(({ id }) => id));
  const edits = editsOf(entry);
  await writeEntryState(formation, entry, { parts: { ...edits, ...Object.fromEntries([...lost].map((id) => [id, { ...edits[id], ruined: true }])) } });
  const rows = parts.map(({ id, name }, i) => ({ name, detail: say("card.against", { face: String(faces[i]), chance: String(chance) }), total: say(lost.has(id) ? "card.lost" : "card.kept") }));
  await postToJudges({ content: renderRollCard({ title: say("card.moved"), sections: [{ rows }], footnote: say("card.movedCite") }), rolls: /** @type {never} */ ([roll]) });
  return { ok: true };
}

/**
 * Set one field of a body's part by the Judge's hand (`withPartEdit`), or, with
 * `known`, whether the table is told of the body's parts. Judge-only.
 * @param {{formation: SceneParty, key: string, partId?: string, field: string, value: unknown}} args
 * @returns {Promise<Answer>}
 */
export async function setScenePart({ formation, key, partId = "", field, value }) {
  const entry = game.user.isGM ? readWorld(formation)?.entries.find((e) => e.key === key && e.source === "body") : null;
  if (!entry) return { ok: false, reason: SESSION_REFUSAL.UNKNOWN_ENTRY };
  const parts = field === "known" ? editsOf(entry) : withPartEdit(editsOf(entry), partId, field, value);
  if (!parts) return { ok: false, reason: SESSION_REFUSAL.NOT_OFFERED };
  await writeEntryState(formation, entry, field === "known" ? { partsKnown: value === true } : { parts });
  return { ok: true };
}

/**
 * Register the harvest activity with the turn plan. Called once at init on every client.
 * @param {{takeOff: TakeOff}} deps treasure's `takeOffBodies`
 * @returns {() => void} unregisters it
 */
export function registerHarvestActivity({ takeOff }) {
  seams.takeOff = takeOff;
  return registerTurnActivity(/** @type {Partial<import("../lib/turn-activities.mjs").TurnActivityDef>} */ ({
    key: HARVEST.ACTIVITY,
    pace: "methodical",
    length: "turn",
    label: `ACKS-LOCATION.sceneSearch.activity.${HARVEST.LAYER}`,
    options: (_actor, /** @type {PlanContext} */ ctx) => {
      const world = ctx.formation ? readWorld(ctx.formation) : null;
      if (!world) return [];
      const isGM = (ctx.user ?? game.user).isGM;
      const names = plateNamesOf(world.entries);
      return world.entries.flatMap((entry) => seatParts(entry, { isGM }).filter((part) => !part.done).map((part) => ({ id: partOption(entry.key, part.id), label: `${names.get(entry.key)}: ${part.name}` })));
    },
    turns: (actor, option, /** @type {PlanContext} */ ctx) => {
      const { part } = ctx.formation ? resolveOption(ctx.formation, option.id) : {};
      return part ? takingOf(part, harvesterOf(/** @type {Harvester} */ (actor))).turns : null;
    },
    blocked: (actor, option, /** @type {PlanContext} */ ctx) => {
      if (!ctx.formation) return { reason: SESSION_REFUSAL.NO_SESSION, missing: [] };
      const reason = partRefusal(resolveOption(ctx.formation, option.id).part, harvesterOf(/** @type {Harvester} */ (actor)));
      return reason ? { reason, missing: [] } : null;
    },
    resolve: (actor, option, /** @type {PlanContext} */ ctx) => (ctx.formation ? harvestPart({ formation: ctx.formation, option: option.id, actor: /** @type {Harvester} */ (actor) }) : null),
  }));
}

// @ts-check
/* global fromUuid */
/**
 * What a side does about a fire: helps or lets it burn, then stands up for
 * whoever is blamed or looks away. Everyone reads what was done. The deed it is
 * worth goes on the hidden standing of the faction that runs the place, and only
 * the Judges hear of that. A deed is tied to its choice by its `act`, so a
 * place of any faction may have deeds of its own.
 */
import { partyName, readFormations } from "../../formation/formation-model.mjs";
import { userOwnsMember } from "../../formation/membership.mjs";
import { addStanding, removeStanding, writeDeeds } from "../../factions/ledger.mjs";
import { allFactions } from "../../factions/standing.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { postToJudges, postToTable } from "../../lib/roll-audience.mjs";
import { registerHandler, relayToGM, requesterOf, senderOwns } from "../../lib/sockets.mjs";
import { docOf } from "../../lib/util.mjs";
import { FIRE } from "./fields.mjs";
import { cardOf, inTurn, lastFire, loc, nowTime, storedFire, writeLast } from "./store.mjs";

/** @typedef {import("./fields.mjs").FirePlace} FirePlace */
/** @typedef {import("./fields.mjs").Fire} Fire */
/** @typedef {import("./fields.mjs").FireRow} FireRow */
/** @typedef {import("./fields.mjs").FireChoice} FireChoice */
/** @typedef {import("../../factions/ledger.mjs").Ledger} Ledger */
/** @typedef {import("../../factions/ledger.mjs").Deed} Deed */
/** @typedef {{uuid: string, name: string}} Side a party, or a character who marches in none */
/** @typedef {{at: number, value: number}} DeedEdit the deed a Judge picked, by its place in the list, and what it is worth */
/** @typedef {{placeUuid: string, subject: string, stage: string, act: string, edit?: DeedEdit | null, again?: boolean, requestUserId?: string | null}} ChoiceAsk `again` chooses anew */

/** What a side may do at each stage: while it burns, and once somebody is blamed, by what the town takes them for. */
export const STAGES = /** @type {Readonly<Record<string, readonly string[]>>} */ (Object.freeze({
  fire: ["help", "burn"],
  blamed: ["stand", "join", "away"],
  hero: ["praise", "away"],
  villain: ["stand", "away"],
  stocks: ["stand", "away"],
}));

/**
 * The stage a place's fire is at, "" where nobody has anything to choose.
 * @param {Fire} fire
 * @returns {string}
 */
export function stageOf(fire) {
  if (fire.state === FIRE.burning) return "fire";
  const row = lastFire(fire);
  if (fire.state !== FIRE.rebuilding || !row || (!row.blame && !row.whoUuid)) return "";
  return [row.view, "blamed"].find(Boolean) ?? "";
}

/** What ties a deed to a choice: the same choice is worth something else about another of the blame table's rows. */
export const actKey = (/** @type {string} */ stage, /** @type {string} */ act, /** @type {number | null} */ row = null) => [stage, act, ...(stage === "fire" || row === null ? [] : [row])].join(".");

/**
 * What a side chose at a stage of the last fire.
 * @param {Fire} fire
 * @param {string} subject
 * @param {string} stage
 */
export const chosen = (fire, subject, stage) => lastFire(fire)?.choices?.find((row) => row.subject === subject && row.stage === stage) ?? null;

/**
 * The name of whoever is blamed where they are somebody of the world, else "".
 * @param {FireRow | null} row
 * @returns {string}
 */
export const accusedName = (row) => /** @type {{name?: string} | null} */ (docOf(row?.whoUuid ?? ""))?.name ?? "";

/**
 * Whom a line names as blamed.
 * @param {FireRow | null} row
 */
export const accused = (row) => accusedName(row) || loc("accused");

/**
 * The sides a seat may choose for: each party it has somebody in, else its own character; a Judge's, every party.
 * @param {User.Stored | User.Implementation} user
 * @returns {Side[]}
 */
export function sidesOf(user) {
  const parties = /** @type {{actorId?: string | null, name?: string}[]} */ (Object.values(readFormations())).filter((party) => party.actorId && (user.isGM || userOwnsMember(party, user)));
  /** @type {Side[]} */
  const sides = parties.map((party) => ({ uuid: `Actor.${party.actorId}`, name: /** @type {string | undefined} */ (partyName(party)) ?? "" }));
  const { character } = /** @type {{character?: Actor.Stored | null}} */ (/** @type {unknown} */ (user));
  if (sides.length || user.isGM || !character) return sides;
  return [{ uuid: character.uuid, name: character.name }];
}

/**
 * The faction whose hidden standing a place's deeds move: the one its menus name, else the one seated there.
 * @param {{uuid: string, system: object}} place
 * @returns {Ledger | null}
 */
export function factionOf({ uuid, system }) {
  const { carousing, lodging } = /** @type {{carousing?: {factionUuid?: string}, lodging?: {factionUuid?: string}}} */ (system);
  const factions = /** @type {(Ledger & {system: {seatUuid: string}})[]} */ (/** @type {unknown} */ (allFactions()));
  const named = new Set([carousing?.factionUuid, lodging?.factionUuid]);
  return factions.find((faction) => named.has(faction.uuid)) ?? factions.find((faction) => faction.system.seatUuid === uuid) ?? null;
}

/** @type {(faction: Ledger) => Deed[]} */
export const deedsOf = (faction) => faction.toObject().system.deeds;

/**
 * Take back the deed an earlier choice recorded.
 * @param {Ledger} faction
 * @param {FireChoice} choice
 */
async function takeBack(faction, { subject, time }) {
  const texts = new Set(deedsOf(faction).map(({ text }) => text));
  const at = faction.toObject().system.standing.findLastIndex((row) => row.subject.uuid === subject && row.time === time && row.source === "deed" && texts.has(row.reason));
  if (at !== -1) await removeStanding(faction, at);
}

/**
 * Take back the deeds of choices that no longer stand.
 * @param {FirePlace} place
 * @param {FireChoice[]} choices
 */
export async function forget(place, choices) {
  const faction = factionOf(place);
  if (faction) for (const choice of choices) await takeBack(faction, choice);
}

/**
 * Record what a choice is worth, and tell the Judges, who are asked for the deed where none is tied to it.
 * @param {FirePlace} place
 * @param {Side & {scope: string}} side
 * @param {{stage: string, act: string, said: string, edit: DeedEdit | null, time: number}} what
 */
async function record(place, side, { stage, act, said, edit, time }) {
  const faction = factionOf(place);
  if (!faction || !automationOn("automateFireDeeds")) return;
  const deeds = deedsOf(faction);
  const key = actKey(stage, act, lastFire(storedFire(place))?.row);
  const tied = edit ? deeds[edit.at] : deeds.find((deed) => deed.act === key);
  const data = { place: place.uuid, subject: side.uuid, stage, act };
  if (!tied) {
    await postToJudges(cardOf(place, { title: loc("deedTitle"), lines: [said, loc("deedNone", { name: faction.name })], buttons: deeds.length ? [{ action: "acksExtrasFireDeed", label: loc("deedPick"), data }] : [] }));
    return;
  }
  const value = edit?.value ?? tied.value;
  await addStanding(faction, { subject: { scope: side.scope, uuid: side.uuid, name: side.name }, value, reason: tied.text, time, source: "deed", hidden: true });
  await postToJudges(cardOf(place, { title: loc("deedTitle"), rows: [{ name: loc("deedRow", { name: faction.name }), detail: tied.text, total: signed(value) }], lines: [said], buttons: [{ action: "acksExtrasFireDeed", label: loc("deedChange"), data }] }));
}

/**
 * Whether a seat speaks for a side, and what the side is.
 * @param {string} uuid
 * @param {string | null} requestUserId
 * @returns {Promise<(Side & {scope: string}) | null>}
 */
async function sideAsked(uuid, requestUserId) {
  const party = /** @type {{actorId?: string | null, name?: string} | undefined} */ (/** @type {{actorId?: string | null}[]} */ (Object.values(readFormations())).find((one) => one.actorId && `Actor.${one.actorId}` === uuid));
  if (party) {
    const user = requesterOf(requestUserId);
    return user && (user.isGM || userOwnsMember(party, user)) ? { uuid, name: /** @type {string | undefined} */ (partyName(party)) ?? "", scope: "party" } : null;
  }
  const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (uuid)) : null));
  return actor && senderOwns(requestUserId, actor) ? { uuid, name: actor.name, scope: "character" } : null;
}

/** @type {(ask: ChoiceAsk) => Promise<{ok: boolean, reason?: string}>} */
const chooseHere = (ask) => inTurn(ask.placeUuid, async () => {
  const { placeUuid, subject, stage, act, requestUserId = null } = ask;
  const [edit, again] = requestUserId ? [null, false] : [ask.edit ?? null, ask.again ?? false];
  const place = /** @type {FirePlace | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Actor.${string}`} */ (placeUuid))));
  const side = await sideAsked(subject, requestUserId);
  if (!place || !side) return { ok: false, reason: "gone" };
  const fire = storedFire(place);
  const before = chosen(fire, subject, stage);
  // A Judge may still change what was chosen at a stage gone by.
  if (!STAGES[stage]?.includes(act) || (stageOf(fire) !== stage && !(before && again))) return { ok: false, reason: "past" };
  if (before && !again) return { ok: false, reason: "chosen" };
  if (before) await forget(place, [before]);
  const time = nowTime();
  const { uuid, name } = side;
  await writeLast(place, ({ choices = [] }) => ({ choices: [...choices.filter((row) => !(row.subject === uuid && row.stage === stage)), { subject: uuid, name, stage, act, time }] }));
  const said = loc(`did.${act}`, { party: name, name: accused(lastFire(fire)) });
  if (before?.act !== act) await postToTable(cardOf(place, { title: loc(stage === "fire" ? "burns" : "blame"), lines: [said] }));
  await record(place, side, { stage, act, said, edit, time });
  return { ok: true };
});

/**
 * Do something about a place's fire, for one side.
 * @param {ChoiceAsk} ask
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export const choose = async (ask) => /** @type {{ok: boolean, reason?: string}} */ (await relayToGM("fireChoose", ask, /** @type {never} */ (chooseHere)));

registerHandler("fireChoose", (ask) => chooseHere(/** @type {ChoiceAsk} */ (ask)));

/**
 * Tie a deed to a choice, at what it is worth, and any other deed off it.
 * @param {Ledger} faction
 * @param {string} key
 * @param {DeedEdit} edit
 */
export const tieDeed = (faction, key, { at, value }) => writeDeeds(faction, (deeds) => deeds.map((deed, i) => {
  if (i === at) return { ...deed, value, act: key };
  return deed.act === key ? { ...deed, act: "" } : deed;
}));

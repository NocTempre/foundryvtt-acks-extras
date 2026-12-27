// @ts-check
/* global game, canvas, ui */
/**
 * What a macro needs to act for a party nobody named: which party is meant,
 * and its token stood on the scene in view.
 */
import { pickOne } from "../lib/ask.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { storedPosition, tokenCorner } from "../lib/token-centre.mjs";
import { makeLoc } from "../lib/util.mjs";
import { standsElsewhere } from "./deployment.mjs";
import { ensurePartyToken, formationForToken, getFormation, getFormations, getMemberActor, getPartyToken } from "./formation-model.mjs";

const BRING_PREFIX = "ACKS-FORMATION.bring";
const loc = makeLoc(BRING_PREFIX);

/** @typedef {{x: number, y: number}} Point */
/** @typedef {{id: string, name: string, sceneId?: string | null, members: object[]}} Party */
/** @typedef {{id: string, elevation?: {base?: number}}} Floor */
/**
 * What this file reads of the canvas, any part of which may be missing on a seat that draws no map.
 * @typedef {object} View
 * @property {Scene | null} [scene]
 * @property {Floor | null} [level]
 * @property {{controlled: {document: TokenDocument}[]} | null} [tokens]
 * @property {{pivot: Point}} [stage]
 * @property {{sceneRect: Point & {width: number, height: number}}} [dimensions]
 * @property {(to: Point) => Promise<unknown>} animatePan
 */

const inView = () => /** @type {View} */ (/** @type {unknown} */ (canvas));

const asParty = (/** @type {unknown} */ record) => /** @type {Party | null} */ (record);

/** What a token's record holds of the scene it stood on, which the next one does not take over. */
const OF_ITS_SCENE = new Set(["_id", "_regions", "_movementHistory", "level", "elevation"]);

/**
 * The party a press is for: the one whose token is selected, else the only one
 * that fits, else the one the Judge picks.
 * @param {(party: Party) => boolean} fits which to offer first; with none that fits, every party is offered
 * @returns {Promise<string | null>} null with no party in the world, which is said, or none picked
 */
export async function partyMeant(fits) {
  for (const { document } of inView().tokens?.controlled ?? []) {
    const held = asParty(formationForToken(document));
    if (held) return held.id;
  }
  const all = /** @type {Party[]} */ (Object.values(getFormations()));
  const fitting = all.filter(fits);
  const offered = fitting.length > 0 ? fitting : all;
  if (offered.length === 0) notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.warn.noFormationYet"));
  if (offered.length < 2) return offered[0]?.id ?? null;
  return pickOne({ title: loc("which"), label: loc("party"), options: offered.map(({ id, name }) => ({ value: id, label: name })) });
}

/**
 * The middle of what the Judge is looking at, kept on the map and in the middle of a cell.
 * @param {Scene} scene the one in view
 */
function middleOfView(scene) {
  const { stage, dimensions } = inView();
  const { x, y, width, height } = dimensions?.sceneRect ?? { x: 0, y: 0, width: 1, height: 1 };
  const pivot = stage?.pivot ?? { x, y };
  const within = (/** @type {number} */ at, /** @type {number} */ from, /** @type {number} */ size) => Math.min(Math.max(at, from), from + size - 1);
  return scene.grid.getCenterPoint({ x: within(pivot.x, x, width), y: within(pivot.y, y, height) });
}

/**
 * Select a party's token and bring it into view.
 * @param {TokenDocument} token one on the scene in view
 */
async function show(token) {
  token.object?.control({ releaseOthers: true });
  await inView().animatePan(token.object?.center ?? storedPosition(token));
}

/** Where a token new to the scene stands in height: on the floor in view, where it has floors. */
function floorInView() {
  const { level } = inView();
  return level ? { level: level.id, elevation: level.elevation?.base ?? 0 } : {};
}

/**
 * The members out on their own on another scene, by name.
 * @param {Party} party
 * @param {Scene} scene
 */
function leftOut(party, scene) {
  const away = party.members.filter((member) => standsElsewhere(party, member, scene));
  return away.flatMap((member) => /** @type {{name: string} | null} */ (getMemberActor(member))?.name ?? []);
}

/**
 * Move a party's token to another scene as core moves one: the new made before
 * the old is deleted in its favour, so the record follows it and the party arrives.
 * @param {TokenDocument} old
 * @param {Scene} scene
 * @param {Point} at
 * @returns {Promise<boolean>} false where the scene would not take it, and the old one stays
 */
async function moveToken(old, scene, at) {
  const kept = Object.fromEntries(Object.entries(old.toObject()).filter(([key]) => !OF_ITS_SCENE.has(key)));
  const made = /** @type {{uuid: string}[] | undefined} */ (await scene.createEmbeddedDocuments("Token", /** @type {never} */ ([{ ...kept, ...floorInView(), ...at }])));
  if (!made?.[0]) return false;
  await old.delete(/** @type {never} */ ({ replacements: { [String(old.id)]: made[0].uuid } }));
  return true;
}

/**
 * Stand a party's token on the scene in view, in the middle of the view, from
 * whichever scene it stood on. A party already here is shown where it stands.
 * Members out on their own stay where they are, and the Judge is told.
 * @param {string} [partyId] the party; asked for when none is given
 * @returns {Promise<boolean>} whether the party stands on the scene in view
 */
export async function bringPartyHere(partyId) {
  const { scene } = inView();
  if (!game.user.isGM || !scene) return false;
  const id = partyId ?? (await partyMeant((party) => party.sceneId !== scene.id));
  const party = id ? asParty(getFormation(id)) : null;
  if (!party) return false;
  const old = /** @type {TokenDocument | null} */ (/** @type {unknown} */ (getPartyToken(party)));
  if (old?.parent?.id === scene.id) {
    await show(old);
    return true;
  }
  const size = old ? { width: old.width, height: old.height, shape: old.shape } : { width: 1, height: 1 };
  const at = tokenCorner(middleOfView(scene), /** @type {never} */ (size), /** @type {never} */ (scene));
  if (!old) return Boolean(await ensurePartyToken(party, scene, at.x, at.y));
  const left = leftOut(party, scene);
  if (!(await moveToken(old, scene, at))) return false;
  if (left.length > 0) ui.notifications.info(loc("leftOut", { names: left.join(", ") }));
  return true;
}

// @ts-check
/* global game, Hooks */
/**
 * Where a fight in the wilds is opened from: the button on an encounter's card,
 * with who met what, and a place, with those who lair there.
 */
import { unswitched } from "../lib/automations.mjs";
import { rowInLair } from "../lib/in-lair.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { rosterFor } from "../lib/place.mjs";
import { docOf, elementOf, makeLoc } from "../lib/util.mjs";
import { FIGHT_PREFIX, fightsAt, isFight, openFight, registerFightRules } from "./fight.mjs";
import { redrawFights } from "./fight-sheet.mjs";
import { partiesNow } from "./foray.mjs";
import { MODULE_ID } from "./constants.mjs";

const loc = makeLoc(FIGHT_PREFIX);

/** @typedef {{uuid?: string, variant?: string, name: string, count: number, lair?: boolean}} Line */
/** @typedef {{encounter?: {formationId?: string, creature?: string | null, creatureUuid?: string | null}, met?: {lines?: Line[], placeUuid?: string, placeName?: string}}} Told what an encounter's card keeps */

/**
 * Open the fight of an encounter's card, made the first time.
 * @param {string} messageId
 * @param {Told} told
 */
async function openFrom(messageId, { encounter = {}, met = {} }) {
  const { formationId = "", creature, creatureUuid } = encounter;
  const one = creature ? [{ uuid: creatureUuid ?? "", name: creature, count: 1 }] : [];
  const lines = met.lines?.length ? met.lines.filter(({ count }) => count !== 0).map(({ uuid = "", variant = "", name, count }) => ({ uuid, variant, name, count })) : one;
  const name = lines.length > 0 ? loc("nameWith", { met: lines.map((line) => line.name).join(", ") }) : loc("nameBare");
  return openFight({ name, met: lines, parties: formationId ? [formationId] : [], placeUuid: met.placeUuid ?? "", messageId, lair: Boolean(met.lines?.some((line) => line.lair)) });
}

/** @typedef {{uuid: string, name: string}} Place */

/**
 * Open a new fight at a place, against its lair, or else all who are there.
 * @param {unknown} at
 */
export async function openFightAt(at) {
  const place = /** @type {Place} */ (at);
  const here = /** @type {{uuid: string, quantity: number}[]} */ (rosterFor(/** @type {never} */ (place), { isGM: true })).filter(({ uuid }) => ["monster", `${MODULE_ID}.group`].includes(/** @type {{type?: string} | null} */ (docOf(uuid))?.type ?? ""));
  const lairs = here.filter((row) => rowInLair(place, row));
  const met = (lairs.length > 0 ? lairs : here).map(({ uuid, quantity }) => ({ uuid, name: "", count: quantity }));
  const parties = partiesNow();
  return openFight({ name: loc("nameAt", { place: place.name }), met, parties: parties.length === 1 ? parties.map(({ id }) => id) : [], placeUuid: place.uuid, lair: lairs.length > 0 });
}

/**
 * Open a fight met neither on a card nor at a place, for the Judge to fill. One opened so before, and still empty, is
 * opened again.
 * @returns {Promise<unknown>}
 */
export async function openNewFight() {
  const blank = fightsAt("").find(({ system: { messageId, foes, state } }) => !messageId && foes.length === 0 && state === "open");
  if (!blank) {
    const parties = partiesNow();
    return openFight({ name: loc("nameBare"), parties: parties.length === 1 ? parties.map(({ id }) => id) : [] });
  }
  const { sheet } = /** @type {{sheet?: {render: (options: {force: boolean}) => unknown} | null}} */ (/** @type {unknown} */ (blank));
  sheet?.render({ force: true });
  return blank;
}

/** Redraw what lists a fight: the other fights, which count it among the day's, and the place it was had at. */
function follow(/** @type {unknown} */ item) {
  if (!isFight(/** @type {{type?: string}} */ (item))) return;
  redrawFights();
  const { placeUuid } = /** @type {import("./fight.mjs").FightItem} */ (item).system;
  const { sheet } = /** @type {{sheet?: {rendered: boolean, render: () => unknown} | null}} */ (placeUuid ? docOf(placeUuid) ?? {} : {});
  if (sheet?.rendered) sheet.render();
}

/** Register the optional rules, the card's button and what keeps the open windows true. Called once, at `init`. */
export function installFights() {
  registerFightRules();
  for (const hook of /** @type {const} */ (["createItem", "updateItem", "deleteItem"])) Hooks.on(hook, unswitched(follow));
  for (const hook of /** @type {const} */ (["updateActor", "deleteActor"])) Hooks.on(hook, unswitched(redrawFights));
  Hooks.on("renderChatMessageHTML", unswitched((message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    const told = /** @type {Told | undefined} */ (/** @type {unknown} */ (message.flags[MODULE_ID]));
    bindCardButtons(root, { '[data-action="acks-extras-fight-open"]': () => openFrom(message.id ?? "", told ?? {}) }, { failed: `${MODULE_ID}: the fight could not be opened` });
  }));
}

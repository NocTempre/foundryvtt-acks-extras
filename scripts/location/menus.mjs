// @ts-check
/* global foundry, game, fromUuid, fromUuidSync */
/**
 * What a place's two menus share: their order, the head shot an offer's person
 * is shown by, and the page a stay leaves in the character's own journal.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { automationOn } from "../lib/automations.mjs";
import { writeCharacterPage } from "../lib/character-journal.mjs";
import { pictureOf } from "../lib/portrait-board.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { dateLabel } from "../lib/world-time.mjs";

/** @typedef {"carousing" | "lodging"} MenuKey the field of a place a menu is held in */
/** @typedef {import("./carousing.mjs").CarouseEvent} Offer */
/** @typedef {{documentName: string, name: string, img?: string | null, prototypeToken?: {texture?: {src?: string | null}}}} About the person or item an offer is about */

/** @type {readonly MenuKey[]} */
export const MENUS = Object.freeze(["carousing", "lodging"]);

const STAY_PREFIX = `${LANG_PREFIX}.stay`;
const loc = makeLoc(STAY_PREFIX);

/** A menu's offers, the cheapest first. */
export const byPrice = (/** @type {Offer[]} */ offers) => offers.toSorted((a, b) => a.cost - b.cost);

/**
 * What a menu shows of the person or item an offer is about. A person is shown by their token's
 * picture alone, and by the bare outline where the token shows the full portrait or none: the
 * portrait is what a stay gives.
 * @param {string} uuid
 * @returns {{img: string, wants: boolean}} `wants` where the person has no picture of the face
 */
export function faceOf(uuid) {
  const doc = /** @type {About | null} */ (/** @type {unknown} */ (uuid ? fromUuidSync(/** @type {`Actor.${string}`} */ (uuid)) : null));
  if (!doc) return { img: "", wants: false };
  // Read off the uuid: a compendium answers with its index row, which names no document.
  if (foundry.utils.parseUuid(uuid).type !== "Actor") return { img: doc.img ?? "", wants: false };
  const face = doc.prototypeToken?.texture?.src ?? "";
  const shown = face && face !== doc.img && !face.includes("*") ? face : "";
  return { img: pictureOf(shown), wants: !shown };
}

/**
 * Write a stay into the character's journal: the day, the offer, the full portrait of its person and
 * what came of it, in the words the tables' players read. Never a figure of the roll. A night with
 * neither a person nor a result leaves no page.
 * @param {{actor: Actor.Stored, place: {name: string}, event: Offer, lines: string[]}} stay
 */
export async function lodgeStay({ actor, place, event, lines }) {
  if (!automationOn("automateStayJournal")) return;
  const doc = /** @type {About | null} */ (/** @type {unknown} */ (event.uuid ? await fromUuid(/** @type {`Actor.${string}`} */ (event.uuid)) : null));
  const person = doc?.documentName === "Actor" ? doc : null;
  const told = lines.filter(Boolean);
  if (!person && !told.length) return;
  const date = dateLabel(game.time.worldTime);
  const portrait = person?.img && person.img !== pictureOf("") ? [`<p><img src="${esc(person.img)}" alt="${esc(person.name)}"></p>`] : [];
  await writeCharacterPage(actor, {
    name: loc("page", { date, offer: event.name }),
    content: [`<p>${esc(loc("where", { place: place.name }))}</p>`, ...portrait, ...told.map((line) => `<p>${esc(line)}</p>`)].join(""),
  });
}

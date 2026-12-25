// @ts-check
/* global game, Actor, CONST */
/**
 * What a socket for a person, a creature or another actor is wired with: the
 * drop it takes, the world's actors its list offers, and the plus, which opens
 * Foundry's own Create Actor window and hands back what it made. The socket
 * itself is `document-socket.mjs`'s.
 */
import { BUCKET_LANG_PREFIX } from "./bucket.mjs";
import { isMarkerActor } from "./place.mjs";
import { creatorOwns, makeLoc } from "./util.mjs";

/** @typedef {import("./document-socket.mjs").Linked} Linked */
/** @typedef {import("./document-socket.mjs").Socket} Socket */
/** @typedef {{documentName?: string, type?: string, uuid?: string}} ActorLike */

const loc = makeLoc(BUCKET_LANG_PREFIX);

/** The system's own people and creatures. */
export const BEING_TYPES = Object.freeze(["character", "monster"]);

/** Whether a document is an actor that stands for somebody, not for a place, a faction or a domain. */
export const isBeing = (/** @type {ActorLike} */ doc) => doc.documentName === "Actor" && !isMarkerActor(doc);

/** The label of a socket's plus, "" for a seat that may not make an actor. */
export const makeActorLabel = (/** @type {string} */ legend) => (game.user.can("ACTOR_CREATE") ? loc("make", { name: legend }) : "");

/**
 * The world's actors a list offers, by name: those the seat may see.
 * @param {(actor: Actor.Stored) => boolean} fits
 */
function actorChoices(fits) {
  return game.actors
    .filter((actor) => fits(actor) && actor.permission >= CONST.DOCUMENT_OWNERSHIP_LEVELS.LIMITED)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(({ uuid, name, img }) => ({ uuid, name, img }));
}

/**
 * Ask Foundry's Create Actor window for one, already named where a name is on record.
 * @param {{types: ReadonlyArray<string>, name?: string, data?: object}} ask `data` is laid over what the window fills
 * @returns {Promise<Linked | null>}
 */
async function makeActor({ types, name = "", data = {} }) {
  const seed = { ...(name ? { name } : {}), type: types[0], ...creatorOwns(), ...data };
  const made = await Actor.implementation.createDialog(/** @type {never} */ (seed), { renderSheet: false }, /** @type {never} */ ({ types: [...types] }));
  return /** @type {Linked | null} */ (/** @type {unknown} */ (made ?? null));
}

/**
 * A socket for an actor.
 * @param {object} socket
 * @param {Socket["write"]} socket.write
 * @param {(doc: ActorLike) => boolean} [socket.takes]
 * @param {string} [socket.refusal]
 * @param {readonly string[]} [socket.types] what the list offers and the plus makes
 * @param {(actor: Actor.Stored) => boolean} [socket.fits] what the list leaves out besides
 * @param {string} [socket.name] what the plus names the new one
 * @param {object} [socket.data] what the new one starts with
 * @returns {Socket}
 */
export function actorSocket({ write, takes = isBeing, refusal = loc("notABeing"), types = BEING_TYPES, fits = () => true, name = "", data = {} }) {
  return {
    takes, refusal, write,
    choices: () => actorChoices((actor) => types.includes(actor.type) && fits(actor)),
    make: () => makeActor({ types, name, data }),
  };
}

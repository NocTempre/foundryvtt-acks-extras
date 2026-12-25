// @ts-check
/**
 * The roll editor's socket for the class whose table a throw borrows. The
 * throw keeps the class's key; a chassis no class Item stands for is offered by
 * the list under that key.
 */
import { CLASS_TYPE } from "../classes/constants.mjs";
import { classItems } from "../classes/registry.mjs";
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { makeLoc } from "../lib/util.mjs";
import { PROGRESSION_CLASSES, choicesOf } from "../lib/vocab.mjs";

/** @typedef {{uuid: string, name: string, img?: string | null, type?: string, system: {key?: string}}} ClassLike */

const LANG_PREFIX = "ACKS-ABILITIES.roll.field";
const loc = makeLoc(LANG_PREFIX);

/** Every class Item, then each chassis none of them stands for. */
function choices() {
  const classes = /** @type {ClassLike[]} */ (/** @type {unknown} */ (classItems())).flatMap(({ uuid, name, img, system: { key } }) => (key ? [{ key, uuid, name, img: img ?? "" }] : []));
  const taken = new Set(classes.map(({ key }) => key));
  const chassis = Object.entries(/** @type {Record<string, string>} */ (choicesOf(PROGRESSION_CLASSES))).filter(([key]) => !taken.has(key));
  return [...classes, ...chassis.map(([key, name]) => ({ key, uuid: key, name, img: "" }))];
}

/**
 * The key of a class a socket was handed.
 * @param {string} uuid
 * @param {unknown} doc
 */
const keyOf = (uuid, doc) => choices().find((c) => c.uuid === uuid)?.key ?? /** @type {ClassLike | null} */ (doc)?.system.key ?? "";

/**
 * What the editor draws. A stored key no class carries shows as itself.
 * @param {string} as
 */
export function classSocketView(as) {
  const { uuid, name, img } = choices().find((c) => c.key === as) ?? { uuid: as, name: as, img: "" };
  return socketView({ key: "as", legend: loc("as"), icon: "fa-table-list", uuid, name, img, hint: loc("asDrop"), listed: true });
}

/**
 * @param {HTMLElement} root
 * @param {(key: string) => unknown} write called with the class's key, "" when emptied
 */
export function bindClassSocket(root, write) {
  bindSockets(root, {
    as: {
      takes: (doc) => /** @type {ClassLike} */ (/** @type {unknown} */ (doc)).type === CLASS_TYPE && Boolean(keyOf(doc.uuid, doc)),
      refusal: loc("asRefused"),
      choices,
      write: (uuid, doc) => write(uuid ? keyOf(uuid, doc) : ""),
    },
  });
}

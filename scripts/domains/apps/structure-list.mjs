// @ts-check
/* global Item, fromUuid */
/**
 * The stronghold's structures as the domain window shows them: an inventory of
 * the items themselves. A drop or the list copies one in, the plus makes one in
 * Foundry's own window, the name opens it and the trash deletes it.
 */
import { LANG_PREFIX, MODULE_ID, STRUCTURE_IMG, STRUCTURE_TYPE } from "../constants.mjs";
import { shownFigure } from "../domain-frame.mjs";
import { isStructure, structureItems, structuresOf } from "../structures.mjs";
import { BUCKET_LANG_PREFIX } from "../../lib/bucket.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { libraryCopyOf } from "../../lib/doc-copy.mjs";
import { socketListView } from "../../lib/document-socket.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { libraryRows } from "../../lib/library.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { makeLoc } from "../../lib/util.mjs";

/** @typedef {import("../structures.mjs").Structure} Structure */
/** @typedef {import("./domain-writers.mjs").Domain} Domain */

const STRUCTURE_PREFIX = `${LANG_PREFIX}.structure`;
const loc = makeLoc(STRUCTURE_PREFIX);
const bucketLoc = makeLoc(BUCKET_LANG_PREFIX);

/** The figures of a structure in one line, those nobody set left out. */
function captionOf(/** @type {Structure} */ { ac, unitCapacity, shp, costGp, wornGp }) {
  const worn = wornGp > 0 ? loc("line.worn", { gp: gpText(wornGp) }) : "";
  return [
    ac === null ? "" : loc("line.ac", { n: shownFigure(ac) }),
    unitCapacity === null ? "" : loc(unitCapacity === 1 ? "line.holdsOne" : "line.holds", { n: shownFigure(unitCapacity) }),
    shp === null ? "" : loc("line.shp", { n: shownFigure(shp) }),
    costGp === null ? loc("line.noCost") : `${loc("line.worth", { gp: gpText(Math.max(0, costGp - wornGp)) })}${worn}`,
  ].filter(Boolean).join(" · ");
}

/**
 * The inventory as `templates/lib/bucket.hbs` draws it.
 * @param {Domain} actor
 * @param {boolean} editable
 */
export function structureList(actor, editable) {
  const held = structuresOf(actor);
  const rows = structureItems(actor).map(({ id, name, img }, i) => {
    const row = /** @type {Structure} */ (held[i]);
    return { uuid: `${actor.uuid}.Item.${id}`, itemId: id, name, img: img ?? "", deletes: true, caption: captionOf(row), ...(row.count === 1 ? {} : { qtyText: `×${row.count}`, captionTip: loc("line.each") }) };
  });
  const legend = loc("legend.list");
  return socketListView({ key: "structures", legend, icon: "fa-chess-rook", hint: loc("drop"), editable, listed: true, makeLabel: bucketLoc("make", { name: loc("one") }), rows });
}

/**
 * Copy a structure onto a domain. The copy is nobody's building work and no import's.
 * @param {Domain} actor
 * @param {string} uuid
 */
export async function putStructure(actor, uuid) {
  const doc = /** @type {{parent: object | null, toObject: () => {flags?: Record<string, Record<string, unknown>>, system: object}} | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {`Item.${string}`} */ (uuid))));
  if (!doc || doc.parent === actor) return;
  const data = libraryCopyOf(doc.toObject());
  delete data.flags?.[MODULE_ID]?.["minted"];
  await inTurn(actor, () => actor.createEmbeddedDocuments("Item", /** @type {never} */ ([{ ...data, system: { ...data.system, raisedAt: null } }])));
}

/** The structures the world and its library offer, by name. */
const structureChoices = () => libraryRows("Item", isStructure)
  .map(({ uuid, name = "", img }) => ({ uuid: uuid ?? "", name, img: img ?? "" }))
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * The inventory's wiring.
 * @param {Domain} actor
 * @returns {import("../../lib/document-socket.mjs").Socket}
 */
export const structureSocket = (actor) => ({
  takes: (doc) => isStructure(/** @type {{type?: string}} */ (doc)),
  refusal: loc("refused"),
  choices: structureChoices,
  write: (uuid) => putStructure(actor, uuid),
  // The window it is made in lands it on the domain and opens it.
  make: async () => {
    await Item.implementation.createDialog(/** @type {never} */ ({ type: STRUCTURE_TYPE, img: STRUCTURE_IMG }), /** @type {never} */ ({ parent: actor }), /** @type {never} */ ({ types: [STRUCTURE_TYPE] }));
    return null;
  },
  remove: async (at) => {
    const item = structureItems(actor)[at];
    if (item && await confirmDelete({ name: item.name })) await actor.deleteEmbeddedDocuments("Item", [item.id]);
  },
});

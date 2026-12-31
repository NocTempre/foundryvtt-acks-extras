// @ts-check
/** The Judge's board for the kind of creature an arm's second bonus counts against. */
import { askBoard } from "../lib/throw-dialog.mjs";
import { getDoc, hasDoc } from "../lib/tables.mjs";
import { escape, makeLoc } from "../lib/util.mjs";
import { MAGIC_ITEM_DOC } from "../magic-items/constants.mjs";
import { LANG } from "./constants.mjs";

const loc = makeLoc(LANG);

/**
 * Ask which kind of creature: one of the imported list, or any words typed.
 * @param {import("./find-logic.mjs").Versus} versus
 * @returns {Promise<string | null>} null when the board was closed or left blank
 */
export async function askVersus({ of, creature }) {
  const tables = /** @type {{creatureType?: {bands?: {item?: string}[]}} | undefined} */ (hasDoc(MAGIC_ITEM_DOC) ? getDoc(MAGIC_ITEM_DOC).tables : undefined);
  const bands = tables?.creatureType?.bands ?? [];
  const options = bands.map(({ item }) => `<option value="${escape(item ?? "")}"></option>`).join("");
  return askBoard({
    title: loc("versus.edit", { name: of }),
    content: `<div class="form-group"><label for="acks-extras-versus">${escape(loc("versus.creature"))}</label>
      <input type="text" id="acks-extras-versus" name="creature" list="acks-extras-versus-kinds" value="${escape(creature)}">
      <datalist id="acks-extras-versus-kinds">${options}</datalist></div>`,
    once: { icon: "fa-solid fa-check", label: loc("goods.keep") },
    cancel: true,
    read: (valueOf) => (valueOf("creature") ?? "").trim() || null,
  });
}

// @ts-check
/**
 * The socket of the effect-row editor that names the spell a `spellLike` row
 * casts, and the times such a row may state.
 */
import { LANG_PREFIX } from "./constants.mjs";
import { bindSockets, socketView } from "./document-socket.mjs";
import { libraryChoices } from "./library-choices.mjs";
import { byCookbookId, cookbookId } from "./library.mjs";
import { makeLoc } from "./util.mjs";
import { ITEM_TYPE } from "./vocab.mjs";

const EDITOR_PREFIX = `${LANG_PREFIX}.effectEditor`;
const loc = makeLoc(EDITOR_PREFIX);

/** The socket's key. */
const SPELL_SOCKET = "spell";

/** @typedef {{uuid?: string, cookbookId?: string, name?: string}} SpellRef */
/** @typedef {{spell?: string, spellRef?: SpellRef}} SpellRow */

/** Whether an editor's store lets this seat write. */
const isEditable = (/** @type {unknown} */ store) => /** @type {{editable?: () => boolean}} */ (store).editable?.() !== false;

/**
 * The times a spell-like ability takes, by key.
 * @returns {Record<string, string>}
 */
export const castTimeChoices = () => ({ action: loc("castTime.action"), round: loc("castTime.round"), turn: loc("castTime.turn") });

/**
 * The spell a row casts, as a socket: the document it names, or the name alone where none is in hand.
 * @param {unknown} row  a `SpellRow`
 * @param {unknown} store  the editor's
 */
export function spellSocketOf(row, store) {
  const { spell = "", spellRef } = /** @type {SpellRow} */ (row);
  const { uuid = "", cookbookId: id = "", name = "" } = spellRef ?? {};
  const doc = /** @type {{uuid?: string} | null} */ (uuid ? null : byCookbookId("Item", id));
  return socketView({ key: SPELL_SOCKET, legend: loc("field.spell"), icon: "fa-book", uuid: uuid || (doc?.uuid ?? ""), word: name || spell, hint: loc("spellDrop"), listed: true, editable: isEditable(store) });
}

/**
 * Wire the socket where `element` draws one; what is dropped or taken out is handed to `apply` as the row's change.
 * @param {HTMLElement} element
 * @param {unknown} store  the editor's
 * @param {(change: Required<SpellRow>) => Promise<void>} apply
 */
export function bindSpellSocket(element, store, apply) {
  bindSockets(element, {
    [SPELL_SOCKET]: {
      takes: (/** @type {{documentName: string, type?: string}} */ { documentName, type }) => documentName === "Item" && type === ITEM_TYPE.spell,
      choices: () => libraryChoices("Item", ({ type }) => type === ITEM_TYPE.spell),
      refusal: loc("spellRefused"),
      write: (/** @type {string} */ uuid, /** @type {{name?: string} | null} */ doc) => {
        const name = doc?.name ?? "";
        return apply({ spell: name, spellRef: { uuid, cookbookId: doc ? cookbookId(/** @type {never} */ (doc)) : "", name } });
      },
    },
  }, { editable: isEditable(store) });
}

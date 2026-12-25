// @ts-check
/* global fromUuid */
/** The socket of the spell a spell is the reverse of. */
import { bindSockets, socketView } from "../lib/document-socket.mjs";
import { libraryChoices } from "../lib/library-choices.mjs";
import { cookbookId } from "../lib/library.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { FLAG_SPELL, LANG_PREFIX, MODULE_ID } from "./constants.mjs";

/** @typedef {{uuid?: string | null, cookbookId?: string, name?: string} | null | undefined} SpellRef */

const loc = makeLoc(LANG_PREFIX);
const KEY = "reverse-of";

/**
 * @param {SpellRef} ref as the spell keeps it
 * @param {{uuid?: string | null, name?: string} | null} found the spell it names, where one is held
 * @param {boolean} editable
 */
export const reverseView = (ref, found, editable) => socketView({
  key: KEY, legend: loc("overview.reverseOf"), uuid: [found?.uuid, ref?.uuid].find(Boolean) ?? "", name: found?.name ?? "", word: ref?.name ?? "",
  hint: loc("overview.reverseDrop"), editable, listed: true,
});

/**
 * Wire the socket on a drawn spell sheet.
 * @param {{element: HTMLElement, item: Item.Implementation, isEditable: boolean, submit: () => Promise<unknown>}} sheet
 */
export function bindReverse(sheet) {
  const { element, item, isEditable } = sheet;
  const isOther = (/** @type {{uuid: string | null, type?: string | undefined}} */ { uuid, type }) => type === ITEM_TYPE.spell && uuid !== item.uuid;
  bindSockets(element, {
    [KEY]: {
      takes: isOther,
      refusal: loc("overview.reverseDrop"),
      choices: () => libraryChoices("Item", isOther),
      write: async (uuid) => {
        const spell = uuid ? await fromUuid(/** @type {`Item.${string}`} */ (uuid)) : null;
        await sheet.submit();
        await item.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${FLAG_SPELL}.reverseOf`]: { uuid, cookbookId: spell ? cookbookId(spell) : "", name: spell?.name ?? "" } }));
      },
    },
  }, { editable: isEditable });
}

// @ts-check
/** The list of a creature's other stat lines (its young, its leaders), each the creature itself. */
import { bindSockets, socketListView } from "../lib/document-socket.mjs";
import { creatureChoices, isCreature } from "../lib/library-choices.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { FLAG_EXTRAS, MODULE_ID } from "./constants.mjs";

/** @typedef {{label: string, uuid: string | null}} Variant */

const SECTION_PREFIX = "ACKS-MONSTERS.section";
const loc = makeLoc(SECTION_PREFIX);
const KEY = "variants";
const nameOf = (/** @type {string | null} */ uuid) => /** @type {{name?: string} | null} */ (docOf(uuid))?.name ?? "";

/**
 * @param {unknown} variants as the creature keeps them
 * @param {boolean} editable
 */
export const variantsView = (variants, editable) => socketListView({
  key: KEY, legend: loc("variants"), icon: "fa-paw", hint: loc("variantDrop"), editable, listed: true,
  rows: /** @type {Variant[]} */ (variants).map(({ label, uuid }) => {
    const name = nameOf(uuid);
    return { uuid: uuid ?? "", name: name && label && name !== label ? `${name} (${label})` : name || label, caption: "" };
  }),
});

/**
 * Wire the list on a drawn sheet.
 * @param {{element: HTMLElement, actor: Actor.Implementation, isEditable: boolean, submit: () => Promise<unknown>}} sheet
 */
export function bindVariants(sheet) {
  const { actor, element, isEditable } = sheet;
  const stored = () => /** @type {{variants?: Variant[]} | undefined} */ (actor.getFlag(MODULE_ID, FLAG_EXTRAS))?.variants ?? [];
  const isNew = (/** @type {string | null | undefined} */ uuid) => uuid !== actor.uuid && stored().every((one) => one.uuid !== uuid);
  const write = async (/** @type {(rows: Variant[]) => Variant[]} */ change) => {
    await sheet.submit();
    await actor.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${FLAG_EXTRAS}.variants`]: change(stored()) }));
  };
  bindSockets(element, {
    [KEY]: {
      takes: (doc) => isCreature(doc) && isNew(doc.uuid),
      refusal: loc("variantDrop"),
      choices: async () => (await creatureChoices()).filter(({ uuid }) => isNew(uuid)),
      write: (uuid, doc) => write((rows) => [...rows, { label: doc?.name ?? "", uuid }]),
      remove: (at) => write((rows) => rows.toSpliced(at, 1)),
    },
  }, { editable: isEditable });
}

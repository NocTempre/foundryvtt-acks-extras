/* global game, foundry, ui */
/**
 * What the class and race sheets share at the DOM edge: the confirm a
 * compound row's delete asks, the highlight a drop zone shows under a drag,
 * opening the document a reference names, the row-list actions, the notice a
 * refused drop raises, and the armour select's options.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { ARMOR_LADDER } from "../equipment/config.mjs";
import { findByRefAsync } from "./registry.mjs";
import { rowListUpdate } from "../lib/sheet-rows.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/** The Source group of a class, a race and a magic type: its key, book and page. */
export const SOURCE_FIELDS = `modules/${MODULE_ID}/templates/classes/source-fields.hbs`;

/** Set on the drop zone under the cursor while a drag is over it. */
export const DROPPING_CLASS = "acks-extras-classes-dropping";

/** The armour ladder as select options, a blank first, `current` marked. */
export function armourOptionsFor(current) {
  return [{ key: "", label: "—" }, ...ARMOR_LADDER.map((r) => ({ key: r, label: r }))].map((r) => ({
    ...r,
    selected: (current ?? "") === r.key,
  }));
}

/**
 * Whether a row may go: a row of a `kind` asks first, naming what goes with
 * it (`sheet.what.<kind>`); an award has its own wording, because the awards
 * after it move up the ladder.
 * @param {string | undefined} kind nothing is asked where it is not stated
 * @param {string} title
 * @returns {Promise<boolean>}
 */
export async function confirmRemoval(kind, title) {
  if (!kind) return true;
  const message
    = kind === "award"
      ? game.i18n.localize(`${LANG_PREFIX}.sheet.confirm.award`)
      : game.i18n.format(`${LANG_PREFIX}.sheet.confirm.remove`, {
          what: game.i18n.localize(`${LANG_PREFIX}.sheet.what.${kind}`),
        });
  const ok = await foundry.applications.api.DialogV2.confirm({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title },
    content: `<p>${foundry.utils.escapeHTML(message)}</p>`,
    modal: true,
  });
  return ok === true;
}

/**
 * Light the innermost `[data-accept-drop]` under a drag and clear it when the
 * drag leaves or drops. Bound once per sheet element — the frame survives a
 * re-render while its parts are replaced, so the listener is delegated and
 * the element remembers that it has one.
 */
export function bindDropHighlight(element) {
  if (!element || element.dataset.dropHighlight) return;
  element.dataset.dropHighlight = "1";
  let lit = null;
  const light = (zone) => {
    if (zone === lit) return;
    lit?.classList.remove(DROPPING_CLASS);
    lit = zone;
    lit?.classList.add(DROPPING_CLASS);
  };
  element.addEventListener("dragover", (event) => light(event.target.closest?.("[data-accept-drop]") ?? null));
  element.addEventListener("dragleave", (event) => {
    if (!element.contains(event.relatedTarget)) light(null);
  });
  element.addEventListener("drop", () => light(null));
  element.addEventListener("dragend", () => light(null));
}

/** Open the sheet of the document `ref` names, or say that nothing answers it. */
export async function openRef(ref) {
  const doc = await findByRefAsync(ref);
  if (doc?.sheet) doc.sheet.render(true);
  else notifyGuidance("warn", game.i18n.localize(`${LANG_PREFIX}.sheet.unresolvedRef`));
}

/**
 * The `rowAdd`, `rowDelete` and `refOpen` actions of a list-editing sheet.
 * A row control submits the form first: it writes a whole list from the
 * stored document, so an edit still in flight would be written over.
 * @param {() => Record<string, (system: object) => object>} defaultsOf the sheet's fresh-row makers, by list path
 *   (an index inside a nested path reads as `N`, as `"casting.N.slots"`); read at the press, so a static
 *   field declared after the sheet's `DEFAULT_OPTIONS` is reachable
 * @param {(path: string) => Promise<unknown> | void} [ready] awaited before a fresh row is made, for a maker that reads a rules table
 */
export function rowActions(defaultsOf, ready) {
  return {
    async rowAdd(event, target) {
      const path = target.dataset.array;
      if (!path) return;
      await this.submit();
      await ready?.(String(path));
      const sys = this.item.system;
      const defaults = defaultsOf();
      const make = defaults[path] ?? defaults[path.replaceAll(/\.\d+\./g, ".N.")];
      const update = rowListUpdate(sys.toObject(), path, (list) => list.push(make ? make(sys) : {}));
      if (update) await this.item.update(update);
    },
    async rowDelete(event, target) {
      const path = target.dataset.array;
      const index = Number(target.dataset.index);
      if (!path || !Number.isInteger(index)) return;
      const control = /** @type {HTMLElement} */ (target);
      if (!(await confirmRemoval(control.dataset["confirm"], control.getAttribute("aria-label") ?? ""))) return;
      await this.submit();
      const update = rowListUpdate(this.item.system.toObject(), path, (list) => list.splice(index, 1));
      if (update) await this.item.update(update);
    },
    async refOpen(event, target) {
      await openRef(target.dataset.ref ?? "");
    },
  };
}

/** The notice a drop this list does not take raises; `whatKey` names what it does take (`sheet.what.<key>`). */
export function rejectDrop(dropped, whatKey) {
  notifyGuidance("warn",
    game.i18n.format(`${LANG_PREFIX}.sheet.dropNotAccepted`, {
      name: dropped?.name ?? "",
      what: game.i18n.localize(`${LANG_PREFIX}.sheet.what.${whatKey}`),
    }),
  );
}

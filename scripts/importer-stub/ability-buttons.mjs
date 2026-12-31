// @ts-check
/* global game, document, ui, Hooks, console */
/** The Judge's ability buttons at the top of the Item directory. Each is a call of the importer's api. */
import { MODULE_ID } from "../lib/constants.mjs";
import { notifyFault } from "../lib/notify.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { acksExtras } from "../namespace.mjs";
import { importerHere } from "./loader.mjs";

const UI_PREFIX = "ACKS-IMPORTER.ui";
const loc = makeLoc(UI_PREFIX);

/** The importer's api by name, or its stand-in's: whichever stands when a button is pressed. */
const importer = () => /** @type {{importer: Record<string, () => Promise<unknown>>}} */ (acksExtras).importer;

/**
 * GM-only Import All / Update All buttons at the top of the Item directory.
 *
 * Both are idempotent: importing twice reuses the existing items, and updating
 * only rewrites the generated surface. Buttons disable while a run is in flight.
 */
export function registerAbilityDirectoryButtons() {
  Hooks.on("renderItemDirectory", (_app, element) => {
    if (!game.user.isGM) return;
    const root = elementOf(element);
    if (!root || root.querySelector(".acks-extras-importer-ability-tools")) return;

    const bar = document.createElement("div");
    bar.className = "acks-extras-importer-ability-tools";
    /** @type {(name: string) => Promise<void>} */
    const press = async (name) => {
      for (const x of bar.querySelectorAll("button")) x.disabled = true;
      try {
        await importer()[name]?.();
      } catch (error) {
        console.error(`${MODULE_ID} | ability tools`, error);
        // The loader told a failed load itself.
        if (importerHere()) notifyFault("error", `${MODULE_ID} | ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        for (const x of bar.querySelectorAll("button")) x.disabled = false;
      }
    };
    /** @type {(labelKey: string, tipKey: string, icon: string, name: string) => HTMLButtonElement} */
    const button = (labelKey, tipKey, icon, name) => {
      const b = document.createElement("button");
      b.type = "button";
      const mark = document.createElement("i");
      mark.className = icon;
      b.append(mark, ` ${loc(labelKey)}`);
      b.dataset["tooltip"] = loc(tipKey);
      b.addEventListener("click", () => {
        press(name).catch(() => null);
      });
      return b;
    };
    bar.append(
      button("browseAbilities", "browseAbilitiesTip", "fa-solid fa-list-check", "cookbookImportAbilitiesDialog"),
      button("importAllAbilities", "importAllAbilitiesTip", "fa-solid fa-download", "cookbookImportAbilities"),
      button("updateAllAbilities", "updateAllAbilitiesTip", "fa-solid fa-rotate", "cookbookUpdateAbilities"),
      button("pruneAbilities", "pruneAbilitiesTip", "fa-solid fa-broom", "cookbookPruneAbilities"),
    );
    (root.querySelector(".directory-header") ?? root).prepend(bar);
  });
  // The sidebar renders before `ready`, so the hook above misses that first pass.
  if (ui.items.rendered) void ui.items.render();
}

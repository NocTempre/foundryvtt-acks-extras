/**
 * Module-owned compendium document content, consumed by the
 * tools/build-packs.mjs harness.
 *
 * Contract: export a `packs` map of pack name -> documents (array, or a
 * zero-arg function returning one). Every top-level document needs:
 *   _id   16 alphanumeric characters, unique within the pack
 *   _key  "!<collection>!<_id>" (e.g. "!items!<id>", "!macros!<id>",
 *         "!tables!<id>"); embedded documents use
 *         "!items.effects!<parentId>.<childId>" style keys
 * Large datasets may live in sibling files (e.g. `<feature>-data.mjs`) and be
 * re-exported through this map.
 *
 * If documents carry `_stats`, use FIXED createdTime/modifiedTime values —
 * `Date.now()` makes every rebuild churn packs/_source and the compiled packs.
 */
import crypto from "node:crypto";

/** Deterministic prefixed 16-char id ("acksl" + 11 hash chars). */
function did(seed) {
  return `acksl${crypto.createHash("sha1").update(seed).digest("hex").slice(0, 11)}`;
}

function macro(name, img, command) {
  const id = did(`macro:${name}`);
  return { _id: id, _key: `!macros!${id}`, name, type: "script", scope: "global", img, command };
}

/**
 * The two guards every command runs behind: the named slice of the module api
 * must be ready, and the function must exist on this build, since a macro
 * imported into a world outlives the build that shipped it. The storage
 * macros read the shared lib's `storage`, a namespace of functions and not
 * one itself, so their guard names the function each calls first; the manager
 * is location's own.
 */
const guard = (name, slice, fn) => `const api = game.modules.get("acks-extras")?.api?.${slice} ?? globalThis.acksExtras?.${slice};
if (!api) return ui.notifications.error("ACKS Extras is not active.", { console: false });
if (typeof api.${fn} !== "function") return ui.notifications.warn("ACKS Extras | ${name} needs a newer build of this module.", { console: false });`;

// The vault-sweep macro is no longer built: the sweep runs at ready and from
// the repair tool's location.vaultSweep check. Its id is never reissued.
export function buildMacros() {
  return [
    macro(
      "Open Storage Manager",
      "icons/svg/chest.svg",
      `// Open the storage manager: every place you own that holds goods, and whose they are.
${guard("Open Storage Manager", "location", "openStorageManager")}
api.openStorageManager();`,
    ),
    macro(
      "My Stored Goods",
      "icons/svg/coins.svg",
      `// Open your character's sheet on its Storage tab, where what you have in storage is listed.
${guard("My Stored Goods", "lib", "storage?.providersFor")}
const actor = game.user.character ?? canvas.tokens.controlled[0]?.actor;
if (!actor) return ui.notifications.warn("Assign yourself a character, or select your token.", { console: false });
const places = api.storage.providersFor(actor);
if (!places.length) return ui.notifications.info(actor.name + " has nothing in storage anywhere.");
await actor.sheet.render(true);
// The tab is injected on render, so switch after the sheet has drawn itself.
setTimeout(() => { try { actor.sheet.changeTab("acks-location-storage", "primary"); } catch (e) { console.warn(e); } }, 250);`,
    ),
  ];
}

export const packs = {
  macros: buildMacros,
};

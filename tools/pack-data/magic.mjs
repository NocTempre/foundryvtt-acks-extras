/**
 * Compendium document content for the magic feature (module-owned; the
 * harness in tools/build-packs.mjs
 * consumes the `packs` map exported at the bottom of this file).
 *
 * Keep this file free of Foundry runtime imports — it runs under plain Node
 * at build time. _stats timestamps are FIXED so every rebuild is
 * byte-identical.
 */

const STATS = { coreVersion: "14", createdTime: 1_784_101_908_835, modifiedTime: 1_784_101_908_835 };

const MACROS = [
  {
    _id: "acksMagicStrip00",
    name: "Uninstall — Strip Spell Data",
    img: "icons/svg/hazard.svg",
    command: `// Remove what the magic feature leaves acting in this world, so ACKS Extras
// can be disabled or uninstalled cleanly: the spell primitive (lists, shapes,
// target, save, effect rows) on every spell item in the world, on actors and
// on unlinked tokens, and every effect a cast left on an actor or an unlinked
// token (its duration lives in the module's data, so with the module off it
// would never end). Core's own fields — name, description, level, class,
// range, duration, save — stay, so a spell keeps the stat line a plain sheet
// shows. The power ledger and research records stay as inert data.
// Run this BEFORE disabling the module — the macro needs the module's code.
if (!game.user.isGM) { ui.notifications.warn("GM only.", { console: false }); return; }
const api = game.modules.get("acks-extras")?.api?.magic ?? globalThis.acksExtras?.magic;
if (!api) { ui.notifications.error("ACKS Extras is not active.", { console: false }); return; }
if (typeof api.stripModuleData !== "function") { ui.notifications.warn("ACKS Extras | Strip Spell Data needs a newer build of this module.", { console: false }); return; }
const ok = await foundry.applications.api.DialogV2.confirm({
  classes: ["acks-extras", "acks-extras-scroll"],
  window: { title: "Strip ACKS spell data from this world?" },
  content: \`<p>This deletes the spell primitive from every spell item in the
    world: the lists it prints on, its range, duration, target and save
    shapes, and its effect rows. The spell's own name, description, level,
    class, range, duration and save strings stay. It also deletes every
    effect a cast left on an actor or an unlinked token, ending those
    casts now: a sealed door is reopened, and a held cast posts its end
    card. It cannot be undone.</p>
    <p class="notes">The power ledger and research records stay. Disabling
    the module takes down every feature, not just magic; this macro does not
    touch the other features' data.</p>\`,
  rejectClose: false,
});
if (!ok) return;
const counts = await api.stripModuleData();
if (!counts) return;
ui.notifications.info(\`Stripped spell data from \${counts.items} spell item(s) across \${counts.actors} actor(s) and the world, and deleted \${counts.effects} cast effect(s).\`);
if (counts.failed) ui.notifications.warn(\`\${counts.failed} cast effect(s) could not be deleted; run this macro again.\`, { console: true });`,
  },
];

export function buildMacros() {
  return MACROS.map((m) => ({
    _id: m._id,
    _key: `!macros!${m._id}`,
    name: m.name,
    type: "script",
    img: m.img,
    scope: "global",
    command: m.command,
    folder: null,
    flags: {},
    ownership: { default: 0 },
    sort: 0,
    _stats: { ...STATS },
  }));
}

/** Pack contract for the tools/build-packs.mjs harness: pack name → document builder. */
export const packs = {
  macros: buildMacros,
};

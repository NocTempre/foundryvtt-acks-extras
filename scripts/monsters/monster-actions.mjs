/* global foundry, game, ui, Hooks */
/**
 * Actions added by the Full Monster sheet on top of the system's monster sheet.
 * Item CRUD, active effects, Generate Saves, and reaction/HP/encounter rolls are
 * all inherited from the base sheet — we only add the array-row editors and the
 * henchman-attach helper.
 *
 * Each is invoked by ApplicationV2 with `this` bound to the sheet instance.
 */
import { dealGroup } from "../treasure/printed-hoards.mjs";
import { MODULE_ID, FLAG_EXTRAS } from "./constants.mjs";
import MonsterExtras from "./monster-extras.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { pickOne } from "../lib/ask.mjs";
import { monsterSaveRow } from "./save-progressions.mjs";
import { monsterSets } from "./rules.mjs";
import { classDocuments } from "../classes/registry.mjs";
import { acksExtras } from "../namespace.mjs";
import { HOOKS } from "../henchmen/constants.mjs";
import { assignMonsterEmployer } from "../henchmen/engine/monster-employer.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

/** Default blank row for each array-valued extras path. */
function defaultRow(path) {
  switch (path) {
    case "speeds":
      return { type: "land", combat: null, run: null, expedition: null, hover: false };
    case "otherSenses":
      return { type: "acuteHearing", range: null, note: "" };
    case "secondary.trainedValue":
      return { role: "guard", value: null, note: "" };
    case "treasure.others":
      return { type: "", hoards: 1, per: "", note: "" };
    case "variants":
      return { label: "", uuid: null };
    default:
      return {};
  }
}

/** Persist a mutated copy of the extras object back to the actor flag. */
async function mutateExtras(actor, mutator) {
  const extras = MonsterExtras.fromActor(actor).toObject();
  mutator(extras);
  return actor.setFlag(MODULE_ID, FLAG_EXTRAS, extras);
}

async function addRow(event, target) {
  const path = target.dataset.path;
  await mutateExtras(this.actor, (extras) => {
    const arr = foundry.utils.getProperty(extras, path) ?? [];
    arr.push(defaultRow(path));
    foundry.utils.setProperty(extras, path, arr);
  });
}

/**
 * Guarded save roll. The system's rollSave() reads
 * `this.system.saves[key].value` with no guard and throws when the key is
 * missing; warn instead, and let the GM fill it from the sheet's value input.
 */
function rollSave(event, target) {
  const save = target?.dataset?.save;
  if (this.actor.system?.saves?.[save]?.value == null) {
    notifyGuidance("warn", game.i18n.format("ACKS-MONSTERS.notify.noSave", { save: save ?? "?" }));
    return;
  }
  this.actor.rollSave(save, { event });
}

/**
 * Put one save target back to the figure the stored Saves As resolves to,
 * where a figure set by hand stands in for it. Nothing resolves, nothing moves.
 * The row is read off the class Items, which are awaited first, and the fighter line, which the `generate` set loads.
 */
async function resetSaveNow(event, target) {
  const key = target?.dataset?.save;
  await classDocuments();
  const row = monsterSaveRow(MonsterExtras.fromActor(this.actor)?.saveAs ?? {});
  if (!row || !Object.hasOwn(row, key)) return;
  await this.actor.update({ [`system.saves.${key}.value`]: row[key] });
}

/** `resetSaveNow` behind the `generate` set's load. */
const resetSave = monsterSets.generate.command(resetSaveNow);

/** Create a generic item pre-flagged as a spoil (so it lands on the Spoils tab). */
async function createSpoil() {
  const [item] = await this.actor.createEmbeddedDocuments("Item", [
    { name: game.i18n.localize("ACKS-MONSTERS.new.spoil"), type: "item", flags: { [MODULE_ID]: { spoil: true } } },
  ]);
  item?.sheet?.render(true);
}

async function removeRow(event, target) {
  const path = target.dataset.path;
  const index = Number(target.dataset.index);
  await mutateExtras(this.actor, (extras) => {
    const arr = foundry.utils.getProperty(extras, path) ?? [];
    if (index >= 0 && index < arr.length) arr.splice(index, 1);
    foundry.utils.setProperty(extras, path, arr);
  });
}

/**
 * Attach this monster as a henchman of a chosen character. Core's roster
 * rejects non-character actors, so the employer is written by the henchmen
 * feature's one owner of a monster hireling's employer, which also takes the
 * monster off a previous employer's list; the roster change is announced for
 * the new employer and each former one.
 */
async function serveAsHenchman() {
  const managers = game.actors.filter((a) => a.type === ACTOR_TYPE.character);
  if (!managers.length) {
    notifyGuidance("warn", game.i18n.localize("ACKS-MONSTERS.notify.noManagers"));
    return;
  }
  const current = this.actor.system?.retainer?.managerid ?? "";
  let managerId = null;
  try {
    managerId = await pickOne({
      title: game.i18n.localize("ACKS-MONSTERS.henchman.serveTitle"),
      lead: game.i18n.localize("ACKS-MONSTERS.henchman.servePrompt"),
      name: "managerId",
      okLabel: game.i18n.localize("ACKS-MONSTERS.henchman.serve"),
      selected: current,
      selectAttrs: { style: "width:100%" },
      options: managers.map((m) => ({ value: m.id, uuid: m.uuid, label: m.name })),
    });
  } catch {
    return; // dialog dismissed
  }
  if (!managerId) return;
  const manager = game.actors.get(managerId);
  if (!manager) return;

  if (!this.actor.system?.retainer?.enabled) await this.actor.update({ "system.retainer.enabled": true });
  const { previous } = await assignMonsterEmployer(this.actor, manager);
  for (const employer of [manager, ...previous]) Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer });
  ui.notifications.info(game.i18n.format("ACKS-MONSTERS.notify.henchmanSet", { name: manager.name }));
}

/**
 * Roll hit points from the Hit Dice rating. The rating mirrors into core's
 * `system.hp.hd` on submit, so the form is submitted first and core's own
 * `rollHP` (current and maximum both set) rolls the formula that landed.
 * Core's schema never leaves that formula blank (it falls back to its
 * initial), so there is no empty case to guard.
 */
async function rollHitPoints() {
  await this.submit();
  await this.actor.rollHP();
}

/**
 * Open a treasure pot with this monster's row in its list, from the Treasure
 * type field's Deal button, for a seat that may create Cards; nothing is rolled
 * until Deal is pressed in the pot. The row's letter is whatever the sheet carries now.
 */
async function dealTreasure() {
  try {
    await acksExtras.treasure?.newDealPot([dealGroup(this.actor)]);
  } catch (error) {
    console.error("acks-extras | treasure pot failed", error);
    notifyFault("error", game.i18n.localize("ACKS-TREASURE.control.failed"));
  }
}

/** The monster sheet's action handlers, keyed by the `data-action` name each control carries. */
export const ACTIONS = { addRow, removeRow, serveAsHenchman, createSpoil, rollSave, resetSave, rollHitPoints, dealTreasure };

/* global game, foundry */
/**
 * What a conscript stack's row on the group sheet carries for training, and what
 * any stack's row says of a standing inspection: a Train press on a stack of
 * conscripts (the Judge's Kind press marks one), a line with Finish and Stop on a
 * stack with a batch in training, and a line for a morale bonus that has not lapsed.
 * Registered, with the other row controls, in lib's one stack-row slot
 * (`monsters/row-controls.mjs` composes the list). Drawn for the group's owner on a stack of a
 * mercenary company that no generator made; the writes are `engine/training.mjs`'s and
 * are checked again where they run. A Player's Finish is held off (disabled, with its
 * reason) until the batch's time has run.
 */
import { MODULE_ID } from "./constants.mjs";
import { inMercenaryCompany } from "./service-row.mjs";
import { CONSCRIPT_TYPE } from "./rules/troops.mjs";
import { finishTraining, inspectionOf, stopTraining } from "./engine/training.mjs";
import { now } from "./time.mjs";
import { dateLabel } from "../lib/world-time.mjs";
import { locOr, makeLoc } from "../lib/util.mjs";
import * as services from "../lib/services.mjs";

const LANG_PREFIX = "ACKS-HENCHMEN.train";
const loc = makeLoc(LANG_PREFIX);
const typeText = (type) => locOr(`ACKS-HENCHMEN.troop.${type}`, type);

/**
 * The training and inspection controls of a stack's row, or null where the stack is one a
 * generator made, stands in no mercenary company, and has nothing to train or show.
 * @param {Actor} group
 * @param {object} stack
 * @returns {object[]|null}
 */
export function trainRowControls(group, stack) {
  if (stack?.template?.snapshot?.flags?.[MODULE_ID]?.generated) return null;
  if (!inMercenaryCompany(group)) return null;
  const controls = [];
  const batch = stack.service?.training;
  if (batch) {
    const done = batch.until !== null && batch.until !== undefined && now() >= batch.until;
    const date = batch.until == null ? loc("noDate") : dateLabel(batch.until);
    const judge = Boolean(game.user?.isGM);
    controls.push({
      key: "trainFinish",
      line: loc(done ? "rowReady" : "rowLine", { count: batch.count, type: typeText(batch.type), date }),
      lineTip: loc("rowLineTip"),
      label: loc("finish"),
      tip: done || judge ? loc("finishTip") : loc("finishHeld", { date }),
      icon: "fa-solid fa-flag",
      variant: "",
      disabled: !done && !judge,
      gate: "owner",
      press: () => finishTraining(group, stack.key),
    });
    controls.push({
      key: "trainStop",
      line: "",
      label: loc("stop"),
      tip: loc("stopTip"),
      icon: "fa-solid fa-ban",
      variant: "",
      disabled: false,
      gate: "owner",
      press: async () => {
        const sure = await foundry.applications.api.DialogV2.confirm({
          window: { title: loc("stopTitle") },
          content: `<p>${foundry.utils.escapeHTML(loc("stopAsk", { count: batch.count, type: typeText(batch.type) }))}</p>`,
          classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
        });
        return sure ? stopTraining(group, stack.key) : false;
      },
    });
  } else if (stack.service?.type === CONSCRIPT_TYPE) {
    controls.push({
      key: "train",
      line: "",
      label: loc("press"),
      tip: loc("pressTip"),
      icon: "fa-solid fa-person-military-pointing",
      variant: "",
      disabled: false,
      gate: "owner",
      press: async () => (await import("./apps/train-dialog.mjs")).openTrainDialog(group, stack.key),
    });
  }
  const inspected = inspectionOf(stack);
  if (inspected) {
    controls.push({
      key: "inspected",
      line: loc("rowInspected", { bonus: inspected.bonus > 0 ? `+${inspected.bonus}` : String(inspected.bonus), date: dateLabel(inspected.until) }),
      lineTip: loc("rowInspectedTip"),
      label: "",
      tip: "",
      icon: "",
      variant: "",
      disabled: true,
      gate: "owner",
      press: () => false,
    });
  }
  return controls.length ? controls : null;
}

// The lib service the group sheet's Unit section asks for its Inspect press: a label and a tooltip for a hired
// unit this seat owns that has an inspector to pick, and the press itself. The dialog is opened lazily so a
// world that never inspects never loads it.
services.register("unit-inspect", {
  of(group) {
    if (!group?.isOwner || !group.system?.unit?.employerUuid || !group.system.stacks?.some((s) => s.service?.type)) return null;
    return { label: loc("inspect"), tip: loc("inspectTip") };
  },
  async press(group) {
    await (await import("./apps/train-dialog.mjs")).openInspectDialog(group);
  },
});

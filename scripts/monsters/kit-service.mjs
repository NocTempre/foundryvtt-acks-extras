/**
 * What the group sheet says of kits, registered with lib's service registry as
 * `group-kits` so lib never learns what a kit is: the strip over the stacks, the
 * line a body wears and the press that opens the Kits window, and the control a
 * stack's row carries (`kitRowControls`, composed with the carry press into
 * lib's one stack-row slot). Every figure's tooltip says where it was counted
 * from. The window itself is `kits-app.mjs`, loaded on the first press.
 */
import { MODULE_ID } from "./constants.mjs";
import { GIVEN_FLAG, chipOf, heldKit, skipReason } from "./kit-logic.mjs";
import { makeLoc } from "../lib/util.mjs";

const say = makeLoc("ACKS-MONSTERS.kits");
const ICON = "fa-solid fa-bag-shopping";

/** Open the Kits window onto a group, preset to a scope. The window loads on first use. */
export async function openKitsFor(group, opts = {}) {
  return (await import("./kits-app.mjs")).openKits(group, opts);
}

/** How a kit came to a stack: by a hand or by a draw. */
const howOf = (by) => say(by === "hand" ? "how.hand" : "how.roll");

/** The kit the stack's creature was generated in, from the Kit axis, or null. */
const generatedKit = (stack) => stack?.template?.snapshot?.flags?.[MODULE_ID]?.extras?.kit ?? null;

/**
 * The control a stack's row carries for its kit: what it wears now and a press that opens the window
 * onto the stack. A stack with no creature, or with bodies on the map, shows why and is held off.
 * @returns {object[]}
 */
export function kitRowControls(group, stack) {
  const reason = skipReason(stack);
  const chip = chipOf(stack);
  const own = generatedKit(stack);
  let line;
  let lineTip;
  if (chip) {
    line = say(chip.off ? "row.off" : "row.given", { name: chip.name });
    lineTip = say("tip.given", { name: chip.name, how: howOf(chip.by), n: heldKit(stack)?.itemIds?.length ?? 0, cite: chip.cite || say("tip.noCite") });
  } else if (own?.label) {
    line = say("row.own", { label: own.label });
    lineTip = say("tip.own", { label: own.label, cite: own.cite || say("tip.noCite") });
  } else {
    line = say("row.none");
    lineTip = say("tip.none");
  }
  if (reason === "label") line = say("row.label");
  if (reason === "out") line = `${line} · ${say("row.out")}`;
  return [
    {
      key: "kit",
      line,
      lineTip,
      label: say("row.press"),
      tip: say(reason ? `row.held.${reason}` : "row.pressTip"),
      icon: ICON,
      disabled: !!reason,
      press: () => openKitsFor(group, { scope: "stack", stackKey: stack.key }),
    },
  ];
}

/** The service lib's group sheet asks. */
export const groupKitsService = {
  /** The strip over the stacks: how many of them wear a given kit, and the press that opens the window onto the group. */
  strip(group) {
    const stacks = group.system.stacks.filter((s) => skipReason(s) !== "label");
    if (!stacks.length) return null;
    const given = stacks.filter((s) => heldKit(s)).length;
    return {
      line: say("strip.line", { given, n: stacks.length }),
      lineTip: say("strip.lineTip"),
      label: say("strip.press"),
      tip: say("strip.pressTip"),
      icon: ICON,
    };
  },
  /** What a recorded body wears beside its stack's kit: its own kit with the items it gained and hid, and the press for the window. */
  member(group, stack, member) {
    const own = member.kit?.ref ? member.kit : null;
    const added = (member.delta?.items ?? []).filter((i) => i?.flags?.[MODULE_ID]?.[GIVEN_FLAG]?.scope === "body").length;
    const hidden = own?.removed?.length ?? 0;
    return {
      line: own ? say("member.own", { name: own.name, added, hidden }) : "",
      lineTip: own ? say("member.lineTip", { name: own.name, added, hidden }) : "",
      label: say("member.press"),
      tip: say("member.pressTip"),
      icon: ICON,
    };
  },
  open: openKitsFor,
};

/* global game, ui */
/**
 * What the group sheet says of kits, registered with lib's service registry as
 * `group-kits` so lib never learns what a kit is: the strip over the stacks, the
 * line a body wears and the press that opens the Kits window, and the control a
 * stack's row carries (`kitRowControls`, composed with the carry press into
 * lib's one stack-row slot), and what a kit bundle dropped on the sheet does
 * (`drop`). Every figure's tooltip says where it was counted from. The window itself is `kits-app.mjs`, loaded on the first press.
 */
import { MODULE_ID } from "./constants.mjs";
import { GIVEN_FLAG, chipOf, heldKit, kitGroups, kitOf, skipReason } from "./kit-logic.mjs";
import { memberName } from "../lib/group-logic.mjs";
import { makeLoc } from "../lib/util.mjs";

const say = makeLoc("ACKS-MONSTERS");
const ICON = "fa-solid fa-bag-shopping";

/** A count's lang key in its plural form: `key.one` for one, `key.other` for the rest, by the active language's rule. */
export function countKey(key, n) {
  let form = "other";
  try {
    if (new Intl.PluralRules(game.i18n.lang).select(n) === "one") form = "one";
  } catch {
    // A runtime with no plural rules keeps "other".
  }
  return `${key}.${form}`;
}

/** Open the Kits window onto a group, preset to a scope. The window loads on first use. */
export async function openKitsFor(group, opts = {}) {
  return (await import("./kits-app.mjs")).openKits(group, opts);
}

/**
 * The words a batch of results is told in, as the Kits window and a drop on the sheet both say them:
 * a warning for each stack that was off-suit or could not take the kit (the held ones are named),
 * and the returned line for how many took it.
 * A batch that reached nested groups adds one clause for the stacks it held and one for the
 * nested groups the seat does not own, which are counted and not warned of one by one.
 * @param {{label: string, result?: object, state?: string, nested?: boolean, skippedGroup?: boolean}[]} results `giveKit`'s, `drawKits`' or `takeKitOff`'s answer
 * @param {Item|null} [bundle] the kit given by hand, none for a draw
 * @returns {string}
 */
export function tellResults(results, bundle = null) {
  let given = 0;
  for (const { label, result, state, skippedGroup } of results) {
    if (state === "hand" || state === "none" || skippedGroup) continue;
    if (result?.ok) {
      given++;
      if (result.off) ui.notifications.warn(say("kits.result.off", { label, kit: result.name }));
      if (result.missing?.length) ui.notifications.warn(say("kits.result.missing", { kit: result.name ?? bundle?.name ?? "", words: result.missing.join(", ") }));
    } else if (result) ui.notifications.warn(say(`kits.refused.${result.reason}`, { label }));
  }
  const rest = results.filter((r) => !r.skippedGroup).length - given;
  const tail = nestedClauses(results);
  if (!given) return `${say("kits.result.nothing")}${tail}`;
  if (bundle) return `${given === 1 ? say("kits.result.given", { kit: bundle.name, label: results.find((r) => r.result?.ok)?.label ?? "" }) : say("kits.result.givenMany", { kit: bundle.name, n: given })}${tail}`;
  return `${say(countKey("kits.result.drawn", given), { n: given })} ${say(countKey("kits.result.left", rest), { rest })}${tail}`;
}

/**
 * What a batch that spanned nested groups adds to its one line: how many stacks were held (bodies on
 * the map, no creature, or a creature this seat may not change) and how many nested groups this seat does not own. Empty for a batch
 * inside one group, and for a clause that counts none.
 * @param {{result?: object, nested?: boolean, skippedGroup?: boolean}[]} results
 * @returns {string}
 */
export function nestedClauses(results) {
  if (!results.some((r) => r.nested)) return "";
  const held = results.filter((r) => !r.skippedGroup && !r.result?.ok && ["out", "label", "base"].includes(r.result?.reason)).length;
  const skipped = results.filter((r) => r.skippedGroup).length;
  return [held ? say(countKey("kits.result.held", held), { n: held }) : "", skipped ? say(countKey("kits.result.skipped", skipped), { n: skipped }) : ""].filter(Boolean).map((c) => ` ${c}`).join("");
}

/**
 * A kit bundle dropped on the group sheet: on a body's row it gives that body the kit, on a stack's row the
 * stack, anywhere else on the sheet every stack of the group and of the groups nested in it that it suits. The
 * same writes as the Kits window's Give kit, told in the same words. A row that is no living recorded body takes none.
 * @param {Actor} group
 * @param {Item} item the dropped document
 * @param {{stackKey?: string, memberKey?: string}} [where] the rows the drop landed on
 * @returns {Promise<boolean>} whether the item was a kit, so the sheet leaves any other item to its own refusal
 */
async function dropKit(group, item, { stackKey = "", memberKey = "" } = {}) {
  if (!kitOf(item)) return false;
  const stack = stackKey ? group.system.stackOf(stackKey) : null;
  const member = stack && memberKey ? stack.roster.find((m) => m.key === memberKey) : null;
  if (member && member.state !== "materialized") {
    ui.notifications.warn(say("kits.drop.notBody", { name: memberName(stack, member) }));
    return true;
  }
  const { giveKit } = await import("./kit-give.mjs");
  const scope = member ? "body" : stack ? "stack" : "group";
  try {
    const results = await giveKit(group, item, { scope, stackKey: stack?.key, memberKey: member?.key ?? null, by: "hand" });
    ui.notifications.info(tellResults(results, item));
  } catch (err) {
    console.error(`${MODULE_ID} | a kit dropped on the group sheet failed`, err);
    ui.notifications.warn(say("kits.drop.failed", { error: err?.message ?? String(err) }));
  }
  return true;
}

/** How a kit came to a stack: by a hand or by a draw. */
const howOf = (by) => say(by === "hand" ? "kits.how.hand" : "kits.how.roll");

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
    line = say(chip.off ? "kits.row.off" : "kits.row.given", { name: chip.name });
    const items = heldKit(stack)?.itemIds?.length ?? 0;
    lineTip = say(countKey("kits.tip.given", items), { name: chip.name, how: howOf(chip.by), n: items, cite: chip.cite || say("kits.tip.noCite") });
  } else if (own?.label) {
    line = say("kits.row.own", { label: own.label });
    lineTip = say("kits.tip.own", { label: own.label, cite: own.cite || say("kits.tip.noCite") });
  } else {
    line = say("kits.row.none");
    lineTip = say("kits.tip.none");
  }
  if (reason === "label") line = say("kits.row.label");
  if (reason === "out") line = `${line} · ${say("kits.row.out")}`;
  return [
    {
      key: "kit",
      line,
      lineTip,
      label: say("kits.row.press"),
      tip: say(reason ? `kits.row.held.${reason}` : "kits.row.pressTip"),
      icon: ICON,
      disabled: !!reason,
      gate: "owner",
      press: () => openKitsFor(group, { scope: "stack", stackKey: stack.key }),
    },
  ];
}

/** The service lib's group sheet asks. */
export const groupKitsService = {
  /**
   * The strip over the stacks: how many of them wear a given kit, and the press that opens the window onto
   * the group. The count is what a give at the group would reach: its own stacks and those of every nested
   * group this seat owns; the tooltip says how many stand in nested groups and how many groups are left out.
   */
  strip(group) {
    const stacks = [];
    let nested = 0;
    let left = 0;
    for (const { group: g, nested: isNested, owned } of kitGroups(group, "group")) {
      if (!owned) {
        left++;
        continue;
      }
      const reached = g.system.stacks.filter((s) => skipReason(s) !== "label");
      stacks.push(...reached);
      if (isNested) nested += reached.length;
    }
    if (!stacks.length) return null;
    const given = stacks.filter((s) => heldKit(s)).length;
    const tip = [say("kits.strip.lineTip"), nested ? say(countKey("kits.strip.lineTipNested", nested), { nested }) : "", left ? say(countKey("kits.strip.lineTipLeft", left), { left }) : ""];
    return {
      line: say("kits.strip.line", { given, n: stacks.length }),
      lineTip: tip.filter(Boolean).join(" "),
      label: say("kits.strip.press"),
      tip: say("kits.strip.pressTip"),
      icon: ICON,
    };
  },
  /** What a recorded body wears beside its stack's kit: its own kit with the items it gained and hid, and the press for the window. */
  member(group, stack, member) {
    const own = member.kit?.ref ? member.kit : null;
    const added = (member.delta?.items ?? []).filter((i) => i?.flags?.[MODULE_ID]?.[GIVEN_FLAG]?.scope === "body").length;
    const hidden = own?.removed?.length ?? 0;
    return {
      line: own ? say("kits.member.own", { name: own.name, added, hidden }) : "",
      lineTip: own ? say("kits.member.lineTip", { name: own.name, added, hidden }) : "",
      label: say("kits.member.press"),
      tip: say("kits.member.pressTip"),
      icon: ICON,
    };
  },
  open: openKitsFor,
  /** A kit bundle dropped on the sheet: answers true where the item was a kit and has been dealt with. */
  drop: dropKit,
};

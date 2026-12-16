// @ts-check
/* global game, foundry, ui */
/**
 * The faction line of a group's sheet (docs/lib/ORGANISATION.md, "A group's own
 * gestures"): the view the line draws and the four presses behind it, join a
 * faction, make a faction card of its own, leave it, and open it. The writes are
 * `org.mjs`'s; this file picks the faction, says what happened, and refuses
 * nothing of its own. A press is a control, not a gate: the only refusals are
 * `org.mjs`'s, a seat that cannot write a document among them, and each is said
 * in a notification and never thrown.
 *
 * Kept out of the sheet class so it imports under Node and is tested offline
 * (tools/test-group-faction.mjs); the sheet only binds the four actions.
 */
import { MODULE_ID, ORG_LANG_PREFIX } from "./constants.mjs";
import { factionLineOf, joinFaction, leaveFaction, makeFaction, orgChart, worldFactions } from "./org.mjs";
import { rankOf } from "./org-chart-ui-logic.mjs";
import { underOptions } from "./org-tree-logic.mjs";
import { getPath } from "./dotted-path.mjs";
import { isRecord } from "./sheet-rows.mjs";
import { makeLoc } from "./util.mjs";
import { notifyGuidance } from "./notify.mjs";

/** @typedef {{ok: boolean, reason?: string, name?: string}} Outcome a write of `org.mjs`: its refusal names the document it stopped at, where it has one */

const loc = makeLoc(ORG_LANG_PREFIX);

/** The classes the faction picker carries: the scroll contract and the group dialogs' own. */
export const FACTION_DIALOG_CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-lib-group-dialog"];

/**
 * The faction line as the sheet's template reads it, or null where the sheet shows
 * none (a group listed in another group's chart, or inside a group that hosts none).
 * @param {Actor.Implementation} group
 * @param {boolean} editable whether this seat may edit the group, which is what shows the presses
 * @returns {{joined: boolean, name: string, rowLabel: string, canEdit: boolean}|null}
 */
export function factionView(group, editable) {
  const line = factionLineOf(group);
  if (line.state === "hidden") return null;
  const joined = line.state === "joined";
  const label = getPath(line.row, "label");
  return { joined, name: joined ? (line.faction?.name ?? "") : "", rowLabel: joined && typeof label === "string" ? label : "", canEdit: editable };
}

/**
 * Say why nothing moved, in the reason's own words where the lang file has them.
 * `fallbackName` names the document where the refusal names none (a leave's
 * `notOwner` is the faction's, refused before any plan is made). `verb` is the
 * press, `join` or `leave`, since a write that stopped partway reads differently
 * for each.
 * @template {Outcome} T
 * @param {T} result
 * @param {{fallbackName?: string, verb?: string}} [options]
 * @returns {T}
 */
function refusal(result, { fallbackName = "", verb = "join" } = {}) {
  const reason = result.reason === "failed" ? `failed.${verb}` : (result.reason ?? "other");
  const key = `${ORG_LANG_PREFIX}.refused.${reason}`;
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing -- a refusal naming a blank document takes the fallback's name
  const message = game.i18n.has(key) ? game.i18n.format(key, { name: result.name || fallbackName }) : loc("refused.other");
  notifyGuidance("warn", message);
  return result;
}

/**
 * The Under choices for a faction: its rows as this seat reads them (a hidden row is a Judge's alone),
 * in the chart's reading order, each named as its card names it, with "At the top" first.
 * @param {Actor.Implementation|undefined} faction
 */
function underChoicesOf(faction) {
  return underOptions(faction ? orgChart(faction).rows.map((r) => ({ ...r, rank: rankOf(r) })) : [], loc("faction.underTop"));
}

/**
 * Whether a named form control is a select, told by what it is and never by `instanceof`.
 * @param {Element | RadioNodeList | null | undefined} node
 * @returns {node is HTMLSelectElement}
 */
const isSelect = (node) => Boolean(node && "matches" in node && node.matches("select"));

/**
 * Bind the Faction select to the Under select: a change refills Under with the new faction's rows,
 * "At the top" chosen. Controls are told by what they are, never by `instanceof`, since the dialog may
 * be built by a detached window's document.
 * @param {{element: HTMLElement}} dialog
 * @param {Actor.Implementation[]} factions
 */
function bindUnder(dialog, factions) {
  const form = dialog.element.querySelector("form");
  const faction = form?.elements.namedItem("faction");
  const under = form?.elements.namedItem("under");
  if (!isSelect(faction) || !isSelect(under)) return;
  faction.addEventListener("change", () => {
    const doc = under.ownerDocument;
    under.replaceChildren(
      ...underChoicesOf(factions.find((f) => f.uuid === faction.value)).map((o) => {
        const option = doc.createElement("option");
        option.value = o.key;
        option.textContent = o.text;
        return option;
      }),
    );
  });
}

/**
 * What the picker resolved to, as a join: `{faction, under}` only where the Join button returned a
 * chosen faction, else null. Cancel returns `{cancelled: true}` and the close × resolves null; a
 * button whose callback returns nothing would resolve to its action string, so a choice is tested
 * for its shape, never for truthiness.
 * @param {unknown} result what `DialogV2.wait` resolved to
 * @returns {{faction: string, under: string}|null}
 */
export function joinChoiceOf(result) {
  if (!isRecord(result)) return null;
  const { faction, under } = result;
  if (typeof faction !== "string" || !faction) return null;
  return { faction, under: typeof under === "string" ? under : "" };
}

/**
 * The faction picker's choice, `{faction, under}` (`under` blank for the top), or null where it was cancelled or closed.
 * @param {Actor.Implementation[]} factions
 * @param {string} preselected
 * @param {Actor.Implementation | undefined} group
 * @returns {Promise<{faction: string, under: string}|null>}
 */
async function askFaction(factions, preselected, group) {
  const first = factions.find((f) => f.uuid === preselected) ?? factions.at(0);
  const content = await foundry.applications.handlebars.renderTemplate(`modules/${MODULE_ID}/templates/lib/group-faction.hbs`, {
    factions: factions.map((f) => ({ uuid: f.uuid, name: f.name, selected: f.uuid === preselected })),
    under: underChoicesOf(first),
    underTip: loc("faction.underTip", { group: group?.name ?? "" }),
  });
  const { DialogV2 } = foundry.applications.api;
  const picked = await DialogV2.wait({
    classes: FACTION_DIALOG_CLASSES,
    window: { title: loc("faction.pickTitle") },
    content,
    buttons: [
      {
        action: "join",
        label: loc("faction.pickPress"),
        default: true,
        callback: (_event, button) => {
          const faction = button.form?.elements.namedItem("faction");
          const under = button.form?.elements.namedItem("under");
          const uuid = isSelect(faction) ? faction.value : "";
          return uuid ? { faction: uuid, under: isSelect(under) ? under.value : "" } : { cancelled: true };
        },
      },
      { action: "cancel", label: game.i18n.localize("COMMON.Cancel"), callback: () => ({ cancelled: true }) },
    ],
    render: (_event, dialog) => {
      bindUnder(dialog, factions);
    },
  });
  return joinChoiceOf(picked);
}

/**
 * Join a faction the Judge picks from the world's, at its top or under a row of its chart the
 * dialog's Under select names. A world with none says so and
 * opens nothing; a closed dialog writes nothing. A group a stopped join already
 * wrote to offers that faction first, so a second press completes it.
 * @param {Actor.Implementation} group
 * @returns {Promise<{ok: boolean, reason?: string}|null>} null where nothing was asked or the dialog closed
 */
export async function pressJoin(group) {
  const factions = worldFactions();
  if (!factions.length) {
    notifyGuidance("warn", loc("faction.noneExist"));
    return null;
  }
  const picked = await askFaction(factions, factionLineOf(group).faction?.uuid ?? "", group);
  if (!picked) return null;
  const faction = factions.find((f) => f.uuid === picked.faction);
  if (!faction) return null;
  const result = await joinFaction(group, faction, picked.under);
  if (!result.ok) return refusal(result);
  ui.notifications.info(loc("faction.joined", { name: group.name, faction: faction.name }));
  return result;
}

/**
 * Make a faction card from the group and join it. The card is named from the group
 * and its leader is the group's officer where one is set.
 * @param {Actor.Implementation} group
 * @returns {Promise<{ok: boolean, reason?: string, faction?: Actor.Implementation}>}
 */
export async function pressMakeOwn(group) {
  const result = await makeFaction(group);
  if (!result.ok) return refusal(result);
  ui.notifications.info(loc("faction.made", { name: group.name, faction: result.faction?.name ?? "" }));
  return result;
}

/**
 * Take the group out of the faction that lists it.
 * @param {Actor.Implementation} group
 * @returns {Promise<{ok: boolean, reason?: string}>}
 */
export async function pressLeave(group) {
  const faction = factionLineOf(group).faction;
  const result = await leaveFaction(group);
  if (!result.ok) return refusal(result, { fallbackName: faction?.name ?? "", verb: "leave" });
  ui.notifications.info(loc("faction.left", { name: group.name, faction: faction?.name ?? "" }));
  return result;
}

/**
 * Open the faction card that lists the group.
 * @param {Actor.Implementation} group
 * @returns {boolean} whether a card was there to open
 */
export function pressOpen(group) {
  const faction = factionLineOf(group).faction;
  if (!faction) return false;
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- the card's sheet may be an ApplicationV1 or V2, and `render(true)` is the one form both take
  void faction.sheet?.render(true);
  return true;
}

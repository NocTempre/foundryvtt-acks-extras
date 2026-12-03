/* global game, ui, foundry, fromUuid, fromUuidSync */
/**
 * The Trade tab on the character sheet, for a trader (the sheet owns the tab
 * strip and one mount line per hook; markets owns what the tab prepares and
 * every handler behind its buttons).
 *
 * Two sections. Research lists the character's market reports and their
 * party's, grouped by market, with Open, Give to and Discard. Compare sets two
 * markets' believed demand side by side. Both read reports only: a belief, never
 * the market's true demand.
 *
 * The tab shows to a seat that owns a character who is a trader (`isTrader`),
 * the Judge's seat included. A character that is not yet one is marked from
 * the sheet's header menu (`traderMenuControl`); the Trader chip inside the tab
 * writes the same flag.
 */
import { MODULE_ID, LANG, ITEM_FLAG, TRADER_FLAG } from "../constants.mjs";
import { ITEM_TYPE, ACTOR_TYPE } from "../../lib/vocab.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { abilityRank } from "../../lib/capabilities.mjs";
import { hasEffectFlag } from "../../henchmen/effects.mjs";
import { partyOf, partyMembers } from "../engine/parties.mjs";
import { merchandiseFor } from "../engine/merchandise.mjs";
import { objectsOf, allReports, plainReport, performGive, performRetire } from "../engine/trade-objects.mjs";
import { beliefsFor, compareBeliefs, groupByMarket, heldByParty, isTraderProfile, isAwaiting, dmLabel } from "../rules/reports.mjs";
import { historyRows, historyNetGp, signedGp } from "../rules/ledger.mjs";
import { resolveActorSync } from "../../lib/storage.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { outcomeLabel, ownsReport, beliefTipText, beliefFigure } from "./report-sheet.mjs";

/** Every market's ledger, as the history reader takes them. */
export function marketLedgers() {
  return game.actors
    .filter((a) => Array.isArray(a.system?.market?.marketLog) && a.system.market.marketLog.length)
    .map((a) => ({ marketUuid: a.uuid, marketName: a.name, rows: a.system.market.marketLog }));
}

/** History rows as a table renders them: the day, the kind's label, the note, the signed gp. */
export function historyContext(rows) {
  return {
    rows: rows.map((r) => ({ ...r, when: dateLabel(r.time), typeLabel: game.i18n.localize(`${LANG}.history.type.${r.type}`), gp: signedGp(r.gp) })),
    net: signedGp(historyNetGp(rows)),
  };
}

const loc = makeLoc(LANG);
const goodName = (category) => merchandiseFor(category)?.label ?? category;

/** A market's goods record, read without awaiting; null when the market no longer resolves. */
function marketGoodsSync(marketUuid) {
  try {
    const doc = marketUuid ? fromUuidSync(marketUuid) : null;
    return (doc?.actor ?? doc)?.system?.market?.goods ?? null;
  } catch {
    return null;
  }
}

/** Dialog classes every prompt this tab opens carries (the scroll contract). */
const DIALOG_CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll"];

/**
 * Is this character a trader? Any of: a Bargaining ability, a merchant
 * Profession, the Mercantile Network effect (read as the henchmen feature's
 * market-class shift reads it), a report of their own on the trade house, or
 * the Trader chip's flag on the actor.
 * @param {Actor} actor
 * @returns {boolean}
 */
export function isTrader(actor) {
  if (!actor) return false;
  return isTraderProfile({
    bargains: abilityRank(actor, "Bargaining") > 0,
    abilityNames: [...(actor.items ?? [])].filter((i) => i.type === ITEM_TYPE.ability).map((i) => i.name),
    hasNetwork: hasEffectFlag(actor, "marketClass"),
    ownsReport: objectsOf(actor.uuid).length > 0,
    flagged: flaggedTrader(actor),
  });
}

/**
 * Does the viewer's sheet for this character carry the Trade tab? A seat that
 * owns the character, where the character is a trader (`isTrader`). What the
 * tab holds that a character owns, their reports, is already part of
 * `isTrader`, so no held state is left without a way to the tab.
 * @param {Actor} actor
 * @returns {boolean}
 */
export const traderTabShown = (actor) => !!actor?.isOwner && isTrader(actor);

/** Whether the Trader flag stands on the character (the chip's state, apart from what else makes a trader). */
const flaggedTrader = (actor) => !!actor?.getFlag?.(MODULE_ID, ITEM_FLAG)?.[TRADER_FLAG];

/** The owner marks the character a trader, or not: flips the flag `isTrader` reads. */
async function toggleTraderFlag(actor) {
  if (!actor?.isOwner) return;
  await actor.update({ [`flags.${MODULE_ID}.${ITEM_FLAG}.${TRADER_FLAG}`]: !flaggedTrader(actor) });
}

/**
 * The character sheet's header-menu entry that marks the character a trader,
 * the way into the Trade tab for one that is not yet. The label names the
 * state in force; the menu is built each time it opens, so it never lags the
 * flag. Null for a seat that does not own the character.
 * @param {Actor} actor
 * @returns {object|null} A header control entry, or null.
 */
export function traderMenuControl(actor) {
  if (!actor?.isOwner) return null;
  const on = flaggedTrader(actor);
  return {
    action: "acksExtrasTraderFlag",
    icon: on ? "fa-solid fa-square-check" : "fa-regular fa-square",
    label: on ? `${LANG}.trader.menuOn` : `${LANG}.trader.menuOff`,
    onClick: () => toggleTraderFlag(actor),
  };
}

/** The characters a report can be handed to: the actor's party, the actor excepted. */
function giveTargets(actor) {
  return partyMembers(partyOf(actor).id).filter((a) => a.type === ACTOR_TYPE.character && a.uuid !== actor.uuid);
}

/**
 * Everything the Trade tab renders.
 * @param {Actor} actor
 * @param {object} [state]
 * @param {{a?: string, b?: string}|null} [state.compare]  The two markets picked in Compare.
 */
export function buildTraderTab(actor, { compare = null } = {}) {
  const isGM = game.user.isGM;
  const partyId = partyOf(actor).id;
  const who = { partyId, memberUuids: [...partyMembers(partyId).map((a) => a.uuid), actor.uuid] };

  // The character's own reports and every other report their party holds.
  const mine = new Map(objectsOf(actor.uuid).map((item) => [item.uuid, item]));
  for (const item of allReports()) if (!mine.has(item.uuid) && heldByParty(plainReport(item), who)) mine.set(item.uuid, item);
  const items = [...mine.values()];
  const plainRows = items.map(plainReport);

  const groups = groupByMarket(plainRows).map((group) => ({
    marketUuid: group.marketUuid,
    marketName: group.marketName,
    reports: group.reports.map((r) => {
      const item = items.find((i) => i.uuid === r.uuid);
      const when = dateLabel(r.time);
      const assessorName = resolveActorSync(r.assessorUuid)?.name ?? "";
      // Only the Judge's tooltips read the market's demand.
      const goods = isGM ? marketGoodsSync(r.marketUuid) : null;
      const awaiting = r.beliefs.filter(isAwaiting).length;
      return {
        uuid: r.uuid,
        when,
        assessorName,
        ownerName: r.ownerName,
        outcomeLabel: outcomeLabel(r.outcome, isGM),
        count: r.beliefs.length,
        awaitingLabel: awaiting ? loc("report.awaitingCount", { n: awaiting }) : "",
        beliefs: r.beliefs.map((b) => ({
          label: goodName(b.category),
          dm: beliefFigure(b),
          pending: isAwaiting(b),
          tip: beliefTipText(b, { outcome: r.outcome, isGM, goods, day: when, assessor: assessorName }),
        })),
        // The Judge always may; a player only on a report stamped to a character they own.
        canManage: !!item && ownsReport(item),
      };
    }),
  }));

  const markets = groups.filter((g) => g.marketUuid).map((g) => ({ uuid: g.marketUuid, name: g.marketName }));
  const pick = (side) => (markets.some((m) => m.uuid === compare?.[side]) ? compare[side] : "");
  const a = pick("a");
  const b = pick("b");
  const beliefsAt = (uuid) => beliefsFor(plainRows, { ...who, marketUuid: uuid });
  const options = (chosen) => markets.map((m) => ({ ...m, selected: m.uuid === chosen }));
  const rows = a && b ? compareBeliefs(beliefsAt(a), beliefsAt(b)) : [];

  return {
    isGM,
    flagged: flaggedTrader(actor),
    hasResearch: groups.length > 0,
    groups,
    // This character's own rows only: what the markets' ledgers say they did.
    history: historyContext(historyRows(marketLedgers(), { actorUuids: [actor.uuid] })),
    compare: {
      available: markets.length >= 2,
      optionsA: options(a),
      optionsB: options(b),
      ready: !!(a && b),
      nameA: markets.find((m) => m.uuid === a)?.name ?? "",
      nameB: markets.find((m) => m.uuid === b)?.name ?? "",
      rows: rows.map((r) => ({
        label: goodName(r.category),
        a: dmLabel(r.a) ?? "—",
        b: dmLabel(r.b) ?? "—",
        diff: dmLabel(r.diff) ?? "—",
      })),
    },
  };
}

/**
 * Wire the controls a click action cannot reach: the two Compare pickers store
 * their choice on the sheet and re-render. The change is kept from the sheet's
 * submit-on-change form, which has nothing to save from it.
 * @param {Application} sheet  The character sheet, after a render.
 */
export function bindTraderTab(sheet) {
  for (const picker of sheet.element?.querySelectorAll("[data-trader-compare]") ?? []) {
    picker.addEventListener("change", (event) => {
      event.stopPropagation();
      sheet._traderCompare = { ...(sheet._traderCompare ?? {}), [picker.dataset.traderCompare]: picker.value };
      sheet.render();
    });
  }
}

/** The report a control names, or null. */
async function reportOf(target) {
  const item = await fromUuid(target?.dataset?.uuid).catch(() => null);
  return item ?? null;
}

/** Report what a hand-over came back with: an error warns; no answer means it was relayed. */
function reportResult(result, successMessage) {
  if (result?.error) ui.notifications.warn(loc(`report.error.${result.error}`));
  else if (result?.ok) ui.notifications.info(successMessage);
}

/**
 * The Trade tab's action handlers, keyed by their `data-action` names. Each is
 * invoked by AppV2 with the character sheet as `this`.
 */
export const TRADER_TAB_ACTIONS = {
  /** Open a report's sheet. */
  async traderOpen(_event, target) {
    (await reportOf(target))?.sheet?.render(true);
  },

  /** Hand a report to a character of this character's party. */
  async traderGive(_event, target) {
    const item = await reportOf(target);
    const targets = giveTargets(this.actor);
    if (!item) return;
    if (!targets.length) {
      ui.notifications.warn(loc("trader.noTargets"));
      return;
    }
    const options = targets.map((t) => `<option value="${t.uuid}">${foundry.utils.escapeHTML(t.name)}</option>`).join("");
    const chosen = await foundry.applications.api.DialogV2.prompt({
      classes: DIALOG_CLASSES,
      window: { title: loc("trader.giveTitle") },
      content: `<label class="form-group"><span>${loc("trader.giveTo")}</span><select name="to">${options}</select></label>`,
      ok: { label: loc("trader.give"), callback: (_ev, button) => button.form.elements.to.value },
    }).catch(() => null);
    const recipient = chosen ? targets.find((t) => t.uuid === chosen) : null;
    if (!recipient) return;
    reportResult(await performGive(item, recipient), loc("trader.given", { name: recipient.name }));
  },

  /** Discard a report, after a confirmation. */
  async traderDiscard(_event, target) {
    const item = await reportOf(target);
    if (!item) return;
    const sure = await foundry.applications.api.DialogV2.confirm({
      classes: DIALOG_CLASSES,
      window: { title: loc("trader.discardTitle") },
      content: `<p>${loc("trader.discardBody")}</p>`,
      rejectClose: false,
    }).catch(() => false);
    if (!sure) return;
    reportResult(await performRetire(item), loc("trader.discarded"));
  },

  /** The Trader chip: the character's owner marks it a trader (or not). */
  async traderFlag() {
    await toggleTraderFlag(this.actor);
  },
};

/* global foundry, game, ui, fromUuid */
import { MODULE_ID, LANG, REPORT_TYPE } from "../constants.mjs";
import { demandFor, goodsFor, merchandiseCatalog, merchandiseFor } from "../engine/merchandise.mjs";
import { peeking } from "../../lib/tables.mjs";
import { marketSets } from "../rules.mjs";
import { plainReport, performNotes, performChoose, answerFromMarket } from "../engine/trade-objects.mjs";
import { ownerOf, resolveActorSync } from "../../lib/storage.mjs";
import { REPORT_OUTCOMES, shownOutcome, htmlToNotes, isAwaiting, dmLabel, storedDm, beliefTip } from "../rules/reports.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { partFailed } from "../../lib/rules/part-failed.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

const REPORT_PREFIX = `${LANG}.report`;
const t = makeLoc(REPORT_PREFIX);

/**
 * A belief's good as the report names it: the label stored on the belief when it
 * was written. A belief written before labels were stored has none and reads the
 * catalogue's label (a Judge's own good included) in the lenient scope, else its key.
 */
const beliefGood = (belief) => belief.label || peeking(() => merchandiseFor(belief.category)?.label) || belief.category;

/**
 * The tooltip one belief's figure carries, worded from `beliefTip`. The market's
 * demand is read only for the Judge; a market that no longer resolves says so
 * where the figure would be.
 * @param {object} belief          A plain belief: `{category, dm}`.
 * @param {object} o
 * @param {string} o.outcome       The report's stored outcome.
 * @param {boolean} o.isGM
 * @param {object|null} o.goods    The market's goods record, or null when the market is gone.
 * @param {string} o.day           The day the report was assessed, worded.
 * @param {string} o.assessor      The assessor's name, or empty.
 * @returns {string}
 */
export function beliefTipText(belief, { outcome, isGM, goods, day, assessor }) {
  const truth = isGM ? (goods ? dmLabel(demandFor(goods, belief.category)) : t("tip.noMarket")) : "";
  const { key, data } = beliefTip({ awaiting: isAwaiting(belief), isGM, outcome, truth, day, assessor: assessor || "—" });
  return t(key, data);
}

/** The figure a belief shows a reader: the signed modifier, or the waiting word while the Judge has not answered. */
export const beliefFigure = (belief) => dmLabel(belief.dm) ?? t("awaiting");

/** The outcome's display label, masked for a non-GM. */
export const outcomeLabel = (outcome, isGM) => game.i18n.localize(`${LANG}.report.outcome.${shownOutcome(outcome, isGM)}`);

/** Does this user own the actor the report is stamped to (or is the Judge)? */
export function ownsReport(item, user = game.user) {
  if (user?.isGM) return true;
  const uuid = ownerOf(item)?.uuid;
  const actor = uuid ? resolveActorSync(uuid) : null;
  return Boolean(actor?.testUserPermission(user, "OWNER"));
}

/**
 * The goods a market document holds, or null where it holds none: the market may be the trade house's actor or a document that carries one.
 * @param {unknown} market
 * @returns {unknown}
 */
const marketGoodsOf = (market) => {
  const holder = /** @type {{actor?: unknown, system?: {market?: {goods?: unknown}}} | null} */ (market);
  const held = /** @type {typeof holder} */ (holder?.actor ?? holder);
  return held?.system?.market?.goods ?? null;
};

/**
 * What a part draws from: the shared pass's fields the body reads, and what the catalogue adds once it lands.
 * @typedef {import("../../lib/rules/rules-mixin.mjs").RulesContext & {partNotImported?: string, report: ReturnType<typeof plainReport>, isGM: boolean, beliefs: {index: number, tip: string}[], dayLabel: string, assessorName: string, canChoose: boolean, chooseOptions: {key: string, label: string}[]}} PartContext
 */

/**
 * Sheet for a market report Item: the market, when and by whom, and what the
 * owner believes about each good's demand.
 *
 * Read-mostly: players hold OBSERVER on the trade house, so the sheet is a
 * plain window and nothing on it submits through the document. The owner (or
 * the Judge) saves their notes and chooses the goods a partial assessment left
 * to choose, both through the GM relay; the Judge alone edits the outcome and
 * the believed modifiers, and answers the goods the owner chose (each shows
 * "awaiting" until then). The stored outcome `false` is shown to a non-GM as
 * partial, on every surface.
 */
export default class ReportSheet extends RulesMixin(HandlebarsApplicationMixin(ItemSheetV2)) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-report-sheet"],
    position: { width: 480, height: 560 },
    tag: "div",
    window: { resizable: true },
    actions: { saveNotes: ReportSheet.#onSaveNotes, ...marketSets.catalogue.actions({ chooseGoods: ReportSheet.#onChooseGoods, answerFromMarket: ReportSheet.#onAnswerFromMarket }) },
  };

  static PARTS = {
    header: { template: `modules/${MODULE_ID}/templates/markets/report-header.hbs` },
    body: {
      template: `modules/${MODULE_ID}/templates/markets/report-sheet.hbs`,
      scrollable: [""],
    },
  };

  /**
   * The market's goods the last draw read, which the body's tips and its list of goods to choose are read against.
   * @type {unknown}
   */
  #goods = null;

  /**
   * The header is the report's own record and waits on nothing. The body waits on the catalogue only where it reads it: a Judge's tip on a belief against the market's goods, and the goods still to be chosen.
   * @override
   * @returns {Record<string, import("../../lib/rules/rule-set.mjs").RulePart[]>}
   */
  _ruleParts() {
    const report = plainReport(this.item);
    const market = report.marketUuid ? foundry.utils.fromUuidSync(report.marketUuid, { strict: false }) : null;
    const goods = marketGoodsOf(market);
    const canChoose = ownsReport(this.item) && report.picks > 0;
    return { body: canChoose || (game.user.isGM && goods && report.beliefs.length) ? [marketSets.catalogue] : [] };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const report = plainReport(this.item);
    const isGM = game.user.isGM;
    const market = report.marketUuid ? await fromUuid(report.marketUuid).catch(() => null) : null;
    const canEditNotes = ownsReport(this.item);
    const goods = marketGoodsOf(market);
    // Only two reads need the catalogue's rows: the list of goods still to choose, and the Judge's demand figure for a good that shares another's.
    const canChoose = canEditNotes && report.picks > 0;
    this.#goods = goods;
    const TextEditor = foundry.applications.ux.TextEditor.implementation;

    context.item = this.item;
    context.report = report;
    context.isGM = isGM;
    context.marketLinkHTML = market
      ? await TextEditor.enrichHTML(`@UUID[${report.marketUuid}]{${foundry.utils.escapeHTML(market.name)}}`, { relativeTo: this.item })
      : "";
    context.marketName = market?.name ?? report.marketName;
    context.dayLabel = dateLabel(report.time);
    context.assessorName = resolveActorSync(report.assessorUuid)?.name ?? "";
    context.outcomeLabel = outcomeLabel(report.outcome, isGM);
    context.outcomeChoices = REPORT_OUTCOMES.map((value) => ({
      value,
      label: game.i18n.localize(`${LANG}.report.outcome.${value}`),
      selected: value === report.outcome,
    }));
    context.beliefs = report.beliefs.map((belief, index) => ({
      index,
      category: belief.category,
      label: beliefGood(belief),
      dm: belief.dm,
      pending: isAwaiting(belief),
      dmLabel: dmLabel(belief.dm),
      tip: "",
    }));
    // The Judge's one-click answer: a good awaiting, a market to read, and an outcome whose figures are not the Judge's to type.
    context.canAnswer = isGM && report.outcome !== "false" && Boolean(goods) && context.beliefs.some((b) => b.pending);
    context.canEditNotes = canEditNotes;
    context.picks = report.picks;
    context.canChoose = canChoose;
    context.chooseOptions = [];
    context.notesText = htmlToNotes(report.notes);
    context.notesHTML = await TextEditor.enrichHTML(report.notes, { relativeTo: this.item, secrets: false });
    return context;
  }

  /**
   * The body's figures that read the catalogue, once it has landed: each belief's tip and the goods still to be chosen (every catalogue good the report holds no belief for); a failed load says so.
   * @override
   * @param {string} partId
   * @param {PartContext} context
   * @returns {Promise<PartContext>}
   */
  _prepareRulesPart(partId, context) {
    return Promise.resolve(this.#buildPart(partId, context));
  }

  /**
   * The part's context, built at once: `_prepareRulesPart` answers it as a promise.
   * @param {string} partId
   * @param {PartContext} context
   * @returns {PartContext}
   */
  #buildPart(partId, context) {
    if (partId !== "body") return context;
    if (partFailed(this._ruleParts()[partId], context)) return Object.assign(context, { partNotImported: context.rulesNotImported });
    const { report, isGM } = context;
    for (const belief of context.beliefs) {
      belief.tip = beliefTipText(report.beliefs[belief.index], { outcome: report.outcome, isGM, goods: this.#goods, day: context.dayLabel, assessor: context.assessorName });
    }
    if (context.canChoose) {
      const believed = new Set(report.beliefs.map((b) => b.category));
      context.chooseOptions = (isGM ? merchandiseCatalog() : goodsFor(resolveActorSync(report.assessorUuid)))
        .filter((m) => !believed.has(m.key))
        .map((m) => ({ key: m.key, label: String(m.label) }))
        .sort((a, b) => a.label.localeCompare(b.label));
    }
    return context;
  }

  /**
   * The Judge's edits ride change events on plain controls: the sheet is not a
   * form, so the document's own submit never sees them. They bind the body's own
   * fresh root, so a redraw of another part adds none.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (partId !== "body" || !game.user.isGM) return;
    const outcome = element.querySelector("[data-report-outcome]");
    outcome?.addEventListener("change", () => this.item.update({ "system.outcome": outcome.value }));
    for (const input of element.querySelectorAll("[data-report-dm]")) {
      input.addEventListener("change", () => {
        const beliefs = this.item.system.beliefs.map((b) => ({ category: b.category, dm: b.dm, label: b.label ?? "" }));
        const row = beliefs[Number(input.dataset.index)];
        if (row) row.dm = storedDm(input.value);
        return this.item.update({ "system.beliefs": beliefs });
      });
    }
  }

  /** Learn the goods ticked, through the GM relay; no more than the picks left. */
  static async #onChooseGoods() {
    const chosen = [...this.element.querySelectorAll("[data-report-choose]:checked")].map((input) => input.value);
    const picks = Number(this.item.system.picks) || 0;
    if (!chosen.length) return notifyGuidance("warn", t("error.noneChosen"));
    if (chosen.length > picks) return notifyGuidance("warn", t("error.tooMany", { left: picks }));
    const result = await performChoose(this.item, chosen);
    if (result?.error) notifyGuidance("warn", t(`error.${result.error}`, { left: result.left ?? picks }));
    else if (result?.ok) this.render();
  }

  /** The Judge answers every awaiting good with the market's demand now. */
  static async #onAnswerFromMarket() {
    const result = await answerFromMarket(this.item);
    if (result?.error) notifyGuidance("warn", t(`error.${result.error}`));
    else if (result?.ok) this.render();
  }

  /** Save the owner's notes through the GM relay. */
  static async #onSaveNotes() {
    const text = this.element.querySelector("[data-report-notes]")?.value ?? "";
    const result = await performNotes(this.item, text);
    if (result?.error) notifyGuidance("warn", game.i18n.localize(`${LANG}.report.error.${result.error}`));
    else if (result?.ok) this.render();
  }
}

/** Register the sheet as the default for the market report sub-type. */
export function registerReportSheet() {
  foundry.documents.collections.Items.registerSheet(MODULE_ID, ReportSheet, {
    types: [REPORT_TYPE],
    makeDefault: true,
    label: `${LANG}.report.sheet`,
  });
}

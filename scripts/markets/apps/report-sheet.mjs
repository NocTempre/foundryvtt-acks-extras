/* global foundry, game, ui, fromUuid */
import { MODULE_ID, LANG, REPORT_TYPE } from "../constants.mjs";
import { demandFor, goodsFor, merchandiseCatalog, merchandiseFor } from "../engine/merchandise.mjs";
import { marketSets } from "../rules.mjs";
import { plainReport, performNotes, performChoose, answerFromMarket } from "../engine/trade-objects.mjs";
import { ownerOf } from "../../lib/storage.mjs";
import { resolveActorSync } from "../../lib/storage-read.mjs";
import { PicksMixin, spendPicks } from "../../lib/picks.mjs";
import { REPORT_OUTCOMES, shownOutcome, htmlToNotes, isAwaiting, dmLabel, storedDm, beliefTip } from "../rules/reports.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { DASH } from "../../lib/figure-text.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { sceneOf } from "../../lib/scene-art.mjs";
import { addGoodSocket, beliefRows, chosenText, pressGood, removeBelief } from "./report-goods.mjs";
import { bindSockets, socketView } from "../../lib/document-socket.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

const REPORT_PREFIX = `${LANG}.report`;
const t = makeLoc(REPORT_PREFIX);

/**
 * A belief's good as the report names it: the label stored on the belief when it
 * was written. A belief written before labels were stored has none and reads the
 * catalogue's label (a Judge's own good included), else its key.
 */
const beliefGood = (belief) => belief.label || merchandiseFor(belief.category)?.label || belief.category;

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
 * @typedef {import("../../lib/rules/rules-mixin.mjs").RulesContext & {report: ReturnType<typeof plainReport>, isGM: boolean, beliefs: {index: number, label: string, tip: string}[], dayLabel: string, assessorName: string, canChoose: boolean, chooseOptions: {key: string, label: string, ticked: boolean, shut?: boolean}[], chosenText?: string}} PartContext
 */

/**
 * Sheet for a market report Item: the market, when and by whom, and what the
 * owner believes about each good's demand.
 *
 * Read-mostly: players hold OBSERVER on the trade house, so the sheet is a
 * plain window and nothing on it submits through the document. The owner (or
 * the Judge) saves their notes and chooses the goods a partial assessment left
 * to choose, both through the GM relay; the Judge alone edits the outcome and
 * the believed modifiers, adds a good and takes one off, and answers the goods the owner chose (each shows
 * "awaiting" until then). The stored outcome `false` is shown to a non-GM as
 * partial, on every surface.
 */
export default class ReportSheet extends RulesMixin(PicksMixin(HandlebarsApplicationMixin(ItemSheetV2))) {
  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-markets-report-sheet", "acks-extras-win--prompt", "acks-extras-least--page"],
    // A height core settles while the body still stands as an outline would stay the window's.
    position: { height: /** @type {const} */ ("auto") },
    tag: "div",
    window: { resizable: true },
    actions: { saveNotes: ReportSheet.#onSaveNotes, removeBelief: ReportSheet.#onRemoveBelief, toggleGood: ReportSheet.#onToggleGood, ...marketSets.catalogue.actions({ chooseGoods: ReportSheet.#onChooseGoods, answerFromMarket: ReportSheet.#onAnswerFromMarket }) },
  };

  static PARTS = {
    header: { template: `modules/${MODULE_ID}/templates/lib/window-head.hbs` },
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
   * The goods picked and not yet learned, by key, which a redraw lights again.
   * @type {Set<string>}
   */
  #ticked = new Set();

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
    context.headed = { name: this.item.name, img: this.item.img };
    context.headScene = await sceneOf("market");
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
      label: belief.label,
      dm: belief.dm,
      pending: isAwaiting(belief),
      dmLabel: dmLabel(belief.dm),
      own: belief.own,
      ownLabel: dmLabel(belief.own) ?? DASH,
      tip: "",
    }));
    context.ownShown = isGM || context.beliefs.some((b) => b.own !== null);
    // The Judge's one-click answer: a good awaiting, a market to read, and an outcome whose figures are not the Judge's to type.
    context.canAnswer = isGM && report.outcome !== "false" && Boolean(goods) && context.beliefs.some((b) => b.pending);
    context.canEditNotes = canEditNotes;
    context.picks = report.picks;
    context.canChoose = canChoose;
    context.chooseOptions = [];
    context.addGood = isGM ? socketView({ key: "addGood", legend: t("addGood"), hint: t("addGoodHint"), listed: true }) : null;
    context.notesText = htmlToNotes(report.notes);
    context.notesHTML = await TextEditor.enrichHTML(report.notes, { relativeTo: this.item, secrets: false });
    return context;
  }

  /**
   * The body's figures that read the catalogue, once it has landed: each belief's good and tip and the goods still to be chosen (every catalogue good the report holds no belief for).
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
    const { report, isGM } = context;
    for (const belief of context.beliefs) {
      belief.label = beliefGood(report.beliefs[belief.index]);
      belief.tip = beliefTipText(report.beliefs[belief.index], { outcome: report.outcome, isGM, goods: this.#goods, day: context.dayLabel, assessor: context.assessorName });
    }
    if (context.canChoose) {
      const believed = new Set(report.beliefs.map((b) => b.category));
      context.chooseOptions = (isGM ? merchandiseCatalog() : goodsFor(resolveActorSync(report.assessorUuid)))
        .filter((m) => !believed.has(m.key))
        .map((m) => ({ key: m.key, label: String(m.label), ticked: this.#ticked.has(String(m.key)) }))
        .sort((a, b) => a.label.localeCompare(b.label));
      const lit = context.chooseOptions.filter((good) => good.ticked).length;
      for (const good of context.chooseOptions) good.shut = !good.ticked && lit >= report.picks;
      context.chosenText = chosenText(lit, report.picks);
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
    if (partId !== "body") return;
    if (!game.user.isGM) return;
    bindSockets(element, { addGood: addGoodSocket(this.item) });
    const outcome = element.querySelector("[data-report-outcome]");
    outcome?.addEventListener("change", () => this.item.update({ "system.outcome": outcome.value }));
    for (const input of element.querySelectorAll("[data-report-dm], [data-report-own]")) {
      input.addEventListener("change", () => {
        const beliefs = beliefRows(this.item);
        const row = beliefs[Number(input.dataset.index)];
        if (row) row[input.hasAttribute("data-report-own") ? "own" : "dm"] = storedDm(input.value);
        return this.item.update({ "system.beliefs": beliefs });
      });
    }
  }

  /** The Judge takes a good off the report. */
  static #onRemoveBelief(_event, target) {
    return removeBelief(/** @type {import("./report-goods.mjs").Report} */ (this.item), Number(target.dataset.index));
  }

  /** Light a good to learn, or put it out. */
  static #onToggleGood(_event, target) {
    pressGood({ root: this.element, lit: this.#ticked, pressed: target, picks: Number(this.item.system.picks) || 0 });
  }

  /** Learn the goods lit, through the GM relay; no more than the picks left. */
  static async #onChooseGoods() {
    const chosen = [...this.element.querySelectorAll('[data-action="toggleGood"][aria-pressed="true"]')].map((button) => button.dataset.key);
    const picks = Number(this.item.system.picks) || 0;
    if (!chosen.length) return notifyGuidance("warn", t("error.noneChosen"));
    if (chosen.length > picks) return notifyGuidance("warn", t("error.tooMany", { left: picks }));
    const result = await performChoose(this.item, chosen);
    if (result?.error) notifyGuidance("warn", t(`error.${result.error}`, { left: result.left ?? picks }));
    else if (result?.ok) {
      this.#ticked.clear();
      this.render();
    }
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
    else if (result?.ok) {
      spendPicks(/** @type {HTMLElement} */ (this.element), ["notes"]);
      this.render();
    }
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

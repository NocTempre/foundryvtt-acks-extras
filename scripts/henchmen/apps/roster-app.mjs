/* global game, ui, foundry, Hooks, fromUuid */
/**
 * RosterApp — an employer's merged hireling roster on the lib frame's band:
 * core's henchmen list plus this module's monster-henchman list, under the
 * henchman-limit meter and the wage rule, filtered by bucket, a row per
 * hireling with its effective scores and its controls (loyalty and obedience
 * throws, a calamity, a wound or tampering penalty, transfer, dismissal), the
 * row's record under it when opened, and a drop zone that enrols a character
 * with no hire behind them. The row readings are `rules/service.mjs`.
 */
import { MODULE_ID, FLAG_RECORD, HOOKS } from "../constants.mjs";
import { askOne, pickOne } from "../../lib/ask.mjs";
import HenchmanRecord from "../data/henchman-record.mjs";
import { checkHenchmanLimit, enrollHenchman, sameOwnership, transferOwnership } from "../engine/hire.mjs";
import { assignMonsterEmployer } from "../engine/monster-employer.mjs";
import { dismissHireling } from "../engine/dismiss.mjs";
import { rosterOf } from "../engine/service-tree.mjs";
import { unvaluedPowers } from "../effects.mjs";
import {
  openLoyaltyRoll,
  openObedienceRoll,
  recordCalamity,
  payWagesFor,
  effectiveMoraleFor,
  employerLoyaltyMods,
  addLoyaltyPermanent,
  setPermanentCompensated,
  syncLoyalty,
  wageBill,
} from "../engine/events.mjs";
import { PENALTY_KINDS, penaltyDelta, penaltyReason, blankLoyaltyCite } from "../rules/loyalty.mjs";
import { ROSTER_FILTERS, bucketOf, keepsLoyalty, loyaltyParts, slotOf, filterRows, filterCounts } from "../rules/service.mjs";
import { ledgerRows, eventRows, termsFor, clockFor, clockLine, wageLineKey } from "../service-view.mjs";
import * as adapter from "../acks-adapter.mjs";
import { dateLabel } from "../../lib/world-time.mjs";
import { FRAME_CLASS } from "../../lib/frame.mjs";
import { moveBandIntoHeader } from "../../lib/header-band.mjs";
import { signed, clampPct } from "../../lib/frame-model.mjs";
import { classLevel } from "../../lib/actor-read.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { henchmenSets } from "../rules.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { partFailed } from "../../lib/rules/part-failed.mjs";
import { notifyFault, notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** The lang root of the roster's strings. */
export const ROSTER_LANG_PREFIX = "ACKS-HENCHMEN.roster";
const loc = makeLoc(ROSTER_LANG_PREFIX);

/** How many events an open row lists, newest first. */
const ROW_EVENTS = 8;

/**
 * What a part draws from: the shared pass's fields, and what the wage tables add once they land.
 * @typedef {import("../../lib/rules/rules-mixin.mjs").RulesContext & Record<string, unknown> & {partNotImported?: string}} PartContext
 */

/** The window listing an employer's merged hireling roster. */
export class RosterApp extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  constructor({ employer, ...options } = {}) {
    super(options);
    this.employer = employer;
  }

  /** The hooks the open window listens to, `[hook, id]`. */
  #watch = [];

  /** The wage rule's figures at the last render (`wageLineKey`). */
  #wageLine = "";

  #renderSoon = foundry.utils.debounce(() => {
    if (this.rendered) this.render();
  }, 100);

  /** View state that outlives a render: the bucket filter and the rows whose record is open. */
  #ui = { filter: "all", open: new Set() };

  static DEFAULT_OPTIONS = {
    id: "acks-henchmen-roster-{id}",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", FRAME_CLASS, "roster-app", "acks-extras-roster-app"],
    position: { width: 760, height: "auto" },
    window: { resizable: true },
    actions: {
      filter: RosterApp.#onFilter,
      toggleRow: RosterApp.#onToggleRow,
      openActor: RosterApp.#onOpenActor,
      allCards: RosterApp.#onAllSheets(true),
      allFull: RosterApp.#onAllSheets(false),
      ...henchmenSets.pay.actions({
        loyaltyRoll: RosterApp.#onLoyaltyRoll,
        obedienceRoll: RosterApp.#onObedienceRoll,
        moraleRoll: RosterApp.#onMoraleRoll,
        calamity: RosterApp.#onCalamity,
        penalty: RosterApp.#onPenalty,
        toggleCompensated: RosterApp.#onToggleCompensated,
        payWages: RosterApp.#onPayWages,
        transfer: RosterApp.#onTransfer,
        dismiss: RosterApp.#onDismiss,
      }),
    },
  };

  /**
   * Bulk face-flip for the whole retinue, through the lib subsystem's one
   * sanctioned switch (followerCard.setSheet — the same flag core's Sheet
   * Config writes).
   * Returns a bound handler so both buttons share one implementation.
   */
  static #onAllSheets(useCard) {
    return async function () {
      const setSheet = globalThis.acksExtras.lib.followerCard.setSheet;
      let changed = 0;
      for (const actor of rosterOf(this.employer)) {
        if (await setSheet(actor, useCard)) changed++;
      }
      ui.notifications.info(loc(useCard ? "allCardsDone" : "allFullDone", { count: changed }));
    };
  }

  static PARTS = {
    band: { template: `modules/${MODULE_ID}/templates/lib/frame/band.hbs` },
    body: { template: `modules/${MODULE_ID}/templates/henchmen/roster-app.hbs` },
  };

  /** The band is the employer's own name and drawn at once; the body reads the wage tables (`checkHenchmanLimit`, `employerLoyaltyMods`, `wageBill`, the rows). */
  static RULE_PARTS = {
    body: [henchmenSets.pay],
  };

  get title() {
    return loc("title", { name: this.employer.name });
  }

  /**
   * The rows read the employer's and each hireling's own documents, and the
   * wage rule reads the world's clock, so the window follows all three.
   * @override
   */
  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    const follow = (actor) => {
      if (actor.id === this.employer.id || rosterOf(this.employer).some((a) => a.id === actor.id)) this.#renderSoon();
    };
    const pairs = [
      [HOOKS.ROSTER_CHANGED, ({ employer }) => employer?.id === this.employer.id && this.#renderSoon()],
      ["updateActor", follow],
      ["updateWorldTime", () => wageLineKey(this.employer) !== this.#wageLine && this.#renderSoon()],
    ];
    for (const [hook, fn] of pairs) this.#watch.push([hook, Hooks.on(hook, fn)]);
  }

  /** @override */
  async _onClose(options) {
    for (const [hook, id] of this.#watch) Hooks.off(hook, id);
    this.#watch = [];
    await super._onClose(options);
  }

  /**
   * The band goes into the window header.
   * @override
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesContext} context
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    moveBandIntoHeader(this.element);
  }

  /**
   * The rows' drop zone takes actors: bound on the body's own fresh root, so a redraw of another part leaves it alone and a redraw of the body binds its new zone.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (partId !== "body" || !this.#editable) return;
    new foundry.applications.ux.DragDrop.implementation({
      dropSelector: "[data-roster-drop]",
      callbacks: { drop: this.#onDrop.bind(this) },
    }).bind(element);
  }

  /** Whether this seat may act on the roster: the Judge, or the employer's owner. */
  get #editable() {
    return game.user.isGM || Boolean(this.employer.isOwner);
  }

  /**
   * @override
   * @param {foundry.applications.api.ApplicationV2.RenderOptions} options
   * @returns {Promise<PartContext>}
   */
  async _prepareContext(options) {
    const context = /** @type {PartContext} */ (await super._prepareContext(options));
    const employer = this.employer;
    context.employer = employer;
    context.isGM = game.user.isGM;
    context.editable = this.#editable;
    context.band = {
      glyph: { icon: "fa-solid fa-people-group", title: loc("title", { name: employer.name }) },
      rank: loc("rank"),
      rankTitle: loc("rankTitle"),
      name: employer.name,
      editable: false,
      folded: false,
      chips: [],
      bar: null,
      reading: null,
    };
    return context;
  }

  /**
   * The limit meter, the wage rule and the rows, once the wage tables have landed; a failed load says so.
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
    const employer = this.employer;
    const limit = checkHenchmanLimit(employer);
    const mods = employerLoyaltyMods(employer);
    const unknown = limit.max === null;
    context.limit = {
      ...limit,
      over: !limit.ok,
      unknown,
      pct: unknown ? 0 : limit.max > 0 ? clampPct((limit.count / limit.max) * 100) : limit.count > 0 ? 100 : 0,
      note: unknown
        ? loc("limitNoteUnknown", { count: limit.count })
        : loc("limitNote", { count: limit.count, max: limit.max, cha: signed(mods.chaLoyalty), powers: signed(mods.baseLoyaltyBonus) }),
      hint: limit.why === "import" ? "ACKS-HENCHMEN.roster.limitPage" : limit.why === "charisma" ? "ACKS-HENCHMEN.roster.limitUnknown" : "ACKS-HENCHMEN.roster.limitHint",
    };
    // The limit and loyalty powers held by name with no imported value: both
    // figures above leave them out, and the meter says so.
    const unvalued = [...new Set([...limit.unvalued, ...unvaluedPowers(employer, "baseLoyalty")])];
    context.unvaluedNote = unvalued.length ? loc("unvalued", { powers: unvalued.join(", ") }) : "";

    const bill = wageBill(employer);
    this.#wageLine = wageLineKey(employer);
    context.wages = {
      due: bill.due,
      monthly: bill.monthly,
      anyDue: bill.due > 0,
      note: bill.due > 0 ? loc("wagesDue", { due: bill.due, monthly: bill.monthly }) : loc("wagesMonthly", { monthly: bill.monthly }),
      payTitle: loc("payTitle", { name: employer.name }),
    };

    const all = this.#rows(employer, mods);
    const counts = filterCounts(all);
    context.filters = ROSTER_FILTERS.map((key) => ({ key, label: loc(`filter.${key}`), n: counts[key], on: this.#ui.filter === key }));
    context.rows = filterRows(all, this.#ui.filter);
    context.filtered = all.length > 0 && context.rows.length === 0;
    return context;
  }

  /** Every hireling on the roster as a row, in the Followers tab's order (`rosterOf`). */
  #rows(employer, mods) {
    return rosterOf(employer).map((actor) => this.#row(actor, mods));
  }

  /**
   * One hireling's row: who they are, what they stand at, what they cost, and the record under it.
   * `owned` is this seat's ownership of the hireling (the ledger toggle); `canAct` adds the window's
   * own seat test, since a row's controls write the employer as well as the hireling.
   */
  #row(actor, mods) {
    const owned = Boolean(actor.isOwner);
    const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
    const retainer = adapter.getRetainer(actor);
    const category = retainer.category || "henchman";
    const henchman = keepsLoyalty(category);
    const isMonster = actor.type === ACTOR_TYPE.monster;
    const pending = Boolean(record.special?.pendingCalamity);
    const open = this.#ui.open.has(actor.id);
    const terms = termsFor(actor, record, retainer);
    const clock = clockFor(record);
    const quantity = Number(retainer.quantity) || 1;
    const parts = loyaltyParts(record, mods, adapter.loyaltyBounds(actor.type), retainer.loyalty);

    const tags = [{ label: game.i18n.localize(`ACKS-HENCHMEN.category.${category}`) }];
    if (isMonster) {
      tags.push({ label: loc("monster"), title: loc("monsterTitle") });
      const hd = adapter.getWageLevel(actor);
      if (hd) tags.push({ label: loc("hd", { n: hd }) });
    } else if (classLevel(actor)) {
      tags.push({ label: [actor.system?.details?.class, classLevel(actor)].filter(Boolean).join(" ") });
    }
    if (quantity > 1) tags.push({ label: loc("times", { n: quantity }) });
    const slot = slotOf(record, category);
    if (slot === "noSlot") tags.push({ label: loc("noSlotTag"), ghost: true, title: loc("noSlot") });
    if (terms.signingOwed > 0) tags.push({ label: loc("owedTag"), owed: true, title: loc("owedTitle", { gp: terms.signingOwed }) });

    // A blank score shows nothing and points at the page that prints it.
    const loyalty = henchman
      ? {
          value: parts.total === null ? "" : signed(parts.total),
          title:
            (parts.total === null
              ? blankLoyaltyCite()
              : loc("loyaltyBreakdown", { start: parts.start, permanents: parts.permanents, cha: parts.cha, effects: parts.powers }))
            + (pending ? ` · ${loc("pending")}` : ""),
        }
      : { value: "—", title: loc("noLoyalty") };
    const wage = terms.wageUnset
      ? { value: loc("wageUnset"), unset: true, tone: null, due: false, title: loc("wageUnsetHint") }
      : {
          value: loc("gp", { gp: terms.wage }),
          unset: false,
          tone: clock.behind > 0 ? "neg" : null,
          due: clock.behind > 0,
          title: clock.behind > 0 ? loc("wageDue") : loc("wageMonthly"),
        };

    return {
      id: actor.id,
      uuid: actor.uuid,
      name: actor.name,
      img: actor.img,
      bucket: bucketOf(category),
      henchman,
      isMonster,
      pending,
      open,
      owned,
      canAct: this.#editable && owned,
      tags,
      loyalty,
      morale: { value: signed(effectiveMoraleFor(actor)), title: loc("moraleTitle") },
      wage,
      clock,
      clockLine: clockLine(clock),
      hired: record.hiredTime != null
        ? record.settlementName
          ? loc("hiredAt", { where: record.settlementName, date: dateLabel(record.hiredTime) })
          : loc("hiredOn", { date: dateLabel(record.hiredTime) })
        : "",
      origin: record.origin ? game.i18n.localize(`ACKS-HENCHMEN.origin.${record.origin}`) : "",
      arrears: loc("gp", { gp: terms.arrears }),
      calamities: record.counters?.calamities ?? 0,
      levelsGained: record.counters?.levelsGainedInService ?? 0,
      ledger: open ? ledgerRows(record) : [],
      rolledLine: [
        record.rolled?.classKey,
        record.rolled?.level != null ? `L${record.rolled.level}` : "",
        record.rolled?.template,
        record.rolled?.attributes?.str != null
          ? `${record.rolled.attributes.str}/${record.rolled.attributes.int}/${record.rolled.attributes.wil}/${record.rolled.attributes.dex}/${record.rolled.attributes.con}/${record.rolled.attributes.cha}`
          : "",
      ]
        .filter(Boolean)
        .join(" · "),
      events: open ? eventRows(record, ROW_EVENTS) : [],
    };
  }

  #actor(target) {
    const id = target.closest("[data-actor-id]")?.dataset.actorId;
    return id ? game.actors.get(id) : null;
  }

  static #onFilter(_event, target) {
    this.#ui.filter = ROSTER_FILTERS.includes(target.dataset.filter) ? target.dataset.filter : "all";
    this.render();
  }

  static #onToggleRow(_event, target) {
    const id = target.closest("[data-actor-id]")?.dataset.actorId;
    if (!id) return;
    if (this.#ui.open.has(id)) this.#ui.open.delete(id);
    else this.#ui.open.add(id);
    this.render();
  }

  static #onLoyaltyRoll(_event, target) {
    const actor = this.#actor(target);
    if (actor) openLoyaltyRoll(actor);
  }

  static #onObedienceRoll(_event, target) {
    const actor = this.#actor(target);
    if (actor) openObedienceRoll(actor);
  }

  /** A mercenary's or specialist's throw is the sheet's own morale roll. */
  static #onMoraleRoll(event, target) {
    this.#actor(target)?.rollMorale?.({ event });
  }

  static async #onCalamity(_event, target) {
    const actor = this.#actor(target);
    if (!actor) return;
    const note = await askOne({ title: loc("calamityPrompt"), name: "note", attrs: { placeholder: loc("calamityPlaceholder") } });
    if (note !== null) await recordCalamity(actor, note);
    this.render();
  }

  /**
   * Record a wound or tampering penalty (RR 166). Each kind is sized by the
   * Judge's imported figure (`penaltyDelta`); a kind with none is listed
   * disabled with no figure, and a choice with none records nothing. The entry
   * lands in the loyalty ledger under its reason.
   */
  static async #onPenalty(_event, target) {
    const actor = this.#actor(target);
    if (!actor) return;
    const label = (k) => game.i18n.localize(`ACKS-HENCHMEN.penalty.${k}`);
    const options = PENALTY_KINDS.map((k) => {
      const delta = penaltyDelta(k);
      return delta === null
        ? `<option value="${k}" disabled>${label(k)}</option>`
        : `<option value="${k}">${label(k)} (${delta > 0 ? "+" : ""}${delta})</option>`;
    }).join("");
    const key = await foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("penaltyTitle", { name: actor.name }) },
      content: `<p class="hint">${loc("penaltyHint")}</p><select name="key" data-tooltip-text="${foundry.utils.escapeHTML(loc("penaltyFigureTip", { cite: blankLoyaltyCite() }))}">${options}</select>`,
      ok: { callback: (_e, button) => button.form.elements.key.value },
    });
    const delta = penaltyDelta(key);
    if (delta === null) return;
    await addLoyaltyPermanent(actor, delta, penaltyReason(key), label(key));
    this.render();
  }

  /** Suspend or restore one ledger entry; the engine refuses a seat that does not own the hireling. */
  static async #onToggleCompensated(_event, target) {
    const actor = this.#actor(target);
    if (!actor) return;
    const { track, index, compensated } = target.dataset;
    await setPermanentCompensated(actor, {
      track,
      index: Number(index),
      compensated: compensated !== "true",
    });
    this.render();
  }

  static async #onPayWages() {
    await payWagesFor(this.employer);
    this.render();
  }

  static #onOpenActor(_event, target) {
    this.#actor(target)?.sheet?.render(true);
  }

  /**
   * The characters a hireling may move to: not in service, not this employer, and owned by this
   * seat, since a transfer writes the new employer's roster.
   */
  #transferTargets() {
    return game.actors.filter(
      (a) => a.type === ACTOR_TYPE.character && !adapter.isInService(a) && a.id !== this.employer.id && a.isOwner,
    );
  }

  /** Transfer employment: recalculated from the new employer; it counts as a calamity. */
  static async #onTransfer(_event, target) {
    const actor = this.#actor(target);
    if (!actor) return;
    const candidates = this.#transferTargets();
    if (!candidates.length) return;
    const newId = await pickOne({
      title: loc("transferTitle", { name: actor.name }),
      name: "employerId",
      options: candidates.map((a) => ({ value: a.id, label: a.name })),
    });
    const newEmployer = newId ? game.actors.get(newId) : null;
    if (!newEmployer) return;
    try {
      if (actor.type === ACTOR_TYPE.monster) {
        // Core's roster takes characters only, so a monster moves by its
        // retainer's manager.
        await assignMonsterEmployer(actor, newEmployer);
      } else {
        await adapter.delHenchman(this.employer, actor.id);
        await adapter.addHenchman(newEmployer, actor.id);
      }
    } catch (error) {
      // A failed move stops here: the ownership, loyalty and event writes
      // below describe a move that did not happen.
      console.warn(`${MODULE_ID} | transfer roster ops failed`, error);
      notifyFault("error", loc("transferFailed", { name: actor.name }));
      return;
    }
    // The hireling's owners follow its employer, as a hire grants them. The
    // whole map is written as a replacement, and read back: core answers a
    // write it refuses with its own notice and no throw. If the map did not
    // land, the move stands and the seat is told.
    const owners = transferOwnership(actor.ownership, this.employer, newEmployer);
    if (!sameOwnership(actor.ownership, owners)) {
      try {
        await actor.update({ ownership: foundry.data.operators.ForcedReplacement.create(owners) });
      } catch (error) {
        console.warn(`${MODULE_ID} | transfer ownership write failed`, error);
      }
      if (!sameOwnership(actor.ownership, owners)) notifyFault("warn", loc("transferOwnershipFailed", { name: actor.name }));
    }
    await HenchmanRecord.logEvent(actor, {
      type: "transfer",
      note: loc("transferNote", { from: this.employer.name, to: newEmployer.name }),
    });
    await syncLoyalty(actor); // recalculated from the NEW employer's CHA/effects
    await recordCalamity(actor, loc("transferCalamity"));
    Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer: this.employer });
    Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer: newEmployer });
    this.render();
  }

  static async #onDismiss(_event, target) {
    const actor = this.#actor(target);
    if (!actor) return;
    if (!(await confirmDelete({ title: loc("dismissTitle", { name: actor.name }), text: loc("dismissBody", { name: actor.name }) }))) return;
    await dismissHireling(this.employer, actor);
    this.#ui.open.delete(actor.id);
    this.render();
  }

  /**
   * A character dropped on the roster is enrolled with no hire behind them:
   * one already in service, a monster or the employer themself is refused
   * with a notice, and so is a seat that may not act here.
   */
  async #onDrop(event) {
    if (!this.#editable) return;
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    if (data?.type !== "Actor" || !data.uuid) return;
    const actor = await fromUuid(data.uuid);
    const eligible = actor?.type === ACTOR_TYPE.character && !adapter.isInService(actor) && actor.id !== this.employer.id;
    if (!eligible) {
      notifyGuidance("warn", loc("dropRefused"));
      return;
    }
    await enrollHenchman(this.employer, actor);
    ui.notifications.info(loc("enrolled", { name: actor.name }));
    Hooks.callAll(HOOKS.ROSTER_CHANGED, { employer: this.employer });
    this.render();
  }
}

/** Opens a `RosterApp` for `employer`. */
export function openRosterApp(employer) {
  new RosterApp({ employer }).render(true);
}

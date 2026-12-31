/* global game, foundry, ui, ChatMessage */
import { MODULE_ID } from "./constants.mjs";
import { escape as esc, gmIds, judgesAndOwners, makeLoc } from "../lib/util.mjs";
import * as services from "../lib/services.mjs";
import { transferCoin } from "../lib/money.mjs";
import { PressFocus } from "../lib/press-focus.mjs";
import { importedShareCite } from "../henchmen/rules/wages.mjs";
import { SETTING_FORMATIONS, getFormation, getMemberActor, realMembers } from "./formation-model.mjs";
import { SHARE_KIND, participantsOf, reasonLabel, shareFor } from "./xp-shares.mjs";
import { recoveredFrom } from "./treasure-xp.mjs";
import { ExperienceFields, sourceLines } from "./rewards-foes.mjs";
import { dealXpTotal, readBonuses, shownSection } from "./xp-app.mjs";
import { buildTreasureView, cpText, divisionCard, payTransfers, transfersOf, undividedLines } from "./rewards-view.mjs";
import { passAction, passOf, reasonShown } from "../lib/greyed.mjs";
import { isJudge } from "../lib/throw-dialog.mjs";
import { WatchMixin } from "../lib/watch-mixin.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";
import { classesSets } from "../classes/rules.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { notifyFault, notifyGuidance } from "../lib/notify.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const LANG_PREFIX = "ACKS-FORMATION.rewards";
const loc = makeLoc(LANG_PREFIX);

/** The window's pages, each a part of its own under its tab's id. */
const PAGES = ["experience", "treasure", "shares"];

/** How long typing rests before the preview is drawn again, so a figure is read whole. */
const SETTLE_MS = 150;

/** The window id one party's Rewards window takes; core keeps one element per id. */
export const rewardsWindowId = (formationId) => `acks-formation-rewards-${formationId}`;

/** Where each Divide-disabled code reads its reason from. */
const WHY_KEY = Object.freeze({
  notAuthorized: "ACKS-TREASURE.refuse.notAuthorized",
  noGm: "ACKS-TREASURE.refuse.noGm",
  noShares: `${LANG_PREFIX}.why.noShares`,
  nothing: `${LANG_PREFIX}.why.nothing`,
});

/** A refusal code from the pot, in words. */
const refusalText = (code) => (game.i18n.has(`ACKS-TREASURE.refuse.${code}`) ? game.i18n.localize(`ACKS-TREASURE.refuse.${code}`) : String(code ?? ""));

/** What the experience button says of the characters no player owns: why it is grey, or, `lit` by a henchman's share, what a Judge's right click adds. */
const whyUnowned = (/** @type {boolean} */ lit) => {
  if (!lit) return reasonShown(loc("why.unowned"));
  return isJudge(game.user) ? loc("why.alsoUnowned") : "";
};

/** What a fresh window holds typed: nothing, with the party's own pot chosen. */
const freshDraft = () => ({ potId: undefined, gains: {}, shares: {}, worths: {}, picks: {}, counts: {}, alsoHolds: {} });

/**
 * Open the Rewards window on a party, or front the one already open. The Judge
 * and any seat that owns every member reach it (`dealXp`).
 * @param {object} formation
 * @returns {RewardsApp}
 */
export function openRewards(formation) {
  const app = foundry.applications.instances.get(rewardsWindowId(formation.id)) ?? new RewardsApp({ formationId: formation.id });
  app.render({ force: true });
  return app;
}

/**
 * The Rewards window: a party's experience and its found treasure, divided by
 * shares. Experience is dealt as it always was; treasure is divided from the
 * party's pot through the `treasure-finds` contract, the pot's coin poured by
 * the Judge's client and the rest settled between the members on this seat.
 *
 * What is typed is held on the window and never in the page: every draw
 * replaces the part's HTML, and the focused field is found again by its name.
 */
export default class RewardsApp extends RulesMixin(WatchMixin(HandlebarsApplicationMixin(ApplicationV2))) {
  /** @type {string} */
  #formationId;

  /** What the user has typed or chosen; absent keys are the figures the world gives. */
  #draft = freshDraft();

  /** @type {ExperienceFields} The experience section's fields. */
  #worth;

  /** The key-attribute adjustment each actor takes, read once per actor. */
  #bonuses = new Map();

  /** The press whose render is pending: where keyboard focus returns once the body's HTML is replaced. */
  #press = new PressFocus();

  /** The field focused when the last draw began, `{field, key, start, end}`. */
  #field = null;

  #timer = null;

  /** True while a press is writing, so a second press waits. */
  #busy = false;

  /** What the last division left: the debts still owed and any refusal. */
  #outcome = null;

  /** How long a write to the pot's cards or the party's record settles before the window draws again. */
  static WATCH_SETTLE_MS = SETTLE_MS;

  constructor(options = {}) {
    super({ ...options, id: options.id ?? rewardsWindowId(options.formationId) });
    this.#formationId = options.formationId;
    this.#worth = new ExperienceFields(this.#formationId, () => {
      this.#redraw(0);
    });
  }

  static DEFAULT_OPTIONS = {
    // no-scroll: this window scrolls inside each page PART, not at
    // `.window-content`, so core keeps the scroll position across the draw every
    // typed figure causes; the scroller lives in styles/formation.css.
    classes: ["acks-ui", "acks-extras", "acks-extras-rewards-window", "acks-extras-flush", "acks-extras-panes", "acks-extras-win--sheet", "acks-extras-win--tall"],
    window: { title: `${LANG_PREFIX}.title`, icon: "fa-solid fa-star", resizable: true },
    actions: {
      // The adjustment each member takes is computed from the bands, and a division reads each share from the wage ladder, so neither runs on tables that did not load.
      ...classesSets.experience.actions({ dealExperience: passAction(RewardsApp.#dealExperience) }),
      nameFoe: RewardsApp.#nameFoe,
      removeFoe: RewardsApp.#removeFoe,
      ...henchmenSets.wages.actions({ divideTreasure: RewardsApp.#divideTreasure }),
    },
  };

  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    ...Object.fromEntries(PAGES.map((id) => [id, { template: `modules/${MODULE_ID}/templates/formation/rewards-${id}.hbs`, scrollable: [".acks-extras-rewards-body"] }])),
  };

  static TABS = { primary: { tabs: [{ id: "experience" }, { id: "treasure" }, { id: "shares" }], initial: "experience", labelPrefix: `${LANG_PREFIX}.tab` } };

  get formation() {
    return getFormation(this.#formationId);
  }

  /** The title bar names the window and its party. */
  get title() {
    return game.i18n.format(`${LANG_PREFIX}.windowTitle`, { title: game.i18n.localize(`${LANG_PREFIX}.title`), party: this.formation?.name ?? "" });
  }

  /**
   * Watch what the window shows: the pot's cards and the party's record. A
   * write to either draws it again once.
   * @override
   */
  _watchList() {
    const onSetting = (setting) => setting?.key === `${MODULE_ID}.${SETTING_FORMATIONS}`;
    return [
      ...["createCard", "updateCard", "deleteCard", "updateCards"].map((name) => [name]),
      ["createSetting", onSetting],
      ["updateSetting", onSetting],
      // A Judge connecting or leaving changes whether Divide may move a pot's cards.
      ["userConnected"],
    ];
  }

  /** @override */
  async _onClose(options) {
    clearTimeout(this.#timer);
    await super._onClose(options);
  }

  /**
   * Take every typed figure and chosen holder as it changes, from the root that
   * outlives each draw; note every `[data-action]` press in the capture phase so
   * focus can return to it.
   * @override
   */
  _attachFrameListeners() {
    super._attachFrameListeners();
    const root = this.element;
    root.addEventListener("click", (event) => this.#press.note(event.target, root), { capture: true });
    root.addEventListener("input", (event) => this.#onField(event.target, false));
    root.addEventListener("change", (event) => this.#onField(event.target, true));
  }

  /**
   * Wire the Experience page's sockets.
   * @override
   * @param {string} partId
   * @param {HTMLElement} element
   * @param {object} options
   */
  _attachPartListeners(partId, element, options) {
    super._attachPartListeners(partId, element, options);
    if (partId === "experience") this.#worth.bind(element, this.formation?.foes ?? []);
  }

  /** Draw again once typing rests. */
  #redraw(delay) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (this.rendered) this.render();
    }, delay);
  }

  /**
   * One field changed. A text field is read as it is typed, a select or a
   * checkbox when it is chosen; the draw that follows reads the draft.
   * @param {EventTarget|null} target
   * @param {boolean} committed whether this is a `change` event
   */
  #onField(target, committed) {
    if (target?.nodeType !== 1 || !target.dataset?.field) return;
    const chosen = target.matches("select, input[type='checkbox']");
    const { field, key = "" } = target.dataset;
    const draft = this.#draft;
    const value = target.value;
    if (this.#worth.take(target, committed)) {
      if (!committed) this.#redraw(SETTLE_MS);
      return;
    }
    if (chosen !== committed) return;
    switch (field) {
      case "gain": draft.gains[key] = value; break;
      case "share": draft.shares[key] = value; break;
      case "worth": draft.worths[key] = value; break;
      case "also": draft.alsoHolds[key] = value; break;
      case "pick": draft.picks[key] = value; break;
      case "count":
        if (target.checked) delete draft.counts[key];
        else draft.counts[key] = false;
        break;
      case "pot":
        draft.potId = value;
        this.#outcome = null;
        break;
      default: return;
    }
    this.#redraw(chosen ? 0 : SETTLE_MS);
  }

  /** The member rows of the party: id (the roster row's `actorId`), name, actor and share. */
  #membersOf(formation) {
    return realMembers(formation).map((member) => {
      const actor = getMemberActor(member);
      const info = shareFor(actor, { kind: SHARE_KIND.treasure });
      return {
        id: member.actorId,
        name: actor?.name ?? "",
        actor,
        shareInfo: { ...info, cite: info.from === "imported" ? importedShareCite(SHARE_KIND.treasure) : null },
        reasonText: reasonLabel(info.reason),
      };
    });
  }

  /** The lots the experience from treasure is worked out from. */
  #recovered() {
    return recoveredFrom(services.get("treasure-finds")?.finds?.(game.user), this.#formationId, this.#draft);
  }

  /** The Treasure section as the draft and the world stand. */
  #treasureView(formation) {
    const members = this.#membersOf(formation);
    const pots = services.get("treasure-finds")?.finds?.(game.user) ?? [];
    const view = buildTreasureView({
      formationId: formation.id,
      members,
      pots,
      draft: this.#draft,
      seat: { isGM: game.user.isGM, gmConnected: Boolean(game.users.activeGM) },
      t: (key, data) => game.i18n.format(`${LANG_PREFIX}.${key}`, data ?? {}),
      cites: { share: loc("pageShare"), worth: game.i18n.localize("ACKS-TREASURE.cite.item") },
    });
    return { view, members };
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // The field focused now, found again after the draw replaces it.
    this.#field = this.#focusOf(this.element);
    const formation = this.formation;
    context.formation = formation;
    return context;
  }

  /**
   * A page's figures, once the bands and the wage ladder have settled.
   * @override
   * @param {string} partId
   * @param {{formation?: object}} context
   */
  async _prepareRulesPart(partId, context) {
    const { formation } = context;
    if (!formation || partId === "tabs") return context;
    if (partId === "experience") await this.#experiencePage(formation, context);
    else this.#treasurePages(formation, context);
    return context;
  }

  /**
   * What the foes and the treasure are worth, and what each member gains of it.
   * @param {object} formation
   * @param {Record<string, unknown>} context
   */
  async #experiencePage(formation, context) {
    const actors = participantsOf(formation);
    const unread = actors.filter((actor) => !this.#bonuses.has(actor));
    if (unread.length) for (const [actor, bonus] of await readBonuses(unread)) this.#bonuses.set(actor, bonus);
    const worth = this.#worth.worth(formation, this.#recovered());
    const { total } = worth;
    const xp = shownSection(actors, total, this.#bonuses, this.#draft.gains);
    context.xp = {
      ...this.#worth.context(worth),
      rows: xp.rows,
      excluded: xp.excluded,
      passed: xp.passed,
      canDeal: total > 0 && xp.shared && !this.#busy,
      why: total > 0 && xp.unowned && !this.#busy ? whyUnowned(xp.shared) : "",
    };
  }

  /**
   * The pot's lots and the members' shares, which the Treasure and Shares pages draw.
   * @param {object} formation
   * @param {Record<string, unknown>} context
   */
  #treasurePages(formation, context) {
    const { view } = this.#treasureView(formation);
    const reasonKey = WHY_KEY[view.divide.reason];
    context.treasure = {
      ...view,
      lots: view.lots.map((lot) => ({
        ...lot,
        holder: lot.holder && {
          ...lot.holder,
          isPick: lot.holder.kind === "pick",
          isTaken: lot.holder.kind === "taken",
          isOutside: lot.holder.kind === "outside",
        },
      })),
      members: view.members.map((m) => ({
        ...m,
        owed: m.owedCp == null ? "—" : cpText(m.owedCp),
        holds: cpText(m.holdsCp),
        gets: cpText(m.getsCp),
        net: m.netCp < 0 ? loc("pays", { gp: cpText(-m.netCp) }) : m.netCp > 0 ? loc("receives", { gp: cpText(m.netCp) }) : "—",
      })),
      hasLots: view.lots.length > 0,
      hasSettlements: view.settlements.length > 0,
      hasUndivided: view.undivided.length > 0,
      divideEnabled: view.divide.enabled && !this.#busy,
      divideReason: reasonKey ? game.i18n.localize(reasonKey) : "",
      outcome: this.#outcome,
    };
  }

  /** The focused field inside the window, named so the next draw can find it again; null where focus is elsewhere. */
  #focusOf(root) {
    const active = root?.ownerDocument?.activeElement;
    if (active?.nodeType !== 1 || !root.contains(active) || !active.dataset?.field) return null;
    return { field: active.dataset.field, key: active.dataset.key ?? "", start: active.selectionStart ?? null, end: active.selectionEnd ?? null };
  }

  /**
   * After every hook has run: focus back on the control a press drew again
   * (`press-focus.mjs`), or on the field being typed in.
   * @override
   */
  async _postRender(context, options) {
    await super._postRender(context, options);
    try {
      if (this.#press.restore(this.element)) return;
      const pending = this.#field;
      this.#field = null;
      if (!pending) return;
      const field = [...this.element.querySelectorAll("[data-field]")].find((el) => el.dataset.field === pending.field && (el.dataset.key ?? "") === pending.key);
      if (!field) return;
      field.focus({ preventScroll: true });
      if (pending.start != null && typeof field.setSelectionRange === "function") field.setSelectionRange(pending.start, pending.end);
    } catch (error) {
      console.error(`${MODULE_ID} | ${this.constructor.name}: restoring focus failed`, error);
    }
  }

  /**
   * Deal the total: the same award and card Deal XP made, for a Judge or
   * a seat that owns every member. The roster and each member's adjustment are
   * read again here, so what is dealt is what the world holds at the press; a
   * total below nothing is refused.
   * @this {RewardsApp}
   * @param {Event} event
   */
  static async #dealExperience(event) {
    if (this.#busy) return;
    const formation = this.formation;
    if (!formation) return;
    const actors = participantsOf(formation);
    if (!game.user.isGM && !(actors.length && actors.every((a) => a.isOwner))) return;
    const worth = this.#worth.worth(formation, this.#recovered());
    if (worth.said < 0) {
      notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.xp.totalNegative"));
      return;
    }
    this.#busy = true;
    try {
      this.#bonuses = await readBonuses(actors);
      const dealt = await dealXpTotal(actors, worth.total, this.#bonuses, sourceLines(worth), { gains: this.#draft.gains, ...passOf(event) });
      if (!dealt) return;
      this.#draft.gains = {};
      await this.#worth.dealt(worth);
    } catch (error) {
      console.error(`${MODULE_ID} | dealing experience failed`, error);
      notifyFault("error", loc("failed"));
    } finally {
      this.#busy = false;
      await this.render();
    }
  }

  /** @this {RewardsApp} */
  static async #nameFoe() {
    await this.#worth.addNamed();
  }

  /** @this {RewardsApp} */
  static async #removeFoe(_event, /** @type {HTMLElement} */ target) {
    await this.#worth.remove(target.dataset.key);
  }

  /**
   * Divide the treasure: the pot's cards and coin through the Judge's client,
   * then each settlement paid between the members on this seat, then one card
   * to the members' owners and the Judges. A debt this seat cannot pay is
   * listed, never dropped.
   */
  static async #divideTreasure() {
    if (this.#busy) return;
    const formation = this.formation;
    if (!formation) return;
    const { view, members } = this.#treasureView(formation);
    if (!view.divide.enabled) return;
    this.#busy = true;
    try {
      const byId = new Map(members.map((m) => [m.id, m]));
      let result = null;
      if (view.needsPot) {
        result = await services.get("treasure-finds")?.divide?.(view.pot.id, view.input);
        if (!result?.ok) {
          const text = refusalText(result?.reason ?? "failed");
          this.#outcome = { refusal: text, owed: [] };
          notifyGuidance("warn", text);
          return;
        }
        if (game.user.isGM) {
          for (const claim of result.claims ?? []) {
            if (claim.warn) notifyGuidance("warn", loc("claimWarn", { name: byId.get(claim.memberId)?.name ?? "", lot: view.nameOfLot.get(claim.lotId) ?? "" }));
          }
        }
      }
      const transfers = transfersOf(result ? result.settlements : view.plan.settlements, byId);
      const reason = loc("payReason");
      const { paid, owed } = await payTransfers(transfers, (transfer, { upTo = false } = {}) => transferCoin({
        from: byId.get(transfer.from).actor,
        to: byId.get(transfer.to).actor,
        gp: transfer.gp,
        reason,
        upTo,
        judge: game.user.isGM,
      }));

      const why = (code) => refusalText(code);
      const undivided = undividedLines(result?.undivided ?? view.plan.undivided, { t: loc, names: view.names, nameOfLot: view.nameOfLot, lotHolder: view.lotHolder, whyOf: why }).map((u) => u.text);
      await this.#post({ view, members, result, paid, owed, undivided });
      this.#outcome = {
        refusal: "",
        owed: owed.map((o) => loc("owes", { from: o.fromName, to: o.toName, gp: cpText(o.cp), why: owedWhy(o.why) })),
      };
      // What was divided is spent: the figures typed for it do not carry to the next press.
      this.#draft = { ...freshDraft(), potId: this.#draft.potId };
    } catch (error) {
      console.error(`${MODULE_ID} | dividing treasure failed`, error);
      notifyFault("error", loc("failed"));
    } finally {
      this.#busy = false;
      this.render();
    }
  }

  /** Post the division's card, whispered to the members' owners and the Judges; nothing is posted for a press that moved nothing. */
  async #post({ view, members, result, paid, owed, undivided }) {
    const card = divisionCard({ potName: view.pot?.name ?? "", result, paid, owed, undivided: undivided.filter(Boolean), names: view.names, t: loc });
    if (card.lines.every((line) => !(line.kind !== "undivided"))) return;
    const whisper = [...new Set([...gmIds(), ...members.flatMap((m) => judgesAndOwners(m.actor))])];
    const lines = card.lines.map((line) => `<p class="acks-extras-rewards-card-${esc(line.kind)}">${esc(line.text)}</p>`).join("");
    await ChatMessage.create({ content: `<div class="acks-extras-rewards-card"><strong>${esc(card.title)}</strong>${lines}</div>`, whisper });
  }
}

/** Why a payment was not made, in words. */
function owedWhy(code) {
  const key = `${LANG_PREFIX}.owedWhy.${code}`;
  return game.i18n.has(key) ? game.i18n.localize(key) : game.i18n.localize(`${LANG_PREFIX}.owedWhy.failed`);
}

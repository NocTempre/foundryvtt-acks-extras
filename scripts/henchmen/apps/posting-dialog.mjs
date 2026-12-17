/* global game, ui, foundry */
/**
 * PostingDialog — create a recruitment posting on a location: pick the
 * specification (henchman by level / by class rarity / by proficiency /
 * mercenary / specialist), the hiring employer, and options. Validates the
 * employer level cap (RR 168) before rolling the month's pool. The posting
 * itself is `submitPosting`, which the location sheet's posting board shares.
 */
import { MODULE_ID } from "../constants.mjs";
import { getTable } from "../rules/tables.mjs";
import { henchmenSets, refuseAnswer } from "../rules.mjs";
import { optTable } from "../../lib/tables.mjs";
import { createPosting, PRIVATE_KINDS } from "../engine/recruitment.mjs";
import { maxHenchmanLevel } from "../rules/wages.mjs";
import { henchmanLevels, classBlocked, searchSteps } from "../rules/availability.mjs";
import { POST_OPTIONS_FLAG, tileKey } from "../rules/posting-board.mjs";
import * as adapter from "../acks-adapter.mjs";
import { executeAsGM } from "../../lib/sockets.mjs";
import { actingActors } from "../../lib/acting-actors.mjs";
import { RulesMixin } from "../../lib/rules/rules-mixin.mjs";
import { partFailed } from "../../lib/rules/part-failed.mjs";
import { hasEffectFlag, unvaluedPowers } from "../effects.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/** Refusal codes that name a missing import or an unknown figure and nothing else; the post stops and the dialog says nothing. */
const SILENT_REFUSALS = new Set(["arrivals-missing", "tables-missing", "no-market-class"]);

/** Shows a posting refusal's reason, except one that only names a missing import. */
function refusal(code) {
  if (SILENT_REFUSALS.has(code)) return;
  notifyGuidance("error", game.i18n.localize(`ACKS-HENCHMEN.posting.error.${code}`));
}

/**
 * Whether an employer can search at a location with a mercantile network:
 * `network` is "" (no such power), "counted" (this market is known to them)
 * or "notCounted"; `networkNote` says which, and names a power with no value.
 * @param {Actor} location
 * @param {Actor} actor  the employer
 * @returns {{network: string, networkNote: string}}
 */
export function networkState(location, actor) {
  if (!hasEffectFlag(actor, "marketClass")) return { network: "", networkNote: "" };
  const known = Boolean(globalThis.acksExtras?.markets?.marketKnownTo?.(location, actor));
  const note = [game.i18n.format(`ACKS-HENCHMEN.posting.network${known ? "Counted" : "NotCounted"}`, { name: actor.name })];
  for (const power of unvaluedPowers(actor, "marketClass")) note.push(game.i18n.format("ACKS-HENCHMEN.posting.networkMissing", { power }));
  return { network: known ? "counted" : "notCounted", networkNote: note.join(" ") };
}

/**
 * What the form draws from: the shared pass's fields, and what the recruitment tables add once they land.
 * @typedef {import("../../lib/rules/rules-mixin.mjs").RulesContext & Record<string, unknown> & {partNotImported?: string}} PartContext
 */

/**
 * The form window that creates a recruitment posting on a location. An
 * `initial` option ({kind, level, troopType, specialistType, employerId}; `kind`
 * is a value of the form's kind select) fills the form when it first renders.
 */
export class PostingDialog extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  #initial;
  #initialApplied = false;

  constructor({ location, initial = null, ...options } = {}) {
    super(options);
    this.location = location;
    this.#initial = initial;
  }

  static DEFAULT_OPTIONS = {
    id: "acks-henchmen-posting-{id}",
    tag: "form",
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "posting-dialog"],
    position: { width: 480 },
    window: { resizable: true, contentClasses: ["standard-form"] },
    form: { handler: PostingDialog.#onSubmit, closeOnSubmit: true },
  };

  static PARTS = {
    form: { template: `modules/${MODULE_ID}/templates/henchmen/posting-dialog.hbs` },
  };

  /** The form lists the class tiers, the level range and the search steps: nothing of it draws before they land. */
  static RULE_PARTS = {
    form: [henchmenSets.recruit],
  };

  get title() {
    return game.i18n.format("ACKS-HENCHMEN.posting.createTitle", { name: this.location.name });
  }

  /**
   * The form, built once the class tiers and the search steps (`searchSteps`, from the qualification mods) have landed, or the line that says they did not load.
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
    if (partFailed(this._ruleParts()[partId], context)) return Object.assign(context, { partNotImported: context.rulesNotImported });
    // Feeds the template's criteria hint, which a Judge's directed submit
    // (a placement) has no use for. Reads the role for that act, never for
    // permission.
    context.isGM = game.user.isGM;
    // A seat posts as any actor it may act as (`actingActors`).
    context.employers = actingActors().map((a) => ({
      id: a.id,
      name: a.name,
      level: adapter.getLevel(a),
      ...networkState(this.location, a),
    }));
    context.levels = henchmanLevels().map((l) => ({ level: l }));
    // The steps a directed search applies are the imported ones, named where
    // the choice is made; a step the import lacks leaves the page reference alone.
    const steps = searchSteps();
    const hint = (step, key, cite) => (step == null ? game.i18n.localize(cite) : game.i18n.format(key, { steps: step }));
    context.levelHint = hint(steps.perLevel, "ACKS-HENCHMEN.posting.classLevelHint", "ACKS-HENCHMEN.posting.classLevelHintCite");
    context.commissionHint = hint(steps.eased, "ACKS-HENCHMEN.posting.commissionedHint", "ACKS-HENCHMEN.posting.commissionedHintCite");
    context.mercTypes = (optTable("availability", "mercenaryAvailability")?.rows ?? []).map((r) => ({
      id: r.type,
      label: game.i18n.localize(`ACKS-HENCHMEN.troop.${r.type}`),
    }));
    context.specialistTypes = (optTable("availability", "specialistAvailability")?.rows ?? []).map((r) => ({
      id: r.type,
      label: game.i18n.localize(`ACKS-HENCHMEN.specialist.${r.type}`),
    }));
    const variant = this.location.system.market?.classRarityTableId || "default";
    const variants = optTable("rarity", "classRarityTables")?.variants ?? {};
    const tiers = (variants[variant] ?? variants.default)?.tiers ?? {};
    // A class this market never offers is listed, disabled, saying so: the
    // reason a search cannot ask for it stands where the choice is made.
    const blocked = [...(this.location.system.market?.blockedClasses ?? [])];
    context.classes = Object.entries(tiers).flatMap(([tier, list]) =>
      list.map((c) => {
        const label = `${c} (${game.i18n.localize(`ACKS-HENCHMEN.rarity.${tier}`)})`;
        return classBlocked(blocked, c)
          ? { id: c, blocked: true, label: game.i18n.format("ACKS-HENCHMEN.posting.classBlocked", { class: label }) }
          : { id: c, label };
      }),
    );
    return context;
  }

  /** Fills the form from `initial`, once: a select takes a value only when it has that option. */
  #applyInitial() {
    if (this.#initialApplied || !this.#initial || !this.element.querySelector("select[name='kind']")) return;
    this.#initialApplied = true;
    const { kind, level, troopType, specialistType, employerId } = this.#initial;
    const set = (name, value) => {
      const select = this.element.querySelector(`select[name="${name}"]`);
      if (select && value != null && [...select.options].some((o) => o.value === String(value))) select.value = String(value);
    };
    set("kind", kind);
    set("level", level);
    set("troopType", troopType);
    set("specialistType", specialistType);
    set("employerId", employerId);
  }

  /**
   * Show only the fields relevant to the selected posting kind and employer; the form is the one part, so its controls are fresh on every draw.
   * @override
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesContext} context
   * @param {import("../../lib/rules/rules-mixin.mjs").RulesRenderOptions} options
   */
  async _onRender(context, options) {
    await super._onRender(context, options);
    this.#applyInitial();
    const sync = () => {
      const kind = this.element.querySelector("[data-posting-kind]")?.value;
      this.element.querySelectorAll("[data-kind-field]").forEach((el) => {
        const kinds = el.dataset.kindField.split(" ");
        el.style.display = kinds.includes(kind) ? "" : "none";
      });
    };
    // The network choice is offered to a holder only, ticked where it counts.
    const syncNetwork = () => {
      const option = this.element.querySelector('[name="employerId"]')?.selectedOptions?.[0];
      const state = option?.dataset.network ?? "";
      const field = this.element.querySelector("[data-network-field]");
      const note = this.element.querySelector("p[data-network-status]");
      const box = this.element.querySelector('[name="network"]');
      if (field) field.style.display = state ? "" : "none";
      if (note) {
        note.style.display = state ? "" : "none";
        note.textContent = option?.dataset.networkNote ?? "";
      }
      if (box) box.checked = state === "counted";
    };
    this.element.querySelector("[data-posting-kind]")?.addEventListener("change", sync);
    this.element.querySelector('[name="employerId"]')?.addEventListener("change", syncNetwork);
    sync();
    syncNetwork();
  }

  static async #onSubmit(_event, _form, formData) {
    const data = foundry.utils.expandObject(formData.object);
    const spec = await submitPosting(this.location, { ...data, employer: game.actors.get(data.employerId) ?? null });
    const key = tileKey(spec);
    if (!key) return;
    // A kind the board has a tile for remembers its options, so a press of that
    // tile posts as this one did.
    const remembered = {
      playersSeeDetails: data.playersSeeDetails !== false,
      network: data.network === true,
      presentedLevel: data.presentedLevel === "" || data.presentedLevel == null ? null : Number(data.presentedLevel),
      domainRuler: Boolean(data.domainRuler),
    };
    await game.user.setFlag(MODULE_ID, POST_OPTIONS_FLAG, { [key]: remembered });
  }
}

/**
 * Posts a recruitment notice on `location` for `employer`: builds the
 * specification from the dialog's kind and fields, refuses a missing level or
 * criterion and an employer over the level cap (RR 168), then creates the
 * posting here when this seat can write the location and through the GM relay
 * otherwise, and says what happened. The dialog's submit and the posting
 * board's tiles both take this path.
 * @param {Actor} location
 * @param {object} form
 * @param {string} form.kind  the dialog's kind value; `henchmanGeneral` is the whole henchman market
 * @param {number|string|null} [form.level]
 * @param {string} [form.classKey]
 * @param {string} [form.proficiencyName]
 * @param {number|string} [form.proficiencyRanks]
 * @param {boolean} [form.commissioned]
 * @param {string} [form.troopType]
 * @param {string} [form.specialistType]
 * @param {Actor|null} [form.employer]
 * @param {boolean} [form.playersSeeDetails]  false only when explicitly false
 * @param {boolean} [form.network]  true only when explicitly true
 * @param {number|string|null} [form.presentedLevel]
 * @param {boolean} [form.domainRuler]
 * @returns {Promise<object|null>} the posted specification, or null when nothing was posted
 */
export const submitPosting = henchmenSets.recruit.command(async (
  location,
  { kind: formKind, level, classKey, proficiencyName, proficiencyRanks, commissioned, troopType, specialistType, employer = null, playersSeeDetails, network, presentedLevel, domainRuler },
) => {
  let kind = formKind;
  const spec = {};

  if (kind === "henchmanGeneral") {
    // the player-facing option: one post covers the whole henchman market
    kind = "henchman";
    spec.general = true;
  } else if (kind === "henchman") {
    // The level sets the price, so the select's blank ("any level", which
    // only the by-class search offers) is refused here rather than read as 0.
    if (level === "" || level == null) {
      notifyGuidance("error", game.i18n.localize("ACKS-HENCHMEN.posting.error.level-required"));
      return null;
    }
    spec.level = Number(level) || 0;
  }
  spec.kind = kind;
  if (kind === "henchmanByClass") {
    spec.classKey = classKey ?? "";
    // level blank = "by class" (any level); set = "by class and level"
    const byLevel = level === "" || level == null ? null : Number(level);
    if (byLevel != null && byLevel >= 1) spec.level = byLevel;
    spec.commissioned = Boolean(commissioned);
  }
  if (kind === "henchmanByClassProficiency") {
    spec.classKey = classKey ?? "";
    spec.proficiencyName = proficiencyName ?? "";
    spec.proficiencyRanks = Number(proficiencyRanks) || 1;
    spec.commissioned = Boolean(commissioned);
  }
  if (kind === "henchmanByProficiency") {
    spec.proficiencyName = proficiencyName ?? "";
    spec.proficiencyRanks = Number(proficiencyRanks) || 1;
    spec.commissioned = Boolean(commissioned);
  }
  if (kind === "mercenary") spec.troopType = troopType;
  if (kind === "specialist") spec.specialistType = specialistType;

  // A player's post names what they want (the paid menu): general
  // henchmen, one level of them, a mercenary/specialist type, or a directed
  // target. The role read is the act (a Judge's directed submit places a
  // named NPC, so it needs no criteria), not a permission.
  if (!game.user.isGM) {
    if ((kind === "henchmanByClass" || kind === "henchmanByClassProficiency") && !spec.classKey) {
      notifyGuidance("error", game.i18n.localize("ACKS-HENCHMEN.posting.error.criteria-required"));
      return null;
    }
    if ((kind === "henchmanByProficiency" || kind === "henchmanByClassProficiency") && !spec.proficiencyName.trim()) {
      notifyGuidance("error", game.i18n.localize("ACKS-HENCHMEN.posting.error.criteria-required"));
      return null;
    }
  }

  // RR 168: candidates judge the employer by the PRESENTED level (a lie,
  // if it differs), not the true one; a later discovery costs loyalty.
  const presented = presentedLevel !== "" && presentedLevel != null ? Number(presentedLevel) : null;
  if (presented != null) spec.presentedLevel = presented;

  // Employer level cap (RR 168) for leveled henchman searches — judged
  // against the level the candidates BELIEVE the employer to be. A cap the
  // world has not imported refuses nothing.
  if (employer && (kind === "henchman" || kind === "henchmanByClass") && (spec.level ?? 0) > 0) {
    const believedLevel = presented ?? adapter.getLevel(employer);
    const cap = maxHenchmanLevel(believedLevel, Boolean(domainRuler));
    if (cap !== null && spec.level > cap) {
      notifyGuidance("error",
        game.i18n.format("ACKS-HENCHMEN.posting.levelCapError", {
          employer: employer.name,
          level: spec.level,
          cap,
        }),
      );
      return null;
    }
  }

  // LOCAL-FIRST: a seat that can write the location posts directly, so no GM
  // client is required. Seats without write fall back to the GM socket relay.
  // The level-only kind is the module's own search, not a listed type: any
  // seat's post of it goes through and says so once, relayed or local.
  const levelOnly = kind === "henchman" && !spec.general && spec.level != null;
  const canLocal = location.isOwner;
  if (!canLocal) {
    const relayed = await executeAsGM("createPosting", {
      locationUuid: location.uuid,
      spec,
      employerUuid: employer?.uuid ?? "",
      playersSeeDetails: playersSeeDetails !== false,
      network: network === true,
    });
    // No answer means no GM took the request, and the relay has said why where
    // it could: the post is not reported as submitted.
    if (!relayed) return null;
    if (relayed.error) {
      refusal(relayed.error);
      return null;
    }
    if (levelOnly) ui.notifications.info(game.i18n.localize("ACKS-HENCHMEN.posting.levelOnlyNotice"));
    ui.notifications.info(game.i18n.localize("ACKS-HENCHMEN.posting.submitted"));
    return spec;
  }

  // A GM seat sends no requestUserId: a Judge's directed submit is a
  // placement (`gmAdd`), which skips the fee and the search.
  const result = await createPosting(location, spec, employer, {
    playersSeeDetails: playersSeeDetails !== false,
    requestUserId: game.user.isGM ? null : game.user.id,
    network: network === true,
  });
  if (result.error) {
    refusal(result.error);
    return null;
  }
  if (levelOnly) {
    ui.notifications.info(game.i18n.localize("ACKS-HENCHMEN.posting.levelOnlyNotice"));
  }
  if (result.gmPlaced) {
    ui.notifications.info(game.i18n.format("ACKS-HENCHMEN.posting.gmPlaced", { name: result.placedName ?? "?" }));
    return spec;
  }
  if (result.replaced != null && PRIVATE_KINDS.includes(spec.kind)) {
    // Directed search: say what the replacement actually did — a success
    // with no valid targets left silently "finding no one" reads as broken.
    ui.notifications.info(
      result.replaced > 0
        ? game.i18n.format("ACKS-HENCHMEN.posting.replaced", { n: result.replaced, total: result.posting.totalAvailable, fee: result.fee.gp })
        : game.i18n.format("ACKS-HENCHMEN.posting.replacedNone", { total: result.posting.totalAvailable, fee: result.fee.gp }),
    );
    return spec;
  }
  ui.notifications.info(
    game.i18n.format("ACKS-HENCHMEN.posting.created", {
      total: result.posting.totalAvailable,
      fee: result.fee.gp,
    }),
  );
  return spec;
}, { refuse: refuseAnswer });

/**
 * Opens a `PostingDialog` for `location`, filled from `initial` when given.
 * @param {Actor} location
 * @param {object} [initial]  see `PostingDialog`
 */
export function openPostingDialog(location, initial = null) {
  new PostingDialog({ location, initial }).render(true);
}

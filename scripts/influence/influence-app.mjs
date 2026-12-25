/* global foundry, game, ChatMessage, CONST, Roll, fromUuid, ui, Hooks */
import { executeAsGM, senderOwns } from "../lib/sockets.mjs";
import { scaleOf } from "../lib/scale.mjs";
import { postInChatMode, postToJudges, postSecretThrow } from "../lib/roll-audience.mjs";
import {
  INFLUENCE_ATTITUDE_LABELS,
  BRIBE_CRIME_PAGE,
  INFLUENCE_BAND_LABELS,
  INFLUENCE_DOC,
  ATTITUDE_TYPE,
  INFLUENCE_FRIEND_INDEX,
  INFLUENCE_MODIFIERS,
  INFLUENCE_NEUTRAL_INDEX,
  INFLUENCE_RESULTS,
  TONE_PAGES,
  ATTEMPT_PAGE,
  bribeTierCost,
  influenceTimeLadder,
  INFLUENCE_TONE,
  INFLUENCE_TONE_CHOICES,
  MODULE_ID,
  EXTERNAL_MODES,
  ROLL_FAMILY,
  externalRows,
} from "./constants.mjs";
import {
  autoKeysByTone,
  bewitchMark,
  bribeCrimeMark,
  computeDefaults,
  effectRowsForPage,
  exclusivePeers,
  getActorHD,
  getActsAsPowers,
  getEffectReactionMods,
  getProficiencies,
  itemsWithProficiencyRows,
  monthlyWageForHD,
  offeredEffectRows,
  openingTarget,
  resolveHeldRows,
  resolveParties,
} from "./actor-data.mjs";
import { collectModifiers } from "./modifier-hook.mjs";
import { getAbilityReactionMods, itemsWithReactionEffects } from "./ability-effects.mjs";
import { getRecordReactionMods, keptRecordRows, liveRecordIds, moraleWorkingLine, partOfRow } from "./record-effects.mjs";
import { henchmanWageCite } from "../henchmen/rules/wages.mjs";
import { influenceSets } from "./rules.mjs";
import { RulesMixin } from "../lib/rules/rules-mixin.mjs";
import { hatredNotes, kindOf, optionalRuleEnabled, parseKindList, relationFor } from "./racial.mjs";
import { attitudeFigure, modeRows, printedBands, printedResultText, toneBands, toneRows } from "./printed.mjs";
import { clampedAt, reactionReached } from "./reaction-result.mjs";
import { bracketRow, optOrigin, peeking, readMark, readsSince } from "../lib/tables.mjs";
import { hasScope, scopeApplies } from "../lib/vocab.mjs";
import { abilityMod, actorAlignment, racesReady } from "../lib/actor-read.mjs";
import { MORALE_ROLL_KEY } from "../lib/constants.mjs";
import { signed } from "../lib/frame-model.mjs";
import { hireOffer } from "./friendly-hire.mjs";
import { timeOffer } from "./attempt-time.mjs";
import { sinkCoin, spendableGp, transferCoin } from "../lib/money.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

// scopeApplies is lib's gating authority; every effect modifier — including
// this module's own Active Effect convention — passes through it, so there is
// exactly ONE implementation, imported statically above. vocab.mjs is
// Foundry-free, so the import carries no load-order risk.

const ATTITUDE_COUNT = INFLUENCE_RESULTS.length; // one ladder rung per result
// Modifier keys whose value depends on the (possibly hidden) target's stats.
const TARGET_AUTO_SOURCES = new Set(["targetWill", "alignment", "levelGap", "age"]);
const TARGET_KEYS = new Set(["targetMorale", "bribeFee"]);

/** A row's wording with the figure it is worth beside it, always signed. */
const withFigure = (label, figure) => game.i18n.format("ACKS-INFLUENCE.mod.withFigure", { label, figure: signed(figure) });

/** A counted row's wording with the figure each count is worth. */
const withFigureEach = (label, figure) => game.i18n.format("ACKS-INFLUENCE.mod.withFigureEach", { label, figure: signed(figure) });

/**
 * Resolves the three kinds of ACKS II influence rolls (Diplomacy, Intimidation,
 * Seduction). Builds the tone-specific set of modifiers, auto-populates values
 * from the actor and targeted token, rolls 2d6 + modifiers against the reaction
 * table, and either establishes an initial reaction or shifts a current attitude.
 */
export default class InfluenceApp extends RulesMixin(HandlebarsApplicationMixin(ApplicationV2)) {
  /** The roller's set (`influence/rules.mjs`), prefetched at each render. */
  static RULE_SETS = [influenceSets.roller];

  #actor = null;
  #targetActor = null;
  #system = null;
  /** Current per-tone modifier values (may be user-overridden). */
  #modifiers = null;
  /** Detected per-tone default values, used by "reset to defaults". */
  #defaults = null;
  #autoKeys = autoKeysByTone();
  /** Actor-specific modifier config: static groups + an effect-granted group. */
  #modConfig = null;
  /** The stored-attitude Item for the current influencer→target, if any. */
  #attitudeItem = null;
  /**
   * The in-flight create of a stored-attitude Item, with the influencer and
   * target it is for: a save for the same pair that starts while one is pending
   * awaits it and updates the result, so one pair never gets two Items.
   */
  #attitudeCreate = null;
  /** Forces the hidden (GM-whisper) posting path when a GM resolves a player's roll. */
  #forceHidden = false;
  /**
   * Externally injected modifiers: `api.open(actor, {modifiers: [{label, value}]})`
   * plus whatever `HOOKS.INFLUENCE_MODIFIERS` listeners added for the current
   * target (module.mjs merges both into one array at open, and
   * `#refreshModifierRows` rebuilds it when the target changes). Read-only
   * here — see the render-context note in _prepareContext.
   */
  #externalModifiers = [];
  /** The rows the caller passed in (or its function for them), which survive a change of target; the listeners' rows do not. */
  #callerModifiers = [];
  /** The `targetToken` listener id while the window is open, else null. */
  #targetHook = null;

  /** Whether the dialog moves with the user's targeting: true unless a caller named its target. */
  #followsTarget = true;
  /** External mode (hiring / loyalty page hosted for consumer modules). */
  #modeId = "";
  #mode = null;
  /** Caller-supplied auto values and select options for the external mode. */
  #ctx = {};
  /** Items an external page's proficiency boxes draw (`resolveHeldRows`). */
  #heldItems = new Set();
  /** Opaque correlation payload echoed back in the rollComplete hook. */
  #extContext = null;
  /** Sum of relationship + tone modifiers (before the GM adjustment bucket). */
  #subtotal = 0;
  /** Effective modifier applied to the roll (#subtotal + GM adjustment). */
  #finalModifier = 0;
  /** DragDrop instances for the declared configs; _onRender only re-binds them. */
  #dragDrop;

  constructor(options = {}) {
    super(options);

    this.#actor = options.actor ?? null;
    // The two sides stay distinct: a self-targeted token never fills the target.
    this.#targetActor = openingTarget(this.#actor, options.targetActor);
    // Other features (e.g. the henchmen feature: per-settlement slander
    // penalties) can inject flat modifiers; they apply to every tone and show on the card.
    this.#externalModifiers = externalRows(options.modifiers);
    this.#callerModifiers = options.callerModifiers ?? options.modifiers ?? [];
    this.#followsTarget = options.followTarget ?? !options.targetActor;

    // External mode: a consumer-module page (hiring / loyalty) replaces the
    // three core tones; tone selector and attitude tracker hide.
    this.#modeId = options.mode ?? "";
    this.#mode = EXTERNAL_MODES[this.#modeId] ?? null;
    this.#ctx = options.ctx ?? {};
    this.#extContext = options.context ?? null;

    // A page opens before its tables are in hand; the first render detects again once they are.
    peeking(() => {
      this.#detect();
    });

    // External modes: rebuild the auto-key map from the mode's own groups so
    // ctx-derived fields get the wand badge and override-highlight exactly
    // like the core tones' detected values.
    if (this.#mode) {
      const keys = new Set();
      for (const group of this.#mode.groups) for (const mod of group.mods) if (mod.auto) keys.add(mod.key);
      this.#autoKeys = Object.fromEntries(Object.values(INFLUENCE_TONE).map((tone) => [tone, keys]));
    }

    this.#system = {
      tone: INFLUENCE_TONE.DIPLOMACY,
      // attempt 0 = initial reaction (sets attitude, 0 time); 1+ = influence attempts.
      attempt: 0,
      currentAttitude: 2, // Neutral
      cowed: false, // true where fear holds the attitude past Neutral (JJ 86)
      gmAdjustment: 0, // generic GM catch-all bucket
      // Two actors rolling against each other rather than one actor against a
      // situation. Off by default: the ordinary reaction roll is the rule.
      opposed: false,
      // What a hand moved the target's own modifier by in an opposed roll.
      opposedAdjustment: 0,
      bribeFeeOverridden: false, // true once the GM edits the bribe fee by hand
      // The influencer's name when this roll left an uncovered bribe off, else null.
      bribeUnpaid: null,
      // Detected target race/kind tokens (comma list); editable like other autos.
      targetKind: this.#autoTargetKind(),
      targetKindOverridden: false,
    };

    // One DragDrop per declared config, built once here so drop wiring is
    // configuration, not per-render DOM work.
    this.#dragDrop = (this.options.dragDrop ?? []).map(
      (config) =>
        new foundry.applications.ux.DragDrop.implementation({
          ...config,
          callbacks: {
            dragover: (ev) => ev.currentTarget.classList.add("drop-hover"),
            dragleave: (ev) => ev.currentTarget.classList.remove("drop-hover"),
            drop: (ev) => this.#onDropActor(ev, ev.currentTarget.dataset.side),
          },
        }),
    );

    peeking(() => {
      this.#loadAttitude();
      this.#recalculate();
    });
  }

  static DEFAULT_OPTIONS = {
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-influence-dialog", "acks-extras-win--form"],
    sheetConfig: false,
    window: { resizable: true, title: "ACKS-INFLUENCE.app.title" },
    position: { height: "auto" },
    tag: "form",
    form: {
      submitOnChange: true,
      closeOnSubmit: false,
      handler: InfluenceApp.#onChangeForm,
    },
    actions: {
      roll: InfluenceApp.#onRoll,
      setAttitude: InfluenceApp.#onSetAttitude,
      resetDefaults: InfluenceApp.#onResetDefaults,
    },
    // Actors/tokens dropped on either party panel become that side's actor.
    dragDrop: [{ dropSelector: ".influence-party[data-side]" }],
    actor: null,
  };

  static PARTS = {
    app: { template: `modules/${MODULE_ID}/templates/influence/influence.hbs` },
  };

  /** @override */
  get title() {
    const base = game.i18n.localize(this.#mode ? this.#mode.label : "ACKS-INFLUENCE.app.title");
    const who = this.#actor ?? this.#loneSubject();
    return who ? `${who.name}: ${base}` : base;
  }

  /**
   * The creature a page is about when nobody stands opposite it: a morale
   * check opened from the creature's own sheet has a subject and no roller.
   * Null on every page that has a roller, or whose subject is the roller.
   */
  #loneSubject() {
    return !this.#actor && this.#mode?.subject === "target" ? this.#targetActor : null;
  }

  /* -------------------------------------------- */
  /*  Target kind (race/species typing)           */
  /* -------------------------------------------- */

  /** The detected target kind as a display string ("goblin, beastman, monster"). */
  #autoTargetKind() {
    return [...kindOf(this.#targetActor).categories].join(", ");
  }

  /**
   * The target's kind tokens for `vs`-gating and race relations: the GM's
   * override when edited, else the auto-detected categories.
   * @returns {Set<string>}
   */
  #targetCategories() {
    if (this.#system?.targetKindOverridden) return new Set(parseKindList(this.#system.targetKind));
    return kindOf(this.#targetActor).categories;
  }

  /** Kind objects for the relations lookup (override-aware on the target side). */
  #relation() {
    const target = this.#system?.targetKindOverridden
      ? { race: "", categories: this.#targetCategories() }
      : kindOf(this.#targetActor);
    return relationFor(kindOf(this.#actor), target);
  }

  /* -------------------------------------------- */
  /*  Modifier configuration                      */
  /* -------------------------------------------- */

  /**
   * The per-tone modifier config for the current actor: the static screen layout
   * plus a "Proficiencies & Powers" group synthesised from the actor's active
   * effects (see getEffectReactionMods). Effect-granted modifiers render as
   * checkboxes — default on when non-situational, off when the GM must confirm.
   */
  #buildModConfig() {
    // The spell records' rows, per page: a record's figure is settled against
    // the tone and the target, so each tone gets its own (see record-effects).
    const recordRows = (tone, rollKey = null) =>
      getRecordReactionMods(this.#effectSubject(), {
        tone,
        rollKey,
        kinds: this.#targetCategories(),
        alignment: actorAlignment(this.#targetActor),
        optionalRules: this.#optionalRules(),
      });
    // WHOSE effects feed this page: usually the roller, but a morale or
    // obedience check is the creature's own. See docs/influence/DECISIONS.md,
    // "A page reads its subject's own effects, not the roller's".
    const subject = this.#effectSubject();
    // Two sources, one shape: Active Effects claim their item first, then a
    // name-matched proficiency claims what a static row on this page already
    // offers — always checked against `this.#actor`, since the static rows
    // are the roller's own even on a page whose effects are the subject's.
    // The opener's offered rows are the roller's, and count as Active Effects
    // of the roller's items, so only a read of the roller's items yields to them.
    const family = this.#mode?.family ?? ROLL_FAMILY.REACTION;
    const offered = this.#mode ? offeredEffectRows(this.#ctx.offeredModifiers, family) : [];
    const offeredItems = new Set(offered.map((m) => m.itemId).filter(Boolean));
    const aeMods = getEffectReactionMods(subject);
    const aeClaimed = itemsWithReactionEffects(subject);
    if (subject === this.#actor) for (const id of offeredItems) aeClaimed.add(id);
    const effectMods = [...aeMods, ...offered, ...getAbilityReactionMods(subject, aeClaimed)];
    const targetAlign = actorAlignment(this.#targetActor);
    const targetCats = this.#targetCategories();
    const config = {};

    /**
     * Rename a proficiency box after the power standing in for it, while the
     * character lacks the proficiency itself. See docs/influence/DECISIONS.md,
     * "A stand-in power is claimed by the box it fills, and named once". The
     * frozen table is copied, never written to.
     */
    const actsAs = getActsAsPowers(this.#actor);
    const ownProfs = getProficiencies(this.#actor);
    const nameAfterPower = (mod) => {
      const key = mod.auto?.startsWith("prof:") ? mod.auto.slice(5) : null;
      if (!key || !actsAs[key] || ownProfs[key]) return mod;
      return { ...mod, label: actsAs[key].label, actsAs: true };
    };

    // Campaign race-relations row (asymmetric registry / world setting) —
    // applies to every tone and both external modes (RAW Inhumanity wording
    // covers reactions, loyalty, and morale alike).
    const relation = this.#relation();
    const relationGroup = relation
      ? {
          group: "ACKS-INFLUENCE.group.racial",
          mods: [
            {
              key: "raceRelation",
              type: "signed",
              label: relation.label || "ACKS-INFLUENCE.mod.raceRelation",
              default: relation.value,
              fromEffect: true,
            },
          ],
        }
      : null;

    /**
     * An effect-granted checkbox row, gated by the lib subsystem's
     * `scopeApplies`. Pre-checked when it applies and is not situational;
     * unchecked when it fails or is undetermined (the scope could not be
     * settled — untyped target, no tone yet) — every row stays GM-toggleable
     * regardless. An unaudited row never pre-checks. See
     * docs/influence/DECISIONS.md, "Modifiers are offered, never asserted".
     */
    const effectModRow = (m, tone) => {
      const scope = scopeApplies(m, {
        kinds: targetCats,
        alignment: targetAlign,
        tone: tone ?? null,
        optionalRules: this.#optionalRules(),
        // A spell record names the alignment of its caster; the other rows
        // carry none. No row can tell whether the target is an enemy.
        sourceAlignment: m.sourceAlignment ?? null,
        enemy: null,
      });
      // In `sign` mode the stored value is the matching case, so a mismatch
      // negates it: Deathly Visage's +2 vs Chaotic becomes -2 vs everyone else.
      const value = scope.sign * m.value;
      const def = scope.applies && !m.situational && !m.unaudited;
      return {
        key: m.id,
        type: "check",
        label: m.label,
        value,
        default: def,
        fromEffect: true,
        unaudited: Boolean(m.unaudited),
        bewitched: Number.isFinite(m.kickerAt) || m.bewitching === true,
        kickerAt: m.kickerAt ?? null,
        // Target-scoped: the GM's real target data decides on hidden resolves.
        vsGated: hasScope(m),
        // A spell record's row: where its figure came from, and the part it
        // stacks as, so the larger of two ticked records is the one that counts.
        record: m.record === true,
        fromItem: m.fromItem === true,
        family: m.family ?? null,
        spell: m.spell ?? "",
        cite: m.cite ?? "",
        effectId: m.effectId ?? null,
        stackPart: m.stackPart ?? null,
        tip: m.tip ?? null,
      };
    };

    // External mode: one modifier layout for every tone key (the tone
    // selector is hidden). `ctxOptions` selects materialize from the ctx bag,
    // a printed page's ladders and figures from its imported table.
    if (this.#mode) {
      const declared = modeRows(this.#mode).map((g) => ({
        group: g.group,
        mods: g.mods
          .map((m) =>
            m.ctxOptions ? { ...m, options: this.#ctx[m.ctxOptions] ?? [{ label: "ACKS-INFLUENCE.opt.dash", value: 0 }] } : m,
          )
          .map(nameAfterPower),
      }));
      // A proficiency box is worth what the ROLLER's item carries, which on a
      // page whose effects are the subject's is a second read.
      const rollerMods
        = subject === this.#actor
          ? effectMods
          : [
              ...getEffectReactionMods(this.#actor),
              ...offered,
              ...getAbilityReactionMods(this.#actor, new Set([...itemsWithReactionEffects(this.#actor), ...offeredItems])),
            ];
      const held = resolveHeldRows(declared, this.#actor, rollerMods, family);
      const groups = held.groups.filter((g) => g.mods.length);
      this.#heldItems = held.claimed;
      // Only effects feeding THIS page's roll family. A hiring offer is a
      // reaction roll; a loyalty roll is not, so a Diplomacy bonus must not
      // reach it while Inhumanity's loyalty change must. An external page has
      // no tone of its own, hence none to gate on.
      const forFamily = effectRowsForPage(effectMods, {
        family,
        claimed: new Set([...itemsWithProficiencyRows(this.#actor, groups), ...held.claimed]),
      });
      const fromRecords = family === ROLL_FAMILY.REACTION ? recordRows(null) : family === ROLL_FAMILY.MORALE ? recordRows(null, MORALE_ROLL_KEY) : [];
      if (forFamily.length || fromRecords.length) {
        groups.push({ group: "ACKS-INFLUENCE.group.powers", mods: [...forFamily, ...fromRecords].map((m) => effectModRow(m, null)) });
      }
      if (relationGroup) groups.push(relationGroup);
      for (const tone of Object.values(INFLUENCE_TONE)) config[tone] = groups;
      return config;
    }
    for (const tone of Object.values(INFLUENCE_TONE)) {
      // The page's figures are the imported table's; a row it did not supply
      // is disabled (`toneRows`).
      const groups = toneRows(INFLUENCE_MODIFIERS[tone], TONE_PAGES[tone].table, INFLUENCE_DOC).map((g) => ({
        group: g.group,
        mods: g.mods.map(nameAfterPower),
      }));
      const forTone = effectRowsForPage(effectMods, {
        family: ROLL_FAMILY.REACTION,
        tone,
        claimed: itemsWithProficiencyRows(this.#actor, groups),
      });
      const fromRecords = recordRows(tone);
      if (forTone.length || fromRecords.length) {
        groups.push({ group: "ACKS-INFLUENCE.group.powers", mods: [...forTone, ...fromRecords].map((m) => effectModRow(m, tone)) });
      }
      if (relationGroup) groups.push(relationGroup);
      config[tone] = groups;
    }
    return config;
  }

  /** Whose effects feed this page: the roller's, or the target's on a page whose subject is the target. */
  #effectSubject() {
    return this.#mode?.subject === "target" ? this.#targetActor : this.#actor;
  }

  /**
   * World settings that gate `optionalRule` effects, in the shape
   * `scopeApplies` expects. A rule with no registered setting is absent from
   * the map, which lib reads as enabled.
   */
  #optionalRules() {
    return { btaCaste: optionalRuleEnabled("btaCaste") };
  }

  /* -------------------------------------------- */
  /*  Modifier maths                              */
  /* -------------------------------------------- */

  /**
   * The keys of the spell record rows that count on the current tone's page:
   * the ticked rows of live records, the larger of any two standing alone.
   */
  #recordsKept() {
    const tone = this.#system.tone;
    const mods = (this.#modConfig?.[tone] ?? []).flatMap((g) => g.mods ?? []);
    return keptRecordRows(mods, this.#modifiers?.[tone], liveRecordIds(this.#effectSubject()));
  }

  #contribution(mod, value) {
    // A row whose figure is not imported adds nothing, whatever the form holds.
    if (mod.disabled) return 0;
    switch (mod.type) {
      case "check":
        if (value && partOfRow(mod) && !this.#recordsKept().has(/** @type {string} */ (mod.key))) return 0;
        return value ? mod.value : 0;
      case "select":
        // A printed ladder stores which option was chosen, never its figure.
        if (mod.byIndex) return Number(mod.options[Number(value) || 0]?.figure) || 0;
        return Number(value) || 0;
      case "signed":
        return Number(value) || 0;
      case "factor":
        return mod.factor * (Number(value) || 0);
      case "gold": // a gp amount (e.g. the bribe fee) — never modifies the roll
      default:
        return 0;
    }
  }

  /* -------------------------------------------- */
  /*  Bribe fee                                   */
  /* -------------------------------------------- */

  /**
   * An external page's result bands: the page's own imported column for a mode
   * naming a `printed` table, else the opener's (`ctx.bands`). Empty when none
   * is there; the roll then names no result, or refuses on a page that cannot
   * post without one.
   */
  #modeBands() {
    if (this.#mode?.printed) return printedBands(this.#mode.printed, this.#mode.bandKeys, this.#mode.printedDoc) ?? [];
    return Array.isArray(this.#ctx.bands) ? this.#ctx.bands : [];
  }

  /**
   * What a row is called where its contribution is listed: the page's own
   * wording of the rung chosen or the row ticked when the import read one,
   * else the row's field name.
   */
  #auditLabel(mod, value) {
    const printed = mod.byIndex ? mod.options[Number(value) || 0]?.printedLabel : mod.printedLabel;
    // Effect-granted labels are literal; static labels are localization keys.
    return printed ?? game.i18n.localize(mod.label);
  }

  /**
   * The gp cost of each bribe tier for the current actor/target pair: the
   * imported pay period for the tier (Bribery's or the plain column) of the
   * imported monthly wage, priced through `bribeTierCost`. The wage is the
   * target's hit dice's — or `ctx.bribeBasisHd`'s when the opener names the pay
   * the target answers to (a market has no hit dice; its merchants have a wage).
   *
   * @returns {{gp: Record<number, number>, period: Record<number, string>, cite: Record<number, string|null>, level: number, monthly: number}|null}
   *   null where the wage or any tier's period is not imported; `cite` the page each period was read from
   */
  #bribeTiers() {
    const basis = Number(this.#ctx.bribeBasisHd);
    const level = Math.floor(Number(Number.isFinite(basis) ? basis : getActorHD(this.#targetActor)) || 0);
    const monthly = monthlyWageForHD(level);
    if (monthly == null) return null;
    const hasBribery = Boolean(getProficiencies(this.#actor).bribery);
    const gp = {};
    const period = {};
    const cite = {};
    for (const tier of [1, 2, 3]) {
      const cost = bribeTierCost(tier, monthly, hasBribery);
      if (!cost) return null;
      gp[tier] = cost.gp;
      period[tier] = cost.wages;
      cite[tier] = cost.cite;
    }
    return { gp, period, cite, level, monthly };
  }

  /**
   * Auto-computed bribe fee (gp) from the target's HD and the chosen bribe
   * tier, priced by `#bribeTiers`; 0 where nothing prices it.
   */
  #computeBribeFee() {
    const diplo = this.#modifiers[INFLUENCE_TONE.DIPLOMACY];
    const level = Number(diplo.bribe) || 0;
    if (level <= 0) return 0;
    return this.#bribeTiers()?.gp[level] ?? 0;
  }

  /**
   * The bribe bonus (+0..+3) a blind gp offer buys against the real wage
   * tiers. Unpriced tiers buy nothing: an offer measured against no price
   * would buy every tier.
   */
  #bonusForOffer(offer) {
    const tiers = this.#bribeTiers();
    if (!tiers) return 0;
    let bonus = 0;
    for (const level of [1, 2, 3]) if (offer >= tiers.gp[level]) bonus = level;
    return bonus;
  }

  /**
   * The bribe fee's provenance tooltip: the tier's period of the wage it was
   * priced from, with both pages; that it was named by hand; or the page alone
   * where nothing prices it. Null before a bribe is chosen.
   */
  #bribeFeeTip() {
    const L = (key, data) => game.i18n.format(key, data);
    const level = Number(this.#modifiers[INFLUENCE_TONE.DIPLOMACY]?.bribe) || 0;
    if (this.#system.bribeFeeOverridden) return L("ACKS-INFLUENCE.bribe.feeTipHand");
    if (level <= 0) return null;
    const tiers = this.#bribeTiers();
    if (!tiers) return L("ACKS-INFLUENCE.bribe.feeCite");
    const noPage = L("ACKS-HENCHMEN.service.tip.noPage");
    return L("ACKS-INFLUENCE.bribe.feeTip", {
      gp: tiers.gp[level],
      period: L(`ACKS-HENCHMEN.wages.${tiers.period[level]}`),
      level: tiers.level,
      wage: tiers.monthly,
      wageCite: henchmanWageCite() ?? noPage,
      periodCite: tiers.cite[level] ?? noPage,
    });
  }

  /**
   * Where a tone row's figure came from: the page the import read it from, a
   * Judge's own figure in the rules tables, or the page alone where nothing
   * was imported.
   * @param {{docId: string, tableId: string, cite?: string}} from the table the row reads, and the page that prints it where it is not the tone's
   * @param {string} tone the page the row is on, which names the page to cite
   */
  #figureTip({ docId, tableId, cite: own }, tone) {
    const origin = optOrigin(docId, tableId);
    const cite = own ?? this.#pageCite(tone);
    if (origin.state === "override") return game.i18n.localize("ACKS-INFLUENCE.figure.tipOverride");
    if (origin.state === "imported") return game.i18n.format("ACKS-INFLUENCE.figure.tipImported", { cite: origin.cite ?? cite });
    return cite;
  }

  /** The page the open window prints its figures on: the mode's on an external-mode page (whose `tone` is only a default), else the tone's. */
  #pageCite(tone) {
    return (this.#mode ? this.#mode.cite : TONE_PAGES[tone]?.cite) ?? "";
  }

  /** Refresh the auto bribe fee unless the GM has overridden it. */
  #syncBribeFee() {
    if (this.#system.bribeFeeOverridden) return;
    this.#modifiers[INFLUENCE_TONE.DIPLOMACY].bribeFee = this.#computeBribeFee();
  }

  /* -------------------------------------------- */
  /*  Stored attitude (persistence)               */
  /* -------------------------------------------- */

  /** Load the saved attitude/attempts for the current influencer→target, if any. */
  #loadAttitude() {
    this.#attitudeItem = null;
    // A pair with no stored attitude starts from a fresh roll, not from the
    // previous target's attitude and attempt count.
    this.#setAttitude(INFLUENCE_NEUTRAL_INDEX, false);
    this.#system.attempt = 0;
    if (!this.#actor || !this.#targetActor) return;
    const uuid = this.#targetActor.uuid;
    const item = this.#actor.items?.find((i) => i.type === ATTITUDE_TYPE && i.system?.targetUuid === uuid);
    if (!item) return;
    this.#attitudeItem = item;
    this.#readAttitude(item);
    this.#system.attempt = item.system.attempts?.[this.#system.tone] ?? this.#system.attempt;
  }

  /** Take the attitude a stored relationship holds. */
  #readAttitude(item) {
    const { attitude, cowed } = /** @type {{attitude?: number, cowed: boolean}} */ (item.system);
    this.#setAttitude(attitude ?? /** @type {number} */ (this.#system.currentAttitude), cowed);
  }

  /**
   * Set the attitude, and whether fear holds it: by default, a rung past Neutral on the intimidation page.
   * @param {number} index the ladder rung
   * @param {boolean} [byFear]
   */
  #setAttitude(index, byFear = this.#system.tone === INFLUENCE_TONE.INTIMIDATION) {
    this.#system.currentAttitude = index;
    this.#system.cowed = byFear && index > INFLUENCE_NEUTRAL_INDEX;
  }

  /**
   * The rung the open tone reads: a cowed target counts as Neutral for diplomacy and seduction (JJ 86).
   * @returns {number}
   */
  #standing() {
    return this.#system.cowed && this.#system.tone !== INFLUENCE_TONE.INTIMIDATION ? INFLUENCE_NEUTRAL_INDEX : /** @type {number} */ (this.#system.currentAttitude);
  }

  /**
   * Persist the new attitude and this tone's attempt count (owner only).
   * @param {number} newIndex
   * @param {number} nextAttempt
   * @param {{near?: number, nearWhy?: string}} [near] the attitude in force while the character is by, where the roll earned one
   */
  async #saveAttitude(newIndex, nextAttempt, near = {}) {
    if (!this.#actor?.isOwner || !this.#targetActor) return;
    const tone = this.#system.tone;
    const actor = this.#actor;
    const target = this.#targetActor;
    const { cowed } = this.#system;
    try {
      let item = this.#attitudeItem;
      if (!item && this.#attitudeCreate?.actor === actor && this.#attitudeCreate.uuid === target.uuid) item = await this.#attitudeCreate.promise;
      if (item) {
        await item.update({ "system.attitude": newIndex, "system.cowed": cowed, ...foundry.utils.flattenObject({ system: near }), [`system.attempts.${tone}`]: nextAttempt });
      } else {
        const promise = actor
          .createEmbeddedDocuments("Item", [
            {
              name: game.i18n.format("ACKS-INFLUENCE.attitude.itemName", { name: target.name }),
              type: ATTITUDE_TYPE,
              img: target.img || undefined,
              system: {
                targetUuid: target.uuid,
                targetName: target.name,
                targetImg: target.img || "",
                attitude: newIndex,
                cowed,
                ...near,
                attempts: { [tone]: nextAttempt },
              },
            },
          ])
          .then((created) => created?.[0] ?? null);
        const pending = { actor, uuid: target.uuid, promise };
        this.#attitudeCreate = pending;
        try {
          item = await promise;
        } finally {
          if (this.#attitudeCreate === pending) this.#attitudeCreate = null;
        }
        // The window may have moved to another influencer or target while the create ran.
        if (item && this.#actor === actor && this.#targetActor?.uuid === target.uuid) this.#attitudeItem = item;
      }
      // Consumer-module event: the stored relationship changed.
      Hooks.callAll("acksExtras.influenceAttitudeChanged", {
        actor,
        target,
        attitude: newIndex,
        cowed,
        tone,
        attempt: nextAttempt,
      });
    } catch (error) {
      console.error(`${MODULE_ID} | failed to save attitude`, error);
    }
  }

  /**
   * What the current tone's page prints for a target already at the current
   * rung of the ladder: nothing is added for a rung the page prints no
   * modifier for, or while the table is not imported.
   */
  #relationshipModifier() {
    if (this.#mode) return 0; // external modes carry no attitude ladder
    return this.#rungFigure(this.#system.tone, this.#standing()) ?? 0;
  }

  /** The modifier a tone's page prints for one ladder rung, or null (see `attitudeFigure`). */
  #rungFigure(tone, index) {
    return attitudeFigure(TONE_PAGES[tone].attitude, index, INFLUENCE_DOC);
  }

  /** A tone's reaction table as `toneBands` reads it, or null while it is not imported. */
  #toneBands(tone) {
    return toneBands(TONE_PAGES[tone].reaction, INFLUENCE_RESULTS.map((r) => r.key), INFLUENCE_DOC);
  }

  #computeSubtotal() {
    const values = this.#modifiers[this.#system.tone];
    let total = this.#relationshipModifier();
    for (const group of this.#modConfig[this.#system.tone]) {
      for (const mod of group.mods) {
        total += this.#contribution(mod, values[mod.key]);
      }
    }
    for (const external of this.#externalModifiers) total += external.value;
    return total;
  }

  #recalculate() {
    this.#syncBribeFee();
    this.#subtotal = this.#computeSubtotal();
    this.#finalModifier = this.#subtotal + (Number(this.#system.gmAdjustment) || 0);
  }

  /** Non-zero contributions (for the chat card), including relationship & GM bucket. */
  #activeModifiers() {
    const list = [];
    const rel = this.#relationshipModifier();
    if (rel !== 0) {
      const attitude = game.i18n.localize(
        INFLUENCE_ATTITUDE_LABELS[this.#system.tone][this.#standing()],
      );
      list.push({ label: game.i18n.format("ACKS-INFLUENCE.summary.relationship", { attitude }), value: rel });
    }
    const values = this.#modifiers[this.#system.tone];
    for (const group of this.#modConfig[this.#system.tone]) {
      for (const mod of group.mods) {
        const contribution = this.#contribution(mod, values[mod.key]);
        if (contribution === 0) continue;
        // A record an item's reach wrote names the item, its page and where the figure came from; any other row keeps its label.
        const line = moraleWorkingLine(mod, { inReachOf: game.i18n.localize("ACKS-LIB.itemRun.strip.inReachOf") });
        list.push(line ? { label: line.label, cite: line.cite, tip: line.tip, value: contribution } : { label: this.#auditLabel(mod, values[mod.key]), value: contribution });
      }
    }
    // A note adds nothing, and this is the list of what was added.
    for (const external of this.#externalModifiers) {
      if (external.value !== 0) list.push({ label: external.label, value: external.value, ...(external.tip ? { tip: external.tip } : {}) });
    }
    const gm = Number(this.#system.gmAdjustment) || 0;
    if (gm !== 0) list.push({ label: game.i18n.localize("ACKS-INFLUENCE.summary.gmAdjustment"), value: gm });
    return list;
  }

  /** External rows whose figure is not known, for the card: the label and the page that prints the figure, with no number. */
  #blankModifiers() {
    return this.#externalModifiers.filter((m) => m.blank).map((m) => ({ label: m.label, cite: m.tip ?? "" }));
  }

  /**
   * True when the current (non-GM) user cannot observe the target's sheet, so
   * the target's derived values and the roll total must be hidden from them.
   */
  #targetHidden() {
    if (!this.#targetActor || game.user?.isGM) return false;
    return !this.#targetActor.testUserPermission?.(game.user, "OBSERVER");
  }

  /**
   * GM-side: rebuild the roll with full target data and post it (hidden path).
   * `payload.externalModifiers` is carried verbatim from the player's dialog,
   * never re-derived by firing `HOOKS.INFLUENCE_MODIFIERS` again on the GM
   * client. See docs/influence/DECISIONS.md, "A hidden resolve trusts the
   * player's externally-injected modifiers, never re-derives them". A relayed
   * call (`requestUserId`, set by `lib/sockets.mjs`) resolves only for a
   * sender who owns the rolling actor.
   */
  static async resolveExternal(payload = {}) {
    const actor = payload.actorUuid ? await fromUuid(payload.actorUuid) : null;
    if (!actor) return;
    if (!senderOwns(payload.requestUserId, actor)) return;
    const target = payload.targetUuid ? await fromUuid(payload.targetUuid) : null;
    // The race a class names and the tables are read while the app is built, so they load first.
    await Promise.all([racesReady(), influenceSets.roller.load()]);
    const app = new InfluenceApp({ actor, targetActor: target, modifiers: payload.externalModifiers });
    app.#forceHidden = true;
    app.#applyExternalState(payload);
    await app.#rollInfluence();
  }

  /** Overlay a player's request onto GM-computed defaults (keeping target autos). */
  #applyExternalState({ tone, attempt, currentAttitude, cowed = false, gmAdjustment, playerMods, bribeOffer }) {
    if (tone) this.#system.tone = tone;
    // The stored relationship on this seat is current; the requesting window's
    // copy of it is as old as its last render, so it counts only where nothing
    // is stored yet.
    if (this.#attitudeItem) {
      this.#readAttitude(this.#attitudeItem);
      this.#system.attempt = this.#attitudeItem.system.attempts?.[this.#system.tone] ?? 0;
    } else {
      if (attempt !== undefined) this.#system.attempt = Number(attempt);
      if (currentAttitude !== undefined) this.#setAttitude(Number(currentAttitude), cowed);
    }
    this.#system.gmAdjustment = Number(gmAdjustment) || 0;
    const t = this.#system.tone;
    // Which keys are target-derived (keep the GM's real values for these). The
    // bribe select is also excluded: the player bids blind via bribeOffer.
    // Race relations and kind/alignment-gated effects also resolve GM-side —
    // the player can't judge a hidden target's race or alignment.
    const targetKeys = new Set(["bribe", "raceRelation"]);
    for (const group of this.#modConfig[t]) {
      for (const mod of group.mods) {
        if (TARGET_AUTO_SOURCES.has(mod.auto) || TARGET_KEYS.has(mod.key) || mod.vsGated) targetKeys.add(mod.key);
      }
    }
    for (const [k, v] of Object.entries(playerMods ?? {})) {
      if (!targetKeys.has(k) && k in this.#modifiers[t]) this.#modifiers[t][k] = v;
    }
    // Blind bribe: convert the offered gp into whatever bonus it actually buys.
    const offer = Number(bribeOffer) || 0;
    if (t === INFLUENCE_TONE.DIPLOMACY && offer > 0) {
      const diplo = this.#modifiers[INFLUENCE_TONE.DIPLOMACY];
      // An offer nothing prices buys no bonus (`#bonusForOffer` answers 0).
      diplo.bribe = this.#bonusForOffer(offer);
      diplo.bribeFee = offer; // the full offer is what changes hands
      this.#system.bribeFeeOverridden = true;
    }
    this.#recalculate();
  }

  /**
   * Player-side: hand the roll to a GM (`executeAsGM`) to resolve against a
   * hidden target, whose data the player's client doesn't have.
   */
  #requestGmRoll() {
    if (!game.users?.activeGM) {
      notifyGuidance("warn", game.i18n.localize("ACKS-INFLUENCE.hidden.noGm"));
      return;
    }
    // The offered fee is checked here too, so the seat that offered hears it
    // was left off; the Judge's seat checks the same coin when it resolves.
    const offer = Number(this.#modifiers[INFLUENCE_TONE.DIPLOMACY]?.bribeFee) || 0;
    if (this.#system.tone === INFLUENCE_TONE.DIPLOMACY && offer > 0 && !this.#canCoverBribe(offer)) {
      notifyGuidance("warn", game.i18n.format("ACKS-INFLUENCE.bribe.unarmed", { name: this.#actor?.name ?? "" }));
    }
    const payload = {
      actorUuid: this.#actor?.uuid,
      targetUuid: this.#targetActor?.uuid,
      tone: this.#system.tone,
      attempt: this.#system.attempt,
      currentAttitude: this.#system.currentAttitude,
      cowed: this.#system.cowed,
      gmAdjustment: this.#system.gmAdjustment,
      playerMods: foundry.utils.deepClone(this.#modifiers[this.#system.tone]),
      // The externally-injected modifiers this dialog is already showing,
      // forwarded so the GM's resolve computes against the same list the
      // player saw (see resolveExternal).
      externalModifiers: foundry.utils.deepClone(this.#externalModifiers),
      // Blind bribe guess: the gp the player offers without knowing the tiers.
      bribeOffer: Number(this.#modifiers[INFLUENCE_TONE.DIPLOMACY]?.bribeFee) || 0,
    };
    executeAsGM("resolveHiddenRoll", payload)
      .catch((error) => console.error(`${MODULE_ID} | hidden roll relay failed`, error));
    // A seat without Foundry's query permission is refused by the relay, which says so; it is told nothing was sent.
    if (game.user.hasPermission("QUERY_USER")) ui.notifications?.info(game.i18n.localize("ACKS-INFLUENCE.hidden.sentToGm"));
  }

  /**
   * Whether a "bewitched at 12+" source is active: the Mystic Aura box (which a
   * power may fill), or any contributing effect flagged `bewitched`.
   */
  #bewitchedActive() {
    const values = this.#modifiers[this.#system.tone];
    if (values?.mysticAura) return true;
    for (const group of this.#modConfig[this.#system.tone]) {
      for (const mod of group.mods) {
        if (mod.bewitched && this.#contribution(mod, values[mod.key]) !== 0) return true;
      }
    }
    return false;
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  #attitudeLadder() {
    const tone = this.#system.tone;
    const labels = INFLUENCE_ATTITUDE_LABELS[tone];
    const table = TONE_PAGES[tone].attitude;
    const origin = optOrigin(INFLUENCE_DOC, table);
    const heading = game.i18n.localize("ACKS-INFLUENCE.tracker.relationship");
    const steps = labels.map((label, index) => {
      const modifier = this.#rungFigure(tone, index);
      // A rung's tooltip says where its figure came from; with no figure it is
      // the page alone when the table is not imported, or says the page prints
      // nothing for it.
      const tip
        = modifier !== null
          ? `${heading}: ${signed(modifier)}. ${this.#figureTip({ docId: INFLUENCE_DOC, tableId: table }, tone)}`
          : origin.state === "missing"
            ? `${heading}: ${TONE_PAGES[tone].cite}`
            : `${heading}: ${game.i18n.format("ACKS-INFLUENCE.tracker.nonePrinted", { cite: TONE_PAGES[tone].cite })}`;
      return { value: index, label: game.i18n.localize(label), tip };
    });
    return scaleOf({ label: heading, steps, on: this.#standing(), action: "setAttitude" });
  }

  #buildGroups() {
    const tone = this.#system.tone;
    const values = this.#modifiers[tone];
    const defaults = this.#defaults[tone];
    const autoKeys = this.#autoKeys[tone];
    const profs = getProficiencies(this.#actor);
    const hidden = this.#targetHidden();
    const L = (s) => game.i18n.localize(s);
    return this.#modConfig[tone].map((group) => ({
      group: L(group.group),
      mods: group.mods.map((mod) => {
        const value = values[mod.key];
        const isAuto = autoKeys.has(mod.key);
        const isGold = mod.type === "gold";
        // A power standing in for a core prof already renamed this box when the
        // config was built (nameAfterPower); the badge is all that is left to
        // read. Its label is literal text, and localize passes it through.
        const isActsAs = Boolean(mod.actsAs);
        // Hidden bribe: the player can't see the tiers, so the fee field becomes
        // a blind "offered payment" guess (bonus computed on GM resolve) and the
        // bribe bonus select is masked instead.
        const isBribeGuess = hidden && mod.key === "bribeFee";
        // A printed row reads in the page's own wording when the import
        // caught it, with the figure it is worth beside it either way.
        let label = mod.printedLabel ?? L(mod.label);
        if (mod.showFigure) label = mod.type === "factor" ? withFigureEach(label, mod.factor) : withFigure(label, mod.value);
        if (isBribeGuess) label = L("ACKS-INFLUENCE.mod.diplomacy.bribeOffer");
        // A rung is named by the page's wording, or by its figure alone.
        const optionLabel = (opt) => {
          // A tone page's rung: the page's wording of it when the import
          // caught one, else the rung's own name, with its figure beside it.
          if (opt.showFigure) {
            const name = opt.printedLabel ?? (opt.n === undefined ? L(opt.label) : game.i18n.format(opt.label, { n: opt.n }));
            return withFigure(name, opt.figure);
          }
          if (opt.label) return L(opt.label);
          return opt.printedLabel ? withFigure(opt.printedLabel, opt.figure) : signed(opt.figure);
        };
        // A value computed from a proficiency the character has (e.g. Bribery
        // scaling the bribe fee) is flagged so it gets the proficiency badge.
        const isProfModified = Boolean(mod.profModifier && profs[mod.profModifier]);
        return {
          key: mod.key,
          // Effect-granted labels are literal text; localize() passes them through.
          label,
          isCheck: mod.type === "check",
          isSelect: mod.type === "select",
          isNumber: mod.type === "signed" || mod.type === "factor",
          isGold,
          feeTip: mod.key === "bribeFee" && !isBribeGuess && !hidden ? this.#bribeFeeTip() : null,
          isEffect: Boolean(mod.fromEffect) || isProfModified || isActsAs,
          // A machine-classified mechanic, badged so the sheet never presents a
          // scan's guess as the book's ruling.
          unaudited: Boolean(mod.unaudited),
          // A printed figure the import has not supplied: a field typed by hand
          // on a mode page, a disabled row on a tone page, neither badged.
          isDisabled: Boolean(mod.disabled),
          // Where the row's figure came from, on the label that names it.
          figureTip: mod.tip ?? (mod.figureFrom ? this.#figureTip(mod.figureFrom, tone) : null),
          // A held proficiency whose item carries no figure: typed by hand.
          isUnvalued: Boolean(mod.unvalued),
          // The badge's tooltip is the page that prints the figure.
          unvaluedTip: mod.unvalued ? this.#pageCite(tone) : "",
          // A ladder's options are a page's wording, wider than the control
          // column: the row stacks so the chosen rung can be read.
          isWide: mod.byIndex === true,
          masked:
            hidden
            && !isBribeGuess
            && (TARGET_AUTO_SOURCES.has(mod.auto)
              || TARGET_KEYS.has(mod.key)
              || mod.key === "bribe"
              || mod.key === "raceRelation"),
          value,
          checked: mod.type === "check" ? Boolean(value) : false,
          options:
            mod.type === "select"
              ? mod.options.map((opt) => ({ value: opt.value, label: optionLabel(opt), selected: Number(opt.value) === Number(value) }))
              : null,
          contribution: this.#contribution(mod, value),
          // Show the proficiency badge in place of the generic auto badge.
          isAuto: isAuto && !isProfModified,
          isOverridden: isGold
            ? this.#system.bribeFeeOverridden
            : isAuto && String(value) !== String(defaults[mod.key]),
        };
      }),
    }));
  }

  /** Whether a render has detected the modifiers with the races and every table they read in hand. */
  #detected = false;

  /** Build the page's rows and fill them with what they detect. */
  #detect() {
    this.#modConfig = this.#buildModConfig();
    this.#defaults = computeDefaults(this.#actor, this.#targetActor, this.#modConfig, this.#ctx);
    this.#modifiers = foundry.utils.deepClone(this.#defaults);
  }

  /**
   * Detects again what the constructor read, once the classes and races are
   * loaded: a class a shelf had let go read as no race, and a table not yet in
   * hand read as blank. A pass that meets a pending table is refused or logged,
   * so its page draws as an outline nobody can edit, and the redraw that
   * follows the load detects once more.
   */
  async #readRaces() {
    if (this.#detected) return;
    await racesReady();
    const mark = readMark();
    this.#detect();
    this.#system.targetKind = this.#autoTargetKind();
    this.#loadAttitude();
    this.#detected = readsSince(mark).length === 0;
  }

  /** @override */
  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    await this.#readRaces();

    this.#recalculate();

    context.system = this.#system;
    context.isContinuing = this.#system.attempt > 0;

    context.toneChoices = INFLUENCE_TONE_CHOICES;
    // The rung's own ordinal is a fact about this tracker and is built here;
    // the time beside it is printed, and is appended only when a book supplied
    // one. Pre-resolved, so the template does not localize a bare key.
    const ladder = influenceTimeLadder(this.#system.attempt);
    context.timeChoices = ladder.steps.map((step) => {
      const label = game.i18n.format(step.label, { n: step.value });
      if (!step.time) return { value: step.value, label };
      return { value: step.value, label: game.i18n.format("ACKS-INFLUENCE.time.withCost", { label, time: step.time }) };
    });

    // Where the times beside the rungs came from; the page alone where none are imported.
    context.attemptTip = this.#figureTip({ docId: INFLUENCE_DOC, tableId: ATTEMPT_PAGE.table, cite: ATTEMPT_PAGE.cite }, this.#system.tone);

    context.parties = resolveParties(this.#actor, this.#targetActor);
    context.hasTarget = Boolean(this.#targetActor);
    context.ladder = this.#attitudeLadder();
    context.groups = this.#buildGroups();
    // Externally injected modifiers stay read-only and unmasked. See
    // docs/influence/DECISIONS.md, "External modifiers stay read-only and
    // unmasked".
    // A note about an item a proficiency box already draws is that box's to
    // say: the box shows the figure, or the field to type it in.
    context.externalModifiers = this.#externalModifiers
      .filter((m) => !(m.note && m.itemId && this.#heldItems.has(m.itemId)))
      .map((m) => ({ label: m.label, value: m.value, note: m.note, blank: m.blank === true, tip: m.tip ?? "" }));
    const rungFigure = this.#mode ? null : this.#rungFigure(this.#system.tone, this.#standing());
    // The relationship line reads like a rung: its figure with where it came
    // from, "none" with the page that prints none, or blank with the page alone
    // where the tone's attitude table is not imported. The external-mode page
    // draws no relationship line.
    context.relationshipText = game.i18n.localize("ACKS-INFLUENCE.tracker.none");
    context.relationshipTip = "";
    if (!this.#mode) {
      const tone = this.#system.tone;
      const table = TONE_PAGES[tone].attitude;
      const cite = TONE_PAGES[tone].cite;
      if (rungFigure !== null) {
        context.relationshipText = signed(rungFigure);
        context.relationshipTip = this.#figureTip({ docId: INFLUENCE_DOC, tableId: table }, tone);
      } else if (optOrigin(INFLUENCE_DOC, table).state === "missing") {
        context.relationshipText = "";
        context.relationshipTip = cite;
      } else {
        context.relationshipTip = game.i18n.format("ACKS-INFLUENCE.tracker.nonePrinted", { cite });
      }
    }
    context.finalModifier = this.#finalModifier;
    context.opposedModifier = context.hasTarget ? this.#opposedModifier() : null;
    context.targetHidden = this.#targetHidden();
    context.targetKindOverridden = this.#system.targetKindOverridden;

    // The printed cost when a book supplied one; nothing when none did. The
    // template already hides the line on an empty string.
    context.timeLabel = ladder.steps.find((step) => step.value === this.#system.attempt)?.time ?? "";

    // External mode: hide the tone selector, attitude ladder, and attempt
    // tracker; the page shows only the mode's own modifier groups.
    context.externalMode = Boolean(this.#mode);
    context.modeLabel = this.#mode ? game.i18n.localize(this.#mode.label) : "";
    if (this.#mode) {
      context.isContinuing = false;
      context.parties = resolveParties(this.#actor, this.#targetActor);
      if (!this.#targetActor && this.#ctx.targetName) {
        context.parties.target = { name: this.#ctx.targetName, img: this.#ctx.targetImg ?? "icons/svg/mystery-man.svg" };
        context.hasTarget = true;
      }
      // A check the creature makes alone has no second party to show.
      context.loneSubject = Boolean(this.#loneSubject());
    }

    return context;
  }

  /* -------------------------------------------- */
  /*  Event handlers                              */
  /* -------------------------------------------- */

  /**
   * @this {InfluenceApp}
   * @param {SubmitEvent} event
   * @param {HTMLFormElement} form
   * @param {FormDataExtended} formData
   */
  static async #onChangeForm(event, form, formData) {
    const data = foundry.utils.expandObject(formData.object);

    // Detect a GM-bucket / total override against the CURRENTLY RENDERED values,
    // before any modifier change shifts the subtotal. Only one field changes per
    // submit event, so a mismatch pinpoints which the user edited; editing the
    // total overrides it as a generic GM bucket (its delta from the subtotal).
    const renderedGm = Number(this.#system.gmAdjustment) || 0;
    const renderedTotal = this.#subtotal + renderedGm;
    let totalOverride = null;
    let gmOverride = null;
    if (data.finalTotal !== undefined && Number(data.finalTotal) !== renderedTotal) {
      totalOverride = Number(data.finalTotal);
    } else if (data.gmAdjustment !== undefined && Number(data.gmAdjustment) !== renderedGm) {
      gmOverride = Number(data.gmAdjustment) || 0;
    }

    // A hand-edited bribe fee (vs. the rendered auto value) latches an override.
    const renderedBribeFee = Number(this.#modifiers[INFLUENCE_TONE.DIPLOMACY].bribeFee) || 0;
    if (data.mod?.bribeFee !== undefined && Number(data.mod.bribeFee) !== renderedBribeFee) {
      this.#system.bribeFeeOverridden = true;
    }

    // An edited target kind re-gates `vs`-scoped effects and the relations row.
    // Opposed is a plain toggle: no defaults to reconcile, no override state.
    if (data.opposed !== undefined) this.#system.opposed = Boolean(data.opposed);
    if (data.opposedModifier !== undefined) this.#system.opposedAdjustment = (Number(data.opposedModifier) || 0) - this.#targetStack().modifier;

    if (data.targetKind !== undefined && String(data.targetKind) !== this.#system.targetKind) {
      this.#system.targetKind = String(data.targetKind);
      this.#system.targetKindOverridden = String(data.targetKind).trim() !== this.#autoTargetKind();
      // The form still holds these rows as they were drawn for the old kind.
      for (const key of this.#regateForKind()) delete data.mod?.[key];
    }

    // Persist the currently-displayed tone's modifier values before switching tone.
    const previousTone = this.#system.tone;
    if (data.mod) {
      // Ticking a member of an exclusive set clears its peers, so the mutual
      // exclusivity that computeDefaults applies to auto-population also holds
      // when the GM ticks a box by hand.
      const groups = this.#modConfig[previousTone] ?? [];
      for (const [key, value] of Object.entries(data.mod)) {
        if (value !== true || this.#modifiers[previousTone][key] === true) continue;
        for (const peer of exclusivePeers(groups, key)) data.mod[peer] = false;
      }
      this.#modifiers[previousTone] = foundry.utils.mergeObject(this.#modifiers[previousTone], data.mod, {
        inplace: false,
      });
    }

    if (data.tone) this.#system.tone = data.tone;
    if (data.attempt !== undefined) this.#system.attempt = Number(data.attempt);
    if (data.currentAttitude !== undefined) this.#setAttitude(Number(data.currentAttitude));
    // Switching tone resumes that tone's stored attempt count.
    if (data.tone && data.tone !== previousTone && this.#attitudeItem) {
      this.#system.attempt = this.#attitudeItem.system.attempts?.[data.tone] ?? 0;
    }

    this.#subtotal = this.#computeSubtotal();
    if (totalOverride !== null) this.#system.gmAdjustment = totalOverride - this.#subtotal;
    else if (gmOverride !== null) this.#system.gmAdjustment = gmOverride;

    this.#recalculate();
    this.render();
  }

  /**
   * @this {InfluenceApp}
   * @param {PointerEvent} _event
   * @param {HTMLElement} target
   */
  static #onSetAttitude(_event, target) {
    const index = Number(target.dataset.step);
    if (Number.isNaN(index) || index < 0 || index >= ATTITUDE_COUNT) return;
    this.#setAttitude(index);
    this.#recalculate();
    this.render();
  }

  /**
   * Re-detect values from the actor/target and reset the current tone's fields.
   * @this {InfluenceApp}
   */
  static #onResetDefaults() {
    // The target the user has now, with that target's modifier rows: the page
    // never shows one target beside another's standing.
    this.#targetActor = openingTarget(this.#actor, null) ?? this.#targetActor;
    this.#refreshModifierRows();
    this.#system.targetKindOverridden = false;
    this.#system.targetKind = this.#autoTargetKind();
    this.#modConfig = this.#buildModConfig();
    this.#defaults = computeDefaults(this.#actor, this.#targetActor, this.#modConfig, this.#ctx);
    const tone = this.#system.tone;
    this.#modifiers[tone] = foundry.utils.deepClone(this.#defaults[tone]);
    this.#system.gmAdjustment = 0; // clear the GM bucket / total override
    this.#system.opposedAdjustment = 0;
    this.#system.bribeFeeOverridden = false; // re-detect the bribe fee
    this.#loadAttitude();
    this.#recalculate();
    this.render();
  }

  /* -------------------------------------------- */
  /*  Drag & drop of actors/tokens onto a side    */
  /* -------------------------------------------- */

  /** @override */
  async _onFirstRender(context, options) {
    await super._onFirstRender?.(context, options);
    // A target of this user, changed anywhere (the canvas's T, a drop), is the dialog's target.
    this.#targetHook = Hooks.on("targetToken", (user) => {
      if (user !== game.user) return;
      peeking(() => {
        this.#followTarget();
      });
    });
  }

  /** @override */
  _onClose(options) {
    super._onClose?.(options);
    if (this.#targetHook !== null) Hooks.off("targetToken", this.#targetHook);
    this.#targetHook = null;
  }

  /** @override */
  _onRender(context, options) {
    super._onRender?.(context, options);
    for (const dragDrop of this.#dragDrop) dragDrop.bind(this.element);
  }

  /**
   * Take the user's current target when it is another actor, with the rows the
   * modifier hook gives that target. No target, or the roller itself, keeps the
   * one the dialog has: clearing a target is not a choice of nobody.
   * A dialog a caller opened for a named actor (a candidate, a creature) stays
   * on it: that actor is the caller's choice, not the user's targeting.
   */
  #followTarget() {
    if (!this.#followsTarget) return;
    const next = openingTarget(this.#actor, null);
    if (!next || next === this.#targetActor) return;
    this.#targetActor = next;
    this.#refreshFromActors();
    this.render();
  }

  /**
   * Replace the listeners' rows with the ones `HOOKS.INFLUENCE_MODIFIERS` gives
   * the current actor and target, keeping the caller's own. Every path that
   * changes who is across the table calls this, so the rows and the target
   * cannot come from different pairings.
   */
  #refreshModifierRows() {
    this.#externalModifiers = externalRows(
      collectModifiers({
        actor: this.#actor,
        targetActor: this.#targetActor,
        mode: this.#modeId || null,
        callerModifiers: this.#callerModifiers,
      }),
    );
  }

  async #onDropActor(event, side) {
    event.currentTarget?.classList?.remove("drop-hover");
    const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
    let actor = null;
    if (data?.type === "Actor") actor = (await fromUuid(data.uuid)) ?? game.actors.get(data.id);
    else if (data?.type === "Token") actor = (await fromUuid(data.uuid))?.actor ?? null;
    if (!actor) return;

    if (side === "target") this.#targetActor = actor;
    else this.#actor = actor;
    this.#refreshFromActors();
    this.render();
  }

  /** Rebuild config + re-apply auto/effect values for the current actors, keeping manual edits. */
  #refreshFromActors() {
    this.#refreshModifierRows();
    this.#system.opposedAdjustment = 0; // it was typed against the last target's figure
    // A new target invalidates any manual kind override.
    this.#system.targetKindOverridden = false;
    this.#system.targetKind = this.#autoTargetKind();
    this.#modConfig = this.#buildModConfig();
    const newDefaults = computeDefaults(this.#actor, this.#targetActor, this.#modConfig, this.#ctx);
    for (const tone of Object.keys(newDefaults)) {
      const merged = { ...this.#modifiers[tone] };
      for (const group of this.#modConfig[tone]) {
        for (const mod of group.mods) {
          // Refresh auto-detected and effect-granted values; add any new keys.
          if ((mod.auto && mod.auto !== "bribeFee") || mod.fromEffect || !(mod.key in merged)) {
            merged[mod.key] = newDefaults[tone][mod.key];
          }
        }
      }
      this.#modifiers[tone] = merged;
    }
    this.#defaults = newDefaults;
    this.#system.bribeFeeOverridden = false; // re-detect fee for the new target
    this.#loadAttitude();
    this.#recalculate();
  }

  /**
   * Rebuild the modifier config after a target-kind edit and re-apply only the
   * kind-sensitive defaults (`vs`-gated effects and the relations row), keeping
   * every other manual edit intact.
   */
  #regateForKind() {
    /** @type {Set<string>} */
    const regated = new Set();
    this.#modConfig = this.#buildModConfig();
    const newDefaults = computeDefaults(this.#actor, this.#targetActor, this.#modConfig, this.#ctx);
    for (const tone of Object.keys(newDefaults)) {
      const merged = { ...this.#modifiers[tone] };
      for (const group of this.#modConfig[tone]) {
        for (const mod of group.mods) {
          if (mod.vsGated || mod.key === "raceRelation" || !(mod.key in merged)) {
            merged[mod.key] = newDefaults[tone][mod.key];
            regated.add(mod.key);
          }
        }
      }
      this.#modifiers[tone] = merged;
    }
    this.#defaults = newDefaults;
    this.#recalculate();
    return regated;
  }

  /**
   * @this {InfluenceApp}
   */
  static async #onRoll() {
    await this.#rollInfluence();
  }

  /* -------------------------------------------- */
  /*  Rolling                                     */
  /* -------------------------------------------- */

  /** The chat line naming a continuing roll's shift: the page's count and the end of the ladder it moves toward. */
  #shiftDescription(band, result) {
    const labels = INFLUENCE_ATTITUDE_LABELS[this.#system.tone];
    const toward = result.towardNeutral ? INFLUENCE_NEUTRAL_INDEX : result.direction < 0 ? 0 : ATTITUDE_COUNT - 1;
    return game.i18n.format("ACKS-INFLUENCE.shift.toward", { n: band.shift, label: game.i18n.localize(labels[toward]) });
  }

  /**
   * The target's own stack in an opposed contest: their charisma, and the
   * reaction effects whose subject is the target, read through the same
   * `getEffectReactionMods` the roller's side uses.
   * @returns {{modifier: number, effects: object[]}}
   */
  #targetStack() {
    // One row per change across every roll family: only the reaction family
    // feeds this roll, and a situational or unaudited row is offered, never
    // asserted, so the target's side leaves it out.
    const effects = effectRowsForPage(getEffectReactionMods(this.#targetActor), {
      family: ROLL_FAMILY.REACTION,
      tone: this.#system.tone,
    }).filter(
      (m) =>
        !m.situational
        && !m.unaudited
        && scopeApplies(m, { ...this.#ctx, tone: this.#system.tone, optionalRules: this.#optionalRules() }).applies,
    );
    return { modifier: effects.reduce((sum, m) => sum + (Number(m.value) || 0), abilityMod(this.#targetActor, "cha")), effects };
  }

  /**
   * What the target adds to their own roll: their stack, and what a hand moved it by.
   * @returns {number}
   */
  #opposedModifier() {
    return this.#targetStack().modifier + Number(this.#system.opposedAdjustment);
  }

  /**
   * The target's side of an opposed contest, or null when the page is not in
   * opposed mode (the ordinary reaction roll, against a situation): the
   * target's stack and what a hand moved it by.
   */
  async #rollOpposed(actorRoll, actorTotal) {
    if (!this.#system.opposed || !this.#targetActor) return null;
    const effectMods = this.#targetStack().effects;
    const adjustment = this.#system.opposedAdjustment;
    const modifier = this.#opposedModifier();
    const roll = new Roll(`2d6 + (${modifier})`);
    await roll.evaluate();
    const total = roll.total;
    const margin = actorTotal - total;
    return {
      name: this.#targetActor.name,
      dice: roll.dice[0]?.total ?? total - modifier,
      modifier,
      adjustment,
      total,
      margin: Math.abs(margin),
      winner: margin === 0 ? null : margin > 0 ? this.#actor?.name : this.#targetActor.name,
      tied: margin === 0,
      mods: effectMods.map((m) => ({ label: m.label ?? m.source ?? "", value: m.value })),
      roll,
    };
  }

  /* -------------------------------------------- */
  /*  Bribe gold movement                         */
  /* -------------------------------------------- */

  /**
   * Whether this seat can pay a bribe's fee out of the influencer's coin: the
   * influencer is one it may write and what they can pay with, in every store
   * their order reaches, covers the fee. A bribe with no influencer has no
   * purse to check and is not held to one.
   */
  #canCoverBribe(fee) {
    const payer = this.#actor;
    if (!payer) return true;
    return Boolean(payer.isOwner) && spendableGp(payer) >= fee;
  }

  /**
   * Before the roll counts a bribe, leave it off when its payer cannot cover
   * the fee: the tier goes back to none, so its modifier is not in the total
   * or on the card, the seat that resolves the roll is warned, and the card
   * says why (`#rawNotes`). A paid bribe, a bribe of no fee and a roll on
   * another tone are left as they are.
   * @returns {boolean} true when a bribe was left off, so the caller recalculates
   */
  #unarmUnpaidBribe() {
    this.#system.bribeUnpaid = null;
    if (this.#system.tone !== INFLUENCE_TONE.DIPLOMACY) return false;
    const diplo = this.#modifiers[INFLUENCE_TONE.DIPLOMACY];
    const level = Number(diplo.bribe) || 0;
    const fee = Number(diplo.bribeFee) || 0;
    if (level <= 0 || fee <= 0 || this.#canCoverBribe(fee)) return false;
    diplo.bribe = 0;
    this.#system.bribeUnpaid = this.#actor.name;
    notifyGuidance("warn", game.i18n.format("ACKS-INFLUENCE.bribe.unarmed", { name: this.#actor.name }));
    return true;
  }

  async #maybePayBribe() {
    if (this.#system.tone !== INFLUENCE_TONE.DIPLOMACY) return null;
    const diplo = this.#modifiers[INFLUENCE_TONE.DIPLOMACY];
    const level = Number(diplo.bribe) || 0;
    const fee = Number(diplo.bribeFee) || 0;
    if (level <= 0 || fee <= 0) return null;
    return this.#moveBribeGold(fee);
  }

  /**
   * The fee leaves the roller's coin. A target that is an actor of its own
   * receives those same coins (`transferCoin`) wherever this seat may write it
   * or a connected Judge can for it; any other target is paid off-stage and the
   * coin leaves the world (`sinkCoin`). Nothing is written when the roller
   * cannot cover the fee. The two are talking, so no reach gate applies.
   * @returns {Promise<{line: string}|null>} the card's statement of what was
   *   paid, or null when no coin moved — the card states a bribe only then
   */
  async #moveBribeGold(fee) {
    const from = this.#actor;
    const to = this.#targetActor;
    const lands = Boolean(to) && to !== from && (to.isOwner || Boolean(game.users?.activeGM));
    let result = null;
    try {
      if (from?.isOwner) {
        const reason = game.i18n.format("ACKS-INFLUENCE.bribe.reason", { name: to?.name ?? game.i18n.localize("ACKS-INFLUENCE.party.target"), gp: fee });
        result = lands ? await transferCoin({ from, to, gp: fee, reason, gate: false }) : await sinkCoin(from, fee);
      }
    } catch (error) {
      console.error(`${MODULE_ID} | bribe gold move failed`, error);
    }
    if (result?.ok) {
      return { line: game.i18n.format(lands ? "ACKS-INFLUENCE.chat.bribePaidTo" : "ACKS-INFLUENCE.chat.bribePaid", { gp: fee, from: from.name, to: to?.name ?? "" }) };
    }
    // A transfer says why it refused; a sink leaves that to its caller, and so
    // does a roller this seat may not pay from.
    if (from && !(lands && result)) notifyGuidance("warn", game.i18n.format("ACKS-INFLUENCE.bribe.noGold", { name: from.name }));
    return null;
  }

  /**
   * How a bribe was taken, or null where none was offered (RR 287): `soured`
   * when it did not move the target toward friendly, which costs a further step
   * toward hostile unless the briber has Bribery.
   * @param {number} start the rung before the roll
   * @param {number} reached the rung the result gave
   * @param {{direction: number}} rung the result
   * @returns {{soured: boolean}|null}
   */
  #bribeAnswer(start, reached, rung) {
    const offered = Number(this.#modifiers[INFLUENCE_TONE.DIPLOMACY].bribe) > 0;
    if (this.#system.tone !== INFLUENCE_TONE.DIPLOMACY || !offered) return null;
    return { soured: rung.direction <= 0 && reached <= start && !getProficiencies(this.#actor).bribery };
  }

  /**
   * The card's notes on what the pages say of this roll: a result an unmodified
   * 2 or 12 held (`held`), the intimidation result with its imported words, and
   * what a failed bribe cost or may bring.
   * @param {string} tone
   * @param {number} newIndex
   * @param {number} diceResult
   * @param {{bribe?: {soured: boolean}|null, held?: boolean}} [how]
   */
  #rawNotes(tone, newIndex, diceResult, { bribe = null, held = false } = {}) {
    const notes = [];
    if (held) notes.push(game.i18n.format("ACKS-INFLUENCE.note.naturalHeld", { dice: diceResult }));
    if (tone === INFLUENCE_TONE.INTIMIDATION) {
      const { cite, notes: table } = TONE_PAGES[tone];
      const result = newIndex === 3
        ? { key: "intimidated", line: "ACKS-INFLUENCE.note.intimidated" }
        : newIndex === 4 ? { key: "overawed", line: "ACKS-INFLUENCE.note.overawed" } : null;
      if (result) {
        const words = printedResultText(table, result.key, INFLUENCE_DOC);
        const line = game.i18n.format(result.line, { cite });
        notes.push(words ? `${line} ${words}` : line);
      }
    }
    if (this.#system.bribeUnpaid) {
      notes.push(game.i18n.format("ACKS-INFLUENCE.note.bribeUnpaid", { name: this.#system.bribeUnpaid }));
    }
    if (bribe) {
      if (bribe.soured) notes.push(game.i18n.localize("ACKS-INFLUENCE.note.bribeSoured"));
      // The charge mark is the page's (RR 287); unread, no charge is named by it.
      const mark = bribeCrimeMark();
      if (mark !== null && diceResult === mark) {
        const from = { docId: INFLUENCE_DOC, tableId: BRIBE_CRIME_PAGE.table, cite: BRIBE_CRIME_PAGE.cite };
        notes.push(game.i18n.format("ACKS-INFLUENCE.note.bribeCrime", { origin: this.#figureTip(from, tone) }));
      } else if (bribe.soured && newIndex < INFLUENCE_NEUTRAL_INDEX) {
        notes.push(game.i18n.localize("ACKS-INFLUENCE.note.bribeCharge"));
      }
    }
    // RAW hard hatreds (MM): automatic-reaction pairs like dwarf↔goblin are
    // surfaced as notes only — the Judge decides, no forced result.
    for (const key of hatredNotes(kindOf(this.#actor).categories, this.#targetCategories())) {
      notes.push(game.i18n.localize(key));
    }
    return { rawNotes: notes };
  }

  /**
   * The band a total falls in, by key, after the mode's natural clamps; null
   * when the page has no result column to read it off.
   * @param {number} total
   * @param {number} diceResult
   */
  #outcomeFor(total, diceResult) {
    /** @type {Array<{key: string}>} */
    const bands = this.#modeBands();
    if (!bands.length) return null;
    const { naturalClamps } = /** @type {{naturalClamps?: {natural2?: string, natural12?: string}}} */ (this.#mode);
    let idx = Math.max(0, bands.indexOf(bracketRow(bands, total)));
    idx = clampedAt(bands, idx, diceResult, naturalClamps);
    return bands[idx]?.key ?? bands[0].key;
  }

  /**
   * External-mode resolution: bands + natural clamps, no attitude shift. A
   * page with no result column refuses, unless its mode posts without one:
   * the card then carries the total and every modifier applied and names no
   * result, and the roll-complete payload's `outcome` is null.
   */
  async #rollExternalMode() {
    this.#recalculate();
    if (!this.#modeBands().length && !this.#mode.postsWithoutBands) return;
    const activeModifiers = this.#activeModifiers();
    const modifier = this.#finalModifier;
    const roll = new Roll(`2d6 + (${modifier})`);
    await roll.evaluate();
    const diceResult = roll.dice[0]?.total ?? roll.total - modifier;
    const total = roll.total;
    const outcome = this.#outcomeFor(total, diceResult);

    const result = {
      modeLabel: game.i18n.localize(this.#mode.label),
      influencerName: this.#actor?.name ?? "",
      targetName: this.#targetActor?.name ?? this.#ctx.targetName ?? "",
      rollFormula: `2d6 + (${modifier})`,
      diceResult,
      modifier,
      total,
      activeModifiers,
      blankModifiers: this.#blankModifiers(),
      outcome,
      outcomeLabel: outcome ? game.i18n.format(this.#mode.bandLabels[outcome] ?? outcome, { cite: this.#mode.cite }) : "",
      // The page's words for the result, on the card whose audience the roll already chose.
      outcomeText: outcome && this.#mode.text ? printedResultText(this.#mode.text, outcome, this.#mode.printedDoc) : null,
      secret: Boolean(this.#mode.secret),
    };

    const speaker = ChatMessage.getSpeaker({ actor: this.#actor ?? this.#loneSubject() });
    const content = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/influence/mode-result.hbs`,
      result,
    );
    const message = {
      user: game.user.id,
      speaker,
      content,
      style: CONST.CHAT_MESSAGE_STYLES.OTHER,
      rolls: [roll],
      flags: { [MODULE_ID]: { mode: this.#modeId, outcome, rollResult: result } },
    };
    if (this.#mode.secret) await postSecretThrow(message);
    else void postInChatMode(message);

    // The bribe a page priced, for the opener to collect: a gold row never
    // moves the roll, and an external page never moves the gold.
    const values = this.#modifiers[this.#system.tone] ?? {};
    const bribe = Object.hasOwn(values, "bribe")
      ? { level: Number(values.bribe) || 0, fee: Number(values.bribe) > 0 ? Number(values.bribeFee) || 0 : 0 }
      : null;
    Hooks.callAll("acksExtras.influenceRollComplete", {
      actor: this.#actor,
      target: this.#targetActor,
      mode: this.#modeId,
      outcome,
      natural: diceResult,
      modifier,
      total,
      parts: activeModifiers,
      bribe,
      context: this.#extContext,
      hidden: Boolean(this.#mode.secret),
    });
    if (this.rendered) this.render();
  }

  /** Roll the page as it opened, with nobody at its controls: what each row was filled with stands. */
  async rollAsFilled() {
    await this.#rollInfluence();
  }

  /** A roll, entered through the `roller` set: its tables load first and a roll whose tables did not load is refused once, so no result or attitude is written from a blank table. */
  async #rollInfluence() {
    await influenceSets.roller.command(() => this.#rollInfluenceNow())();
  }

  async #rollInfluenceNow() {
    // External modes (hiring / loyalty) resolve on their own band tables.
    if (this.#mode) {
      await this.#rollExternalMode();
      return;
    }

    // A player can't see the hidden target's data to compute the roll, so hand
    // it to the GM's client (which has it) and resolve there.
    if (this.#targetHidden()) {
      this.#requestGmRoll();
      return;
    }

    this.#recalculate();
    if (this.#unarmUnpaidBribe()) this.#recalculate();

    // Capture the active modifiers before the roll (state is unchanged by rolling).
    const activeModifiers = this.#activeModifiers();
    const bewitchedActive = this.#bewitchedActive();
    const bewitchAt = bewitchMark();

    const modifier = this.#finalModifier;
    const roll = new Roll(`2d6 + (${modifier})`);
    await roll.evaluate();

    const diceResult = roll.dice[0]?.total ?? roll.total - modifier;
    const total = roll.total;

    const tone = this.#system.tone;
    const labels = INFLUENCE_ATTITUDE_LABELS[tone];
    // Attempt 0 is the initial reaction (sets the attitude); 1+ shifts it.
    const isContinuing = this.#system.attempt > 0;

    // The result is the page's: its column's edges, and for a continuing roll
    // its count of attitudes. Whichever the import has not supplied leaves the
    // roll with no result named and the attitude where it was.
    const bands = this.#toneBands(tone);
    const startIndex = this.#standing();
    const { band, rung, held, reached } = reactionReached(bands, { total, natural: diceResult, continuing: isContinuing, start: startIndex });

    const toneLabel = game.i18n.localize(
      INFLUENCE_TONE_CHOICES.find((t) => t.value === tone)?.label ?? tone,
    );
    const timeStep = influenceTimeLadder(this.#system.attempt).steps.find((s) => s.value === this.#system.attempt);

    // If a bribe was offered with a fee, move the gold now.
    const bribePaid = await this.#maybePayBribe();

    // OPPOSED: each side keeps its own modifiers, read through the same
    // resolver pointed at the other actor. See docs/influence/DECISIONS.md,
    // "An opposed contest has no printed band and moves no tracked attitude".
    const opposed = await this.#rollOpposed(roll, total);
    const bribe = band && !opposed ? this.#bribeAnswer(startIndex, reached, rung) : null;
    const newIndex = bribe?.soured ? Math.max(0, reached - 1) : reached;

    const result = {
      toneLabel,
      bribePaid,
      // A genuinely friendly creature, never an overawed one, may be offered service (RR 286).
      hireOffer: band && !opposed && tone !== INFLUENCE_TONE.INTIMIDATION && newIndex === labels.length - 1 ? hireOffer(this.#actor, this.#targetActor) : null,
      influencerName: this.#actor?.name ?? game.i18n.localize("ACKS-INFLUENCE.party.influencer"),
      targetName: this.#targetActor?.name ?? game.i18n.localize("ACKS-INFLUENCE.party.target"),
      isContinuing,
      rollFormula: `2d6 + (${modifier})`,
      diceResult,
      modifier,
      total,
      activeModifiers,
      blankModifiers: this.#blankModifiers(),
      bandLabel: band ? game.i18n.format(INFLUENCE_BAND_LABELS[tone][band.key], { cite: TONE_PAGES[tone].cite }) : "",
      bandText: band ? printedResultText(TONE_PAGES[tone].text, band.key, INFLUENCE_DOC) : null,
      startAttitude: game.i18n.localize(labels[startIndex]),
      resultAttitude: game.i18n.localize(labels[newIndex]),
      shiftDescription: band && isContinuing ? this.#shiftDescription(band, rung) : null,
      // Mystic Aura / aura-power kicker: the page's total bewitches the subject.
      bewitched: bewitchedActive && bewitchAt !== null && total >= bewitchAt,
      attempt: this.#system.attempt,
      timeLabel: isContinuing && timeStep?.time ? timeStep.time : null,
      timeOffer: isContinuing && !opposed ? timeOffer(this.#actor, timeStep?.span) : null,
      opposed,
      // No result named (nothing imported) or an opposed contest: no rung to note.
      ...this.#rawNotes(tone, band && !opposed ? newIndex : null, diceResult, { bribe, held: held && !opposed }),
    };

    const speaker = ChatMessage.getSpeaker({ actor: this.#actor });
    const template = `modules/${MODULE_ID}/templates/influence/influence-result.hbs`;
    // GM resolving a player's request uses the hidden path via #forceHidden.
    const hidden = this.#targetHidden() || this.#forceHidden;

    if (hidden) {
      // Full details to GMs only; a public message reveals just the attitude.
      const full = await foundry.applications.handlebars.renderTemplate(template, result);
      await postToJudges({
        user: game.user.id,
        speaker,
        content: full,
        style: CONST.CHAT_MESSAGE_STYLES.OTHER,
        rolls: [roll],
        flags: { [MODULE_ID]: { influence: true, rollResult: result } },
      });
      const reveal = await foundry.applications.handlebars.renderTemplate(template, { ...result, attitudeOnly: true });
      void ChatMessage.create({ user: game.user.id, speaker, content: reveal, style: CONST.CHAT_MESSAGE_STYLES.OTHER });
    } else {
      const content = await foundry.applications.handlebars.renderTemplate(template, result);
      void postInChatMode({
        user: game.user.id,
        speaker,
        content,
        style: CONST.CHAT_MESSAGE_STYLES.OTHER,
        rolls: [roll],
        flags: { [MODULE_ID]: { influence: true, rollResult: result } },
      });
    }

    // See docs/influence/DECISIONS.md, "An opposed contest has no printed
    // band and moves no tracked attitude".
    if (opposed) {
      if (this.rendered) this.render();
      return;
    }

    // Advance the tracker to the new attitude and step to the next attempt level
    // (the initial reaction rolls into the 1st attempt to influence). A roll
    // that named no result moves neither: it is not an attempt the page scored.
    if (band) {
      this.#setAttitude(newIndex);
      // Capped only where a book said where the ladder ends; with nothing
      // imported the module does not invent a printed limit.
      const cap = influenceTimeLadder(this.#system.attempt).maxAttempt;
      const raised = this.#system.attempt + 1;
      const nextAttempt = cap == null ? raised : Math.min(cap, raised);
      this.#system.attempt = nextAttempt;
      // Persist the updated relationship (auto save/load).
      // Someone bewitched acts as a friend while the character is by; a hidden target's is the Judge's to mark.
      const near = result.bewitched && !hidden ? { near: INFLUENCE_FRIEND_INDEX, nearWhy: game.i18n.localize("ACKS-INFLUENCE.chat.bewitchedLabel") } : {};
      void this.#saveAttitude(newIndex, nextAttempt, near);
    }
    this.#recalculate();

    // Consumer-feature event (the henchmen feature etc.): the full resolved roll.
    Hooks.callAll("acksExtras.influenceRollComplete", {
      actor: this.#actor,
      target: this.#targetActor,
      tone,
      attempt: result.attempt,
      natural: diceResult,
      modifier,
      total,
      band: band?.key ?? null,
      startAttitude: startIndex,
      newAttitude: newIndex,
      bewitched: result.bewitched,
      hidden,
    });

    // Re-render only a live window (a GM-resolved player roll is headless).
    if (this.rendered) this.render();
  }
}

/* global game */
/**
 * The Service panel's reader: a hireling's record, terms, wage clock,
 * employer, ledger, events and recorded rolls as the panel the character
 * sheet's Service tab and the monster sheet's Henchman tab both include
 * (`templates/henchmen/service-panel.hbs`). The decisions are
 * `rules/service.mjs`; this file reads the world and puts words on them.
 */
import { MODULE_ID, FLAG_RECORD } from "./constants.mjs";
import { wageTermsOf } from "./wage-figure.mjs";
import { effectiveMoraleFor, employerLoyaltyMods, employerMoraleBase, wageBill } from "./engine/events.mjs";
import { reasonKey, blankLoyaltyCite, isTamperingEntry } from "./rules/loyalty.mjs";
import { henchmanWageCite, importedShare, importedShareCite, xpShareOf } from "./rules/wages.mjs";
import {
  wageClock, loyaltyParts, moraleParts, ledgerEntries, rolledOf, slotOf, serviceBadge, ROLLED_SCORES, signingControls,
  offersClassPick,
} from "./rules/service.mjs";
import * as adapter from "./acks-adapter.mjs";
import { now, daysUntil } from "./time.mjs";
import { dateLabel, monthsBetween, monthStart, nextMonthStart, secondsPerDay } from "../lib/world-time.mjs";
import { scaleOf, scoreSteps } from "../lib/scale.mjs";
import { locOr, makeLoc } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { classLevel } from "../lib/actor-read.mjs";
import { creditedExperience, keepsExperienceOnFlag } from "../lib/experience.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { olderEvents } from "./service-ledger.mjs";

/** The lang root of the panel's strings. */
export const SERVICE_LANG_PREFIX = "ACKS-HENCHMEN.service";
const loc = makeLoc(SERVICE_LANG_PREFIX);

/**
 * The figures `actor`'s wage line reads, as one string: what is due, and the
 * days until more is. Two that are equal draw the same line and the same
 * Pay control.
 * @param {Actor} actor
 * @param {ReturnType<typeof import("./engine/service-tree.mjs").serviceReads>} [reads] the render's memo of roster reads, where the key is taken during a render
 */
export function wageLineKey(actor, reads) {
  const bill = wageBill(actor, undefined, reads);
  return `${bill.due}|${bill.nextDue == null ? "" : daysUntil(bill.nextDue)}`;
}

/** How many events the panel lists, newest first; the record itself keeps more. */
export const EVENTS_SHOWN = 50;

const localizeIf = (key, fallback = "") => (key ? locOr(key, fallback) : fallback);

/** The words for a share kind from `shareKind`, or blank for the null a missing figure leaves. */
const shareLabel = (share) => (share == null ? "" : share.kind === "pct" ? loc("shareKind.pct", { pct: share.pct }) : loc(`shareKind.${share.kind}`));

/** Whether two shares read the same: both missing, or one kind and figure. */
const sameShare = (a, b) => (a == null || b == null ? a == b : a.kind === b.kind && a.pct === b.pct);

/**
 * Where the two shares came from, as `termsOf` names them: the record's own
 * term, the sheet's own field (a character's experience share), or the imported table with the page its import recorded (or "no page
 * recorded" where a Judge's override stands). A share with neither answers
 * the page that prints it, alone: treasure and experience each have their own.
 * One sentence where both say the same, else each named.
 */
export function shareTip(terms) {
  const part = (kind) => {
    const from = terms.shareFrom[kind];
    if (from === "record") return loc("tip.shareRecord");
    if (from === "sheet") return loc("tip.shareSheet");
    if (from === "imported") return loc("tip.shareImported", { page: importedShareCite(kind) ?? loc("tip.noPage") });
    return loc(kind === "xp" ? "tip.sharePageXp" : "tip.sharePageTreasure");
  };
  const treasure = part("treasure");
  const xp = part("xp");
  if (treasure === xp) return treasure;
  return treasure && xp ? loc("tip.shareSplit", { treasure, xp }) : treasure || xp;
}

/** The loyalty reasons that name a secret throw's result (`applyLoyaltyOutcome`). */
const SECRET_REASONS = new Set(["fanatic", "grudging"]);

/**
 * A ledger entry with its words: the track, the reason and the toggle's
 * tooltip. A tampering entry is lifted by the Judge alone: its toggle has its
 * own words and is `locked` for any other seat, its tooltip the reason. A seat
 * that is not a Judge's reads no entry a secret loyalty result left, whose
 * reason is that result's name; its figure still counts.
 */
export function ledgerRows(record) {
  const judge = Boolean(game.user?.isGM);
  const shown = ledgerEntries(record).filter((e) => judge || e.track !== "loyalty" || !SECRET_REASONS.has(e.reason));
  return shown.map((e) => {
    const tampering = isTamperingEntry(e.track, e);
    const locked = tampering && !judge;
    const hint = tampering
      ? e.compensated ? "ACKS-HENCHMEN.ledger.liftedRestoreHint" : "ACKS-HENCHMEN.ledger.liftHint"
      : e.compensated ? "ACKS-HENCHMEN.ledger.restoreHint" : "ACKS-HENCHMEN.ledger.compensateHint";
    return {
      ...e,
      trackLabel: game.i18n.localize(`ACKS-HENCHMEN.ledger.track.${e.track}`),
      reasonLabel: localizeIf(reasonKey(e.track, e.reason), e.reason),
      stateLabel: game.i18n.localize(tampering ? "ACKS-HENCHMEN.service.lifted" : "ACKS-HENCHMEN.service.compensated"),
      doneTitle: game.i18n.localize(tampering ? "ACKS-HENCHMEN.ledger.liftedTag" : "ACKS-HENCHMEN.ledger.compensatedTag"),
      tampering,
      locked,
      toggleTitle: game.i18n.localize(locked ? "ACKS-HENCHMEN.ledger.tamperingLocked" : hint),
    };
  });
}

/** The events whose outcome and total are the Judges' alone: the secret loyalty and obedience throws. */
const SECRET_EVENT_TYPES = new Set(["loyaltyRoll", "obedienceRoll"]);

/** The event a Judge's dismissal from a loyalty result logs, whose note is that result's name. */
const DISMISSED_TYPE = "dismissed";

/**
 * The record's events, newest first, each with its words and its date. A seat
 * that is not a Judge's reads the secret throws as having happened, with their
 * outcome and total left off, and a dismissal without the result's name.
 */
export function eventRows(record, limit = EVENTS_SHOWN) {
  const judge = Boolean(game.user?.isGM);
  return (record?.events ?? [])
    .slice(-limit)
    .reverse()
    .map((e) => {
      const { outcome, rollTotal, ...open } = e;
      const hidden = !judge && SECRET_EVENT_TYPES.has(e.type);
      return {
        ...(hidden ? open : e),
        ...(!judge && e.type === DISMISSED_TYPE ? { note: "" } : {}),
        date: dateLabel(e.time),
        typeLabel: localizeIf(`ACKS-HENCHMEN.event.${e.type}`, e.type ?? ""),
        outcomeLabel: hidden ? "" : localizeIf(`ACKS-HENCHMEN.outcome.${e.outcome}`, e.outcome ?? ""),
      };
    });
}

/** The wage in force for a hireling, as `termsOf` decides it, with the ladder read for a henchman. */
export function termsFor(actor, record, retainer) {
  return wageTermsOf(actor, record, retainer, { shares: { treasure: importedShare("treasure") }, xpShare: xpShareOf(actor) });
}

/** The wage clock of one hireling, read at `currentTime` on the world's calendar. */
export function clockFor(record, currentTime = now()) {
  const lastPaid = record?.terms?.lastPaidTime ?? record?.hiredTime ?? null;
  return wageClock({
    lastPaid,
    now: currentTime,
    behind: lastPaid == null ? 0 : monthsBetween(lastPaid, currentTime),
    monthStart: monthStart(currentTime),
    nextMonthStart: nextMonthStart(currentTime),
    day: secondsPerDay(),
  });
}

/**
 * A summed score's tooltip: its parts as `[label, n]`, a note where the
 * score's range held the sum at `total`, and the page under `key`.
 */
function partsTip(parts, total, key) {
  const listed = parts.map(([label, n]) => `${label} ${signed(n)}`).join(" · ");
  const sum = parts.reduce((s, [, n]) => s + n, 0);
  return loc(key, { parts: sum === total ? listed : loc("tip.held", { parts: listed, total: signed(total) }) });
}

/** Where the wage in force came from, as `termsOf` names it, with the ladder's page where it was read. */
function wageTip(terms, { actor }) {
  if (terms.wageFrom === "sheet") return loc("tip.wageSheet");
  if (terms.wageFrom === "ladder") {
    return loc(actor.type === ACTOR_TYPE.monster ? "tip.wageHd" : "tip.wageLevel", {
      n: adapter.getWageLevel(actor),
      page: henchmanWageCite() ?? loc("tip.noPage"),
    });
  }
  return loc("tip.wageUnsetOther");
}

/**
 * The experience credited to a creature the system keeps none for, as the
 * row's figure and its tooltip: each source's points, named, adding up to the
 * figure. Null for a character, whose experience is its own sheet's field.
 * Nothing about advancing is read or shown.
 */
export function experienceView(actor) {
  if (!keepsExperienceOnFlag(actor)) return null;
  const { total, parts } = creditedExperience(actor);
  const listed = parts.map(([source, n]) => `${localizeIf(`${SERVICE_LANG_PREFIX}.xpFrom.${source}`, source)} ${n}`).join(" · ");
  return { value: String(total), tip: total ? loc("tip.experience", { parts: listed }) : loc("tip.experienceNone") };
}

/** The recorded scores, each named by the system's own short label (Will is its `wis`), then the page the roll's method is printed on. */
function scoresTip(scores) {
  const named = scores.map((v, i) => {
    const key = ROLLED_SCORES[i] === "wil" ? "wis" : ROLLED_SCORES[i];
    return `${game.i18n.localize(`ACKS.scores.${key}.short`)} ${v}`;
  }).join(" · ");
  return `${named} · ${loc("tip.scoresPage")}`;
}

/** The clock's one-line reading: behind, unset, or since and until. Blank where the calendar has no month to count to. */
export function clockLine(clock) {
  if (clock.unset) return loc("clockUnset");
  if (clock.behind > 0) return loc("clockBehind", { n: clock.behind });
  if (clock.untilDays == null) return "";
  return loc("clockLine", { since: clock.sinceDays, until: clock.untilDays });
}

/**
 * The Service panel's context for `actor`. `inService` false when the actor
 * serves nobody, and the template then renders its empty hint alone.
 * @param {Actor} actor the hireling
 * @param {{pins?: string[]}} viewer `pins` are the sheet's pinned roll ids, so the Loyalty and Morale rows show their star
 */
export function buildServicePanel(actor, { pins = [] } = {}) {
  const retainer = adapter.getRetainer(actor);
  if (!adapter.isInService(actor)) return { inService: false, emptyHint: loc("empty") };
  const record = actor.getFlag(MODULE_ID, FLAG_RECORD) ?? {};
  const employer = adapter.getManager(actor);
  const category = retainer.category || "henchman";
  const mods = employerLoyaltyMods(employer);
  const loyalty = loyaltyParts(record, mods, adapter.loyaltyBounds(actor.type), retainer.loyalty);
  // A blank figure shows nothing and points at the page that prints it.
  const loyaltyPage = blankLoyaltyCite();
  const morale = moraleParts(record, adapter.getMorale(actor), employerMoraleBase(employer), adapter.moraleBounds(actor.type));
  const moraleValue = signed(effectiveMoraleFor(actor));
  /** A score on the small scale beside its figure; none where the system leaves an end open. */
  const scoreScale = (/** @type {string} */ label, /** @type {number} */ on, /** @type {{min?: number|null, max?: number|null}} */ bounds) => {
    const steps = scoreSteps(bounds);
    return steps.length ? scaleOf({ label, steps, on, small: true }) : null;
  };
  const pending = Boolean(record.special?.pendingCalamity);

  const standing = {
    pending,
    loyalty: {
      value: loyalty.total === null ? "" : signed(loyalty.total),
      scale: loyalty.total === null ? null : scoreScale(game.i18n.localize("ACKS.Loyalty"), loyalty.total, adapter.loyaltyBounds(actor.type)),
      tip: loyalty.total === null
        ? loyaltyPage
        : partsTip([
            [loc("loyaltyStart"), loyalty.start],
            [loc("tip.permanents"), loyalty.permanents],
            [loc("loyaltyCha"), loyalty.cha],
            [loc("loyaltyPowers"), loyalty.powers],
          ], loyalty.total, "tip.loyalty"),
      pinned: pins.includes("loyalty"),
      parts: [
        loyalty.from === null
          ? { label: loc("loyaltyStart"), value: "", tip: loyaltyPage }
          : { label: loc("loyaltyStart"), value: signed(loyalty.start), tip: loc(loyalty.from === "sheet" ? "tip.startSheet" : "tip.start") },
        { label: loc("loyaltyPermanents", { n: loyalty.uncompensated }), value: signed(loyalty.permanents), tip: loc("tip.ledger") },
        { label: loc("loyaltyCha"), value: signed(loyalty.cha), tip: loc("tip.cha") },
        { label: loc("loyaltyPowers"), value: signed(loyalty.powers), tip: loc("tip.powers") },
      ],
    },
    morale: {
      value: moraleValue,
      scale: scoreScale(game.i18n.localize("ACKS.details.morale"), effectiveMoraleFor(actor), adapter.moraleBounds(actor.type)),
      tip: partsTip([
        [loc("tip.baseSheet"), morale.base],
        [loc("tip.permanents"), morale.permanents],
        [loc("loyaltyPowers"), morale.powers],
      ], morale.total, "tip.morale"),
      pinned: pins.includes("morale"),
      line: loc("moraleLine", { base: signed(morale.base), permanents: signed(morale.permanents), powers: signed(morale.powers) }),
    },
    obedience: { value: moraleValue, tip: loc("tip.obedience") },
  };

  const terms = termsFor(actor, record, retainer);
  const basisKey = terms.basis === "level" && actor.type === ACTOR_TYPE.monster ? "hd" : terms.basis;
  const clock = clockFor(record);
  const termsView = {
    wage: terms.wageUnset ? loc("wageUnset") : loc("wageValue", { gp: terms.wage }),
    wageTip: wageTip(terms, { actor }),
    wageUnset: terms.wageUnset,
    basis: loc(`wageBasis.${basisKey}`, { n: adapter.getWageLevel(actor) }),
    share: sameShare(terms.treasureShare, terms.xpShare)
      ? shareLabel(terms.treasureShare)
      : terms.treasureShare == null
        ? loc("shareXpOnly", { xp: shareLabel(terms.xpShare) })
        : terms.xpShare == null
          ? loc("shareTreasureOnly", { treasure: shareLabel(terms.treasureShare) })
          : loc("shareSplit", { treasure: shareLabel(terms.treasureShare), xp: shareLabel(terms.xpShare) }),
    shareTip: shareTip(terms),
    shareUnset: terms.treasureShare == null && terms.xpShare == null,
    // An unpaid signing bonus reads as owed on the row's face and in its tooltip.
    signingBonus: terms.signingOwed > 0 ? loc("signingOwedValue", { gp: terms.signingOwed }) : loc("gp", { gp: terms.signingBonus }),
    signingTip: terms.signingOwed > 0 ? loc("tip.signingOwed", { gp: terms.signingBonus || terms.signingOwed }) : loc("tip.signing"),
    signingOwed: terms.signingOwed > 0,
    signingControls: signingControls(terms, { isOwner: Boolean(actor.isOwner) }),
    signingWhere: record.settlementName
      ? loc(terms.signingOwed > 0 ? "signingOwedWhere" : "signingWhere", { where: record.settlementName })
      : "",
    arrears: loc("gp", { gp: terms.arrears }),
    arrearsTip: loc("tip.arrears"),
    arrearsOwed: terms.arrears > 0,
    clock,
    clockLine: clockLine(clock),
  };

  const hiredDate = dateLabel(record.hiredTime);
  const employerView = employer
    ? {
        name: employer.name,
        uuid: employer.uuid,
        line: employer.type === ACTOR_TYPE.character ? loc("employerLine", { level: classLevel(employer) }) : "",
        hired: record.settlementName
          ? loc("hiredAt", { where: record.settlementName, date: hiredDate })
          : hiredDate ? loc("hiredOn", { date: hiredDate }) : "",
        calamities: record.counters?.calamities ?? 0,
        calamitiesTip: loc("tip.calamities"),
        levelsGained: record.counters?.levelsGainedInService ?? 0,
        levelsGainedTip: loc("tip.levelsGained"),
        startLevel: record.counters?.startLevel ? loc("startLevel", { n: record.counters.startLevel }) : "",
        slot: slotOf(record, category),
      }
    : null;

  const rolled = rolledOf(record);
  return {
    inService: true,
    canCompensate: Boolean(actor.isOwner),
    pending,
    badge: serviceBadge(record),
    category: game.i18n.localize(`ACKS-HENCHMEN.category.${category}`),
    standing,
    terms: termsView,
    experience: experienceView(actor),
    employer: employerView,
    ledger: ledgerRows(record),
    events: eventRows(record),
    eventsLink: olderEvents(actor),
    eventsNote: loc("eventsNote", { n: EVENTS_SHOWN }),
    rolled: rolled.any
      ? {
          scores: rolled.scores ? rolled.scores.join(" · ") : "",
          scoresTip: rolled.scores ? scoresTip(rolled.scores) : "",
          rolledTip: rolled.judgePick ? loc("tip.judgePick") : loc("tip.rolled"),
          classLevel: [rolled.judgePick ? loc("judgePick") : rolled.classKey, rolled.level != null ? rolled.level : ""].filter((x) => x !== "").join(" · "),
          pickClass: offersClassPick(rolled, actor.system?.details?.class, { isOwner: Boolean(actor.isOwner) }),
          template: rolled.template,
          hp: hitPointsView(rolled),
        }
      : null,
  };
}

/**
 * The Recorded rolls' hit-point row: the maximum rolled at hire with each
 * level's roll in its tooltip, a blank value with what was missing in the
 * tooltip, or that the class was the Judge's to pick.
 * Null where the record holds neither.
 */
function hitPointsView(rolled) {
  if (rolled.hpRoll != null) {
    const steps = rolled.hpSteps.map((s) => loc("hpStep", { level: s.level, formula: s.formula, total: s.total })).join(" · ");
    return { value: String(rolled.hpRoll), unset: false, tip: loc("tip.hpRolled", { steps }) };
  }
  if (!rolled.hpUnrolled) return null;
  if (rolled.hpUnrolled === "judgePick") return { value: loc("hpJudgePick"), unset: true, tip: loc("tip.hpJudgePick") };
  return {
    value: "",
    unset: true,
    tip: loc(rolled.hpUnrolled === "noDice" ? "tip.hpNoDice" : "tip.hpNoClass", { class: rolled.classKey || "—" }),
  };
}

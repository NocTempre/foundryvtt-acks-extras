// @ts-check
/* global ChatMessage */
/**
 * The Campaign income press on the character sheet's Class tab: a click turns
 * each month that has ended into experience and posts what it was worked from; a
 * right click opens one month's figures. What the world recorded comes from the
 * features that keep it, each a service named `campaign-income.<feature>`; the
 * rest is typed. The character keeps what each month has given, so a month
 * pressed twice gives only what was earned since.
 */
import { creditExperience } from "../lib/experience.mjs";
import { beforeBonus } from "../formation/xp-limit.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { experienceTable } from "../lib/monster-xp.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import * as services from "../lib/services.mjs";
import { isRecord } from "../lib/sheet-rows.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { hirelingKind } from "../lib/actor-read.mjs";
import { dateLabel, monthStart } from "../lib/world-time.mjs";
import { henchmanWage } from "../henchmen/rules/wages.mjs";
import { INCOME_KEYS, MONTH_KEYS, VENTURE_KEYS, WHOLE_KEYS, byMonth, cleanRecord, endedMonths, movedFigures, taughtBy, thresholdAt, withMonth } from "./campaign-xp-logic.mjs";
import { classesSets, refuseUnloaded } from "./rules.mjs";
import { withXpBonus, xpBonusForAsync } from "./xp-bonus.mjs";

/** @typedef {import("./campaign-xp-logic.mjs").Figures} Figures */
/** @typedef {import("./campaign-xp-logic.mjs").Income} Income */
/** @typedef {import("./campaign-xp-logic.mjs").Rates} Rates */
/** @typedef {import("./campaign-xp-logic.mjs").CampaignRecord} CampaignRecord */
/** @typedef {import("./campaign-xp-logic.mjs").Taught} Taught */
/** @typedef {{bonus: number, source: string | null}} Adjustment */
/** @typedef {Actor.Stored & import("../lib/experience.mjs").ExperienceActor & {system: {details: {level: number}}}} Learner */
/** @typedef {{figures: Figures, given: number, xp: number | null}} Said a month as the board answers it: `given` is what it has taught already, `xp` a gain typed over the worked one */
/** @typedef {{at: number, figures: Figures, taught: Taught, given: number, xp: number}} Settled */

const LANG_PREFIX = "ACKS-CLASSES.campaign";
const loc = makeLoc(LANG_PREFIX);

/** The flag that holds a character's months. */
const FLAG = "campaignXp";

/** What each degree of breakthrough gives, as a multiple of the research cost: the middle one is the cost itself. */
const breakthroughTimes = (/** @type {{minorTimes?: number, furthestTimes?: number}} */ { minorTimes = 0, furthestTimes = 0 }) => [0, minorTimes, 1, furthestTimes];

/** What a service that knows a character's income is named by. */
const SERVICE = "campaign-income.";

/** The imported figures and the wage a vassal henchman's hire comes to, loaded as a press begins. */
const campaign = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (/** @type {Record<string, unknown>} */ (classesSets)["campaign"]);

/**
 * Everything the world recorded a character earning.
 * @param {Learner} actor
 * @returns {Income[]}
 */
function incomesOf(actor) {
  const rates = experienceTable("campaignXp");
  const times = breakthroughTimes(isRecord(rates) ? rates : {});
  return services.names().filter((name) => name.startsWith(SERVICE)).flatMap((name) => {
    const { of } = /** @type {{of?: (actor: Actor.Stored) => Income[]}} */ (services.get(name) ?? {});
    return (of?.(actor) ?? []).map(({ key, at, gp, degree }) => ({ key, at, gp: degree === undefined ? gp : gp * (times[degree] ?? 0) }));
  });
}

/** This month's first second and the last month's, or null in a world whose calendar has no months. */
function monthsNow() {
  const current = monthStart(game.time.worldTime);
  const last = current === null ? null : monthStart(current - 1);
  return current === null || last === null ? null : { current, last };
}

/**
 * What the world came to in each month, a vassal henchman's wage beside a domain's income.
 * @param {Learner} actor
 * @returns {Map<number, Figures>}
 */
function workedMonths(actor) {
  const months = byMonth(incomesOf(actor), monthStart);
  const wage = hirelingKind(actor) === "henchman" ? Number(/** @type {unknown} */ (henchmanWage(levelOf(actor)))) : 0;
  if (wage > 0) for (const figures of months.values()) if (figures["domain"]) figures["wage"] = wage;
  return months;
}

const levelOf = (/** @type {Learner} */ actor) => actor.system.details.level || 0;

const recordOf = (/** @type {Learner} */ actor) => cleanRecord(actor.getFlag(/** @type {never} */ (MODULE_ID), /** @type {never} */ (FLAG)));

/**
 * What a character's figures are worked with, read as the character stands now.
 * @param {Learner} actor
 */
function bookFor(actor) {
  const rates = /** @type {unknown} */ (experienceTable("campaignXp"));
  return {
    threshold: thresholdAt(experienceTable("campaignThreshold"), levelOf(actor)),
    rates: /** @type {Rates} */ (isRecord(rates) ? rates : {}),
    henchman: hirelingKind(actor) === "henchman",
  };
}

/** The month's name for a card or a board. */
const monthLabel = (/** @type {number} */ at) => loc("month", { date: dateLabel(at) });

/**
 * Give a month's experience and keep what it has given.
 * @param {Learner} actor
 * @param {number} at
 * @param {Said} said
 * @param {{worked: Figures, adjustment: Adjustment}} from
 * @returns {Promise<Settled>}
 */
async function settle(actor, at, { figures, given, xp: typed }, { worked, adjustment: { bonus, source } }) {
  const taught = taughtBy(figures, bookFor(actor));
  const due = Math.max(0, taught.xp - given);
  const xp = typed ?? withXpBonus(due, bonus);
  await actor.setFlag(/** @type {never} */ (MODULE_ID), /** @type {never} */ (FLAG), /** @type {never} */ (withMonth(recordOf(actor), { at, paid: Math.max(taught.xp, given), typed: movedFigures(figures, worked) })));
  // The system adds the sheet's own percentage to what it is handed.
  await creditExperience(actor, source === "tweaks" ? beforeBonus({ xp, bonus }) : xp, { source: "campaign" });
  return { at, figures, taught, given, xp };
}

/** The figures of a month in words, those that are nothing left out. */
function figuresText(/** @type {Figures} */ figures) {
  return [...INCOME_KEYS, ...VENTURE_KEYS, ...WHOLE_KEYS].filter((key) => figures[key]).map((key) => loc(`line.${key}`, { n: gpText(figures[key] ?? 0) })).join(" · ");
}

/**
 * Post what the months came to.
 * @param {Learner} actor
 * @param {Settled[]} settled
 * @param {Adjustment} adjustment
 */
async function post(actor, settled, { bonus }) {
  const missing = new Set(settled.flatMap(({ taught }) => taught.missing));
  const content = renderRollCard({
    title: loc("card.title"),
    subtitle: actor.name,
    labels: { name: loc("card.month"), total: loc("card.income"), target: loc("card.threshold") },
    sections: [{
      rows: settled.map(({ at, figures, taught, given, xp }) => ({
        name: monthLabel(at),
        detail: [figuresText(figures), given > 0 ? loc("card.given", { n: String(given) }) : ""].filter(Boolean).join(" · "),
        total: gpText(Math.round(taught.income)),
        targetText: taught.threshold === null ? "—" : gpText(taught.threshold),
        outcome: loc("card.gained", { n: String(xp) }),
      })),
    }],
    lines: [bonus === 0 ? "" : loc("card.bonus", { n: `${bonus > 0 ? "+" : ""}${bonus}` }), missing.size > 0 ? loc("card.missing") : "", loc("cite")].filter(Boolean),
  });
  await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor }) });
}

/**
 * The board of one month: what the world came to, each figure a hand's to change, and the gain typed over the worked one.
 * @param {Learner} actor
 * @param {number} at
 * @param {{worked: Figures, open: Figures, given: number}} month
 * @returns {Promise<Said | null>} null when closed or saved
 */
function askMonth(actor, at, { worked, open, given }) {
  const row = (/** @type {string} */ key, /** @type {number | null} */ value, placeholder = "") =>
    `<div class="form-group"><label for="campaign-${key}">${esc(loc(`board.${key}`))}</label><input type="number" id="campaign-${key}" name="${key}" step="any" min="0" value="${value ?? ""}" placeholder="${esc(placeholder)}"></div>`;
  const rows = (/** @type {readonly string[]} */ keys) => keys.map((key) => row(key, open[key] ?? null, "0")).join("");
  const group = (/** @type {string} */ name, /** @type {string} */ inner) => `<fieldset><legend>${esc(loc(`board.${name}`))}</legend>${inner}</fieldset>`;
  const taught = taughtBy(open, bookFor(actor));
  return askBoard({
    title: loc("boardTitle", { month: monthLabel(at), name: actor.name }),
    content: [
      `<p class="hint">${esc(loc("boardHint"))}</p>`,
      group("income", rows(INCOME_KEYS.filter((key) => key !== "profit"))),
      group("venture", rows(["profit", ...VENTURE_KEYS])),
      group("whole", rows(WHOLE_KEYS)),
      group("result", row("threshold", open["threshold"] ?? null, loc("board.noThreshold")) + row("given", given) + row("xp", null, String(Math.max(0, taught.xp - given)))),
      `<p class="hint">${esc(loc("cite"))}</p>`,
    ].join(""),
    once: { label: loc("once"), icon: "fa-solid fa-star" },
    read: (valueOf) => {
      const threshold = numOrNull(valueOf("threshold"));
      const said = Object.fromEntries(MONTH_KEYS.filter((key) => key !== "threshold").map((key) => [key, Math.max(0, numOrNull(valueOf(key)) ?? 0)]));
      const gain = numOrNull(valueOf("xp"));
      return { figures: { ...said, ...(threshold === null ? {} : { threshold }) }, given: Math.max(0, numOrNull(valueOf("given")) ?? 0), xp: gain === null ? null : Math.max(0, Math.trunc(gain)) };
    },
    save: async ({ figures, given: paid }) => {
      await actor.setFlag(/** @type {never} */ (MODULE_ID), /** @type {never} */ (FLAG), /** @type {never} */ (withMonth(recordOf(actor), { at, paid, typed: movedFigures(figures, worked) })));
    },
  });
}

/** The months of a character as a press finds them. */
function standingOf(/** @type {Learner} */ actor, /** @type {{current: number, last: number}} */ now) {
  const worked = workedMonths(actor);
  const record = recordOf(actor);
  const at = (/** @type {number} */ start) => {
    const kept = record.months.find((row) => row.at === start);
    const world = worked.get(start) ?? {};
    return { worked: world, open: { ...world, ...kept?.typed }, given: kept?.paid ?? 0, isNew: !kept };
  };
  return { at, ended: endedMonths(worked, record, now) };
}

/** Turn the ended months into experience: a click for every one with something new, a right click for one, its figures first. */
const pressCampaign = campaign.command(
  /**
   * @param {Learner} actor
   * @param {Event} event
   */
  async (actor, event) => {
    if (!actor.isOwner) return;
    const now = monthsNow();
    if (now === null) {
      notifyGuidance("warn", loc("noCalendar"));
      return;
    }
    const { at: monthAt, ended } = standingOf(actor, now);
    const adjustment = /** @type {Adjustment} */ (await xpBonusForAsync(actor));
    const book = bookFor(actor);
    const fresh = ended.filter((start) => {
      const { open, given, isNew } = monthAt(start);
      const taught = taughtBy(open, book);
      return taught.xp > given || (isNew && taught.income > 0);
    });
    /** @type {Settled[]} */
    const settled = [];
    if (asksBoard(event)) {
      const start = fresh[0] ?? now.last;
      const month = monthAt(start);
      const threshold = month.open["threshold"] ?? book.threshold;
      const printed = { ...month.worked, ...(book.threshold === null ? {} : { threshold: book.threshold }) };
      const said = await askMonth(actor, start, { worked: printed, given: month.given, open: { ...month.open, ...(threshold === null ? {} : { threshold }) } });
      if (said !== null) settled.push(await settle(actor, start, said, { worked: printed, adjustment }));
    } else {
      for (const start of fresh) {
        const { worked, open, given } = monthAt(start);
        settled.push(await settle(actor, start, { figures: open, given, xp: null }, { worked, adjustment }));
      }
      if (settled.length === 0) notifyGuidance("info", loc("nothing"));
    }
    if (settled.length > 0) await post(actor, settled, adjustment);
  },
  { refuse: refuseUnloaded(undefined) },
);

/** The Class tab's press, by its `data-action`; AppV2 calls it with the sheet as `this`. */
export const CAMPAIGN_ACTIONS = {
  campaignXp: rollAction(/** @type {(this: {actor: Learner}, event: Event) => unknown} */ (function campaignXp(event) {
    return pressCampaign(this.actor, event);
  })),
};

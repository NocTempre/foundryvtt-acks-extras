// @ts-check
/* global ChatMessage, Roll */
/**
 * What a character's proficiencies earn between adventures (RR pp. 111-117):
 * the rows under the purse on the Equipment tab, and the press that pays one.
 *
 * The figures are the `earnings` table's, by the rank the character holds. A
 * click works one span and puts the gold in the purse; a right click opens the
 * figures first, and what it saves stays on the proficiency. No time passes:
 * the calendar is the Judge's.
 */
import { abilitiesNamed, rankOf } from "../../lib/capabilities.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { mintCoin } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { postInChatMode } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { traceLine } from "../../lib/roll-dialog.mjs";
import { optTable } from "../../lib/tables.mjs";
import { askBoard, asksBoard, keepEntry, rollAction, savedEntry } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { ACTOR_TYPE, slug } from "../../lib/vocab.mjs";
import { henchmenSets, refuseSay } from "../rules.mjs";

/** @typedef {{proficiency: string, unit?: string, rank1?: string | null, rank2?: string | null, rank3?: string | null, each?: boolean}} EarningsRow */
/** @typedef {{id: string, name: string, update: (changes: object) => Promise<unknown>}} Proficiency */
/** @typedef {{item: Proficiency, rank: number, unit: string, gp: string}} Earner `gp` is the gold a span earns, a figure or dice; blank where nothing states it. */
/** @typedef {{gp: string, spans: number, percent: number, purse: boolean}} Work What a press is worked with; `percent` is what a crew under it adds. */
/** @typedef {{actor: Actor.Stored}} Sheet */
/** @typedef {(this: Sheet, event: Event, target: HTMLElement) => unknown} Press */

const LANG_PREFIX = "ACKS-HENCHMEN.earn";
const loc = makeLoc(LANG_PREFIX);

/** The name a proficiency's saved figures are kept under. */
const KEPT = "earnings";

/** The most spans one press works. */
const MOST_SPANS = 60;

/** The tables the figures read, loaded as a press begins. */
const pay = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["pay"]);

/**
 * The gold a span earns at a rank; the last rank stated stands for those above it.
 * @param {EarningsRow} row
 * @param {number} rank
 * @returns {string}
 */
function goldAt({ rank1, rank2, rank3, each }, rank) {
  if (each) return rank1 ? Array.from({ length: rank }, () => rank1).join(" + ") : "";
  return [rank1, rank2, rank3].slice(0, rank).findLast(Boolean) ?? "";
}

/**
 * The proficiencies a character earns by, each name once.
 * @param {Actor.Stored} actor
 * @returns {Earner[]}
 */
function earnersOf(actor) {
  const table = /** @type {{rows?: EarningsRow[]} | null} */ (optTable("wages", "earnings"));
  /** @type {Map<string, Earner>} */
  const found = new Map();
  for (const row of table?.rows ?? []) {
    for (const held of row.proficiency ? abilitiesNamed(/** @type {never} */ (actor), row.proficiency) : []) {
      const item = /** @type {Proficiency} */ (/** @type {unknown} */ (held));
      if (found.has(slug(item.name))) continue;
      const rank = rankOf(/** @type {never} */ (actor), held);
      found.set(slug(item.name), { item, rank, unit: row.unit ?? "month", gp: goldAt(row, rank) });
    }
  }
  return [...found.values()];
}

/**
 * What a click works with: the table's figure, then what was saved on the proficiency.
 * @param {Earner} earner
 * @returns {Work}
 */
function standing({ item, gp }) {
  const kept = savedEntry(item, KEPT);
  return { gp: typeof kept?.["gp"] === "string" ? kept["gp"] : gp, spans: 1, percent: numOrNull(kept?.["percent"]) ?? 0, purse: true };
}

/**
 * The section's data; null where the character holds nothing that earns.
 * @param {Actor.Stored} actor
 */
export function buildEarningsSection(actor) {
  const earners = actor.type === ACTOR_TYPE.character ? earnersOf(actor) : [];
  if (earners.length === 0) return null;
  return {
    editable: actor.isOwner,
    rows: earners.map((earner) => {
      const { gp, percent } = standing(earner);
      const rate = gp ? loc("rate", { gp, unit: loc(`unit.${earner.unit}`) }) : loc("noFigure");
      return { id: earner.item.id, name: earner.item.name, line: [loc("rank", { n: String(earner.rank) }), rate, percent ? loc("crew", { percent: String(percent) }) : ""].filter(Boolean).join(" · ") };
    }),
  };
}

/**
 * The board of one proficiency's work.
 * @param {Earner} earner
 * @returns {Promise<Work | null>} null when closed or saved
 */
function askWork(earner) {
  const open = standing(earner);
  const row = (/** @type {string} */ key, /** @type {string} */ input) => `<div class="form-group"><label for="earn-${key}">${esc(loc(`board.${key}`, { unit: loc(`unit.${earner.unit}`) }))}</label>${input}</div>`;
  return askBoard({
    title: loc("boardTitle", { name: earner.item.name }),
    content: [
      `<p class="hint">${esc(loc("boardHint"))}</p>`,
      row("gp", `<input type="text" id="earn-gp" name="gp" value="${esc(open.gp)}">`),
      row("spans", `<input type="number" id="earn-spans" name="spans" min="1" max="${MOST_SPANS}" step="1" value="${open.spans}">`),
      row("percent", `<input type="number" id="earn-percent" name="percent" step="1" value="${open.percent}">`),
      row("purse", '<input type="checkbox" id="earn-purse" name="purse" checked>'),
    ].join(""),
    once: { label: loc("once"), icon: "fa-solid fa-coins" },
    read: (valueOf) => {
      const gp = valueOf("gp");
      const spans = Math.trunc(numOrNull(valueOf("spans")) ?? 1);
      return { gp: typeof gp === "string" ? gp.trim() : "", spans: Math.min(MOST_SPANS, Math.max(1, spans)), percent: numOrNull(valueOf("percent")) ?? 0, purse: valueOf("purse") === "1" };
    },
    save: async ({ gp, percent }) => {
      const changed = { ...(gp && gp !== earner.gp ? { gp } : {}), ...(percent === 0 ? {} : { percent }) };
      await keepEntry(earner.item, KEPT, null);
      if (Object.keys(changed).length > 0) await keepEntry(earner.item, KEPT, changed);
    },
  });
}

/** Work a proficiency for its keep: a click for one span, a right click asks the board first. */
const pressEarn = pay.command(
  /**
   * @param {Actor.Stored} actor
   * @param {string} id
   * @param {Event} event
   */
  async (actor, id, event) => {
    const earner = earnersOf(actor).find(({ item }) => item.id === id);
    if (!earner || !actor.isOwner) return;
    const work = asksBoard(event) ? await askWork(earner) : standing(earner);
    if (work === null) return;
    // The page's exploding die is written with a mark Foundry's parser reads as an x.
    const span = work.gp.replaceAll("!", "x");
    if (!span || !Roll.validate(span)) {
      notifyGuidance("warn", loc("notUsable"));
      return;
    }
    const roll = await new Roll(Array.from({ length: work.spans }, () => `(${span})`).join(" + ")).evaluate();
    const gold = Math.max(0, Math.round(roll.total * (100 + work.percent)) / 100);
    if (work.purse) await mintCoin(/** @type {never} */ (actor), gold);
    const unit = loc(`unit.${earner.unit}`);
    const detail = [loc("rank", { n: String(earner.rank) }), loc("rate", { gp: work.gp, unit }), loc("worked", { n: String(work.spans), unit }), work.percent ? loc("crew", { percent: String(work.percent) }) : ""].filter(Boolean).join(" · ");
    const content = renderRollCard({
      title: loc("card", { name: earner.item.name }),
      subtitle: actor.name,
      sections: [{ rows: [{ name: actor.name, detail, trace: roll.dice.length > 0 ? traceLine(roll) : "", total: `${gpText(gold)} gp`, outcome: loc(work.purse ? "paid" : "unpaid") }] }],
      lines: [loc("cite")],
    });
    await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor }) });
  },
  { refuse: refuseSay },
);

/** @type {Record<string, Press | {handler: Press, buttons: number[]}>} The section's press, by its `data-action`; AppV2 calls it with the sheet as `this`. */
export const EARNINGS_ACTIONS = {
  earnKeep: rollAction(/** @type {Press} */ (function earnKeep(event, target) {
    return pressEarn(this.actor, /** @type {HTMLElement | null} */ (target.closest("[data-earner]"))?.dataset["earner"] ?? "", event);
  })),
};

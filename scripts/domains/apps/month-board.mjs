// @ts-check
/* global game */
/**
 * The presses of a domain's month: a click runs it, a right click opens every
 * figure of it first.
 */
import { LANG_PREFIX, MONTH_RELIGIONS } from "../constants.mjs";
import { EXPENSE_KEYS, REVENUE_KEYS, domainMonth, figureName, monthBlank, monthSet, openDomainMonth, runMonth, sourceOf, workedLedger } from "../month.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { elementOf, escape as esc, makeLoc, numOrNull, replaced } from "../../lib/util.mjs";
import { dateLabel } from "../../lib/world-time.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../month.mjs").Edits} Edits */

const MONTH_PREFIX = `${LANG_PREFIX}.month`;
const loc = makeLoc(MONTH_PREFIX);

/**
 * The board, open on the month's figures. A figure typed stands in for the
 * worked-out one and those after it follow; one cleared is worked out or rolled.
 * @param {DomainActor} domain
 * @returns {Promise<Edits | null>} null when nothing is to be run
 */
async function askMonth(domain) {
  /** @type {Edits} */
  let edits = { ...domain.system.month.edits };
  const opened = domainMonth(domain, edits);
  const groups = [
    { title: "revenue", keys: [...REVENUE_KEYS] },
    { title: "expenses", keys: [...EXPENSE_KEYS, "worn", ...opened.loans.map((loan) => loan.id)] },
    { title: "growth", keys: opened.pops.map((pop) => pop.id) },
    { title: "morale", keys: ["base", "modifier", "natural", "morale", "challenger"] },
  ];
  const text = (/** @type {number | null | undefined} */ n) => (n === null || n === undefined ? "" : gpText(n));
  const row = (/** @type {string} */ key) => {
    const figure = opened.figures[key];
    if (!figure) return "";
    return `<div class="form-group"><label for="month-${esc(key)}">${esc(figureName(key, [...opened.pops, ...opened.loans]))}</label>
      <input type="number" id="month-${esc(key)}" name="${esc(key)}" step="any" value="${text(figure.value)}">
      <p class="hint" data-source="${esc(key)}">${esc(sourceOf(figure))}</p></div>`;
  };
  return askBoard({
    title: loc("boardTitle", { name: domain.name }),
    content: `<p class="hint">${esc(loc("boardHint"))}</p>${groups.map(({ title, keys }) => `<fieldset><legend>${esc(loc(`group.${title}`))}</legend>${keys.map((key) => row(key)).join("")}</fieldset>`).join("")}`,
    read: () => edits,
    save: async (said) => {
      await domain.update(/** @type {never} */ ({ "system.month.edits": replaced(said) }));
    },
    render: (_event, dialog) => {
      const root = elementOf(dialog.element);
      root?.addEventListener("input", (event) => {
        const target = /** @type {HTMLInputElement} */ (event.target);
        if (!Object.hasOwn(opened.figures, target.name)) return;
        const typed = numOrNull(target.value);
        const { [target.name]: _cleared, ...others } = edits;
        edits = typed === null ? others : { ...others, [target.name]: typed };
        for (const figure of Object.values(domainMonth(domain, edits).figures)) {
          const input = /** @type {HTMLInputElement | null} */ (root.querySelector(`input[name="${figure.key}"]`));
          if (input && input !== target && edits[figure.key] === undefined) input.value = text(figure.value);
          const source = root.querySelector(`[data-source="${figure.key}"]`);
          if (source) source.textContent = sourceOf(figure);
        }
      });
    },
  });
}

/**
 * Where the open month stands against the calendar, in words; "" where nothing is due.
 * @param {ReturnType<typeof openDomainMonth>} open
 * @returns {string}
 */
function monthNote({ run, behind }) {
  if (run) return loc("already");
  return behind > 0 ? loc("behind", { n: String(behind) }) : "";
}

/** The fields of the month on its Events page, which most months leave alone. */
const EVENTS = Object.freeze(/** @type {const} */ (["repressGp", "occupiedMonths", "pillaged", "religion", "calamity", "vagaryMorale", "blessedGp", "sacred", "sacredMonths", "growthBands"]));

/**
 * What the sheet draws of the open month and of those run, over the tables as they stand.
 * @param {DomainActor} domain
 */
export function monthView(domain) {
  const { month, months } = domain.system;
  const { tributeIn, tributeOut, duties } = workedLedger(domain);
  const saved = Object.keys(month.edits).length;
  return {
    banditsCite: "RR 350",
    // A question that has nothing to ask about is not drawn.
    townInvests: month.urbanInvestGp !== null || domain.system.holdings.some(({ role }) => role === "settlement"),
    vagaryAsked: game.user.isGM && (month.recruiting || month.vagary !== ""),
    blank: monthBlank() ? loc("blank") : "",
    note: monthNote(openDomainMonth(domain)),
    told: EVENTS.filter((key) => Boolean(month[key])).length,
    changed: saved > 0 ? loc("changed", { n: String(saved) }) : "",
    tributeWorked: tributeOut.worked ? gpText(tributeOut.gp) : "",
    duties: duties.map(({ label, gp }) => ({ label, gp: gpText(gp) })),
    tributeLost: tributeIn.paid > tributeIn.total ? loc("tributeLost", { paid: gpText(tributeIn.paid) }) : "",
    religionOptions: MONTH_RELIGIONS.map((value) => ({ value, label: loc(`religion.${value || "none"}`), selected: value === month.religion })),
    past: [...months].toReversed().map((row) => ({
      id: row.id,
      when: dateLabel(row.at),
      income: gpText((row.revenueGp ?? 0) - (row.expensesGp ?? 0)),
      spent: gpText(row.spentGp),
      treasury: gpText(row.treasuryGp),
      families: String((row.peasants ?? 0) + (row.urban ?? 0)),
      morale: String(row.morale ?? ""),
    })),
  };
}

/** Run the month on a click; on a right click ask the board first. A month already run asks before it is run again. */
export const pressMonth = monthSet.command(
  /**
   * @param {DomainActor} domain
   * @param {Event} event
   */
  async (domain, event) => {
    const edits = asksBoard(event) ? await askMonth(domain) : domain.system.month.edits;
    if (edits === null) return;
    if (openDomainMonth(domain).run && !(await confirmDelete({ title: loc("againTitle"), text: loc("again", { name: domain.name }), yes: loc("run"), always: true }))) return;
    await runMonth(domain, edits);
  },
);

/** @typedef {{actor: DomainActor, isEditable: boolean, submit: () => Promise<unknown>}} Sheet */

/** The month's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const MONTH_ACTIONS = {
  /** What is being typed is kept before the month reads it. */
  runMonth: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function runMonthPress(event) {
    if (!game.user.isGM) return;
    await this.submit();
    await pressMonth(this.actor, event);
  })),
  /**
   * Take a past month off the list; what it did to the domain stands.
   * @this {Sheet}
   * @param {Event} _event
   * @param {HTMLElement} target
   */
  async monthDelete(_event, target) {
    const id = target.dataset["id"];
    if (!this.isEditable || !(await confirmDelete({ text: loc("removeRow") }))) return;
    const { actor } = this;
    await inTurn(actor, async () => {
      await actor.update(/** @type {never} */ ({ "system.months": actor.system.months.filter((row) => row.id !== id) }));
    });
  },
};

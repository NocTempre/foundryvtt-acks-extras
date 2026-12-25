// @ts-check
/* global foundry */
/**
 * Living expenses on the character sheet's Equipment tab: the section's data,
 * its presses, and the windows they open (the override board, one expense, and
 * the picker that adds household staff from the roster).
 */
import { classLevel, hirelingsOf } from "../../lib/actor-read.mjs";
import { askOne } from "../../lib/ask.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { sinkCoin } from "../../lib/money.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { elementOf, escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { FLAG_RECORD, MODULE_ID } from "../constants.mjs";
import { getRetainer } from "../acks-adapter.mjs";
import { ladderCite, ledgerOf, lineTip, livesOnOwn, livingCite, livingMonth, livingOn, openMonth, printedFigures, settleMonth, standardOf, writeLedger } from "../engine/living-expenses.mjs";
import { BOARD_FIGURES, EXPENSE_KINDS } from "../rules/living-expenses.mjs";
import { henchmenSets, refuseSay } from "../rules.mjs";
import { daysUntil } from "../time.mjs";
import { wageTermsOf } from "../wage-figure.mjs";

/** @typedef {import("../rules/living-expenses.mjs").ExpenseLine} ExpenseLine */
/** @typedef {import("../rules/living-expenses.mjs").LivingEdits} LivingEdits */
/** @typedef {import("../rules/living-expenses.mjs").Purse} Purse */
/** @typedef {{actor: Actor.Stored}} Sheet */
/** @typedef {(this: Sheet, event: Event, target: HTMLElement) => unknown} Press */

const LANG_PREFIX = "ACKS-HENCHMEN.living";
const loc = makeLoc(LANG_PREFIX);

/** The tables the figures read, loaded as a press begins. */
const pay = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["pay"]);

/**
 * What the section redraws for as the clock runs; null where it is not drawn.
 * @param {Actor.Stored} actor
 * @returns {string | null}
 */
export function livingClockKey(actor) {
  if (!livingOn() || !livesOnOwn(actor)) return null;
  const { settled, behind, endsAt } = openMonth(actor);
  return [settled, behind, endsAt === null ? "" : daysUntil(endsAt)].join("|");
}

/**
 * The rule's note: how the open month stands against the calendar.
 * @param {ReturnType<typeof openMonth>} open
 * @returns {string}
 */
function monthNote({ settled, behind, endsAt }) {
  if (behind > 0) return loc("behind", { n: String(behind) });
  if (endsAt === null) return "";
  return loc(settled ? "settledNote" : "monthEnds", { days: String(daysUntil(endsAt)) });
}

/**
 * The section's data; null where the world keeps no living expenses or the
 * character is kept by an employer.
 * @param {Actor.Stored} actor
 * @param {{editing?: boolean}} [seat] whether its entries may be changed; the month is settled either way
 */
export function buildLivingSection(actor, { editing = true } = {}) {
  if (!livingOn() || !livesOnOwn(actor)) return null;
  const month = livingMonth(actor);
  const { figures, lines, printed, edits } = month;
  const open = openMonth(actor);
  const { seen } = ledgerOf(actor);
  const { expected, asItStands: stands } = figures;
  const pct = (/** @type {number} */ gp) => (expected === null || expected <= 0 ? 0 : Math.round(Math.max(0, Math.min(100, (gp / expected) * 100))));
  const face = expected === null ? loc("settleBlank") : loc("settle", { gp: gpText(figures.take) });
  const changed = BOARD_FIGURES.filter((key) => edits[key] !== undefined).map((key) => loc(`board.${key}`));
  return {
    editing: actor.isOwner && editing,
    note: monthNote(open),
    late: open.behind > 0,
    settle: open.settled || !actor.isOwner ? "" : face,
    settleTip: loc("settleTip"),
    summary: expected === null
      ? loc("noLadder", { cite: ladderCite() })
      : loc("summary", { paid: gpText(stands.counted), due: gpText(figures.due), expected: gpText(expected), level: String(figures.level) }),
    summaryTip: loc("tip.expected", { level: String(figures.level), cite: ladderCite() }),
    stands: open.settled || stands.seen === null ? "" : loc("stands", { level: String(stands.seen) }),
    standsTip: loc("tip.seen", { cite: ladderCite() }),
    standard: standardOf(figures.counted) ? loc("standard", { standard: standardOf(figures.counted) }) : "",
    paidPct: pct(stands.counted),
    duePct: pct(Math.min(figures.counted, stands.counted + figures.due)) - pct(stands.counted),
    changed: changed.length > 0 ? loc("changed", { figures: changed.join(", ") }) : "",
    lines: lines.map((line) => ({
      id: line.id,
      name: line.name || loc(`kind.${line.kind}`),
      line: [line.name ? loc(`kind.${line.kind}`) : "", line.count === 1 || line.figures.each === null ? "" : `${line.count} × ${gpText(line.figures.each)} gp`].filter(Boolean).join(" · "),
      often: loc(line.monthly ? "monthly" : "once"),
      amount: line.figures.each === null ? "" : gpText(line.figures.amount),
      tip: lineTip(line, printed),
      purse: loc(`purse.${line.purse}`),
      purseTip: loc(`purseTip.${line.purse}`),
    })),
    everyday: figures.everyday > 0 ? loc("everydayNote", { gp: gpText(figures.everyday) }) : "",
    seen: seen === null ? "" : loc("seen", { level: String(seen.level) }),
    seenTip: seen === null ? "" : loc("tip.seenLast", { gp: gpText(seen.counted), level: String(classLevel(actor)), cite: ladderCite() }),
  };
}

/* ------------------------- the override board ------------------------- */

/**
 * The line under a board figure that says where it comes from.
 * @param {string} key
 * @param {ReturnType<typeof livingMonth>} month
 * @returns {string}
 */
function boardSource(key, { figures, own }) {
  const cites = { cite: livingCite(), ladder: ladderCite() };
  return loc(`source.${key}`, { ...cites, own: String(own), level: String(figures.level), counted: gpText(figures.counted) });
}

/**
 * A figure as a board field holds it.
 * @param {number | null} n
 * @returns {string}
 */
const fieldText = (n) => (n === null ? "" : gpText(n));

/**
 * The board, open on the figures as they stand. A figure typed stands in for the
 * worked-out one and those after it follow; one cleared is worked out again.
 * @param {Actor.Stored} actor
 * @returns {Promise<LivingEdits | null>} null when nothing is to be settled
 */
async function askLiving(actor) {
  /** @type {LivingEdits} */
  let edits = { ...ledgerOf(actor).edits };
  const month = livingMonth(actor, edits);
  const rows = BOARD_FIGURES.map((key) => `<div class="form-group"><label for="living-${key}">${esc(loc(`board.${key}`))}</label>
    <input type="number" id="living-${key}" name="${key}" min="0" step="${key === "level" || key === "seen" ? "1" : "0.01"}" value="${fieldText(month.figures[key])}">
    <p class="hint" data-source="${key}">${esc(boardSource(key, month))}</p></div>`);
  return askBoard({
    title: loc("boardTitle", { name: actor.name }),
    content: `<p class="hint">${esc(loc("boardHint"))}</p>${rows.join("")}`,
    once: { label: loc("settleOnce"), icon: "fa-solid fa-coins" },
    read: () => edits,
    save: (said) => writeLedger(actor, { edits: said }),
    render: (_event, dialog) => {
      const root = elementOf(dialog.element);
      /**
       * @param {string} key
       * @returns {HTMLInputElement | null}
       */
      const field = (key) => root?.querySelector(`input[name="${key}"]`) ?? null;
      root?.addEventListener("input", (event) => {
        const target = /** @type {HTMLInputElement} */ (event.target);
        const key = BOARD_FIGURES.find((k) => k === target.name);
        if (!key) return;
        const typed = numOrNull(target.value);
        const { [key]: _cleared, ...others } = edits;
        edits = typed === null || typed < 0 ? others : { ...others, [key]: typed };
        const now = livingMonth(actor, edits);
        for (const k of BOARD_FIGURES) {
          const input = field(k);
          if (input && input !== target && edits[k] === undefined) input.value = fieldText(now.figures[k]);
          const source = root.querySelector(`[data-source="${k}"]`);
          if (source) source.textContent = boardSource(k, now);
        }
      });
    },
  });
}

/** Settle on a click; on a right click ask the board first. The tables the figures read load at the entry. */
const pressSettle = pay.command(
  /**
   * @param {Actor.Stored} actor
   * @param {Event} event
   */
  async (actor, event) => {
    if (!asksBoard(event)) return settleMonth(actor);
    const edits = await askLiving(actor);
    return edits === null ? null : settleMonth(actor, { edits });
  },
  { refuse: refuseSay },
);

/* ------------------------- one expense ------------------------- */

/**
 * A select's options.
 * @param {readonly string[]} keys
 * @param {string} chosen
 * @param {string} prefix
 * @returns {string}
 */
const options = (keys, chosen, prefix) => keys.map((k) => `<option value="${k}"${k === chosen ? " selected" : ""}>${esc(loc(`${prefix}.${k}`))}</option>`).join("");

/** @type {ExpenseLine} */
const BLANK = { name: "", kind: "rent", count: 1, each: null, value: null, monthly: true, purse: "settle" };

/**
 * The window of one expense.
 * @param {ExpenseLine} line
 * @param {boolean} added whether it is a new one
 * @returns {Promise<ExpenseLine | null>} null when closed
 */
async function askExpense(line, added) {
  const divisor = printedFigures().rentDivisor;
  const row = (/** @type {string} */ key, /** @type {string} */ control) => `<div class="form-group" data-row="${key}"><label for="living-${key}">${esc(loc(`form.${key}`))}</label>${control}<p class="hint">${esc(loc(`form.${key}Hint`, { cite: livingCite() }))}</p></div>`;
  const content = [
    row("kind", `<select id="living-kind" name="kind">${options(EXPENSE_KINDS, line.kind, "kind")}</select>`),
    row("name", `<input type="text" id="living-name" name="name" value="${esc(line.name)}">`),
    row("value", `<input type="number" id="living-value" name="value" min="0" step="0.01" value="${fieldText(line.value)}">`),
    row("count", `<input type="number" id="living-count" name="count" min="0" step="1" value="${line.count}">`),
    row("each", `<input type="number" id="living-each" name="each" min="0" step="0.01" value="${fieldText(line.each)}">`),
    row("monthly", `<input type="checkbox" id="living-monthly" name="monthly"${line.monthly ? " checked" : ""}>`),
    row("purse", `<select id="living-purse" name="purse">${options(["settle", "now", "none"], line.purse, "purseChoice")}</select>`),
  ].join("");
  /**
   * @param {HTMLFormElement | null} form
   * @returns {ExpenseLine}
   */
  const read = (form) => {
    const said = /** @type {Record<string, unknown>} */ (form ? new foundry.applications.ux.FormDataExtended(form).object : {});
    const words = (/** @type {string} */ key, /** @type {string} */ fallback) => (typeof said[key] === "string" ? said[key] : fallback);
    const kind = words("kind", line.kind);
    return {
      name: words("name", "").trim(),
      kind,
      count: Math.max(0, Math.floor(numOrNull(said["count"]) ?? 1)),
      each: numOrNull(said["each"]),
      value: kind === "home" ? numOrNull(said["value"]) : null,
      monthly: said["monthly"] === true,
      purse: /** @type {Purse} */ (words("purse", line.purse)),
    };
  };
  const answer = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc(added ? "form.addTitle" : "form.editTitle"), resizable: true },
    content,
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ dialog) => {
      const root = elementOf(dialog.element);
      const kind = /** @type {HTMLSelectElement | null} */ (root?.querySelector('[name="kind"]') ?? null);
      const purse = /** @type {HTMLSelectElement | null} */ (root?.querySelector('[name="purse"]') ?? null);
      const each = /** @type {HTMLInputElement | null} */ (root?.querySelector('[name="each"]') ?? null);
      const value = /** @type {HTMLInputElement | null} */ (root?.querySelector('[name="value"]') ?? null);
      const sync = () => {
        const home = kind?.value === "home";
        const worthRow = /** @type {HTMLElement | null} */ (root?.querySelector('[data-row="value"]') ?? null);
        if (worthRow) worthRow.style.display = home ? "" : "none";
        const worth = numOrNull(value?.value);
        if (each) each.placeholder = home && worth !== null && divisor ? gpText(worth / divisor) : "";
      };
      kind?.addEventListener("change", () => {
        // A home already owned moves no coin; the choice stays open.
        if (purse && kind.value === "home") purse.value = "none";
        sync();
      });
      value?.addEventListener("input", sync);
      sync();
    },
    ok: { label: loc("form.save"), callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => read(button.form) },
  });
  return /** @type {ExpenseLine | null} */ (/** @type {unknown} */ (answer)) ?? null;
}

/**
 * Add or change one expense. One paid now takes its coin from the purse as it is
 * kept, once; a purse too short keeps nothing.
 */
const editExpense = pay.command(
  /**
   * @param {Actor.Stored} actor
   * @param {string | null} id
   */
  async (actor, id) => {
    const before = id === null ? null : ledgerOf(actor).lines[id];
    if (before === undefined) return;
    const line = await askExpense(before ?? BLANK, before === null);
    if (line === null) return;
    if (line.purse === "now" && before?.purse !== "now") {
      const gp = (line.each ?? 0) * line.count;
      if (!(await sinkCoin(/** @type {never} */ (actor), gp)).ok) {
        notifyGuidance("warn", loc("shortNow", { name: actor.name, gp: gpText(gp) }));
        return;
      }
    }
    await writeLedger(actor, { lines: { ...ledgerOf(actor).lines, [id ?? foundry.utils.randomID()]: line } });
  },
  { refuse: refuseSay },
);

/**
 * Take one expense off the list.
 * @param {Actor.Stored} actor
 * @param {string} id
 */
async function removeExpense(actor, id) {
  const line = ledgerOf(actor).lines[id];
  if (!line || !(await confirmDelete({ name: line.name || loc(`kind.${line.kind}`) }))) return;
  const { [id]: _gone, ...lines } = ledgerOf(actor).lines;
  await writeLedger(actor, { lines });
}

/** Count specialists already on the payroll as household staff: their wages are paid with the others', so no coin moves here. */
const addFromRoster = pay.command(
  /** @param {Actor.Stored} actor */
  async (actor) => {
    const staff = hirelingsOf(/** @type {never} */ (actor)).specialists.map((a) => {
      const terms = /** @type {{wage?: number | null}} */ (wageTermsOf(a, a.getFlag(MODULE_ID, FLAG_RECORD) ?? {}, getRetainer(a)));
      return { name: a.name, wage: Number(terms.wage) || 0 };
    });
    if (staff.length === 0) {
      notifyGuidance("info", loc("noStaff", { name: actor.name }));
      return;
    }
    const picked = /** @type {number[] | null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt({
      classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
      window: { title: loc("rosterTitle"), resizable: true },
      content: `<p class="hint">${esc(loc("rosterHint", { cite: livingCite() }))}</p>${staff.map((s, i) => `<div class="form-group"><label for="living-staff-${i}">${esc(s.name)} · ${gpText(s.wage)} gp</label><input type="checkbox" id="living-staff-${i}" name="${i}"></div>`).join("")}`,
      ok: { label: loc("form.save"), callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => [...(button.form?.querySelectorAll("input:checked") ?? [])].map((box) => Number(box.getAttribute("name"))) },
    })));
    if (!picked?.length) return;
    const lines = { ...ledgerOf(actor).lines };
    for (const s of staff.filter((_s, i) => picked.includes(i))) lines[foundry.utils.randomID()] = { ...BLANK, name: s.name, kind: "staff", each: s.wage, purse: "none" };
    await writeLedger(actor, { lines });
  },
  { refuse: refuseSay },
);

/**
 * Change by hand the level the last month settled made the character seem.
 * @param {Actor.Stored} actor
 */
async function editSeen(actor) {
  const { seen } = ledgerOf(actor);
  if (!seen) return;
  const level = numOrNull(await askOne({ title: loc("seenTitle", { name: actor.name }), label: loc("board.seen"), value: String(seen.level), type: "number", attrs: { min: 0, step: 1 }, hint: loc("seenHint"), okLabel: loc("form.save") }));
  if (level !== null && level >= 0) await writeLedger(actor, { seen: { ...seen, level: Math.floor(level) } });
}

/**
 * The id of the expense whose row a press sits in.
 * @param {HTMLElement} target
 * @returns {string}
 */
const lineId = (target) => /** @type {HTMLElement | null} */ (target.closest("[data-living]"))?.dataset["living"] ?? "";

/** @type {Record<string, Press | {handler: Press, buttons: number[]}>} The section's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const LIVING_ACTIONS = {
  livingSettle: rollAction(/** @type {Press} */ (function settle(event) {
    return pressSettle(this.actor, event);
  })),
  livingAdd() {
    return editExpense(this.actor, null);
  },
  livingEdit(_event, target) {
    return editExpense(this.actor, lineId(target));
  },
  livingRemove(_event, target) {
    return removeExpense(this.actor, lineId(target));
  },
  livingRoster() {
    return addFromRoster(this.actor);
  },
  livingSeen() {
    return editSeen(this.actor);
  },
};

/* ------------------------- the hiring post ------------------------- */

/**
 * Fill a posting's presented level from the chosen employer's living expenses,
 * and again as the employer changes, until a hand types one. The option of each
 * employer carries `data-lived`, blank where it lived as its own level.
 * @param {HTMLElement} form
 */
export function fillPresentedLevel(form) {
  const employer = /** @type {HTMLSelectElement | null} */ (form.querySelector('[name="employerId"]'));
  const box = /** @type {HTMLInputElement | null} */ (form.querySelector('[name="presentedLevel"]'));
  const note = /** @type {HTMLElement | null} */ (form.querySelector("[data-lived-note]"));
  if (!employer || !box || !note) return;
  const fill = () => {
    const chosen = employer.selectedOptions[0]?.dataset;
    const lived = chosen?.["lived"] ?? "";
    if (box.value === (box.dataset["filled"] ?? "")) box.value = lived;
    box.dataset["filled"] = lived;
    note.hidden = lived === "";
    note.textContent = lived === "" ? "" : loc("postingNote", { level: lived, own: chosen?.["level"] ?? "" });
  };
  employer.addEventListener("change", fill);
  fill();
}

/**
 * The presented level a hand typed on a posting; null for a blank one and for
 * the one living expenses filled in, which is read afresh each time.
 * @param {HTMLElement} form
 * @returns {number | null}
 */
export function typedPresentedLevel(form) {
  const box = /** @type {HTMLInputElement | null} */ (form.querySelector('[name="presentedLevel"]'));
  return !box || box.value === (box.dataset["filled"] ?? "") ? null : numOrNull(box.value);
}

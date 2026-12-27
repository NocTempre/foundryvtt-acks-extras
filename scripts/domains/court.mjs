// @ts-check
/* global Hooks, game */
/**
 * A ruler's entourage (JJ 249-251): the money there is for one, the people it
 * could be, and a press that makes them. A click works it out for the ruler's
 * level and posts it to the Judge; a right click opens the board, where the
 * court and every number in it can be changed first. The card's button makes
 * the people, each a character of the Judge's.
 */
import { LANG_PREFIX } from "./constants.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { SIDES, courtOf, levelsOf, moneyFor, packSeats, paidTo, rulerAt, salaryOf, seatsOf, unpackSeats } from "./court-logic.mjs";
import { monthSet, workedLedger } from "./month.mjs";
import { classLevel } from "../lib/actor-read.mjs";
import { BUSY_LONG_MS, beginBusy, endBusy } from "../lib/busy-mark.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import * as services from "../lib/services.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { actorFolder, elementOf, escape as esc, makeLoc, numOrNull, wholeDoc } from "../lib/util.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {import("./court-logic.mjs").Seat} Seat */
/** @typedef {import("./court-logic.mjs").Side} Side */
/** @typedef {import("./court-logic.mjs").RulerRow} RulerRow */
/** @typedef {import("./court-logic.mjs").CourtRow} CourtRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{rollClass: (ask?: {divine?: boolean}) => Promise<string | null>, make: (ask: {level: number, classKey: string, alignment: string, folder: string | null}) => Promise<{actor: Actor.Stored, className: string} | null>}} Maker */
/** @typedef {{income: number | null, tithe: number | null, seats: Seat[]}} Court The month's income and tithes, and who is kept from them. */

const COURT_PREFIX = `${LANG_PREFIX}.court`;
const loc = makeLoc(COURT_PREFIX);
const DOC = "npcs";
const MAKE = "acks-extras-court-make";

const courtSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["court"]);

/** @type {(id: string) => never[]} */
const rowsOf = (id) => /** @type {{rows?: never[]} | null} */ (optTable(DOC, id))?.rows ?? [];

const rulerRows = () => /** @type {RulerRow[]} */ (rowsOf("rulers"));
const courtRows = () => /** @type {CourtRow[]} */ (rowsOf("courts"));

/**
 * The board: whose court it is like, the money, and how many of each level.
 * @param {string} court
 * @param {Court} opened
 * @returns {Promise<Court | null>}
 */
function askCourt(court, { income, tithe, seats }) {
  const rows = courtRows();
  const levels = levelsOf(rows);
  const held = new Map(seats.map((seat) => [seat.level, seat]));
  const box = (/** @type {number} */ level, /** @type {Side} */ side) => `<td class="acks-nums"><input type="number" class="acks-input acks-input--num" name="${side}-${level}" min="0" step="1" value="${held.get(level)?.[side] ?? 0}" aria-label="${esc(loc("board.count", { level, side: loc(`side.${side}`) }))}"></td>`;
  const courts = [...new Set(rows.map((row) => row.court))].map((id) => `<option value="${id}"${id === court ? " selected" : ""}>${esc(loc(`like.${id}`))}</option>`).join("");
  const money = (/** @type {string} */ id, /** @type {number | null} */ value) => `<div class="form-group"><label for="court-${id}">${esc(loc(`board.${id}`))}</label><input type="number" id="court-${id}" name="${id}" min="0" step="1" value="${value ?? ""}"></div>`;
  return askBoard({
    title: loc("title"),
    content: [
      `<p class="hint">${esc(loc("board.hint"))}</p>`,
      `<div class="form-group"><label for="court-like">${esc(loc("board.like"))}</label><select id="court-like" name="like">${courts}</select></div>`,
      money("income", income),
      money("tithe", tithe),
      `<table class="acks-table acks-table--compact"><thead><tr><th scope="col">${esc(loc("board.level"))}</th>${SIDES.map((side) => `<th scope="col" class="acks-nums">${esc(loc(`side.${side}`))}</th>`).join("")}</tr></thead><tbody>${levels.map((level) => `<tr><th scope="row">${level}</th>${SIDES.map((side) => box(level, side)).join("")}</tr>`).join("")}</tbody></table>`,
    ].join(""),
    read: (valueOf) => ({
      income: numOrNull(valueOf("income")),
      tithe: numOrNull(valueOf("tithe")),
      seats: levels.map((level) => ({ level, others: countIn(valueOf(`others-${level}`)), divine: countIn(valueOf(`divine-${level}`)) })),
    }),
    render: (_event, { element }) => {
      element.querySelector('[name="like"]')?.addEventListener("change", (event) => {
        fillSeats(element, /** @type {HTMLSelectElement} */ (event.target).value);
      });
    },
    once: { icon: "fa-solid fa-check", label: loc("board.do") },
  });
}

/** A count a field answers, none for a blank. */
const countIn = (/** @type {unknown} */ said) => Math.max(0, Math.trunc(numOrNull(said) ?? 0));

/**
 * Put another court's numbers in the board's boxes.
 * @param {HTMLElement} element
 * @param {string} court
 */
function fillSeats(element, court) {
  const held = new Map(seatsOf(courtRows(), court).map((seat) => [seat.level, seat]));
  for (const level of levelsOf(courtRows())) {
    for (const side of SIDES) {
      const field = /** @type {HTMLInputElement | null} */ (element.querySelector(`[name="${side}-${level}"]`));
      if (field) field.value = String(held.get(level)?.[side] ?? 0);
    }
  }
}

/**
 * The card's rows for one side of the court.
 * @param {Seat[]} seats
 * @param {Side} side
 * @returns {RollCardRow[]}
 */
const rowsFor = (seats, side) => seats.filter((seat) => seat[side] > 0).map((seat) => {
  const salary = salaryOf(courtRows(), seat.level);
  return { name: loc("card.level", { level: seat.level }), detail: salary === null ? "" : loc("card.salary", { gp: gpText(salary) }), total: seat[side] };
});

/** A sum of money as a line shows it, a dash where it is not known. */
const sumText = (/** @type {number | null} */ gp) => (gp === null ? "—" : gpText(gp));

/**
 * The card of a court.
 * @param {DomainActor} domain
 * @param {Court} court
 * @param {RulerRow | null} row the ruler's own, by level
 * @returns {string}
 */
function cardOf(domain, { income, tithe, seats }, row) {
  const salary = row?.salary ?? null;
  const supply = row?.supply ?? null;
  const money = moneyFor({ income, salary, supply, tithe });
  return renderRollCard({
    title: loc("title"),
    subtitle: domain.name,
    note: loc("card.from", { income: sumText(income), salary: sumText(salary), supply: sumText(supply) }),
    sections: SIDES.map((side) => ({ title: loc(`side.${side}`), rows: rowsFor(seats, side) })).filter(({ rows }) => rows.length > 0),
    labels: { name: loc("card.who"), total: loc("card.count") },
    lines: [...SIDES.map((side) => loc(`card.money.${side}`, { paid: sumText(paidTo(seats, side, courtRows())), money: sumText(money[side]) })), loc("cite")],
    buttons: [{ action: MAKE, label: loc("card.make"), icon: "fa-solid fa-dice", rolls: true, data: { domain: domain.uuid, seats: packSeats(seats) }, tooltip: loc("card.makeTip") }],
  });
}

/**
 * What the board opens on: the domain's own income, else the page's for a
 * ruler of that level, and the sample court of the ruler's title.
 * @param {DomainActor} domain
 * @param {RulerRow | null} row
 * @param {string} court
 * @returns {Court}
 */
function openedOn(domain, row, court) {
  const { income } = workedLedger(domain).totals;
  return { income: income > 0 ? income : row?.income ?? null, tithe: row?.tithe ?? null, seats: seatsOf(courtRows(), court) };
}

/**
 * Work out a domain's court and post it to the Judge.
 * @param {DomainActor} domain
 * @param {unknown} [event]
 * @returns {Promise<boolean>}
 */
async function hold(domain, event = null) {
  if (!game.user.isGM) return false;
  const ruler = /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid));
  const row = rulerAt(rulerRows(), ruler ? classLevel(ruler) : 0);
  await monthSet.load();
  const court = courtOf(courtRows(), row?.title ?? "");
  const opened = openedOn(domain, row, court);
  const asked = asksBoard(event) || !row ? await askCourt(court, opened) : opened;
  if (!asked) return false;
  const seats = asked.seats.filter(({ others, divine }) => others + divine > 0);
  if (seats.length === 0) {
    notifyGuidance("warn", loc("nobody"));
    return false;
  }
  await postToJudges({ content: cardOf(domain, { ...asked, seats }, row) });
  return true;
}

const refuse = () => {
  notifyGuidance("warn", loc("unloaded"));
  return false;
};

/** Work out the entourage of a domain's ruler; answers whether a card was posted. */
const pressCourt = /** @type {typeof hold} */ (courtSet.command(hold, { refuse }));

/** The domain sheet's press for its ruler's entourage. */
export const COURT_ACTIONS = {
  courtEntourage: rollAction(/** @type {(this: {actor: DomainActor}, event: Event) => Promise<void>} */ (async function courtEntourage(event) {
    await pressCourt(this.actor, event);
  })),
};

/**
 * Make everyone a court's card counts.
 * @param {{domain: DomainActor | null, seats: Seat[]}} ask
 * @returns {Promise<boolean>}
 */
async function makeCourt({ domain, seats }) {
  const maker = /** @type {Maker | null} */ (services.get("npc-maker"));
  if (!maker || !domain || !game.user.isGM) return false;
  const name = loc("folder", { name: domain.name });
  const folder = (await actorFolder(name))?.id ?? null;
  const ruler = /** @type {{system: {details?: {alignment?: string}}} | null} */ (wholeDoc(domain.system.rulerUuid));
  const alignment = ruler?.system.details?.alignment ?? "";
  /** @type {RollCardRow[]} */
  const rows = [];
  for (const { level, side } of seats.flatMap((seat) => SIDES.flatMap((one) => Array.from({ length: seat[one] }, () => ({ level: seat.level, side: one }))))) {
    const classKey = await maker.rollClass({ divine: side === "divine" });
    const npc = classKey === null ? null : await maker.make({ level, classKey, alignment, folder });
    if (npc) rows.push({ name: npc.actor.name, detail: npc.className || loc("card.pickClass"), total: level });
  }
  if (rows.length === 0) return refuse();
  await postToJudges({ content: renderRollCard({ title: loc("madeTitle"), subtitle: domain.name, sections: [{ rows }], labels: { total: loc("board.level") }, lines: [loc("card.filed", { folder: name })] }) });
  return true;
}

/**
 * Make the people of the card a button stands on, the button marked as working until they are made.
 * @param {HTMLElement} button
 */
async function pressMake(button) {
  const { domain = "", seats = "" } = button.dataset;
  const key = `court.${domain}`;
  if (!beginBusy(key, button, { limit: BUSY_LONG_MS })) return false;
  try {
    return await makeCourt({ domain: /** @type {DomainActor | null} */ (wholeDoc(domain)), seats: unpackSeats(seats) });
  } finally {
    endBusy(key);
  }
}

/** Bind the press that makes a court's people, on the Judge's own cards. Called once. */
export function installCourt() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    bindCardButtons(root, {
      [`[data-action="${MAKE}"]`]: pressMake,
    }, { failed: `${MODULE_ID}: the entourage could not be made`, busy: true, spent: Boolean });
  });
}

// @ts-check
/* global game */
/** The Money page of a faction: its treasury, what a month of its staff costs, and the newest rows of its ledger. */
import { LANG_PREFIX } from "../constants.mjs";
import { FACTION_LEDGER, keepsMoney, moneyRow, nowTime, payWages, storedPurse, wagesDue, whatText } from "../money.mjs";
import { sumOf } from "../people-logic.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { newestFirst } from "../../lib/ledger-logic.mjs";
import { ledgerLink, onOpenLedger } from "../../lib/ledger.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { countKey, makeLoc, numOrNull } from "../../lib/util.mjs";
import { dateLabel, secondsPerDay } from "../../lib/world-time.mjs";

/** @typedef {import("../money.mjs").Payer} Payer */
/** @typedef {import("../money.mjs").MoneyRow} MoneyRow */
/** @typedef {{actor: Payer, isEditable: boolean}} Sheet */

const MONEY_PREFIX = `${LANG_PREFIX}.money`;
const loc = makeLoc(MONEY_PREFIX);
/** The ledger rows the page shows, the newest first. */
const RECENT = 12;

/**
 * What the page draws, for a seat that owns the faction.
 * @param {Payer} faction
 */
export function moneyView(faction) {
  const purse = storedPurse(faction);
  const judge = game.user.isGM;
  const { open, secret, months } = wagesDue(purse, judge);
  const monthly = sumOf(open) + sumOf(secret);
  const { treasuryGp } = purse.syndicate;
  const due = monthly * months;
  return {
    treasuryGp,
    lines: [...open, ...secret.map((line) => ({ ...line, hidden: true }))].map((line) => ({ ...line, of: loc("lineOf", { n: String(line.heads), wage: gpText(line.wage) }), gp: gpText(line.gp) })),
    monthly: gpText(monthly),
    owed: months > 0 && monthly > 0 ? loc(countKey("owed", months), { n: String(months) }) : "",
    short: treasuryGp !== null && due > treasuryGp ? loc("short", { gp: gpText(due - treasuryGp) }) : "",
    pay: monthly > 0 ? loc(months > 0 ? countKey("pay", months) : "payAhead", { n: String(months), gp: gpText(monthly * Math.max(1, months)) }) : loc("payNone"),
    payAction: "payWages", payTip: `${MONEY_PREFIX}.payTip`,
    payLocked: monthly > 0 ? null : { why: loc(judge ? "noCostJudge" : "noCost"), held: !judge },
    payIsDue: months > 0,
    paidTo: judge ? { when: purse.paidTo === null ? loc("paidNever") : dateLabel(purse.paidTo) } : null,
    rows: newestFirst(purse.log.filter(({ hidden }) => judge || !hidden)).slice(0, RECENT).map((row) => ({ ...row, when: dateLabel(row.time), what: whatText(row.what), gp: row.gp === 0 ? "" : gpText(row.gp).replace("-", "−") })),
    ledger: ledgerLink(FACTION_LEDGER, faction.uuid),
  };
}

/**
 * @param {Payer} faction
 * @param {Event} event
 */
async function pressPay(faction, event) {
  const { open, secret, months } = wagesDue(storedPurse(faction), game.user.isGM);
  const monthly = sumOf(open) + sumOf(secret);
  if (monthly <= 0 && !(game.user.isGM && asksBoard(event))) return null;
  // Where nothing is owed no month is paid ahead unless it is typed.
  const count = monthly > 0 ? Math.max(1, months) : months;
  if (!asksBoard(event)) return payWages(faction, { months: count, gp: null });
  const worked = monthly * count;
  /** @type {import("../money.mjs").Paying | null} */
  const said = await askBoard({
    title: loc("payTitle", { name: faction.name }), once: { icon: "fa-solid fa-coins", label: loc("payOnce") },
    content: [
      fieldHtml({ name: "months", label: loc("monthsField"), kind: "number", value: count, hint: loc("monthsHint", { gp: gpText(monthly) }) }),
      fieldHtml({ name: "gp", label: loc("sumField"), kind: "number", value: worked, hint: loc("sumHint") }),
    ].join(""),
    read: (valueOf) => {
      const typed = numOrNull(valueOf("gp"));
      // A sum left as it was follows the months.
      return { months: Math.max(0, Math.trunc(numOrNull(valueOf("months")) ?? count)), gp: typed === null || typed === worked ? null : Math.max(0, typed) };
    },
  });
  return said && (said.months > 0 || said.gp) ? payWages(faction, said) : null;
}

/**
 * Say up to which day the faction has paid; blank counts no months until somebody is paid or taken on.
 * @param {Payer} faction
 */
async function setPaidTo(faction) {
  if (!game.user.isGM) return;
  const { paidTo } = storedPurse(faction);
  const now = nowTime();
  const ago = paidTo === null ? null : Math.round((now - paidTo) / secondsPerDay());
  /** @type {{at: number | null} | null} */
  const said = await askBoard({
    title: loc("paidToTitle"), once: { icon: "fa-solid fa-check", label: loc("keep") },
    content: fieldHtml({ name: "ago", label: loc("paidAgo"), kind: "number", value: ago ?? "", hint: loc("paidAgoHint") }),
    read: (valueOf) => {
      const typed = numOrNull(valueOf("ago"));
      // Days nobody changed keep the hour it was paid at.
      if (typed === ago) return { at: paidTo };
      return { at: typed === null ? null : Math.round(now - typed * secondsPerDay()) };
    },
  });
  if (said) await inTurn(faction, async () => faction.update(/** @type {never} */ ({ "system.paidTo": said.at })));
}

/**
 * Write a row by hand, with the coin where the treasury is kept.
 * @param {Payer} faction
 */
async function addRow(faction) {
  /** @type {{who: string, gp: number} | null} */
  const said = await askBoard({
    title: loc("addTitle"), once: { icon: "fa-solid fa-check", label: loc("keep") },
    content: [fieldHtml({ name: "who", label: loc("rowWho"), kind: "text" }), fieldHtml({ name: "gp", label: loc("rowGp"), kind: "number", hint: loc("rowHint") })].join(""),
    read: (valueOf) => ({ who: (valueOf("who") ?? "").trim(), gp: numOrNull(valueOf("gp")) ?? 0 }),
  });
  if (!said || (!said.who && said.gp === 0)) return;
  await inTurn(faction, async () => {
    const { log, syndicate: { treasuryGp } } = storedPurse(faction);
    await faction.update(/** @type {never} */ ({ "system.log": [...log, moneyRow(said)], ...(keepsMoney() && treasuryGp !== null ? { "system.syndicate.treasuryGp": treasuryGp + said.gp } : {}) }));
  });
}

/** @type {(press: (faction: Payer, target: HTMLElement, event: Event) => unknown) => (this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */
const owned = (press) => async function pressed(event, target) {
  if (this.isEditable) await press(this.actor, target, event);
};

/** The page's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const MONEY_ACTIONS = {
  openLedger: onOpenLedger,
  payWages: rollAction(owned((faction, _target, event) => pressPay(faction, event))),
  addMoneyRow: owned(addRow),
  editPaidTo: owned(setPaidTo),
  dropMoneyRow: owned(async (faction, target) => {
    const id = /** @type {HTMLElement | null} */ (target.closest("[data-money]"))?.dataset["money"];
    const row = storedPurse(faction).log.find((one) => one.id === id);
    if (!row || (row.hidden && !game.user.isGM) || !(await confirmDelete({ text: loc("dropAsk") }))) return;
    await inTurn(faction, async () => faction.update(/** @type {never} */ ({ "system.log": storedPurse(faction).log.filter((one) => one.id !== id) })));
  }),
};

// @ts-check
/**
 * The Ventures tab's Investments and loans view: what a character keeps at this market by
 * the month, beside any visit: investments, loans, warehouse space, a guildhouse. Drawn from the market's own rows; every write is the engine's.
 */
import { MODULE_ID, LANG } from "../constants.mjs";
import { askOne } from "../../lib/ask.mjs";
import { gpLabel, gpText } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { withSwap } from "../../lib/table-swaps.mjs";
import { asksBoard, askThrowsUnder, mayEditThrows } from "../../lib/throw-dialog.mjs";
import { actorOfUuid, makeLoc } from "../../lib/util.mjs";
import { daysUntil } from "../../lib/world-time.mjs";
import { capitalLeft, disreputableAt, loansOf, mayBorrow, performLoan } from "../engine/capital.mjs";
import { guildhousesOf, mayFound, monopolyCp, performGuildhouse, rollGuildFollowers } from "../engine/guildhouses.mjs";
import { fortunePenalty, investmentLeft, investmentRoom, investmentsOf, performInvestment } from "../engine/investments.mjs";
import { performLoss } from "../engine/lost-goods.mjs";
import { plainMonth, rollFortune } from "../engine/fortunes.mjs";
import { capitalTerms, guildFollowers, investmentTerms, riskLevels, unwatchedLoss, warehouseTerms } from "../engine/printed-trade.mjs";
import { performWarehouse, warehouseRoom, warehousesOf } from "../engine/warehouses.mjs";
import { INVESTMENT_KINDS } from "../rules/investments.mjs";
import { report } from "./carriage-desk.mjs";
import { askFigures, typedOver } from "./figures-form.mjs";
import { askMarketForm } from "./market-form.mjs";

const loc = makeLoc(LANG);
const CP_PER_GP = 100;

/**
 * @typedef {import("./venture-entry.mjs").Holder} Holder
 * @typedef {import("./carriage-desk.mjs").CarriageSheet} Sheet
 * @typedef {import("./carriage-desk.mjs").Place} Place
 * @typedef {import("../engine/investments.mjs").Investment} Investment
 * @typedef {{trader: Holder | null, isGM: boolean}} Seat
 */

/** @type {(cp: number) => string} */
const gpOf = (cp) => gpLabel(cp / CP_PER_GP);

/** @type {(uuid: string) => string} */
const nameOf = (uuid) => /** @type {string | undefined} */ (actorOfUuid(uuid)?.name) ?? "";

/**
 * The loans part of the view.
 * @param {Place} place
 * @param {Seat} seat
 * @returns {object}
 */
function loansContext(place, { trader, isGM }) {
  const terms = capitalTerms();
  const left = capitalLeft(place);
  const rows = loansOf(place).filter(({ actorUuid }) => isGM || actorUuid === trader?.uuid);
  const canBorrow = trader !== null && terms !== null && (isGM || mayBorrow(trader));
  return {
    canBorrow,
    shown: canBorrow || rows.length > 0,
    disreputable: disreputableAt(place, trader),
    left: left === null ? "" : loc("loan.left", { gp: left }),
    tip: [terms ? loc("loan.rates", { open: terms.openPct, pledged: terms.pledgedPct }) : "", citeOf("mercantile", "capitalProse")].filter(Boolean).join(" · "),
    rows: rows.map(({ id, actorUuid, principalCp, pledge, monthlyCp, nextDueTime, owedCp }) => ({
      id, pledge, borrower: nameOf(actorUuid), principal: gpOf(principalCp), monthly: gpOf(monthlyCp), dueDays: Math.max(0, daysUntil(nextDueTime)), owed: owedCp ? gpOf(owedCp) : "",
    })),
  };
}

/**
 * The guildhouse part of the view.
 * @param {Place} place
 * @param {Seat} seat
 * @returns {object}
 */
function guildhouseContext(place, { trader, isGM }) {
  const rows = guildhousesOf(place).filter(({ actorUuid }) => isGM || actorUuid === trader?.uuid);
  const least = guildFollowers()?.leastGp;
  const canFound = trader !== null && (isGM || mayFound(trader));
  return {
    canFound,
    followersTip: loc("guildhouse.followersTip", { gp: least === undefined ? "?" : gpText(least) }),
    shown: canFound || rows.length > 0,
    rows: rows.map((house) => ({
      id: house.id, owner: nameOf(house.actorUuid), worth: gpOf(house.worthCp), monopoly: house.monopoly,
      monthly: house.monopoly ? gpOf(monopolyCp(place, house)) : "", ready: house.accruedCp ? gpOf(house.accruedCp) : "",
    })),
  };
}

/**
 * The investments part of the view.
 * @param {Place} place
 * @param {Seat} seat
 * @returns {object}
 */
function investmentsContext(place, { trader, isGM }) {
  const terms = investmentTerms();
  const levels = riskLevels();
  const left = trader ? investmentLeft(place, trader.uuid) : null;
  const room = trader ? investmentRoom(trader.uuid) : null;
  return {
    canInvest: trader !== null && terms !== null,
    left: left === null ? "" : loc("invest.left", { gp: left }),
    cite: citeOf("mercantile", "investmentProse"),
    room: room ? loc(room.past > 0 ? "invest.roomPast" : "invest.room", { ...room }) : "",
    past: (room?.past ?? 0) > 0,
    rows: investmentsOf(place).filter(({ actorUuid }) => isGM || actorUuid === trader?.uuid).map((held) => ({
      id: held.id,
      name: held.name,
      owner: nameOf(held.actorUuid),
      kind: loc(`invest.kind.${held.kind}`),
      risk: levels.find(({ risk }) => risk === held.risk)?.label ?? held.risk,
      monthly: loc("invest.monthly", { pct: held.ratePct }),
      worth: gpOf(held.worthCp),
      ready: held.accruedCp ? gpOf(held.accruedCp) : "",
      state: standingOf(held),
      canSettle: isGM && held.waiting > 0,
      canCollect: held.accruedCp > 0 || (held.closed && held.waiting === 0),
      canCashIn: !held.closed && held.closesTime === null,
    })),
  };
}

/** @type {(held: Investment) => string} */
function standingOf({ waiting, idleMonths, closed, closesTime, note }) {
  const parts = [
    waiting ? loc("invest.waiting", { n: waiting }) : "",
    idleMonths ? loc("invest.idle", { n: idleMonths }) : "",
    closed ? loc("invest.closed") : "",
    !closed && closesTime !== null ? loc("invest.closing", { days: Math.max(0, daysUntil(closesTime)) }) : "",
    note,
  ];
  return parts.filter(Boolean).join(" · ");
}

/** What space costs a month, and the page that says so; the page alone while it is not imported. */
function rentTip() {
  const terms = warehouseTerms();
  return [terms ? loc("warehouse.rate", { gp: terms.rentCp / CP_PER_GP }) : "", citeOf("mercantile", "warehouseProse")].filter(Boolean).join(" · ");
}

/**
 * What the Investments and loans view draws.
 * @param {Place} place
 * @param {Seat} seat the Judge sees every tenant, anyone else the acting trader
 * @returns {object}
 */
export function holdingsContext(place, { trader, isGM }) {
  const terms = warehouseTerms();
  const room = trader ? warehouseRoom(place, trader.uuid) : { stones: 0, free: 0 };
  return {
    trader: trader?.name ?? "",
    isGM,
    guild: guildhouseContext(place, { trader, isGM }),
    loans: loansContext(place, { trader, isGM }),
    investments: investmentsContext(place, { trader, isGM }),
    mayEdit: mayEditThrows(game.user),
    canRent: trader !== null && terms !== null,
    rentTip: rentTip(),
    room: room.stones ? loc("warehouse.room", room) : "",
    warehouses: warehousesOf(place).filter(({ actorUuid }) => isGM || actorUuid === trader?.uuid).map(({ id, actorUuid, stones, monthlyCp, nextDueTime, owedCp }) => ({
      id,
      stones,
      tenant: nameOf(actorUuid),
      monthly: gpOf(monthlyCp),
      dueDays: Math.max(0, daysUntil(nextDueTime)),
      owed: owedCp ? gpOf(owedCp) : "",
    })),
  };
}

/**
 * Settle one month of an investment: a click rolls its fortune and opens the form the Judge writes it in; a right
 * click opens the board first, and rolls nothing where its modifier is cleared.
 * @param {Sheet} sheet
 * @param {string} id
 * @param {boolean} board
 */
async function settleMonth(sheet, id, board) {
  const held = investmentsOf(sheet.actor).find((row) => row.id === id);
  if (!held) return;
  const month = await withSwap(async (swap) => {
    const modifier = board ? await askFortune(held, swap) : String(fortunePenalty(held.actorUuid));
    if (modifier === null) return null;
    return modifier.trim() ? rollFortune(held, Number(modifier)) : { rolled: "", fortune: plainMonth() };
  });
  if (month) await writeMonth(sheet, held, month);
}

/**
 * The board of a month's roll.
 * @param {Investment} held
 * @param {import("../../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<string | null>} the modifier as typed, null when nothing is to be settled
 */
async function askFortune(held, swap) {
  const made = await askThrowsUnder({
    title: loc("invest.boardTitle", { name: held.name }),
    rows: [],
    fields: [{ name: "modifier", label: loc("invest.modifier"), kind: "number", value: fortunePenalty(held.actorUuid), hint: loc("invest.modifierHint") }],
    tables: { keys: [`fortunes.${held.kind}`], swap },
  });
  return made ? /** @type {string} */ (made.said["modifier"]) : null;
}

/**
 * Ask what a month brought an investment, and write it.
 * @param {Sheet} sheet
 * @param {Investment} held
 * @param {import("../engine/fortunes.mjs").Month} month the roll, "" where the month is written by hand, and what it does
 */
async function writeMonth(sheet, held, { rolled, fortune: filled }) {
  const data = /** @type {Record<string, string | number | boolean | null> | null} */ (
    await askMarketForm({
      title: loc("invest.formTitle", { name: held.name }),
      template: `modules/${MODULE_ID}/templates/markets/investment-month.hbs`,
      context: { rolled, ...filled, unread: rolled !== "" && filled.note === "" },
      label: loc("invest.write"),
      icon: "fas fa-coins",
    })
  );
  if (!data) return;
  const n = (/** @type {string} */ field) => Number(data[field] ?? 0);
  const fortune = { note: String(data["note"] ?? "").trim(), returnPct: n("returnPct"), worthPct: n("worthPct"), factorPct: n("factorPct"), factorMonths: n("factorMonths"), idleMonths: n("idleMonths"), closed: Boolean(data["closed"]) };
  await report(sheet, performInvestment(sheet.actor, "fortune", { id: held.id, rolled, fortune }));
}

/**
 * Say what a lot nobody watched lost: a click rolls the page's dice, a right click (and a click with the page not
 * imported) asks for the dice or the percent first.
 * @param {Sheet} sheet
 * @param {string} id
 * @param {boolean} board
 */
async function rollLoss(sheet, id, board) {
  let dice = unwatchedLoss();
  let typed = null;
  if (board || !dice) {
    const answers = await askFigures({
      title: loc("loss.what"), label: loc("loss.roll"), icon: "fas fa-dice", hint: [loc("loss.hint"), citeOf("mercantile", "unwatchedLossProse")].filter(Boolean).join(" · "),
      fields: [{ name: "lossDice", label: loc("loss.dice"), type: "text", value: dice }, number("lossPct", "loss.pct")],
    });
    if (!answers) return;
    dice = String(answers["lossDice"] ?? "").trim();
    typed = typedOver(answers["lossPct"]);
  }
  if (typed === null && !Roll.validate(dice)) return;
  const roll = typed === null ? await new Roll(dice).evaluate() : null;
  const rolled = roll ? loc("loss.rolled", { roll: `${roll.formula} = ${roll.total}` }) : "";
  await report(sheet, performLoss(sheet.actor, "loss", { id, pct: roll?.total ?? typed ?? 0, rolled }));
}

/**
 * Roll the followers a guildhouse draws: a click on the page's dice, a right click after asking for them.
 * @param {Sheet} sheet
 * @param {string} id
 * @param {boolean} board
 */
async function drawFollowers(sheet, id, board) {
  const house = guildhousesOf(sheet.actor).find((held) => held.id === id);
  if (!house) return;
  const printed = guildFollowers();
  let dice = printed;
  if (board || !printed) {
    dice = /** @type {typeof printed} */ (
      await askMarketForm({
        title: loc("guildhouse.followersTitle", { name: nameOf(house.actorUuid) }),
        template: `modules/${MODULE_ID}/templates/markets/guild-followers.hbs`,
        context: { followers: printed?.followers ?? "", weeks: printed?.weeks ?? "" },
        label: loc("invest.roll"),
        icon: "fas fa-dice",
      })
    );
  }
  if (dice?.followers && dice.weeks) await rollGuildFollowers(/** @type {never} */ (sheet.actor), house, dice);
}

/**
 * Type over a guildhouse's worth and its share of the monopoly.
 * @param {Sheet} sheet
 * @param {string} id
 */
async function editGuildhouse(sheet, id) {
  const house = guildhousesOf(sheet.actor).find((held) => held.id === id);
  if (!house) return;
  const data = /** @type {{worthGp?: number, sharePct?: number | string | null} | null} */ (
    await askMarketForm({
      title: loc("guildhouse.editTitle", { name: nameOf(house.actorUuid) }),
      template: `modules/${MODULE_ID}/templates/markets/guildhouse.hbs`,
      context: { worthGp: house.worthCp / CP_PER_GP, sharePct: house.sharePct },
      label: loc("carriage.save"),
      icon: "fas fa-landmark",
    })
  );
  if (!data) return;
  const blank = data.sharePct === null || data.sharePct === undefined || data.sharePct === "";
  await report(sheet, performGuildhouse(sheet.actor, "edit", { id, worthGp: Number(data.worthGp), sharePct: blank ? null : Number(data.sharePct) }));
}

/**
 * @typedef {import("./figures-form.mjs").Field} Field
 * @typedef {import("./figures-form.mjs").Answers} Answers
 * @typedef {import("./figures-form.mjs").Question} Question
 */

/** @type {(name: string, label: string, more?: Partial<Field>) => Field} */
const number = (name, label, more = {}) => ({ name, label: loc(label), type: "number", min: 0, ...more });

/**
 * The forms that begin a holding, by what is begun: the questions, and the write their answers make.
 * @type {Record<string, (sheet: Sheet, trader: Holder) => {question: Question, write: (answers: Answers) => Promise<object | undefined>}>}
 */
const BEGIN = {
  rent: (sheet, trader) => ({
    question: {
      title: "warehouse.rent", label: "warehouse.rent", icon: "fas fa-warehouse",
      hint: rentTip(),
      fields: [number("stones", "ventures.stones", { value: 100, min: 1 }), ...(mayEditThrows(game.user) ? [number("rent", "warehouse.rentLabel", { tip: loc("warehouse.rentTip") })] : [])],
    },
    write: ({ stones, rent }) => performWarehouse(sheet.actor, "rent", { actorUuid: trader.uuid, stones: Number(stones), monthlyGp: typedOver(rent) }),
  }),
  found: (sheet, trader) => ({
    question: {
      title: "guildhouse.found", label: "guildhouse.found", icon: "fas fa-landmark", hint: loc("guildhouse.hint"),
      fields: [number("guild", "loan.amount"), ...(game.user.isGM ? [{ name: "guildOwned", label: loc("guildhouse.owned"), check: true, tip: loc("guildhouse.ownedTip") }] : [])],
    },
    write: ({ guild, guildOwned }) => performGuildhouse(sheet.actor, "found", { actorUuid: trader.uuid, gp: Number(guild), owned: guildOwned === true }),
  }),
  borrow: (sheet, trader) => {
    const terms = capitalTerms();
    return {
      question: {
        title: "loan.borrow", label: "loan.borrow", icon: "fas fa-coins acks-extras-gi--coins",
        hint: [terms ? loc("loan.rates", { open: terms.openPct, pledged: terms.pledgedPct }) : "", citeOf("mercantile", "capitalProse")].filter(Boolean).join(" · "),
        fields: [number("loan", "loan.amount"), { name: "pledge", label: loc("loan.pledge"), type: "text", tip: loc("loan.pledgeTip") }, ...(mayEditThrows(game.user) ? [number("loanRate", "loan.rate", { tip: loc("loan.rateTip") })] : [])],
      },
      write: ({ loan, pledge, loanRate }) => performLoan(sheet.actor, "borrow", { actorUuid: trader.uuid, gp: Number(loan), pledge: String(pledge ?? ""), ratePct: typedOver(loanRate) }),
    };
  },
  invest: (sheet, trader) => ({
    question: {
      title: "invest.make", label: "invest.invest", icon: "fas fa-seedling", hint: citeOf("mercantile", "investmentProse") ?? "",
      fields: [
        { name: "investName", label: loc("invest.name"), type: "text" },
        { name: "investKind", label: loc("invest.kindLabel"), options: INVESTMENT_KINDS.map((kind) => ({ value: kind, label: loc(`invest.kind.${kind}`) })) },
        { name: "investRisk", label: loc("invest.riskLabel"), options: riskLevels().map(({ risk, label, ratePct }) => ({ value: risk, label: loc("invest.risk", { name: label, pct: ratePct }) })) },
        number("investGp", "loan.amount", { min: 1 }),
        ...(mayEditThrows(game.user) ? [number("investRate", "invest.rate", { tip: loc("invest.rateTip") })] : []),
      ],
    },
    write: ({ investName, investKind, investRisk, investGp, investRate }) =>
      performInvestment(sheet.actor, "invest", { actorUuid: trader.uuid, name: String(investName ?? ""), kind: String(investKind), risk: Number(investRisk), gp: Number(investGp), ratePct: typedOver(investRate) }),
  }),
};

/**
 * Ask a form of `BEGIN`, and write its answers.
 * @param {Sheet} sheet
 * @param {Holder | null} trader
 * @param {string} act
 */
async function begin(sheet, trader, act) {
  const made = trader && BEGIN[act]?.(sheet, trader);
  const answers = made && await askFigures({ ...made.question, title: loc(made.question.title), label: loc(made.question.label) });
  if (answers) await report(sheet, made.write(answers));
}

/**
 * Pay on a loan: all of it, or the sum typed.
 * @param {Sheet} sheet
 * @param {string} id
 */
async function payLoan(sheet, id) {
  const loan = loansOf(sheet.actor).find((row) => row.id === id);
  if (!loan) return;
  const typed = await askOne({ title: loc("loan.payTitle"), label: loc("loan.payLabel"), type: "number", value: (loan.owedCp + loan.principalCp) / CP_PER_GP, attrs: { min: 0, step: "any" }, hint: loc("loan.payHint"), okLabel: loc("spells.pay") });
  if (typed) await report(sheet, performLoan(sheet.actor, "repay", { id, gp: Number(typed) }));
}

/**
 * Wire the view after a render.
 * @param {Sheet} sheet
 * @param {Holder | null} trader
 */
export function bindHoldings(sheet, trader) {
  const desk = sheet.element.querySelector("[data-venture-desk]");
  if (!desk) return;
  /** @type {Record<string, (id: string, board: boolean) => Promise<unknown> | null>} */
  const acts = {
    ...Object.fromEntries(Object.keys(BEGIN).map((act) => [act, () => begin(sheet, trader, act)])),
    rentPay: (id) => report(sheet, performWarehouse(sheet.actor, "keep", { id, act: "pay" })),
    rentEnd: (id) => report(sheet, performWarehouse(sheet.actor, "keep", { id, act: "end" })),
    guildFollowers: (id, board) => drawFollowers(sheet, id, board),
    guildEdit: (id) => editGuildhouse(sheet, id),
    monopoly: (id) => report(sheet, performGuildhouse(sheet.actor, "monopoly", { id })),
    guildCollect: (id) => report(sheet, performGuildhouse(sheet.actor, "collect", { id })),
    repay: (id) => payLoan(sheet, id),
    forgive: (id) => report(sheet, performLoan(sheet.actor, "forgive", { id })),
    fortune: (id, board) => settleMonth(sheet, id, board),
    loss: (id, board) => rollLoss(sheet, id, board),
    lossNone: (id) => report(sheet, performLoss(sheet.actor, "loss", { id, pct: 0 })),
    collect: (id) => report(sheet, performInvestment(sheet.actor, "collect", { id })),
    cashIn: (id) => report(sheet, performInvestment(sheet.actor, "cashIn", { id })),
  };
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (desk.querySelectorAll("[data-holding]"))) {
    const act = button.dataset["holding"] ?? "";
    const press = (/** @type {Event} */ event) => {
      event.preventDefault();
      acts[act]?.(button.dataset["id"] ?? "", asksBoard(event))?.catch((/** @type {unknown} */ error) => {
        console.error(`${MODULE_ID} | a holding could not be written`, error);
      });
    };
    for (const type of button.hasAttribute("data-holding-roll") ? ["click", "contextmenu"] : ["click"]) button.addEventListener(type, press);
  }
}

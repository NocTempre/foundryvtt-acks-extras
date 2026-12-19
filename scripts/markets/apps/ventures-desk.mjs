// @ts-check
/**
 * The Ventures tab's venture panel and its merchandise cards, drawn from what
 * the tab already prepared: the acting trader's venture, the demand their seat
 * may see, what they solicited and the loads they carry.
 */
import { LANG } from "../constants.mjs";
import { loadsHeld, ventureVehicles } from "../engine/ventures.mjs";
import { ventureContext } from "./venture-dialog.mjs";
import { makeLoc } from "../../lib/util.mjs";

const loc = makeLoc(LANG);

/**
 * @typedef {{entered: boolean, entrantUuid: string, partyId: string, impact: number, cargoSt: number, effectiveClass: number | null, stayCpPerDay: number, stayAt: string}} Venture
 * @typedef {{category: string, label: string, modifier: string, tip: string, pinned: boolean, baseNote: string}} DemandRow
 * @typedef {{category: string, merchLabel: string, stones: number, priceGp: number | string}} OpenRow
 * @typedef {{key: string, label: string}} Merchandise
 * @typedef {{categoryKey: string, entrantKey: string, kind: string, etaDays: number}} QueuedDay
 * @typedef {{isGM: boolean, venture: Venture | null, ventureActions: QueuedDay[], demandRows: DemandRow[], merchOptions: Merchandise[], desk?: object}} DeskContext
 * @typedef {{uuid: string}} Trader
 */

/** Copper in a gold piece. */
const CP_PER_GP = 100;

/**
 * The entered venture's figures, each with where it came from.
 * @param {Venture} venture
 * @returns {Array<{label: string, value: string, tip: string}>}
 */
function tilesOf(venture) {
  const tiles = [
    { label: loc("ventures.desk.impact"), value: String(venture.impact), tip: loc("ventures.desk.impactTip", { stone: venture.cargoSt, cls: venture.effectiveClass ?? "—" }) },
    { label: loc("ventures.desk.cargo"), value: loc("ventures.desk.stone", { n: venture.cargoSt }), tip: loc("ventures.desk.cargoTip") },
  ];
  if (venture.stayCpPerDay > 0) {
    const where = loc(`ventures.stayAt.${venture.stayAt}`);
    tiles.push({ label: loc("ventures.desk.stay"), value: loc("ventures.desk.perDay", { gp: venture.stayCpPerDay / CP_PER_GP }), tip: loc("ventures.desk.stayTip", { where }) });
  }
  return tiles;
}

/**
 * One good's card. Its demand is the seat's own row, so a figure the trader
 * has not learned stays unknown to them.
 * @param {Merchandise} good
 * @param {{demand: DemandRow | undefined, open: OpenRow | undefined, held: number, queued: QueuedDay | undefined, entered: boolean, isGM: boolean}} state
 * @returns {Record<string, unknown> & {active: boolean}}
 */
function cardOf(good, { demand, open, held, queued, entered, isGM }) {
  return {
    ...good,
    demand: demand?.modifier ?? "—",
    demandTip: demand ? (demand.tip || loc("ventures.desk.demandTip")) : loc(isGM ? "ventures.desk.demandUnset" : "ventures.desk.demandUnknown"),
    pinned: Boolean(demand?.pinned),
    baseNote: demand?.baseNote ?? "",
    openLabel: open ? loc("ventures.desk.open", { stones: open.stones, price: open.priceGp }) : "",
    heldLabel: held > 0 ? loc("ventures.desk.held", { n: held }) : "",
    queuedLabel: queued ? `${loc("ventures.kind.solicit")}, ${loc("imports.etaDays", { days: queued.etaDays })}` : "",
    solicitAria: loc("ventures.desk.solicitGood", { label: good.label }),
    tradeAria: loc("ventures.desk.tradeGood", { label: good.label }),
    demandAria: loc("ventures.desk.setDemandGood", { label: good.label }),
    canSolicit: entered,
    canTrade: entered && Boolean(open),
    active: Boolean(open ?? queued) || held > 0,
  };
}

/**
 * Add the venture panel and cards (`desk`) to the tab's render context. Cards
 * are drawn for an entered venture, and for the Judge, who sets demand on
 * them; demand no card shows stays in `desk.otherDemand`.
 * @param {unknown} location
 * @param {Trader | null} trader
 * @param {DeskContext} context
 */
export function prepareVentures(location, trader, context) {
  const { venture, isGM } = context;
  const entered = Boolean(venture?.entered);
  /** @type {OpenRow[]} */
  const open = trader ? /** @type {{rows: OpenRow[]}} */ (ventureContext(location, trader)).rows : [];
  const goods = entered || isGM ? [...context.merchOptions] : [];
  for (const row of entered ? open : []) if (goods.every((g) => g.key !== row.category)) goods.push({ key: row.category, label: row.merchLabel });
  /** @type {unknown} */
  const vehicles = ventureVehicles(venture);
  const holders = trader ? [trader, .../** @type {Trader[]} */ (vehicles)] : [];
  const entrant = venture?.entrantUuid ?? "";
  const cards = goods.map((good) =>
    cardOf(good, {
      demand: context.demandRows.find((d) => d.category === good.key),
      open: open.find((r) => r.category === good.key),
      held: holders.reduce((n, holder) => n + Number(loadsHeld(holder, good.key, trader?.uuid)), 0),
      queued: context.ventureActions.find((a) => a.kind === "solicit" && a.categoryKey === good.key && a.entrantKey === `${venture?.partyId}|${entrant}`),
      entered,
      isGM,
    }),
  );
  context.desk = {
    entered,
    status: loc(entered ? "ventures.entered" : "ventures.notEntered"),
    tiles: venture && entered ? tilesOf(venture) : [],
    cards: [...cards.filter((c) => c.active), ...cards.filter((c) => !c.active)],
    otherDemand: context.demandRows.filter((d) => goods.every((g) => g.key !== d.category)),
  };
}

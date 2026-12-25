// @ts-check
/**
 * The Ventures tab's entry form: what the acting trader brings to the gate,
 * and what the gate will charge for it. The declaration is kept on the sheet
 * (`sheet._ventureDrafts`, one per trader), so a redraw finds it as it was
 * left, and nothing is written until the trader enters.
 */
import { LANG, MODULE_ID } from "../constants.mjs";
import { hasEffectFlag } from "../../henchmen/effects.mjs";
import { carrierChain } from "../../lib/attachment.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { mayEditThrows } from "../../lib/throw-dialog.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { dayOfWorldTime } from "../../lib/world-time.mjs";
import { isEngine } from "../../vehicles/engine.mjs";
import { VEHICLE_TYPE } from "../../vehicles/constants.mjs";
import { holdOf } from "../../vehicles/hold.mjs";
import { characteristicsFor, enteringMembers, entryQuote, goodKey, saleCandidates, stabledAsOf } from "../engine/gate.mjs";
import { marketKnownTo } from "../engine/known-market.mjs";
import { manifestOf } from "../engine/manifest.mjs";
import { networkSteps } from "../engine/network.mjs";
import { partyMembers, partyOf } from "../engine/parties.mjs";
import { impactLimits } from "../engine/printed.mjs";
import { marketMonthStart } from "../engine/trade.mjs";
import { entryConflict, marketImpact, parseStones, vehiclesEntered, ventureKey, VENTURE_MODES } from "../rules/arbitrage.mjs";
import { typedOver } from "./figures-form.mjs";
import { STABLED_AS, STAY_ANIMALS, STAY_AT } from "../rules/stay.mjs";

const loc = makeLoc(LANG);

/** `marketImpact`, with the figures its tables give. */
const impactFor = /** @type {(o: {impactCap: number, familyScaledClass: number, familiesPerImpact: number, cargoSt: number, marketClass: number, baselineCargoSt: number, urbanFamilies: number, baselineOfClass: (cls: number) => number, entrants: number}) => {impact: number, effectiveClass: number}} */ (/** @type {unknown} */ (marketImpact));

/** `manifestOf`, for goods stamped to several owners. */
const loadsOf = /** @type {(holders: Holder[], o: {traderUuid: string[]}) => {rows: unknown}} */ (/** @type {unknown} */ (manifestOf));

/** `vehiclesEntered`, over a market's own rows. */
const enteredOf = /** @type {(state: {ventures: object[], actions: object[]}, monthStart: number) => Set<string>} */ (/** @type {unknown} */ (vehiclesEntered));

const TEMPLATE = `modules/${MODULE_ID}/templates/markets/venture-entry.hbs`;

/**
 * @typedef {{uuid: string, name: string, type: string, isOwner: boolean, system: {kind?: string}}} Holder
 * @typedef {{uuid: string, system: {marketClass: number | null, market: {urbanFamilies: number, goods: {ventures: object[], actions: object[]}}}}} Place
 * @typedef {{mode: string, vehicles: Set<string>, otherSt: number, forSale: Set<string>, smuggled: Set<string>, sneak: boolean, networkMode: string, stayAt: "berth" | "anchor", stabled: Record<string, string>, animals: Record<string, number>, tollGp: number | null, tariffGp: number | null}} Draft
 * @typedef {{vehicles: Holder[], otherSt: number, forSale: string[], smuggled: string[], sneak: boolean, separately: boolean, stayAt: "berth" | "anchor", stabled: Record<string, string>, animals: Record<string, number>}} Declaration
 * @typedef {{kind?: string, label: string, stones: number, holderUuid?: string, key?: string}} Load
 * @typedef {{error?: string, capacitySt: number, sneaked: boolean, tollCp: number | null, toll: {range: Span} | null, duty: {range: Span | null} | null, range: Span | null, tariff: {totalCp: number} | null, stay: {cpPerDay: number, privilege: object | null}, extra: Array<{cp: number}>}} Quote
 * @typedef {{minCp: number, maxCp: number}} Span
 * @typedef {{key: "tollGp" | "tariffGp", label: string, cp: number | null, span: Span | null, typed: boolean}} Charge
 * @typedef {{label: string, value: string, tip: string}} Tile
 * @typedef {(location: Place, trader: Holder, declaration: Declaration) => string} QuoteHtml
 * @typedef {{element: HTMLElement, actor: Place, _ventureDrafts?: Map<string, Draft>}} EntrySheet
 * @typedef {{members: Holder[], locked: boolean, shareOf: number, through: Set<string>, owned: Holder[]}} Party
 */

/**
 * A document this file reads by its shape, as the functions typed to core's class take it.
 * @param {Holder | Place} doc
 * @returns {Actor}
 */
const asActor = (doc) => /** @type {Actor} */ (/** @type {unknown} */ (doc));

/**
 * The trader's party at this market: who enters with them, whether they are
 * bound to enter separately this month, and which vehicles they may bring.
 * @param {Place} location
 * @param {Holder} trader
 * @returns {Party}
 */
function partyAt(location, trader) {
  const partyId = String(partyOf(trader).id);
  /** @type {unknown} */
  const roster = partyMembers(partyId);
  const members = [...new Set([trader, .../** @type {Holder[]} */ (roster)])];
  const { ventures, actions } = location.system.market.goods;
  /** @type {number} */
  const monthStart = marketMonthStart();
  const who = { partyId, actorUuid: trader.uuid, monthStart };
  /** @type {unknown} */
  const actors = game.actors.contents;
  return {
    members,
    locked: Boolean(ventureKey({ ventures, actions }, who).entrantUuid),
    shareOf: Number(entryConflict({ ventures, actions }, { ...who, mode: "separately", characters: members.length }).entrants) || members.length,
    through: enteredOf({ ventures, actions }, monthStart),
    owned: /** @type {Holder[]} */ (actors).filter((a) => a.type === VEHICLE_TYPE && !isEngine(a) && a.isOwner).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/**
 * The vehicles a declaration starts with: every one its members ride, drive or pull that is not through the gate already.
 * @param {Party} party
 * @param {Holder[]} riders
 * @returns {Set<string>}
 */
function startingVehicles(party, riders) {
  /** @type {unknown} */
  const chains = riders.flatMap((rider) => carrierChain(rider));
  return new Set(/** @type {Array<Holder | null>} */ (chains).flatMap((carrier) => (carrier && !party.through.has(carrier.uuid) ? [carrier.uuid] : [])));
}

/**
 * The trader's declaration on this sheet, opened afresh where there is none.
 * @param {EntrySheet} sheet
 * @param {Holder} trader
 * @param {Party} party
 * @returns {Draft}
 */
function draftOf(sheet, trader, party) {
  sheet._ventureDrafts ??= new Map();
  const kept = sheet._ventureDrafts.get(trader.uuid);
  if (kept) {
    if (party.locked) kept.mode = "separately";
    return kept;
  }
  /** @type {Draft} */
  const draft = {
    mode: party.locked ? "separately" : "party",
    vehicles: startingVehicles(party, party.locked ? [trader] : party.members),
    otherSt: 0,
    forSale: new Set(),
    smuggled: new Set(),
    sneak: false,
    networkMode: "auto",
    stayAt: "berth",
    stabled: {},
    animals: {},
    tollGp: null,
    tariffGp: null,
  };
  sheet._ventureDrafts.set(trader.uuid, draft);
  return draft;
}

/**
 * The vehicles a draft brings that may still enter.
 * @param {Draft} draft
 * @param {Party} party
 * @returns {Holder[]}
 */
const broughtBy = (draft, party) => party.owned.filter((v) => draft.vehicles.has(v.uuid) && !party.through.has(v.uuid));

/**
 * A draft as `entryQuote` takes it.
 * @param {Draft} draft
 * @param {Party} party
 * @returns {Declaration}
 */
function declarationOf(draft, party) {
  return {
    vehicles: broughtBy(draft, party),
    otherSt: draft.otherSt,
    forSale: [...draft.forSale],
    smuggled: [...draft.smuggled],
    sneak: draft.sneak,
    separately: draft.mode === "separately",
    stayAt: draft.stayAt,
    stabled: draft.stabled,
    animals: draft.animals,
  };
}

/**
 * A charge that is known, or the span its throw can come to.
 * @param {number | null | undefined} cp
 * @param {Span | null | undefined} span
 * @returns {string}
 */
function chargeLabel(cp, span) {
  if (span) return loc("ventures.entry.span", { min: gpLabel(span.minCp / 100), max: gpLabel(span.maxCp / 100) });
  return cp === null || cp === undefined ? "—" : gpLabel(cp / 100);
}

/**
 * The impact and class the capacity trades at, as the entry will record them; null where the tables are unread.
 * @param {Place} location
 * @param {number} cargoSt
 * @param {number} entrants the characters the maximum is shared among, 0 entering as one
 * @returns {{impact: number, effectiveClass: number} | null}
 */
function impactOf(location, cargoSt, entrants) {
  /** @type {unknown} */
  const read = impactLimits();
  const limits = /** @type {{impactCap: number, familyScaledClass: number, familiesPerImpact: number} | null} */ (read);
  /** @type {(cls: number) => number} */
  const baselineOfClass = (cls) => {
    /** @type {unknown} */
    const printed = characteristicsFor(cls);
    return parseStones(/** @type {{baselineCargo?: string} | null} */ (printed)?.baselineCargo);
  };
  const marketClass = Number(location.system.marketClass);
  if (!limits || !characteristicsFor(marketClass)) return null;
  return impactFor({ ...limits, cargoSt, marketClass, baselineCargoSt: baselineOfClass(marketClass), urbanFamilies: location.system.market.urbanFamilies || 0, baselineOfClass, entrants });
}

/**
 * What the gate charges: the quote's figures, a throw's as its span, or what a hand typed over them.
 * @param {Quote} quote
 * @param {Draft} draft
 * @returns {Charge[]}
 */
function chargesOf(quote, draft) {
  /** @type {(key: "tollGp" | "tariffGp", label: string, cp: number | null | undefined, span: Span | null | undefined) => Charge} */
  const charge = (key, label, cp, span) => {
    const typed = draft[key];
    return typed === null ? { key, label, cp: cp ?? null, span: span ?? null, typed: false } : { key, label, cp: Math.round(typed * 100), span: null, typed: true };
  };
  return [
    charge("tollGp", loc("ventures.entry.toll"), quote.tollCp, quote.toll?.range),
    charge("tariffGp", loc("ventures.entry.tariff"), quote.tariff?.totalCp, quote.toll ? quote.duty?.range : quote.range),
  ];
}

/**
 * The quote's figures, each with where it comes from.
 * @param {Quote} quote
 * @param {Charge[]} charges
 * @param {{impact: number, effectiveClass: number} | null} impact
 * @returns {Tile[]}
 */
function tilesOf(quote, charges, impact) {
  const { stay } = quote;
  return [
    { label: loc("ventures.desk.cargo"), value: loc("ventures.desk.stone", { n: quote.capacitySt }), tip: loc("ventures.entry.capacityTip") },
    { label: loc("ventures.desk.impact"), value: String(impact?.impact ?? "—"), tip: loc("ventures.entry.impactTip") },
    { label: loc("ventures.desk.effectiveClass"), value: impact ? loc("trade.classLabel", { n: impact.effectiveClass }) : "—", tip: loc("ventures.entry.impactTip") },
    ...charges.map(({ label, cp, span, typed }) => ({ label, value: chargeLabel(cp, span), tip: loc(typed ? "ventures.entry.typedTip" : "ventures.entry.gateTip") })),
    { label: loc("ventures.desk.stay"), value: loc("ventures.entry.perDay", { gp: gpLabel((stay.privilege ? 0 : stay.cpPerDay) / 100) }), tip: loc("ventures.entry.stayTip") },
  ];
}

/**
 * What the Enter button says: what is paid now, or that the gate throws for it.
 * @param {Quote | null} quote
 * @param {Charge[]} charges
 * @returns {string}
 */
function payLabel(quote, charges) {
  if (!quote) return loc("ventures.enter");
  const extra = quote.extra.reduce((n, c) => n + c.cp, 0);
  if (charges.some(({ span }) => span !== null)) return loc("ventures.entry.payThrown");
  const due = charges.reduce((n, { cp }) => n + (cp ?? 0), extra);
  if (due > 0) return loc("ventures.entry.pay", { gp: gpLabel(due / 100) });
  return loc(quote.sneaked ? "ventures.entry.sneakIn" : "ventures.enter");
}

/**
 * The merchandise in the entering packs and holds, and the gear their members
 * carry that can be declared for sale.
 * @param {Place} location
 * @param {Holder} trader
 * @param {Draft} draft
 * @param {Holder[]} vehicles
 * @returns {{goods: object[], gear: object[]}}
 */
function bringing(location, trader, draft, vehicles) {
  /** @type {unknown} */
  const entering = enteringMembers(location, trader);
  const all = /** @type {Holder[]} */ (entering);
  const members = draft.mode === "separately" ? all.filter((m) => m.uuid === trader.uuid) : all;
  /** @type {unknown} */
  const manifest = loadsOf([...members, ...vehicles], { traderUuid: members.map((m) => m.uuid) }).rows;
  const rows = /** @type {Array<{label: string, stones: number, valueGp: number, unitGp: number, holderUuid: string, holderName: string, itemId: string}>} */ (manifest);
  const goods = rows.map((row) => {
    const key = goodKey(row.holderUuid, row.itemId);
    return {
      key,
      label: row.label,
      holder: row.holderName,
      stones: loc("ventures.desk.stone", { n: Math.round(row.stones * 100) / 100 }),
      value: gpLabel(row.valueGp),
      valueTip: loc("ventures.entry.valueTip", { price: gpLabel(row.unitGp) }),
      smuggled: draft.smuggled.has(key),
      smuggleAria: loc("ventures.goods.smuggleLabel", { label: row.label }),
    };
  });
  const gear = members.flatMap((member) => {
    /** @type {unknown} */
    const candidates = saleCandidates(asActor(member));
    return /** @type {Array<{itemId: string, name: string, quantity: number}>} */ (candidates).map((c) => {
      const key = goodKey(member.uuid, c.itemId);
      return {
        key,
        label: c.quantity > 1 ? `${c.name} ×${c.quantity}` : c.name,
        holder: member.name,
        forSale: draft.forSale.has(key),
        smuggled: draft.smuggled.has(key),
        saleAria: loc("ventures.goods.forSaleLabel", { label: c.name }),
        smuggleAria: loc("ventures.goods.smuggleLabel", { label: c.name }),
      };
    });
  });
  return { goods, gear };
}

/**
 * The mercantile network some entrant holds: the ways a solicitation may use
 * it, and whether it counts on this visit. Null where nobody holds one.
 * @param {Place} location
 * @param {Holder[]} entrants
 * @param {Draft} draft
 * @returns {{options: object[] | null, lines: string[]} | null}
 */
function networkOf(location, entrants, draft) {
  const held = entrants.map((actor) => ({ actor, steps: networkSteps(asActor(actor)) }));
  const holders = held.filter(({ actor, steps }) => hasEffectFlag(asActor(actor), "marketClass") || steps.impactStep > 0);
  if (!holders.length) return null;
  const visitStartDay = dayOfWorldTime(game.time.worldTime);
  const modes = ["auto", ...(holders.some((h) => h.steps.classStep > 0) ? ["class"] : []), ...(holders.some((h) => h.steps.impactStep > 0) ? ["impact"] : [])];
  return {
    options: modes.length > 1 ? modes.map((value) => ({ value, label: loc(`ventures.network.mode.${value}`), selected: value === draft.networkMode })) : null,
    lines: holders.map(({ actor }) => loc(`ventures.network.${marketKnownTo(asActor(location), asActor(actor), { visitStartDay }) ? "counted" : "notCounted"}`, { name: actor.name })),
  };
}

/**
 * The moorage and stabling fields for what is brought.
 * @param {Draft} draft
 * @param {Holder[]} vehicles
 * @returns {{at: object[], stabling: object[], animals: object[]}}
 */
function stayFields(draft, vehicles) {
  return {
    at: STAY_AT.map((value) => ({ value, label: loc(`ventures.stay.atOption.${value}`), selected: value === draft.stayAt })),
    stabling: vehicles.filter((v) => v.system.kind !== "sea").map((v) => {
      const as = draft.stabled[v.uuid] ?? String(stabledAsOf(v));
      return { uuid: v.uuid, label: loc("ventures.stay.stabledAs", { name: v.name }), options: STABLED_AS.map((value) => ({ value, label: loc(`ventures.stay.as.${value}`), selected: value === as })) };
    }),
    animals: Object.keys(STAY_ANIMALS).map((unit) => ({ unit, label: loc(`ventures.stay.animal.${unit}`), count: draft.animals[unit] ?? 0 })),
  };
}

/**
 * Everything the entry form draws.
 * @param {EntrySheet} sheet
 * @param {Holder} trader
 * @param {QuoteHtml} quoteHtml the gate's account of a declaration, or why it refuses one
 * @returns {object}
 */
export function entryContext(sheet, trader, quoteHtml) {
  const { actor: location } = sheet;
  const party = partyAt(location, trader);
  const draft = draftOf(sheet, trader, party);
  const separately = draft.mode === "separately";
  const declaration = declarationOf(draft, party);
  /** @type {unknown} */
  const answer = entryQuote(asActor(location), asActor(trader), { ...declaration, vehicles: declaration.vehicles.map(asActor) });
  const answered = /** @type {Quote} */ (answer);
  const quote = answered.error ? null : answered;
  const charges = quote ? chargesOf(quote, draft) : [];
  const impact = quote && impactOf(location, quote.capacitySt, separately ? party.shareOf : 0);
  return {
    modes: party.locked || party.members.length > 1 ? VENTURE_MODES.map((value) => ({ value, label: loc(`ventures.mode.${value}`), selected: value === draft.mode })) : null,
    locked: party.locked,
    modeHint: loc(party.locked ? "ventures.mode.locked" : "ventures.mode.hint"),
    vehicles: party.owned.map((v) => {
      const through = party.through.has(v.uuid);
      const stone = Math.round(/** @type {{capacity?: number} | null} */ (holdOf(v))?.capacity ?? 0);
      return { uuid: v.uuid, name: v.name, note: `${loc("ventures.vehicleCapacity", { stone })}${through ? ` ${loc("ventures.vehicleThrough")}` : ""}`, through, checked: !through && draft.vehicles.has(v.uuid) };
    }),
    otherSt: draft.otherSt,
    sneak: draft.sneak,
    network: networkOf(location, separately ? [trader] : party.members, draft),
    stay: stayFields(draft, declaration.vehicles),
    ...bringing(location, trader, draft, declaration.vehicles),
    tiles: quote ? tilesOf(quote, charges, impact) : [],
    charges: mayEditThrows(game.user) ? charges.map(({ key, label, cp, span }) => ({ key, label, value: cp === null || span ? "" : cp / 100, rolled: chargeLabel(cp, span) })) : [],
    quoteHtml: quoteHtml(location, trader, declaration),
    refused: !quote,
    payLabel: payLabel(quote, charges),
  };
}

/**
 * The trader's declaration as the entry is posted with it.
 * @param {EntrySheet} sheet
 * @param {Holder} trader
 * @returns {object}
 */
export function entryPayload(sheet, trader) {
  const party = partyAt(sheet.actor, trader);
  const draft = draftOf(sheet, trader, party);
  const { vehicles, otherSt, forSale, smuggled, sneak, stayAt, stabled, animals } = declarationOf(draft, party);
  return { vehicleUuids: vehicles.map((v) => v.uuid), cargoSt: otherSt, forSale, smuggled, sneak, mode: draft.mode, networkMode: draft.networkMode, stayAt, stabled, animals, tollGp: draft.tollGp, tariffGp: draft.tariffGp };
}

/**
 * A set with a ticked box's value in it, or an unticked one's out.
 * @param {Set<string>} set
 * @param {{value: string, checked: boolean}} box
 * @returns {Set<string>}
 */
const marked = (set, { value, checked }) => new Set(checked ? [...set, value] : [...set].filter((v) => v !== value));

/**
 * Take one control's value into the draft.
 * @param {Draft} draft
 * @param {HTMLInputElement} control
 * @param {() => Set<string>} vehiclesFor the vehicles the draft's mode starts from
 */
function take(draft, control, vehiclesFor) {
  const { dataset, value, checked } = control;
  const key = dataset["entryKey"] ?? "";
  const whole = Math.max(0, Math.floor(Number(value) || 0));
  /** @type {Record<string, () => unknown>} */
  const takers = {
    mode: () => Object.assign(draft, { mode: value }, { vehicles: vehiclesFor() }),
    vehicle: () => (draft.vehicles = marked(draft.vehicles, control)),
    otherSt: () => (draft.otherSt = whole),
    forSale: () => (draft.forSale = marked(draft.forSale, control)),
    smuggle: () => (draft.smuggled = marked(draft.smuggled, control)),
    sneak: () => (draft.sneak = checked),
    networkMode: () => (draft.networkMode = value),
    stayAt: () => (draft.stayAt = value === "anchor" ? "anchor" : "berth"),
    stabled: () => (draft.stabled[key] = value),
    animal: () => (draft.animals[key] = whole),
    tollGp: () => (draft.tollGp = typedOver(value)),
    tariffGp: () => (draft.tariffGp = typedOver(value)),
  };
  takers[dataset["entry"] ?? ""]?.();
}

/**
 * Follow the entry form. Its controls carry no field name and their events
 * stop here, so the sheet's submit-on-change form never sees them. A typed
 * number redraws only the figures it moves, so the field and the button
 * beneath it stay where the pointer found them; anything else redraws the form.
 * @param {EntrySheet} sheet
 * @param {Holder | null} trader
 * @param {QuoteHtml} quoteHtml
 */
export function bindEntry(sheet, trader, quoteHtml) {
  const host = /** @type {HTMLElement | null} */ (sheet.element.querySelector("[data-venture-entry]"));
  if (!host || !trader) return;
  /** @type {(event: Event) => Promise<void>} */
  const follow = async (event) => {
    event.stopPropagation();
    const control = /** @type {HTMLInputElement} */ (event.target);
    const typed = control.type === "number";
    if (!control.dataset["entry"] || typed !== (event.type === "input")) return;
    const party = partyAt(sheet.actor, trader);
    const draft = draftOf(sheet, trader, party);
    take(draft, control, () => startingVehicles(party, control.value === "separately" ? [trader] : party.members));
    const opened = new Set([...host.querySelectorAll("details[open]")].map((el) => el.getAttribute("data-entry-fold")));
    const html = await foundry.applications.handlebars.renderTemplate(TEMPLATE, { entry: entryContext(sheet, trader, quoteHtml) });
    const drawn = new DOMParser().parseFromString(html, "text/html").body;
    if (typed) {
      for (const live of host.querySelectorAll("[data-entry-live]")) {
        const next = drawn.querySelector(`[data-entry-live="${live.getAttribute("data-entry-live")}"]`);
        if (next && !live.contains(control)) live.replaceWith(next);
      }
      return;
    }
    for (const fold of drawn.querySelectorAll("details")) fold.open = opened.has(fold.getAttribute("data-entry-fold"));
    host.replaceChildren(...drawn.childNodes);
    const { entry, entryKey = "" } = control.dataset;
    const same = /** @type {HTMLInputElement[]} */ ([...host.querySelectorAll(`[data-entry="${entry}"]`)]);
    const back = same.find((el) => (el.dataset["entryKey"] ?? "") === entryKey && (el.type !== "checkbox" || el.value === control.value));
    back?.focus();
  };
  /** @type {(event: Event) => void} */
  const onEvent = (event) => {
    follow(event).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | the entry form could not be redrawn`, error);
    });
  };
  host.addEventListener("change", onEvent);
  host.addEventListener("input", onEvent);
  host.addEventListener("keydown", (event) => {
    // Enter in a form's field submits the form.
    if (event.key === "Enter" && /** @type {Element} */ (event.target).matches("input")) event.preventDefault();
  });
}

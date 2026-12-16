/**
 * The Details tab's price ledger — each line of the build-up from the listed
 * price to what the item is worth now. Pure: it takes the layers as plain
 * data and returns labelled lines, so the arithmetic can be asserted offline.
 *
 * The order is the rules' own, and it is `properties.mjs`'s order: a variation
 * that scales the listed price (a silver plating) goes first, flat surcharges
 * (a masterwork tier) are added second, a variation that scales the whole goes
 * next, and a condition's resale fraction scales the whole last. This file
 * restates none of those values — every multiplier and surcharge arrives as an
 * argument.
 */
import { MODULE_ID } from "../constants.mjs";
import { magicKnowledge, apparentValueOf } from "../../lib/item-model.mjs";

/**
 * @param {object} p
 * @param {number} p.base              the listed (pristine) price
 * @param {{name:string, baseMul?:number, add?:number, mul?:number, tip?:string}[]} [p.variations]
 *   the variations the item holds, each with where its figures were read from
 * @param {{label:string, mul:number}|null} [p.condition]  the scavenged resale fraction
 * @returns {{lines:{key:string,label:string,op:string|null,amount:number,running:number,tip?:string}[], final:number}}
 */
export function priceLedger({ base = 0, variations = [], condition = null } = {}) {
  const lines = [];
  let running = Number(base) || 0;
  lines.push({ key: "listed", label: null, op: null, amount: running, running });
  const tipOf = (v) => (v.tip ? { tip: v.tip } : {});

  // Base multipliers first: any variation scaling the listed price.
  for (const v of variations) {
    if (v.baseMul && v.baseMul !== 1) {
      running *= v.baseMul;
      lines.push({ key: `variation:${v.name}`, label: v.name, op: "mul", amount: v.baseMul, running, ...tipOf(v) });
    }
  }
  // Flat surcharges second.
  for (const v of variations) {
    if (v.add) {
      running += v.add;
      lines.push({ key: `variation:${v.name}:add`, label: v.name, op: "add", amount: v.add, running, ...tipOf(v) });
    }
  }
  // Whole-price multipliers last.
  for (const v of variations) {
    if (v.mul && v.mul !== 1) {
      running *= v.mul;
      lines.push({ key: `variation:${v.name}:mul`, label: v.name, op: "mul", amount: v.mul, running, ...tipOf(v) });
    }
  }
  if (condition?.mul && condition.mul !== 1) {
    running *= condition.mul;
    lines.push({ key: "condition", label: condition.label, op: "mul", amount: condition.mul, running });
  }
  const final = Math.round(running * 100) / 100;
  return { lines: lines.map((l) => ({ ...l, running: Math.round(l.running * 100) / 100 })), final };
}

/**
 * The full ledger and the one a seat that may not see concealed variations
 * reads (the same ledger without the variations flagged `hidden`), with the
 * figure each seat is shown. The document's own price is the truth the ledger
 * explains: where it disagrees with the full ledger (a hand-edited cost) it is
 * every seat's figure, so a price a concealed variation explains is never read
 * as a hand edit.
 * @param {object} p  `priceLedger`'s inputs, each variation also carrying `hidden`
 * @param {number|null} [p.current]  the document's own price; omitted, the full ledger's
 * @returns {{ledger: object, seenLedger: object, current: number, disagrees: boolean, seenFinal: number}}
 */
export function priceViews({ current = null, ...inputs } = {}) {
  const variations = inputs.variations ?? [];
  const ledger = priceLedger(inputs);
  const seenLedger = variations.some((v) => v.hidden) ? priceLedger({ ...inputs, variations: variations.filter((v) => !v.hidden) }) : ledger;
  const price = current ?? ledger.final;
  const disagrees = Math.abs(price - ledger.final) >= 0.005;
  return { ledger, seenLedger, current: price, disagrees, seenFinal: disagrees ? price : seenLedger.final };
}

/**
 * The ledger's inputs read off an item's data (a document serves as well) and
 * the variations it holds, each a document or its plain data: the listed price
 * (the pristine snapshot's, else the item's own), each variation's `hidden`
 * flag and cost terms, and the scavenged resale fraction. Pure.
 * @param {object} data  the item's data or document
 * @param {object[]} [variations]
 * @returns {{base: number, variations: {hidden: boolean, baseMul: number, add: number, mul: number}[], condition: {label: string, mul: number}|null}}
 */
export function costInputsFrom(data, variations = []) {
  const flags = data?.flags?.[MODULE_ID] ?? {};
  const sc = flags.scavenged;
  return {
    base: Number(flags.pristine?.cost ?? data?.system?.cost ?? 0),
    variations: variations.map((v) => ({
      hidden: Boolean(v.system?.hidden),
      baseMul: Number(v.system?.cost?.baseMul ?? 1),
      add: Number(v.system?.cost?.add ?? 0),
      mul: Number(v.system?.cost?.mul ?? 1),
    })),
    condition: sc && Number.isFinite(sc.valueMultiplier) && sc.valueMultiplier !== 1 ? { label: (sc.labels ?? []).join("; "), mul: sc.valueMultiplier } : null,
  };
}

/**
 * The unit price of an item as a seat reads it, from its data and the
 * variations it holds (`costInputsFrom`'s). The Judge's (`gm`) is the item's
 * own `system.cost`, which holds every variation; any other seat's leaves out
 * the concealed ones (`priceViews`' seen figure). With no concealed variation
 * every seat reads the item's own price.
 * @param {object} data
 * @param {object[]} [variations]
 * @param {{gm?: boolean}} [seat]
 * @returns {number}
 */
export function costSeenFrom(data, variations = [], { gm = false } = {}) {
  const current = Number(data?.system?.cost ?? 0);
  if (gm || variations.every((v) => !v?.system?.hidden)) return current;
  return priceViews({ ...costInputsFrom(data, variations), current }).seenFinal;
}

/**
 * What a seat holding an item is shown it is worth: `costSeenFrom`'s figure,
 * except for a magic item the seat has not fully identified. Its `system.cost`
 * is its true worth, which that seat is not told (the item sheet's value badge
 * reads the same line), so it reads the apparent figure the markets flag holds
 * (`apparentValueOf`: the printed figure, else the derived one), or null where neither stands. A Judge's seat, a seat
 * that has fully identified the item and a mundane item read `costSeenFrom`'s.
 * Reads the holder's knowledge, so a shop pricing its own stock keeps
 * `costSeenFrom`.
 * @param {object} data
 * @param {object[]} [variations]
 * @param {{gm?: boolean}} [seat]
 * @returns {number|null}
 */
export function worthSeenFrom(data, variations = [], { gm = false } = {}) {
  if (!gm) {
    const { magical, identified } = magicKnowledge(data, { isGM: false });
    if (magical && identified !== "full") return apparentValueOf(data);
  }
  return costSeenFrom(data, variations, { gm });
}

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

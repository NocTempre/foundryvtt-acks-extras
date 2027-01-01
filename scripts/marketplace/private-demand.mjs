// @ts-check
/**
 * Demand is private to the character who learned it (the Judge's rule).
 *
 * The module shares each assessment with the assessor's whole party. On a
 * market's sheet a player is shown the acting character's own readings
 * instead, and the places that list the party's give way. This file only
 * reads and writes the page it is handed, so the node tests can reach it.
 */

const HIDDEN = "acks-marketplace-hidden";

/** A reading as acks-extras writes one: `+2`, `0`, `-1`, or a dash where nothing is known. */
export function demandText(/** @type {any} */ dm) {
  if (dm == null || !Number.isFinite(Number(dm))) return "—";
  return Number(dm) > 0 ? `+${Number(dm)}` : String(Number(dm));
}

/**
 * Put away what would show the party's demand, and the switch that shows the
 * true figures to everyone.
 * @param {{_ventureView?: string}} sheet  the market's sheet, which remembers the Ventures view shown
 * @param {HTMLElement} html
 * @param {{isGM: boolean}} seat
 */
export function hidePartyDemand(sheet, html, { isGM }) {
  const hide = (/** @type {any} */ selector) => {
    for (const el of html.querySelectorAll(selector)) el.classList.add(HIDDEN);
  };
  hide('[data-action="togglePlayersSeeDemand"]');
  if (isGM) return;
  hide('.tab[data-tab="trade"] .acks-extras-markets-demand, .tab[data-tab="trade"] .acks-extras-markets-reports, .tab[data-tab="ventures"] .acks-extras-markets-reports, .acks-extras-markets-parties');
  hide('[data-venture-view="demand"], [data-venture-goto="demand"], [data-venture-panel="demand"]');
  if (sheet._ventureView === "demand") {
    sheet._ventureView = "goods";
    /** @type {HTMLElement | null} */ (html.querySelector('[data-venture-view="goods"]'))?.click();
  }
}

/**
 * Write the acting character's own readings into the Goods table's demand
 * column. The column is found by its place in the row, the second cell: the
 * row names its good, and the cells carry no name of their own.
 * @param {HTMLElement} tab  the Ventures tab
 * @param {Record<string, {dm: number}>} entries  the character's market map, by good
 * @param {{tip: string}} words
 */
export function showOwnDemand(tab, entries, { tip }) {
  for (const row of /** @type {NodeListOf<HTMLElement>} */ (tab.querySelectorAll("tr[data-good-row]"))) {
    const cell = /** @type {HTMLElement | undefined} */ (row.children[1]);
    if (!cell?.classList.contains("acks-nums")) continue;
    cell.textContent = demandText(entries[String(row.dataset["goodRow"])]?.dm);
    cell.dataset["tooltipText"] = tip;
  }
}

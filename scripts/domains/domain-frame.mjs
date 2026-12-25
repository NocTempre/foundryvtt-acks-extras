/**
 * The domain sheet's frame, decided offline: the chips naming the ruler and
 * the liege, every cell of the row of sums with its reading, its tooltip and
 * the page it opens, and the lines saying what those figures leave out. Pure
 * over the sums the sheet has already read (`familiesOf`, `hexCountOf`,
 * `strongholdValueOf`, `ledgerFor`) and a `loc` for the words, so it runs
 * without Foundry; domain-sheet.mjs binds it to the window.
 *
 * The row shows what the record states and nothing more: a count with rows
 * nobody counted reads as "at least" (`more`), and an income whose ledger is
 * partial says so rather than showing a smaller figure as exact. A cell is a
 * press that opens the page where its figure is kept, on every seat: it reads,
 * and writes nothing.
 */

/** A figure as the sheet shows it: the number, rounded to the hundredth, or a dash for none. */
export function shownFigure(n) {
  if (n === null || n === undefined || n === "") return "—";
  const v = Number(n);
  return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "—";
}

/** One rail cell: its reading, with "+" where rows went uncounted and `least` beside it, and a tooltip naming both. */
function railCell({ key, icon, name, value, more = false, least = null, partial = false, partialNote = "", tab }, loc) {
  const figure = `${shownFigure(value)}${more ? "+" : ""}`;
  const reading = least === null ? figure : loc("frame.of", { have: figure, need: shownFigure(least) });
  const said = loc("frame.cell", { name, reading });
  return {
    key,
    icon,
    name,
    reading,
    partial,
    tab,
    title: partial ? `${said} — ${partialNote}` : said,
  };
}

/**
 * The row of sums: peasant and urban families, hexes, the stronghold's value
 * against the least it should be, and the month's income.
 * @param {object} input
 * @param {{peasant: number, urban: number, urbanUnknown: number}} input.families `familiesOf`
 * @param {{total: number, unknown: number}} input.hexCount
 * @param {{total: number, unknown: number}} input.strongholdValue
 * @param {number | null} [input.minimumGp] what the stronghold should be worth; null where nothing says
 * @param {{totals: {revenue: number, expenses: number, income: number}, partial: boolean}} input.ledger `ledgerFor`
 * @param {string} input.partialNote what the partial ledger lacks, in words
 * @param {(key: string, data?: object) => string} loc
 * @returns {object[]}
 */
export function railOf({ families, hexCount, strongholdValue, minimumGp = null, ledger, partialNote = "" }, loc) {
  const cell = (spec) => railCell(spec, loc);
  return [
    cell({ key: "peasant", icon: "fa-solid fa-wheat-awn", name: loc("field.peasantFamilies"), value: families?.peasant ?? 0, tab: "hexes" }),
    cell({ key: "urban", icon: "fa-solid fa-city", name: loc("field.urbanFamilies"), value: families?.urban ?? 0, more: (families?.urbanUnknown ?? 0) > 0, tab: "places" }),
    cell({ key: "hexes", icon: "fa-solid fa-map", name: loc("field.hexes"), value: hexCount?.total ?? 0, more: (hexCount?.unknown ?? 0) > 0, tab: "hexes" }),
    cell({ key: "stronghold", icon: "fa-solid fa-chess-rook", name: loc("field.strongholdGp"), value: strongholdValue?.total ?? 0, more: (strongholdValue?.unknown ?? 0) > 0, least: minimumGp, tab: "stronghold" }),
    cell({ key: "income", icon: "fa-solid fa-scale-balanced", name: loc("field.incomeGp"), value: ledger?.totals?.income, partial: Boolean(ledger?.partial), partialNote, tab: "revenue" }),
  ];
}

/**
 * The two chips: who rules the domain and whom it answers to. Each names the
 * actor where there is one (a press opens its sheet, struck through where it
 * is gone), else the record's own word for it, typed in `field`, else that
 * there is none. Each takes a drop (`zone`) and, for a seat that can edit, a
 * picker and a clear.
 * @param {object} input
 * @param {{uuid: string, name: string, missing: boolean}|null} input.ruler
 * @param {string} input.rulerName the record's word for a ruler with no actor
 * @param {{uuid: string, name: string, missing: boolean}|null} input.liege
 * @param {string} input.liegeName
 * @param {boolean} input.canEdit
 * @returns {{ruler: object, liege: object}}
 */
export function chipsOf({ ruler, rulerName = "", liege, liegeName = "", canEdit = false }, loc) {
  /** @type {(spec: {ref: {uuid: string, name: string, missing: boolean} | null, word: string, none: string, pick: string, clear: string, tip: string, zone: string, field: string, icon: string, role: string, pickLabel: string}) => object} */
  const chip = ({ ref, word, none, pick, clear, tip, ...named }) => ({
    ...named,
    word,
    none,
    tip: canEdit ? tip : "",
    name: ref?.name || word || none,
    uuid: ref?.uuid ?? "",
    missing: Boolean(ref?.missing),
    empty: !ref && !word,
    pick: canEdit ? pick : null,
    clear: canEdit && ref ? clear : null,
  });
  return {
    ruler: chip({ zone: "ruler", field: "system.rulerName", icon: "fa-solid fa-crown", role: loc("field.ruler"), ref: ruler, word: rulerName, none: loc("frame.noRuler"), pick: "pickRuler", pickLabel: loc("frame.pickRuler"), clear: "clearRuler", tip: loc("hint.rulerDrop") }),
    liege: chip({ zone: "liege", field: "system.liegeName", icon: "fa-solid fa-sitemap", role: loc("field.liege"), ref: liege, word: liegeName, none: loc("frame.noLiege"), pick: "pickLiege", pickLabel: loc("frame.pickLiege"), clear: "clearLiege", tip: loc("hint.liegeDrop") }),
  };
}

/**
 * What the sums leave out, in words, one line per figure that does:
 * the settlements, the territory rows and the structures with no figure, and
 * the ledger's unset and unknown lines. Empty when every figure is whole.
 * @returns {Array<{key: string, tab: string, name: string, note: string}>} `tab` is the page they are set on
 */
export function leftOutOf({ families, hexCount, strongholdValue, ledger, partialNote = "" }, loc) {
  const rows = [];
  const n = (v) => Number(v) || 0;
  if (n(families?.urbanUnknown)) rows.push({ key: "urban", tab: "places", name: loc("field.urbanFamilies"), note: loc("sheet.urbanUnknown", { n: n(families.urbanUnknown) }) });
  if (n(hexCount?.unknown)) rows.push({ key: "hexes", tab: "hexes", name: loc("field.hexes"), note: loc("sheet.hexesUnknown", { n: n(hexCount.unknown) }) });
  if (n(strongholdValue?.unknown)) rows.push({ key: "stronghold", tab: "stronghold", name: loc("field.strongholdValue"), note: loc("frame.costsUnknown", { n: n(strongholdValue.unknown) }) });
  if (ledger?.partial) rows.push({ key: "ledger", tab: "revenue", name: loc("field.income"), note: partialNote });
  return rows;
}

/**
 * The frame's whole context, built once per render, each list in the order it is drawn.
 * @returns {{chipList: object[], rail: object[], leftOut: object[]}}
 */
export function buildDomainFrame(input, loc) {
  const { ruler, liege } = chipsOf(input, loc);
  return { chipList: [ruler, liege], rail: railOf(input, loc), leftOut: leftOutOf(input, loc) };
}

/**
 * The words of the `gnosis` cast procedure (`cast-gnosis.mjs`): what turns the
 * lang keys, fragments and figures the pure core returns into the text a seat
 * reads, on the casting client. FOUNDRY-FREE: every string is made by an injected
 * `loc` that takes a FULL lang key and its data.
 *
 * - `fragmentText` words one fragment `{key, data}` (a key under
 *   `ACKS-MAGIC.gnosis.<key>` and what it formats). Data a lang string cannot take is
 *   made text first: a list of throw parts, a pace key, a band, a signed part, a
 *   figure with no value (a dash), and a page reference (`tip.cite` with a null
 *   `cite` stands for the shipped page of its `figure`; a `byHand` table reads
 *   "set by hand").
 * - `wordSections` makes the card's roll-card sections from the stored section
 *   rows. A row's `press` rides through as a name, never a button: the card gives
 *   it to the seat that owns the caster (`cast-card.mjs`).
 * - `wordBand` makes the dialog band's context: paces with their glyph, the
 *   situational box, the store menu, the extemporaneous tick and the parts, each tooltip as text.
 * - `wordGnosis` wraps a procedure so its `perform` and `band` answer in words.
 *
 * A figure the world did not import is a dash and its tooltip the page alone;
 * nothing here states a number.
 */

import { PREFIX } from "./gnosis-parts.mjs";
import { cleanCell } from "./ceremony-tables.mjs";
import { signed as signedFigure } from "../lib/frame-model.mjs";
import { iconFor } from "../lib/icons.mjs";

/** The glyph of each pace: a game-icons file, and the Font Awesome icon that stands in where that module is not active. */
const PACE_GLYPHS = Object.freeze({
  hasty: { file: "wingfoot", fa: "fa-rabbit-running" },
  regular: { file: "hourglass", fa: "fa-hourglass-half" },
  methodical: { file: "sands-of-time", fa: "fa-hourglass-end" },
});

/** A figure that stands where nothing was read. */
const DASH = "—";

/** A figure as text: a dash where there is none. */
const shown = (v) => (v === null || v === undefined || v === "" ? DASH : String(v));

/** A part's value as a signed figure: a plus for a positive one, a dash where there is none. */
const signed = (v) => (Number.isFinite(Number(v)) && v !== null && v !== "" ? signedFigure(Number(v)) : DASH);

/** A natural-roll band `{min, max}` as text, an open bound being null. */
const bandText = (min, max) => {
  if (min === null || min === undefined) return max === null || max === undefined ? DASH : `<= ${max}`;
  return max === null || max === undefined ? `>= ${min}` : min === max ? String(min) : `${min}-${max}`;
};

/** The page a figure is printed on, as text: "set by hand" where a hand set the table, else the table's page, else the shipped page of the figure. */
function pageOf(data, loc) {
  if (data.byHand === true) return loc(`${PREFIX}.tip.byHand`);
  if (data.cite) return String(data.cite);
  const figure = data.figure ?? data.kind;
  return figure ? loc(`${PREFIX}.cite.${figure}`) : "";
}

/** A page as the suffix of a tooltip, or nothing. */
const suffixOf = (data, loc) => {
  const page = pageOf(data, loc);
  return page ? ` (${page})` : "";
};

/**
 * One fragment as text.
 *
 * @param {{key: string, data?: object}|null} frag  a key under the procedure's root and its data
 * @param {(key: string, data?: object) => string} loc  takes a full lang key
 * @returns {string}
 */
export function fragmentText(frag, loc) {
  if (!frag?.key) return "";
  const data = frag.data ?? {};
  const name = frag.key.startsWith(`${PREFIX}.`) ? frag.key.slice(PREFIX.length + 1) : frag.key;
  const out = { ...data };
  if (name === "tip.cite") out.cite = pageOf(data, loc);
  else if (name.startsWith("tip.multiplier") || name.startsWith("tip.stigmaMarks") || name.startsWith("tip.damageMarks") || name.startsWith("tip.part.")) {
    out.cite = suffixOf(data, loc);
    out.value = name.startsWith("tip.part.") ? signed(data.value) : shown(data.value);
    out.score = shown(data.score);
    out.level = shown(data.level);
  } else if (name === "row.throwDetail") {
    out.pace = loc(`${PREFIX}.pace.${data.pace}`);
    out.parts = (/** @type {import("./gnosis-parts.mjs").ThrowPart[]} */ (data.parts ?? [])).map((p) => `${p.label ?? loc(`${PREFIX}.part.${p.key}`)} ${signed(p.value)}`).join(", ");
  } else if (name === "tip.gridIncludes") out.parts = (data.parts ?? []).map((p) => loc(`${PREFIX}.gridPart.${p}`)).join(", ");
  else if (name === "tip.botchBand") out.band = bandText(data.min, data.max);
  else for (const key of Object.keys(out)) out[key] = shown(out[key]);
  return loc(frag.key, out);
}

/** A list of fragments as one tooltip, parts joined by a dot. */
const tipText = (frags, loc) => (frags ?? []).map((f) => fragmentText(f, loc)).filter(Boolean).join(" · ");

/** The emphasis of a throw's outcome. */
const emphasisOf = (outcome) => (outcome === "success" ? "success" : outcome === "failure" || outcome === "botch" ? "failure" : undefined);

/** One stored section row as a roll-card row. */
function wordRow(row, loc) {
  const tips = row.tips ?? {};
  const out = { name: loc(row.nameKey), total: shown(row.total) };
  if (row.key === "throw") {
    const natural = Number.isFinite(row.natural) ? loc(`${PREFIX}.row.natural`, { natural: row.natural }) : "";
    out.detail = [natural, fragmentText(row.detail, loc)].filter(Boolean).join(" · ");
    if (Number.isFinite(row.target)) out.target = row.target;
    if (row.outcome) Object.assign(out, { outcome: loc(`${PREFIX}.outcome.${row.outcome}`), emphasis: emphasisOf(row.outcome) });
    if (tips.target?.length) out.targetTooltip = tipText(tips.target, loc);
    if (tips.outcome?.length) out.outcomeTooltip = tipText(tips.outcome, loc);
  } else if (row.key === "mishapThrow") {
    out.detail = Number.isFinite(row.natural) ? loc(`${PREFIX}.row.natural`, { natural: row.natural }) : "";
    if (Number.isFinite(row.target)) out.target = row.target;
    out.outcome = loc(`${PREFIX}.outcome.${row.passed ? "passed" : "failed"}`);
    out.emphasis = row.passed ? "success" : "failure";
  } else if (row.key === "mishap") {
    out.detail = fragmentText(row.detail, loc);
    out.total = shown(row.total);
    if (row.cell) out.outcome = String(row.cell);
  } else {
    // A figure the world did not import stays blank: its tooltip carries the page and no words say it is missing.
    const why = row.reason && row.reason !== "noFigure" && row.detail === null ? loc(`${PREFIX}.reason.${row.reason}`) : "";
    out.detail = row.detail ? fragmentText(row.detail, loc) : why;
    if (row.press) out.press = row.press;
  }
  const total = tipText(tips.total, loc) || tipText(tips.detail, loc);
  if (total) out.tooltipText = total;
  return out;
}

/**
 * The stored section rows (`gnosisSections`) as the card's roll-card sections:
 * every string made, a total a dash where nothing was written.
 *
 * @param {object[]|null} sections  lang keys and fragments
 * @param {(key: string, data?: object) => string} loc  takes a full lang key
 * @returns {object[]}
 */
export function wordSections(sections, loc) {
  return (sections ?? []).map((section) => ({ title: loc(section.titleKey), rows: (section.rows ?? []).map((row) => wordRow(row, loc)) }));
}

/**
 * The dialog band's context as text. Each pace's glyph is `iconFor`'s: the
 * game-icons file where that module is active, else a Font Awesome icon.
 *
 * @param {object} context  `band()`'s context
 * @param {(key: string, data?: object) => string} loc  takes a full lang key
 */
export function wordBand(context, loc) {
  const paces = (context.paces ?? []).map((p) => {
    const glyph = PACE_GLYPHS[p.key] ?? { file: "", fa: "fa-circle" };
    return {
      key: p.key,
      selected: p.selected === true,
      word: loc(`${PREFIX}.pace.${p.key}`),
      time: cleanCell(p.time),
      modifier: p.modifier === null || p.modifier === undefined ? "" : signed(p.modifier),
      tip: fragmentText(p.tip, loc),
      glyph: glyph.file ? iconFor(glyph.file, glyph.fa) : { fa: glyph.fa },
    };
  });
  const parts = (/** @type {import("./gnosis-parts.mjs").BandPart[]} */ (context.parts ?? [])).map((p) => ({ key: p.key, name: p.label ?? loc(p.nameKey), value: p.key === "target" ? (p.value === null ? DASH : `${p.value}+`) : p.key === "needs" ? shown(p.value) : signed(p.value), tip: tipText(p.tips, loc) }));
  const store = (/** @type {{value: string, key: string, name: string, selected: boolean}[]} */ (context.store ?? [])).map(({ value, key, name, selected }) => ({ value, selected, label: loc(`${PREFIX}.band.store.${key}`, { name }) }));
  return { pace: context.pace, store, situational: context.situational ?? "", extemporaneous: context.extemporaneous ?? "", paces, parts };
}

/**
 * A procedure whose `perform` answers in sections the card draws and whose
 * `band` answers in text. Every other member is the procedure's own.
 *
 * @param {object} procedure  `makeGnosisProcedure`'s
 * @param {{loc: (key: string, data?: object) => string}} o
 */
export function wordGnosis(procedure, { loc }) {
  const { band, perform, ...rest } = procedure;
  return {
    ...rest,
    ...(band ? { band: (ctx, answer) => { const made = band(ctx, answer); return made ? { ...made, context: wordBand(made.context ?? {}, loc) } : made; } } : {}),
    ...(perform ? { perform: async (ctx, answer) => { const done = await perform(ctx, answer); return { ...done, sections: wordSections(done?.sections, loc) }; } } : {}),
  };
}

/**
 * A cast card the procedure posted raw, with its performed sections in words.
 *
 * @param {object} card
 * @param {(key: string, data?: object) => string} loc  takes a full lang key
 */
export const wordCard = (card, loc) => ({ ...card, procedure: { ...card.procedure, sections: wordSections(card.procedure?.sections, loc) } });

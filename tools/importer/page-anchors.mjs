/**
 * Page-anchor readers for dev tooling: the heading, run-in, spoils and stat-pair
 * readers `compile-cookbook.mjs` and `harvest-page.mjs` use to find where an
 * entry sits on a page. They read a `pageItems` page and return text or anchors;
 * nothing at runtime calls them, so they live here and not in the shipped
 * importer.
 */
import { detectColumns, colOf, SPOIL_RE } from "../../scripts/importer/extract.mjs";

/** Items at or above this height are display headings; body type is smaller (matches `extract.mjs`). */
const HEADING_MIN_H = 12;

const joinProse = (items) =>
  items
    .sort((a, b) => a.y - b.y || a.x - b.x)
    .map((it) => it.str)
    .join("")
    .replaceAll(/\s+/g, " ")
    .trim();

/** Reconstruct display-heading lines from large items (headings span items). */
function displayHeadings(items, cols) {
  const big = items.filter((it) => it.h >= HEADING_MIN_H).map((it) => ({ ...it, col: colOf(it.x, cols) }));
  const lines = {};
  for (const it of big) (lines[`${it.col}:${Math.round(it.y / 3)}`] ||= []).push(it);
  return Object.values(lines)
    .map((arr) => arr.sort((a, b) => a.x - b.x))
    .map((arr) => ({ text: arr.map((a) => a.str).join("").replaceAll(/\s+/g, " ").trim(), y: arr[0].y, col: arr[0].col }))
    .filter((h) => h.text.length > 2);
}

/**
 * Every extraction anchor detected on a page: display headings plus run-in
 * candidates (line-initial `Name:` body items). Returned in column/reading
 * order with the mode each anchor needs.
 */
export function listHeadings({ items }) {
  const cols = detectColumns(items);
  const displays = displayHeadings(items, cols).map((h) => ({ text: h.text, mode: "display", col: h.col, y: h.y }));
  const runins = items
    .filter(
      (it) =>
        it.h < HEADING_MIN_H
        && /^[A-Z][^:]{1,38}:\s*$/.test(it.str.trim())
        && cols.some((c) => Math.abs(it.x - c) < 15),
    )
    .map((it) => ({ text: it.str.trim(), mode: "runin", col: colOf(it.x, cols), y: it.y }));
  return [...displays, ...runins].sort((a, b) => a.col - b.col || a.y - b.y);
}

/**
 * Display-heading mode: anchor on a large heading, collect same-column body
 * text until the next large heading in that column (or page end).
 */
export function extractDisplay({ items, height }, heading) {
  const cols = detectColumns(items);
  const heads = displayHeadings(items, cols);
  const anchor = heads.find((h) => h.text.toLowerCase().startsWith(heading.toLowerCase()));
  if (!anchor) return null;
  // A parent heading directly over a variant may own almost no prose, so keep
  // extending past sub-headings until enough text accumulates.
  const later = heads
    .filter((h) => h.col === anchor.col && h.y > anchor.y + 2)
    .sort((a, b) => a.y - b.y);
  const bounds = [...later.map((h) => h.y), height];
  let prose = "";
  let from = anchor.y;
  for (const yMax of bounds) {
    const body = items.filter(
      (it) => it.h < HEADING_MIN_H && colOf(it.x, cols) === anchor.col && it.y > from && it.y < yMax,
    );
    prose = `${prose} ${joinProse(body)}`.trim();
    if (prose.length >= 60) break;
    from = yMax;
  }
  return prose.length > 20 ? prose : null;
}

/**
 * Run-in mode: the entry heading is body-size bold. Find it by text, learn the
 * bold font's alias from the match (pdf.js aliases are per-document), then
 * collect until the next line-initial item with that alias (the next entry).
 */
export function extractRunin({ items, height }, heading) {
  const cols = detectColumns(items);
  const anchor = items.find((it) => it.str.trim().startsWith(heading));
  if (!anchor) return null;
  const col = colOf(anchor.x, cols);
  const stop = items
    .filter(
      (it) =>
        it !== anchor
        && it.alias === anchor.alias
        && colOf(it.x, cols) === col
        && it.y > anchor.y + 2
        && Math.abs(it.x - cols[col]) < 15,
    )
    .sort((a, b) => a.y - b.y)[0];
  const yMax = stop ? stop.y : height;
  const body = items.filter((it) => {
    if (it === anchor || colOf(it.x, cols) !== col) return false;
    const sameLineAfter = Math.abs(it.y - anchor.y) <= 2 && it.x > anchor.x;
    return sameLineAfter || (it.y > anchor.y + 2 && it.y < yMax);
  });
  const prose = joinProse(body);
  return prose.length > 20 ? prose : null;
}

/**
 * Spoils subsection: a bold run-in header followed by component bullets of
 * the form `name (weight, cost, effects)` (MM p. 169). Calibrates its font
 * alias like `extractRunin`. Returns [{name, weight6, cost, effects}].
 */
export function extractSpoils({ items, height }) {
  const cols = detectColumns(items);
  const anchor = items.find((it) => it.h < HEADING_MIN_H && it.str.trim() === "Spoils");
  if (!anchor) return [];
  const col = colOf(anchor.x, cols);
  const stop = items
    .filter(
      (it) =>
        it !== anchor
        && it.y > anchor.y + 2
        && colOf(it.x, cols) === col
        && (it.h >= HEADING_MIN_H || (it.alias === anchor.alias && Math.abs(it.x - cols[col]) < 15)),
    )
    .sort((a, b) => a.y - b.y)[0];
  const yMax = stop ? stop.y : height;
  const text = joinProse(items.filter((it) => colOf(it.x, cols) === col && it.y > anchor.y && it.y < yMax));
  const spoils = [];
  for (const m of text.matchAll(SPOIL_RE)) {
    const stone = m[2] ? parseInt(m[2], 10) : 0; // whole-stone part is optional
    spoils.push({
      name: m[1].trim(),
      weight6: stone * 6 + (m[3] ? parseInt(m[3], 10) : 0),
      cost: parseInt(m[4].replaceAll(",", ""), 10),
      effects: (m[5] ?? "").split(",").map((s) => s.trim()).filter(Boolean),
    });
  }
  return spoils;
}

const LABEL_RE = /^[A-Z][A-Za-z ()'/]{0,28}:$/;
const VALUE_CAP = 140; // stat values are short; prose after the table must not bleed in

/**
 * Bold-label/value pairs from a page's items (stream order): MM stat tables
 * are bold-label/regular-value pairs, and the values keep their PUA glyphs
 * (damage-type icons live in values).
 */
export function extractStatPairs({ items }) {
  const pairs = [];
  let cur = null;
  for (const it of items) {
    if (it.h >= HEADING_MIN_H) continue; // display headings are never stat rows
    const raw = it.str; // PUA glyphs preserved: damage-type icons live in values
    const text = raw.trim();
    if (!text) continue;
    if (LABEL_RE.test(text)) {
      if (cur) pairs.push(cur);
      cur = { label: text.slice(0, -1), value: "" };
    } else if (cur && cur.value.length < VALUE_CAP) {
      cur.value += raw;
    }
  }
  if (cur) pairs.push(cur);
  return pairs.map((p) => ({ label: p.label, value: p.value.replaceAll(/\s+/g, " ").trim() }));
}

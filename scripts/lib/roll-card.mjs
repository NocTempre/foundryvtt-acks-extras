// @ts-check
/**
 * ONE chat card for a roll several people made at once — the exploration
 * party's checks, the party's saving throws, and the Surprise Matrix's
 * results — and for a change a Judge made to several creatures' hit points.
 * Owns the CARD (banner, note, tables, footnote); what a row
 * means, what counts as success, and every localized word are the caller's.
 * The markup is the design system's `acks-chat` plus `acks-table`; `acks-ui`
 * is deliberately absent. See docs/lib/DECISIONS.md, "One renderer for
 * every card where several people roll", and "Found live: `acks-ui`
 * defeats the chat component's own banner."
 */
import { LANG_PREFIX } from "./constants.mjs";
import { errataMark } from "./errata.mjs";
import { makeLoc, escape as esc } from "./util.mjs";

const loc = makeLoc(LANG_PREFIX);

/**
 * How a row is marked. `success`/`failure` are a verdict against a target;
 * `neutral` is emphasis WITHOUT a verdict — the surprise card's marked rows,
 * where whether the result is good news depends on which table you are reading;
 * `muted` is a row that no longer counts (a body that left reach, one that is
 * not a target), in soft ink and never bold.
 */
const EMPHASIS = /** @type {Readonly<Record<string, string | undefined>>} */ (
  Object.freeze({ success: "is-success", failure: "is-failure", neutral: "is-neutral", muted: "is-muted" })
);

/**
 * A button on a card: `action` is its `data-action`, `label` its words (already
 * localized), `icon` a Font Awesome class line, `data` extra `data-*` attributes
 * by camelCased name, `tooltip` hover text assembled at render. A press is the
 * caller's to bind; the system's chat handler reads only `.card-buttons`, which
 * this card never uses.
 *
 * @typedef {object} RollCardAction
 * @property {string} action
 * @property {string} label
 * @property {string} [icon]
 * @property {boolean} [rolls] The press throws dice; a die for an icon says so by itself.
 * @property {Record<string, string|number|boolean>} [data]
 * @property {string} [tooltip]
 * @property {string} [ariaLabel] The button's accessible name where its face does not name it in full.
 * @property {boolean} [disabled]
 * @property {boolean} [harm]  drawn in the ink of an act that takes a thing for good
 * @property {boolean} [locked]  drawn greyed and still heard, for a press a Judge's right click overrides
 */

/**
 * @typedef {object} RollCardRow
 * @property {string}  name       Who rolled. Escaped here.
 * @property {string} [nameTooltip] Hover text for the name, assembled at render and written as text, never read as a lang key.
 * @property {number|string} total  What they rolled.
 * @property {number} [target]     The number they needed; the Target column
 *                                 appears only if some row in the section has one.
 * @property {string} [targetSuffix] What follows the target: "+" by default, "-"
 *                                 for a throw that wants a low total, "" for an exact match.
 * @property {string} [targetText] A word in the target cell for a row with no
 *                                 number to need (an automatic pass, no throw).
 *                                 Counts toward the column, prints escaped with
 *                                 no suffix, and is ignored where `target` is a
 *                                 number.
 * @property {string} [targetTooltip] Hover text for the target (where it came
 *                                 from), assembled at render, so it is written
 *                                 as text and never read as a lang key.
 * @property {string} [detail]     The modifier stack / source, printed small
 *                                 under the name. Escaped here.
 * @property {string} [trace]      The die and what was added to it (`traceLine`), printed
 *                                 small under the name after `detail`. Escaped here.
 * @property {string} [decided]    The line naming the natural die where it, and not the
 *                                 total, gave the verdict (`naturalDecidedLine`), printed
 *                                 small under the name after `trace`. Escaped here.
 * @property {string} [changed]    The line saying which figures a hand changed before the
 *                                 roll (`editedThrow`), printed small under the name last.
 *                                 Escaped here.
 * @property {string} [given]      What a hand gave the row, in the gold chip under the name. Escaped here.
 * @property {import("./errata.mjs").Erratum} [errata] The erratum that gave the total: its mark
 *                                 beside the name, and what the written rule gives small under it.
 * @property {string} [note]       A long line about the row, printed under it across
 *                                 every column. Escaped here.
 * @property {string} [aside]      A figure beside the name in a column of its own
 *                                 (a distance), headed by `labels.aside`; the
 *                                 column appears only if some row in the section
 *                                 has one. Escaped here.
 * @property {string} [asideTooltip] Hover text for the aside, assembled at render,
 *                                 so it is written as text and never read as a lang key.
 * @property {string} [tooltip]    Hover text for the total (a dice formula), read by
 *                                 core as a lang key or cleaned HTML.
 * @property {string} [tooltipText] Hover text for the total assembled at render, so
 *                                 it is written as text and never read as a lang
 *                                 key; it takes the place of `tooltip` where both
 *                                 are given.
 * @property {RollCardAction[]} [actions] Buttons for the row, under its verdict in the
 *                                 last column, which appears only where some row in
 *                                 the section has a verdict or a button.
 * @property {string} [outcome]    The verdict, already localized; the last
 *                                 column is headed Result where some row in the
 *                                 section has one.
 * @property {string} [outcomeIcon] A Font Awesome class line drawn before the verdict.
 * @property {string} [outcomeTooltip] Hover text for the verdict, assembled at
 *                                 render and written as text, never read as a
 *                                 lang key.
 * @property {"success"|"failure"|"neutral"|"muted"} [emphasis]
 */

/**
 * One chip of a section.
 *
 * @typedef {object} RollCardChip
 * @property {string} label
 * @property {string} [tooltipText]
 */

/**
 * One table of a card: its heading, its rows and the chips under them.
 *
 * @typedef {object} RollCardSection
 * @property {string} [title]
 * @property {string} [titleTooltip]
 * @property {RollCardRow[]} [rows]
 * @property {RollCardChip[]} [chips]
 * @property {RollCardLabels} [labels] Overrides a column's heading in this table alone.
 */

/** @typedef {{name?: string, aside?: string, total?: string, target?: string, result?: string, actions?: string}} RollCardLabels */

/** @typedef {{aside: boolean, target: boolean, result: boolean, actions: boolean}} RollCardColumns Which optional columns a section prints. */

/**
 * A `data-*` attribute name from a camelCased key.
 * @param {string} key
 * @returns {string}
 */
const dataName = (key) => `data-${key.replaceAll(/[A-Z]/gu, (c) => `-${c.toLowerCase()}`)}`;

/**
 * One button of a row or of the card's footer, for a card of another frame too.
 * @param {RollCardAction} button
 * @returns {string}
 */
export function buttonHtml({ action, label, icon, rolls, harm, data, tooltip, ariaLabel, disabled, locked }) {
  let attrs = ` data-action="${esc(action)}"`;
  if (ariaLabel) attrs += ` aria-label="${esc(ariaLabel)}"`;
  for (const [key, value] of Object.entries(data ?? {})) attrs += ` ${esc(dataName(key))}="${esc(value)}"`;
  if (tooltip) attrs += ` data-tooltip-text="${esc(tooltip)}"`;
  if (disabled) attrs += " disabled";
  if (locked) attrs += ' aria-disabled="true"';
  const glyph = icon ? `<i class="${esc(icon)}" inert></i>` : "";
  const face = rolls || /\bfa-dice/u.test(icon ?? "") ? " acks-btn--roll" : "";
  return `<button type="button" class="acks-extras-roll-action${face}${harm ? " acks-extras-harm-btn" : ""}${locked ? " is-locked" : ""}"${attrs}>${glyph}<span>${esc(label)}</span></button>`;
}

/**
 * One chip of a section: a label on its own, `tooltipText` its hover text assembled at render.
 * @param {RollCardChip} chip
 * @returns {string}
 */
function chipHtml({ label, tooltipText }) {
  return `<li class="acks-extras-roll-chip"${tooltipText ? ` data-tooltip-text="${esc(tooltipText)}"` : ""}>${esc(label)}</li>`;
}

/**
 * The optional columns a section prints. Target, Result and the others are
 * printed only where some row has one: a roll that carries no verdict —
 * initiative — is a name and a number, and an always-on column would head a
 * whole table of blanks.
 * @param {RollCardRow[]} rows
 * @returns {RollCardColumns}
 */
function columnsOf(rows) {
  return {
    target: rows.some((r) => Number.isFinite(Number(r.target)) || r.targetText),
    aside: rows.some((r) => r.aside),
    result: rows.some((r) => r.outcome),
    actions: rows.some((r) => r.actions?.length),
  };
}

/**
 * The table's opening, through its column headings.
 * @param {RollCardColumns} cols
 * @param {RollCardLabels} labels  overrides a column's heading
 * @returns {string}
 */
function tableHead(cols, labels) {
  /**
   * @param {keyof RollCardLabels} key
   * @param {string} fallback
   * @returns {string}
   */
  const head = (key, fallback) => esc(labels[key] ?? loc(fallback));
  let html = `<table class="acks-table"><thead><tr>`;
  html += `<th>${head("name", "rollCard.colName")}</th>`;
  if (cols.aside) html += `<th class="acks-nums">${head("aside", "rollCard.colAside")}</th>`;
  html += `<th class="acks-nums">${head("total", "rollCard.colTotal")}</th>`;
  if (cols.target) html += `<th class="acks-nums">${head("target", "rollCard.colTarget")}</th>`;
  if (cols.result) html += `<th>${head("result", "rollCard.colResult")}</th>`;
  else if (cols.actions) html += `<th>${head("actions", "rollCard.colActions")}</th>`;
  return `${html}</tr></thead><tbody>`;
}

/**
 * The hover attribute of a row's total: assembled text where given, else a lang key or cleaned HTML.
 * @param {RollCardRow} row
 * @returns {string}
 */
function totalTip(row) {
  if (row.tooltipText) return ` data-tooltip-text="${esc(row.tooltipText)}"`;
  return row.tooltip ? ` data-tooltip="${esc(row.tooltip)}"` : "";
}

/**
 * The name cell, with the detail, the die and the lines on it printed small under it.
 * @param {RollCardRow} row
 * @returns {string}
 */
function nameCell(row) {
  let html = `<td${row.nameTooltip ? ` data-tooltip-text="${esc(row.nameTooltip)}"` : ""}>${esc(row.name)}${row.errata ? ` ${errataMark(row.errata)}` : ""}`;
  if (row.detail) html += `<span class="acks-extras-roll-detail">${esc(row.detail)}</span>`;
  if (row.trace) html += `<span class="acks-extras-roll-detail">${esc(row.trace)}</span>`;
  if (row.decided) html += `<span class="acks-extras-roll-detail">${esc(row.decided)}</span>`;
  if (row.changed) html += `<span class="acks-extras-roll-detail">${esc(row.changed)}</span>`;
  if (row.given) html += `<div class="acks-extras-roll-presses"><span class="acks-extras-frame__chip is-gold">${esc(row.given)}</span></div>`;
  if (row.errata) html += `<span class="acks-extras-roll-detail">${esc(row.errata.says)}</span>`;
  return `${html}</td>`;
}

/**
 * The target cell: the figure and its suffix, or the row's own word where it has no figure.
 * @param {RollCardRow} row
 * @returns {string}
 */
function targetCell(row) {
  const t = Number(row.target);
  const numeric = Number.isFinite(t);
  const text = !numeric && row.targetText ? row.targetText : "";
  const tip = row.targetTooltip && (numeric || text) ? ` data-tooltip-text="${esc(row.targetTooltip)}"` : "";
  return `<td class="acks-nums"${tip}>${numeric ? `${esc(t)}${esc(row.targetSuffix ?? "+")}` : esc(text)}</td>`;
}

/**
 * The last cell: the verdict, with the row's buttons under it, since a column of
 * their own runs off a chat message. A success is the one thing read at a glance, so it takes the bold.
 * @param {RollCardRow} row
 * @returns {string}
 */
function resultCell(row) {
  const tip = row.outcome && row.outcomeTooltip ? ` data-tooltip-text="${esc(row.outcomeTooltip)}"` : "";
  const bold = row.emphasis === "success" || row.emphasis === "neutral";
  const words = `${row.outcomeIcon ? `<i class="${esc(row.outcomeIcon)}" inert></i> ` : ""}${esc(row.outcome)}`;
  const verdict = row.outcome && bold ? `<strong>${words}</strong>` : words;
  const presses = row.actions?.length ? `<div class="acks-extras-roll-presses">${row.actions.map(buttonHtml).join("")}</div>` : "";
  return `<td${tip}>${verdict}${presses}</td>`;
}

/**
 * One table row, and its note on a line under it.
 * @param {RollCardRow} row
 * @param {RollCardColumns} cols
 * @returns {string}
 */
function rowHtml(row, cols) {
  let html = `<tr class="${EMPHASIS[row.emphasis ?? ""] ?? ""}">${nameCell(row)}`;
  if (cols.aside) html += `<td class="acks-nums"${row.aside && row.asideTooltip ? ` data-tooltip-text="${esc(row.asideTooltip)}"` : ""}>${esc(row.aside)}</td>`;
  html += `<td class="acks-nums"${totalTip(row)}>${esc(row.total)}</td>`;
  if (cols.target) html += targetCell(row);
  if (cols.result || cols.actions) html += resultCell(row);
  html += "</tr>";
  if (row.note) html += `<tr class="acks-extras-roll-under"><td colspan="${2 + [cols.aside, cols.target, cols.result || cols.actions].filter(Boolean).length}">${esc(row.note)}</td></tr>`;
  return html;
}

/**
 * One `<table>`, or "" when the section has no rows. `labels` overrides a column's heading.
 * @param {RollCardSection} section
 * @param {RollCardLabels} labels
 * @returns {string}
 */
function sectionHtml({ title, titleTooltip, rows, chips, labels: own = {} }, labels) {
  if (!rows?.length) return "";
  const cols = columnsOf(rows);
  const titleTip = titleTooltip ? ` data-tooltip-text="${esc(titleTooltip)}"` : "";
  let html = title ? `<h4 class="acks-extras-roll-section acks-table-title"${titleTip}>${esc(title)}</h4>` : "";
  html += tableHead(cols, { ...labels, ...own });
  for (const row of rows) html += rowHtml(row, cols);
  html += `</tbody></table>`;
  if (chips?.length) html += `<ul class="acks-extras-roll-chips">${chips.map(chipHtml).join("")}</ul>`;
  return html;
}

/** @type {(head: string, body: string) => string} a card's frame: its head, and what follows as HTML */
const framed = (head, body) => `<div class="acks-extras-roll-card acks-chat"><header class="acks-chat-header">${head}</header><div class="acks-chat-body">${body}</div></div>`;

/** @type {(title: string | undefined) => string} */
const titleHtml = (title) => `<h3 class="acks-chat-title">${esc(title)}</h3>`;

/**
 * A notice in the same frame: a line or two saying what was done, with no table.
 * @param {string} kind which title it has, by the last part of its language key
 * @param {string} body its paragraphs, as HTML the caller has escaped
 * @returns {string}
 */
export const noticeCard = (kind, body) => framed(titleHtml(game.i18n.localize(`ACKS-LIB.notice.${kind}`)), body);

/**
 * Build the card. Returns "" when every section is empty (and none of `lines`, `footnote`,
 * `empty` and `bare` is given), so a caller can post conditionally without
 * counting rows itself.
 *
 * @param {object}  [card]
 * @param {string}  [card.title]      Banner text, already localized.
 * @param {string}  [card.subtitle]   Right-aligned in the banner — who rolled,
 *                                    or that the card is Judges-only.
 * @param {string}  [card.flavor]     A description in the players' own words, in italics above the note.
 * @param {string}  [card.note]       One line under the banner: a rule reminder.
 * @param {string}  [card.noteTooltip] Hover text for the note, assembled at render.
 * @param {RollCardSection[]} [card.sections]
 *                                    A section's `chips` print under its table, as a list of labels with no figure.
 * @param {string}  [card.footnote]   Small print at the foot (who could not roll).
 * @param {string[]} [card.lines]     More small print, one paragraph each, under the footnote: a line a seat sees and another does not is its own entry.
 * @param {string}  [card.empty]      What the card says when no section has a row,
 *                                    already localized. A card with no rows
 *                                    and no small print returns "" unless this is given,
 *                                    in which case the banner, this line and the
 *                                    footnote are the whole card.
 * @param {boolean} [card.bare]       Render the card with no rows and no `empty`
 *                                    line: the banner, note and footnote alone.
 *                                    For a card whose information is its
 *                                    footnote. Off by default, so a caller that
 *                                    posts on a non-empty return keeps its "".
 * @param {RollCardAction[]} [card.buttons]  Buttons in a footer under the tables and the
 *                                    footnote, classed `acks-extras-roll-actions`.
 * @param {RollCardLabels} [card.labels]
 *                                    Column headings in place of the defaults, already localized.
 * @returns {string} HTML, or "" if there is nothing to show.
 */
export function renderRollCard({ title, subtitle, flavor, note, noteTooltip, sections = [], footnote, lines, empty, bare, buttons, labels = {} } = {}) {
  const tables = sections.map((section) => sectionHtml(section, labels)).join("");
  if (![tables, empty, bare, footnote, lines?.length].some(Boolean)) return "";
  const head = `${titleHtml(title)}${subtitle ? `<span class="acks-chat-subtitle">${esc(subtitle)}</span>` : ""}`;
  let html = "";
  if (flavor) html += `<p class="acks-extras-roll-flavor">${esc(flavor)}</p>`;
  if (note) html += `<p class="acks-extras-roll-note"${noteTooltip ? ` data-tooltip-text="${esc(noteTooltip)}"` : ""}>${esc(note)}</p>`;
  html += tables || (empty ? `<p class="acks-extras-roll-note">${esc(empty)}</p>` : "");
  if (footnote) html += `<p class="acks-extras-roll-footnote">${esc(footnote)}</p>`;
  for (const line of lines ?? []) html += `<p class="acks-extras-roll-footnote">${esc(line)}</p>`;
  if (buttons?.length) html += `<footer class="acks-extras-roll-actions">${buttons.map(buttonHtml).join("")}</footer>`;
  return framed(head, html);
}

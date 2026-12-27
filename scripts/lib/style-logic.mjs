// @ts-check
/**
 * A style as its table holds it, and the rules it draws. A row is one value:
 * its name says the paper and the custom property (`light --acks-paper`, or
 * `both` for what no paper changes), its description the value. Only what a
 * style changes has a row. A value is kept only in the form its kind takes, so
 * nothing typed into a table reaches the page as CSS of its own.
 */
import { contrastOnBlack } from "./color.mjs";
import { RANGES, STYLE_ROWS } from "./style-catalog.mjs";

/** @typedef {import("./style-catalog.mjs").Kind} Kind */
/** @typedef {"light" | "dark" | "both"} Paper */
/** @typedef {{key: string, paper: Paper, token: string, kind: Kind, wrap: string}} Value one value a style can set */
/** @typedef {Map<string, string>} Changes a value by its key */

/** The two shipped styles, by the key the world setting holds. */
export const SHIPPED = Object.freeze({ acks: "acks", foundry: "foundry" });

/** @type {(kind: Kind) => readonly Paper[]} A color has a value for each paper; the rest have one. */
export const papersOf = (kind) => (kind === "color" ? ["light", "dark"] : ["both"]);

/**
 * Every value a style can set, by its key.
 * @type {ReadonlyMap<string, Value>}
 */
export const VALUES = new Map(STYLE_ROWS.flatMap(({ kind, parts }) => parts.flatMap(([, token, wrap = "@"]) => papersOf(kind).map((paper) => {
  const key = `${paper} ${token}`;
  return /** @type {[string, Value]} */ ([key, { key, paper, token, kind, wrap }]);
}))));

/**
 * The form a value of each kind takes.
 * @type {Readonly<Record<Kind, RegExp>>}
 */
const FORMS = Object.freeze({
  color: /^#(?:[\da-f]{6}|[\da-f]{8})$/iu,
  px: /^\d{1,4}$/u,
  font: /^[\p{L}\d][\p{L}\d _.-]{0,60}$/u,
  caps: /^(?:uppercase|none)$/u,
  icon: /^fa-[a-z\d-]{1,40}$/u,
});

/**
 * A value as a style keeps it, "" where it is not one of its kind.
 * @param {string} key
 * @param {unknown} value
 */
export function fitting(key, value) {
  const known = VALUES.get(key);
  const said = typeof value === "string" ? value.replaceAll(/<[^>]*>/gu, "").trim() : "";
  if (!known || !FORMS[known.kind].test(said)) return "";
  if (known.kind !== "px") return known.kind === "color" ? said.toLowerCase() : said;
  const { least, most } = rangeOf(key);
  return Number(said) >= least && Number(said) <= most ? String(Number(said)) : "";
}

/** The least and the most a size may be. */
export const rangeOf = (/** @type {string} */ key) => RANGES[VALUES.get(key)?.token ?? ""] ?? { least: 0, most: 0 };

/** The least contrast of words with what is behind them. */
export const WORDS_FLOOR = 4.5;
/** The words a GM can pick, by the ground they stand on: the main button's and the like are worked out from their fill. */
const WORDS_ON = Object.freeze({ "--acks-paper": ["--acks-ink", "--acks-ink-soft", "--acks-spot"], "--acks-extras-button-fill": ["--acks-extras-button-ink"] });

/**
 * The hardest words to read a color just picked leaves, under the floor, or null.
 * @param {string} key
 * @param {(key: string) => string} drawn each color as it is seen, `#rrggbb`
 * @returns {{key: string, ratio: number} | null}
 */
export function hardToRead(key, drawn) {
  const { paper = "both", token = "" } = VALUES.get(key) ?? {};
  const pairs = Object.entries(WORDS_ON).flatMap(([ground, words]) => words.filter((one) => token === ground || token === one).map((one) => {
    const [a = 1, b = 1] = [ground, one].map((of) => contrastOnBlack(drawn(`${paper} ${of}`)));
    return { key: `${paper} ${one}`, ratio: Math.max(a, b) / Math.min(a, b) };
  }));
  const [worst] = pairs.toSorted((a, b) => a.ratio - b.ratio);
  return worst && worst.ratio < WORDS_FLOOR ? worst : null;
}

/**
 * The changes a table's rows state; a row that names no value, or holds none, is passed over.
 * @param {Iterable<{name?: string | null, description?: string | null}>} rows
 * @returns {Changes}
 */
export function changesOf(rows) {
  /** @type {Changes} */
  const out = new Map();
  for (const { name, description } of rows) {
    const key = name?.trim() ?? "";
    const value = fitting(key, description);
    if (value) out.set(key, value);
  }
  return out;
}

/** @typedef {Map<string, string | null>} Draft unsaved values by key, null for one put back to the shipped look */

/**
 * The changes with a draft over them.
 * @param {Changes} changes
 * @param {Draft} draft
 * @returns {Changes}
 */
export function withDraft(changes, draft) {
  const out = new Map(changes);
  for (const [key, value] of draft) {
    if (value === null) out.delete(key);
    else out.set(key, value);
  }
  return out;
}

/**
 * What writing a draft does to a table's rows: a value already there is changed, a new one gets a
 * row, one put back loses its. Rows the draft does not name are left alone.
 * @param {Iterable<{id: string, name: string | null}>} rows
 * @param {Draft} draft
 */
export function rowWrites(rows, draft) {
  const ids = new Map([...rows].map(({ id, name }) => [name?.trim() ?? "", id]));
  /** @type {{update: {_id: string, description: string}[], create: [key: string, value: string][], remove: string[]}} */
  const out = { update: [], create: [], remove: [] };
  for (const [key, value] of draft) {
    const id = ids.get(key);
    if (value === null) {
      if (id) out.remove.push(id);
    } else if (id) out.update.push({ _id: id, description: value });
    else out.create.push([key, value]);
  }
  return out;
}

/**
 * A name no style on offer has: the wanted one, or it with the first free number.
 * @param {string} wanted
 * @param {Iterable<string>} taken
 */
export function freeName(wanted, taken) {
  const names = new Set(taken);
  let n = 1;
  const numbered = () => (n === 1 ? wanted : `${wanted} ${n}`);
  while (names.has(numbered())) n += 1;
  return numbered();
}

/** The roots each paper is named at, as `tokens.css` names them. */
const PAPER_ROOTS = Object.freeze({
  light: ':root, [data-acks-theme="light"], .theme-light:not([data-acks-theme="dark"], [data-acks-theme="dark"] *)',
  dark: '.theme-dark:not([data-acks-theme="light"], [data-acks-theme="light"] *), [data-acks-theme="dark"]:not([data-acks-theme="light"] *)',
});

/** The roots any sheet declares one of these properties at; the id is nobody's, and gives the rule its weight. */
const ROOTS = ":is(:root, body, .application, .themed, .theme-light, .theme-dark, [data-acks-theme], .acks-chat, #acks-extras-style)";
/** What a faction's own window sets from its color, which a style leaves to it. */
const HOUSE_TOKENS = new Set(["--acks-spot", "--acks-tint"]);
const NOT_HOUSED = ":not(.acks-extras-housed, .acks-extras-housed *)";

/** The word a property is held under for one paper. */
const heldAs = (/** @type {string} */ token) => token.replace(/^--acks-/u, "--acks-extras-style-");

/**
 * The stylesheet of a style's changes. A color changed for one paper alone still needs its value on the
 * other, since a property is declared again at every root: `drawnAs` answers it, whole.
 * @param {Changes} changes
 * @param {(key: string) => string} drawnAs what a color's property holds where the shipped look draws it, "" where the style's own value does
 * @param {(name: string) => string} glyph the CSS string of a Font Awesome icon, "" where there is none
 */
export function styleRules(changes, drawnAs, glyph) {
  /** @type {Record<"light" | "dark", string[]>} */
  const papers = { light: [], dark: [] };
  /** @type {string[]} */
  const all = [];
  /** @type {string[]} */
  const unhoused = [];
  const colors = new Map([...changes.keys()].flatMap((key) => {
    const value = VALUES.get(key);
    return value?.kind === "color" ? [[value.token, value.wrap]] : [];
  }));
  for (const [token, wrap] of colors) {
    for (const paper of /** @type {const} */ (["light", "dark"])) {
      const key = `${paper} ${token}`;
      papers[paper].push(`${heldAs(token)}: ${drawnAs(key) || wrap.replace("@", changes.get(key) ?? "#808080")};`);
    }
    (HOUSE_TOKENS.has(token) ? unhoused : all).push(`${token}: var(${heldAs(token)});`);
  }
  for (const [key, value] of changes) {
    const { kind = "color", token = "" } = VALUES.get(key) ?? {};
    const said = { color: "", px: `${value}px`, font: `"${value}", sans-serif`, caps: value, icon: kind === "icon" ? glyph(value) : "" }[kind];
    if (said) all.push(`${token}: ${said};`);
  }
  /** @type {[selector: string, lines: string[]][]} */
  const rules = [[PAPER_ROOTS.light, papers.light], [PAPER_ROOTS.dark, papers.dark], [ROOTS, all], [`${ROOTS}${NOT_HOUSED}`, unhoused]];
  return rules.filter(([, lines]) => lines.length > 0).map(([selector, lines]) => `${selector} { ${lines.join(" ")} }`).join("\n");
}

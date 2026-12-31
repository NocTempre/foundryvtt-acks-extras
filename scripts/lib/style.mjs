// @ts-check
/* global document, foundry, game, getComputedStyle, CONST, Hooks */
/**
 * How the module looks: a style, which is one of the two shipped looks or a
 * RollTable of what a GM changed on top of one. One world setting holds the
 * style in use, a client's own `look` setting may draw a shipped one in its
 * place, and the Style window draws an unsaved one here alone (`previewStyle`).
 * Changes are drawn as one stylesheet on every page of the client; the look
 * under them is `pinLook`'s and the stylesheets' own.
 */
import { clientPages, pinLook } from "./client-pins.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { SHIPPED, VALUES, changesOf, freeName, rowWrites, styleRules, withDraft } from "./style-logic.mjs";
import { presetLook, uiPreset } from "./ui-preset.mjs";
import { makeLoc } from "./util.mjs";

/** @typedef {import("./style-logic.mjs").Changes} Changes */
/** @typedef {import("./style-logic.mjs").Draft} Draft */
/** @typedef {{id: string, uuid: string, name: string, results: Iterable<{id: string, name: string, description: string}>, flags: Record<string, {style?: {base?: string}} | undefined>, update: (changes: object) => Promise<unknown>, createEmbeddedDocuments: (name: string, data: object[]) => Promise<unknown>, updateEmbeddedDocuments: (name: string, data: object[]) => Promise<unknown>, deleteEmbeddedDocuments: (name: string, ids: string[]) => Promise<unknown>}} StyleTable */
/** @typedef {{key: string, base: string, name: string, table: StyleTable | null, changes: Changes, unread: number}} Style `unread`: its table's rows that name no value of this module's */
/** @typedef {Pick<Style, "base" | "changes">} Look what drawing takes of a style */
/** @typedef {{get: (scope: string, key: string) => unknown, set: (scope: string, key: string, value: unknown) => Promise<unknown>, register: (scope: string, key: string, config: object) => void}} SettingStore */

export const STYLE_PREFIX = `${LANG_PREFIX}.styleWindow`;
const STYLE_SETTING = "style";
/** The id Foundry gives the sheet that opens the Style window on a style's table. */
const STYLE_SHEET_ID = `${MODULE_ID}.StyleTableSheet`;
const ELEMENT_ID = `${MODULE_ID}-style`;
/** How long the rows of one save are given to come in before the style is drawn again. */
const SETTLE_MS = 50;
const loc = makeLoc(STYLE_PREFIX);
const store = () => /** @type {SettingStore} */ (/** @type {unknown} */ (game.settings));

/** A window's ground in Foundry's own light and dark, under a color that lets it through. */
const GROUND = Object.freeze({ light: "#dad8cd", dark: "#0b0a13" });

/** @returns {{get: (id: string) => StyleTable | undefined} & Iterable<StyleTable> | undefined} the world's tables, none before they load */
const tables = () => /** @type {never} */ (game.tables);

/** Whether a document is a style: a table that says which shipped look it began as. */
export const isStyle = (/** @type {{documentName?: string, flags?: object} | null | undefined} */ doc) => Boolean(doc && "results" in doc && /** @type {StyleTable} */ (/** @type {unknown} */ (doc)).flags[MODULE_ID]?.style);

/** @type {(table: StyleTable) => Style} */
const fromTable = (table) => {
  const [changes, rows] = [changesOf(table.results), [...table.results]];
  return { key: table.id, base: table.flags[MODULE_ID]?.style?.base === SHIPPED.foundry ? SHIPPED.foundry : SHIPPED.acks, name: table.name, table, changes, unread: rows.length - changes.size };
};
/** @type {(key: string) => Style} */
const shipped = (key) => ({ key, base: key, name: loc(`shipped.${key}`), table: null, changes: new Map(), unread: 0 });

/** Every style on offer: the shipped two, then the world's by name. */
export function stylesOffered() {
  const own = [...(tables() ?? [])].filter(isStyle).map(fromTable);
  return [...Object.values(SHIPPED).map(shipped), ...own.sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang, { numeric: true }))];
}

/**
 * The style a key names; the ACKS look where its table is gone.
 * @param {string} key
 * @returns {Style}
 */
export function styleOf(key) {
  const table = tables()?.get(key);
  if (table && isStyle(table)) return fromTable(table);
  return shipped(key === SHIPPED.foundry ? key : SHIPPED.acks);
}

/** The shipped style a look or a preset of the sheets asks for. */
const shippedFor = (/** @type {string} */ look) => (look === "core" ? SHIPPED.foundry : SHIPPED.acks);

/** The key of the style the world draws: the one picked or, while none is, what the choice of default sheets asks for. */
export function worldStyleKey() {
  const held = store().get(MODULE_ID, STYLE_SETTING);
  return typeof held === "string" && held ? held : shippedFor(presetLook(uiPreset()));
}

/** This client's own look, "world" where it draws the world's style. */
export function ownLook() {
  const own = store().get(MODULE_ID, "look");
  return typeof own === "string" ? own : "world";
}

/** @type {Look | null} */
let preview = null;

/** What this client draws now. */
function drawnStyle() {
  if (preview) return preview;
  return styleOf(ownLook() === "world" ? worldStyleKey() : shippedFor(ownLook()));
}

/**
 * Which look stands under the style this client draws: Foundry's own, or the book's.
 * @returns {"core" | "book"}
 */
export function effectiveLook() {
  return drawnStyle().base === SHIPPED.foundry ? "core" : "book";
}

/* --- Reading a look's own values ------------------------------------------ */

/** The whole of a color's channel. */
const BYTE = 255;
const HEX = 16;
/** @type {(n: number) => string} */
const hex = (n) => Math.round(Math.min(Math.max(n, 0), BYTE)).toString(HEX).padStart(2, "0");

/**
 * A color as the browser computes it, as hex, its alpha only where it lets something through.
 * @param {string} said
 */
function asHex(said) {
  const own = /color\([\w-]+ [^)]*\)|rgba?\([^)]*\)/u.exec(said)?.[0] ?? "";
  const [r = 0, g = 0, b = 0, a = 1] = (own.replace(/^\w+\((?:srgb )?/u, "").match(/[\d.e-]+/gu) ?? []).map(Number);
  const top = own.startsWith("color(") ? BYTE : 1;
  return `#${hex(r * top)}${hex(g * top)}${hex(b * top)}${a < 1 ? hex(a * BYTE) : ""}`;
}

/** The color a hex with an alpha shows over a window of its paper, for a control that holds no alpha. */
export function seenAs(/** @type {string} */ color, /** @type {"light" | "dark"} */ paper) {
  const channels = (/** @type {string} */ of) => (of.match(/[\da-f]{2}/giu) ?? []).map((pair) => Number.parseInt(pair, HEX));
  const [r = 0, g = 0, b = 0, a = BYTE] = channels(color);
  const under = channels(GROUND[paper]);
  return `#${[r, g, b].map((c, at) => hex((c * a + (under[at] ?? 0) * (BYTE - a)) / BYTE)).join("")}`;
}

/**
 * The icon each meaning ships with, since a stylesheet holds only its glyph.
 * @type {Readonly<Record<string, string>>}
 */
const SHIPPED_ICONS = Object.freeze({
  "--acks-extras-given-icon": "fa-hands-holding", "--acks-extras-errata-icon": "fa-spell-check", "--acks-extras-harm-icon": "fa-burst",
  "--acks-extras-careful-icon": "fa-triangle-exclamation", "--acks-extras-worked-icon": "fa-check-double", "--acks-extras-page-icon": "fa-book-bookmark",
});

/** @type {(probe: HTMLElement, value: import("./style-logic.mjs").Value) => string} One value as a drawn element answers it. */
function readOne(probe, { token, kind, wrap }) {
  if (kind === "icon") return SHIPPED_ICONS[token] ?? "";
  if (kind === "font") return /^[\s"']*(?<face>[^"',]+)/u.exec(getComputedStyle(probe).getPropertyValue(token))?.groups?.["face"]?.trim() ?? "";
  if (kind === "caps") return getComputedStyle(probe).getPropertyValue(token).trim();
  const drawn = document.createElement("div");
  drawn.style.cssText = kind === "px" ? `width: var(${token})` : `${wrap === "@" ? "background" : "box-shadow"}: var(${token})`;
  probe.append(drawn);
  const { width, backgroundColor, boxShadow } = getComputedStyle(drawn);
  if (kind === "px") return String(Math.round(Number.parseFloat(width) || 0));
  return asHex(wrap === "@" ? backgroundColor : boxShadow);
}

/**
 * Read values under a look, a style's changes among them: the page wears the look, less the
 * style it draws, for as long as the reading takes, and nothing is painted meanwhile.
 * @param {Look} look
 * @param {Iterable<string>} keys
 * @param {(probe: HTMLElement, value: import("./style-logic.mjs").Value) => string} read
 * @returns {Map<string, string>}
 */
function readUnder({ base, changes }, keys, read) {
  const root = document.documentElement;
  const was = root.getAttribute("data-acks-look");
  const drawn = /** @type {HTMLStyleElement | null} */ (document.getElementById(ELEMENT_ID));
  if (drawn) drawn.disabled = true;
  if (base === SHIPPED.foundry) root.setAttribute("data-acks-look", "core");
  else root.removeAttribute("data-acks-look");
  /** @type {(paper: "light" | "dark") => HTMLElement} */
  const probeOn = (paper) => {
    const probe = document.createElement("div");
    probe.className = `application themed theme-${paper}`;
    probe.style.cssText = "position: absolute; visibility: hidden; pointer-events: none";
    for (const [key, value] of changes) {
      const known = VALUES.get(key);
      if (known?.kind === "color" && known.paper === paper) probe.style.setProperty(known.token, known.wrap.replace("@", value));
    }
    document.body.append(probe);
    return probe;
  };
  const probes = { light: probeOn("light"), dark: probeOn("dark") };
  try {
    return new Map([...keys].flatMap((key) => {
      const value = VALUES.get(key);
      return value ? [[key, read(probes[value.paper === "dark" ? "dark" : "light"], value)]] : [];
    }));
  } finally {
    for (const probe of Object.values(probes)) probe.remove();
    if (was === null) root.removeAttribute("data-acks-look");
    else root.setAttribute("data-acks-look", was);
    if (drawn) drawn.disabled = false;
  }
}

/**
 * What every value is under a look.
 * @param {Look} look
 * @param {Iterable<string>} [keys]
 */
export const valuesOf = (look, keys = VALUES.keys()) => readUnder(look, keys, (probe, value) => look.changes.get(value.key) ?? readOne(probe, value));

/** What the properties of colors hold under a look, a sheen or a shadow and all. */
const heldUnder = (/** @type {Look} */ look, /** @type {string[]} */ keys) => readUnder(look, keys, (probe, { token }) => getComputedStyle(probe).getPropertyValue(token).trim());

/** The glyph of a Font Awesome icon as a CSS string, "" for a name it does not have. */
function glyphOf(/** @type {string} */ name) {
  const icon = document.createElement("i");
  icon.className = `fa-solid ${name}`;
  icon.style.display = "none";
  document.body.append(icon);
  const drawn = getComputedStyle(icon, "::before").content;
  icon.remove();
  // Font Awesome may give an icon an empty text for a screen reader behind its glyph.
  const glyph = /^"(?<one>[^"\\]{1,2})"(?: \/ "[^"]*")?$/u.exec(drawn)?.groups?.["one"];
  return glyph ? `"${glyph}"` : "";
}

/** Whether Font Awesome has an icon by this name. */
export const isIcon = (/** @type {string} */ name) => glyphOf(name) !== "";

/* --- Drawing -------------------------------------------------------------- */

/** @type {{of: string, rules: string}} The stylesheet last made, by what it was made of. */
let made = { of: "", rules: "" };

/** @type {(look: Look) => string} */
function rulesOf({ base, changes }) {
  if (changes.size === 0) return "";
  const of = JSON.stringify([base, ...changes]);
  if (made.of !== of) {
    const colors = [...changes.keys()].flatMap((key) => {
      const { kind, token, paper } = /** @type {import("./style-logic.mjs").Value} */ (VALUES.get(key));
      return kind === "color" ? [{ key, paper, other: `${paper === "light" ? "dark" : "light"} ${token}` }] : [];
    });
    const plain = { base, changes: new Map() };
    const ships = valuesOf(plain, colors.map(({ key }) => key));
    // A color typed as it ships is drawn as it ships, with the sheen or the see-through ground no picked color has.
    const same = colors.flatMap(({ key, paper }) => ([ships.get(key), seenAs(ships.get(key) ?? "", /** @type {"light" | "dark"} */ (paper))].includes(changes.get(key)) ? [key] : []));
    const lone = colors.flatMap(({ other }) => (changes.has(other) ? [] : [other]));
    const held = new Map([...[...heldUnder(plain, same)].map(([key, value]) => /** @type {const} */ ([key, value || "transparent"])), ...heldUnder({ base, changes }, lone)]);
    made = { of, rules: styleRules(changes, (key) => held.get(key) ?? "", glyphOf) };
  }
  return made.rules;
}

/** Draw this client's style on every page it has: the look under it, and the style's own rules. */
export function drawStyle() {
  const style = drawnStyle();
  pinLook(style.base === SHIPPED.foundry);
  const rules = rulesOf(style);
  for (const page of clientPages()) {
    const held = page.getElementById(ELEMENT_ID);
    const sheet = held ?? page.createElement("style");
    sheet.id = ELEMENT_ID;
    if (sheet.textContent !== rules) sheet.textContent = rules;
    if (!held) page.head.append(sheet);
  }
}

/** @type {() => void} */
let redraw = drawStyle;

/**
 * Draw a style on this client alone, or with null go back to the one it draws.
 * @param {Look | null} look
 */
export function previewStyle(look) {
  if (look === preview) return;
  preview = look;
  redraw();
}

/* --- Keeping -------------------------------------------------------------- */

/** Draw a style for the whole world. */
export const useStyle = (/** @type {string} */ key) => store().set(MODULE_ID, STYLE_SETTING, key);

/** Have this client draw the world's style again, in place of a look of its own. Answers whether it had one. */
export async function drawWorlds() {
  if (ownLook() === "world") return false;
  await store().set(MODULE_ID, "look", "world");
  return true;
}

/** @type {(key: string, value: string, at: number) => object} A value as a row of its table. */
const rowData = (key, value, at) => ({ type: CONST.TABLE_RESULT_TYPES.TEXT, name: key, description: value, weight: 1, range: [at, at] });

/**
 * Keep a draft: in the style's own table, or for a shipped one, or one whose table is gone, in a new
 * table of the GM's, which takes its place where it was the style in use. No two styles share a name.
 * @param {Style} style
 * @param {Draft} draft
 * @param {string} [name] the table's new name
 * @returns {Promise<string>} the key of the style that holds it
 */
export async function saveStyle({ key, base, table, name: was, changes: had }, draft, name = "") {
  const taken = stylesOffered().flatMap((one) => (one.key === key && table ? [] : [one.name]));
  if (!table) {
    const changes = [...withDraft(had, draft)].map(([row, value]) => ({ row, value }));
    const wanted = name || (Object.hasOwn(SHIPPED, key) ? loc("changed", { name: was }) : was);
    const data = {
      name: freeName(wanted, taken), img: "icons/svg/book.svg", description: loc("tableSays"), formula: `1d${Math.max(changes.length, 1)}`,
      results: changes.map(({ row, value }, at) => rowData(row, value, at + 1)), flags: { core: { sheetClass: STYLE_SHEET_ID }, [MODULE_ID]: { style: { base } } },
    };
    const kept = /** @type {StyleTable | undefined} */ (/** @type {unknown} */ (await foundry.documents.RollTable.implementation.create(/** @type {never} */ (data))));
    if (!kept) return key;
    if (worldStyleKey() === key) await useStyle(kept.id);
    return kept.id;
  }
  const rows = [...table.results];
  const { update, create, remove } = rowWrites(rows, draft);
  if (update.length > 0) await table.updateEmbeddedDocuments("TableResult", update);
  if (create.length > 0) await table.createEmbeddedDocuments("TableResult", create.map(([row, value], at) => rowData(row, value, rows.length + at + 1)));
  if (remove.length > 0) await table.deleteEmbeddedDocuments("TableResult", remove);
  if (name && name !== was) await table.update({ name: freeName(name, taken) });
  return key;
}

/** The preset of the sheets moved: a style begun on the look it asks for stays, any other gives way to it. */
export async function followPreset(/** @type {string} */ preset) {
  if (store().get(MODULE_ID, STYLE_SETTING) && styleOf(worldStyleKey()).base !== shippedFor(presetLook(preset))) await useStyle("");
}

/** The style a document belongs to, a table's own or a row's, or null. */
const styleBehind = (/** @type {{parent?: object | null}} */ doc) => [doc, doc.parent].some((one) => isStyle(/** @type {never} */ (one)));

/**
 * Register the setting, and draw again whenever a style's table changes.
 * @param {() => void} dress what re-dresses this client
 * @param {() => void} tell what shows the styles
 */
export function registerStyle(dress, tell) {
  redraw = dress;
  const onChange = () => {
    dress();
    tell();
  };
  store().register(MODULE_ID, STYLE_SETTING, { scope: "world", config: false, type: String, default: "", onChange });
  const later = foundry.utils.debounce(onChange, SETTLE_MS);
  for (const hook of ["updateRollTable", "deleteRollTable", "createRollTable", "createTableResult", "updateTableResult", "deleteTableResult"]) {
    Hooks.on(/** @type {never} */ (hook), /** @type {never} */ ((/** @type {object} */ doc) => {
      if (styleBehind(doc)) later();
    }));
  }
}

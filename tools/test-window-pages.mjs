// @ts-check
/**
 * The windows that show one subject to a page: every tab a window lists has a page drawn for it, a name and an icon, no row of tabs is longer
 * than one row, and a list beside the one row it shows keeps the others in the form.
 */
import fs from "node:fs";
import path from "node:path";
import { hasTabIcon } from "../scripts/lib/compact-tabs.mjs";
import { ShownRows } from "../scripts/lib/shown-rows.mjs";
import { langText } from "./lang-mock.mjs";
import { holdsThat as ok, passed, sameAs as eq, test } from "./suite.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
/** @type {(file: string) => string} */
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
/** The most tabs one row holds (`.claude/rules/ui-style.md`). */
const ROW = 7;

/** The windows whose tabs name their icons themselves. */
const OWN_ICON = new Set(["Place"]);

/** @type {{window: string, templates: string, lang: [string, string], rows: string[][]}[]} Each window: where its pages are drawn, its tabs' names, and its rows of tabs. */
const WINDOWS = [
  { window: "Class", templates: "classes/class-", lang: ["ACKS-CLASSES", "sheet"], rows: [["overview", "combat", "description", "source"], ["builder", "buildRace", "buildMagic", "buildSkills", "buildTrades", "buildPowers"], ["progression", "saves", "attack", "ladders", "awards", "offers", "paths"], ["casting", "spells"], ["inventory", "powers", "skills", "languages", "templates"]] },
  { window: "Race", templates: "classes/race-", lang: ["ACKS-CLASSES", "race"], rows: [["basics", "values", "traits", "building", "description"]] },
  { window: "Magic type", templates: "classes/magic-type-", lang: ["ACKS-CLASSES", "magicType"], rows: [["factors", "casting", "values", "research", "spells", "description"]] },
  { window: "Trap", templates: "formation/trap-", lang: ["ACKS-FORMATION", "traps"], rows: [["trigger", "effect", "catches", "description"]] },
  { window: "Rewards", templates: "formation/rewards-", lang: ["ACKS-FORMATION", "rewards"], rows: [["experience", "treasure", "shares"]] },
  { window: "Make a group", templates: "monsters/group-generator", lang: ["ACKS-MONSTERS", "generator"], rows: [["what", "where", "choices", "units"]] },
  { window: "Place", templates: "location/location-sheet", lang: ["ACKS-HENCHMEN", "location"], rows: [["gmSettings", "gmSlander", "gmView", "gmLedger"], ["gmMarket", "gmPeoples"], ["recruitment", "offered", "henchmen", "mercenaries", "specialists", "special"]] },
];

test("every tab has its one page, a name and an icon, and a row of tabs is one row", () => {
  for (const { window, templates, lang, rows } of WINDOWS) {
    const [folder = "", stem = ""] = templates.split("/", 2);
    const drawn = fs.readdirSync(path.join(ROOT, "templates", folder)).filter((file) => file.startsWith(stem)).map((file) => read(`templates/${folder}/${file}`)).join("\n");
    for (const row of rows) ok(row.length <= ROW, `${window}: ${row.join(" ")}`);
    for (const id of rows.flat()) {
      eq(drawn.split(`data-tab="${id}"`).length - 1, 1, `${window}: the pages of ${id}`);
      ok(Boolean(langText(`${lang.join(".")}.tab.${id}`)), `${window}: ${id} has a name`);
      ok(hasTabIcon(id) || OWN_ICON.has(window), `${window}: ${id} has an icon`);
    }
  }
});

test("every page a grouped side bar or a character's sheet lists has an icon", () => {
  const scripts = path.join(ROOT, "scripts");
  const found = fs.readdirSync(scripts, { recursive: true, encoding: "utf8" }).filter((file) => /(?:-sheet|apps.*|sheet.*|formation.*)\.mjs$/u.test(file))
    .map((file) => ({ file, code: fs.readFileSync(path.join(scripts, file), "utf8") })).filter(({ code }) => code.includes("static TAB_GROUPS"));
  ok(found.length > 8, "the windows with groups are found");
  const listed = [...found, { file: "character-sheet/constants.mjs", code: `tabs: [${/TAB_ORDER = Object\.freeze\(\[(?<ids>[^\]]*)\]/u.exec(read("scripts/character-sheet/constants.mjs"))?.groups?.["ids"] ?? ""}]` }];
  for (const { file, code } of listed) {
    const ids = [...code.matchAll(/tabs: \[(?<ids>[^\]]*)\]/gu)].flatMap((m) => [...(m.groups?.["ids"] ?? "").matchAll(/"(?<id>\w+)"/gu)].map((one) => one.groups?.["id"] ?? ""));
    for (const id of ids) ok(hasTabIcon(id) || new RegExp(`\\b${id}\\b[^\\n]*icon`, "u").test(code), `${file}: ${id} has an icon`);
  }
});

test("a domain's Judge pages draw nothing for a player", () => {
  const ids = [...(/const JUDGE_TABS = new Set\(\[(?<ids>[^\]]*)\]/u.exec(read("scripts/domains/apps/domain-sheet.mjs"))?.groups?.["ids"] ?? "").matchAll(/\w+/gu)].flat();
  ok(ids.length > 0, "the window names its Judge pages");
  for (const id of ids) ok(/data-tab="\w+">\s*\{\{#if isGM\}\}[\s\S]*\{\{\/if\}\}\s*<\/div>\s*$/u.test(read(`templates/domains/domain-tab-${id.replaceAll(/[A-Z]/gu, (one) => `-${one.toLowerCase()}`)}.hbs`)), `${id} is drawn for a Judge alone`);
});

test("a monster's sheet draws each of its tabs", () => {
  const sheet = read("scripts/monsters/monster-sheet.mjs");
  const part = read("templates/monsters/part-tab.hbs");
  const listed = [...(/const TAB_LIST = .*?\]\);/su.exec(sheet)?.[0] ?? "").matchAll(/id: "(?<id>\w+)"/gu)].map((m) => m.groups?.["id"] ?? "");
  const grouped = [...(/static TAB_GROUPS = \[.*?\n {4}\];/su.exec(sheet)?.[0] ?? "").matchAll(/tabs: \[(?<ids>[^\]]*)\]/gu)].flatMap((m) => [...(m.groups?.["ids"] ?? "").matchAll(/\w+/gu)].map(String));
  eq([...grouped].sort((a, b) => a.localeCompare(b)), [...listed].sort((a, b) => a.localeCompare(b)), "each tab stands in one group");
  for (const id of listed) ok(part.includes(`(eq tabKey "${id}")`), id);
});

test("a list shows one row and keeps the rest", () => {
  const rows = new ShownRows();
  const names = (/** @type {{shown: boolean, caption: string}[]} */ marked) => marked.map((row) => `${row.caption}${row.shown ? "*" : ""}`);
  const caption = (/** @type {{name: string}} */ row) => row.name;
  eq(names(rows.mark("a", [], caption)), [], "an empty list");
  eq(names(rows.mark("a", [{ name: "x" }], caption)), ["x*"], "the first row shows");
  eq(names(rows.mark("a", [{ name: "x" }, { name: "" }], caption)), ["x", "#2*"], "a row just added shows, a blank one under its number");
  eq(names(rows.mark("a", [{ name: "x" }], caption)), ["x*"], "a row taken off leaves the last one showing");
  eq(names(rows.mark("b", [{ name: "y" }, { name: "z" }], caption)), ["y*", "z"], "another list keeps its own place");
});

console.log(`\n${passed} checks passed`);

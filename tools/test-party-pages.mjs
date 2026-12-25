// @ts-check
/**
 * The party sheet's pages, one subject to a page: every page of every mode has a name, a template and a group down the side, no
 * group a seat sees is longer than one row of tabs, and the parts a render asks for are the tabs the row draws. Then a page that waits
 * on its tables, which stands under its own tab alone.
 */
import fs from "node:fs";
import path from "node:path";
import { framePartIds, frameTabs, MODE_PAGES, TAB_IDS } from "../scripts/formation/frame-view.mjs";
import { hasTabIcon } from "../scripts/lib/compact-tabs.mjs";
import { RulesMixin } from "../scripts/lib/rules/rules-mixin.mjs";
import { CountedApplication } from "./app-mock.mjs";
import { langText } from "./lang-mock.mjs";
import { holdsThat as ok, passed, sameAs as eq, test } from "./suite.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
/** @type {(file: string) => string} */
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
/** The most tabs one row holds (`.claude/rules/ui-style.md`). */
const ROW = 7;
/** What marks a part drawn as the greyed outline, and one drawn as the not-imported line. */
const PENDING_CLASS = "acks-extras-rules-pending";
const FAILED_CLASS = "acks-extras-rules-failed";

Object.assign(globalThis, { game: { i18n: { localize: (/** @type {string} */ key) => langText(key) ?? key } } });

const sheet = read("scripts/formation/party-actor.mjs");
/** @type {string[][]} The tabs of each group down the side. */
const groups = [...(/static TAB_GROUPS = \[(?<rows>.*?)\n {2}\];/su.exec(sheet)?.groups?.["rows"] ?? "").matchAll(/tabs: \[(?<ids>[^\]]*)\]/gu)].map((row) => [...(row.groups?.["ids"] ?? "").matchAll(/"(?<id>\w+)"/gu)].map((id) => id.groups?.["id"] ?? ""));

/** Every way the row is chosen: the four modes, by seat, with and without a standing camp. */
const seats = ["delve", "journey", "settlement", "sea"].flatMap((mode) => [true, false].flatMap((isGM) => [true, false].map((camp) => ({ mode: mode === "sea" ? "journey" : mode, atSea: mode === "sea", isGM, camp }))));

test("every tab stands in one group", () => {
  eq([groups.flat().length, new Set(groups.flat())], [TAB_IDS.length, new Set(TAB_IDS)], "the groups name each tab once");
  eq(TAB_IDS.filter((id) => !hasTabIcon(id)), [], "every tab has an icon");
});

test("a seat's row is the parts its render asks for, each with a name, and no group is over one row", () => {
  for (const seat of seats) {
    const tabs = frameTabs(seat);
    const at = JSON.stringify(seat);
    eq(framePartIds({ ...seat, hasFormation: true }).slice(["band", "frame", "tabs"].length), tabs.map(({ id }) => id), at);
    for (const { id, label } of tabs) ok(label !== "" && !label.startsWith("ACKS-"), `${at}: ${id} has a name`);
    for (const group of groups) ok(tabs.filter(({ id }) => group.includes(id)).length <= ROW, `${at}: ${group.join(" ")}`);
  }
});

test("a mode's pages are its own", () => {
  const ids = (/** @type {{mode: string, atSea?: boolean, isGM?: boolean, camp?: boolean, without?: string[]}} */ seat) => frameTabs({ isGM: true, ...seat }).map(({ id }) => id);
  for (const page of MODE_PAGES["delve"] ?? []) ok(ids({ mode: "delve" }).includes(page), page);
  ok(!ids({ mode: "delve" }).includes("sky"), "no sky underground");
  ok(ids({ mode: "journey", atSea: true }).includes("waters") && !ids({ mode: "journey", atSea: true }).includes("country"), "aboard, the waters stand for the country");
  ok(!ids({ mode: "delve", without: ["crossing"] }).includes("crossing"), "a page with nothing to show has no tab");
  const judges = groups.find((group) => group.includes("judge")) ?? [];
  eq(ids({ mode: "journey" }).filter((id) => judges.includes(id)), judges, "a journey has every one of the Judge's pages");
  eq(ids({ mode: "delve" }).filter((id) => judges.includes(id)), ["judge"], "any other mode has the tools alone");
  eq(ids({ mode: "journey", isGM: false }).filter((id) => judges.includes(id)), [], "the Judge's pages are the Judge's");
});

test("the night is asked in one place: its own page, or the camp's while one stands", () => {
  for (const camp of [true, false]) {
    const ids = new Set(frameTabs({ mode: "journey", isGM: true, camp }).map(({ id }) => id));
    eq([ids.has("camp"), ids.has("night")], [camp, !camp], String(camp));
  }
});

test("each page is drawn by a template that calls itself by the page's id", () => {
  for (const id of new Set([...Object.values(MODE_PAGES).flat(), ...(groups.find((group) => group.includes("judge")) ?? [])])) {
    const file = [`formation-tab-${id}.hbs`, `formation-${id}.hbs`].find((name) => fs.existsSync(path.join(ROOT, "templates/formation", name))) ?? "";
    ok(read(`templates/formation/${file}`).includes(`data-tab="${id}"`), `${id}: ${file}`);
    ok(sheet.includes(file), `the sheet draws ${file}`);
  }
});

test("a page that waits or failed is a page still, shown under its own tab alone", () => {
  /** What a window with two pages holds that the wait asks for. */
  class Paged extends CountedApplication {
    static TABS = { primary: { tabs: [{ id: "one" }, { id: "two" }] } };
    tabGroups = { primary: "one" };
    parts = {};
    bound = 0;
    _configureRenderParts() { return {}; }
    _preparePartContext() { return {}; }
    _attachPartListeners() { this.bound++; }
  }
  const Waiting = RulesMixin(/** @type {import("../scripts/lib/picks.mjs").HandlebarsBase} */ (/** @type {unknown} */ (Paged)));
  /** @type {unknown} */
  const made = new Waiting();
  const app = /** @type {{bound: number, _attachPartListeners: (id: string, element: object, options: object) => void}} */ (made);
  for (const [id, mark] of /** @type {[string, string][]} */ ([["one", PENDING_CLASS], ["two", PENDING_CLASS], ["two", FAILED_CLASS], ["head", PENDING_CLASS]])) {
    const classes = new Set([mark]);
    const element = { dataset: /** @type {Record<string, string>} */ ({}), classList: { contains: (/** @type {string} */ c) => classes.has(c), add: (/** @type {string} */ c) => classes.add(c), toggle: (/** @type {string} */ c, /** @type {boolean} */ on) => (on ? classes.add(c) : classes.delete(c)) } };
    app._attachPartListeners(id, element, {});
    eq([classes.has("tab"), classes.has("active"), element.dataset["tab"] ?? ""], id === "head" ? [false, false, ""] : [true, id === "one", id], `${id} ${mark}`);
  }
  eq(app.bound, 0, "and nothing on it is bound");
});

console.log(`\n${passed} checks passed`);

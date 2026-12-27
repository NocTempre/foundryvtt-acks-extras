// @ts-check
/**
 * Every ability the shipped cookbook builds, held to the schema an ability's extras are stored through
 * (`abilities/ability-extras.mjs`). Foundry replaces a value its schema refuses with the field's blank and says so in the
 * console alone, so a word the register states and the vocabulary lacks is found here, by entry and field.
 * No page is read: each locator's place is filled with a stand-in of the kind it reads.
 */
import fs from "node:fs";
import { locatableKind } from "../../scripts/importer/executor.mjs";
import { declaresOnly } from "../../scripts/importer/effects-origin.mjs";
import { abilityEntries } from "../../scripts/importer/importing/state.mjs";
import { abilityDocument } from "../../scripts/importer/transforms/ability-effects.mjs";
import { setPath } from "../../scripts/lib/dotted-path.mjs";
import { readableFields } from "../foundry-mock.mjs";
import { holds, passed, same } from "../suite.mjs";
import { importUtils, openCookbook } from "./cookbook-mock.mjs";

/** @typedef {Record<string, unknown>} Data */
/** @typedef {{options?: {choices?: object, blank?: boolean, nullable?: boolean, integer?: boolean, min?: number}, fields?: Record<string, Field>, element?: Field}} Field */
/** @typedef {{book: string, name: string, fields?: Record<string, {specs?: Data[]}>}} Entry */
/** @typedef {{into?: string, on?: string, as?: string, pattern?: string}} Locator */

/** @typedef {new () => object} Kind */
const fields = /** @type {Record<"NumberField" | "BooleanField", Kind>} */ (/** @type {unknown} */ ({ ...readableFields(), SetField: readableFields().ArrayField }));
const cookbook = new URL("../../cookbook/", import.meta.url);
const shipped = (/** @type {string} */ url) => Promise.resolve(JSON.parse(fs.readFileSync(new URL(url.slice(url.indexOf("cookbook/") + "cookbook/".length), cookbook), "utf8")));
Object.assign(globalThis, {
  foundry: { utils: importUtils(shipped), data: { fields }, abstract: { DataModel: Object } },
  game: { i18n: { localize: (/** @type {string} */ key) => key, format: (/** @type {string} */ key) => key } },
});
const { default: AbilityExtras } = await import("../../scripts/abilities/ability-extras.mjs");
const schema = /** @type {Record<string, Field>} */ (/** @type {unknown} */ (AbilityExtras.defineSchema()));

/**
 * What the schema would refuse or drop of a value, each as its path and the reason.
 * @param {Field} field
 * @param {unknown} value
 * @param {string} at
 * @returns {string[]}
 */
function refused(field, value, at) {
  const { choices, blank, nullable, integer, min = -Infinity } = field.options ?? {};
  if (value === undefined || (value === null && nullable)) return [];
  const no = (/** @type {string} */ why) => [`${at}: ${JSON.stringify(value)} ${why}`];
  if (field.element) {
    const { element } = field;
    return Array.isArray(value) ? value.flatMap((entry, i) => refused(element, entry, `${at}.${i}`)) : no("is no list");
  }
  if (field.fields) {
    const parts = field.fields;
    if (value === null || typeof value !== "object" || Array.isArray(value)) return no("is no object");
    return Object.entries(value).flatMap(([key, held]) => (parts[key] ? refused(parts[key], held, `${at}.${key}`) : [`${at}.${key}: no such field`]));
  }
  if (field instanceof fields.NumberField) {
    if (typeof value !== "number" || !Number.isFinite(value)) return no("is no number");
    return (integer && !Number.isInteger(value)) || value < min ? no("is out of range") : [];
  }
  if (field instanceof fields.BooleanField) return typeof value === "boolean" ? [] : no("is no yes or no");
  if (typeof value !== "string") return no("is no text");
  if (value === "") return blank ? [] : no("is blank");
  return choices && !(value in choices) ? no("is not one of the choices") : [];
}

/** A figure a ladder or a flat value holds, as each scale's locator reads it. */
const figureOf = (/** @type {Locator} */ { on, as }) => {
  if (on) return on === "level" ? { kind: "breakpoints", breakpoints: [{ atLevel: 1, value: 1 }] } : { kind: "conditional", on, breakpoints: [{ atLevel: 1, value: 1 }] };
  if (as === "perRank") return { kind: "perLevel", on: "rank", base: 1, per: 1 };
  return as === "perLevel" ? { kind: "perLevel", base: 1, per: 1 } : { kind: "flat", flat: 1 };
};

/**
 * What a locator of each other kind reads.
 * @type {Data}
 */
const READ = {
  integer: 1, number: 1.5, dice: "1d6", amount: "1", flag: true, clause: "a clause", conditions: ["blinded"], damageType: ["fire"],
  armourRung: "light", sizeKey: "large", timeUnit: "turns",
};

/** A spec without what is read off the page. */
const stated = (/** @type {Data} */ spec) => Object.fromEntries(Object.entries(spec).filter(([key]) => !["from", "onMiss", "each", "within"].includes(key) && !key.endsWith("From")));

/** An effect spec as a page that prints all of it makes it. */
const effectRow = (/** @type {Data} */ spec) => {
  const row = stated(structuredClone(spec));
  for (const loc of /** @type {Locator[]} */ ([spec["from"] ?? []].flat())) {
    const into = loc.into ?? "value";
    const kind = locatableKind(into);
    if (kind === "levelFraction") Object.assign(row, { atLevelNum: 1, atLevelDen: 2 });
    else if (kind === "levelValue") setPath(row, into, figureOf(loc));
    else {
      holds(`a stand-in for a "${kind}" read (${into})`, kind in READ);
      setPath(row, into, READ[kind]);
    }
  }
  return row;
};

/** A roll spec as a page that prints all of it makes it. */
const rollRow = (/** @type {Data} */ spec) => {
  const target = /** @type {Locator & {progression?: {as: string, table: string}}} */ (spec["target"] ?? {});
  const { progression } = target;
  return {
    formula: "1d20", rollType: "above", ...stated(spec), label: "Throw",
    ...(typeof spec["formula"] === "object" ? { formula: "1d6" } : {}),
    ...(spec["durationFrom"] ? { duration: { amount: 1, unit: "turns" } } : {}),
    ...(spec["target"] ? { target: progression ? { kind: "progression", as: progression.as, table: progression.table, atLevelNum: 1, atLevelDen: 2, round: "down" } : figureOf(target) } : {}),
  };
};

await openCookbook("the shipped cookbook loads");
/** @type {string[]} */
const wrong = [];
let built = 0;
for (const [id, entry] of /** @type {Iterable<[string, Entry]>} */ (abilityEntries())) {
  const specs = (/** @type {string} */ field) => entry.fields?.[field]?.specs ?? [];
  const rolls = specs("rolls");
  const ladders = Object.fromEntries(rolls.filter((spec) => spec["fromLadders"]).map((spec) => [/** @type {string} */ (spec["key"] ?? "ladders"), [{ key: "ladder", label: "Ladder" }]]));
  const record = (/** @type {string} */ field, /** @type {unknown[]} */ value) => ({ source: entry.book, entry: id, field, value, in: { book: entry.book, page: 1 } });
  const records = [record("effects", declaresOnly(entry) ? [] : specs("effects").map(effectRow)), record("rolls", rolls.filter((spec) => !spec["fromLadders"]).map(rollRow))];
  const made = /** @type {{flags: Record<"acks-extras", {extras: Data}>}} */ (/** @type {unknown} */ (abilityDocument(entry, records, id, { ladders })));
  wrong.push(...refused({ fields: schema }, made.flags["acks-extras"].extras, id));
  built++;
}
holds("the cookbook's abilities were built", built > 0);
same("every value an ability is built with is one its schema keeps", wrong, []);

console.log(`test-ability-schema: ${passed} checks passed over ${built} abilities.`);

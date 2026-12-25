// @ts-check
/** The colours and sizes of the style control board, read from the stylesheets that declare them. */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

/** @type {(file: string) => string} a file of the repository, as text */
export const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

/**
 * The value each design token holds on one paper.
 *
 * @param {boolean} dark
 * @returns {Map<string, string>}
 */
export function tokens(dark) {
  const sheets = [read("vendor/acks-design/tokens.css"), PAPERS].map((text) => text.replaceAll(/\/\*[\s\S]*?\*\//gu, ""));
  const [light, night] = [sheets.map((sheet) => sheet.slice(0, sheet.indexOf(".theme-dark"))), sheets.map((sheet) => sheet.slice(sheet.indexOf(".theme-dark")))];
  const pairs = [...[...light, ...(dark ? night : [])].join("").matchAll(/(?<name>--[\w-]+):(?<value>[^;]+);/gu)];
  return new Map(pairs.map(([, name = "", value = ""]) => [name, value.trim()]));
}

/**
 * @typedef {object} Value what a colour or a size of the control rule is on one paper
 * @property {string} raw as it is written where it is declared
 * @property {string[]} chain every property it is read through, itself first
 * @property {string} value a hex colour or a number of px, or "" where it is neither
 */

const control = read("styles/lib-parts.css");
const [RULE = ""] = /\{[\s\S]*?\n\}/u.exec(control) ?? [];
/** The two rules after it, a paper each, whose values stand over the design system's. */
const [PAPERS = ""] = /^:root:not[\s\S]*?\n\}[\s\S]*?\n\}/mu.exec(control) ?? [];
/** The control rule's own properties, as each is written. */
export const RULED = new Map([...RULE.matchAll(/(?<name>--acks-extras-[\w-]+):(?<value>[^;]+);/gu)].map(([, name = "", value = ""]) => [name, value.trim()]));

/**
 * A property followed to its colour or its size on one paper. A shaded ground
 * is read as the colour it starts from, and an edge as the colour it ends with.
 *
 * @param {string} token
 * @param {Map<string, string>} known
 * @returns {Value}
 */
export function valueOf(token, known) {
  const raw = RULED.get(token) ?? known.get(token) ?? "";
  if (raw.startsWith("color(from")) return { raw, chain: [token], value: "" };
  const chain = [token];
  let value = raw;
  for (;;) {
    const { to } = /var\((?<to>--[\w-]+)\)(?!.*var\()/u.exec(value.split("\n", 1)[0] ?? "")?.groups ?? {};
    if (!to) break;
    chain.push(to);
    value = RULED.get(to) ?? known.get(to) ?? "";
  }
  const [found = ""] = /^(?:#[\da-f]{6}|\d+(?=(?:px)?$))/iu.exec(value) ?? [];
  return { raw, chain, value: found };
}

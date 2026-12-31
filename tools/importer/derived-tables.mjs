// @ts-check
/**
 * Writes `scripts/lib/rules/catalog/derived.mjs`: the catalog row of every
 * stored table no codec was written for, derived from its extraction
 * (`derived-catalog.mjs`). Play registers them from that file and never loads
 * the extractions. Run after an extraction is added or its columns change;
 * `tools/test-module-starts.mjs` refuses a stale file.
 *
 * Usage: node tools/importer/derived-tables.mjs
 */
import fs from "node:fs";

/** The generated file. */
const OUT = new URL("../../scripts/lib/rules/catalog/derived.mjs", import.meta.url);

const HEAD = `// @ts-check
/**
 * Written by \`tools/importer/derived-tables.mjs\`, never by hand: every stored table whose form follows from its extraction, a line a table.
 * @type {Record<string, Record<string, {row: import("../catalog.mjs").TableRow, adapt?: import("../catalog.mjs").ListedAdapt}>>}
 */
const catalog = {
`;

/**
 * Plain data as source text, a key quoted where it must be.
 * @param {unknown} value
 * @returns {string}
 */
const source = (value) => JSON.stringify(value).replaceAll(/"(?:[^"\\]|\\.)*"|[,:{}]/gu, (/** @type {string} */ part, /** @type {number} */ at, /** @type {string} */ all) => {
  if (part === "," || part === ":") return `${part} `;
  if (part === "{") return all[at + 1] === "}" ? "{" : "{ ";
  if (part === "}") return all[at - 1] === "{" ? "}" : " }";
  return all[at + part.length] === ":" && /^"[A-Za-z_$][\w$]*"$/u.test(part) ? part.slice(1, -1) : part;
});

// A stale file may name what no longer builds, so the derivation reads an empty one.
fs.writeFileSync(OUT, `${HEAD}};\n\nexport default catalog;\n`);
const { derivedTables } = await import("./derived-catalog.mjs");
const docs = Object.entries(derivedTables()).map(([docId, tables]) =>
  `  ${docId}: {\n${Object.entries(tables).map(([id, held]) => `    ${id}: ${source(held)},\n`).join("")}  },\n`);
fs.writeFileSync(OUT, `${HEAD}${docs.join("")}};\n\nexport default catalog;\n`);

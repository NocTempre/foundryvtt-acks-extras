// @ts-check
/**
 * Lays out the files of a design board drawn from the module's own parts.
 *
 *   node tools/board.mjs <folder>
 *
 * `<folder>/project/kit/acks.css` is every stylesheet the module loads, in its
 * order, with the fonts and icons inside it; an artboard links that one file.
 * `Main.dc.html` is the key to the look: a row for each meaning, and in it the
 * real part on both papers and a swatch for each colour that the first rule of
 * `styles/lib-parts.css` gives it; a new artboard's markup is copied from it.
 * `canvas.json` is written only where there is none, so a
 * second run refreshes the kit and the parts under a board already drawn.
 */
import fs from "node:fs";
import path from "node:path";
import { ROWS } from "./board/key.mjs";
import { read, RULED, tokens, valueOf } from "./board/values.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const HERE = path.join(import.meta.dirname, "board");
/** The far end of a size's control, in px, where twice the size is less. */
const REACH = 12;
const ICONS = path.join(ROOT, "node_modules/@fortawesome/fontawesome-free");

/**
 * A stylesheet with each relative `@import` replaced by the file it names, and
 * each font by its own bytes: a canvas serves the sheet away from its folder,
 * where a relative address finds nothing.
 *
 * @param {string} file
 * @returns {string}
 */
function inlined(file) {
  const near = (/** @type {string} */ to) => path.join(path.dirname(file), to);
  return fs.readFileSync(file, "utf8")
    .replaceAll(/^@import url\("(?<to>[^"]+)"\);$/gmu, (_line, /** @type {string} */ to) => inlined(near(to)))
    .replaceAll(/url\(["']?(?<to>\.[^"')]+\.woff2)["']?\)/gu, (_url, /** @type {string} */ to) => `url("data:font/woff2;base64,${fs.readFileSync(near(to), "base64")}")`);
}

/** The name a property has in the board's script on one paper. */
const keyOf = (/** @type {string} */ paper, /** @type {string} */ token) => `${paper}${token.replaceAll(/-+\w/gu, (dashed) => dashed.slice(-1).toUpperCase())}`;

/**
 * The key: a row for each meaning, its swatches the controls of what the row's part wears.
 *
 * @returns {string}
 */
function key() {
  const papers = [{ theme: "light", known: tokens(false) }, { theme: "dark", known: tokens(true) }];
  const swatches = ROWS.flatMap((row) => (row.swatches ?? []).map(([label, token, wrap = "@"]) => ({ says: `${row.name}, ${label.toLowerCase()}`, token, wrap })));
  const sizes = ROWS.flatMap((row) => (row.sizes ?? []).map(([label, token]) => ({ says: `${row.name}, ${label.toLowerCase()}`, token })));
  const drawn = new Set([...[...swatches, ...sizes].map(({ token }) => token), ...ROWS.flatMap((row) => row.fixed ?? [])]);
  /** @type {Record<string, object>} */
  const keys = {};
  for (const { theme, known } of papers) {
    for (const { says, token, wrap } of swatches) {
      const { raw, chain, value } = valueOf(token, known);
      if (!value.startsWith("#")) throw new Error(`board: ${token} is no colour on ${theme} paper`);
      const from = chain.slice(1).find((name) => drawn.has(name));
      keys[keyOf(theme, token)] = { says: `${says}, on ${theme} paper`, token, raw, value, wrap, unit: "", from: from ? keyOf(theme, from) : "" };
    }
  }
  for (const { says, token } of sizes) {
    const { value } = valueOf(token, tokens(false));
    keys[keyOf("both", token)] = { says, token, raw: `${value}px`, value: Number(value), wrap: "@", unit: "px", from: "" };
  }
  const missing = [...RULED.keys()].filter((token) => {
    const { chain, value } = valueOf(token, tokens(false));
    return value.startsWith("#") && chain.every((name) => !drawn.has(name));
  });
  if (missing.length > 0) throw new Error(`board: no row of tools/board/key.mjs has ${missing.join(", ")}`);

  const means = ROWS.map(({ name, says, sizes: own = [] }) => `<div class="means"><b>${name}</b><p>${says}</p>${own.map(([label, token]) => {
    const hole = keyOf("both", token);
    return `<label class="size">${label}<input type="range" min="0" max="${Math.max(REACH, Number(valueOf(token, tokens(false)).value) * 2)}" step="1" value="{{${hole}.shown}}" onChange="{{${hole}.pick}}"><span>{{${hole}.shown}}</span></label>`;
  }).join("")}</div>`).join("\n");
  const columns = papers.map(({ theme }, at) => {
    const levers = [...swatches.map(({ token }) => [token, keyOf(theme, token)]), ...sizes.map(({ token }) => [token, keyOf("both", token)])].map(([token, hole]) => `${token}: {{${hole}.css}}`).join("; ");
    const cells = ROWS.map(({ name, swatches: own = [], part }) => `<div class="cell">${own.length > 0 ? `<div class="sws">${own.map(([label, token]) => `<label class="sw"><input type="color" value="{{${keyOf(theme, token)}.shown}}" onChange="{{${keyOf(theme, token)}.pick}}" aria-label="${name}: ${label}, on ${theme} paper"><span>${label}</span></label>`).join("")}</div>` : ""}<div class="part">${part}</div></div>`).join("\n");
    return `<div class="col paper acks-ui acks-extras themed theme-${theme}" style="${levers}; grid-column: ${at + 2}; background: var(--acks-paper); color: var(--acks-ink)"><div class="colhead">${theme === "light" ? "Light" : "Dark"} paper</div>${cells}</div>`.replaceAll("@LEVERS@", levers).replaceAll("@THEME@", theme);
  });
  return fs.readFileSync(path.join(HERE, "Main.dc.html"), "utf8")
    .replace("@COUNT@", String(ROWS.length + 1))
    .replace("@MEANS@", () => means)
    .replace("@PAPERS@", () => columns.join("\n"))
    .replace("@KEYS@", () => JSON.stringify(keys));
}

const out = process.argv[2];
if (!out) throw new Error("usage: node tools/board.mjs <folder>");
const project = path.resolve(out, "project");
const kit = path.join(project, "kit");
/** @type {unknown} */
const parsed = JSON.parse(read("module.json"));
const manifest = /** @type {{ styles: string[] }} */ (parsed);
const sheets = [
  path.join(HERE, "stage.css"),
  path.join(ICONS, "css/fontawesome.css"),
  path.join(ICONS, "css/solid.css"),
  ...manifest.styles.map((file) => path.join(ROOT, file)),
];
fs.mkdirSync(kit, { recursive: true });
fs.writeFileSync(path.join(kit, "acks.css"), sheets.map((file) => inlined(file)).join("\n"));
fs.writeFileSync(path.join(project, "Main.dc.html"), key());
const index = path.join(project, "canvas.json");
if (!fs.existsSync(index)) {
  /** @type {unknown} */
  const fresh = JSON.parse(fs.readFileSync(path.join(HERE, "canvas.json"), "utf8"));
  const canvas = /** @type {Record<string, unknown>} */ (fresh);
  fs.writeFileSync(index, `${JSON.stringify({ ...canvas, createdOnFiles: { v: 1, at: new Date().toISOString() } }, null, 2)}\n`);
}
console.log(`board: ${path.relative(process.cwd(), project)}`);

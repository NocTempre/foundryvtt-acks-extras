// @ts-check
/**
 * The colour distance floor (`.claude/rules/ui-style.md`, "The numbers") over
 * the style control board. Culori shows each colour as the three kinds of
 * colour-blind eye see it and Color.js measures CIEDE2000; this hands them every
 * two meanings of the key (`tools/board/key.mjs`), words with words and lines
 * with lines, on both papers, and presents the pairs that stand too close. A
 * window that wears a faction's ink is read as well, once for each ink.
 */
import Color from "colorjs.io";
import { filterDeficiencyDeuter, filterDeficiencyProt, filterDeficiencyTrit, formatHex } from "culori";
import { FACTION_INKS } from "../scripts/factions/constants.mjs";
import { ROWS } from "../tools/board/key.mjs";
import { tokens, valueOf } from "../tools/board/values.mjs";

/** How each eye sees a colour, and the least distance two meanings keep in it. */
const EYES = [
  { eye: "every eye", floor: 10, sees: filterDeficiencyProt(0) },
  { eye: "red-weak eyes", floor: 5, sees: filterDeficiencyProt(1) },
  { eye: "green-weak eyes", floor: 5, sees: filterDeficiencyDeuter(1) },
  { eye: "blue-weak eyes", floor: 5, sees: filterDeficiencyTrit(1) },
];

/**
 * A colour as one kind of eye sees it.
 *
 * @param {string} hex
 * @param {(typeof EYES)[number]["sees"]} sees
 * @returns {Color}
 */
function seen(hex, sees) {
  const { r, g, b } = new Color(hex).srgb;
  return new Color(formatHex(sees({ mode: "rgb", r: Number(r), g: Number(g), b: Number(b) })));
}

/** One meaning in two colours, since the ground of each is another. */
const ONE = [new Set(["Given, or changed by hand", "A bar"]), new Set(["Careful", "The picked row"])];

/**
 * Every two meanings drawn in one way.
 *
 * @param {"words" | "lines"} kind
 * @returns {[string, string][]} the custom properties of each pair
 */
function pairs(kind) {
  const all = ROWS.flatMap(({ name, apart = [] }) => apart.flatMap((meaning) => (meaning[kind] ? [{ name, token: meaning[kind] }] : [])));
  return all.flatMap((one, at) => all.slice(at + 1).filter((other) => ONE.every((same) => !same.has(one.name) || !same.has(other.name))).map((other) => /** @type {[string, string]} */ ([one.token, other.token])));
}

/** The design system's words and lines a worn colour takes the place of (styles/lib-parts.css). */
const WORN = "--acks-spot";

/**
 * The board as a window that wears an ink reads it: the ink's words at the depth the paper carries.
 *
 * @param {Map<string, string>} known
 * @param {string} ink
 * @returns {Map<string, string>}
 */
function worn(known, ink) {
  const { l, c, h } = new Color(ink).oklch;
  const [low, high, strong] = /** @type {[number, number, number]} */ (["low", "high", "strong"].map((of) => Number(known.get(`--acks-extras-house-${of}`))));
  const words = new Color("oklch", [Math.min(Math.max(Number(l), low), high), Math.min(Number(c), strong), Number(h)]);
  return new Map([...known, [WORN, words.to("srgb").toGamut({ method: "clip" }).toString({ format: "hex" })]]);
}

/**
 * Say which meanings of the board stand too close.
 *
 * @returns {number} how many pairs do, each kind of eye and paper counted
 */
export function distance() {
  const all = [...pairs("words"), ...pairs("lines")];
  const near = (/** @type {Map<string, string>} */ known, /** @type {[string, string][]} */ held, /** @type {string} */ where) => held.flatMap((pair) => EYES.flatMap(({ eye, floor, sees }) => {
    const [one, other] = /** @type {[Color, Color]} */ (pair.map((token) => seen(valueOf(token, known).value, sees)));
    const apart = one.deltaE(other, { method: "2000" });
    return apart < floor ? [`styles/lib-parts.css: ${pair.join(" and ")}, ${where}, are ${apart.toFixed(1)} apart to ${eye}, under ${floor}`] : [];
  }));
  const found = [false, true].flatMap((dark) => {
    const known = tokens(dark);
    const paper = `${dark ? "dark" : "light"} paper`;
    // The sky's chips stand on the party sheet, which no faction's colour dresses.
    const spotted = all.filter((pair) => pair.some((token) => valueOf(token, known).chain.includes(WORN)) && pair.every((token) => !token.startsWith("--acks-extras-sky-")));
    return [...near(known, all, paper), ...Object.entries(FACTION_INKS).flatMap(([ink, hex]) => near(worn(known, hex), spotted, `${paper}, in ${ink}`))];
  });
  for (const line of found) console.error(line);
  return found.length;
}

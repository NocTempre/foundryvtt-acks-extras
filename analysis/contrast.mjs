// @ts-check
/**
 * The contrast floor (`.claude/rules/ui-style.md`, "The numbers") over the
 * style control board. Color.js measures; this hands it each colour of the
 * board with every ground the key (`tools/board/key.mjs`) says it stands on, on
 * both papers, and presents what falls short.
 *
 * A control that cannot be pressed is not here: the standard leaves it out.
 */
import Color from "colorjs.io";
import { ROWS } from "../tools/board/key.mjs";
import { RULED, tokens, valueOf } from "../tools/board/values.mjs";

/** The least contrast of words, and of icons and the lines a control is known by. */
const WORDS = 4.5;
const MARKS = 3;

/** A ground of a share of one colour over the paper. */
const SHARE = /^color-mix\(in srgb, var\((?<token>--[\w-]+)\) (?<share>\d+)%, transparent\)$/u;

/** Words worked out from their ground, and the two colours `--acks-extras-lit` picks between. */
const FOLLOWS = /^color\(from var\((?<ground>--[\w-]+)\)/u;
const LIGHT = new Color("white");
const DARK = new Color("#2b1c05");

/**
 * A colour of the board as it is seen on one paper.
 *
 * @param {string} token
 * @param {Map<string, string>} known
 * @returns {Color}
 */
function seen(token, known) {
  const { token: over, share } = SHARE.exec(RULED.get(token) ?? "")?.groups ?? {};
  if (over) return Color.mix(seen("--acks-paper", known), seen(over, known), Number(share) / 100, { space: "srgb" });
  const { ground } = FOLLOWS.exec(RULED.get(token) ?? "")?.groups ?? {};
  if (ground) {
    const under = seen(ground, known);
    return LIGHT.contrastWCAG21(under) > DARK.contrastWCAG21(under) ? LIGHT : DARK;
  }
  return new Color(valueOf(token, known).value);
}

/**
 * One paper's colours that fall short of a floor.
 *
 * @param {string} name the meaning they carry
 * @param {import("../tools/board/key.mjs").Stand[]} stands
 * @param {number} floor
 * @param {"light" | "dark"} paper
 * @returns {string[]}
 */
function short(name, stands, floor, paper) {
  const known = tokens(paper === "dark");
  return stands.flatMap(([ink, ...grounds]) => grounds.flatMap((ground) => {
    const measured = seen(ink, known).contrastWCAG21(seen(ground, known));
    return measured < floor ? [`styles/lib-parts.css: ${name}: ${ink} on ${ground}, ${paper} paper, is ${measured.toFixed(2)}:1, under ${floor}:1`] : [];
  }));
}

/**
 * Say which colours of the board fall short of their floor.
 *
 * @returns {number} how many do
 */
export function contrast() {
  const found = ROWS.flatMap(({ name, words = [], marks = [] }) => /** @type {const} */ (["light", "dark"]).flatMap((paper) => [...short(name, words, WORDS, paper), ...short(name, marks, MARKS, paper)]));
  for (const line of found) console.error(line);
  return found.length;
}

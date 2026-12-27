// @ts-check
/**
 * The contrast floor (`.claude/rules/ui-style.md`, "The numbers") over the
 * style control board. Color.js measures; this hands it each colour of the
 * board with every ground the key (`tools/board/key.mjs`) says it stands on, on
 * both papers, and presents what falls short. Foundry's own look takes its colours
 * from core, so there each ink is held on every ground there can be, and core's
 * button under the pointer on core's own colour.
 *
 * A control that cannot be pressed is not here: the standard leaves it out.
 */
import Color from "colorjs.io";
import { ROWS } from "../tools/board/key.mjs";
import { read, RULED, tokens, valueOf } from "../tools/board/values.mjs";

/** The least contrast of words, and of icons and the lines a control is known by. */
const WORDS = 4.5;
const MARKS = 3;

/** A ground of a share of one colour over the paper. */
const SHARE = /^color-mix\(in srgb, var\((?<token>--[\w-]+)\) (?<share>\d+)%, transparent\)$/u;

const SHEET = read("styles/lib-parts.css");

/** Words worked out from their ground, the two colours `--acks-extras-lit` picks between, and the luminance it turns at. */
const FOLLOWS = /^color\(from var\((?<ground>--[\w-]+)\)/u;
const LIGHT = new Color("white");
const DARK = new Color(`color(srgb-linear ${[...(RULED.get("--acks-extras-main-ink") ?? "").matchAll(/clamp\((?<least>[\d.]+),/gu)].map(({ groups }) => groups?.["least"] ?? "").join(" ")})`);
const TURN = Number(/^\((?<turn>[\d.]+) - /u.exec(RULED.get("--acks-extras-lit") ?? "")?.groups?.["turn"]);

/** Core's own words on a button and the red under them while it is pointed at, on both its schemes. */
const CORE_WORDS = "#f7f3e8";
const CORE_POINTED = "#c9593f";

/** @type {(ground: Color) => Color} The words `--acks-extras-lit` puts on a ground. */
const inkOn = (ground) => (ground.luminance < TURN ? LIGHT : DARK);

/**
 * What falls short in Foundry's own look, whose grounds are core's to change: an ink that follows its ground on any
 * depth of ground, and a button pointed at.
 *
 * @returns {string[]}
 */
function shortInCore() {
  const depths = Array.from({ length: 1001 }, (_, step) => new Color("srgb-linear", [step / 1000, step / 1000, step / 1000]));
  const least = Math.min(...depths.map((ground) => inkOn(ground).contrastWCAG21(ground)));
  const share = Number(/--button-hover-background-color: color-mix\(in srgb, [^%]* (?<share>\d+)%, black\)/u.exec(SHEET)?.groups?.["share"] ?? 100);
  const pointed = new Color(CORE_WORDS).contrastWCAG21(Color.mix("black", CORE_POINTED, share / 100, { space: "srgb" }));
  return [
    ...(least >= WORDS ? [] : [`styles/lib-parts.css: --acks-extras-lit: words on the worst ground are ${least.toFixed(2)}:1, under ${WORDS}:1`]),
    ...(pointed >= WORDS ? [] : [`styles/lib-parts.css: a button pointed at in Foundry's look is ${pointed.toFixed(2)}:1, under ${WORDS}:1`]),
  ];
}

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
  if (ground) return inkOn(seen(ground, known));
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
  const found = [...shortInCore(), ...ROWS.flatMap(({ name, words = [], marks = [] }) => /** @type {const} */ (["light", "dark"]).flatMap((paper) => [...short(name, words, WORDS, paper), ...short(name, marks, MARKS, paper)]))];
  for (const line of found) console.error(line);
  return found.length;
}

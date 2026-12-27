// @ts-check
/**
 * What a style can set: every meaning of the style control board that has a
 * control, by the page of the Style window it stands on, with the custom
 * properties each is made of. `tools/board/key.mjs` draws the same rows on the
 * board, and the names are the Style window's, under `row` and `part`.
 */
import { RACE_LOOKS, SETTING_LOOKS, TRAINING } from "./looks.mjs";
import { MAGIC_SOURCES } from "./magic-vocab.mjs";

/** @typedef {"color" | "px" | "font" | "caps" | "icon"} Kind */
/** @typedef {[part: string, token: string, wrap?: string]} Part its word, its custom property, and what a color goes into where that is no bare color */
/** @typedef {{id: string, page: string, kind: Kind, parts: Part[]}} StyleRow */

/** The pages of the Style window that hold values, in their order. */
export const VALUE_PAGES = Object.freeze(["controls", "meanings", "kinds", "shape", "letters"]);

/**
 * The least and the most each size may be, so that no style draws a window too small to change it back in.
 * @type {Readonly<Record<string, { least: number, most: number }>>}
 */
export const RANGES = Object.freeze({
  "--acks-extras-corner": { least: 0, most: 24 }, "--acks-extras-button-height": { least: 24, most: 64 }, "--acks-extras-button-height-small": { least: 24, most: 48 },
  "--acks-extras-ctl-size": { least: 16, most: 40 }, "--acks-extras-ctl-icon": { least: 8, most: 32 }, "--acks-extras-head-plain": { least: 28, most: 80 },
  "--acks-extras-head-scene": { least: 64, most: 240 }, "--acks-extras-head-thick": { least: 40, most: 160 }, "--acks-extras-win-pad": { least: 0, most: 40 },
  "--acks-extras-win-ctl-size": { least: 20, most: 48 }, "--acks-extras-win-grip-size": { least: 12, most: 40 }, "--acks-extras-win-slim": { least: 320, most: 640 },
  "--acks-extras-win-prompt": { least: 360, most: 800 }, "--acks-extras-win-form": { least: 480, most: 1000 }, "--acks-extras-win-board": { least: 600, most: 1180 },
  "--acks-extras-win-sheet": { least: 640, most: 1180 }, "--acks-extras-win-wide": { least: 960, most: 1600 }, "--acks-extras-win-low": { least: 400, most: 800 },
  "--acks-extras-win-tall": { least: 480, most: 1200 }, "--acks-extras-win-least-wide": { least: 640, most: 1180 }, "--acks-extras-win-least-tall": { least: 400, most: 706 },
  "--acks-extras-rail-width": { least: 100, most: 300 }, "--acks-extras-rail-narrow": { least: 32, most: 80 }, "--acks-extras-rail-row": { least: 24, most: 60 },
  "--acks-extras-rail-page": { least: 100, most: 600 },
});

/** @type {(page: string, rows: Record<string, Part[]>, kind?: Kind) => StyleRow[]} */
const rowsOn = (page, rows, kind = "color") => Object.entries(rows).map(([id, parts]) => ({ id, page, kind, parts }));

/** @type {(family: string, looks: object) => Record<string, Part[]>} A row for each look of a family, `family-key`. */
const badges = (family, looks) => Object.fromEntries(Object.keys(looks).map((key) => [`${family}-${key}`, [["color", `--acks-extras-${family}-${key}`]]]));

/** @type {readonly StyleRow[]} */
export const STYLE_ROWS = Object.freeze([
  ...rowsOn("controls", {
    page: [["paper", "--acks-paper"], ["words", "--acks-ink"], ["quiet", "--acks-ink-soft"], ["headings", "--acks-spot"]],
    main: [["fill", "--acks-extras-main-fill"], ["pointed", "--acks-extras-main-hover"]],
    other: [["fill", "--acks-extras-button-fill"], ["words", "--acks-extras-button-ink"], ["line", "--acks-extras-button-line"], ["pointed", "--acks-extras-button-hover"]],
    roll: [["die", "--acks-extras-roll-fill"]],
    on: [["fill", "--acks-extras-on-fill"], ["pointed", "--acks-extras-on-hover"]],
    tick: [["box", "--acks-extras-tick-fill"], ["line", "--acks-extras-tick-line"]],
    pick: [["tint", "--acks-extras-pick-fill"], ["carefulWords", "--acks-extras-pick-careful"], ["edge", "--acks-extras-pick-edge", "inset var(--acks-rule-heavy) 0 0 @"]],
    person: [["ground", "--acks-extras-figure-fill"]],
    rowAct: [["icon", "--acks-extras-ctl-ink"]],
    link: [["words", "--acks-extras-page-ink"]],
    off: [["fill", "--acks-extras-off-fill"], ["words", "--acks-extras-off-ink"], ["line", "--acks-extras-off-line"]],
  }),
  ...rowsOn("meanings", {
    given: [["gold", "--acks-gold"], ["wordsLine", "--acks-gold-deep"]],
    errata: [["wordsLine", "--acks-extras-paper-errata-ink"], ["tint", "--acks-extras-paper-errata-fill"]],
    empty: [["wordsLine", "--acks-extras-empty-ink"]],
    worked: [["words", "--acks-success-ink"], ["tint", "--acks-success-tint"]],
    careful: [["words", "--acks-warning-ink"], ["line", "--acks-warning"], ["tint", "--acks-warning-tint"]],
    harm: [["words", "--acks-danger-ink"], ["line", "--acks-danger"], ["tint", "--acks-danger-tint"]],
    magic: [["line", "--acks-extras-magic"], ["words", "--acks-extras-magic-ink"], ["tint", "--acks-extras-magic-tint"]],
    left: [["fill", "--acks-extras-left"]],
    head: [["bar", "--acks-extras-head-fill"], ["words", "--acks-extras-head-ink"]],
    table: [["head", "--acks-extras-table-head-fill"], ["stripe", "--acks-tint"]],
    bar: [["filled", "--acks-extras-bar-fill"], ["end", "--acks-extras-bar-edge"]],
    badge: [["ground", "--acks-extras-badge-fill"]],
    frame: [["headButtons", "--acks-extras-win-ctl-ink"], ["corner", "--acks-extras-win-grip-ink"]],
    groups: [["column", "--acks-extras-rail-fill"], ["edge", "--acks-extras-rail-line"]],
  }),
  ...rowsOn("kinds", {
    sky: [["cold", "--acks-extras-sky-cold"], ["warm", "--acks-extras-sky-warm"], ["foul", "--acks-extras-sky-foul"]],
    ...badges("source", MAGIC_SOURCES),
    ...badges("training", TRAINING),
    blood: [["heart", "--acks-extras-blood"]],
    ...badges("race", RACE_LOOKS),
    ...badges("setting", SETTING_LOOKS),
  }),
  ...rowsOn("shape", {
    shape: [["corners", "--acks-extras-corner"], ["button", "--acks-extras-button-height"], ["smallButton", "--acks-extras-button-height-small"], ["rowButton", "--acks-extras-ctl-size"], ["itsIcon", "--acks-extras-ctl-icon"]],
    oneHead: [["height", "--acks-extras-head-plain"]],
    abstract: [["withScene", "--acks-extras-head-scene"], ["without", "--acks-extras-head-thick"]],
    frameSize: [["edgeSpace", "--acks-extras-win-pad"], ["headButton", "--acks-extras-win-ctl-size"], ["corner", "--acks-extras-win-grip-size"]],
    window: [["smallest", "--acks-extras-win-slim"], ["question", "--acks-extras-win-prompt"], ["form", "--acks-extras-win-form"], ["board", "--acks-extras-win-board"], ["sheet", "--acks-extras-win-sheet"], ["widest", "--acks-extras-win-wide"], ["low", "--acks-extras-win-low"], ["tall", "--acks-extras-win-tall"], ["leastWide", "--acks-extras-win-least-wide"], ["leastTall", "--acks-extras-win-least-tall"]],
    groupsSize: [["column", "--acks-extras-rail-width"], ["asIcons", "--acks-extras-rail-narrow"], ["row", "--acks-extras-rail-row"], ["leastPage", "--acks-extras-rail-page"]],
  }, "px"),
  ...rowsOn("letters", {
    letters: [["headingsFont", "--acks-font-display"], ["namesFont", "--acks-font-banner"], ["textFont", "--acks-font-body"], ["controlsFont", "--acks-font-ui"], ["startingFont", "--acks-font-caps"]],
  }, "font"),
  ...rowsOn("letters", { capitals: [["labelCapitals", "--acks-caps"]] }, "caps"),
  ...rowsOn("letters", {
    icons: [["given", "--acks-extras-given-icon"], ["errata", "--acks-extras-errata-icon"], ["harm", "--acks-extras-harm-icon"], ["careful", "--acks-extras-careful-icon"], ["worked", "--acks-extras-worked-icon"], ["link", "--acks-extras-page-icon"]],
  }, "icon"),
]);

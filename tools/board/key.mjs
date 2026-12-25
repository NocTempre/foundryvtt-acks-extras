// @ts-check
/** The rows of the board's key: what each look means, the colours it is made of, and the real part wearing it. */

import { MAGIC_SOURCES } from "../../scripts/lib/magic-vocab.mjs";

/** @typedef {[label: string, token: string, wrap?: string]} Swatch its word, the custom property it sets, and what a picked colour goes into where that is not a bare colour */
/** @typedef {[label: string, token: string]} Size its word and the px it sets, one for both papers */
/** @typedef {[ink: string, ...grounds: string[]]} Stand a colour drawn on others, and each ground it can stand on */
/** @typedef {{ words?: string, lines?: string }} Meaning the colour one meaning's words are in, and that of its lines and icons */
/** @typedef {{ name: string, says: string, swatches?: Swatch[], fixed?: string[], sizes?: Size[], words?: Stand[], marks?: Stand[], apart?: Meaning[], part: string }} Row `fixed` names the colours the book sets, which have no control, `words` are read, `marks` are icons and the lines a control is known by; `analysis/contrast.mjs` holds each to its floor; `apart` is what the look means by colour, which `analysis/distance.mjs` holds apart from every other */

/** Every ground of a page: the paper, a field's, a striped row's and a picked row's. */
const PAGE = ["--acks-paper", "--acks-paper-pure", "--acks-tint", "--acks-tint-2"];
/** Those but the picked row's, where careful words take a deeper orange. */
const ROWS_UNPICKED = PAGE.slice(0, -1);

/** The thirteen damage symbols the Monstrous Manual prints (MM 14), by the names `glyphs.css` gives them. */
const DAMAGE = ["acid", "alchemical", "bludgeoning", "cold", "electricity", "fire", "life", "necrotic", "piercing", "poison", "slashing", "sonic", "weapon"];

const icon = (/** @type {string} */ name) => `<i class="fa-solid fa-${name}"></i>`;
const ctl = (/** @type {string} */ name, /** @type {string} */ says, more = "") => `<button type="button" class="acks-extras-ctl${more}" aria-label="${says}">${icon(name)}</button>`;

/** A placeholder for the picture the reader's own book gives, since the module ships none. */
const SCENE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='8' height='2'%3E%3Crect width='8' height='2' fill='%238a8578'/%3E%3C/svg%3E";
/** A window's header as the module draws it, with nothing under it. */
const header = (/** @type {string} */ name, abstract = false, scene = false) => `<div class="application acks-ui acks-extras themed theme-@THEME@ sample" style="@LEVERS@; margin-block-end: 8px"><header class="window-header acks-extras-band-header"><div class="acks-extras-window-head themed theme-dark${abstract ? " is-abstract" : ""}">${scene ? `<img class="acks-extras-scene-strip" src="${SCENE}" alt="Scene">` : ""}<span class="acks-extras-window-head__picture">${icon(abstract ? "landmark" : "user")}</span><span class="acks-extras-window-head__name">${name}</span></div><button type="button" class="header-control icon fa-solid fa-ellipsis-vertical" data-action="toggleControls" aria-label="Menu"></button><button type="button" class="header-control icon fa-solid fa-xmark" data-action="close" aria-label="Close"></button></header></div>`;

/** @type {Row[]} */
export const ROWS = [
  { name: "The page", says: "Paper, words, and the ink of headings and lines.",
    swatches: [["Paper", "--acks-paper"], ["Words", "--acks-ink"], ["Quiet words", "--acks-ink-soft"], ["Headings, lines", "--acks-spot"]],
    words: [["--acks-ink", ...PAGE], ["--acks-ink-soft", ...PAGE], ["--acks-ink-faint", ...PAGE], ["--acks-spot", ...PAGE]],
    apart: [{ words: "--acks-ink", lines: "--acks-ink" }, { words: "--acks-spot", lines: "--acks-spot" }],
    part: '<div class="words"><b>Provisions</b><span>Seven days of rations</span><small>Counted at dawn</small></div>' },
  { name: "The main act", says: "Filled. One to a window.",
    swatches: [["Fill", "--acks-extras-main-fill"], ["Pointed at", "--acks-extras-main-hover"]],
    words: [["--acks-extras-main-ink", "--acks-extras-main-fill", "--acks-extras-main-hover"]],
    part: `<button type="button" class="acks-btn">${icon("check")} Buy</button>` },
  { name: "Any other act", says: "Outlined.",
    swatches: [["Fill", "--acks-extras-button-fill"], ["Words", "--acks-extras-button-ink"], ["Line", "--acks-extras-button-line"], ["Pointed at", "--acks-extras-button-hover"]],
    words: [["--acks-extras-button-ink", "--acks-extras-button-fill", "--acks-extras-button-hover"]], marks: [["--acks-extras-button-line", ...PAGE]],
    part: '<button type="button">Leave</button><button type="button" class="acks-btn acks-btn--secondary acks-btn--sm">Small</button>' },
  { name: "A roll", says: "A filled die, or a button in the display face. Click rolls, right click opens its numbers.",
    swatches: [["Die", "--acks-extras-roll-fill"]],
    words: [["--acks-extras-roll-ink", "--acks-extras-roll-fill"]],
    part: `<button type="button" class="acks-extras-frame__mini" aria-label="Roll">${icon("dice-d20")}</button><button type="button" class="acks-btn--roll">${icon("dice")} Roll picks</button>` },
  { name: "On, or picked from a few", says: "Filled: a tab, a switch, a choice.",
    swatches: [["Fill", "--acks-extras-on-fill"], ["Pointed at", "--acks-extras-on-hover"]],
    words: [["--acks-extras-on-ink", "--acks-extras-on-fill", "--acks-extras-on-hover"]],
    part: `<button type="button" aria-pressed="true">Buy</button><button type="button" aria-pressed="false">Sell</button><button type="button" class="acks-extras-ctl" aria-pressed="true" aria-label="Favourite">${icon("star")}</button>` },
  { name: "A place on a scale", says: "Tabs hung from one line, in order. Filled: where it stands. Gold line: only for now.",
    part: '<div class="acks-extras-scale" role="group"><button type="button" class="acks-extras-scale__step" aria-pressed="false">Cold</button><button type="button" class="acks-extras-scale__step" aria-pressed="true">Mild</button><button type="button" class="acks-extras-scale__step is-for-now" aria-pressed="false">Warm<small>by the fire</small></button></div>' },
  { name: "A tick box, a radio", says: "An ink box, filled with the books' bullet when on. The bullet is the book's and stays as printed.",
    swatches: [["Box", "--acks-extras-tick-fill"], ["Line", "--acks-extras-tick-line"]], fixed: ["--acks-extras-tick-mark"],
    marks: [["--acks-extras-tick-line", "--acks-extras-tick-fill", ...PAGE], ["--acks-extras-tick-mark", "--acks-extras-tick-fill"]],
    part: '<label><input type="checkbox" checked> Lit</label><label><input type="checkbox"> Trapped</label><label><input type="radio" name="tick" checked> North</label>' },
  { name: "The picked row", says: "A tint and a heavy edge: a row, a card or a tile.",
    swatches: [["Tint", "--acks-extras-pick-fill"], ["Careful words on it", "--acks-extras-pick-careful"], ["Edge", "--acks-extras-pick-edge", "inset var(--acks-rule-heavy) 0 0 @"]],
    words: [["--acks-extras-pick-careful", "--acks-extras-pick-fill"]], marks: [["--acks-spot", "--acks-extras-pick-fill"]],
    apart: [{ words: "--acks-extras-pick-careful" }],
    part: '<div class="rows"><div class="row acks-extras-pick is-on"><span>Hand axe</span>in hand</div><div class="row acks-extras-pick"><span>Crossbow</span>in the pack</div></div>' },
  { name: "A person on a board", says: "A portrait, or Foundry's outline on the window's color. Where it stands is its status, with the reason under the name.",
    swatches: [["Ground", "--acks-extras-figure-fill"]],
    marks: [["--acks-extras-main-ink", "--acks-extras-figure-fill"]],
    part: '<button type="button" class="acks-extras-person" style="--acks-extras-figure-size: 52px; width: 7em"><span class="acks-extras-person__art"><img class="acks-extras-figure" src="icons/svg/mystery-man.svg" alt=""></span><strong>Marcus</strong><small>Lookout</small></button>' },
  { name: "What somebody did", says: "One letter a deed, the oldest first, with a key beneath. Never a color, never a rank.",
    part: '<span class="acks-extras-deeds"><span class="acks-extras-deeds__letter">V</span><span class="acks-extras-deeds__letter">M</span><span class="acks-extras-deeds__letter">C</span></span>' },
  { name: "An act on one row", says: "A bare icon: edit, take off the list, delete for good.",
    swatches: [["Icon", "--acks-extras-ctl-ink"]],
    marks: [["--acks-extras-ctl-ink", ...PAGE]],
    part: `${ctl("pen", "Edit")}${ctl("xmark", "Take off the list")}${ctl("trash", "Delete for good", " acks-extras-ctl--danger")}` },
  { name: "The weather", says: "A chip's line leans cold, warm or foul, always with the word.",
    swatches: [["Cold", "--acks-extras-sky-cold"], ["Warm", "--acks-extras-sky-warm"], ["Foul", "--acks-extras-sky-foul"]],
    apart: [{ lines: "--acks-extras-sky-cold" }, { lines: "--acks-extras-sky-warm" }, { lines: "--acks-extras-sky-foul" }],
    part: '<span class="acks-extras-formation-travel-weather-chip" data-cond="cold">Cold</span><span class="acks-extras-formation-travel-weather-chip" data-cond="sweltering">Sweltering</span><span class="acks-extras-formation-travel-weather-chip" data-cond="muddy">Muddy</span>' },
  { name: "A page of a book", says: "Dotted underline. It opens the reader's own PDF there.",
    swatches: [["Words", "--acks-extras-page-ink"]],
    words: [["--acks-extras-page-ink", ...PAGE]],
    part: `<p class="acks-extras-pages">${icon("book-bookmark")}<a href="#" class="acks-extras-importer-cite-link">RR p. 12</a></p>` },
  { name: "Cannot be pressed now", says: "Grey, never faded.",
    swatches: [["Fill", "--acks-extras-off-fill"], ["Words", "--acks-extras-off-ink"], ["Line", "--acks-extras-off-line"]],
    apart: [{ words: "--acks-extras-off-ink", lines: "--acks-extras-off-line" }],
    part: '<button type="button" disabled>No stock left</button>' },
  { name: "Given, or changed by hand", says: "Gold: from a spell, a class or an item, or typed over. Never “on”.",
    swatches: [["Gold", "--acks-gold"], ["Words, line", "--acks-gold-deep"]],
    words: [["--acks-extras-given-ink", ...PAGE, "--acks-extras-given-fill"], ["--acks-extras-given-solid-ink", "--acks-extras-given-solid"]], marks: [["--acks-extras-given-line", ...PAGE, "--acks-extras-given-fill"]],
    apart: [{ words: "--acks-extras-given-ink", lines: "--acks-extras-given-line" }],
    part: '<span class="acks-extras-frame__chip is-gold">From a spell</span><button type="button" class="acks-extras-frame__gold-btn">Level up</button>' },
  { name: "By a book's errata", says: "Blue, with the word: the figure follows the errata, not the printed page.",
    swatches: [["Words, line", "--acks-extras-paper-errata-ink"], ["Tint", "--acks-extras-paper-errata-fill"]],
    words: [["--acks-extras-errata-ink", ...PAGE, "--acks-extras-errata-fill"], ["--acks-ink", "--acks-extras-errata-fill"]], marks: [["--acks-extras-errata-line", ...PAGE, "--acks-extras-errata-fill"]],
    apart: [{ words: "--acks-extras-errata-ink", lines: "--acks-extras-errata-line" }],
    part: `<span class="acks-extras-frame__chip is-errata">Errata</span>` },
  { name: "A kind of damage", says: "The book's own symbols, in ink or its red. Their shape and color stay as printed.",
    marks: [["--acks-ink", ...PAGE], ["--acks-danger", ...PAGE]],
    part: ["", " acks-dmg--red"].map((red) => `<div class="line">${DAMAGE.map((kind) => `<i class="acks-dmg acks-dmg--lg${red}" data-acks-dmg="${kind}"></i>`).join("")}</div>`).join("") },
  { name: "Empty, or not there yet", says: "A dashed line in faded burgundy.",
    swatches: [["Line, words", "--acks-extras-empty-ink"]],
    words: [["--acks-extras-empty-ink", ...PAGE]],
    apart: [{ words: "--acks-extras-empty-ink", lines: "--acks-extras-empty-ink" }],
    part: '<span class="empty">A helm, hat or crown</span>' },
  { name: "It worked", says: "Green, with the word.",
    swatches: [["Words", "--acks-success-ink"], ["Tint", "--acks-success-tint"]],
    words: [["--acks-success-ink", ...PAGE, "--acks-success-tint"], ["--acks-ink", "--acks-success-tint"]],
    apart: [{ words: "--acks-success-ink" }],
    part: '<div class="acks-chat-outcome acks-chat-outcome--success">Success</div>' },
  { name: "Magic", says: "A spell, a power, a store of it: violet.",
    swatches: [["Line", "--acks-extras-magic"], ["Words", "--acks-extras-magic-ink"], ["Tint", "--acks-extras-magic-tint"]],
    words: [["--acks-extras-magic-ink", ...PAGE, "--acks-extras-magic-tint"]], marks: [["--acks-extras-magic", ...PAGE, "--acks-extras-magic-tint"]],
    apart: [{ words: "--acks-extras-magic-ink", lines: "--acks-extras-magic" }],
    part: `<span class="acks-extras-research"><span class="acks-tag is-pow">Seven days</span></span>` },
  { name: "How a spell is known", says: "On its row, and opens it: a book and its pages, a deity, loose pages, blood. Gold and orange as above.",
    part: `<button type="button" class="acks-extras-frame__chip">${icon("book")} Fen Folio 2 p.</button><button type="button" class="acks-extras-frame__chip">${icon("ankh")} The Tide</button><span class="acks-extras-frame__chip">${icon("scroll")} Loose pages</span><span class="acks-extras-frame__chip">${icon("dna")} Inherited</span>` },
  ...Object.entries(MAGIC_SOURCES).map(([key, { icon: mark }]) => ({ name: `Magic's source: ${key}`, says: "An icon on its color: a spell list, its slots, its spells.",
    swatches: [/** @type {Swatch} */ (["Color", `--acks-extras-source-${key}`])],
    marks: [/** @type {Stand} */ ([`--acks-extras-source-${key}`, ...PAGE])],
    apart: [{ lines: `--acks-extras-source-${key}` }],
    part: `<span class="acks-extras-source" data-magic-source="${key}" role="img" aria-label="${key}">${icon(mark.slice("fa-".length))}</span>` })),
  { name: "How much is left", says: "A cell filled from its foot, in the color of what runs down. Its words are plain ink.",
    swatches: [["Fill", "--acks-extras-left"]],
    words: [["--acks-ink", "--acks-extras-left"]],
    part: '<div class="acks-extras-frame"><button type="button" class="acks-extras-frame__cell is-lit" style="--acks-extras-fill: 60%; width: 90px"><span class="acks-extras-frame__figure"><b>4</b><span>turns</span></span><span class="acks-extras-frame__cell-sub">Light</span></button></div>' },
  { name: "Careful", says: "Orange, with the word.",
    swatches: [["Words", "--acks-warning-ink"], ["Line", "--acks-warning"], ["Tint", "--acks-warning-tint"]],
    words: [["--acks-warning-ink", ...ROWS_UNPICKED], ["--acks-ink", "--acks-warning-tint"]], marks: [["--acks-warning", ...PAGE]],
    apart: [{ words: "--acks-warning-ink", lines: "--acks-warning" }],
    part: '<span class="acks-extras-frame__chip is-warn">Unfed</span><div class="acks-callout acks-callout--warning"><span class="acks-callout-label">Wages due</span></div>' },
  { name: "Harm, or gone for good", says: "Red, with the word.",
    swatches: [["Words", "--acks-danger-ink"], ["Line", "--acks-danger"], ["Tint", "--acks-danger-tint"]],
    words: [["--acks-danger-ink", ...PAGE, "--acks-danger-tint"], ["--acks-ink", "--acks-danger-tint"]], marks: [["--acks-danger", ...PAGE]],
    apart: [{ words: "--acks-danger-ink", lines: "--acks-danger" }],
    part: '<span class="acks-extras-frame__chip is-neg">Poisoned</span><button type="button" class="acks-extras-harm-btn">Delete</button>' },
  { name: "A window's one header", says: "Picture, or glyph, and name stand in the title bar itself. The page under it repeats neither.",
    sizes: [["Height", "--acks-extras-head-plain"]],
    part: header("Livia Kael") },
  { name: "No frame", says: "A question, a reference, a tool or a setting: its name on the paper over a line, its close seen when pointed at.",
    part: '<div class="application acks-ui acks-extras acks-extras-loose themed theme-@THEME@ sample" style="@LEVERS@"><header class="window-header"><h1 class="window-title">Adjust hit points</h1><button type="button" class="header-control icon fa-solid fa-xmark" data-action="close" aria-label="Close"></button></header></div>' },
  { name: "Something abstract", says: "A party, a place, a faction, a domain or a school: a thick bar with its scene across it, the name at its foot on the bar's own color. With no scene, a lower one in its color, still thicker than a plain one. An activity such as resting may wear a scene too.",
    sizes: [["With a scene", "--acks-extras-head-scene"], ["Without", "--acks-extras-head-thick"]],
    part: `${header("Riverton", true, true)}${header("The Copper Company", true)}` },
  { name: "A head", says: "The bar atop a window or a chat card. It is shaded until a color is picked here.",
    swatches: [["Bar", "--acks-extras-head-fill"], ["Words", "--acks-extras-head-ink"]],
    words: [["--acks-extras-head-ink", "--acks-extras-head-fill"]],
    part: '<div class="acks-chat" style="@LEVERS@; width: 190px"><header class="acks-chat-header"><span class="acks-chat-title">Open locks</span></header></div>' },
  { name: "A table", says: "One head, and striped rows.",
    swatches: [["Head", "--acks-extras-table-head-fill"], ["Stripe", "--acks-tint"]],
    words: [["--acks-extras-table-head-ink", "--acks-extras-table-head-fill"]],
    part: '<table class="acks-table acks-table--compact"><thead><tr><th scope="col">Goods</th><th scope="col">Price</th></tr></thead><tbody><tr><td>Rope</td><td>agreed</td></tr><tr><td>Lantern</td><td>agreed</td></tr></tbody></table>' },
  { name: "A bar", says: "How far along. A full one is gold.",
    swatches: [["Filled part", "--acks-extras-bar-fill"], ["Its end", "--acks-extras-bar-edge"]],
    marks: [["--acks-extras-bar-edge", ...PAGE]],
    apart: [{ lines: "--acks-extras-given-solid" }],
    part: '<div class="acks-extras-frame__xp" style="width: 190px; --acks-extras-fill: 60%"><span class="acks-extras-frame__xp-fill"></span></div>' },
  { name: "A badge", says: "A word on a ground, never pressed.",
    swatches: [["Ground", "--acks-extras-badge-fill"]],
    words: [["--acks-extras-badge-ink", "--acks-extras-badge-fill"]],
    part: '<span class="badge">Judge</span>' },
  { name: "Shape and size", says: "One for both papers.",
    sizes: [["Corners", "--acks-extras-corner"], ["Button", "--acks-extras-button-height"], ["Small button", "--acks-extras-button-height-small"], ["Row button", "--acks-extras-ctl-size"], ["Its icon", "--acks-extras-ctl-icon"]],
    part: `<button type="button">Button</button><button type="button" class="acks-btn acks-btn--secondary acks-btn--sm">Small</button>${ctl("pen", "Edit")}` },
  { name: "A window's frame", says: "One for every window: its opening widths, its header's buttons, its resize corner.",
    swatches: [["Header buttons", "--acks-extras-win-ctl-ink"], ["Resize corner", "--acks-extras-win-grip-ink"]],
    sizes: [["Smallest", "--acks-extras-win-slim"], ["A question", "--acks-extras-win-prompt"], ["A form", "--acks-extras-win-form"], ["A board", "--acks-extras-win-board"], ["A sheet", "--acks-extras-win-sheet"], ["Widest", "--acks-extras-win-wide"], ["Low", "--acks-extras-win-low"], ["Tall", "--acks-extras-win-tall"], ["Least, two columns", "--acks-extras-win-least-wide"], ["Its least height", "--acks-extras-win-least-tall"], ["Edge space", "--acks-extras-win-pad"], ["Header button", "--acks-extras-win-ctl-size"], ["Corner", "--acks-extras-win-grip-size"]],
    marks: [["--acks-extras-win-ctl-ink", "--acks-extras-head-fill"], ["--acks-extras-win-grip-ink", "--acks-paper"]],
    part: `<div class="application acks-ui acks-extras themed theme-@THEME@ sample" style="@LEVERS@"><header class="window-header"><span class="window-title">Market</span><button type="button" class="header-control icon fa-solid fa-ellipsis-vertical" data-action="toggleControls" aria-label="Menu"></button><button type="button" class="header-control icon fa-solid fa-xmark" data-action="close" aria-label="Close"></button></header><section class="window-content">What the window holds.</section><div class="window-resize-handle"></div></div>` },
  { name: "Groups of tabs", says: "A sheet that can have eight or more tabs: groups down the side, the open group's pages under it or as tabs on top.",
    swatches: [["The column", "--acks-extras-rail-fill"], ["Its edge", "--acks-extras-rail-line"]],
    sizes: [["Column", "--acks-extras-rail-width"], ["As icons", "--acks-extras-rail-narrow"], ["Row", "--acks-extras-rail-row"], ["Least page", "--acks-extras-rail-page"]],
    marks: [["--acks-extras-rail-line", "--acks-extras-rail-fill", "--acks-paper"]],
    part: `<nav class="acks-extras-tabrail" style="height: auto"><button type="button" class="acks-extras-tabrail__group" aria-pressed="true">${icon("house")}<span>Place</span></button><button type="button" class="acks-extras-tabrail__group" aria-pressed="false">${icon("coins")}<span>Trade</span></button></nav>` },
  { name: "All of it, in a window", says: "A sample, not a real window. It follows every color above.",
    part: `<div class="application acks-ui acks-extras themed theme-@THEME@ sample" style="@LEVERS@"><header class="window-header"><span class="window-title">Market</span></header><section class="window-content">
<div class="line"><button type="button" aria-pressed="true">Buy</button><button type="button" aria-pressed="false">Sell</button><button type="button" aria-pressed="false">Hire</button></div>
<table class="acks-table acks-table--compact"><thead><tr><th scope="col">Goods</th><th scope="col">In stock</th><th scope="col">Price</th></tr></thead><tbody><tr><td>Rope</td><td>some</td><td>agreed</td></tr><tr><td>Lantern</td><td>few</td><td>agreed</td></tr><tr><td>Crossbow</td><td>none</td><td>agreed</td></tr></tbody></table>
<div class="rows"><div class="row acks-extras-pick is-on"><span>Rope, for the party</span>${ctl("pen", "Edit")}${ctl("xmark", "Take off the list")}</div><div class="row acks-extras-pick"><span>Lantern</span>${ctl("pen", "Edit")}${ctl("xmark", "Take off the list")}</div></div>
<div class="line"><span class="acks-extras-frame__chip is-gold">From a proficiency</span><span class="acks-extras-frame__chip is-warn">Toll due</span><span class="acks-extras-frame__chip is-neg">Barred</span></div>
<div class="line"><button type="button" class="acks-btn--roll">${icon("dice")} Haggle</button><button type="button" disabled>No stock left</button></div>
<footer class="form-footer"><button type="button" class="acks-btn">${icon("check")} Buy</button><button type="button">Cancel</button></footer></section></div>` },
  { name: "All of it, in chat", says: "Name, result, reasons, then its buttons.",
    part: `<div class="acks-chat" style="@LEVERS@; width: 300px"><header class="acks-chat-header"><span class="acks-chat-title">Open locks</span></header>
<div class="acks-chat-result"><span class="acks-chat-formula">1d20+2</span><span class="acks-chat-total">16</span></div>
<div class="acks-chat-outcome acks-chat-outcome--success">Success</div>
<div class="acks-chat-body">Needed 14 or more.</div>
<footer class="acks-chat-footer"><button type="button" class="acks-btn acks-btn--secondary acks-btn--sm acks-btn--roll">${icon("dice-d20")} Roll again</button></footer></div>` },
];

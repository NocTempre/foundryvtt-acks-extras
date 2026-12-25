// @ts-check
/**
 * Compact tabs: a seat's choice to draw the tabs of this module's windows as
 * an icon and a count, with the name kept on the open tab, in the hover label
 * and for assistive technology. `dressTabs` marks a window's tabs on every
 * render; which parts show is the stylesheet's, off one class on the window
 * (styles/lib.css), so turning it on or off redraws nothing.
 */
import { MODULE_ID } from "./constants.mjs";
import { maskGlyph } from "./glyph.mjs";
import { iconFor } from "./icons.mjs";
import { elementOf } from "./util.mjs";
import { isModuleWindow } from "./window-resize.mjs";

/** The client setting that turns compact tabs on. */
const COMPACT_TABS_SETTING = "compactTabs";

/** The class a window wears while its tabs are compact. */
const COMPACT_CLASS = `${MODULE_ID}-tabs-compact`;

/** The class of a tab's name, the part compact tabs hide. */
const NAME_CLASS = `${MODULE_ID}-tab-name`;

/**
 * The icon of each tab whose sheet draws none, by tab id: a game-icons file
 * and the Font Awesome glyph that stands in without that module.
 * @type {Readonly<Record<string, readonly [string, string]>>}
 */
const TAB_ICONS = Object.freeze({
  // Characters and monsters.
  rolls: ["rolling-dices", "fa-dice-d20"],
  abilities: ["skills", "fa-hand-sparkles"],
  equipment: ["knapsack", "fa-backpack"],
  stats: ["muscle-up", "fa-chart-simple"],
  class: ["spears", "fa-staff"],
  magic: ["magic-swirl", "fa-wand-sparkles"],
  trade: ["two-coins", "fa-coins"],
  service: ["shaking-hands", "fa-handshake"],
  followers: ["three-friends", "fa-users"],
  notes: ["notebook", "fa-note-sticky"],
  effects: ["aura", "fa-sparkles"],
  statblock: ["person", "fa-person"],
  classification: ["archive-research", "fa-tags"],
  animal: ["paw", "fa-paw"],
  attacks: ["crossed-swords", "fa-swords"],
  inventory: ["knapsack", "fa-backpack"],
  spoils: ["open-treasure-chest", "fa-treasure-chest"],
  defenses: ["shield", "fa-shield"],
  ecology: ["forest", "fa-leaf"],
  lifecycle: ["egg-clutch", "fa-egg"],
  treasure: ["locked-chest", "fa-gem"],
  training: ["whip", "fa-graduation-cap"],
  economy: ["two-coins", "fa-coins"],
  henchman: ["shaking-hands", "fa-handshake"],
  spells: ["spell-book", "fa-book-sparkles"],
  description: ["scroll-unfurled", "fa-scroll"],
  // Items.
  chart: ["table", "fa-grid-2"],
  durability: ["cracked-shield", "fa-heart-crack"],
  contents: ["open-treasure-chest", "fa-box-open"],
  appearance: ["domino-mask", "fa-eye-slash"],
  details: ["info", "fa-circle-info"],
  // Classes.
  overview: ["castle", "fa-chess-rook"],
  builder: ["hammer-nails", "fa-hammer"],
  progression: ["stairs", "fa-stairs"],
  awards: ["medal", "fa-award"],
  casting: ["magic-swirl", "fa-wand-sparkles"],
  paths: ["path-distance", "fa-route"],
  templates: ["files", "fa-files"],
  // Parties.
  mode: ["compass", "fa-compass"],
  order: ["meeple-group", "fa-people-line"],
  kit: ["knapsack", "fa-backpack"],
  sightings: ["hunter-eyes", "fa-eye"],
  camp: ["camping-tent", "fa-campground"],
  judge: ["gavel", "fa-gavel"],
});

/** A label's trailing count, when there is something to count. */
const COUNT = /\s*\([1-9]\d*\)\s*$/u;

/**
 * The game's settings; this module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown, register: (scope: string, key: string, data: object) => void}}
 */
const settings = () => /** @type {ReturnType<typeof settings>} */ (/** @type {unknown} */ (game.settings));

/**
 * The icon of a tab that draws none, or null for an id with no icon.
 * @param {Document} doc
 * @param {string | undefined} id
 * @returns {HTMLElement | null}
 */
function iconOf(doc, id) {
  const named = id ? TAB_ICONS[id] : undefined;
  const icon = named && iconFor(named[0], `fa-solid ${named[1]}`);
  if (!icon) return null;
  const el = doc.createElement("src" in icon ? "span" : "i");
  el.className = `${MODULE_ID}-tab-added ${"src" in icon ? `${MODULE_ID}-glyph` : icon.fa}`;
  if ("src" in icon) maskGlyph(el, icon.src);
  el.setAttribute("inert", "");
  return el;
}

/**
 * Put a tab's name in an element of its own, leaving a count above zero
 * beside it. The name is a bare text node, or the one inside core's plain
 * `<span>`.
 * @param {HTMLElement} tab
 */
function wrapName(tab) {
  const hosts = [tab, ...tab.querySelectorAll(":scope > span:not([class])")];
  for (const text of hosts.flatMap((host) => [...host.childNodes]).filter((node) => node.nodeType === tab.TEXT_NODE)) {
    const whole = text.textContent ?? "";
    if (!whole.trim()) continue;
    const count = COUNT.exec(whole)?.[0] ?? "";
    const name = tab.ownerDocument.createElement("span");
    name.className = NAME_CLASS;
    name.textContent = whole.slice(0, whole.length - count.length);
    /** @type {ChildNode} */ (text).replaceWith(name, count);
  }
}

/**
 * Dress the tabs of one of this module's windows; any other window is left
 * alone. Safe to call again over the same root, as a feature that adds a tab
 * of its own does. A tab with no icon to show keeps its name.
 * @param {unknown} app
 * @param {unknown} element  its root element, or nothing
 */
export function dressTabs(app, element) {
  const root = /** @type {HTMLElement | null | undefined} */ (element);
  if (!root || !isModuleWindow(/** @type {Parameters<typeof isModuleWindow>[0]} */ (app))) return;
  const compact = settings().get(MODULE_ID, COMPACT_TABS_SETTING) === true;
  root.classList.toggle(COMPACT_CLASS, compact);
  for (const tab of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("nav.tabs [data-action=\"tab\"]"))) {
    if (!tab.querySelector(`.${NAME_CLASS}`)) {
      if (!tab.querySelector(":scope > i")) {
        const icon = iconOf(tab.ownerDocument, tab.dataset["tab"]);
        if (!icon) continue;
        tab.prepend(icon);
      }
      wrapName(tab);
    }
    const label = [...tab.childNodes].map((node) => node.textContent).join(" ").replaceAll(/\s+/gu, " ").trim();
    if (compact) {
      tab.dataset["tooltipText"] = label;
      tab.setAttribute("aria-label", label);
    } else {
      delete tab.dataset["tooltipText"];
      tab.removeAttribute("aria-label");
    }
  }
}

/** Register the setting and dress every window of this module as it renders. Called once, at `init`. */
export function installCompactTabs() {
  settings().register(MODULE_ID, COMPACT_TABS_SETTING, {
    name: "ACKS-LIB.settings.compactTabs.name",
    hint: "ACKS-LIB.settings.compactTabs.hint",
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
    onChange: () => {
      for (const app of foundry.applications.instances.values()) dressTabs(app, app.element);
    },
  });
  Hooks.on("renderApplicationV2", (app, element) => {
    dressTabs(app, elementOf(element));
  });
}

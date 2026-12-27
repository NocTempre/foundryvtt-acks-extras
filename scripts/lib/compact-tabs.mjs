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
  purse: ["swap-bag", "fa-sack-dollar"],
  stats: ["muscle-up", "fa-chart-simple"],
  class: ["spears", "fa-staff"],
  magic: ["star-swirl", "fa-star-shooting"],
  magic2: ["star-swirl", "fa-star-shooting"],
  magic3: ["star-swirl", "fa-star-shooting"],
  spellbook: ["spell-book", "fa-book-sparkles"],
  trade: ["two-coins", "fa-coins"],
  service: ["shaking-hands", "fa-handshake"],
  followers: ["three-friends", "fa-users"],
  notes: ["notebook", "fa-note-sticky"],
  effects: ["aura", "fa-sparkles"],
  statblock: ["person", "fa-person"],
  field: ["spyglass", "fa-binoculars"],
  classification: ["archive-research", "fa-tags"],
  rating: ["dice-shield", "fa-shield-halved"],
  figures: ["abacus", "fa-abacus"],
  attributes: ["muscle-up", "fa-chart-simple"],
  senses: ["hunter-eyes", "fa-eye"],
  animal: ["paw", "fa-paw"],
  attacks: ["crossed-swords", "fa-swords"],
  inventory: ["knapsack", "fa-backpack"],
  spoils: ["open-treasure-chest", "fa-treasure-chest"],
  immunities: ["shield", "fa-shield"],
  resistances: ["dice-shield", "fa-shield-halved"],
  susceptibilities: ["cracked-shield", "fa-shield-slash"],
  ecology: ["forest", "fa-leaf"],
  variants: ["three-friends", "fa-users"],
  lifecycle: ["egg-clutch", "fa-egg"],
  treasure: ["locked-chest", "fa-gem"],
  targets: ["archery-target", "fa-bullseye-arrow"],
  training: ["whip", "fa-graduation-cap"],
  trainable: ["horse-head", "fa-horse"],
  disguise: ["domino-mask", "fa-masks-theater"],
  economy: ["two-coins", "fa-coins"],
  henchman: ["shaking-hands", "fa-handshake"],
  spells: ["spell-book", "fa-book-sparkles"],
  description: ["scroll-unfurled", "fa-scroll"],
  // Items.
  chart: ["table", "fa-grid-2"],
  durability: ["cracked-shield", "fa-heart-crack"],
  contents: ["open-treasure-chest", "fa-box-open"],
  appearance: ["domino-mask", "fa-masks-theater"],
  details: ["info", "fa-circle-info"],
  price: ["two-coins", "fa-coins"],
  supply: ["barrel", "fa-boxes-stacked"],
  poison: ["poison-bottle", "fa-flask-round-poison"],
  strike: ["crossed-swords", "fa-swords"],
  kind: ["archive-research", "fa-tags"],
  handling: ["hand", "fa-hand"],
  quality: ["anvil", "fa-hammer"],
  places: ["person", "fa-person"],
  options: ["checkbox-tree", "fa-list-check"],
  // A row of effects.
  row: ["archive-research", "fa-tags"],
  amount: ["abacus", "fa-abacus"],
  time: ["hourglass", "fa-hourglass-half"],
  save: ["dice-shield", "fa-shield-halved"],
  limits: ["checkbox-tree", "fa-list-check"],
  // Classes.
  overview: ["castle", "fa-chess-rook"],
  builder: ["hammer-nails", "fa-hammer"],
  progression: ["stairs", "fa-stairs"],
  awards: ["medal", "fa-award"],
  casting: ["magic-swirl", "fa-wand-sparkles"],
  paths: ["path-distance", "fa-route"],
  templates: ["files", "fa-files"],
  combat: ["crossed-swords", "fa-swords"],
  source: ["open-book", "fa-book-open"],
  buildRace: ["family-tree", "fa-people-roof"],
  buildMagic: ["star-swirl", "fa-star-shooting"],
  buildSkills: ["robber-mask", "fa-mask"],
  buildTrades: ["scales", "fa-scale-balanced"],
  buildPowers: ["skills", "fa-hand-sparkles"],
  saves: ["dice-shield", "fa-shield-halved"],
  attack: ["archery-target", "fa-bullseye"],
  ladders: ["ladder", "fa-arrow-up-right-dots"],
  offers: ["direction-signs", "fa-signs-post"],
  powers: ["skills", "fa-hand-sparkles"],
  skills: ["juggler", "fa-person-running"],
  languages: ["talk", "fa-comments"],
  factors: ["abacus", "fa-abacus"],
  values: ["two-coins", "fa-coins"],
  research: ["fizzing-flask", "fa-flask"],
  basics: ["person", "fa-person"],
  traits: ["family-tree", "fa-seedling"],
  building: ["hammer-nails", "fa-hammer"],
  // Parties.
  mode: ["compass", "fa-compass"],
  order: ["meeple-group", "fa-people-line"],
  kit: ["knapsack", "fa-backpack"],
  maps: ["treasure-map", "fa-map"],
  sightings: ["hunter-eyes", "fa-eye"],
  camp: ["camping-tent", "fa-campground"],
  judge: ["gavel", "fa-gavel"],
  plan: ["hourglass", "fa-hourglass-half"],
  crossing: ["sailboat", "fa-sailboat"],
  day: ["sun", "fa-sun"],
  movement: ["walking-boot", "fa-person-walking"],
  course: ["path-distance", "fa-route"],
  stores: ["barrel", "fa-boxes-stacked"],
  streets: ["stone-path", "fa-road"],
  night: ["moon", "fa-moon"],
  base: ["huts-village", "fa-house-flag"],
  country: ["mountains", "fa-mountain"],
  points: ["position-marker", "fa-location-dot"],
  waters: ["water-drop", "fa-water"],
  wind: ["whirlwind", "fa-wind"],
  forage: ["berry-bush", "fa-wheat-awn"],
  sky: ["sun-cloud", "fa-cloud-sun"],
  standing: ["scales", "fa-scale-balanced"],
  about: ["notebook", "fa-note-sticky"],
  key: ["uncertainty", "fa-circle-question"],
  where: ["treasure-map", "fa-map-location-dot"],
  astray: ["maze", "fa-person-circle-question"],
  navigation: ["spyglass", "fa-map"],
  shown: ["old-lantern", "fa-street-view"],
  hand: ["hand", "fa-hand"],
  // Traps, rewards and a group being made.
  trigger: ["lever", "fa-shoe-prints"],
  effect: ["wolf-trap", "fa-bolt"],
  catches: ["falling", "fa-person-falling"],
  experience: ["upgrade", "fa-ranking-star"],
  shares: ["scales", "fa-scale-balanced"],
  what: ["wolf-head", "fa-dragon"],
  choices: ["checkbox-tree", "fa-list-check"],
  units: ["swords-emblem", "fa-flag"],
  // A hiring board, and what a place offers.
  wanted: ["wanted-reward", "fa-clipboard-list"],
  henchmen: ["three-friends", "fa-user-group"],
  proficiencies: ["juggler", "fa-hands"],
  mercenaries: ["checked-shield", "fa-shield-halved"],
  specialists: ["anvil", "fa-user-gear"],
  levels: ["stairs", "fa-stairs"],
  classes: ["spears", "fa-staff"], // no-scroll: the icon of a tab called so, no window's classes
  trades: ["hammer-nails", "fa-hammer"],
  learned: ["quill-ink", "fa-feather-pointed"],
  animals: ["horse-head", "fa-horse"],
  war: ["catapult", "fa-ship"],
  // Research and libraries.
  days: ["sundial", "fa-calendar-day"],
  components: ["pestle-mortar", "fa-mortar-pestle"],
  costs: ["two-coins", "fa-coins"],
  subject: ["open-book", "fa-book-open"],
  people: ["meeple-group", "fa-people-group"],
  experiment: ["cauldron", "fa-fire"],
  formulas: ["scroll-unfurled", "fa-scroll"],
  access: ["key", "fa-key"],
  room: ["wooden-door", "fa-door-open"],
});

/** The tabs whose whole subject is magic, which the style board has a colour and a swirl of stars for. */
const OF_MAGIC = new Set(["casting", "magic", "magic2", "magic3", "buildMagic"]);

/** A label's trailing count, when there is something to count. */
const COUNT = /\s*\([1-9]\d*\)\s*$/u;

/**
 * The game's settings; this module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown, register: (scope: string, key: string, data: object) => void}}
 */
const settings = () => /** @type {ReturnType<typeof settings>} */ (/** @type {unknown} */ (game.settings));

/** @type {(id: string) => boolean} Has a tab of this id an icon here? A tab that has none names its own in its sheet's `TABS`. */
export const hasTabIcon = (id) => Object.hasOwn(TAB_ICONS, id);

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
    const icon = /** @type {HTMLElement | null} */ (tab.querySelector(":scope > :is(i, .acks-extras-glyph)"));
    if (icon?.classList.contains("fa-triangle-exclamation")) icon.dataset["means"] = "careful";
    else if (icon && OF_MAGIC.has(tab.dataset["tab"] ?? "")) icon.dataset["means"] = "magic";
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

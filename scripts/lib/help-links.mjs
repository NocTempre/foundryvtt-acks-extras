// @ts-check
/* global Hooks, game */

/**
 * The module's two controls in core's Settings sidebar tab, under the "Help and
 * Documentation" section after core's own buttons: a sub-heading carrying the
 * module's title, then the guide, a plain `<a target="_blank">` link, and the
 * button that copies a problem report and opens the page it is filed from. Both are built as core builds
 * its own, so core's stylesheet draws them; every seat sees both and nothing
 * here reads a setting or a permission.
 *
 * The tab is core's `Settings` ApplicationV2 (`tabName` "settings"), whose root
 * part is replaced on every re-render, and its render hook is `renderSettings`.
 * The hook runs after each render, so the injection is idempotent: it adds the
 * block when the section lacks one and does nothing when it is there.
 */

import { MODULE_ID } from "./constants.mjs";
import { el, elementOf, locOr } from "./util.mjs";

/** The module's guide: the site its docs are published to. */
const GUIDE_URL = "https://noctempre.github.io/foundryvtt-acks-extras/";

/** The attribute marking the sub-heading this module adds, which a re-render's repeat looks for. */
const BLOCK_ATTR = "data-acks-extras-help";

/** A lang string, or the key itself where no i18n stands. */
const text = (/** @type {string} */ key) => locOr(key, key);

/**
 * `game` as far as it is built.
 * @returns {Partial<typeof game> | undefined}
 */
function bareGame() {
  return typeof game === "undefined" ? undefined : game;
}

/** The module's title as Foundry shows it, or the id before the module list is there. */
function moduleTitle() {
  return bareGame()?.modules?.get(MODULE_ID).title ?? MODULE_ID;
}

/**
 * Dress a control in core's shape: an icon, then the label.
 * @template {HTMLElement} T
 * @param {T} control
 * @param {{icon: string, labelKey: string, tooltipKey: string}} spec
 * @returns {T}
 */
function dress(control, { icon, labelKey, tooltipKey }) {
  control.setAttribute("data-tooltip", text(tooltipKey));
  const i = el("i", `fa-solid ${icon}`);
  i.setAttribute("inert", "");
  control.append(i, " ", text(labelKey));
  return control;
}

/** @returns {HTMLAnchorElement} the guide's link, opening in a new tab */
function guideLink() {
  const a = document.createElement("a");
  a.className = "button";
  a.href = GUIDE_URL;
  a.target = "_blank";
  a.rel = "noopener";
  return dress(a, { icon: "fa-book-open", labelKey: "ACKS-LIB.help.guide.label", tooltipKey: "ACKS-LIB.help.guide.tooltip" });
}

/**
 * The button that starts a problem report.
 * @param {() => unknown} onReport
 * @returns {HTMLButtonElement}
 */
function reportButton(onReport) {
  const button = document.createElement("button");
  button.type = "button";
  button.addEventListener("click", () => {
    onReport();
  });
  return dress(button, { icon: "fa-bug", labelKey: "ACKS-LIB.help.bug.label", tooltipKey: "ACKS-LIB.help.bug.tooltip" });
}

/**
 * Add the sub-heading and the two controls to the end of the Settings tab's
 * documentation section. Does nothing when the tab has no such section yet or
 * already carries the block.
 *
 * @param {Element} root  the Settings tab's element
 * @param {() => unknown} onReport  starts a problem report
 * @returns {HTMLElement|null}  the row of controls, or null when nothing was added
 */
export function injectHelpLinks(root, onReport) {
  if (root.querySelector(`[${BLOCK_ATTR}]`)) return null;
  const section = root.querySelector("section.documentation[data-help-docs]");
  if (!section) return null;

  const heading = el("h4", "divider", moduleTitle());
  heading.setAttribute(BLOCK_ATTR, "");
  const row = el("div", "acks-extras-help");
  row.append(guideLink(), reportButton(onReport));
  section.append(heading, row);
  return row;
}

/**
 * Hook the Settings sidebar tab's render, which fires after the first render and every re-render.
 * @param {() => unknown} onReport  starts a problem report
 */
export function installHelpLinks(onReport) {
  Hooks.on("renderSettings", (_app, element) => {
    const root = elementOf(element);
    if (!root) return;
    try {
      injectHelpLinks(root, onReport);
    } catch (error) {
      console.error(`${MODULE_ID} | adding the help links to the Settings tab failed; core's buttons stand`, error);
    }
  });
}

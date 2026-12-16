// @ts-check
/* global Hooks, game */

/**
 * The module's two links in core's Settings sidebar tab, under the "Help and
 * Documentation" section after core's own buttons: a sub-heading carrying the
 * module's title, then a row of two link buttons, the guide and the bug form. They
 * are plain `<a target="_blank">` links built as core builds its own, so core's
 * stylesheet draws them; every seat sees both and nothing here reads a setting or
 * a permission.
 *
 * The tab is core's `Settings` ApplicationV2 (`tabName` "settings"), whose root
 * part is replaced on every re-render, and its render hook is `renderSettings`.
 * The hook runs after each render, so the injection is idempotent: it adds the
 * block when the section lacks one and does nothing when it is there.
 */

import { MODULE_ID } from "./constants.mjs";
import { el, elementOf, locOr } from "./util.mjs";

/** The module's guide: the site its docs are published to. */
export const GUIDE_URL = "https://noctempre.github.io/foundryvtt-acks-extras/";

/** The module's bug form (`.github/ISSUE_TEMPLATE/bug_report.yml`), opened as a new issue. */
export const BUG_URL = "https://github.com/NocTempre/foundryvtt-acks-extras/issues/new?template=bug_report.yml";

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
 * One link button in core's shape: an icon, then the label; opens in a new tab.
 * @param {{href: string, icon: string, labelKey: string, tooltipKey: string}} spec
 * @returns {HTMLAnchorElement}
 */
function linkButton({ href, icon, labelKey, tooltipKey }) {
  const a = document.createElement("a");
  a.className = "button";
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.setAttribute("data-tooltip", text(tooltipKey));
  const i = el("i", `fa-solid ${icon}`);
  i.setAttribute("inert", "");
  a.append(i, " ", text(labelKey));
  return a;
}

/**
 * Add the sub-heading and the two links to the end of the Settings tab's
 * documentation section. Does nothing when the tab has no such section yet or
 * already carries the block.
 *
 * @param {Element} root  the Settings tab's element
 * @returns {HTMLElement|null}  the row of links, or null when nothing was added
 */
export function injectHelpLinks(root) {
  if (root.querySelector(`[${BLOCK_ATTR}]`)) return null;
  const section = root.querySelector("section.documentation[data-help-docs]");
  if (!section) return null;

  const heading = el("h4", "divider", moduleTitle());
  heading.setAttribute(BLOCK_ATTR, "");
  const row = el("div", "acks-extras-help");
  row.append(
    linkButton({ href: GUIDE_URL, icon: "fa-book-open", labelKey: "ACKS-LIB.help.guide.label", tooltipKey: "ACKS-LIB.help.guide.tooltip" }),
    linkButton({ href: BUG_URL, icon: "fa-bug", labelKey: "ACKS-LIB.help.bug.label", tooltipKey: "ACKS-LIB.help.bug.tooltip" }),
  );
  section.append(heading, row);
  return row;
}

/** Hook the Settings sidebar tab's render, which fires after the first render and every re-render. */
export function installHelpLinks() {
  Hooks.on("renderSettings", (_app, element) => {
    const root = elementOf(element);
    if (!root) return;
    try {
      injectHelpLinks(root);
    } catch (error) {
      console.error(`${MODULE_ID} | adding the help links to the Settings tab failed; core's buttons stand`, error);
    }
  });
}

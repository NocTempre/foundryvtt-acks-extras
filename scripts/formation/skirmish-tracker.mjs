// @ts-check
/* global foundry, Hooks */
/**
 * A skirmish in the combat tracker: the platoons a commander orders stand under
 * their turn, each ticked once it has its order, and the button there opens the
 * orders. Everyone who fights free has a plain turn of their own.
 */
import { unswitched } from "../lib/automations.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { SKIRMISH_PREFIX } from "./constants.mjs";
import { fightOf } from "./fight-of.mjs";
import { SIDES, onceRead, sideNow } from "./skirmish.mjs";
import { standing } from "./skirmish-ground.mjs";
import { openOrders } from "./skirmish-orders.mjs";
import { commands } from "./skirmish-run.mjs";

const say = makeLoc(SKIRMISH_PREFIX);
/** How long a burst of changes is let settle, in milliseconds. */
const SETTLE = 60;

/**
 * What stands under a commander's turn.
 * @param {import("./fight.mjs").FightItem} item
 * @param {import("./skirmish.mjs").SideKey} side
 */
function underTurn(item, side) {
  const rows = sideNow(item.system, side).platoons.filter((unit) => standing(item, unit) > 0)
    .map(({ name, ordered }) => `<li><i class="fa-solid ${ordered ? "fa-check" : "fa-minus"}" inert></i> <span>${esc(name)}</span>${ordered ? ` <small>${esc(say("ordered"))}</small>` : ""}</li>`);
  const button = `<button type="button" class="acks-btn acks-btn--secondary acks-btn--sm" data-skirmish-orders="${side}"><i class="fa-solid fa-flag" inert></i> ${esc(say("orders"))}</button>`;
  return `<div class="acks-extras acks-extras-skirmish-turn"><ul>${rows.join("")}</ul>${button}</div>`;
}

/** Register the tracker's part of a skirmish. */
export function installTracker() {
  Hooks.on("renderCombatTracker", (app, html) => {
    const { viewed: combat } = /** @type {{viewed?: Combat.Stored | null}} */ (/** @type {unknown} */ (app));
    const item = fightOf(combat);
    if (!item || !combat) return;
    onceRead(() => app.render());
    for (const side of SIDES) {
      // A Judge reads both sides' orders and a player their own.
      if (!commands(item, side)) continue;
      const { commander } = item.system.skirmish[side];
      const row = combat.combatants.find((one) => one.actor?.uuid === commander || one.token?.baseActor?.uuid === commander);
      const line = row && html.querySelector(`[data-combatant-id="${row.id}"]`);
      if (!line || line.nextElementSibling?.classList.contains("acks-extras-skirmish-turn")) continue;
      line.after(/** @type {HTMLElement} */ (foundry.utils.parseHTML(underTurn(item, side))));
    }
    for (const button of html.querySelectorAll("[data-skirmish-orders]")) {
      button.addEventListener("click", () => {
        openOrders(item, /** @type {import("./skirmish.mjs").SideKey} */ (/** @type {HTMLElement} */ (button).dataset["skirmishOrders"])).catch(console.error);
      }, { once: true });
    }
  });
  // An order given changes the fight and not the combat, so the tracker is asked to draw again.
  Hooks.on("updateItem", unswitched(foundry.utils.debounce((/** @type {unknown} */ item) => {
    const { combat } = /** @type {{combat?: {viewed?: unknown, render: () => unknown}}} */ (/** @type {unknown} */ (ui));
    if (combat?.viewed && fightOf(combat.viewed) === item) void combat.render();
  }, SETTLE)));
}

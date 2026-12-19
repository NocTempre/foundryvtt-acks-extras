/* global foundry */
/**
 * The election of an effect for one attack: an effect that carries a condition
 * (`flags.acks-extras.condition`, the line that says when it applies) writes
 * its natural- or thrown-attack rows and marks onto an attack only when the
 * attacker takes it for that attack. Which attack takes it is the player's
 * choice, and counting how often is the table's.
 *
 * Registered as the equipment contributor's `prepare` on the lib's seam
 * (`lib/patches/attack-throw.mjs`), so every door to an attack is asked alike:
 * the sheets' attack rows, the monster sheet, an item's `use()`, a macro. The
 * ids taken go into the attack's context (`ctx.elected`), which the rows and
 * the extraordinary question read (`attack-mods.mjs`). Nothing is asked when no
 * conditional effect could apply to the attack, when the attack skips its
 * dialog (nothing is elected, as a skipped dialog takes the defaults), or when
 * the caller named the effects itself (`acksLib.elected`). Closing the window
 * cancels the attack, as the damage-formula prompt's does.
 */
import { LANG } from "./constants.mjs";
import { electableEffects } from "./attack-mods.mjs";
import { makeLoc, escape as esc } from "../lib/util.mjs";
import { isSpellCarrier } from "../lib/patches/attack-throw.mjs";
import { referredName } from "../lib/item-model.mjs";

const loc = makeLoc(LANG);
const CLASSES = ["acks-ui", "acks-extras", "acks-extras-scroll"];

/**
 * The window's content: one checkbox per effect, named for the effect and
 * followed by its own condition line.
 * @param {{id: string, label: string, condition: string}[]} offers
 * @returns {string}
 */
export function electionContent(offers) {
  const rows = offers
    .map((o) => `<label class="checkbox"><input type="checkbox" name="elect" value="${esc(o.id)}"> ${esc(o.label)} <span class="hint">${esc(o.condition)}</span></label>`)
    .join("");
  return `<div class="form-group stacked"><label>${esc(loc("attackElection.legend"))}</label>${rows}<p class="hint">${esc(loc("attackElection.hint"))}</p></div>`;
}

/**
 * Show the window and resolve the ids ticked (none ticked is an empty list), or
 * null when it is closed.
 * @param {Item} weapon
 * @param {{id: string, label: string, condition: string}[]} offers
 * @returns {Promise<string[]|null>}
 */
async function promptElection(weapon, offers) {
  const picked = await foundry.applications.api.DialogV2.prompt({
    classes: CLASSES,
    window: { title: loc("attackElection.title", { name: referredName(weapon) }) },
    content: electionContent(offers),
    ok: {
      label: loc("attackElection.go"),
      callback: (_event, button) => Array.from(button.form.querySelectorAll("input[name=elect]:checked"), (el) => el.value),
    },
  });
  return Array.isArray(picked) ? picked : null;
}

/**
 * The contributor's `prepare`: offer the attacker's conditional effects that
 * could apply to this attack and record the ones taken in `ctx.elected`.
 * Resolves false, cancelling the attack, when the window is closed.
 * @param {object} ctx  the attack's context
 * @returns {Promise<boolean>}
 */
export async function askElection(ctx) {
  const weapon = ctx?.weapon;
  if (!weapon || isSpellCarrier(weapon)) return true;
  if (ctx.options?.skipDialog || ctx.options?.acksLib?.elected !== undefined) return true;
  const offers = electableEffects(ctx.actor, weapon, ctx.type);
  if (!offers.length) return true;
  const picked = await promptElection(weapon, offers);
  if (picked === null) return false;
  for (const id of picked) ctx.elected.add(id);
  return true;
}

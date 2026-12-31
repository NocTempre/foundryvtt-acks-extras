/* global game, foundry, ui */
/**
 * The Sightings tab's presses, spread into `SHARED_ACTIONS`: the chip filter,
 * Clear and Clear all (a direct write on the party actor, which Foundry's own
 * ownership gates, `clearSightings`), the chat card link, and the Judge's
 * outcome tiles and Reveal. Handlers run with the party sheet as `this`; the
 * write redraws the sheet through the actor update, never by the handler.
 */
import { makeLoc } from "../lib/util.mjs";
import { buildFeedView } from "./sightings-tab.mjs";
import { clearSightings, revealSighting, settleSighting } from "./sightings.mjs";
import { sightingsOf } from "./sighting-store.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { rollAction } from "../lib/throw-dialog.mjs";
import { settleMet } from "./encounter-lines-run.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** The id of the entry a control sits under. */
const entryIdOf = (target) => target?.closest?.("[data-sighting-id]")?.dataset.sightingId ?? "";

/**
 * What the party sees of an encounter, as a Judge's starting words: the
 * creature and the distance the sides start at, only where the throw says the
 * party sees them; blank otherwise.
 */
function prefillOf(entry) {
  const data = entry.data ?? {};
  if (data.partySees !== true || !data.creature) return "";
  if (data.start == null) return data.creature;
  return loc("sightingsTab.revealPrefill", { creature: data.creature, distance: loc("sighting.line.distance", { feet: data.start }) });
}

/** The Reveal dialog: the Judge's words, posted to everyone, or a plain Close. Resolves `{text}`, or false/null where nothing is posted. */
async function askReveal(prefill) {
  return foundry.applications.api.DialogV2.wait({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("sightingsTab.revealTitle"), icon: "fa-solid fa-eye" },
    content: `<div class="form-group">
      <label>${loc("sightingsTab.revealWords")}</label>
      <div class="form-fields"><textarea name="text" rows="3" autofocus>${foundry.utils.escapeHTML(prefill)}</textarea></div>
      <p class="hint">${loc("sightingsTab.revealHint")}</p>
    </div>`,
    buttons: [
      { action: "post", label: loc("sightingsTab.revealPost"), icon: "fa-solid fa-bullhorn", default: true, callback: (_event, button) => ({ text: button.form.elements.text?.value ?? "" }) },
      { action: "dismiss", label: game.i18n.localize("APPLICATION.ACTIONS.Close"), icon: "fa-solid fa-xmark", callback: () => false },
    ],
  });
}

/** Put an entry's creatures in the room or on the map; a right click asks how many first. */
const metAction = (/** @type {import("./encounter-lines.mjs").How} */ how) => rollAction(
  /**
   * @this {{formation: import("./encounter-lines.mjs").Formation | null}}
   * @param {Event} event
   * @param {HTMLElement} target
   */
  async function onMet(event, target) {
    const { formation } = this;
    const entry = formation && game.user.isGM ? /** @type {import("./encounter-lines-run.mjs").Entry[]} */ (sightingsOf(formation)).find((e) => e.id === entryIdOf(target)) : null;
    if (formation && entry) await settleMet(how, { formation, entry, event });
  },
);

/** The party sheet's Sightings actions. */
export const SIGHTING_ACTIONS = {
  /** A chip: show one kind of entry, or all. A window's own state, so it is no write. */
  sightingsKind(_event, target) {
    this.sightingsKind = target?.dataset?.kind || "all";
    this.render({ parts: ["sightings"] });
  },

  /** Clear the entry the press sits under. */
  async sightingClear(_event, target) {
    const id = entryIdOf(target);
    if (this.formation && id) await clearSightings(this.formation, { ids: [id] });
  },

  /** Clear the entries listed under the chip chosen, which are the ones this seat is drawn (a player's press leaves the Judge-only ones standing). */
  async sightingsClearAll() {
    if (!this.formation) return;
    const ids = buildFeedView(this.formation, { kind: this.sightingsKind }).rows.map((row) => row.id);
    if (ids.length) await clearSightings(this.formation, { ids });
  },

  /** Open the chat log at the entry's card, and say so where the card is gone. */
  sightingCard(_event, target) {
    const entry = sightingsOf(this.formation ?? {}).find((e) => e.id === entryIdOf(target));
    const message = entry?.messageId ? game.messages?.get(entry.messageId) : null;
    if (message) ui.sidebar?.changeTab?.("chat", "primary");
    const at = message ? (ui.chat?.element?.querySelector?.(`[data-message-id="${message.id}"]`) ?? null) : null;
    if (!at) {
      notifyGuidance("warn", loc("sightingsTab.cardGone"));
      return;
    }
    at.scrollIntoView({ block: "center" });
  },

  /** Record how a Judge-only encounter ended (a tile), or close it as passed unseen. */
  async sightingSettle(_event, target) {
    const id = entryIdOf(target);
    if (this.formation && id && game.user.isGM) await settleSighting(this.formation, id, target.dataset.resolve);
  },

  sightingKeep: metAction("kept"),
  sightingPlace: metAction("placed"),

  /** Tell the party what a Judge-only entry holds: an encounter by the Judge's own words in a dialog, a land survey's count outright. */
  async sightingReveal(_event, target) {
    const formation = this.formation;
    const entry = formation ? sightingsOf(formation).find((e) => e.id === entryIdOf(target)) : null;
    if (!entry || !game.user.isGM) return;
    let text = "";
    if (entry.summary === "encounterJudge") {
      const answer = await askReveal(prefillOf(entry));
      if (!answer) return;
      text = String(answer.text ?? "");
      if (!text.trim()) {
        notifyGuidance("warn", loc("sightingsTab.revealNeedsWords"));
        return;
      }
    }
    if (!(await revealSighting(formation, entry.id, { text }))) notifyGuidance("warn", loc("sightingsTab.revealRefused"));
  },
};

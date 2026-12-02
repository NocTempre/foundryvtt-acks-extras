/* global ChatMessage, Hooks, game, ui */
/**
 * The day's navigation throw (RR 275) as a card whispered to the Judges, and
 * the lost episode a failure opens. The whisper guards the throw's one
 * secret: a party that failed does not know it, and nothing on the card
 * reaches a player until the Judge acts.
 *
 * A failure with no episode open opens one at once (`beginEpisode`) at the
 * belief: the shadow starts on the party token's own hex, and the Judge
 * shifts the truth from the Judge tab as the party walks on. The opening
 * needs the Judge viewing the party's scene, so a refusal is said on the card
 * beside a Begin button that opens the episode the same way, at the belief,
 * once the Judge is there (`beginFromCard`). A throw made while an episode is
 * open opens and closes nothing: a success offers "They realise they are
 * lost" (`discoverEpisode`), which stays the Judge's press. The feed keeps the
 * throw as a Judge-only entry that links the card; the party's own entries for
 * being lost are written where the episode turns aware or ends
 * (`lost-episode.mjs`).
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc, gmIds, elementOf } from "../lib/util.mjs";
import { getFormation } from "./formation-model.mjs";
import { recordNavigationThrow, rollLandNavigation, travelOf } from "./travel.mjs";
import { beginEpisode } from "./lost-episode.mjs";
import { confirmDiscovery } from "./lost-dialog.mjs";
import { addSighting } from "./sightings.mjs";
import { naturalDecidedLine } from "../lib/throws.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** A card button bound by `installNavigationCardActions`, naming its formation. */
const cardButton = (cls, formationId, icon, label) =>
  `<button type="button" class="${cls}" data-formation-id="${formationId}"><i class="${icon}" inert></i> ${label}</button>`;

/**
 * The hex the belief stands in, where an episode can open: the party token's
 * traced hex on its scene, as `beginEpisode` takes it; null with no scene or
 * no hex traced.
 */
function beliefHex(formation, t) {
  if (!formation?.sceneId || t.hex.i == null || t.hex.j == null) return null;
  return { i: t.hex.i, j: t.hex.j };
}

/**
 * Open the lost episode at the belief: the shadow on the party token's own
 * hex, the truth and the belief one hex until the Judge shifts it. What a
 * failed throw does by itself, and what the card's Begin does for the Judge
 * who was elsewhere when it failed. Null, with a warning, while an episode is
 * open or the party stands on no traced hex; `beginEpisode` refuses and warns
 * for itself where the Judge is not viewing the scene.
 */
export async function beginFromCard(formation, { begin = beginEpisode } = {}) {
  const t = travelOf(formation);
  if (t.lost.phase) return null;
  const here = beliefHex(formation, t);
  if (!here) {
    ui.notifications?.warn(loc("lost.needHex"));
    return null;
  }
  return begin(formation, { day: t.dayCount, anchor: here, trueOffset: here });
}

/**
 * Roll the day's navigation, record it, act on a failure, and whisper the
 * result.
 *
 * `by` names who threw (`NAVIGATION_BY`): the day's first step off a road, or
 * the Judge's Throw now. `day` is the key the throw counts for, the record's
 * own today where none is handed in. `begin` is the episode opener a failure
 * calls, `beginEpisode`'s shape. Nothing is rolled, recorded or posted where
 * no throw is owed — a party on a road or beside a river does not get lost. A
 * throw whose target was never imported is recorded as one that could not be
 * made, and posts no card.
 *
 * @returns {Promise<{result: object, entry: object|null, opened: boolean, refused: boolean}>}
 *   `entry` is the record's row, null where nothing was thrown; `opened` and
 *   `refused` say what a failure did about the episode
 */
export async function postNavigationThrow(formation, { by = "step", begin = beginEpisode, day = null } = {}) {
  const result = await rollLandNavigation(formation);
  if (!result.throws) return { result, entry: null, opened: false, refused: false };

  const t = travelOf(formation);
  const entry = await recordNavigationThrow(formation.id, result, { by, hexLabel: t.hex.label, day });
  // A throw with no imported target could not be made, and posts no card.
  if (result.target == null) return { result, entry, opened: false, refused: false };
  const phase = t.lost.phase;
  const failed = result.rolled && !result.success;
  const here = beliefHex(formation, t);
  let opened = false;
  let refused = false;
  if (failed && !phase) {
    const began = here ? await begin(formation, { day: t.dayCount, anchor: here, trueOffset: here }) : null;
    opened = !!began;
    refused = !began;
  }

  const rows = [];
  rows.push(`<li>${loc("nav.terrain", { terrain: result.terrain })}</li>`);
  const c = result.competence ?? {};
  if (c.navigation || c.pathfinding) {
    rows.push(`<li>${loc(c.navigation && c.pathfinding ? "nav.both" : "nav.one")}</li>`);
  }
  if (result.weather) {
    rows.push(`<li>${loc("nav.weather", { value: result.weather > 0 ? `+${result.weather}` : `${result.weather}` })}</li>`);
  }
  rows.push(`<li>${loc("nav.result", { total: result.total, target: result.target })}</li>`);
  if (result.botched) rows.push(`<li><strong>${loc("nav.botched")}</strong></li>`);
  else if (!result.edgeRead) rows.push(`<li>${loc("nav.noBand", { page: loc("nav.page") })}</li>`);

  let verdict;
  let verdictKey;
  const notes = [];
  const buttons = [];
  if (phase === "aware") {
    verdictKey = "aware";
  } else if (phase === "astray") {
    verdictKey = result.success ? "astrayKept" : "astrayLost";
    if (result.success) buttons.push(cardButton("acks-extras-nav-realise", formation.id, "fa-solid fa-eye", loc("nav.realise")));
  } else if (result.success) {
    verdictKey = "kept";
  } else {
    verdictKey = "lost";
    if (opened) {
      notes.push(loc("nav.opened"));
    } else {
      // Refused (the Judge is not viewing the party's scene, or no traced hex):
      // Begin is offered, and reads the record afresh when pressed.
      notes.push(loc(here ? "nav.notOpened" : "nav.noHex"));
      buttons.push(cardButton("acks-extras-nav-begin", formation.id, "fa-solid fa-compass-drafting", loc("nav.begin")));
      notes.push(loc("nav.judgeChooses"));
    }
  }

  // No `type` and no `rolls`: `type` is a document SUBTYPE, and a numeric one
  // fails creation without throwing. The throw's total is already in the text.
  verdict = loc(`nav.${verdictKey}`);
  // A failure on the failing edge already says so (nav.botched); only the succeeding edge is named here.
  const decided = result.botched ? null : naturalDecidedLine(result);
  const message = await ChatMessage.create({
    speaker: { alias: loc("nav.speaker") },
    whisper: gmIds(),
    content: `<div class="acks-extras-nav-card">`
      + `<h3>${loc("nav.title")}</h3><ul>${rows.join("")}</ul>`
      + (decided ? `<p class="hint">${decided}</p>` : "")
      + `<p class="acks-extras-nav-verdict">${verdict}</p>`
      + notes.map((note) => `<p class="hint">${note}</p>`).join("")
      + (buttons.length ? `<div class="acks-extras-nav-actions">${buttons.join("")}</div>` : "")
      + `</div>`,
  });
  await addSighting(formation, { kind: "travel", summary: "nav", secret: true, messageId: message?.id ?? null, data: { verdict: verdictKey } });

  return { result, entry, opened, refused };
}

/**
 * Bind the navigation card's buttons on render: Begin opens the episode at
 * the belief (`beginFromCard`) while no episode is open, and They realise
 * they are lost asks `confirmDiscovery` while one is astray. GM only, because
 * both write the episode. A press on a card whose moment has passed — an
 * episode opened since, or one no longer astray — does nothing.
 */
export function installNavigationCardActions() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root || !game.user?.isGM) return;
    const bind = (selector, run) => {
      for (const button of root.querySelectorAll(selector)) {
        button.addEventListener("click", (event) => {
          event.preventDefault();
          const formation = getFormation(button.dataset.formationId);
          if (!formation) return;
          Promise.resolve(run(formation))
            .then((done) => { if (done) button.disabled = true; })
            .catch((err) => console.error(`${MODULE_ID} | navigation card action failed`, err));
        });
      }
    };
    bind(".acks-extras-nav-begin", (formation) => beginFromCard(formation));
    bind(".acks-extras-nav-realise", (formation) => (travelOf(formation).lost.active ? confirmDiscovery(formation) : null));
  });
}

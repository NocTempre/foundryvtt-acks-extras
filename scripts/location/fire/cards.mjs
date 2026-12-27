// @ts-check
/* global game, Hooks */
/**
 * The buttons of the fire cards, on a Judge's seat, and what starts them: a
 * party that comes back to a city is asked about for each place of it that may
 * burn, and a rebuilding ends when its day comes.
 */
import { CITY_REACHED } from "../../formation/constants.mjs";
import { cityStampOf } from "../../formation/travel.mjs";
import { automated, automationOn } from "../../lib/automations.mjs";
import { bindCardButtons } from "../../lib/card-buttons.mjs";
import { ancestorUuids, parentUuidOf, placeIndex } from "../../lib/place.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, asksBoard } from "../../lib/throw-dialog.mjs";
import { docOf, numOrNull } from "../../lib/util.mjs";
import { onWorldTimeAdvanced } from "../../lib/world-time.mjs";
import { locationOfScene } from "../scene-link.mjs";
import { PRESS, askForThrow, meetFire, openRebuilt, putOut, spare, throwForFire } from "./acts.mjs";
import { actKey, choose, deedsOf, factionOf, tieDeed } from "./choices.mjs";
import { mayCatch } from "./logic.mjs";
import { lastFire, loc, places, storedFire, writeFire } from "./store.mjs";

/** @typedef {import("./fields.mjs").FirePlace} FirePlace */
/** @typedef {(name: string) => string | null} ValueOf */

/** @param {HTMLElement} button */
const placeOf = ({ dataset }) => /** @type {FirePlace | null} */ (/** @type {unknown} */ (docOf(dataset["place"] ?? "")));

/**
 * The throw when a party comes back; a right click opens its die and its figure first.
 * @param {FirePlace} place
 * @param {unknown} event
 * @param {string} [party] the party that came back
 */
export async function pressThrow(place, event, party = "") {
  const { roll, on } = storedFire(place);
  const said = asksBoard(event) || !roll || on === null ? await askBoard({
    title: loc("throwTitle"),
    content: [fieldHtml({ name: "roll", label: loc("die"), kind: "text", value: roll }), fieldHtml({ name: "on", label: loc("on"), value: on ?? "" })].join(""),
    read: (/** @type {ValueOf} */ valueOf) => ({ roll: (valueOf("roll") ?? "").trim(), on: numOrNull(valueOf("on")) }),
    save: (figures) => writeFire(place, figures).then(() => undefined),
  }) : {};
  if (said) await throwForFire(place, said, party);
}

/**
 * The fire is out; a right click opens how long the rebuilding takes first.
 * @param {FirePlace} place
 * @param {unknown} event
 */
export async function pressOut(place, event) {
  const { weeks } = storedFire(place);
  const said = asksBoard(event) ? await askBoard({
    title: loc("out"),
    content: fieldHtml({ name: "weeks", label: loc("weeks"), value: weeks ?? "" }),
    read: (/** @type {ValueOf} */ valueOf) => ({ weeks: numOrNull(valueOf("weeks")) }),
    save: (figures) => writeFire(place, figures).then(() => undefined),
  }) : { weeks };
  if (said) await putOut(place, said.weeks);
}

/**
 * A Judge's board of the deed a side's choice is worth. "Roll once" records it
 * for this choice; "Save changes" ties it, so the choice records it from now on.
 * @param {FirePlace} place
 * @param {{placeUuid: string, subject: string, stage: string, act: string}} ask
 */
export async function askDeed(place, ask) {
  const faction = factionOf(place);
  const deeds = faction ? deedsOf(faction) : [];
  if (!faction || !deeds.length) {
    notifyGuidance("info", loc("deedEmpty"));
    await choose({ ...ask, again: true });
    return;
  }
  const key = actKey(ask.stage, ask.act, lastFire(storedFire(place))?.row);
  const at = Math.max(0, deeds.findIndex(({ act }) => act === key));
  const edit = await askBoard({
    title: loc("deedTitle"),
    content: [
      fieldHtml({ name: "at", label: loc("deed"), kind: "select", value: at, options: deeds.map(({ text, value }, i) => ({ value: String(i), label: `${signed(value)}: ${text}` })) }),
      fieldHtml({ name: "value", label: loc("deedValue"), value: deeds[at]?.value ?? 0 }),
    ].join(""),
    read: (/** @type {ValueOf} */ valueOf) => ({ at: Number(valueOf("at")), value: Math.round(numOrNull(valueOf("value")) ?? 0) }),
    render: (_event, { element }) => {
      const [picked, value] = ["at", "value"].map((name) => /** @type {HTMLInputElement | null} */ (element.querySelector(`[name="${name}"]`)));
      picked?.addEventListener("change", () => {
        if (value) value.value = String(deeds[Number(picked.value)]?.value ?? 0);
      });
    },
    save: (said) => tieDeed(faction, key, said),
    once: { icon: "fa-solid fa-scale-balanced", label: loc("deedPick") },
  });
  if (edit) await choose({ ...ask, edit, again: true });
}

/** @param {HTMLElement} button */
function pressDeed(button) {
  const { subject = "", stage = "", act = "" } = button.dataset;
  const place = placeOf(button);
  return place ? askDeed(place, { placeUuid: place.uuid, subject, stage, act }) : undefined;
}

/** @param {(place: FirePlace, event: Event, party?: string) => unknown} press */
const onPlace = (press) => ({
  board: true,
  run: (/** @type {HTMLElement} */ button, /** @type {Event} */ event) => {
    const place = placeOf(button);
    return place ? press(place, event, button.dataset["party"]) : undefined;
  },
});

/**
 * The places of a city that may burn: those in its place, and those that stand in none.
 * @param {string | null} sceneId a map of the city
 * @returns {FirePlace[]}
 */
export function atRisk(sceneId) {
  const scene = game.scenes.get(cityStampOf(sceneId) ?? "");
  const city = /** @type {{uuid: string} | null} */ (scene ? locationOfScene(scene) : null)?.uuid;
  const index = placeIndex();
  return places().filter((place) => mayCatch(place.system.fire)
    && (!parentUuidOf(place) || place.uuid === city || (city !== undefined && ancestorUuids(place.uuid, index).includes(city))));
}

/**
 * Ask the Judges about each place of the city a party came back to.
 * The days on the way may have finished a rebuilding, which opens first.
 * @param {{sceneId: string | null, name: string}} arrival `name` is the party's
 */
async function askOnReturn({ sceneId, name }) {
  if (automationOn("automateFireRebuild")) await openRebuilt();
  for (const place of atRisk(sceneId)) askForThrow(place, name).catch(console.error);
}

/** Bind the cards, the arrivals and the clock. Called once. */
export function installFire() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    if (!game.user.isGM) return;
    bindCardButtons(html, { [`[data-action="${PRESS.throw}"]`]: onPlace(pressThrow), [`[data-action="${PRESS.out}"]`]: onPlace(pressOut), [`[data-action="${PRESS.meet}"]`]: onPlace(meetFire), [`[data-action="${PRESS.spare}"]`]: onPlace(spare), [`[data-action="${PRESS.deed}"]`]: { run: pressDeed } });
  });
  Hooks.on(/** @type {never} */ (CITY_REACHED), /** @type {never} */ (automated("automateFireThrow", (/** @type {{sceneId: string | null, name: string}} */ arrival) => {
    askOnReturn(arrival).catch(console.error);
  })));
  onWorldTimeAdvanced(automated("automateFireRebuild", () => {
    openRebuilt().catch(console.error);
  }));
}

/* global game, ui, foundry, fromUuidSync, Hooks, Actor, ChatMessage */
/**
 * Points of interest — the half that needs a scene.
 *
 * Static points are place tokens and belong to the location feature; what
 * lives here is what the CITY does with them: the marker an incident leaves
 * behind, its expiry on the world clock, its promotion into a place, and the
 * hop from the party's spot to a point of interest priced by the imported
 * district-travel figures instead of by the drag. The decisions are
 * [poi-logic.mjs](./poi-logic.mjs)'s; this file finds the scene, writes the
 * documents and talks to the Judge.
 *
 * The location feature is reached through its api, not imported: an import in
 * this direction would close a cycle with `location/here.mjs`, which reads this
 * feature's `partyPoint`.
 */
import { MODULE_ID } from "./constants.mjs";
import { turnSeconds } from "../lib/time-unit.mjs";
import { elementOf, escape as esc, makeLoc, gmIds, isPrimaryGM } from "../lib/util.mjs";
import { getDoc, hasDoc } from "../lib/tables.mjs";
import { tokenCentre, tokenCorner } from "../lib/token-centre.mjs";
import { getFormation, patchFormation } from "./formation-model.mjs";
import { partyPoint } from "./zones.mjs";
import { regionRings } from "../lib/regions.mjs";
import { districtAt, findDistrict } from "./district-find.mjs";
import { SETTLEMENT_DOC, SETTLEMENT_PACES, settlementOf } from "./settlement.mjs";
import { travelOf } from "./travel.mjs";
import { addSighting } from "./sightings.mjs";
import { ENCOUNTER_OUTCOMES } from "./encounters.mjs";
import { joinTolerance } from "../battlemap/roads.mjs";
import { LOCATION_TYPE } from "../location/constants.mjs";
import { isDeployed } from "../lib/place.mjs";
import {
  HIDDEN_PLACE_FLAG, OPENED_PLACE_OWNERSHIP, districtRelation, expiredNoteIds, noteLabel, poiTravelTurns, promotedPlaceData,
  revealOutcome, ringsTouch, terrainMarkData, transientNoteData, transientOf,
} from "./poi-logic.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** World setting: how many city turns an incident marker outlives its turn. 0 drops none. */
export const SETTING_TRANSIENT_TURNS = "transientIncidentTurns";

/**
 * The token-update option marking a move THIS feature made; the movement hook
 * skips it, as the hop was priced before the token moved.
 */
export const TRAVEL_OPTION = `${MODULE_ID}.poiTravel`;

/** Core's own glyphs: the hazard for a marker, the house for a place made from one. */
const INCIDENT_ICON = "icons/svg/hazard.svg";
const PLACE_ICON = "icons/svg/house.svg";
/** The glyph a terrain encounter's persistent marker wears. */
const WILDS_ICON = "icons/svg/mountain.svg";

const worldNow = () => Math.floor(Number(game.time?.worldTime) || 0);

/** The location feature's api, read late — see the file header. */
const locationApi = () => globalThis.acksExtras?.location ?? null;

/* -------------------------------------------- */
/*  Transient markers                           */
/* -------------------------------------------- */

/**
 * Drop a Judge-only marker where the party stands, for an incident the street
 * just produced. Silent when the setting is off, when the incident has no
 * text, or when the party has no token to stand anywhere.
 * @returns {Promise<NoteDocument|null>}
 */
export async function dropIncidentNote(formation, { text, source = "city", table = "" } = {}, { regionUuid = null } = {}) {
  const turns = Math.floor(Number(game.settings.get(MODULE_ID, SETTING_TRANSIENT_TURNS)) || 0);
  if (turns <= 0 || !text) return null;
  const at = partyPoint(formation);
  if (!at) return null;
  const data = transientNoteData({
    x: at.point.x, y: at.point.y, text, now: worldNow(), turns, turnSeconds: turnSeconds(), icon: INCIDENT_ICON,
    source, table, formationId: formation.id, regionUuid,
  });
  const [note] = await at.scene.createEmbeddedDocuments("Note", [data]);
  return note ?? null;
}

/**
 * Every transient marker in the world whose time is up, removed. Registered on
 * the world-clock watcher, so it runs on the one GM client that owns the
 * calendar; idempotent, because a marker deleted once is not there twice.
 * @returns {Promise<number>} how many were removed
 */
export async function expireTransientNotes(now = worldNow()) {
  let removed = 0;
  for (const scene of game.scenes ?? []) {
    const ids = expiredNoteIds([...(scene.notes ?? [])], now);
    if (!ids.length) continue;
    await scene.deleteEmbeddedDocuments("Note", ids);
    removed += ids.length;
  }
  return removed;
}

/**
 * Leave a persistent Judge-only marker at the party's true point for a terrain
 * encounter the chain just produced: `outcome` is the territory outcome key,
 * `name` the first result drawn and `table` the list it came from. Nothing
 * expires it. Resolves the Note, or null for a non-GM client and for a party
 * with no token on a scene to stand anywhere.
 * @returns {Promise<NoteDocument|null>}
 */
export async function markTerrainEncounter(formation, { outcome, name = "", table = "" } = {}) {
  if (!game.user?.isGM) return null;
  const at = partyPoint(formation);
  if (!at) return null;
  const data = terrainMarkData({
    x: at.point.x, y: at.point.y, outcome,
    outcomeLabel: game.i18n.localize(ENCOUNTER_OUTCOMES[outcome]?.label ?? ""),
    name, table, formationId: formation.id, now: worldNow(), icon: WILDS_ICON,
  });
  const [note] = await at.scene.createEmbeddedDocuments("Note", [data]);
  return note ?? null;
}

/** The transient markers on a scene. */
export const transientNotesOn = (scene) => [...(scene?.notes ?? [])].filter((n) => transientOf(n));

/**
 * Turn a marker into a place: a location actor filed under the place of the
 * quarter the marker stands in now (else the quarter stamped when it was
 * dropped, while the marker still stands in it; else the scene's place, else
 * nothing), its token where the marker
 * stood, and the marker gone. The marker's own text becomes the place's notes.
 * The filing is read once, here, and never again: it is the place's parent, not
 * its position.
 * @returns {Promise<Actor|null>}
 */
export async function promoteIncident(note, { name = "" } = {}) {
  const t = transientOf(note);
  const scene = note?.parent;
  if (!t || !scene || !game.user.isGM) return null;
  const scenes = locationApi()?.scenes;
  // A Note names its Levels as a set; one Level is a Level to ask, several are none.
  const levels = [...(note.levels ?? [])];
  const under = districtAt(scene, { x: note.x, y: note.y }, note.elevation ?? 0, levels.length === 1 ? levels[0] : undefined);
  const point = { x: note.x, y: note.y, elevation: note.elevation ?? 0 };
  const stamped = t.regionUuid ? fromUuidSync(t.regionUuid) : null;
  // The stamp answers only while the marker still stands in it: a quarter the
  // marker has left is not where it is, whether or not its new ground has a place.
  const stampHolds = !under && stamped?.parent === scene && stamped.testPoint?.(point);
  const placeOf = (region) => (region ? scenes?.locationOfRegion?.(region) : null) ?? null;
  const parent = (under ? placeOf(under.region) : stampHolds ? placeOf(stamped) : null) ?? scenes?.locationOfScene?.(scene) ?? null;
  const actor = await placeTokenAt({
    scene, x: note.x, y: note.y,
    name: name || noteLabel(t.text) || loc("settlement.poi.promotedDefault"),
    text: t.text,
    parentUuid: parent?.uuid ?? "",
  });
  if (!actor) return null;
  await note.delete();
  return actor;
}

/**
 * Make a place at a point: a location actor named and noted from the given
 * words under `parentUuid`, and its token on `scene` centred on (`x`, `y`),
 * hidden from players when `hidden`. A place behind a hidden token is made
 * closed to players (`promotedPlaceData`) and opens when its token is shown
 * (`installHiddenPlaceReveal`). A token's own x/y is its top-left corner, so
 * the corner comes from the centre through `tokenCorner`, which reads the
 * token's own footprint on the scene's grid (a hex cell or a large token
 * included).
 * @returns {Promise<Actor|null>} the actor, or null when it could not be made
 */
export async function placeTokenAt({ scene, x, y, name = "", text = "", parentUuid = "", hidden = false } = {}) {
  const actor = await Actor.create(promotedPlaceData({ name, text, parentUuid, img: PLACE_ICON, hidden: !!hidden }));
  if (!actor) return null;
  const tokenDoc = await actor.getTokenDocument({ hidden: !!hidden }, { parent: scene });
  const data = tokenDoc.toObject();
  Object.assign(data, tokenCorner({ x, y }, tokenDoc, scene));
  await scene.createEmbeddedDocuments("Token", [data]);
  return actor;
}

/**
 * Open a place when its hidden token is shown. A place made behind a hidden
 * token is closed to players and flagged; the Judge showing the token is the
 * reveal, and the place then takes the default every other hand-made place
 * has. One way: hiding the token again closes nothing. A place whose
 * ownership a hand has changed since keeps it and only loses the flag
 * (`revealOutcome`). The base actor is read, since a place's token is
 * unlinked by default and the flag is the actor's. Runs on the one GM client
 * that leads, so the write happens once.
 */
export function installHiddenPlaceReveal() {
  Hooks.on("updateToken", (tokenDoc, changes) => {
    if (changes?.hidden !== false || !isPrimaryGM()) return;
    const actor = game.actors?.get(tokenDoc?.actorId);
    if (actor?.type !== LOCATION_TYPE) return;
    const outcome = revealOutcome({
      shown: true,
      stamped: !!actor.getFlag(MODULE_ID, HIDDEN_PLACE_FLAG),
      ownership: actor._source?.ownership ?? actor.ownership,
      isGM: (userId) => !!game.users?.get(userId)?.isGM,
    });
    if (!outcome) return;
    (async () => {
      if (outcome === "open") await actor.update({ ownership: { ...OPENED_PLACE_OWNERSHIP } });
      await actor.unsetFlag(MODULE_ID, HIDDEN_PLACE_FLAG);
    })().catch((err) => console.error(`${MODULE_ID} | could not open the place ${actor.uuid} on its token's reveal`, err));
  });
}

/**
 * Bind the incident card's one button on render; chat content is markup, so
 * the handler attaches to the element core builds from it.
 */
export function installIncidentCardActions() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root || !game.user?.isGM) return;
    for (const button of root.querySelectorAll(".acks-extras-poi-promote")) {
      button.addEventListener("click", (event) => {
        event.preventDefault();
        promoteFromCard(button).catch((err) => console.error(`${MODULE_ID} | promote incident failed`, err));
      });
    }
  });
}

async function promoteFromCard(button) {
  const note = fromUuidSync(button.dataset.noteUuid ?? "");
  const t = transientOf(note);
  if (!t) return void ui.notifications.warn(loc("settlement.poi.markerGone"));
  const name = await askName(noteLabel(t.text));
  if (name == null) return;
  const actor = await promoteIncident(note, { name });
  if (!actor) return;
  button.disabled = true;
  ui.notifications.info(loc("settlement.poi.promoted", { name: actor.name }));
  actor.sheet?.render(true);
}

async function askName(initial) {
  const name = await foundry.applications.api.DialogV2.prompt({
    window: { title: loc("settlement.poi.promoteTitle") },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    content: `<div class="form-group"><label>${esc(loc("settlement.poi.promoteName"))}
      <input type="text" name="name" value="${esc(initial)}"></label></div>`,
    ok: { callback: (_event, button) => button.form.elements.name.value.trim() },
  }).catch(() => null);
  return name ?? null;
}

/* -------------------------------------------- */
/*  Going to a point of interest                */
/* -------------------------------------------- */

/** The place tokens on the party's map: what a hop can be made to. */
export function poiTargets(formation) {
  const at = partyPoint(formation);
  if (!at) return [];
  return (locationApi()?.here?.placesOnScene?.(at.scene) ?? []).filter((t) => t.id !== at.token.id);
}

/** Do two regions meet along a boundary, at the scene's own join tolerance? */
export const regionsTouch = (a, b, scene) => ringsTouch(regionRings(a), regionRings(b),joinTolerance(scene));

/**
 * Walk the party to a point of interest for the imported price. The clock is
 * spent FIRST, through the ordinary tick, and only then is the token moved
 * with `TRAVEL_OPTION`; the clock's baseline moves with the token. See
 * docs/formation/DECISIONS.md, "A hop to a point of interest is priced by
 * quarter (2026-09-16)".
 *
 * @param {string} formationId
 * @param {string} tokenId
 * @param {object} [opts]
 * @param {boolean} [opts.spend] spend the hop's turns on the clock; false
 *   moves the party for turns its caller has already spent
 * @returns {Promise<{moved: boolean, reason?: string, relation?: string,
 *   turns?: number, place?: string}>} `reason` names what refused: no such
 *   target, an unpriced relation, or a missing figure.
 */
export async function travelToPlace(formationId, tokenId, { spend = true } = {}) {
  const formation = getFormation(formationId);
  const at = formation ? partyPoint(formation) : null;
  const target = at?.scene.tokens.get(tokenId) ?? null;
  // A place's own marker: a location's, or a vehicle deployed as a place.
  const isPlaceMarker = target?.actor?.type === LOCATION_TYPE || isDeployed(target?.actor);
  if (!at || !target || !isPlaceMarker) return { moved: false, reason: "noTarget" };

  const to = tokenCentre(target, at.scene);
  // The party's end is the quarter its token stands in by core's footprint,
  // the one the party sheet names; the place's end is the point its marker is.
  const from = findDistrict(formation);
  const targetLevel = (target._source ?? target).level;
  const dest = districtAt(at.scene, to, target.elevation ?? 0, typeof targetLevel === "string" ? targetLevel : undefined);
  const relation = districtRelation(from?.region ?? null, dest?.region ?? null, {
    touch: (a, b) => regionsTouch(a, b, at.scene),
  });
  const board = settlementOf(travelOf(formation));
  const pace = SETTLEMENT_PACES[board.pace] ? board.pace : "meandering";
  const figures = hasDoc(SETTLEMENT_DOC) ? (getDoc(SETTLEMENT_DOC)?.tables?.districtTravel ?? null) : null;
  const cost = poiTravelTurns(figures, relation, pace);
  if (cost.turns == null) return { moved: false, reason: cost.missing, relation };

  // Loaded late: a static edge would close a cycle through the turn engine and the city tick.
  const { advanceTurns, storedPosition } = await import("./turn-engine.mjs");
  if (spend && cost.turns > 0) await advanceTurns(formation, cost.turns, { reason: "action" });
  // Re-read after the tick: it wrote the record, and may have resized the token.
  const after = getFormation(formationId);
  const party = after ? partyPoint(after)?.token : null;
  if (!party) return { moved: false, reason: "noTarget", relation };
  // Whole pixels: the baseline must be the integer position the token holds.
  const topLeft = tokenCorner(to, party, at.scene);
  await party.update({ x: Math.round(topLeft.x), y: Math.round(topLeft.y) }, { animate: false, [TRAVEL_OPTION]: true });
  // The stored corner: core drops a write that changes nothing, so a party
  // already standing on the place keeps drawing the move that brought it.
  const corner = storedPosition(party);
  await patchFormation(formationId, (rec) => {
    rec.clock = { ...(rec.clock ?? {}), lastPosition: corner };
  });
  return { moved: true, turns: cost.turns, relation, place: target.name };
}

/**
 * Ask which point of interest on the party's map to walk to, and answer the
 * token's id, or null when none was picked. Warns and answers null when the map
 * holds none. `shownOnly` leaves out a token the Judge has hidden, which a seat
 * other than the Judge's is not offered.
 * @param {object} formation
 * @param {{shownOnly?: boolean}} [options]
 * @returns {Promise<string|null>}
 */
export async function pickPoiTarget(formation, { shownOnly = false } = {}) {
  const targets = (formation ? poiTargets(formation) : []).filter((t) => !(shownOnly && t.hidden));
  if (!targets.length) {
    ui.notifications.warn(loc("settlement.poi.noTargets"));
    return null;
  }
  const options = targets.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join("");
  const tokenId = await foundry.applications.api.DialogV2.prompt({
    window: { title: loc("settlement.poi.travelTitle") },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    content: `<div class="form-group"><label>${esc(loc("settlement.poi.travelPick"))}
      <select name="tokenId">${options}</select></label>
      <p class="hint">${esc(loc("settlement.poi.travelHint"))}</p></div>`,
    ok: { callback: (_event, button) => button.form.elements.tokenId.value },
  }).catch(() => null);
  return tokenId || null;
}

/**
 * The Judge picks a point of interest on the party's map; the hop is made and
 * reported — a public line for a walk that happened, a warning for one
 * that was refused; one that could not be priced for want of an imported
 * figure reports nothing.
 */
export async function pickAndTravel(formationId) {
  const tokenId = await pickPoiTarget(getFormation(formationId));
  if (!tokenId) return null;
  const result = await travelToPlace(formationId, tokenId);
  const refused = hopRefusal(result);
  if (refused === "quiet") return result;
  if (refused) ui.notifications.warn(loc(`settlement.poi.refused.${refused}`));
  else await announceHop(result, getFormation(formationId), tokenId);
  return result;
}

/**
 * Why a hop was refused, as the code the party press answers with: `"noTarget"`
 * for a place no longer on the map, `"far"` or `"outside"` for a walk between
 * quarters that cannot be priced, `"quiet"` for a walk that could not be priced
 * for want of an imported figure (nothing is said), and null for a walk that
 * was made.
 * @param {{moved: boolean, reason?: string, relation?: string}} result what `travelToPlace` answered
 * @returns {"noTarget"|"far"|"outside"|"quiet"|null}
 */
export function hopRefusal(result) {
  if (result?.moved) return null;
  if (result?.reason === "table" || result?.reason === "pace") return "quiet";
  if (result?.reason === "noTarget") return "noTarget";
  return result?.relation === "far" || result?.relation === "outside" ? result.relation : "noTarget";
}

/**
 * Tell the table the line for a hop that was made, and keep it in the feed; the
 * place's name is escaped, since it is a world name. A hop to a place the Judge
 * has hidden (`tokenId`'s token on the party's scene) is whispered to the
 * Judges and kept as a Judge-only entry, so its name reaches no player.
 */
export async function announceHop(result, formation, tokenId = null) {
  const hidden = !!(tokenId && formation && partyPoint(formation)?.scene.tokens.get(tokenId)?.hidden);
  const line = loc(result.turns > 0 ? "settlement.poi.arrived" : "settlement.poi.arrivedFree", {
    place: esc(result.place), turns: result.turns, relation: loc(`settlement.poi.relation.${result.relation}`),
  });
  const message = await ChatMessage.create({
    speaker: { alias: loc("settlement.card.speaker") },
    whisper: hidden ? gmIds() : [],
    content: `<div class="acks-extras-settlement-card"><ul><li>${line}</li></ul></div>`,
  });
  if (formation) {
    await addSighting(formation, {
      kind: "travel",
      summary: "hop",
      secret: hidden,
      data: { place: result.place, turns: result.turns, relation: result.relation },
      messageId: message?.id ?? null,
    });
  }
}

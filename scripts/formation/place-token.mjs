// @ts-check
/**
 * Puts a place's token, or the passing note of an incident, on the scene.
 */
import { MODULE_ID } from "./constants.mjs";
import { turnSeconds } from "../lib/time-unit.mjs";
import { tokenCorner } from "../lib/token-centre.mjs";
import { partyPoint } from "./zones.mjs";
import { promotedPlaceData, transientNoteData } from "./poi-logic.mjs";

const worldNow = () => Math.floor(Number(game.time?.worldTime) || 0);

/** World setting: how many city turns an incident marker outlives its turn. 0 drops none. */
export const SETTING_TRANSIENT_TURNS = "transientIncidentTurns";

/** Core's own glyphs: the hazard for a marker, the house for a place made from one. */
const INCIDENT_ICON = "icons/svg/hazard.svg";

const PLACE_ICON = "icons/svg/house.svg";

/**
 * Drop a Judge-only marker where the party stands, for an incident the street
 * just produced. Silent when the setting is off, when the incident has no
 * text, or when the party has no token to stand anywhere.
 * @param {*} formation
 * @returns {Promise<NoteDocument|null>}
 */
export async function dropIncidentNote(formation, /** @type {*} */ { text, source = "city", table = "" } = {}, { regionUuid = null } = {}) {
  const turns = Math.floor(Number(game.settings.get(/** @type {*} */ (MODULE_ID), /** @type {*} */ (SETTING_TRANSIENT_TURNS))) || 0);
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
export async function placeTokenAt(/** @type {*} */ { scene, x, y, name = "", text = "", parentUuid = "", hidden = false } = {}) {
  /** @type {*} */
  const actor = await Actor.create(/** @type {*} */ (promotedPlaceData({ name, text, parentUuid, img: PLACE_ICON, hidden: Boolean(hidden) })));
  if (!actor) return null;
  const tokenDoc = await actor.getTokenDocument({ hidden: Boolean(hidden) }, { parent: scene });
  const data = tokenDoc.toObject();
  Object.assign(data, tokenCorner({ x, y }, tokenDoc, scene));
  await scene.createEmbeddedDocuments("Token", [data]);
  return /** @type {*} */ (actor);
}

// @ts-check
/**
 * The party's sightings as its actor holds them: listed, added and closed.
 * `sightings.mjs` shows and reveals them.
 */
import { MODULE_ID } from "./constants.mjs";
import { getFormation, getPartyActor } from "./formation-model.mjs";
import { travelOf } from "./travel-state.mjs";

const isGM = () => Boolean(game.user?.isGM);

/** The party actor flag holding the feed. */
export const SIGHTINGS_FLAG = "sightings";

/** The chip groups an entry falls in, in the order the tab lists them. */
export const SIGHTING_KINDS = Object.freeze(["encounter", "search", "forage", "weather", "travel"]);

export const flagPath = (/** @type {*[]} */ ...keys) => ["flags", MODULE_ID, SIGHTINGS_FLAG, ...keys].join(".");

/**
 * Every entry the party's feed holds, as copies, in no order; empty with no party actor.
 * @param {*} formation
 */
export function sightingsOf(formation) {
  const raw = getPartyActor(formation ?? {})?.getFlag?.(MODULE_ID, SIGHTINGS_FLAG);
  if (!raw || typeof raw !== "object") return [];
  return Object.values(raw).filter((e) => e && typeof e === "object" && e.id).map((e) => foundry.utils.deepClone(e));
}

/** A stamp later than every one the feed holds, so two entries in one tick keep their order. */
const nextStamp = (/** @type {*} */ entries) => Math.max(Date.now(), ...entries.map((/** @type {*} */ e) => Number(e.at) || 0).map((/** @type {*} */ n) => n + 1));

/**
 * Write one entry. `kind` is a `SIGHTING_KINDS` member, `summary` the line's
 * key, `data` its figures (plain values only). `day` is the day the result
 * belongs to where that is not the open day (the night that closed it);
 * `messageId` the chat card that carries the result, null for a feed-only
 * entry. The hex is the party's believed one, read from the record as it stands
 * now.
 * @param {*} formation
 * @param {{kind: string, summary: string, data?: object, messageId?: string|null, secret?: boolean, day?: number|null}} entry
 * @returns {Promise<object|null>} the entry written, or null where nothing was
 */
export async function addSighting(formation, { kind, summary, data = {}, messageId = null, secret = false, day = null } = /** @type {*} */ ({})) {
  if (!isGM() || !SIGHTING_KINDS.includes(kind) || !summary) return null;
  try {
    const actor = getPartyActor(formation ?? {});
    if (!actor) return null;
    const t = travelOf(getFormation(formation.id) ?? formation);
    const entry = {
      id: foundry.utils.randomID(),
      kind,
      at: nextStamp(sightingsOf(formation)),
      day: Number.isFinite(Number(day)) && day !== null ? Number(day) : (Number(t.dayCount) || 0) + 1,
      hex: t.hex?.label || null,
      summary,
      data: foundry.utils.deepClone(data),
      messageId: messageId || null,
      secret: Boolean(secret),
      revealed: false,
    };
    await actor.update({ [flagPath(entry.id)]: entry });
    return entry;
  } catch (error) {
    console.error(`${MODULE_ID} | a sighting could not be written; the card stands`, error);
    return null;
  }
}

/**
 * Merge a change into one entry; null where the entry is gone.
 * @param {*} formation
 * @param {*} id
 * @param {*} change
 */
export async function patchSighting(formation, id, change) {
  const actor = getPartyActor(formation ?? {});
  if (!actor || sightingsOf(formation).every((e) => !(e.id === id))) return null;
  await actor.update(Object.fromEntries(Object.entries(change).map(([key, value]) => [flagPath(id, key), value])));
  return true;
}

/**
 * The Judge-only survey entry a count answers, told or not: the one `id`
 * names, else the one whose chat card is `messageId`, else the newest open
 * entry that held `told`. Null where none is stored (the feed was cleared); a
 * card whose entry is gone never borrows another survey's.
 * @param {object} formation
 * @param {{id?: string|null, messageId?: string|null, told?: number|string|null}} [by]
 * @returns {object|null}
 */
export function surveySightingFor(formation, { id = null, messageId = null, told = null } = {}) {
  const surveys = sightingsOf(formation).filter((e) => e.secret && e.summary === "survey");
  if (id) return surveys.find((e) => e.id === id) ?? null;
  if (messageId) return surveys.find((e) => e.messageId === messageId) ?? null;
  return surveys.filter((e) => !e.revealed && Number(e.data?.told) === Number(told)).sort((a, b) => b.at - a.at)[0] ?? null;
}

/**
 * `tellParty`'s half: the survey entry the Judge's count answers is revealed.
 * @param {*} formation
 * @param {*} entry
 */
export async function closeSurveySighting(formation, entry) {
  return entry && !entry.revealed ? patchSighting(formation, entry.id, { revealed: true }) : null;
}

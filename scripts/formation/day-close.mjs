/* global game, foundry, ui */
/**
 * Calling a travel day done. The tracker raises the question when the day's
 * hours have reached its budget, or the party marched on after dusk; the Judge
 * answers it. See docs/formation/DECISIONS.md, "The day's end is raised by
 * movement and answered by the Judge".
 */
import { travelOf, underRoof, storedTravelOf, endDay, setDayKind, dayIsSpent } from "./travel.mjs";
import { travelReadout } from "./formation-view.mjs";
import { getFormation, partySpeed, patchFormation } from "./formation-model.mjs";
import { rollDayEncounters } from "./encounter-card.mjs";
import { runRestNight } from "./rest.mjs";
import { restTheWinded } from "./running.mjs";
import { sailDay } from "./sea-day.mjs";
import { formationSets } from "./rules.mjs";
import { afterTheDay } from "./day-turn.mjs";
import { campRefusal, campStands, makeCamp } from "./camp.mjs";
import { MODULE_ID } from "./constants.mjs";
import { makeLoc, tenths } from "../lib/util.mjs";
import { isNightNow } from "../lib/world-time.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc("ACKS-FORMATION");

/**
 * What the day is logged and rested on, read once a vessel's own day is sailed.
 * @param {unknown} begun
 * @param {import("./sea-day.mjs").DayWord} word
 * @returns {Promise<{formation: {id: string}, sailed: Awaited<ReturnType<typeof sailDay>>}>}
 */
async function daySpent(begun, { edits, sea }) {
  const party = /** @type {{id: string, name: string}} */ (begun);
  const sailed = await sailDay(party, { said: sea, edits });
  /** @type {unknown} */
  const record = sailed ? getFormation(party.id) : party;
  return { formation: /** @type {{id: string}} */ (record), sailed };
}

/** @typedef {{day: number, told?: string[], provisions?: {stores?: import("./sea-stores-card.mjs").Stores}}} Closed The day `endDay` logged. */
/** @typedef {{mode: string, day: {miles: number, hexesEntered: number, kind: string}, weather: object, ground: string, camp: {heads: object}}} Closing What closing a day reads of `travelOf`. */

/**
 * Close the day: log what the panel was showing, then throw for whatever the
 * day's activities drew. The one closer — the button and the tracker's own
 * offer both go through it. `edits` is what a hand changed on the night's
 * board (`askNight`), and `sea` what the Judge said of a day at sea
 * (`askEndDay`). A day aboard is sailed first, so its wind and its miles are
 * the ones logged, and it tires nobody. Days of one party close one after another.
 * @param {unknown} begun
 * @param {Partial<import("./sea-day.mjs").DayWord> & {clock?: boolean}} [said] `clock` false leaves the world's clock where it is
 */
export function closeDay(begun, said = {}) {
  const { id } = /** @type {{id: string}} */ (begun);
  return afterTheDay(id, () => closeInTurn(getFormation(id) ?? begun, said));
}

/**
 * The day's close, on the party's turn.
 * @param {unknown} begun
 * @param {Partial<import("./sea-day.mjs").DayWord> & {clock?: boolean}} said
 */
async function closeInTurn(begun, { edits = {}, sea = {}, clock = true }) {
  const { formation, sailed } = await daySpent(begun, { edits, sea });
  // The night is the closing day's: its sky, kind and each head's answers are
  // captured before the end of the day advances them (and ends the night's
  // going without sleep).
  /** @type {unknown} */
  const now = underRoof(travelOf(formation));
  const t0 = /** @type {Closing} */ (now);
  const day = t0.day;
  const entry = /** @type {Closed | null} */ (/** @type {unknown} */ (await endDay(formation.id, {
    miles: Math.round((sailed?.miles ?? day.miles) * 100) / 100,
    hexes: day.hexesEntered,
    edits,
    clock,
    rations: { food: sea.food, water: sea.water },
  })));
  await sailed?.tell(entry?.provisions?.stores ?? null);
  if (entry) await rollDayEncounters(getFormation(formation.id), entry);
  if (entry && t0.mode === "delve") await restUnderground(formation.id);
  if (entry) {
    try {
      await runRestNight(getFormation(formation.id), {
        weather: t0.weather,
        ground: t0.ground,
        day: { kind: day.kind, strenuous: !sailed },
        heads: t0.camp.heads,
        dayNo: entry.day,
        edits,
        lines: entry.told ?? [],
      });
    } catch (error) {
      console.error(`${MODULE_ID} | the night's rest failed; the day still ends`, error);
    }
  }
  return entry;
}

/**
 * A night underground ends the rest a delve's turns ran up, as a rested turn does.
 * @param {string} formationId
 * @returns {Promise<void>}
 */
async function restUnderground(formationId) {
  await restTheWinded(getFormation(formationId));
  await patchFormation(formationId, (/** @type {{clock: object}} */ record) => {
    record.clock = { ...record.clock, turnsSinceRest: 0, winded: false };
  });
}

/** Remember that the question has been put, so a drag does not put it again. */
function markOffered(formationId) {
  return patchFormation(formationId, (record) => {
    const t = storedTravelOf(record);
    record.travel = { ...t, day: { ...t.day, offered: true } };
  });
}

/**
 * Ask, once, whether a spent day is over. The offered flag is written before
 * the dialog is awaited, so a multi-hex drag cannot stack one prompt per
 * crossing.
 *
 * A day that closed while the question stood open (another seat pressed End
 * day) is already answered: the answer is not applied, and the question is
 * not put again.
 *
 * @returns {Promise<"ended"|"pushed"|"barred"|"camped"|"later"|"answered"|null>} null when
 *   nothing was asked; "barred" when the push was refused and the day stands as
 *   it was; "camped" when the party made camp and the day stays open;
 *   "answered" when the day moved while the dialog was open.
 *
 * A party token's move raises it after the move's own entry has ended. It
 * enters the party's rules set only for a Judge's seat whose party is
 * journeying with the day not yet offered, which reads no table; a seat whose
 * tables did not load asks nothing.
 */
export async function offerDayEnd(formationId) {
  const formation = getFormation(formationId);
  if (!formation || !game.user?.isGM) return null;
  const t = travelOf(formation);
  if (t.mode !== "journey" || t.day.offered) return null;
  return offerWithTables(formationId);
}

/** The offer, run with the party's tables in hand. */
const offerWithTables = formationSets.party.command(async (formationId) => {
  const formation = getFormation(formationId);
  if (!formation || !game.user?.isGM) return null;
  const t = travelOf(formation);
  if (t.mode !== "journey" || t.day.offered) return null;

  // A camp day's budget is its travel slots alone, so with none it is never
  // spent by hours and only a step after dusk asks.
  const readout = travelReadout(formation, partySpeed(formation, { dark: false }));
  const { budget } = readout;
  const dark = isNightNow(t.hour);
  if (!dayIsSpent(t.day, budget, { dark })) return null;

  const canCamp = !campStands(formation) && !campRefusal(formation, game.user);
  await markOffered(formationId);
  const dayBefore = Number(t.dayCount) || 0;

  const answer = await foundry.applications.api.DialogV2.wait({
    window: { title: loc("travel.dayEnd.title") },
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    // A pace whose hours are not imported carries no budget to name.
    content: `<p>${budget.hours == null
      ? loc("travel.dayEnd.bodyUnpriced", { miles: tenths(Number(t.day.miles) || 0), hours: tenths(Number(t.day.hours) || 0) })
      : loc("travel.dayEnd.body", {
          miles: tenths(Number(t.day.miles) || 0), hours: tenths(Number(t.day.hours) || 0), budget: tenths(budget.hours),
        })}${dark ? ` ${loc("travel.dayEnd.dark")}` : ""}</p>`,
    buttons: [
      { action: "end", label: loc("travel.dayEnd.end"), default: true },
      { action: "push", label: loc("travel.dayEnd.push") },
      // Make camp leaves the day open: End day is the night, pressed when the Judge calls it.
      ...(canCamp ? [{ action: "camp", label: loc("campNight.make") }] : []),
      { action: "later", label: loc("travel.dayEnd.later") },
    ],
  });

  // The party is on the road either way; only the answer differs.
  const fresh = getFormation(formationId);
  if (!fresh) return null;
  if ((Number(travelOf(fresh).dayCount) || 0) !== dayBefore) return "answered";
  if (answer === "end") {
    await closeDay(fresh);
    return "ended";
  }
  if (answer === "push") {
    // A forced march is the day-kind, not a modifier; `setDayKind` prices it
    // and refuses it for a party with a barred marcher. The Judge overrides
    // from the sheet's day-kind control, not from this question.
    if ((await setDayKind(formationId, "forced")) === false) return "barred";
    return "pushed";
  }
  if (answer === "camp") {
    const refused = campRefusal(fresh, game.user);
    if (refused) notifyGuidance("warn", game.i18n.localize(`ACKS-FORMATION.campNight.refused.${refused}`));
    else if (!campStands(fresh)) await makeCamp(formationId);
    return "camped";
  }
  return "later";
}, { refuse: () => null });

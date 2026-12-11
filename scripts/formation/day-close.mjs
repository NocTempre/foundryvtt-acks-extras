/* global game, foundry, ui */
/**
 * Calling a travel day done. The tracker raises the question when the day's
 * hours have reached its budget, or the party marched on after dusk; the Judge
 * answers it. See docs/formation/DECISIONS.md, "The day's end is raised by
 * movement and answered by the Judge".
 */
import { travelOf, storedTravelOf, endDay, setDayKind, dayBudget, dayIsSpent } from "./travel.mjs";
import { travelReadout } from "./formation-view.mjs";
import { getFormation, partySpeed, patchFormation } from "./formation-model.mjs";
import { rollDayEncounters } from "./encounter-card.mjs";
import { runRestNight } from "./rest.mjs";
import { formationSets } from "./rules.mjs";
import { campRefusal, campStands, makeCamp } from "./camp.mjs";
import { MODULE_ID } from "./constants.mjs";
import { makeLoc, tenths } from "../lib/util.mjs";
import { isNightNow } from "../lib/world-time.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

const loc = makeLoc("ACKS-FORMATION");

/**
 * Close the day: log what the panel was showing, then throw for whatever the
 * day's activities drew. The one closer — the button and the tracker's own
 * offer both go through it.
 */
export async function closeDay(formation) {
  // The night is the closing day's: its sky, kind and each head's answers are
  // captured before the end of the day advances them (and ends the night's
  // going without sleep).
  const t0 = travelOf(formation);
  const day = t0.day;
  const entry = await endDay(formation.id, {
    miles: Math.round(day.miles * 100) / 100,
    hexes: day.hexesEntered,
  });
  if (entry) await rollDayEncounters(getFormation(formation.id), entry);
  if (entry) {
    try {
      await runRestNight(getFormation(formation.id), {
        weather: t0.weather,
        ground: t0.ground,
        day: { kind: day.kind },
        heads: t0.camp.heads,
        dayNo: entry.day,
      });
    } catch (err) {
      console.error(`${MODULE_ID} | the night's rest failed; the day still ends`, err);
    }
  }
  return entry;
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
const offerWithTables = formationSets.party.command(async function offerWithTables(formationId) {
  const formation = getFormation(formationId);
  if (!formation || !game.user?.isGM) return null;
  const t = travelOf(formation);
  if (t.mode !== "journey" || t.day.offered) return null;

  // A camp day's budget is its travel slots alone, so with none it is never
  // spent by hours and only a step after dusk asks.
  const readout = travelReadout(formation, partySpeed(formation, { dark: false }));
  const budget = dayBudget(t, readout.milesPerHour ?? null);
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

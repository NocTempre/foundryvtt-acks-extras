/* global game, ChatMessage, console */
/**
 * The birthday clock: as the world clock moves forward past a character's
 * birthday (`birthday.mjs`), the character's age rises by one for each birthday
 * passed, and the Chat sidebar tells the character's owners and the Judges.
 *
 * Only the lead Judge's client acts, on each forward step of the world clock
 * (`onWorldTimeAdvanced`), and nothing runs at load: a span of time no Judge
 * counted is counted at the next step, from the watermark. The count is
 * `birthdaysBetweenOf` on the world's calendar as set,
 * from the character's `counted` watermark to the clock now; the age and the
 * watermark are written in one update, so a second Judge, a second window or a
 * dragged clock cannot count a year twice, and a clock moved back changes
 * nothing: the watermark never moves back. Each character's pass runs in its
 * own lane and reads the flag inside it. A step that passes no birthday writes
 * nothing, the watermark staying where it was. The raise is an ordinary
 * `system.details.age` update: the age effect (`age-effect.mjs`) and the
 * old-age schedule (`old-age.mjs`) follow from their own hooks.
 *
 * Skipped: a character with no birthday, with no stated age, or Dead (the core
 * status or the Judge's mark of old age). Where a birthday passes for one of the
 * last two, the watermark alone moves, so an age given or a revival later
 * counts nothing for the years behind it. A birthday kept with no watermark is
 * given one and counts nothing. Hirelings are characters and age alike;
 * monsters and compendium actors do not.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { ageCategoryOf, agingRaceOf, agingRow, AGE_CATEGORIES } from "../lib/aging.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { escape as esc, judgesAndOwners, makeLoc } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { birthdaysBetweenOf, dateLabel, monthCalendar, onWorldTimeAdvanced } from "../lib/world-time.mjs";
import { ageEffectState } from "./age-effect.mjs";
import { BIRTHDAY_PATH, birthdayOf } from "./birthday.mjs";
import { deadStatus, oldAgeStateOf } from "./old-age.mjs";
import { characterSheetSets } from "./rules.mjs";

const loc = makeLoc(LANG);

/** One pass at a time per character. */
const lanes = keyedLanes();

/** Whether a character is dead: core's Dead status, or the Judge's mark of old age. */
const isDead = (actor) => Boolean(actor.statuses?.has?.(deadStatus())) || Boolean(oldAgeStateOf(actor).dead);

/** The category key an age falls in on a character's race row, null where the table is not imported. */
function categoryAt(actor, age) {
  const row = agingRow(agingRaceOf(actor));
  const index = ageCategoryOf(row, age);
  return row && index !== null ? AGE_CATEGORIES[index] : null;
}

/**
 * The line whispered for a birthday: the name and the new age with the date, or
 * with the count where several were passed at once; and, where the age entered
 * another category, its name and that the age adjustments were rewritten.
 */
function birthdayLine({ actor, age, count, last, from }) {
  const date = loc(count > 1 ? "birthday.many" : "birthday.one", { name: actor.name, age, date: dateLabel(last), count });
  const to = categoryAt(actor, age);
  if (!to || to === categoryAt(actor, from)) return date;
  const now = `${date}: ${loc("birthday.now", { category: loc(`aging.category.${to}`) })}`;
  return ageEffectState(actor) === null ? now : `${now}; ${loc("birthday.rewritten")}`;
}

/** Whisper the line to the character's owners and the Judges. */
function whisper(actor, text) {
  return postToJudges({ alsoTo: judgesAndOwners(actor), speaker: ChatMessage.getSpeaker({ actor }), content: `<p>${esc(text)}</p>` });
}

/** The body of `settleBirthdays`, run in its character's turn. */
async function settle(actor, now) {
  const cal = monthCalendar();
  const birthday = birthdayOf(actor);
  if (!cal || !birthday) return;
  const counted = `${BIRTHDAY_PATH}.counted`;
  if (birthday.counted === null) {
    await actor.update({ [counted]: now });
    return;
  }
  if (!(now > birthday.counted)) return;
  const { count, last } = birthdaysBetweenOf(birthday.counted, now, birthday, cal);
  if (!count) return;
  const from = Number(actor.system?.details?.age);
  if (!(from > 0) || isDead(actor)) {
    await actor.update({ [counted]: now });
    return;
  }
  // The line below reads the aging tables, loaded only once a birthday is owed; a seat that cannot load leaves the watermark for the next step.
  await characterSheetSets.aging.load();
  if (!characterSheetSets.aging.inHand()) return;
  const age = from + count;
  await actor.update({ "system.details.age": age, [counted]: now });
  await whisper(actor, birthdayLine({ actor, age, count, last, from }));
}

/**
 * Count the birthdays a character's clock has passed up to the world time
 * `now` and raise its age by them (see the file header). Acts on whatever
 * client calls it, so the caller is the lead Judge's; resolves where it does
 * nothing. An error is logged and never thrown.
 * @param {object} actor
 * @param {number} now a world time
 * @returns {Promise<void>}
 */
export function settleBirthdays(actor, now) {
  if (!actor?.id || actor.pack || actor.type !== ACTOR_TYPE.character) return Promise.resolve();
  return lanes(actor.id, () => settle(actor, Math.floor(Number(now)))).catch((error) => console.error(`${MODULE_ID} | the birthdays could not be counted for ${actor.name}`, error));
}

/** Every character, one after another. */
async function settleAll(now) {
  for (const actor of game.actors ?? []) {
    if (actor.type === ACTOR_TYPE.character) await settleBirthdays(actor, now);
  }
}

/**
 * Wire the clock: each forward step of the world clock, on the lead Judge's
 * client. Called once at init.
 */
export function registerBirthdays() {
  onWorldTimeAdvanced((now) => {
    void settleAll(now);
  });
}

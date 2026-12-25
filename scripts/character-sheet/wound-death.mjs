/* global game, ui, console */
/**
 * A recorded wound's death-save clock: a wound whose stored cell states a death
 * save every period (`wounds.mjs` `woundClock`) owes one save per period passed
 * on the world clock, counted from the later of the date the wound was recorded
 * and the date its death-save mechanic was applied
 * (`wound-death-schedule.mjs`), and each is posted as old age's own save card
 * (`old-age.mjs`, `postSaveCard`): the same kind, the Save press and the Judge's
 * Mark dead, the card naming the wound. The one pass is `settleWounds`, run for
 * every character at each step of the world clock on the lead Judge's client
 * only, so a Judge with the world open twice posts once. A suppressed wound and
 * a dead character owe none: the periods either passes are counted as posted,
 * never owed on its return. With no calendar, or a wound with no
 * recording date, there is no date and no card, and the row stays a label.
 *
 * The Judge may set the date of the next save (`setWoundDue`). It replaces the
 * derived date until that save resolves, by its card's Save press or Mark dead.
 * Where the decisions were made is `docs/character-sheet/DECISIONS.md`.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { isPrimaryGM, makeLoc, unset } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { dateLabel, dateOnOrAfter, onWorldTimeAdvanced, parseDate, spanSeconds } from "../lib/world-time.mjs";
import { OLD_AGE_KIND, postSaveCard, registerWoundCards } from "./old-age.mjs";
import { citeOfRecord, woundClock, woundEffects, woundOf, woundOwesSaves } from "./wounds.mjs";
import { WOUND_DEATH_FLAG, clearSet, clockPath, clockUpdate, dueNow, nextDue, periodsPassed, readClock } from "./wound-death-schedule.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { characterSheetSets, refuseQuiet } from "./rules.mjs";

const loc = makeLoc(LANG);

/** One pass at a time per character. */
const lanes = keyedLanes();

/** The id a wound's saves carry on their cards, so no two wounds adopt each other's card. */
const saveKeyOf = (effect) => `wound:${effect.id}`;

/** Write the difference between two clocks to the wound. */
async function writeClock(effect, prev, next) {
  const update = clockUpdate(clockPath, prev, next, unset());
  if (Object.keys(update).length) await effect.update(update);
}

/** The post of one due save's card, as `postOutcomeCard` takes it: old age's kind, the save numbered by its period. */
function cardPost(actor, effect, /** @type {import("./wounds.mjs").WoundRecord} */ record, { n, at }) {
  return {
    kind: OLD_AGE_KIND,
    itemUuid: "",
    title: loc("wounds.death.title", { name: effect.name }),
    subtitle: actor.name,
    subjects: [{ key: actor.uuid, name: actor.name }],
    saveName: "death",
    saveMod: null,
    facts: { saveMagical: false, cite: citeOfRecord(record), saveKey: saveKeyOf(effect), saveAge: n, woundId: effect.id, woundName: effect.name, reachedLine: loc("wounds.death.reached", { name: effect.name, date: dateLabel(at) }), nextLine: "" },
    speakerActorUuid: actor.uuid,
  };
}

/**
 * Post the cards of one wound's due saves in order, writing the clock after each,
 * and stop at the first card that is not posted. An entry of the wounds
 * set, entered only where a save is due. A pass whose document did not load posts nothing and
 * leaves the saves owed for the next one.
 */
const postDue = characterSheetSets.wounds.command(async (actor, effect, due, post, state) => {
  for (const save of due) {
    if (!(await post(actor, cardPost(actor, effect, woundOf(effect), save)))) break;
    const next = { ...state, posted: save.n };
    await writeClock(effect, state, next);
    state = next;
  }
}, { refuse: refuseQuiet });

/** The body of `settleWounds`, run in its character's turn; `post` posts one card. A card's page reference is the one stored on the wound, so everything is read from the wound and the clock and a pass with nothing due loads no table. */
async function settle(actor, post) {
  const now = Math.floor(game.time?.worldTime ?? 0);
  for (const effect of woundEffects(actor)) {
    const clock = woundClock(effect);
    if (!clock.period || clock.base === null) continue;
    // A wound recorded before its clock kept any state is counted from the first time the clock sees it, so it owes no backlog.
    if (effect.flags?.[MODULE_ID]?.[WOUND_DEATH_FLAG] == null) {
      await effect.update({ [`${clockPath}.from`]: now });
      continue;
    }
    const at = { base: clock.base, period: clock.period, now, span: spanSeconds };
    if (!woundOwesSaves(effect)) {
      // The periods a suppressed wound or a dead character passes are unowed, and none is owed on the return.
      const passed = periodsPassed(at);
      if (passed > clock.state.posted) await writeClock(effect, clock.state, { posted: passed, set: null });
      continue;
    }
    const due = dueNow({ ...at, state: clock.state });
    if (due.length) await postDue(actor, effect, due, post, clock.state);
  }
}

/**
 * Post the death-save card of every save of this character's wounds that has
 * fallen due, one per period passed. Acts only on the lead Judge's client and
 * only for a character; resolves where it does nothing. An error is logged and
 * never thrown.
 * @param {object} actor
 * @param {(actor: object, post: object) => Promise<string|null>} [post] posts one card and answers its activation id, old age's poster by default
 * @returns {Promise<void>}
 */
export function settleWounds(actor, post = postSaveCard) {
  if (!actor?.id || actor.pack || actor.type !== ACTOR_TYPE.character || !isPrimaryGM()) return Promise.resolve();
  return lanes(actor.id, () => settle(actor, post)).catch((error) => console.error(`${MODULE_ID} | the wound death saves could not be settled for ${actor.name}`, error));
}

/** Every character holding a wound with a death save, settled one after another. */
async function settleAll() {
  for (const actor of game.actors ?? []) {
    if (actor.type === ACTOR_TYPE.character && woundEffects(actor).some((e) => woundClock(e).every)) await settleWounds(actor);
  }
}

/**
 * The Judge's own date for a wound's next death save, typed in the row's date
 * box in the form the row prints ("<month> <day>"). It is read as the first
 * such day not before today and replaces the derived date until that save
 * resolves. A blank box, or the date the calendar derives, removes it. A date
 * that cannot be read leaves the clock as it was and says so. Only a Judge's
 * seat sets it.
 * @param {ActiveEffect.Stored} effect a wound
 * @param {string} text what the box holds
 * @returns {Promise<boolean>} whether the clock changed
 */
export async function setWoundDue(effect, text) {
  if (!game.user?.isGM || !woundOf(effect)) return false;
  const clock = woundClock(effect);
  const due = woundOwesSaves(effect) ? nextDue({ ...clock, span: spanSeconds }) : null;
  if (!due) return false;
  const typed = String(text ?? "").trim();
  let set = null;
  if (typed) {
    const date = parseDate(typed);
    const at = date ? dateOnOrAfter(game.time.worldTime, date) : null;
    if (at === null) {
      notifyGuidance("warn", loc("wounds.death.badDate", { text: typed }));
      return false;
    }
    if (dateLabel(at) === dateLabel(due.at)) set = due.set ? clock.state.set : null;
    else set = dateLabel(at) === dateLabel(due.derived) ? null : { n: due.n, at, was: due.derived };
  }
  const next = { ...clock.state, set };
  await writeClock(effect, clock.state, next);
  return JSON.stringify(next.set) !== JSON.stringify(clock.state.set);
}

/** A resolved save clears the Judge's date set for it, where one was. */
async function resolved({ card, actor }) {
  const effect = actor.effects?.get?.(card.woundId);
  if (!effect) return;
  await lanes(actor.id, async () => {
    const prev = readClock(effect.flags?.[MODULE_ID]?.[WOUND_DEATH_FLAG]);
    await writeClock(effect, prev, clearSet(prev, card.saveAge));
  });
}

/**
 * Wire the clock: each step of the world clock settles the characters holding a
 * wound with a death save, and the card's Save press and Mark dead reach the
 * clock through old age's card (`registerWoundCards`). Called once, at init.
 */
export function registerWoundDeath() {
  registerWoundCards({ pressed: resolved, died: resolved });
  onWorldTimeAdvanced(() => {
    void settleAll();
  });
}

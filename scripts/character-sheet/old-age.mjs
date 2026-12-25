/* global game, Hooks, Roll, ChatMessage, CONFIG, ui, console, foundry */
/**
 * Old age on a character (RR p. 19): the death saves a growing age owes, kept
 * on the character as a schedule (`old-age-schedule.mjs`), dated by the imported
 * window, posted to the Chat sidebar when the world clock reaches the date, and
 * answered by a Save press and the Judge's Mark dead.
 *
 * One entry, `settleOldAge(actor)`, moves the schedule to the age the character
 * holds now: it takes the stamps, rolls the window of each save newly owed (a
 * roll the Judges alone see), dates it on the world's calendar, posts the card of
 * every save whose date has come, and writes the flag. A raise from one age to
 * another owes what `lib/aging.mjs`'s `oldAgeSavesOwed` says for the years
 * between, measured from the watermark the schedule keeps; a birthday's raise
 * (`birthday-clock.mjs`) is an ordinary age update and reaches the same entry
 * through the hook. Only the lead Judge's client acts, so a Judge
 * with the world open twice rolls once: an age typed by a Player is settled when
 * the update reaches that client, and one typed with no Judge seated at the next
 * step of the world clock, which settles every character owing a save or holding
 * an age its schedule has not seen. Nothing runs at load. Each character's passes
 * run one at a time and change nothing the schedule already holds.
 *
 * The CON a category is stamped with is derived from the stored CON and the
 * clamped running total for the category entered (the age effect is written by
 * whichever client made the update, so the in-force score is never read). The
 * card is the common save card of an outcome kind (`lib/item-run.mjs`): the Save
 * press records the verdict on the card and clears the schedule's mark and
 * nothing else; Mark dead is the Judge's press, which puts core's Dead status on
 * the character and records the cause and the date. With the aging tables or
 * the window not imported there is no schedule and no card. A recorded wound's
 * death save is posted as the same card (`postSaveCard`, `wound-death.mjs`).
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { classForActorAsync } from "../classes/registry.mjs";
import { classMinimums } from "../classes/attributes.mjs";
import { keyAttributeFloor } from "../classes/xp-bonus.mjs";
import {
  AGE_CATEGORIES, AGING_DOC, agingFloor, agingRaceOf, agingRow, agingWindowDice, cumulativeAdjustment, progressiveAdjustments,
} from "../lib/aging.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { STATUS_DEAD } from "../lib/status-effects.mjs";
import { citeOf } from "../lib/tables.mjs";
import { actorOfUuid, isPrimaryGM, makeLoc, unset } from "../lib/util.mjs";
import { ACTOR_TYPE } from "../lib/vocab.mjs";
import { dateLabel, onWorldTimeAdvanced, spanSeconds } from "../lib/world-time.mjs";
import { clampedChanges } from "./age-effect.mjs";
import { OLD_AGE_FLAG, SAVE_STATE, dueOf, dueSaves, nextOldAge, owedSave, planOldAge, readState, saveId, stateUpdate, undatedSaves } from "./old-age-schedule.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { characterSheetSets } from "./rules.mjs";

const loc = makeLoc(LANG);

/** The card kind this feature registers an outcome writer for. */
export const OLD_AGE_KIND = "oldAge";

/** The sheet's page for the aging tables, else the module's own citation. */
export const agingPage = () => citeOf(AGING_DOC, "characterAging") ?? loc("aging.page");

/** One settle at a time per character. */
const lanes = keyedLanes();

/** A character's schedule, read from its flag. */
export const oldAgeStateOf = (actor) => readState(actor?.flags?.[MODULE_ID]?.[OLD_AGE_FLAG]);

/** The path of the schedule's flag. */
const FLAG_PATH = `flags.${MODULE_ID}.${OLD_AGE_FLAG}`;

/** Write the difference between two schedules to the character; nothing where they are the same. */
async function writeState(actor, prev, next) {
  const update = stateUpdate(FLAG_PATH, prev, next, unset());
  if (Object.keys(update).length) await actor.update(update);
}

/**
 * The reader of the CON on entering a category: the stored CON plus the
 * category's running total of the imported adjustments, kept above the class's
 * minimum and the imported floor as the age effect keeps it. Null where the
 * stored CON is not a number.
 */
async function conReader(actor) {
  const cls = await classForActorAsync(actor);
  const progressive = progressiveAdjustments();
  const stored = Number(actor._source?.system?.scores?.con?.value ?? actor.system?.scores?.con?.value);
  const requirements = classMinimums(cls, keyAttributeFloor());
  const floor = agingFloor();
  return (key) => {
    if (!Number.isFinite(stored)) return null;
    const con = progressive ? cumulativeAdjustment(progressive, AGE_CATEGORIES.indexOf(key)).con : undefined;
    const { changes } = clampedChanges({ stored: { con: stored }, total: Number.isFinite(con) ? { con } : {}, requirements, floor });
    return stored + (changes.con ?? 0);
  };
}

/** The world time a window rolled at `rolledAt` runs out at, null where the clock has no calendar to count months in. */
function dueAfter(rolledAt, months) {
  const span = spanSeconds(months, "month");
  return span === null || !Number.isFinite(Number(rolledAt)) ? null : Math.floor(Number(rolledAt) + span);
}

/** Roll the imported window for a save, shown to the Judges alone; the months it came to. */
async function rollWindow(actor, dice, save) {
  const roll = await new Roll(dice).evaluate();
  await postToJudges({ rolls: [roll], speaker: ChatMessage.getSpeaker({ actor }), flavor: loc("oldAge.windowFlavor", { name: actor.name, age: save.age }) });
  return Number(roll.total);
}

/** The words a verdict names the next save by, or "" where the row lists none. */
function nextText(next) {
  if (!next) return "";
  if (next.key === "last") return loc("oldAge.next.last", { age: next.age });
  return loc("oldAge.next.category", { category: loc(`aging.category.${next.key}`), first: next.first });
}

/**
 * The next save after one that was owed, worded for a card's verdict: the row's
 * next category, the last listed age, or the birthday after it.
 */
function afterText(row, state, save) {
  const next = nextOldAge(row, state.stamps, { after: save.key, at: save.age });
  if (next?.key === "last" && save.key === "last") return loc("oldAge.next.birthday", { age: next.age });
  return nextText(next);
}

/** The post of one due save's card, as `postOutcomeCard` takes it. */
function cardPost(actor, row, state, save) {
  const category = save.key === "last" ? "" : loc(`aging.category.${save.key}`);
  const reached = save.key === "last"
    ? loc("oldAge.reachedLast", { age: save.age, date: dateLabel(dueOf(save)) })
    : loc("oldAge.reached", { age: save.age, category, first: row[save.key]?.[0], con: state.stamps[save.key], date: dateLabel(dueOf(save)) });
  return {
    kind: OLD_AGE_KIND,
    itemUuid: "",
    title: loc("oldAge.title"),
    subtitle: actor.name,
    subjects: [{ key: actor.uuid, name: actor.name }],
    saveName: "death",
    saveMod: null,
    facts: { saveMagical: false, cite: agingPage(), saveKey: save.key, saveAge: save.age, reachedLine: reached, nextLine: afterText(row, state, save) },
    speakerActorUuid: actor.uuid,
  };
}

/**
 * Post a death-save card (`post`, as `postOutcomeCard` takes it, its `facts`
 * naming the save by `saveKey` and `saveAge`) and answer its activation id, or
 * null where the card was not posted (no presenter yet, or the post was
 * refused): the card is found in chat before the clock says it is there. A card
 * already in chat for the same save of the same character (a post whose clock
 * write did not land) is adopted, never posted twice. Old age's card and a
 * wound's death-save card (`wound-death.mjs`) are posted through here.
 * @param {object} actor
 * @param {{facts: {saveKey: string, saveAge: number}}} post
 * @returns {Promise<string|null>}
 */
export async function postSaveCard(actor, post) {
  const { itemRunCards } = await import("../lib/item-run-card-index.mjs");
  const { FLAG_ITEM_RUN_CARD } = await import("../lib/constants.mjs");
  for (const message of itemRunCards()) {
    const card = message?.flags?.[MODULE_ID]?.[FLAG_ITEM_RUN_CARD];
    if (card?.kind === OLD_AGE_KIND && card.actorUuid === actor.uuid && card.saveKey === post.facts.saveKey && card.saveAge === post.facts.saveAge) return card.activationId;
  }
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  const result = await postOutcomeCard(post);
  if (!result?.ok) return null;
  const { cardOfActivation } = await import("../lib/item-run.mjs");
  return cardOfActivation(result.activationId).message ? result.activationId : null;
}

/** The card of a due old-age save, posted. */
const postCard = (actor, row, state, save) => postSaveCard(actor, cardPost(actor, row, state, save));

/**
 * What a wound's death-save card does where old age's card does something of
 * its own: `pressed({card, actor})` on a Save press and `died({card, actor})` on
 * Mark dead. Set by `wound-death.mjs`, so old age imports nothing of the wound clock.
 */
let woundCards = null;

/** Register the wound clock's answers to its card's presses (see `woundCards`). */
export function registerWoundCards(handlers) {
  woundCards = handlers;
}

/** Whether a character carries core's Dead status. */
const isDead = (actor) => Boolean(actor?.statuses?.has?.(deadStatus()));

/**
 * The age a character stands at as the watermark holds it: whole years, null
 * where no age is stated.
 */
const wholeAge = (actor) => {
  const age = Math.floor(Number(actor.system?.details?.age));
  return age > 0 ? age : null;
};

/** The body of `settleOldAge`, run in its character's turn. */
async function settle(actor) {
  const prev = oldAgeStateOf(actor);
  if (prev.dead) return;
  if (isDead(actor)) {
    // A character who is dead owes no save, and the years it passes are not owed on its return: the watermark follows the age.
    const held = wholeAge(actor);
    if (held !== null && held !== prev.seen) await writeState(actor, prev, { ...prev, seen: held });
    return;
  }
  const age = Number(actor.system?.details?.age);
  if (!(age > 0)) return;
  // The schedule reads the aging tables, loaded once an age is stated; a seat that cannot load settles at the next change or step.
  await characterSheetSets.aging.load();
  if (!characterSheetSets.aging.inHand()) return;
  const dice = agingWindowDice();
  const row = agingRow(agingRaceOf(actor));
  if (!dice || !row) return;
  const { state: next, fresh } = planOldAge({ row, state: prev, age, conFor: await conReader(actor) });
  const now = Math.floor(game.time?.worldTime ?? 0);
  for (const save of fresh) {
    const months = await rollWindow(actor, dice, save);
    next.saves[save.id] = { key: save.key, age: save.age, months, rolledAt: now, dueAt: dueAfter(now, months), state: SAVE_STATE.owed };
  }
  for (const save of undatedSaves(next)) {
    const dueAt = dueAfter(save.rolledAt, save.months);
    if (dueAt !== null) next.saves[save.id] = { ...next.saves[save.id], dueAt };
  }
  await writeState(actor, prev, next);
  let held = next;
  for (const save of dueSaves(held, now)) {
    const activationId = await postCard(actor, row, held, save);
    if (!activationId) continue;
    const posted = { ...held, saves: { ...held.saves, [save.id]: { ...held.saves[save.id], state: SAVE_STATE.posted, activationId } } };
    await writeState(actor, held, posted);
    held = posted;
  }
}

/**
 * Settle a character's old-age schedule at the age it holds now (see the file
 * header): the one entry a change of age and the clock go through, and
 * the one a birthday's raise reaches through that hook. Acts only on the lead Judge's client, only
 * for a character, and never for one already marked dead; resolves where it
 * does nothing. An error is logged and never thrown.
 * @param {object} actor
 * @returns {Promise<void>}
 */
export function settleOldAge(actor) {
  if (!actor?.id || actor.pack || actor.type !== ACTOR_TYPE.character || !isPrimaryGM()) return Promise.resolve();
  return lanes(actor.id, () => settle(actor)).catch((error) => console.error(`${MODULE_ID} | the old-age schedule could not be settled for ${actor.name}`, error));
}

/** Every character, settled one after another. */
async function settleAll(only = () => true) {
  for (const actor of game.actors ?? []) {
    if (actor.type === ACTOR_TYPE.character && only(actor)) await settleOldAge(actor);
  }
}

/* -------------------------------------------- */
/*  The card's Save press and Mark dead         */
/* -------------------------------------------- */

/**
 * The writer of an old-age card's Save press (`registerPressOutcome`): the
 * verdict stays on the card, and the schedule's mark for that save is cleared.
 * Nothing is written to the character's scores, hit points or statuses.
 */
async function oldAgeOutcome({ phase, card, saved, actor }) {
  const none = { records: [], names: [], life: "raised" };
  if (phase !== "verdict" || !actor) return none;
  if (card.woundId) {
    await woundCards?.pressed?.({ card, actor });
    return none;
  }
  const id = saveId(card.saveKey, card.saveAge);
  await lanes(actor.id, async () => {
    const prev = oldAgeStateOf(actor);
    const entry = prev.saves[id];
    if (!entry) return;
    // The Judge's date for the save, if one was set, ends with the save.
    const resolved = { ...entry, state: SAVE_STATE.pressed, saved: saved === true };
    delete resolved.dueSet;
    await writeState(actor, prev, { ...prev, saves: { ...prev.saves, [id]: resolved } });
  });
  return none;
}

/**
 * The Judge's own date for an owed save of old age whose card is not yet
 * posted: it replaces the date derived from the window until the save resolves
 * (a Save press or Mark dead clears it). `at` null removes it. Only a Judge's
 * seat sets it. Returns whether the schedule changed.
 * @param {object} actor
 * @param {string} id the save's id (`saveId`)
 * @param {number|null} at a world time, or null to go back to the derived date
 * @returns {Promise<boolean>}
 */
export async function setOldAgeDue(actor, id, at) {
  if (!game.user?.isGM) return false;
  return lanes(actor.id, async () => {
    const prev = oldAgeStateOf(actor);
    const entry = prev.saves[id];
    if (!entry || entry.state !== SAVE_STATE.owed || entry.activationId) return false;
    const set = { ...entry };
    delete set.dueSet;
    if (at !== null && Number.isFinite(Number(at))) set.dueSet = { at: Math.floor(Number(at)), was: Number.isFinite(Number(entry.dueAt)) ? entry.dueAt : null };
    await writeState(actor, prev, { ...prev, saves: { ...prev.saves, [id]: set } });
    return JSON.stringify(set.dueSet ?? null) !== JSON.stringify(entry.dueSet ?? null);
  });
}

/** The id of core's Dead status. */
export const deadStatus = () => CONFIG.specialStatusEffects?.DEFEATED ?? STATUS_DEAD;

/**
 * A Judge's Mark dead on an old-age card: core's Dead status on the character,
 * the cause and the world time kept on the schedule and on the card. A Player's
 * press is refused with a notice.
 */
async function markDead(message) {
  const { cardOf, patchCard, serialized } = await import("../lib/item-run.mjs");
  if (!game.user?.isGM) {
    notifyGuidance("warn", loc("oldAge.markDead.refused"));
    return null;
  }
  const card = cardOf(message.id).card;
  const actor = actorOfUuid(card?.actorUuid);
  if (!actor || card.markedDead) return null;
  const at = Math.floor(game.time?.worldTime ?? 0);
  if (card.woundId) await woundCards?.died?.({ card, actor });
  else {
    const id = saveId(card.saveKey, card.saveAge);
    await actor.update({ [`${FLAG_PATH}.dead`]: { at, key: card.saveKey, age: card.saveAge }, ...(oldAgeStateOf(actor).saves[id]?.dueSet ? { [`${FLAG_PATH}.saves.${id}.dueSet`]: unset() } : {}) });
  }
  if (!actor.statuses?.has?.(deadStatus())) await actor.toggleStatusEffect(deadStatus(), { active: true, overlay: true });
  await serialized(message.id, () => patchCard(message, { markedDead: { at, by: game.user.id } }));
  return null;
}

/** What the old-age card draws and presses beyond the common save card (`lib/item-run-presenter.mjs`, `registerOutcomeView`). */
const VIEW = Object.freeze({
  lines: (card) => [card.reachedLine, card.cite].filter(Boolean),
  result: (card, entry) => {
    const text = loc("oldAge.card.verdict", { total: entry.total, target: entry.target, result: loc(entry.saved ? "oldAge.card.passed" : "oldAge.card.failed") });
    return { text: entry.saved && card.nextLine ? `${text} ${card.nextLine}` : text };
  },
  closed: (card) => (card.markedDead ? { text: card.woundId ? loc("wounds.death.card.dead", { name: card.woundName ?? "", date: dateLabel(card.markedDead.at) }) : loc("oldAge.card.dead", { date: dateLabel(card.markedDead.at) }), tip: card.cite } : null),
  extras: (card, { state, entry }) => (state === "open" || (state === "applied" && entry?.saved === false)
    ? [{ action: "itemRun.kind", label: loc("oldAge.markDead.label"), icon: "fa-solid fa-crow acks-extras-gi--raven", data: { press: "markDead" }, tooltip: loc(card.woundId ? "wounds.death.markDead.tip" : "oldAge.markDead.tip"), ariaLabel: loc(card.woundId ? "wounds.death.markDead.aria" : "oldAge.markDead.aria", { name: card.subtitle ?? "" }) }]
    : []),
  press: (message, name) => (name === "markDead" ? markDead(message) : null),
});

/**
 * Register the card kind's outcome writer and its view with lib's item runner,
 * loaded here and not at import so the character sheet's import pulls in none
 * of it. Resolves once both are registered.
 */
export async function installOldAge() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(OLD_AGE_KIND, oldAgeOutcome);
  registerOutcomeView(OLD_AGE_KIND, VIEW);
}

/* -------------------------------------------- */
/*  The triggers                                */
/* -------------------------------------------- */

/** Whether an actor update changes the age. */
const touchesAge = (changes) => foundry.utils.getProperty(changes, "system.details.age") !== undefined;

/**
 * Whether a step of the clock settles a character: one not marked dead that owes
 * a save not yet posted, or holds an age its schedule has not seen (typed where
 * no Judge's client was there to settle it). A dead character is settled only to
 * move the watermark to its age.
 */
const settlesOnStep = (actor) => {
  const state = oldAgeStateOf(actor);
  if (state.dead) return false;
  if (isDead(actor)) return wholeAge(actor) !== null && wholeAge(actor) !== state.seen;
  const age = Number(actor.system?.details?.age);
  return Object.values(state.saves).some((s) => s.state === SAVE_STATE.owed) || (age > 0 && age !== state.seen);
};

/**
 * Wire what settles the schedule: a character made or its age changed (by any
 * seat; the lead Judge's client acts), and each advance of the world clock for
 * the characters `settlesOnStep` names. Called once at init.
 */
export function registerOldAge() {
  Hooks.on("updateActor", (actor, changes) => {
    if (touchesAge(changes)) void settleOldAge(actor);
  });
  Hooks.on("createActor", (actor) => {
    void settleOldAge(actor);
  });
  onWorldTimeAdvanced(() => {
    void settleAll(settlesOnStep);
  });
  Hooks.once("ready", async () => {
    try {
      await installOldAge();
    } catch (error) {
      console.error(`${MODULE_ID} | old age could not be set up`, error);
    }
  });
}

/**
 * What the age tag says of the schedule: the save owed with its date, the save
 * ahead, or the character's death of old age. Plain data for the tag.
 * @param {object} actor
 * @param {Record<string, [number, number]|null>|null} row the character's race row
 * @param {number} age the stated age
 * @returns {{dead: {at: number, failed: boolean}|null, owed: object|null, next: object|null}}
 */
export function oldAgeTagOf(actor, row, age) {
  const state = oldAgeStateOf(actor);
  const failed = Object.values(state.saves).some((s) => s.state === SAVE_STATE.pressed && s.saved === false);
  if (state.dead) return { dead: { at: state.dead.at, failed }, owed: null, next: null };
  return { dead: null, owed: owedSave(state), next: row && state.seen !== null ? nextOldAge(row, state.stamps, { age }) : null };
}

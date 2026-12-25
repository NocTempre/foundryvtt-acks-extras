// @ts-check
/* global game, ui, ChatMessage */
/**
 * The two throws a person's disguise runs on (RR p. 109).
 *
 * `makeDisguise` rolls the wearer's Disguise throw through the abilities API,
 * posts the result on a card of its own to the wearer's owners and the Judges,
 * and keeps the verdict on the mask (`recordDisguiseMade`, with whether the card
 * was the Judges' secret), where the sheet's status tag reads it. Only this press
 * records: a Disguise throw rolled from a sheet's tabs leaves the mask as it is.
 * Its figures are the importer's (the ability's own throw, and the circumstance
 * boxes `disguise-rule.mjs` feeds it); with none imported the press says so in
 * one line and rolls nothing. Who may press it is Foundry's own rule: an owner of
 * the wearer.
 *
 * `testObserver` is the Judge's press: an observer's throw to see through the
 * worn mask, rolled out of the players' sight against the imported target with
 * the observer's Will modifier and the wearer's further ranks. A success lifts
 * the mask and tells the Judges and the observer's and the wearer's owners; a
 * failure tells the Judges alone. A mask whose Make failed is seen through with
 * no throw. Only the Judge's seat runs it.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { makeLoc, judgesAndOwners } from "./util.mjs";
import { DISGUISE_KIND, disguiseOf, recordDisguiseMade, takeOffDisguise } from "./actor-disguise.mjs";
import { abilityMod } from "./actor-read.mjs";
import { heldAbility, rankOf } from "./capabilities.mjs";
import { disguiseRule } from "./disguise-rule.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { auditLine, traceLine } from "./roll-dialog.mjs";
import { askThrow, editedThrow, savedChange } from "./throw-dialog.mjs";
import { autoVerdict, d20Natural, naturalDecidedLine, rollThrow } from "./throws.mjs";
import { notifyFault } from "./notify.mjs";
import { isRecord } from "./sheet-rows.mjs";

/** @typedef {import("./roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {NonNullable<ReturnType<typeof disguiseOf>>} Mask */
/** @typedef {Awaited<ReturnType<typeof rollThrow>>["roll"]} Rolled an evaluated throw */

/**
 * One ability throw's result as the abilities API returns it; `evaluated`,
 * `ticked` and `lines` come only from a throw rolled with `post: false`.
 * @typedef {object} AbilityAnswer
 * @property {string} outcome
 * @property {number | null} [total]
 * @property {number | null} [target]
 * @property {boolean | null} [success]
 * @property {boolean} [secret]
 * @property {Roll | null} [evaluated]
 * @property {string[]} [ticked]
 * @property {string[]} [lines]
 */

/**
 * The abilities feature's API as far as this file calls it.
 * @typedef {object} AbilitiesApi
 * @property {(item: object, key: string | undefined, opts: {event?: Event | undefined, post: boolean, audience: string}) => Promise<AbilityAnswer | null>} [rollAbility]
 * @property {(item: object) => object[]} [rollsOf]
 */

const loc = makeLoc(LANG_PREFIX);

/** The Disguise ability's name, for the one holder whose copy carries no capability token. */
const DISGUISE_NAME = /^disguise\b/iu;

/**
 * The abilities feature's API, or null where that feature is not up.
 * @returns {AbilitiesApi | null}
 */
function abilitiesApi() {
  /** @type {unknown} */
  const surface = globalThis.acksExtras;
  if (isRecord(surface) && isRecord(surface["abilities"])) return /** @type {AbilitiesApi} */ (surface["abilities"]);
  /** @type {unknown} */
  const module = typeof game === "undefined" ? null : game.modules.get(MODULE_ID);
  const api = isRecord(module) ? module["api"] : null;
  return isRecord(api) && isRecord(api["abilities"]) ? /** @type {AbilitiesApi} */ (api["abilities"]) : null;
}

/**
 * A mask side's name, where it states one.
 * @param {unknown} side the mask's `true` or `apparent` identity
 * @returns {string | undefined}
 */
const sideName = (side) => (isRecord(side) && typeof side["name"] === "string" ? side["name"] : undefined);

/**
 * The name the mask shows: its apparent identity's, or the wearer's own where that is blank.
 * @param {Mask} mask
 * @param {Actor.Stored} wearer
 * @returns {string}
 */
function apparentName(mask, wearer) {
  // A blank apparent name falls back too, which `??` would not do.

  return sideName(mask.apparent) || wearer.name;
}

/** @returns {typeof game.user | null} the seat's user, null before the game has one */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The figures `naturalDecidedLine` reads; a figure that is not there is left out.
 * @param {number | null} natural
 * @param {number | null | undefined} total
 * @param {number | null | undefined} target
 * @param {boolean | null | undefined} success
 * @returns {{natural: number | null, total?: number, target?: number, success?: boolean}}
 */
function decidedRead(natural, total, target, success) {
  return {
    natural,
    ...(typeof total === "number" ? { total } : {}),
    ...(typeof target === "number" ? { target } : {}),
    ...(typeof success === "boolean" ? { success } : {}),
  };
}

/**
 * The words of the circumstances a Make was rolled under, for the card's detail
 * line: each ticked word's label, and Impersonating where the mask names a real
 * person and the throw did not tick it.
 * @param {string[]} ticked
 * @param {Mask} mask
 * @returns {string}
 */
function detailOf(ticked, mask) {
  const labels = ticked.map((word) => {
    const key = `ACKS-ABILITIES.roll.circumstance.${word}`;
    return game.i18n.has(key) ? game.i18n.localize(key) : word;
  });
  const real = game.i18n.localize("ACKS-ABILITIES.roll.circumstance.impersonation");
  if (mask.kind === DISGUISE_KIND.individual && !labels.includes(real)) labels.push(real);
  return labels.join(", ");
}

/**
 * The card of one Make: the verdict as a sentence, then one row with the
 * total, the target and the verdict, the natural die where it decided, and the
 * circumstance lines of the roll window.
 * @param {Actor.Stored} wearer
 * @param {Mask} mask
 * @param {AbilityAnswer} answer
 * @returns {string}
 */
function makeCard(wearer, mask, answer) {
  const { evaluated, total, target, success, outcome } = answer;
  const auto = outcome === "auto";
  const names = { true: sideName(mask.true) ?? wearer.name, apparent: apparentName(mask, wearer) };
  const told = game.i18n.localize("ACKS-ABILITIES.roll.autoShort");
  const verdict = verdictFields(success ?? null);
  const detail = detailOf(answer.ticked ?? [], mask);
  /** @type {RollCardRow} */
  const row = auto
    ? { name: names.true, detail, total: told, targetText: told, ...verdict }
    : {
        name: names.true,
        detail,
        total: total ?? "",
        ...(target == null ? {} : { target, targetSuffix: "+" }),
        ...verdict,
        tooltipText: auditLine(evaluated),
        decided: naturalDecidedLine(decidedRead(d20Natural(evaluated ?? null), total, target, success)) ?? "",
      };
  return renderRollCard({
    title: loc("disguise.title"),
    subtitle: names.true,
    note: typeof success === "boolean" ? loc(success ? "disguise.convinces" : "disguise.unconvinces", names) : loc("disguise.noTarget"),
    sections: [{ rows: [row] }],
    lines: answer.lines ?? [],
    footnote: loc("disguise.cite"),
  });
}

/**
 * The verdict a Make's answer records: made on an automatic success, the
 * throw's own verdict otherwise, null where the throw judged nothing.
 * @param {AbilityAnswer} answer
 * @returns {boolean | null}
 */
function answerMade(answer) {
  if (answer.outcome === "auto") return true;
  return typeof answer.success === "boolean" ? answer.success : null;
}

/**
 * Make the disguise: roll the wearer's Disguise throw with its window's boxes
 * set from the mask, post the card, and keep the verdict on the mask. A throw
 * with no target judges nothing and records nothing; a closed window, a refused
 * bar and an unavailable rung end the press with nothing posted or recorded.
 *
 * @param {Actor.Stored} wearer an actor wearing a mask
 * @param {{event?: Event | undefined}} [opts] the press, read for a right click
 * @returns {Promise<{made: boolean|null}|null>} the verdict recorded (null where none was), or null where nothing was rolled
 */
export async function makeDisguise(wearer, { event } = {}) {
  const mask = disguiseOf(wearer);
  if (!wearer.isOwner || !mask) return null;
  const item = heldAbility(wearer, "kw:disguise", DISGUISE_NAME);
  if (!item) {
    ui.notifications.info(loc("disguise.noAbility"));
    return null;
  }
  const api = abilitiesApi();
  if (!api?.rollAbility || !api.rollsOf?.(item).length) {
    ui.notifications.info(loc("disguise.noThrow"));
    return null;
  }
  const answer = await api.rollAbility(item, undefined, { event, post: false, audience: loc("disguise.audience") });
  if (!answer || answer.outcome === "none") return null;

  const content = makeCard(wearer, mask, answer);
  const secret = answer.secret === true;
  await postToJudges({
    speaker: ChatMessage.getSpeaker({ actor: wearer }),
    content,
    rolls: [answer.evaluated],
    ...(secret ? { blind: true } : { alsoTo: judgesAndOwners(wearer) }),
  });

  const made = answerMade(answer);
  if (made !== null) {
    try {
      await recordDisguiseMade(wearer, made, { secret });
    } catch (error) {
      console.error(`${MODULE_ID} | disguise result could not be kept`, error);
      notifyFault("error", loc("disguise.failed"));
    }
  }
  return { made };
}

/**
 * Whether the observer's see-through throw counts as made by one proficient in
 * the task, which is what gives a natural die its automatic verdict on the
 * general rule (RR p. 10: the automatic success belongs to a thrower proficient
 * in the task). The observer holds nothing for this throw, so it is false; the
 * page calls the throw a proficiency throw (RR p. 109), and ruling it the other
 * way is this one constant.
 */
const OBSERVER_PROFICIENT = false;

/**
 * What the see-through throw left: the roll and its card row (null where none
 * was rolled), the verdict, and whether the target figure was missing.
 * @typedef {object} SeeThrough
 * @property {Rolled | null} roll
 * @property {RollCardRow | null} row
 * @property {boolean | null} seen
 * @property {boolean} [missing]
 */

/**
 * The row's verdict fields for a throw's success, none where it judged nothing.
 * @param {boolean | null} success
 * @returns {Partial<RollCardRow>}
 */
function verdictFields(success) {
  if (typeof success !== "boolean") return {};
  return { outcome: game.i18n.localize(success ? "ACKS-ABILITIES.roll.success" : "ACKS-ABILITIES.roll.failure"), emphasis: success ? "success" : "failure" };
}

/**
 * The see-through throw's figures: its labelled terms, their sum, the imported
 * target, and whether a figure it needs is missing.
 * @param {Actor.Stored} wearer
 * @param {Actor.Stored} observer
 * @returns {{parts: {value: number | null, label: string}[], modifier: number, target: number | null, missing: boolean}}
 */
function seeFigures(wearer, observer) {
  const rule = disguiseRule(wearer);
  const item = heldAbility(wearer, "kw:disguise", DISGUISE_NAME);
  // The page counts the ranks of whoever made the disguise. A person makes
  // only their own here, so the wearer's ranks are the maker's; a disguise
  // made for someone else reads its maker's ranks instead.
  const further = item ? rankOf(wearer, item) - 1 : 0;
  const rate = rule?.seePerRank ?? null;
  const target = rule?.seeTarget ?? null;
  const missing = target === null || (further > 0 && rate === null);
  const parts = [
    { value: abilityMod(observer, "wis"), label: loc("disguise.will") },
    { value: further !== 0 && rate !== null ? rate * further : null, label: loc("disguise.title") },
  ];
  return { parts, modifier: parts.reduce((sum, part) => sum + (part.value ?? 0), 0), target, missing };
}

/** The id a saved change to a see-through throw is kept under on the observer. */
const SEE_THROW = "see-through";

/**
 * What a see-through throw's modifier is made of, each part by name.
 * @param {{label: string, value: number | null}[]} parts
 * @returns {string}
 */
const sourceOf = (parts) => parts.filter((part) => part.value).map((part) => `${part.label} ${part.value}`).join(", ");

/**
 * The override board of the see-through throw, on the Judge's seat; a saved change
 * is kept on the observer. A test that throws nothing, or lacks a figure, asks nothing.
 * @param {Actor.Stored} wearer
 * @param {Actor.Stored} observer
 * @param {Event | null} [event]
 * @returns {Promise<import("./throw-dialog.mjs").ThrowEdit | null>} null when the board was closed or saved
 */
export async function askSeeThrough(wearer, observer, event = null) {
  const mask = disguiseOf(wearer);
  if (!mask || mask.made === false || observer.uuid === wearer.uuid) return {};
  const { parts, modifier, target, missing } = seeFigures(wearer, observer);
  if (missing) return {};
  return askThrow({ title: loc("disguise.seeThroughTitle"), name: observer.name, source: sourceOf(parts), modifier, target, holder: observer, id: SEE_THROW, event });
}

/**
 * Roll the observer's see-through throw against the wearer's mask.
 * @param {Actor.Stored} wearer
 * @param {Actor.Stored} observer
 * @param {string} observerName the name on the card's row
 * @param {import("./throw-dialog.mjs").ThrowEdit | null} edit
 * @returns {Promise<SeeThrough>}
 */
async function rollSeeThrough(wearer, observer, observerName, edit) {
  const { parts, modifier, target: figured, missing } = seeFigures(wearer, observer);
  const { asked, target, changed } = editedThrow({ modifier, target: figured }, edit, savedChange(observer, SEE_THROW));
  const rolled = await rollThrow({ parts, asked });
  const { roll, natural, total } = rolled;
  const seen = autoVerdict(natural, { proficient: OBSERVER_PROFICIENT }) ?? (missing || target === null ? null : total >= target);
  const aimed = missing ? null : target;
  /** @type {RollCardRow} */
  const row = {
    name: observerName,
    total,
    ...(aimed === null ? {} : { target: aimed, targetSuffix: "+" }),
    ...verdictFields(seen),
    detail: sourceOf(parts),
    trace: traceLine(roll),
    decided: naturalDecidedLine(decidedRead(natural, total, aimed, seen)) ?? "",
    changed,
  };
  return { roll, row, seen, missing };
}

/**
 * The sentence under a see-through card's banner.
 * @param {boolean | null} seen
 * @param {boolean} off whether the mask came off
 * @param {Record<string, string>} names
 * @returns {string}
 */
function seeNote(seen, off, names) {
  if (seen === true) return loc(off ? "disguise.seenOff" : "disguise.seen", names);
  return seen === false ? loc("disguise.notSeen", names) : loc("disguise.noTarget");
}

/**
 * The lang key, under `disguise.`, of a see-through card's title.
 * @param {boolean | null} seen
 * @returns {string}
 */
function seeTitleKey(seen) {
  if (seen === true) return "seenTitle";
  return seen === false ? "notSeenTitle" : "seeThroughTitle";
}

/**
 * The see-through card: the sentence, then, where a throw was rolled, one row of
 * the observer, the total, the target and the verdict. `lines` are the card's
 * small print above the page reference.
 * @param {{title: string, subtitle: string, note: string, row: RollCardRow | null, lines: string[]}} card
 * @returns {string}
 */
function seeCard({ title, subtitle, note, row, lines }) {
  return renderRollCard({
    title,
    subtitle,
    note,
    ...(row ? { sections: [{ rows: [row] }] } : { bare: true }),
    lines,
    footnote: loc("disguise.cite"),
  });
}

/**
 * Test an observer: the Judge's throw to see through the worn mask. The
 * observer's Will modifier and the wearer's further ranks in Disguise go on the
 * roll as labelled terms; the target is the imported one, and with it missing
 * (or the per-rank figure missing while the wearer has further ranks) the
 * natural die alone can decide. A mask whose Make failed is seen through with no
 * throw. A success lifts the mask first, then tells the Judges and the
 * observer's and the wearer's owners; every other card goes to the Judges alone.
 * Runs only on a Judge's seat, with a worn mask, and never on the wearer.
 *
 * @param {Actor.Stored} wearer the actor wearing the mask
 * @param {Actor.Stored | null | undefined} observer the actor trying to see through it
 * @param {import("./throw-dialog.mjs").ThrowEdit | null} [edit] what was changed before the throw (`askSeeThrough`)
 * @returns {Promise<{seen: boolean|null, off: boolean}|null>} the verdict (null where none was reached) and whether the mask came off, or null where nothing was tested
 */
export async function testObserver(wearer, observer, edit = null) {
  if (!seatUser()?.isGM) return null;
  const mask = disguiseOf(wearer);
  if (!mask || !observer || observer.uuid === wearer.uuid) return null;
  const names = { observer: observer.name, apparent: apparentName(mask, wearer), true: sideName(mask.true) ?? wearer.name };
  const speaker = ChatMessage.getSpeaker({ actor: observer });
  const unmade = typeof mask.made !== "boolean";
  /** @type {string[]} */
  const lines = [];
  /** @type {SeeThrough} */
  let thrown = { roll: null, row: null, seen: true };

  if (mask.made === false) {
    lines.push(loc("disguise.makeFailedLine"));
  } else {
    thrown = await rollSeeThrough(wearer, observer, names.observer, edit);
    if (thrown.missing && typeof thrown.seen === "boolean") lines.push(loc("disguise.noTarget"));
  }
  const { roll, row, seen } = thrown;
  if (unmade) lines.push(loc("disguise.notMadeLine"));

  let off = false;
  let failed = false;
  if (seen === true) {
    try {
      off = await takeOffDisguise(wearer);
    } catch (error) {
      failed = true;
      console.error(`${MODULE_ID} | disguise take off failed`, error);
      notifyFault("error", loc("disguise.failed"));
    }
  }
  const note = seeNote(seen, off, names);
  const content = seeCard({ title: loc(`disguise.${seeTitleKey(seen)}`), subtitle: names.true, note, row, lines });
  const everyone = seen === true && !failed;
  await postToJudges({
    speaker,
    content,
    rolls: roll ? [roll] : [],
    ...(everyone ? { alsoTo: [...new Set([...judgesAndOwners(observer), ...judgesAndOwners(wearer)])] } : {}),
  });
  return { seen, off };
}

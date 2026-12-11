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
import { auditLine } from "./roll-dialog.mjs";
import { autoVerdict, d20Natural, naturalDecidedLine, rollThrow } from "./throws.mjs";
import { notifyFault } from "./notify.mjs";

const loc = makeLoc(LANG_PREFIX);

/** The Disguise ability's name, for the one holder whose copy carries no capability token. */
const DISGUISE_NAME = /^disguise\b/i;

/** The abilities feature's API, or null where that feature is not up. */
const abilitiesApi = () => globalThis.acksExtras?.abilities ?? globalThis.game?.modules?.get("acks-extras")?.api?.abilities ?? null;

/**
 * The words of the circumstances a Make was rolled under, for the card's detail
 * line: each ticked word's label, and Impersonating where the mask names a real
 * person and the throw did not tick it.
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
 */
function makeCard(wearer, mask, answer) {
  const { evaluated, total, target, success, outcome } = answer;
  const auto = outcome === "auto";
  const names = { true: mask.true?.name ?? wearer.name, apparent: mask.apparent?.name || wearer.name };
  const told = game.i18n.localize("ACKS-ABILITIES.roll.autoShort");
  const verdict = typeof success === "boolean"
    ? { outcome: game.i18n.localize(success ? "ACKS-ABILITIES.roll.success" : "ACKS-ABILITIES.roll.failure"), emphasis: success ? "success" : "failure" }
    : {};
  const detail = detailOf(answer.ticked ?? [], mask);
  const row = auto
    ? { name: names.true, detail, total: told, targetText: told, ...verdict }
    : {
        name: names.true,
        detail,
        total,
        ...(target == null ? {} : { target, targetSuffix: "+" }),
        ...verdict,
        tooltipText: auditLine(evaluated),
        decided: naturalDecidedLine({ natural: d20Natural(evaluated), total, target, success }) ?? "",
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
 * Make the disguise: roll the wearer's Disguise throw with its window's boxes
 * set from the mask, post the card, and keep the verdict on the mask. A throw
 * with no target judges nothing and records nothing; a closed window, a refused
 * bar and an unavailable rung end the press with nothing posted or recorded.
 *
 * @param {Actor} wearer an actor wearing a mask
 * @param {{event?: Event}} [opts] the press, read for the roll window's skip key
 * @returns {Promise<{made: boolean|null}|null>} the verdict recorded (null where none was), or null where nothing was rolled
 */
export async function makeDisguise(wearer, { event } = {}) {
  const mask = disguiseOf(wearer);
  if (!wearer?.isOwner || !mask) return null;
  const item = heldAbility(wearer, "kw:disguise", DISGUISE_NAME);
  if (!item) {
    ui.notifications.info(loc("disguise.noAbility"));
    return null;
  }
  const api = abilitiesApi();
  if (!api?.rollAbility || !api.rollsOf?.(item)?.length) {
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

  const made = answer.outcome === "auto" ? true : typeof answer.success === "boolean" ? answer.success : null;
  if (made != null) {
    try {
      await recordDisguiseMade(wearer, made, { secret });
    } catch (err) {
      console.error(`${MODULE_ID} | disguise result could not be kept`, err);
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
 * The see-through card: the sentence, then, where a throw was rolled, one row of
 * the observer, the total, the target and the verdict. `lines` are the card's
 * small print above the page reference.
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
 * @param {Actor} wearer the actor wearing the mask
 * @param {Actor} observer the actor trying to see through it
 * @returns {Promise<{seen: boolean|null, off: boolean}|null>} the verdict (null where none was reached) and whether the mask came off, or null where nothing was tested
 */
export async function testObserver(wearer, observer) {
  if (!game.user?.isGM) return null;
  const mask = disguiseOf(wearer);
  if (!mask || !observer || observer.uuid === wearer.uuid) return null;
  const names = { observer: observer.name, apparent: mask.apparent?.name || wearer.name, true: mask.true?.name ?? wearer.name };
  const speaker = ChatMessage.getSpeaker({ actor: observer });
  const unmade = mask.made === null || mask.made === undefined;
  const lines = [];
  let roll = null;
  let row = null;
  let seen;
  let missing = false;

  if (mask.made === false) {
    seen = true;
    lines.push(loc("disguise.makeFailedLine"));
  } else {
    const rule = disguiseRule();
    const item = heldAbility(wearer, "kw:disguise", DISGUISE_NAME);
    // The page counts the ranks of whoever made the disguise. A person makes
    // only their own here, so the wearer's ranks are the maker's; a disguise
    // made for someone else reads its maker's ranks instead.
    const further = item ? rankOf(wearer, item) - 1 : 0;
    const rate = rule?.seePerRank ?? null;
    const target = rule?.seeTarget ?? null;
    missing = target == null || (further > 0 && rate == null);
    const rolled = await rollThrow({
      parts: [
        { value: abilityMod(observer, "wis"), label: loc("disguise.will") },
        { value: further && rate != null ? rate * further : null, label: loc("disguise.title") },
      ],
    });
    roll = rolled.roll;
    const { natural, total } = rolled;
    seen = autoVerdict(natural, { proficient: OBSERVER_PROFICIENT }) ?? (missing ? null : total >= target);
    const verdict = typeof seen === "boolean"
      ? { outcome: game.i18n.localize(seen ? "ACKS-ABILITIES.roll.success" : "ACKS-ABILITIES.roll.failure"), emphasis: seen ? "success" : "failure" }
      : {};
    row = {
      name: names.observer,
      total,
      ...(missing ? {} : { target, targetSuffix: "+" }),
      ...verdict,
      tooltipText: auditLine(roll),
      decided: naturalDecidedLine({ natural, total, target: missing ? undefined : target, success: seen ?? undefined }) ?? "",
    };
    if (missing && typeof seen === "boolean") lines.push(loc("disguise.noTarget"));
  }
  if (unmade) lines.push(loc("disguise.notMadeLine"));

  let off = false;
  let failed = false;
  if (seen === true) {
    try {
      off = await takeOffDisguise(wearer);
    } catch (err) {
      failed = true;
      console.error(`${MODULE_ID} | disguise take off failed`, err);
      notifyFault("error", loc("disguise.failed"));
    }
  }
  const title = seen === true ? "seenTitle" : seen === false ? "notSeenTitle" : "seeThroughTitle";
  const note = seen === true ? loc(off ? "disguise.seenOff" : "disguise.seen", names) : seen === false ? loc("disguise.notSeen", names) : loc("disguise.noTarget");
  const content = seeCard({ title: loc(`disguise.${title}`), subtitle: names.true, note, row, lines });
  const everyone = seen === true && !failed;
  await postToJudges({
    speaker,
    content,
    rolls: [roll],
    ...(everyone ? { alsoTo: [...new Set([...judgesAndOwners(observer), ...judgesAndOwners(wearer)])] } : {}),
  });
  return { seen, off };
}

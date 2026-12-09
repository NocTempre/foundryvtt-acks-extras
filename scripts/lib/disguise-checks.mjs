/* global game, ui, ChatMessage */
/**
 * The two throws a person's disguise runs on (RR p. 109): this file holds the
 * first, making the disguise. `makeDisguise` rolls the wearer's Disguise throw
 * through the abilities API, posts the result on a card of its own to the
 * wearer's owners and the Judges, and keeps the verdict on the mask
 * (`recordDisguiseMade`), where the sheet's status tag reads it. Only this press
 * records: a Disguise throw rolled from a sheet's tabs leaves the mask as it is.
 *
 * The throw's figures are the importer's (the ability's own throw, and the
 * circumstance boxes `disguise-rule.mjs` feeds it); with none imported the press
 * says so in one line and rolls nothing. Who may press it is Foundry's own rule:
 * an owner of the wearer.
 */
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { makeLoc, judgesAndOwners } from "./util.mjs";
import { DISGUISE_KIND, disguiseOf, recordDisguiseMade } from "./actor-disguise.mjs";
import { heldAbility } from "./capabilities.mjs";
import { renderRollCard } from "./roll-card.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { auditLine } from "./roll-dialog.mjs";
import { d20Natural, naturalDecidedLine } from "./throws.mjs";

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
      await recordDisguiseMade(wearer, made);
    } catch (err) {
      console.error(`${MODULE_ID} | disguise result could not be kept`, err);
      ui.notifications.error(loc("disguise.failed"));
    }
  }
  return { made };
}

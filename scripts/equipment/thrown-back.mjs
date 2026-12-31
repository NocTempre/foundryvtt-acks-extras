// @ts-check
/* global game, Roll, foundry */
/**
 * A creature thrown back by a blow: a force back (RR p. 306) or a smash that
 * topples and flings (MM p. 21). It goes back as many feet as the blow dealt.
 * The Judge moves it, and says on the card whether something stopped it, which
 * deals the imported dice for each length travelled and leaves it Prone.
 */
import { LANG } from "./constants.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { citeOf, ensure, optTable } from "../lib/tables.mjs";
import { askBoard } from "../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {{feet: number|null, dice: string, per: number|null, cite: string}} ThrownCard  `feet` how far it goes, `dice` dealt for each `per` feet of it */

/** The `equipment` table of what hitting something deals. */
const FORCED_TABLE = "forcedBack";
/** The card kind this file registers its outcome for. */
const THROWN_KIND = "thrownBack";
const DAMAGE_TYPES = Object.freeze(["bludgeoning"]);
const THROWN_PREFIX = `${LANG}.thrown`;
const loc = makeLoc(THROWN_PREFIX);

/** @type {(value: unknown) => string} */
const textOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/**
 * The dice a stop deals after so many feet: one lot for each whole length, blank where a figure is.
 * @param {ThrownCard} card
 * @returns {string}
 */
function stopDice({ feet, dice, per }) {
  if (!dice || feet === null || per === null || per <= 0) return "";
  return Array.from({ length: Math.floor(feet / per) }, () => dice).join(" + ");
}

/**
 * Post the card of a creature thrown back.
 * @param {{feet: number|null, from: string, token: {uuid: string|null, name: string}, speakerUuid: string}} thrown  `from` names what threw it
 */
export async function postThrownBack({ feet, from, token, speakerUuid }) {
  await ensure(RULEDATA_DOC, [FORCED_TABLE]);
  const row = /** @type {{damage?: unknown, per?: unknown}|null} */ (optTable(RULEDATA_DOC, FORCED_TABLE) ?? null);
  /** @type {ThrownCard} */
  const card = { feet, dice: textOf(row?.damage), per: numOrNull(row?.per), cite: citeOf(RULEDATA_DOC, FORCED_TABLE) ?? loc("cite") };
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  await postOutcomeCard({
    kind: THROWN_KIND, title: loc("title", { name: token.name }), subtitle: from,
    subjects: [{ key: token.uuid ?? "", name: token.name }], facts: { ...card, saveMagical: false }, speakerActorUuid: speakerUuid,
  });
}

/**
 * The writer of the card's press: something stopped it, or nothing did.
 * @param {{phase: string, saved: boolean, card: ThrownCard, actor: Actor.Implementation|null, subjectToken: object|null}} press
 */
async function thrownOutcome({ phase, saved, card, actor, subjectToken }) {
  const nothing = { records: [], names: [], life: "raised" };
  if (phase !== "verdict" || saved || !actor) return nothing;
  const formula = stopDice(card);
  if (formula && !throwsAsDamage(formula)) return { ...nothing, judge: true, why: "figure" };
  const { dealToSubject } = await import("../lib/item-run.mjs");
  const rolled = formula ? (await new Roll(formula).evaluate()).total : null;
  const dealt = rolled === null ? nothing : await dealToSubject({ rolled, types: [...DAMAGE_TYPES], saved: false, reduction: null, actor, subjectToken });
  if ("judge" in dealt || actor.statuses.has("prone")) return dealt;
  const { statusEffectData } = await import("../lib/held-condition.mjs");
  const prone = await statusEffectData("prone");
  return { ...dealt, records: [prone], names: [prone.name] };
}

/**
 * What the board's fields say.
 * @param {(name: string) => unknown} valueOf
 * @returns {{feet: number|null, dice: string, per: number|null}}
 */
function readFigures(valueOf) {
  const [feet, dice, per] = ["feet", "dice", "per"].map((name) => textOf(valueOf(name)));
  return { feet: feet ? numOrNull(feet) : null, dice: dice ?? "", per: per ? numOrNull(per) : null };
}

/**
 * The Judge's change to a card's figures, before anything is pressed.
 * @param {ChatMessage.Implementation} message
 */
async function changeCard(message) {
  if (!game.user.isGM) return;
  const { cardOf, patchCard, serialized } = await import("../lib/item-run.mjs");
  const card = /** @type {ThrownCard|null} */ (/** @type {unknown} */ (cardOf(message.id).card));
  if (!card) return;
  const esc = foundry.utils.escapeHTML;
  /** @type {(name: string, value: string|number|null, type: string) => string} */
  const field = (name, value, type) => `<label>${esc(loc(`field.${name}`))} <input type="${type}" name="${name}" value="${esc(String(value ?? ""))}"></label>`;
  const said = await askBoard({
    title: loc("change"),
    content: field("feet", card.feet, "number") + field("dice", card.dice, "text") + field("per", card.per, "number"),
    read: readFigures,
    once: { icon: "fa-solid fa-check", label: loc("use") },
  });
  if (!said) return;
  await serialized(message.id, async () => {
    await patchCard(message, said);
  });
}

/** What the card draws beyond the common save card. */
const VIEW = Object.freeze({
  words: () => {
    const [stopped, clear] = [loc("stopped"), loc("clear")];
    return { saved: clear, declarePass: clear, failed: stopped, declareFail: stopped, noSaveLine: loc("ask"), declareTip: loc("askTip") };
  },
  lines: (/** @type {ThrownCard} */ card) => [
    card.feet === null ? loc("feetBlank") : loc("feet", { feet: card.feet }),
    card.dice && card.per !== null ? loc("stop", { dice: card.dice, per: card.per }) : loc("stopBlank"),
    card.cite,
  ],
  result: (/** @type {ThrownCard} */ _card, /** @type {{state?: string, saved?: boolean, amount?: number}} */ entry) =>
    (entry.state === "applied" && entry.saved === false ? { text: Number.isFinite(entry.amount) ? loc("hit", { amount: entry.amount ?? 0 }) : loc("fell") } : null),
  extras: (/** @type {ThrownCard} */ _card, /** @type {{state: string}} */ { state }) => (
    game.user.isGM && (state === "open" || state === "undone")
      ? [{ action: "itemRun.kind", label: loc("change"), icon: "fa-solid fa-pen", data: { press: "figures" }, tooltip: loc("changeTip") }]
      : []),
  press: (/** @type {ChatMessage.Implementation} */ message, /** @type {string} */ name) => (name === "figures" ? changeCard(message) : null),
});

/** Register the card's outcome and what its card draws. */
export async function installThrownBack() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(THROWN_KIND, thrownOutcome);
  registerOutcomeView(THROWN_KIND, VIEW);
}

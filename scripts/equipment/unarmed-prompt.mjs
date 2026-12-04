/**
 * The unarmed strike's damage prompt: the window `damage-prompt.mjs` opens for
 * a strike with no die, in place of the stored-weapon prompt.
 *
 * The strike is an unsaved weapon built for each throw, so an answer cannot be
 * saved onto it. What the seat is offered to keep it on depends on what the
 * seat may write (`unarmed-keep.mjs`): a seat that may modify world settings
 * keeps it as the world's die, the Judge's override of the equipment document's
 * `unarmedStrike` table, where the Ruledata Browser shows and clears it; a seat
 * that owns the character keeps it on the character, and the Judge is offered
 * the same die for the world (`unarmed-offer.mjs`); any other seat is given the
 * field and Attack alone, and its die is this throw's.
 *
 * The window is the shared die prompt's (`lib/die-offer.mjs`) with the strike's
 * words and its die grammar.
 */
import { LANG } from "./constants.mjs";
import { makeLoc } from "../lib/util.mjs";
import { askDie } from "../lib/die-offer.mjs";
import { asUnarmedDie } from "./attack-mods.mjs";
import { DAMAGE_FIELD } from "./damage-blank.mjs";
import { keepScopeFor, keepUnarmedDie, keepCharacterDie } from "./unarmed-keep.mjs";
import { offerToJudge } from "./unarmed-offer.mjs";

const loc = makeLoc(LANG);

/** The prompt's lang keys, and what the keep box and its parts say by what the box keeps the die on. */
const WORDS = Object.freeze({
  errorMark: "data-strike-error",
  keys: Object.freeze({
    label: "damagePrompt.label",
    fieldTip: "damagePrompt.fieldTip",
    hint: "damagePrompt.hintStrike",
    hintNone: "damagePrompt.hintStrikePlayer",
    invalid: "damagePrompt.invalidDie",
    attack: "damagePrompt.attack",
    save: "damagePrompt.save",
    attackTip: "damagePrompt.attackTip",
    attackTipNone: "damagePrompt.attackTipPlayer",
  }),
  keep: Object.freeze({
    world: { label: "damagePrompt.keepLabel", hint: "damagePrompt.keepHint", tip: "damagePrompt.keepTip", save: "damagePrompt.saveTip" },
    character: { label: "damagePrompt.keepCharacterLabel", hint: "damagePrompt.keepCharacterHint", tip: "damagePrompt.keepCharacterTip", save: "damagePrompt.saveCharacterTip" },
  }),
});

/**
 * Ask for the strike's die. Resolves `{die, keep}`, or null when the window is
 * closed. A typed answer that is not a die is refused on the window, which
 * stays open.
 * @param {{name: string, scope: "world"|"character"|null, characterName?: string}} options `scope` is what the keep box keeps it on, null for no box
 * @returns {Promise<{die: string, keep: boolean}|null>}
 */
export function askUnarmedDie({ name, scope, characterName = "" }) {
  return askDie({
    say: loc,
    words: WORDS,
    scope,
    title: loc("damagePrompt.title", { name: name ?? "" }),
    fill: { name: characterName },
    validate: asUnarmedDie,
  });
}

/**
 * The strike's `prepare`: ask for a die, keep it where the seat may and it was
 * ticked, and carry it on this throw's weapon. Resolves false, cancelling the
 * attack, when the window is closed.
 * @param {Item} item the unsaved strike
 * @returns {Promise<boolean>}
 */
export async function prepareUnarmedStrike(item) {
  const actor = item?.parent ?? null;
  const scope = keepScopeFor(actor);
  const answer = await askUnarmedDie({ name: item?.name, scope, characterName: actor?.name ?? "" });
  if (!answer) return false;
  if (answer.keep && scope === "world") await keepUnarmedDie(answer.die);
  else if (answer.keep && scope === "character" && (await keepCharacterDie(actor, answer.die))) await offerToJudge(actor, answer.die);
  item.updateSource({ [DAMAGE_FIELD]: answer.die });
  return true;
}

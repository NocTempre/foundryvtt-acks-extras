// @ts-check
/**
 * One open throw asked of the party on one public card: a row for each member
 * who holds the ability, waiting until their player presses it. The Judge's
 * side makes every throw and fills the row in; the Judge can roll whoever is
 * left. A secret throw is never asked this way, since the card is everyone's.
 *
 * The message's own flag holds the rows; the card is drawn from it each time,
 * and one lane a message keeps two presses from writing over each other.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { elementOf, makeLoc } from "../lib/util.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { postToTable, showDice } from "../lib/roll-audience.mjs";
import { secrecyOf } from "../abilities/ability-rolls.mjs";
import { askAbilityForParty, copyOf, editedAbility, rowFor, throwFiguresOf } from "./audit-roll.mjs";
import { getFormation, isDown, memberActorById } from "./formation-model.mjs";
import { bodiesOf } from "./party-record.mjs";

const LANG_PREFIX = "ACKS-FORMATION.askCard";
const loc = makeLoc(LANG_PREFIX);

/** The message flag that holds a card's rows. */
const ASK_FLAG = "askCard";
const ONE = "acksExtrasAskOne";
const REST = "acksExtrasAskRest";

/** @typedef {import("../lib/roll-card.mjs").RollCardRow} CardRow */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */
/** @typedef {{actorId: string, name: string, detail: string, label: string, rolled: CardRow|null}} AskedRow a member asked; `rolled` is their finished row */
/** @typedef {{formationId: string, key: string, name: string, party: string, unasked: string[], rows: AskedRow[]}} Asked */
/** @typedef {{id: string, getFlag: (scope: string, key: string) => unknown, update: (changes: object) => Promise<unknown>}} Message */
/** @typedef {(formationId: string, messageId: string, actorIds: string[], edits: ThrowEdits) => Promise<unknown>} Send how a press reaches the Judge's side */

const lane = keyedLanes();

const askedOf = (/** @type {Message|null|undefined} */ message) => /** @type {Asked|undefined} */ (message?.getFlag(MODULE_ID, ASK_FLAG)) ?? null;

/**
 * The card as it stands: finished rows with their result, the rest with their press.
 * @param {Asked} asked
 * @returns {string}
 */
function askCardHtml({ name, party, rows, unasked }) {
  const waiting = rows.filter(({ rolled }) => !rolled);
  return renderRollCard({
    title: name,
    subtitle: party,
    sections: [{
      rows: rows.map(({ actorId, name: who, detail, label, rolled }) => rolled ?? {
        name: who,
        detail,
        total: "",
        actions: [{ action: ONE, label, rolls: true, icon: "fa-solid fa-dice-d20", data: { actorId }, ariaLabel: loc("one", { throw: name, name: who, target: label }) }],
      }),
    }],
    ...(unasked.length > 0 ? { footnote: loc("unasked", { names: unasked.join(", ") }) } : {}),
    ...(waiting.length > 0 ? { buttons: [{ action: REST, label: loc("rest"), rolls: true, icon: "fa-solid fa-dice-d20" }] } : {}),
  });
}

/**
 * Post the card for an ability: every member who holds it with an open throw is asked.
 * @param {{id: string, name: string}} formation
 * @param {{key: string, name: string}} ability
 * @returns {Promise<boolean>} false where nobody can be asked
 */
export async function askAbility(formation, { key, name }) {
  /** @type {AskedRow[]} */
  const rows = [];
  /** @type {string[]} */
  const unasked = [];
  for (const { member, actor } of bodiesOf(formation)) {
    const item = /** @type {unknown} */ (isDown(actor, member) ? undefined : copyOf(actor, key));
    const figures = item ? await throwFiguresOf(item, actor) : null;
    if (item && figures && figures.target !== null && secrecyOf(figures.roll, /** @type {never} */ (item)) === "open") {
      rows.push({ actorId: member.actorId, name: actor.name, detail: figures.label, label: `${figures.target}${figures.suffix}`, rolled: null });
    } else unasked.push(actor.name);
  }
  if (rows.length === 0) return false;
  /** @type {Asked} */
  const asked = { formationId: formation.id, key, name, party: formation.name, unasked, rows };
  await postToTable({ content: askCardHtml(asked), speaker: { alias: formation.name }, flags: { [MODULE_ID]: { [ASK_FLAG]: asked } } });
  return true;
}

/**
 * Make the throws of members still waiting on a card, on the Judge's side. A row already rolled is passed over.
 * @param {string} messageId
 * @param {string[]|null} actorIds null for everyone left
 * @param {ThrowEdits} [edits]
 */
export const rollAsked = (messageId, actorIds, edits = {}) => lane(messageId, async () => {
  const message = /** @type {Message|undefined} */ (/** @type {unknown} */ (game.messages.get(messageId)));
  const asked = askedOf(message);
  const formation = asked && /** @type {unknown} */ (getFormation(asked.formationId));
  if (!message || !asked || !formation) return;
  const dice = [];
  const rows = [];
  for (const row of asked.rows) {
    const actor = !row.rolled && (actorIds?.includes(row.actorId) ?? true) ? /** @type {import("./party-record.mjs").MemberActor|null} */ (/** @type {unknown} */ (memberActorById(formation, row.actorId))) : null;
    const item = actor ? copyOf(actor, asked.key) : null;
    const thrown = /** @type {{evaluated?: Roll}|null} */ (item ? await editedAbility(item, actor, edits[row.actorId] ?? null) : null);
    if (thrown?.evaluated) dice.push(thrown.evaluated);
    rows.push(thrown ? { ...row, rolled: /** @type {CardRow} */ (rowFor(actor, item, thrown)) } : row);
  }
  const next = { ...asked, rows };
  await showDice(dice);
  await message.update({ content: askCardHtml(next), [`flags.${MODULE_ID}.${ASK_FLAG}`]: next });
});

/**
 * Bind the card's presses: a member's row for whoever owns them, the rest for a
 * Judge. A row this seat cannot press shows its target alone.
 * @param {Send} send
 */
export function installAskCard(send) {
  Hooks.on("renderChatMessageHTML", (/** @type {unknown} */ message, /** @type {unknown} */ html) => {
    const root = elementOf(/** @type {Element} */ (html));
    const { id } = /** @type {Message} */ (message);
    const asked = askedOf(/** @type {Message} */ (message));
    if (!root || !asked) return;
    const formation = /** @type {unknown} */ (getFormation(asked.formationId));
    const judge = game.user.isGM;
    for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll(`[data-action="${ONE}"]`))) {
      const actor = /** @type {{isOwner: boolean}|null} */ (/** @type {unknown} */ (formation ? memberActorById(formation, button.dataset["actorId"]) : null));
      if (!actor?.isOwner) button.replaceWith(button.textContent.trim());
    }
    if (!judge) root.querySelector(`[data-action="${REST}"]`)?.closest("footer")?.remove();
    bindCardButtons(root, {
      [`[data-action="${ONE}"]`]: async ({ dataset }, event) => {
        const { actorId = "" } = dataset;
        const edits = await askAbilityForParty(formation, asked, event, [actorId]);
        if (edits) await send(asked.formationId, id, [actorId], edits);
      },
      [`[data-action="${REST}"]`]: async () => rollAsked(id, null),
    }, { board: true, failed: "an asked throw could not be made" });
  });
}

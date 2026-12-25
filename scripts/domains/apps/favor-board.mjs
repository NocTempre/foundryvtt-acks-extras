// @ts-check
/* global game, ChatMessage, Roll, foundry */
/**
 * The press that rolls what a domain's lord grants or asks this month (RR
 * 345-347): a click rolls, a right click opens the die and the gold first. The
 * bond joins the domain's favors or duties, where every figure of it is a field.
 */
import { ARRIVALS, BOND_PAYS, LANG_PREFIX } from "../constants.mjs";
import { hexCountOf } from "../domain-logic.mjs";
import { territoryOf } from "../domain-map.mjs";
import { bondFrom, entriesOf, entryAt, latest, loyaltyRolls } from "../favors-logic.mjs";
import { liegeOf } from "../domains.mjs";
import { servesLord } from "../fealty.mjs";
import { monthSet, realmFamilies, sacredOf, sendToLord } from "../month.mjs";
import { senateGrantsDuty } from "../../factions/senate-realm.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { postInChatMode } from "../../lib/roll-audience.mjs";
import { renderRollCard } from "../../lib/roll-card.mjs";
import { optTable } from "../../lib/tables.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { withSwap } from "../../lib/table-swaps.mjs";
import { escape as esc, makeLoc, numOrNull, replaced } from "../../lib/util.mjs";
import { monthStart } from "../../lib/world-time.mjs";
import { blankCharter } from "../charter-logic.mjs";
import { loyaltyButtons, signed, strangerLines } from "./fealty-board.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../month.mjs").Edits} Edits */
/** @typedef {import("../favors-logic.mjs").Bond} Bond */
/** @typedef {import("../favors-logic.mjs").FavorEntry} FavorEntry */
/** @typedef {{natural: number, entry: FavorEntry, bond: Bond | null, ended: Bond | null, treasury: number, second: number | null}} Given  What the roll came to: the bond laid, or the one ended. */

const FAVOR_PREFIX = `${LANG_PREFIX}.favor`;
const loc = makeLoc(FAVOR_PREFIX);

/** The die the chart is rolled on, and the names its figures are saved under among the month's. */
const DIE = "1d20";
const KEYS = Object.freeze({ natural: "favorRoll", gp: "favorGp", second: "favorRevoke" });

/** What each further duty past the first untested one takes off the loyalty roll, nothing where it is not imported. */
const dutyStep = () => /** @type {{eachExtra?: number | null} | null} */ (optTable("domain", "dutyLoyalty"))?.eachExtra ?? 0;

/** @returns {FavorEntry[]} */
const entries = () => entriesOf(optTable("domain", "favorsDuties"));

/**
 * The board: the die, or the entry it gives, the gold, and the die that says which bond is revoked.
 * @param {DomainActor} domain
 * @param {import("../../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Edits | null>} null when nothing is to be rolled
 */
function askFavor(domain, swap) {
  const saved = domain.system.month.edits;
  const text = (/** @type {number | undefined} */ n) => (n === undefined ? "" : String(n));
  const field = (/** @type {keyof typeof KEYS} */ key, /** @type {string} */ attributes) => `<div class="form-group"><label for="favor-${key}">${esc(loc(`board.${key}`))}</label>
    <input type="number" id="favor-${key}" name="${key}" value="${text(saved[KEYS[key]])}" ${attributes}><p class="hint">${esc(loc(`board.${key}Hint`))}</p></div>`;
  const options = () => entries().map(({ name, min }) => `<option value="${min}"${entryAt(entries(), saved[KEYS.natural] ?? 0)?.name === name ? " selected" : ""}>${esc(name)}</option>`).join("");
  const read = (/** @type {(name: string) => unknown} */ valueOf) => {
    /** @type {Record<string, number | null>} */
    const said = { [KEYS.natural]: numOrNull(valueOf("natural")) ?? numOrNull(valueOf("entry")), [KEYS.gp]: numOrNull(valueOf("gp")), [KEYS.second]: numOrNull(valueOf("second")) };
    return /** @type {Edits} */ (Object.fromEntries(Object.entries(said).filter(([, n]) => n !== null)));
  };
  return askBoard({
    title: loc("boardTitle", { name: domain.name }),
    tables: { keys: ["domain.favorsDuties"], swap },
    content: () => `<p class="hint">${esc(loc("boardHint"))}</p>
      <div class="form-group"><label for="favor-entry">${esc(loc("board.entry"))}</label><select id="favor-entry" name="entry"><option value="">${esc(loc("board.byDie"))}</option>${options()}</select></div>
      ${field("natural", 'min="1" max="20" step="1"')}${field("gp", 'min="0" step="any"')}${field("second", 'min="1" step="1"')}`,
    read,
    save: async (said) => {
      const others = Object.fromEntries(Object.entries(domain.system.month.edits).filter(([key]) => Object.values(KEYS).every((mine) => mine !== key)));
      await domain.update(/** @type {never} */ ({ "system.month.edits": replaced({ ...others, ...said }) }));
    },
  });
}

/**
 * Roll the chart, and the second die where a bond is revoked.
 * @param {DomainActor} domain
 * @param {Edits} edits
 * @returns {Promise<{given: Given | null, dice: Roll[]}>}
 */
async function throwFavor(domain, edits) {
  /** @type {Roll[]} */
  const dice = [];
  const throwOne = async (/** @type {string} */ formula) => {
    const roll = await new Roll(formula).evaluate();
    dice.push(roll);
    return roll.total;
  };
  const { favors, duties, treasuryGp } = domain.system;
  const natural = edits[KEYS.natural] ?? (await throwOne(DIE));
  const entry = entryAt(entries(), natural);
  if (!entry) return { given: null, dice };
  const coin = treasuryGp ?? 0;
  if (entry.side === "revoke") {
    const second = edits[KEYS.second] ?? (entry.sides ? await throwOne(`1d${entry.sides}`) : null);
    const ended = latest(second !== null && second <= (entry.favorUpTo ?? 0) ? favors : duties);
    return { given: { natural, entry, bond: null, ended, second, treasury: coin + (ended?.pays === "loan" ? ended.gp ?? 0 : 0) }, dice };
  }
  const worked = bondFrom(entry, { families: realmFamilies(domain), hexes: hexCountOf(territoryOf(domain)).total });
  const bond = { ...worked, gp: edits[KEYS.gp] ?? worked.gp, id: foundry.utils.randomID(), note: "", paidGp: 0, at: game.time.worldTime, ...(entry.charter ? { charter: blankCharter() } : {}) };
  return { given: { natural, entry, bond, ended: null, second: null, treasury: coin - (bond.pays === "loan" ? bond.gp ?? 0 : 0) }, dice };
}

/**
 * What the roll did to the coin, or which bond it ended.
 * @param {Given} given
 * @returns {string[]}
 */
function coinLines({ bond, ended, entry, second, treasury }) {
  const lines = [];
  if (bond?.gp) lines.push(loc(`pays.${bond.pays}`, { gp: gpText(bond.gp) }));
  if (bond?.pays === "tribute") lines.push(loc("untilPaid", { gp: gpText(bond.capGp) }));
  if (entry.side === "revoke") lines.push(loc(ended ? "ended" : "nothingEnded", { label: ended?.label ?? "", die: String(second ?? "—") }));
  if (bond?.pays === "loan" || ended?.pays === "loan") lines.push(loc("treasury", { gp: gpText(treasury) }));
  return lines;
}

/**
 * What a domain's duties ask of its ruler's loyalty: the rolls due, where the ruler starts from, and the button that throws one.
 * @param {DomainActor} domain
 * @param {string} reason what the roll is said to be for
 */
export function loyaltyAsked(domain, reason) {
  const lord = /** @type {DomainActor | null} */ (/** @type {unknown} */ (liegeOf(domain)));
  const { favors, duties } = domain.system;
  const henchman = servesLord(domain, lord);
  const { allowed, rolls } = loyaltyRolls({ favors, duties, entries: entries(), henchman, granted: senateGrantsDuty(domain), each: dutyStep() });
  const held = sacredOf(lord);
  const lines = [loc(rolls.length > 0 ? "loyalty" : "noLoyalty", { asked: String(duties.length), allowed: String(allowed), rolls: rolls.map((n) => signed(n + held)).join(", ") })];
  if (rolls.length === 0) return { lines, buttons: [] };
  return { lines: henchman ? lines : [...lines, ...strangerLines(domain, lord)], buttons: loyaltyButtons(domain, lord, reason) };
}

/**
 * The card's lines and buttons: the coin, the goods a charter waits for, and the loyalty a new duty calls for.
 * @param {DomainActor} domain
 * @param {Given} given
 */
function favorLines(domain, given) {
  const { bond, entry } = given;
  const asked = bond && entry.side === "duty" ? loyaltyAsked(domain, loc("reason", { label: bond.label })) : { lines: [], buttons: [] };
  return { lines: [...coinLines(given), ...(entry.charter ? [loc("charter", { name: domain.name })] : []), ...asked.lines, loc("cite")], buttons: asked.buttons };
}

/**
 * Whether the lord's favor or duty was rolled in the calendar's present month.
 * @param {DomainActor} domain
 */
export const rolledThisMonth = ({ system: { month: { favorAt } } }) => favorAt !== null && monthStart(favorAt) === monthStart(game.time.worldTime);

/** Roll the month's favor or duty: a click rolls, a right click asks the board first, and a second roll in one month asks. */
export const pressFavor = monthSet.command(
  /**
   * @param {DomainActor} domain
   * @param {Event | null} event none where the whole realm is rolled for
   */
  (domain, event) => withSwap(async (swap) => {
    const { edits: saved } = domain.system.month;
    const edits = event && asksBoard(event) ? await askFavor(domain, swap) : saved;
    if (edits === null) return;
    const now = game.time.worldTime;
    if (rolledThisMonth(domain) && !(await confirmDelete({ title: loc("roll"), text: loc("again", { name: domain.name }), yes: loc("roll"), always: true }))) return;
    const { given, dice } = await throwFavor(domain, edits);
    if (given) {
      const { favors, duties } = domain.system;
      const { bond, ended, entry, treasury } = given;
      const next = (/** @type {Bond[]} */ list, /** @type {string} */ side) => [...list.filter((row) => row.id !== ended?.id), ...(bond && entry.side === side ? [bond] : [])];
      await domain.update(/** @type {never} */ ({ "system.favors": next(favors, "favor"), "system.duties": next(duties, "duty"), "system.month.favorAt": now, ...(treasury === (domain.system.treasuryGp ?? 0) ? {} : { "system.treasuryGp": treasury }) }));
      if (bond?.arrives === "troops") await sendToLord(domain, bond, true);
    }
    const said = given ? favorLines(domain, given) : { lines: [loc("noEntry")], buttons: [] };
    const content = renderRollCard({
      title: loc("title"),
      subtitle: domain.name,
      sections: [{ rows: [{ name: given?.entry.name ?? loc("noName"), total: given?.natural ?? dice[0]?.total ?? "", detail: loc(edits[KEYS.natural] === undefined ? "rolled" : "set"), outcome: given ? loc(`side.${given.entry.side}`) : "" }] }],
      ...said,
    });
    await postInChatMode(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: domain }), rolls: dice }));
  }),
);

/**
 * The favors or the duties as the Realm tab draws them, each with the ways it may be paid.
 * @param {unknown} bonds the domain's stored list of them
 */
export const bondRows = (bonds) => /** @type {Bond[]} */ (bonds).map((bond, index) => ({ ...bond, index, limited: bond.capGp !== null, payOptions: BOND_PAYS.map((value) => ({ value, label: loc(`way.${value}`), selected: value === bond.pays })), arriveOptions: ["", ...ARRIVALS].map((value) => ({ value, label: loc(`arrives.${value || "none"}`), selected: value === bond.arrives })) }));

/** The press on the Realm tab, by its `data-action`; AppV2 calls it with the sheet as `this`. */
export const FAVOR_ACTIONS = {
  rollFavor: rollAction(/** @type {(this: {actor: DomainActor, submit: () => Promise<unknown>}, event: Event) => Promise<void>} */ (async function rollFavor(event) {
    if (!game.user.isGM) return;
    await this.submit();
    await pressFavor(this.actor, event);
  })),
};

// @ts-check
/* global ChatMessage, Event, Roll, game */
/**
 * The healing herbs (RR p. 143) and the surgical saws (RR p. 145): what a use of one does in a healer's hands.
 *
 * An herb is an item whose name says one of the `herbs` table's rows. A row
 * either heals its patient by dice or adds its bonus to the Healing throws it
 * helps, and a use spends one from the stack. A saw is a row of the `gearAids`
 * table that helps an injury's throw, and a use spends nothing. A click runs it on the targeted
 * patient, or on the healer where nobody is targeted; a right click opens the
 * figures first, the throw's own board where the herb helps a throw.
 */
import { pickOne } from "../lib/ask.mjs";
import { heldAbility } from "../lib/capabilities.mjs";
import { HP_MODE } from "../lib/hp-logic.mjs";
import { adjustHp, resolveTargets, rollAmounts } from "../lib/hp.mjs";
import { referredName } from "../lib/item-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { quantityOf, takeFromCount } from "../lib/storage-logic.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard, keepEntry, mayEditThrows, savedEntry } from "../lib/throw-dialog.mjs";
import { PROFICIENCY_QUERIES } from "../lib/typed-modifiers.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { aidNamed } from "./gear-aids.mjs";
import { gearFigures } from "./rules.mjs";

/** @typedef {{herb: string, heals?: string | null, bonus?: number | null, helps?: string | null, tool?: boolean}} HerbRow `heals` is dice; `bonus` goes on the throws `helps` names; a `tool` is not spent */
/** @typedef {{key: string, label: string}} HealingThrow */
/** @typedef {{actor: Actor.Stored, item: Item.Implementation, row: HerbRow, event: unknown}} HerbUse */

const LANG_PREFIX = "ACKS-EQUIPMENT.herb";
const loc = makeLoc(LANG_PREFIX);

/** The name an herb's saved dice are kept under. */
const KEPT = "herb";

/** The capability of an ability that uses healing herbs without being the Healing proficiency (RR p. 77). */
const HERB_LORE = "kw:healingherbs";

/** The Healing throws each kind of help reaches, by their roll keys (RR p. 143 with p. 112). */
const HELPS = /** @type {Readonly<Record<string, readonly string[]>>} */ (Object.freeze({
  poison: ["neutralizePoison"],
  disease: ["cureDisease"],
  injury: ["cureLight", "cureSerious"],
}));

/**
 * The row an item is a healer's tool by, or null.
 * @param {string} name
 * @returns {HerbRow | null}
 */
function toolOf(name) {
  const table = /** @type {{rows?: import("./gear-aids.mjs").GearAid[]} | null} */ (optTable("equipment", "gearAids"));
  const aid = aidNamed(table?.rows ?? [], name);
  return aid && Object.hasOwn(HELPS, aid.helps) ? { herb: aid.gear, bonus: aid.bonus, helps: aid.helps, tool: true } : null;
}

/**
 * The row an item is an herb or a healer's tool by, or null.
 * @param {{type?: string, name?: string}} item
 * @returns {HerbRow | null}
 */
function herbOf({ type, name = "" }) {
  if (type !== ITEM_TYPE.item) return null;
  const table = /** @type {{rows?: HerbRow[]} | null} */ (optTable("equipment", "herbs"));
  const words = new Set(name.toLowerCase().split(/\P{L}+/u));
  return table?.rows?.find(({ herb }) => Boolean(herb) && words.has(herb.toLowerCase())) ?? toolOf(name);
}

/**
 * The dice an herb heals: the saved ones, else its row's.
 * @param {Item.Implementation} item
 * @param {HerbRow} row
 * @returns {string}
 */
function diceOf(item, row) {
  const kept = savedEntry(item, KEPT)?.["heals"];
  return typeof kept === "string" ? kept : row.heals ?? "";
}

/**
 * What a use of an herb does, in a few words; blank for an item that is none.
 * @param {unknown} thing an item
 * @returns {string}
 */
export function herbText(thing) {
  const item = /** @type {Item.Implementation} */ (thing);
  const row = herbOf(item);
  if (!row) return "";
  if (row.helps && Object.hasOwn(HELPS, row.helps)) return loc(`does.${row.helps}`, { bonus: signedText(row.bonus) });
  return loc("does.heal", { dice: diceOf(item, row) || loc("blank") });
}

/**
 * Whether an item is a healer's tool and not an herb.
 * @param {unknown} thing an item
 * @returns {boolean}
 */
export const isHealersTool = (thing) => herbOf(/** @type {Item.Implementation} */ (thing))?.tool === true;

/**
 * @param {number | null | undefined} bonus
 * @returns {string}
 */
const signedText = (bonus) => (typeof bonus === "number" ? `${bonus < 0 ? "" : "+"}${bonus}` : loc("blank"));

/**
 * Spend one and post the card of a use.
 * @param {HerbUse} use
 * @param {{name: string, detail: string, total: string, trace?: string, outcome?: string}} result
 * @param {boolean} [spend]
 */
async function close({ actor, item, row }, result, spend = true) {
  const name = referredName(item);
  const left = spend ? await takeFromCount(item) : null;
  const content = renderRollCard({
    title: loc(row.tool ? "toolCard" : "card", { name }),
    subtitle: actor.name,
    sections: [{ rows: [result] }],
    lines: [left === null ? "" : loc("left", { n: String(left) }), loc(row.tool ? "toolCite" : "cite")].filter(Boolean),
  });
  await postInChatMode({ content, speaker: ChatMessage.getSpeaker({ actor }) });
}

/**
 * The board of an herb that heals.
 * @param {Item.Implementation} item
 * @param {HerbRow} row
 * @param {string} patient
 * @returns {Promise<{heals: string, spend: boolean} | null>} null when closed or saved
 */
function askHeal(item, row, patient) {
  return askBoard({
    title: loc("boardTitle", { name: referredName(item) }),
    content: [
      `<p class="hint">${esc(loc("boardHint", { patient }))}</p>`,
      `<div class="form-group"><label for="herb-heals">${esc(loc("heals"))}</label><input type="text" id="herb-heals" name="heals" value="${esc(diceOf(item, row))}"></div>`,
      `<div class="form-group"><label for="herb-spend">${esc(loc("spend"))}</label><input type="checkbox" id="herb-spend" name="spend" checked></div>`,
    ].join(""),
    read: (valueOf) => {
      const heals = valueOf("heals");
      return { heals: typeof heals === "string" ? heals.trim() : "", spend: valueOf("spend") === "1" };
    },
    save: ({ heals }) => keepEntry(item, KEPT, heals && heals !== row.heals ? { heals } : null),
  });
}

/**
 * Heal the patient by the herb's dice. A patient this seat may not write is
 * told on the card, for whoever holds the sheet to add.
 * @param {HerbUse} use
 * @returns {Promise<boolean>}
 */
async function heal(use) {
  const { actor, item, row, event } = use;
  const [token, second] = game.user.targets;
  const [patient, more] = resolveTargets(token ? { tokens: [token.document] } : { actors: [/** @type {Actor.Implementation} */ (/** @type {unknown} */ (actor))] });
  if (second || more || !patient || patient.reason) {
    notifyGuidance("warn", loc("onePatient"));
    return false;
  }
  const said = asksBoard(event) && mayEditThrows(game.user) ? await askHeal(item, row, patient.name) : { heals: diceOf(item, row), spend: true };
  if (!said) return false;
  if (!said.heals || !Roll.validate(said.heals)) {
    notifyGuidance("warn", loc("noFigure"));
    return false;
  }
  const { amounts, rolls } = await rollAmounts(said.heals, 1);
  const amount = Math.max(0, amounts[0] ?? 0);
  const [written] = patient.owned ? await adjustHp([{ target: patient, amount }], { mode: HP_MODE.heal, nonlethal: true }) : [];
  await close(use, {
    name: patient.name,
    detail: loc("does.heal", { dice: said.heals }),
    ...(rolls[0] ? { trace: traceLine(rolls[0]) } : {}),
    total: String(amount),
    outcome: written?.ok ? loc("healed", { before: String(written.before), after: String(written.after) }) : loc("byHand"),
  }, said.spend);
  return true;
}

/**
 * The Healing throws an herb helps that its user may make now.
 * @param {Actor.Stored} actor
 * @param {Item.Implementation} healing
 * @param {string} helps
 * @returns {Promise<HealingThrow[]>}
 */
async function throwsHelped(actor, healing, helps) {
  const { rollsOf, throwOutcome } = await import("../abilities/ability-rolls.mjs");
  /** @type {HealingThrow[]} */
  const open = [];
  for (const roll of /** @type {{key?: string, label?: string}[]} */ (rollsOf(healing))) {
    if (roll.key && HELPS[helps]?.includes(roll.key) && throwOutcome(roll, actor, healing).outcome !== "none") open.push({ key: roll.key, label: roll.label ?? roll.key });
  }
  return open;
}

/**
 * Make the Healing throw the herb helps, with its bonus.
 * @param {HerbUse} use
 * @param {Item.Implementation} healing
 * @returns {Promise<boolean>}
 */
async function help(use, healing) {
  const { actor, item, row, event } = use;
  const bonus = numOrNull(row.bonus);
  const open = await throwsHelped(actor, healing, row.helps ?? "");
  const [first] = open;
  if (!first || bonus === null) {
    notifyGuidance("warn", loc(first ? "noFigure" : "noThrow", { name: actor.name }));
    return false;
  }
  const key = open.length === 1 ? first.key : await pickOne({ title: loc(row.tool ? "toolCard" : "card", { name: referredName(item) }), label: loc("whichThrow"), options: open.map((one) => ({ value: one.key, label: one.label })) });
  if (!key) return false;
  const { rollAbility } = await import("../abilities/ability-rolls.mjs");
  const made = await rollAbility(healing, key, { ...(event instanceof Event ? { event } : {}), bonus });
  if (!made) return false;
  await close(use, { name: actor.name, detail: herbText(item), total: signedText(bonus), outcome: open.find((one) => one.key === key)?.label ?? "" }, !row.tool);
  return true;
}

/**
 * Use an herb: a click runs it, a right click opens its figures first.
 * @param {unknown} thing an item
 * @param {{event?: unknown}} [opts]
 * @returns {Promise<boolean>} whether it was used
 */
export async function useHerb(thing, { event = null } = {}) {
  const item = /** @type {Item.Implementation} */ (thing);
  await gearFigures();
  const row = herbOf(item);
  const actor = /** @type {Actor.Stored | null} */ (item.actor);
  if (!row || !actor) return false;
  const { token, pattern } = PROFICIENCY_QUERIES.healing;
  const healing = /** @type {Item.Implementation | null} */ (/** @type {unknown} */ (heldAbility(/** @type {never} */ (actor), token, pattern) ?? heldAbility(/** @type {never} */ (actor), HERB_LORE)));
  if (!healing) {
    notifyGuidance("warn", loc("noHealing", { name: actor.name }));
    return false;
  }
  if ((quantityOf(item)?.value ?? 1) <= 0) {
    notifyGuidance("warn", loc("noneLeft", { name: referredName(item) }));
    return false;
  }
  const use = { actor, item, row, event };
  return row.helps ? help(use, healing) : heal(use);
}

/** Let the system's own Use of an herb, a hotbar macro's included, run it. */
export async function installHerbs() {
  const { addItemUseClaimant } = await import("../lib/patches/item-use.mjs");
  addItemUseClaimant({
    key: "herb",
    ready: (/** @type {Item.Implementation} */ item) => (item.actor && item.type === ITEM_TYPE.item ? gearFigures() : undefined),
    claims: (/** @type {Item.Implementation} */ item) => Boolean(item.actor) && herbOf(item) !== null,
    run: (/** @type {Item.Implementation} */ item, /** @type {{event?: unknown}} */ options) => useHerb(item, options),
  });
}

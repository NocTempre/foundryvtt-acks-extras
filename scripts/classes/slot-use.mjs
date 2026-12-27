// @ts-check
/* global ChatMessage, foundry, fromUuidSync, game, Hooks, Roll, ui */
/**
 * A spell slot spent on a melee hit (Arcane Striking and Death Healing, RR
 * p. 97): an ability's `resource` row that spends a slot on `damage` or `hp`
 * puts a press on its holder's attack card, the first on any hit, the second in
 * its place once the hit's Apply has felled the target.
 *
 * A click spends the lowest slot left; a right click opens the board. The
 * damage goes on a card of its own with the Apply of a weapon's hit
 * (`lib/attack-apply.mjs`) and the first card's cleave, so a target it slays
 * leads on as the weapon's would. A row that spends a slot on anything else
 * has its press on the ability's row of the sheet (`slotChips`), and its card says
 * the slot's level and any dice. What a card was spent on is read from the
 * cards that name it (`USE_FLAG`); the first card is not written.
 */
import { felledBy, CLEAVE_FLAG } from "../equipment/cleave-logic.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { itemCite } from "../lib/library.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { ATTACK_APPLY_FLAG } from "../lib/patches/attack-throw.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { multiplyDice } from "../lib/roll-gates.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { el, elementOf, escape as esc, makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { adjustPool, poolState } from "./casting.mjs";
import { LANG_PREFIX, MODULE_ID } from "./constants.mjs";
import { classForActorAsync } from "./registry.mjs";

const SLOT_USE_PREFIX = `${LANG_PREFIX}.slotUse`;
const loc = makeLoc(SLOT_USE_PREFIX);
const USE_FLAG = "slotUse";
const BLOCK_CLASS = "acks-extras-slot-use";

/** @typedef {"damage" | "hp"} Use */
/** @typedef {{type?: string, resource?: string, action?: string, target?: string, roll?: string}} SpendRow */
/** @typedef {{id: string | null, type: string, name: string, getFlag: (scope: string, key: string) => unknown, update: (data: object) => Promise<unknown>}} AbilityItem */
/** @typedef {{key: string, label: string, level: number, left: number, max: number}} FreeSlot */
/** @typedef {{targetUuid?: string, turned?: boolean, result?: {state?: string, before?: number | null, after?: number | null}}} Hit */
/** @typedef {{attacker?: string, targetName?: string, taken?: boolean, fields?: {attackType?: string}}} Chain */
/** @typedef {ChatMessage.Stored | ChatMessage.Implementation} Card */
/** @typedef {{item: AbilityItem, index: number, roll: string}} Power */
/** @typedef {Use | "power"} Spent  What a slot went on: a hit, or a power of its own. */
/** @typedef {{slot: FreeSlot, roll: string, cap: number | null}} Choice */

/** The key of the press a power of its own has on its ability's row. */
export const SLOT_PRESS = "spell-slot";

const spendsSlot = (/** @type {SpendRow} */ row) => row.type === "resource" && row.resource === "spellSlot" && row.action === "spend";

/**
 * An ability's row that spends a slot on something other than a hit.
 * @param {AbilityItem} item
 * @returns {Power | null}
 */
function ownPower(item) {
  if (item.type !== ITEM_TYPE.ability) return null;
  const rows = effectsOf(item);
  const index = rows.findIndex((row) => spendsSlot(row) && row.target !== "damage" && row.target !== "hp");
  return index === -1 ? null : { item, index, roll: rows[index]?.roll ?? "" };
}

/**
 * The first ability that spends a slot this way, with its row's place and dice for each slot level.
 * @param {Actor.Implementation} actor
 * @param {Use} use
 * @returns {Power | null}
 */
function powerFor(actor, use) {
  for (const item of /** @type {Iterable<AbilityItem>} */ (/** @type {unknown} */ (actor.items))) {
    if (item.type !== ITEM_TYPE.ability) continue;
    const rows = effectsOf(item);
    const index = rows.findIndex((row) => spendsSlot(row) && row.target === use);
    if (index !== -1) return { item, index, roll: rows[index]?.roll ?? "" };
  }
  return null;
}

/**
 * @param {AbilityItem} item
 * @returns {SpendRow[]}
 */
function effectsOf(item) {
  const extras = /** @type {{effects?: SpendRow[]} | undefined} */ (item.getFlag(MODULE_ID, "extras"));
  return Array.from(extras?.effects ?? []);
}

/**
 * The slots an actor has left, the lowest level first.
 * @param {Actor.Implementation} actor
 * @returns {FreeSlot[]}
 */
function freeSlots(actor) {
  const pools = /** @type {Array<{key: string, label: string, slots?: Array<{n: number, max: number, used: number}>}>} */ (/** @type {unknown} */ (poolState(actor)));
  return pools
    .flatMap((pool) => (pool.slots ?? []).map((s) => ({ key: pool.key, label: pool.label, level: s.n, left: s.max - s.used, max: s.max })))
    .filter((s) => s.left > 0)
    .sort((a, b) => a.level - b.level);
}

/**
 * Whether an actor may have a slot to spend: one whose slots this seat has not read yet may.
 * @param {Actor.Implementation} actor
 * @returns {boolean}
 */
const maySpend = (actor) => {
  const pools = /** @type {Array<{slots?: unknown[]}>} */ (/** @type {unknown} */ (poolState(actor)));
  return pools.every(({ slots }) => !slots?.length) || freeSlots(actor).length > 0;
};

/**
 * What a card says of its attack.
 * @param {Card} message
 * @returns {{hit: Hit, chain: Chain, actor: Actor.Implementation | null}}
 */
function readCard(message) {
  const flags = /** @type {Record<string, unknown>} */ (message.flags[MODULE_ID] ?? {});
  const chain = /** @type {Chain} */ (flags[CLEAVE_FLAG] ?? {});
  const hit = /** @type {Hit} */ (flags[ATTACK_APPLY_FLAG] ?? {});
  return { hit, chain, actor: actorOf(chain.attacker) };
}

/**
 * The actor a token's or an actor's uuid names.
 * @param {string | undefined} uuid
 * @returns {Actor.Implementation | null}
 */
function actorOf(uuid) {
  const doc = /** @type {{documentName: string, actor?: Actor.Implementation | null} | null} */ (/** @type {unknown} */ (uuid ? fromUuidSync(uuid) : null));
  if (doc?.documentName === "Token") return doc.actor ?? null;
  return /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (doc));
}

/**
 * What a card says it was spent on, and which card that was.
 * @param {Card} card
 * @returns {{from?: string, use?: string}}
 */
const markOf = (card) => /** @type {{from?: string, use?: string} | undefined} */ (/** @type {unknown} */ (card.flags[MODULE_ID]?.[USE_FLAG])) ?? {};

/**
 * What a card was already spent on, or is itself: a strike's own card takes no second strike.
 * @param {Card} message
 * @returns {Set<string | undefined>}
 */
function usedOn(message) {
  const uses = [markOf(message).use];
  const id = String(message.id);
  for (const card of game.messages) if (markOf(card).from === id) uses.push(markOf(card).use);
  return new Set(uses);
}

/**
 * The uses open on a card: a strike on a melee hit whose target still stands, healing once it is felled, none with no slot left.
 * @param {Card} message
 * @returns {Use[]}
 */
function usesOn(message) {
  const { hit, chain, actor } = readCard(message);
  if (!actor?.isOwner || !hit.targetUuid || hit.turned || chain.fields?.attackType !== "melee" || !maySpend(actor)) return [];
  const spent = usedOn(message);
  /** @type {Use[]} */
  const open = felledBy(hit.result) ? ["hp"] : ["damage"];
  return open.filter((use) => !spent.has(use) && powerFor(actor, use));
}

/**
 * A typed field as trimmed text.
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" || typeof value === "number" ? String(value).trim() : "");

/**
 * The board: which slot, the dice for each of its levels, and the most a healing gives.
 * @param {Power} power
 * @param {Spent} use
 * @param {FreeSlot[]} slots
 * @param {number | null} cap
 * @returns {Promise<Choice | null>}
 */
async function askUse(power, use, slots, cap) {
  const options = slots.map((s, i) => `<option value="${i}">${esc(loc("option", { list: s.label, level: String(s.level), left: String(s.left), max: String(s.max) }))}</option>`).join("");
  /** @type {(name: string, control: string) => string} */
  const group = (name, control) => `<div class="form-group"><label for="acks-extras-slot-use-${name}">${esc(loc(name))}</label>${control}</div>`;
  const content = [
    group("slot", `<select id="acks-extras-slot-use-slot" name="slot">${options}</select>`),
    group("dice", `<input type="text" id="acks-extras-slot-use-dice" name="dice" value="${esc(power.roll)}">`),
    ...(use === "hp" ? [group("cap", `<input type="number" min="0" id="acks-extras-slot-use-cap" name="cap" value="${cap ?? ""}">`)] : []),
  ].join("");
  return askBoard({
    title: power.item.name,
    content,
    read: (valueOf) => {
      const most = textOf(valueOf("cap"));
      return { slot: /** @type {FreeSlot} */ (slots[Number(valueOf("slot"))] ?? slots[0]), roll: textOf(valueOf("dice")), cap: most === "" ? null : Number(most) };
    },
    save: async ({ roll }) => {
      const effects = effectsOf(power.item).map((row, i) => (i === power.index ? { ...row, roll } : row));
      await power.item.update({ [`flags.${MODULE_ID}.extras.effects`]: effects });
    },
  });
}

/**
 * Spend a slot on a card's hit: a click takes the lowest slot left, a right click asks.
 * @param {string} messageId
 * @param {Use} use
 * @param {Event} [event]
 * @returns {Promise<boolean>} whether a slot was spent
 */
async function spendOn(messageId, use, event) {
  const message = game.messages.get(messageId);
  if (!message) return false;
  const { hit, chain, actor } = readCard(message);
  const power = actor && powerFor(actor, use);
  if (!actor || !power || !usesOn(message).includes(use)) return false;
  await classForActorAsync(actor);
  const slots = freeSlots(actor);
  const cap = use === "hp" ? mostOf(actorOf(hit.targetUuid)) : null;
  const [lowest] = slots;
  if (!lowest) {
    notifyGuidance("warn", loc("noSlot", { name: actor.name }));
    return false;
  }
  const said = asksBoard(event) ? await askUse(power, use, slots, cap) : { slot: lowest, roll: power.roll, cap };
  if (!said) return false;
  const formula = multiplyDice(said.roll, said.slot.level);
  if (!formula || !Roll.validate(formula)) {
    notifyGuidance("warn", loc("noDice", { ability: power.item.name }));
    return false;
  }
  const roll = await new Roll(formula).evaluate();
  await adjustPool(actor, said.slot.key, `s${said.slot.level}`, 1);
  const facts = { message, use, actor, power, said, roll, target: chain.targetName ?? "" };
  await (use === "damage" ? postStrike(facts) : healBy(facts));
  return true;
}

/**
 * A creature's full hit points, or null where they are not known.
 * @param {Actor.Implementation | null} actor
 * @returns {number | null}
 */
function mostOf(actor) {
  const { hp } = /** @type {{hp?: {max?: unknown}}} */ (/** @type {unknown} */ (actor?.system ?? {}));
  return typeof hp?.max === "number" && hp.max > 0 ? hp.max : null;
}

/**
 * An ability's press for a slot spent on it, as its row on the sheet draws a use.
 * @param {unknown} ability
 * @returns {Array<{key: string, text: string, tip: string, press: string, out: boolean}>}
 */
export function slotChips(ability) {
  const item = /** @type {AbilityItem} */ (ability);
  if (!ownPower(item)) return [];
  return [{ key: SLOT_PRESS, text: loc("chip"), tip: itemCite(/** @type {never} */ (item)), press: loc("press", { ability: item.name }), out: false }];
}

/**
 * Spend a slot on a power of its own: a click takes the lowest slot left, a right click asks.
 * @param {unknown} holder  the actor
 * @param {string} itemId
 * @param {Event | null} [event]
 * @returns {Promise<boolean>} whether a slot was spent
 */
export async function spendOnPower(holder, itemId, event = null) {
  const actor = /** @type {Actor.Implementation} */ (holder);
  const item = /** @type {AbilityItem | undefined} */ (/** @type {unknown} */ (actor.items.get(itemId)));
  const power = item && ownPower(item);
  if (!actor.isOwner || !power) return false;
  await classForActorAsync(actor);
  const slots = freeSlots(actor);
  const [lowest] = slots;
  if (!lowest) {
    notifyGuidance("warn", loc("noSlot", { name: actor.name }));
    return false;
  }
  const said = asksBoard(event) ? await askUse(power, "power", slots, null) : { slot: lowest, roll: power.roll, cap: null };
  if (!said) return false;
  const formula = multiplyDice(said.roll, said.slot.level);
  if (said.roll && (!formula || !Roll.validate(formula))) {
    notifyGuidance("warn", loc("badDice", { ability: power.item.name }));
    return false;
  }
  const roll = formula ? await new Roll(formula).evaluate() : null;
  await adjustPool(actor, said.slot.key, `s${said.slot.level}`, 1);
  await post({ message: null, use: "power", actor, power, said, roll, target: "" }, { total: String(roll?.total ?? loc("level", { level: String(said.slot.level) })) });
  return true;
}

/** @typedef {{message: Card, use: Use, actor: Actor.Implementation, power: Power, said: Choice, roll: Roll, target: string}} Facts */
/** @typedef {Omit<Facts, "message" | "use" | "roll"> & {message: Card | null, use: Spent, roll: Roll | null}} PostFacts  A power of its own answers no card and may roll nothing. */

/**
 * Post a use's card, marked with the card it was spent on.
 * @param {PostFacts} facts
 * @param {{total: string, lines?: string[], flags?: Record<string, unknown>}} card
 */
async function post({ message, use, actor, power, said, roll, target }, { total, lines = [], flags = {} }) {
  const { postInChatMode } = await import("../lib/roll-audience.mjs");
  const { slot } = said;
  const detail = [loc("spent", { list: slot.label, level: String(slot.level), left: String(slot.left - 1), max: String(slot.max) }), roll ? loc("rolled", { formula: roll.formula, total: String(roll.total) }) : "", itemCite(/** @type {never} */ (power.item))];
  const content = renderRollCard({
    title: power.item.name,
    subtitle: actor.name,
    sections: [{ rows: [{ name: use === "damage" ? target || loc("target") : actor.name, total, detail: detail.filter(Boolean).join(" · ") }] }],
    lines,
  });
  const data = { content, rolls: roll ? [roll] : [], speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }), flags: { [MODULE_ID]: { ...(message ? { [USE_FLAG]: { from: message.id, use } } : {}), ...flags } } };
  await postInChatMode(/** @type {ChatMessage.CreateData} */ (/** @type {unknown} */ (data)));
}

/**
 * The strike's damage, with the Apply of a hit and the first card's cleave.
 * @param {Facts} facts
 */
async function postStrike(facts) {
  const { hit, chain } = readCard(facts.message);
  const { roll } = facts;
  const total = roll.total ?? 0;
  const dice = roll.dice.reduce((n, die) => n + (die.number ?? 0), 0);
  const stamp = { targetUuid: hit.targetUuid, rolled: total, types: ["arcane"], extraordinary: true, dice };
  await post(facts, { total: String(total), flags: { [ATTACK_APPLY_FLAG]: stamp, [CLEAVE_FLAG]: foundry.utils.deepClone(chain) } });
}

/**
 * Heal the attacker, by no more than the cap.
 * @param {Facts} facts
 */
async function healBy(facts) {
  const { actor, said, roll } = facts;
  const { adjustHp, resolveTargets } = await import("../lib/hp.mjs");
  const total = roll.total ?? 0;
  const amount = said.cap === null ? total : Math.min(total, said.cap);
  const [target] = resolveTargets(actor.token ? { tokens: [actor.token] } : { actors: [actor] });
  const [made] = target ? await adjustHp([{ target, amount }], { mode: "heal" }) : [];
  const lines = [
    said.cap === null ? loc("capUnknown") : loc("capLine", { cap: String(said.cap), target: facts.target || loc("target") }),
    made?.ok ? loc("healed", { before: String(made.before), after: String(made.after) }) : loc("notHealed"),
  ];
  await post(facts, { total: String(amount), lines });
}

/**
 * Add the presses a card's owner has to its card.
 * @param {Card} message
 * @param {HTMLElement} html
 */
function onRender(message, html) {
  const body = elementOf(html)?.querySelector(".message-content");
  if (!body) return;
  body.querySelector(`.${BLOCK_CLASS}`)?.remove();
  const uses = usesOn(message);
  const { actor } = readCard(message);
  if (!uses.length || !actor) return;
  const block = el("div", `acks-extras-roll-actions ${BLOCK_CLASS}`);
  for (const use of uses) {
    const button = /** @type {HTMLButtonElement} */ (el("button", "acks-extras-roll-action"));
    button.type = "button";
    button.append(el("i", "fa-solid fa-dice"), ` ${powerFor(actor, use)?.item.name ?? ""}`);
    button.dataset["tooltipText"] = loc(use === "damage" ? "tipDamage" : "tipHp");
    bindCardButton(button, (_button, event) => spendOn(message.id ?? "", use, event), { board: true, spent: Boolean, failed: "a slot spent on a hit failed" });
    block.append(button);
  }
  body.append(block);
}

/**
 * Draw again the card a new one was spent on, so its press goes.
 * @param {Card} message
 */
function onCreate(message) {
  const first = game.messages.get(markOf(message).from ?? "");
  const log = /** @type {{updateMessage: (message: unknown) => Promise<void>} | undefined} */ (/** @type {unknown} */ (ui.chat));
  if (first) void log?.updateMessage(first);
}

/** Put the presses on the attack cards. */
export function installSlotUses() {
  Hooks.on("renderChatMessageHTML", onRender);
  Hooks.on("createChatMessage", onCreate);
}

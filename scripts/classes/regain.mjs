// @ts-check
/* global ChatMessage, foundry, game */
/**
 * The abilities that give a caster back a spent slot (Contemplation, RR p. 109;
 * Spiritual Ritual, RR p. 71): each holds a `resource` row that gains a spell
 * slot each day, and each gives any one spell level back once a day.
 *
 * A click takes the highest level that is spent and not yet given back today;
 * a right click opens the board, where the list and level are chosen, and where
 * a Judge may choose a level already given back. What was given back is stored
 * with its day (`regained`), so a new day needs no reset. The time it takes is the
 * table's to pass.
 */
import { cookbookId, itemCite } from "../lib/library.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { dayOfWorldTime } from "../lib/world-time.mjs";
import { FLAG_CLASSES, LANG_PREFIX, MODULE_ID } from "./constants.mjs";

const REGAIN_PREFIX = `${LANG_PREFIX}.casting.regain`;
const loc = makeLoc(REGAIN_PREFIX);

/** @typedef {{key: string, label: string, level: number, used: number, max: number, again: boolean}} SpentSlot A level with a spent slot; `again` where the ability gave that level back today. */
/** @typedef {{key: string, label: string, slots?: Array<{n: number, max: number, used: number}>}} Pool A tradition as `poolState` gives it. */

/** @typedef {{type?: string, resource?: string, action?: string, frequency?: string}} ResourceRow */

/** @typedef {{id: string | null, type: string, name: string, getFlag: (scope: typeof MODULE_ID, key: "extras") => unknown}} AbilityItem What is read of an ability. */

/** An ability's effect rows. */
const effectsOf = (/** @type {AbilityItem} */ item) => Array.from(/** @type {{effects?: ResourceRow[]} | undefined} */ (item.getFlag(MODULE_ID, "extras"))?.effects ?? []);

/** Whether a row gives a spell slot back each day. */
const givesSlot = (/** @type {ResourceRow} */ row) => row.type === "resource" && row.resource === "spellSlot" && row.action === "gain" && row.frequency === "perDay";

/** The name an ability's levels are stored under: its definition, else the item's id. */
const keyOf = (/** @type {AbilityItem} */ item) => cookbookId(/** @type {never} */ (item)) || String(item.id);

/** The page an ability was read from. */
const citeOf = (/** @type {AbilityItem} */ item) => itemCite(/** @type {never} */ (item));

/**
 * The abilities that give a slot back, each once.
 * @param {Actor.Implementation} actor
 * @returns {AbilityItem[]}
 */
function regainAbilities(actor) {
  /** @type {Map<string, AbilityItem>} */
  const held = new Map();
  for (const item of /** @type {Iterable<AbilityItem>} */ (/** @type {unknown} */ (actor.items))) if (item.type === ITEM_TYPE.ability && !held.has(keyOf(item)) && effectsOf(item).some(givesSlot)) held.set(keyOf(item), item);
  return [...held.values()];
}

/**
 * The levels given back today, as `<ability>:<level>`; none on another day.
 * @param {Actor.Implementation} actor
 * @param {number | null} day
 * @returns {string[]}
 */
function givenToday(actor, day) {
  const stored = /** @type {{regained?: {day?: number | null, levels?: string[]}} | undefined} */ (/** @type {unknown} */ (actor.getFlag(MODULE_ID, FLAG_CLASSES)))?.regained;
  return stored?.day === day ? Array.from(stored.levels ?? []) : [];
}

/**
 * The spent levels an ability may give back, the highest first.
 * @param {Pool[]} pools
 * @param {string} key  the ability's (`keyOf`)
 * @param {string[]} given
 * @returns {SpentSlot[]}
 */
function spentSlots(pools, key, given) {
  return pools
    .flatMap((pool) => (pool.slots ?? []).filter((s) => s.used > 0).map((s) => ({ key: pool.key, label: pool.label, level: s.n, used: s.used, max: s.max, again: given.includes(`${key}:${s.n}`) })))
    .sort((a, b) => b.level - a.level);
}

/**
 * The board: which list and level is given back.
 * @param {string} title
 * @param {SpentSlot[]} slots
 * @returns {Promise<SpentSlot | null>}
 */
async function askSlot(title, slots) {
  const options = slots.map((s, i) => `<option value="${i}">${esc(loc(s.again ? "optionAgain" : "option", { list: s.label, level: String(s.level), used: String(s.used), max: String(s.max) }))}</option>`).join("");
  const at = /** @type {number | null} */ (await askBoard({
    title,
    content: `<div class="form-group"><label for="acks-extras-regain-slot">${esc(loc("slot"))}</label><select id="acks-extras-regain-slot" name="slot">${options}</select></div>`,
    once: { icon: "fa-solid fa-spa", label: loc("give") },
    read: (valueOf) => Number(valueOf("slot")),
  }));
  return at === null ? null : slots[at] ?? null;
}

/**
 * Give one spent slot back by an ability, and say so on a card.
 * @param {Actor.Implementation} actor
 * @param {string} itemId
 * @param {unknown} event  a right click opens the board
 * @param {{pools: Pool[], adjust: (actor: Actor.Implementation, key: string, slot: string, delta: number) => Promise<void>}} casting  the actor's pools and what writes them
 * @returns {Promise<boolean>} whether a slot was given back
 */
async function regainSlot(actor, itemId, event, { pools, adjust }) {
  const item = /** @type {AbilityItem | undefined} */ (/** @type {unknown} */ (actor.items.get(itemId)));
  if (!item) return false;
  const day = dayOfWorldTime(game.time.worldTime);
  const given = givenToday(actor, day);
  const all = spentSlots(pools, keyOf(item), given);
  const fresh = all.filter((s) => !s.again);
  const offered = game.user.isGM ? all : fresh;
  const board = asksBoard(event);
  if (!(board ? offered : fresh).length) {
    notifyGuidance("info", loc(all.length ? "already" : "none", { name: actor.name, ability: item.name }));
    return false;
  }
  const slot = board ? await askSlot(loc("title", { name: actor.name, ability: item.name }), offered) : fresh[0];
  if (!slot) return false;
  await adjust(actor, slot.key, `s${slot.level}`, -1);
  const levels = [...new Set([...given, `${keyOf(item)}:${slot.level}`])];
  await actor.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${FLAG_CLASSES}.regained`]: { day, levels } }));
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor: /** @type {Actor.Stored} */ (actor) }),
    content: renderRollCard({
      title: item.name,
      subtitle: actor.name,
      sections: [{ rows: [{ name: loc("row", { list: slot.label, level: String(slot.level) }), total: loc("left", { left: String(slot.max - slot.used + 1), max: String(slot.max) }), detail: [loc("was", { left: String(slot.max - slot.used), max: String(slot.max) }), citeOf(item)].filter(Boolean).join(" · ") }] }],
      lines: slot.again ? [loc("againLine")] : [],
    }),
  });
  return true;
}

/**
 * The strip's controls, one for each ability that gives a slot back, on a caster with slots.
 * @param {unknown} caster  the actor
 * @param {Pool[]} pools
 * @returns {string} markup, empty where none does or the seat does not own the actor
 */
export function regainHtml(caster, pools) {
  const actor = /** @type {Actor.Implementation} */ (caster);
  if (!actor.isOwner || pools.every((pool) => !pool.slots)) return "";
  return regainAbilities(actor)
    .map((item) => {
      const tip = foundry.utils.escapeHTML([loc("tip", { ability: item.name }), citeOf(item)].filter(Boolean).join(" "));
      return `<a class="acks-extras-classes-regain" data-item="${item.id}" aria-label="${tip}" data-tooltip-text="${tip}"><i class="fa-solid fa-spa" inert></i></a>`;
    })
    .join("");
}

/**
 * Wire the strip's controls: a click gives the slot back, a right click opens the board.
 * @param {unknown} strip  its element
 * @param {unknown} caster  the actor
 * @param {{poolsOf: (actor: Actor.Implementation) => Pool[], adjust: (actor: Actor.Implementation, key: string, slot: string, delta: number) => Promise<void>}} casting
 */
export function wireRegain(strip, caster, { poolsOf, adjust }) {
  const actor = /** @type {Actor.Implementation} */ (caster);
  for (const press of /** @type {NodeListOf<HTMLElement>} */ (/** @type {HTMLElement} */ (strip).querySelectorAll(".acks-extras-classes-regain"))) {
    const regain = (/** @type {Event} */ event) => {
      event.preventDefault();
      event.stopPropagation();
      void regainSlot(actor, press.dataset["item"] ?? "", event, { pools: poolsOf(actor), adjust });
    };
    press.addEventListener("click", regain);
    press.addEventListener("contextmenu", regain);
  }
}

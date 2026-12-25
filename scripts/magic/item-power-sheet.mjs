// @ts-check
/* global foundry, game */
/**
 * A magic item's powers on its item sheet: one group at the end of the Details
 * tab with a line for each power, its Use, and for a seat that may write the
 * item the fields of the power's record (`item-power.mjs`). The spell is a drop
 * of any spell; what a power does of its own is edited on a spell's own sheet,
 * a copy of what the power casts now that Edit makes and points the power at.
 *
 * A seat that is not told of the item's powers (`powerKnown`) reads none.
 */
import { FLAG_SPELL, LANG_PREFIX, MODULE_ID, SPELL_TYPE } from "./constants.mjs";
import { FLAG_MAGIC_ITEM, LIMIT_PERIODS, POWER_ACTIVATION, POWER_SPEND, powersOf } from "./item-power.mjs";
import { carrierOf, DOC_UUID, itemSpell, powerReady } from "./item-spell.mjs";
import { retiredWith } from "./spell-logic.mjs";
import { powerKnown, powerLabel } from "./item-power-use.mjs";
import { gearConcealed } from "../lib/gear-concealment.mjs";
import { installItemGroup } from "../lib/item-sheet-group.mjs";
import { cookbookId } from "../lib/library.mjs";
import { vocabChoices } from "../lib/magic-vocab.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { makeLoc } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";

/** @typedef {import("./item-power.mjs").ItemPower} ItemPower */

const loc = makeLoc(LANG_PREFIX);
const say = (/** @type {string} */ key) => loc(`itemPower.${key}`);

/** The group's class; the template's root carries it. */
const CLS = "acks-extras-item-powers";

/**
 * A menu of keys worded under one lang family.
 * @param {string} family
 * @param {readonly string[]} keys
 * @returns {Record<string, string>}
 */
const worded = (family, keys) => Object.fromEntries(keys.map((key) => [key, say(`${family}.${key || "none"}`)]));

const periods = () => ({ "": "", ...worded("period", LIMIT_PERIODS) });

/**
 * The fields of a power, in the order the sheet lists them: the path in its
 * record and, for a menu, its choices. A field with none is typed. The menu of
 * makers offers the one the power names and the item's bearer.
 * @param {Item.Stored} item
 * @param {ItemPower} power
 * @returns {{path: string, choices?: Record<string, string>, number?: boolean, check?: boolean}[]}
 */
const fields = (item, power) => [
  { path: "name" },
  { path: "mode", choices: worded("mode", ["normal", "reversed"]) },
  { path: "activation", choices: worded("activation", Object.values(POWER_ACTIVATION)) },
  { path: "spend", choices: worded("spend", Object.values(POWER_SPEND)) },
  { path: "cost", number: true },
  { path: "limit.count", number: true },
  { path: "limit.per", choices: periods() },
  { path: "limit.cooldown.count", number: true },
  { path: "limit.cooldown.per", choices: periods() },
  { path: "casterLevel", number: true },
  { path: "invocationLevel", number: true },
  { path: "maker", choices: { "": say("maker.none"), ...Object.fromEntries([power.maker, item.parent?.uuid ?? ""].filter(Boolean).map((uuid) => [uuid, fromUuidSync(uuid)?.name ?? uuid])) } },
  { path: "bonus", number: true },
  { path: "saveAs", choices: { "": "", ...vocabChoices("saveCategory") } },
  { path: "cap.dice" },
  { path: "cap.unit", choices: { "": "", ...vocabChoices("timeUnit") } },
  { path: "list", check: true },
];

/**
 * What the group draws; null for a seat it has nothing to show.
 * @param {Item.Stored} item
 */
function model(item) {
  if (gearConcealed(item)) return null;
  const editable = !item.compendium?.locked && item.isOwner;
  const powers = powersOf(item).filter((power) => powerKnown(item, power));
  if (!powers.length && !game.user.isGM) return null;
  return {
    editable,
    usable: Boolean(item.parent) && item.isOwner,
    powers: powers.map((power) => {
      const name = powerLabel(item, power);
      return {
        key: power.key,
        name,
        useLabel: loc("itemPower.useNamed", { name }),
        editLabel: loc("itemPower.editNamed", { name }),
        removeLabel: loc("itemPower.removeNamed", { name }),
        fields: fields(item, power).map(({ path, ...field }) => ({ ...field, path, label: say(`field.${path}`), tip: say(`tip.${path}`), value: foundry.utils.getProperty(power, path) ?? "" })),
      };
    }),
  };
}

/**
 * @param {Item.Stored} item
 * @param {object[]} powers
 * @param {string[]} [retired]
 * @returns {Promise<unknown>}
 */
function writePowers(item, powers, retired) {
  const path = `flags.${MODULE_ID}.${FLAG_MAGIC_ITEM}`;
  /** @type {Record<string, unknown>} */
  const update = { [`${path}.powers`]: powers, ...(retired ? { [`${path}.retired`]: retired } : {}) };
  return item.update(update);
}

/**
 * Write the item's powers back with one changed, or without it. The changed one
 * is a hand's from then on, and an imported one taken off is listed as retired,
 * so a repair writes neither back.
 * @param {Item.Stored} item
 * @param {string} key
 * @param {((power: ItemPower) => void)|null} change  null takes the power off
 * @returns {Promise<unknown>}
 */
function writePower(item, key, change) {
  const powers = foundry.utils.deepClone(powersOf(item));
  const at = powers.findIndex((power) => power.key === key);
  const power = powers[at];
  if (!power) return Promise.resolve();
  if (change) {
    change(power);
    power.origin = "";
    return writePowers(item, powers);
  }
  powers.splice(at, 1);
  const retired = /** @type {string[]|undefined} */ (foundry.utils.getProperty(item, `flags.${MODULE_ID}.${FLAG_MAGIC_ITEM}.retired`));
  return writePowers(item, powers, retiredWith(retired, power));
}

/** The letters of a new power's key. */
const KEY_LENGTH = 8;

/**
 * Add a blank power.
 * @param {Item.Stored} item
 * @returns {Promise<unknown>}
 */
const addPower = (item) => writePowers(item, [...powersOf(item), { key: `_${foundry.utils.randomID(KEY_LENGTH)}` }]);

/**
 * @param {Item.Stored|null} doc
 * @returns {Promise<unknown>|undefined}
 */
const openSheet = (doc) => /** @type {{render: (options: object) => Promise<unknown>}|null|undefined} */ (/** @type {unknown} */ (doc?.sheet))?.render({ force: true });

/**
 * Open what a power casts on its own spell sheet. A spell of the library, or a
 * power with figures of its own, is first copied into the world and the power
 * pointed at the copy, so the library's spell stays as it was.
 * @param {Item.Stored} item
 * @param {string} key
 */
async function editSpell(item, key) {
  const power = powersOf(item).find((p) => p.key === key);
  if (!power) return;
  await powerReady(power);
  const own = Object.keys(power.extras).length > 0;
  if (DOC_UUID.test(power.spell) && !own) {
    const doc = /** @type {Item.Stored|null} */ (await fromUuid(power.spell));
    await openSheet(doc);
    return;
  }
  const spell = itemSpell(carrierOf(item), power);
  const { [FLAG_SPELL]: flag } = /** @type {Record<string, object>} */ (spell.flags[MODULE_ID]);
  const data = { name: spell.name, type: SPELL_TYPE, img: spell.img, system: foundry.utils.deepClone(/** @type {{toObject?: () => object}} */ (spell.system).toObject?.() ?? {}), flags: { [MODULE_ID]: { [FLAG_SPELL]: foundry.utils.deepClone(flag) } } };
  const made = /** @type {Item.Stored|undefined} */ (await getDocumentClass("Item").create(/** @type {never} */ (data)));
  if (!made) return;
  await writePower(item, key, (p) => Object.assign(p, { spell: made.uuid, extras: {} }));
  await openSheet(made);
}

/**
 * Point a power at a dropped spell.
 * @param {Item.Stored} item
 * @param {string} key
 * @param {DragEvent} event
 */
async function dropSpell(item, key, event) {
  const data = /** @type {{type?: string, uuid?: string}} */ (foundry.applications.ux.TextEditor.implementation.getDragEventData(event));
  const spell = data.uuid ? /** @type {Item.Stored|null} */ (await fromUuid(data.uuid)) : null;
  if (spell?.documentName !== "Item" || spell.type !== SPELL_TYPE) {
    notifyGuidance("warn", say("notSpell"));
    return;
  }
  await writePower(item, key, (power) => Object.assign(power, { spell: cookbookId(spell) || spell.uuid }));
}

/** @type {Record<string, (item: Item.Stored, key: string, event: Event) => unknown>} The press each control's `data-item-power` names. */
const PRESSES = {
  use: (item, key, event) => /** @type {{use: (options: object) => unknown}} */ (/** @type {unknown} */ (item)).use({ powerKey: key, event }),
  add: (item) => addPower(item),
  edit: (item, key) => editSpell(item, key),
  remove: (item, key) => writePower(item, key, null),
};

/**
 * The powers whose fields stand open, by item uuid and key, so a write's redraw leaves them open.
 * @type {Set<string>}
 */
const opened = new Set();

/**
 * Bind a built group's controls to the item.
 * @param {HTMLElement} group
 * @param {Item.Stored} item
 */
function wire(group, item) {
  /** @type {(control: HTMLElement) => string} */
  const keyOf = (control) => control.closest("[data-power]")?.getAttribute("data-power") ?? "";
  /** @type {(press: unknown) => void} */
  const settle = (press) => {
    Promise.resolve(press).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | an item power press failed`, error);
    });
  };
  for (const control of /** @type {NodeListOf<HTMLElement>} */ (group.querySelectorAll("[data-item-power]"))) {
    const press = PRESSES[control.dataset["itemPower"] ?? ""];
    control.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      settle(press?.(item, keyOf(control), event));
    });
    // A right click on Use opens the cast's whole window.
    if (control.dataset["itemPower"] === "use") {
      control.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        settle(press?.(item, keyOf(control), event));
      });
    }
  }
  for (const input of /** @type {NodeListOf<HTMLInputElement|HTMLSelectElement>} */ (group.querySelectorAll("[data-field]"))) {
    input.addEventListener("change", (event) => {
      event.stopPropagation();
      const value = input.matches("[type=checkbox]") ? /** @type {HTMLInputElement} */ (input).checked : input.value;
      settle(writePower(item, keyOf(input), (power) => foundry.utils.setProperty(power, input.dataset["field"] ?? "", value)));
    });
  }
  for (const details of /** @type {NodeListOf<HTMLDetailsElement>} */ (group.querySelectorAll("details"))) {
    const id = powerIdOf(item, keyOf(details));
    details.open = opened.has(id);
    details.addEventListener("toggle", () => (details.open ? opened.add(id) : opened.delete(id)));
  }
  for (const zone of /** @type {NodeListOf<HTMLElement>} */ (group.querySelectorAll("[data-spell-drop]"))) {
    zone.addEventListener("drop", (event) => {
      event.preventDefault();
      event.stopPropagation();
      settle(dropSpell(item, keyOf(zone), event));
    });
  }
}

/**
 * @param {Item.Stored} item
 * @param {string} key
 * @returns {string}
 */
const powerIdOf = (item, key) => `${item.uuid} ${key}`;

/** Keep the powers group on every open sheet of an item that can hold one. */
export function installItemPowerSheet() {
  installItemGroup({ cls: CLS, template: `modules/${MODULE_ID}/templates/magic/item-powers.hbs`, types: [ITEM_TYPE.item, ITEM_TYPE.weapon, ITEM_TYPE.armor], model, wire });
}

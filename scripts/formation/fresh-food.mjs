// @ts-check
/** Which provisions are fresh food (RR p. 321): the hand's word on an item's Provision fields first, then what the item is. */
import { flagOf } from "./provisions.mjs";

/** Cookbook id of the imported rations that keep, which are no fresh food. */
const KEPT_IDENTITY = "def.equip.rationsIron";

/**
 * One field of an item's module flag.
 * @param {object} item
 * @param {string} key
 * @param {string} field
 * @returns {unknown}
 */
function flagField(item, key, field) {
  const flag = /** @type {unknown} */ (flagOf(item, key));
  return flag !== null && typeof flag === "object" ? /** @type {unknown} */ (Reflect.get(flag, field)) : undefined;
}

/**
 * Whether what a provision item holds is fresh food.
 * @param {unknown} held
 * @returns {boolean}
 */
export function isFresh(held) {
  const item = /** @type {{name?: string}} */ (held);
  const said = flagField(item, "provision", "fresh");
  if (typeof said === "boolean") return said;
  return flagField(item, "cookbook", "id") !== KEPT_IDENTITY && !/\biron\b/iu.test(item.name ?? "");
}

/** The Fresh control's two answers; an empty value is "as it reads". */
const FRESH_WORDS = Object.freeze({ yes: true, no: false });

/**
 * The Fresh control's choices for an item, the one that stands marked.
 * @param {object} item
 * @param {(key: string, data?: object) => string} t
 * @returns {{value: string, label: string, on: boolean}[]}
 */
export function freshOptions(item, t) {
  const said = flagField(item, "provision", "fresh");
  const words = Object.entries(FRESH_WORDS);
  const reads = t("itemSheet.provision.freshIs.reads", { is: t(`itemSheet.provision.freshIs.${isFresh(item) ? "yes" : "no"}`) });
  return [
    { value: "", label: reads, on: typeof said !== "boolean" },
    ...words.map(([value, is]) => ({ value, label: t(`itemSheet.provision.freshIs.${value}`), on: is === said })),
  ];
}

/**
 * What the Fresh control's answer stores: nothing where it is left as it reads.
 * @param {unknown} answer
 * @returns {{fresh?: boolean}}
 */
export function freshSaid(answer) {
  if (typeof answer === "boolean") return { fresh: answer };
  return answer === "yes" || answer === "no" ? { fresh: FRESH_WORDS[answer] } : {};
}

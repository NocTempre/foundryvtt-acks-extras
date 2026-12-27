// @ts-check
/** One method of a configured document class, wrapped for this module. */
import { MODULE_ID } from "./constants.mjs";

/** @typedef {(...args: unknown[]) => unknown} Method */

/**
 * Wrap one method of the class `CONFIG[document].documentClass` names, through
 * libWrapper where it is present and by patching the prototype where it is
 * not. A registration that fails costs that one method its wrapper and
 * nothing else.
 *
 * @param {"Actor" | "ActiveEffect" | "Adventure"} document
 * @param {string} name
 * @param {(this: never, wrapped: Method, ...args: never[]) => unknown} wrapper  called with the document as `this`
 * @param {"WRAPPER" | "MIXED"} [type]  libWrapper's wrapper type; "MIXED" lets a wrapper that returns without calling `wrapped` stand
 */
export function wrapDocumentMethod(document, name, wrapper, type = "WRAPPER") {
  const config = /** @type {{ documentClass?: { prototype?: Record<string, Method | undefined> } } | undefined} */ (/** @type {unknown} */ (CONFIG[document]));
  const proto = config?.documentClass?.prototype;
  const core = proto?.[name];
  if (!proto || typeof core !== "function") {
    console.warn(`${MODULE_ID} | ${name} not found on the ${document} class, so it is left unwrapped.`);
    return;
  }
  try {
    const { libWrapper } = /** @type {{ libWrapper?: { register?: Method } }} */ (/** @type {unknown} */ (globalThis));
    if (libWrapper?.register) {
      libWrapper.register(MODULE_ID, `CONFIG.${document}.documentClass.prototype.${name}`, wrapper, type);
      return;
    }
    /**
     * @this {unknown}
     * @param {unknown[]} args
     * @returns {unknown}
     */
    proto[name] = function wrapped(...args) {
      return Reflect.apply(wrapper, this, [(/** @type {unknown[]} */ ...inner) => Reflect.apply(core, this, inner), ...args]);
    };
  } catch (error) {
    console.error(`${MODULE_ID} | could not wrap ${name} on the ${document} class`, error);
  }
}

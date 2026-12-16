// @ts-check
/* global foundry, game */
/**
 * Core patch: a seat that may not modify settings no longer sends the system's
 * welcome-version write.
 *
 * The `acks` system's `displayWelcomeMessage`, called from its `ready` handler,
 * stores the running system version in the world setting
 * `acks.welcomeMessageVersion` on every seat whose stored value is absent or
 * older, unawaited, and then shows the welcome dialog. A world setting is
 * written by users allowed `SETTINGS_MODIFY`; the server refuses anyone else's
 * write and the refusal lands in that seat's console. The wrapper answers that one
 * write from a seat without the permission with the stored value (or its Setting
 * document, for the `document` option) and sends nothing: no request, no relay
 * through another client, no socket. Every other call to `ClientSettings#set`
 * reaches Foundry unchanged.
 *
 * This file is the one owner of `ClientSettings#set`; no other patch in the
 * family wraps it. It follows Foundry's own permission, the check the server
 * applies to a world setting, and invents none: the permission is read from
 * `game.user` at each call, never cached, and covers both a stored setting
 * (an update) and a setting not yet stored (a create).
 *
 * A Player sees the welcome dialog on each load until a user allowed to modify
 * settings has loaded the world on that system version, and no error is logged.
 * Once the system guards its own write, no seat without the permission reaches
 * the match and the wrapper never fires.
 */
import { MODULE_ID } from "../constants.mjs";

/** The wrapped method's path, as libWrapper takes it. */
const TARGET = "foundry.helpers.ClientSettings.prototype.set";

/** The system's namespace and the key it stores its welcome version under. */
const SYSTEM_NAMESPACE = "acks";
const WELCOME_KEY = "welcomeMessageVersion";

/** Whether this wrapper is already in place, so a second install adds no layer. */
let installed = false;

/** @typedef {{register: (owner: string, path: string, wrapper: (...args: never[]) => unknown, kind: "MIXED" | "WRAPPER") => unknown}} LibWrapper */
/** @typedef {{document?: boolean}} SetOptions */
/** @typedef {(namespace: string, key: string, value: unknown, options?: SetOptions) => Promise<unknown>} SetSetting */
/** @typedef {(namespace: string, key: string, options?: SetOptions) => unknown} GetSetting */
/** @typedef {{set?: SetSetting, get?: GetSetting}} SettingsProto */

/**
 * The libWrapper API, or undefined where the module is not active.
 * @returns {LibWrapper | undefined}
 */
function libWrapperApi() {
  return /** @type {{libWrapper?: LibWrapper}} */ (globalThis).libWrapper;
}

/**
 * The seat's user, or null before the game has one.
 * @returns {typeof game.user | null}
 */
function seatUser() {
  return typeof game === "undefined" ? null : game.user;
}

/**
 * The settings class's prototype, or undefined where core does not expose it.
 * @returns {SettingsProto | undefined}
 */
function settingsProto() {
  /** @type {{helpers?: {ClientSettings?: {prototype?: object}}} | undefined} */
  const core = typeof foundry === "undefined" ? undefined : foundry;
  return /** @type {SettingsProto | undefined} */ (core?.helpers?.ClientSettings?.prototype);
}

/**
 * Whether a `set` call is the system's welcome-version write from a seat that may not write a setting.
 * @param {string} namespace
 * @param {string} key
 * @returns {boolean}
 */
function isRefusedWelcomeWrite(namespace, key) {
  return namespace === SYSTEM_NAMESPACE && key === WELCOME_KEY && !seatUser()?.can("SETTINGS_MODIFY");
}

/**
 * MIXED form: the refused welcome-version write resolves to what `set` would
 * return for the stored value, read at call time; anything else is Foundry's.
 * @this {{get: GetSetting}}
 * @param {SetSetting} wrapped
 * @param {string} namespace
 * @param {string} key
 * @param {unknown} value
 * @param {SetOptions} [options]
 * @returns {Promise<unknown>}
 */
function onSet(wrapped, namespace, key, value, options) {
  if (!isRefusedWelcomeWrite(namespace, key)) return wrapped(namespace, key, value, options);
  return Promise.resolve(this.get(namespace, key, { document: Boolean(options?.document) }));
}

/**
 * Install at `init`: the system's `ready` handler makes the write, so `ready`
 * is too late. Settingless and unconditional; it never throws, and a missing
 * `ClientSettings` warns once and stands down.
 */
export function installWelcomeVersionPatch() {
  if (installed) return;
  const proto = settingsProto();
  if (typeof proto?.set !== "function" || typeof proto.get !== "function") {
    console.warn(`${MODULE_ID} | no ClientSettings#set to wrap; a Player's welcome-version write still reaches the server.`);
    return;
  }
  installed = true;
  const lib = libWrapperApi();
  if (lib?.register) {
    lib.register(MODULE_ID, TARGET, onSet, "MIXED");
  } else {
    const original = proto.set;
    /**
     * @this {{get: GetSetting}}
     * @param {Parameters<SetSetting>} args
     * @returns {Promise<unknown>}
     */
    proto.set = function set(...args) {
      return onSet.call(this, (...a) => original.apply(this, a), ...args);
    };
  }
}

// @ts-check
/**
 * The system's roll vocabulary, answered without touching Foundry's
 * deprecated accessors.
 *
 * The `acks` system builds its roll dialog from `CONFIG.Dice.rollModes`, opens
 * it on the `core.rollMode` client setting, and compares the chosen value to
 * the legacy keys (`gmroll`, `blindroll`, `selfroll`) to decide who a card is
 * whispered to. Its combat roll reads the same setting and hands it to
 * `Roll#toMessage` as `rollMode`. Core 14 still answers all three, each with a
 * console deprecation warning per read, by mapping `CONFIG.ChatMessage.modes`
 * and `core.messageMode` back to the legacy keys. A span answers the same reads
 * itself for the length of one of the system's rolls, so core's accessors are
 * never read. There are two kinds:
 *
 * - `withLegacyRollModes` (dice): `CONFIG.Dice.rollModes` holds a plain object
 *   of the four legacy keys for the synchronous call, which is where the
 *   system reads it, and `game.settings.get("core", "rollMode")` answers
 *   `core.messageMode` mapped to its legacy key. The legacy keys are required:
 *   the system's own comparisons match them, and a current key (`gm`) would
 *   whisper to nobody.
 * - `withUnsetRollMode` (combat): `game.settings.get("core", "rollMode")`
 *   answers an empty string. The system passes the answer to `toMessage` as its
 *   `rollMode` option, and core warns on any truthy one; with none, core
 *   applies `core.messageMode` itself.
 *
 * The setting answer is held until the call's promise settles, because the
 * system reads it again after awaiting. A roll that opens the system's dialog
 * settles when the dialog closes, pressed or dismissed (`DialogV2` resolves
 * null on close), so no answer outlives its roll. Spans share one override, held
 * by a count of open spans of each kind: while any dice span is open the
 * answer is the legacy key, because a dice read answered empty would post a
 * private roll in public; the answer is empty only while every open span is a
 * combat one. The last span out puts `get` back exactly as it was. Every other
 * key, and a read asking for the Setting document, passes through with its
 * arguments.
 *
 * Both are no-ops where core no longer has the property.
 *
 * Remove when the system reads `CONFIG.ChatMessage.modes` and
 * `core.messageMode` (its roll dialog and its roll posting), or when core 16
 * drops the two accessors.
 */

/** @typedef {[namespace: string, key: string, options?: {document?: boolean}]} SettingsGetArgs */

/** @typedef {(this: unknown, ...args: SettingsGetArgs) => unknown} SettingsGet  `game.settings.get` as this patch calls and replaces it. */

/** @typedef {{get?: SettingsGet}} SettingsHost  `game.settings`, whose `get` this patch replaces and may remove. */

/** @typedef {{own: boolean, original: SettingsGet, active: boolean, answering: SettingsGet}} Override  The override while any span is open. */

/** @typedef {{label: string}} ModeEntry  One chat mode of `CONFIG.ChatMessage.modes`. */

/** @typedef {"public" | "gm" | "blind" | "self"} ChatMode  The current chat modes the legacy keys stand for. */

/** @typedef {{ChatMessage?: {modes?: Partial<Record<ChatMode, ModeEntry>>}, Dice?: {rollModes?: unknown}}} ConfigView  The parts of `CONFIG` this patch reads and swaps. */

/**
 * The current mode each legacy key stands for.
 * @type {Readonly<Record<string, ChatMode>>}
 */
const CURRENT_OF_LEGACY = Object.freeze({ publicroll: "public", gmroll: "gm", blindroll: "blind", selfroll: "self" });

/**
 * The system's key for each of core's current chat modes.
 * @type {Readonly<Record<string, string>>}
 */
const LEGACY_KEY = Object.freeze({ public: "publicroll", gm: "gmroll", blind: "blindroll", self: "selfroll" });

/**
 * The legacy key for a current mode; a mode with no legacy spelling answers as itself.
 * @param {unknown} mode
 * @returns {unknown}
 */
function legacyKey(mode) {
  return typeof mode === "string" ? (LEGACY_KEY[mode] ?? mode) : mode;
}

/** Nesting depth of the synchronous swap of `CONFIG.Dice.rollModes`. */
let rollModesDepth = 0;
/** @type {unknown} The original `CONFIG.Dice.rollModes` while the swap is held. */
let originalRollModes = null;

/** Spans whose promise has not settled, by kind. */
const open = { dice: 0, unset: 0 };
/** @type {Override | null} */
let held = null;

/**
 * The plain object the system's dialog lists: the four legacy keys, each
 * carrying its mode's label. Built from `CONFIG.ChatMessage.modes` alone.
 * @returns {Record<string, ModeEntry>}
 */
function plainRollModes() {
  /** @type {ConfigView | undefined} */
  const config = typeof CONFIG === "undefined" ? undefined : CONFIG;
  const modes = config?.ChatMessage?.modes ?? {};
  /** @type {Record<string, ModeEntry>} */
  const plain = {};
  for (const [legacy, current] of Object.entries(CURRENT_OF_LEGACY)) {
    const mode = modes[current];
    if (!mode) continue;
    const entry = { ...mode };
    // Code that stringifies an entry gets its label, as before core 13 changed them to objects.
    Object.defineProperty(entry, "toString", { value: () => entry.label, enumerable: false });
    plain[legacy] = entry;
  }
  return plain;
}

/**
 * `game.settings` as this patch uses it, or undefined where there is no game yet. Core's `get` is typed
 * for registered keys only; the patch hands every read on to it unchanged, so it is held as taking any.
 * @returns {SettingsHost | undefined}
 */
function settingsHost() {
  return typeof game === "undefined" ? undefined : /** @type {SettingsHost} */ (game.settings);
}

/**
 * Take one open span of `kind`; false where `game.settings.get` is not there to override.
 * @param {"dice" | "unset"} kind
 * @returns {boolean}
 */
function holdSetting(kind) {
  const settings = settingsHost();
  if (typeof settings?.get !== "function") return false;
  if (!held) {
    /**
     * The `game.settings.get` stand-in: answers `core.rollMode` while a span is open, everything else is core's.
     * @this {unknown}
     * @param {SettingsGetArgs} args
     * @returns {unknown}
     */
    function answering(...args) {
      const [namespace, key, options] = args;
      if (state.active && namespace === "core" && key === "rollMode" && !options?.document) {
        if (open.dice === 0) return "";
        return legacyKey(state.original.call(this, "core", "messageMode"));
      }
      return state.original.apply(this, args);
    }
    /** @type {Override} */
    const state = { own: Object.hasOwn(settings, "get"), original: settings.get, active: true, answering };
    held = state;
    settings.get = answering;
  }
  open[kind] += 1;
  return true;
}

/**
 * Give back one open span of `kind`; the last one out restores `get`.
 * @param {"dice" | "unset"} kind
 */
function releaseSetting(kind) {
  open[kind] -= 1;
  if (open.dice + open.unset > 0) return;
  const state = held;
  held = null;
  if (!state) return;
  state.active = false;
  const settings = settingsHost();
  // Another owner of `get` that wrapped ours stays in place; ours is then a pass-through.
  if (settings?.get === state.answering) {
    if (state.own) settings.get = state.original;
    else delete settings.get;
  }
}

/**
 * Whether a value is a promise or thenable.
 * @param {unknown} value
 * @returns {value is PromiseLike<unknown>}
 */
function isThenable(value) {
  return (typeof value === "object" || typeof value === "function") && value !== null && "then" in value && typeof value.then === "function";
}

/**
 * One span: run `call`, hold the setting answer until its promise settles.
 * `swap` also holds the plain `CONFIG.Dice.rollModes` for the synchronous call.
 * @template T
 * @param {"dice" | "unset"} kind
 * @param {boolean} swap
 * @param {() => T} call
 * @returns {T}
 */
function span(kind, swap, call) {
  /** @type {ConfigView | undefined} */
  const config = typeof CONFIG === "undefined" ? undefined : CONFIG;
  const dice = config?.Dice;
  const swapping = swap && dice !== undefined && "rollModes" in dice && rollModesDepth === 0;
  const got = holdSetting(kind);
  if (swapping) {
    originalRollModes = dice.rollModes;
    dice.rollModes = plainRollModes();
  }
  if (swap) rollModesDepth += 1;
  /** @type {T} */
  let result;
  try {
    result = call();
  } catch (error) {
    if (got) releaseSetting(kind);
    throw error;
  } finally {
    if (swap) rollModesDepth -= 1;
    if (swapping) {
      dice.rollModes = originalRollModes;
      originalRollModes = null;
    }
  }
  if (!got) return result;
  if (!isThenable(result)) {
    releaseSetting(kind);
    return result;
  }
  // Released on a detached chain, so the caller's promise and its rejection are untouched.
  const release = () => {
    releaseSetting(kind);
  };
  void Promise.resolve(result).then(release, release);
  return result;
}

/**
 * Run one of the system's dice rolls with the legacy roll vocabulary answered.
 *
 * @template T
 * @param {() => T} run the call into the system's roll; called once, synchronously
 * @returns {T} what `run` returns, unchanged: a rejection reaches the caller as it was
 */
export function withLegacyRollModes(run) {
  return span("dice", true, run);
}

/**
 * Run the system's combat roll with its `core.rollMode` read answered empty, so
 * the `toMessage` it feeds carries no `rollMode` and core applies
 * `core.messageMode` itself.
 *
 * @template T
 * @param {() => T} run the call into the system's roll; called once, synchronously
 * @returns {T} what `run` returns, unchanged: a rejection reaches the caller as it was
 */
export function withUnsetRollMode(run) {
  return span("unset", false, run);
}

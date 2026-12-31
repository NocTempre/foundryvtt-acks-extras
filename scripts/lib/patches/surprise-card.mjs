// @ts-check
/* global game, Hooks, ChatMessage, ui */
/**
 * Core patch: the Surprise Matrix's results, gathered onto ONE chat card.
 *
 * Core's `SurpriseMatrix` posts a separate `ChatMessage` per combatant. This
 * replaces the pile with a single card carrying a Monsters table and an
 * Adventurers table, name / total / result.
 *
 * The roll is still core's — the matrix cell, modifier stack, threshold and
 * `surprised` status are the system's and unreachable besides (a minified
 * bundle with no exports). The seam is presentation only, in three moves:
 * (1) `renderApplicationV2` hands over a live instance, and the instance's
 * `rollSurprise` action is swapped for a wrapper that still calls core's;
 * (2) while core's handler runs, a scoped `preCreateChatMessage` hook captures
 * and blocks the per-combatant messages, reading each one's total and verdict
 * back out of its own localized template (`resultReaders`); (3) the captured
 * rows post as one card.
 *
 * Privacy is preserved by splitting, not widening: core whispers a hidden
 * monster's result to the Judges, so those rows go to a second, GM-only card.
 * See docs/lib/DECISIONS.md, "Surprise results consolidate onto one card".
 */
import { MODULE_ID, LANG_PREFIX } from "../constants.mjs";
import { makeLoc } from "../util.mjs";
import { renderRollCard } from "../roll-card.mjs";
import { withSurpriseConditions } from "../status-effects.mjs";
import { notifyFault, notifyGuidance } from "../notify.mjs";
import { isRecord } from "../sheet-rows.mjs";

/** @typedef {import("../roll-card.mjs").RollCardRow} RollCardRow */

const loc = makeLoc(LANG_PREFIX);

/** World setting: off restores core's one-message-per-combatant behaviour. */
export const SETTING_SURPRISE_CARD = "surpriseCard";

/**
 * The two messages core can post per combatant. Order matters only in that
 * `surprised` is tested first — the strings are distinct, but a translation
 * that made one a prefix of the other would otherwise resolve the wrong way.
 */
const RESULT_KEYS = [
  { key: "ACKS.surprise.surprised", surprised: true },
  { key: "ACKS.surprise.notsurprised", surprised: false },
];

/**
 * Sentinels stood into the i18n template to find where its data landed. Control
 * characters, so no translation of either string can hold one by accident.
 */
const TOTAL_MARK = String.fromCharCode(1);
const FORMULA_MARK = String.fromCharCode(2);

/**
 * @param {string} s
 * @returns {string}
 */
const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");

/** @typedef {"monsters" | "adventurers"} Group The two sides of the matrix. */
/** @typedef {"hostile" | "neutral" | "secret" | "friendly"} PoolKey A disposition pool of the matrix. */
/** @typedef {{id?: string, name?: string, token?: {id?: string} | null, actor?: SleeperActor | null}} PoolCombatant */
/** @typedef {{id?: string, system?: {surprise?: unknown}, statuses?: Set<string>, toggleStatusEffect?: (id: string, options: {active: boolean}) => Promise<unknown>}} SleeperActor */
/** @typedef {Partial<Record<PoolKey, (PoolCombatant | null | undefined)[]>>} Pools */
/** @typedef {{rx: RegExp, surprised: boolean}} ResultReader */
/** @typedef {{group: Group, name: string, total: string, formula: string, surprised: boolean, asleep: boolean, whisper: unknown[]}} SurpriseRow One captured result; `whisper` holds the recipients core named, passed on as sent. */
/** @typedef {string[]} Whisper The recipients of a message as Foundry types its field; core may name user documents, which the field cleans to ids. */
/** @typedef {(this: SurpriseApp, event: Event, target: HTMLElement) => unknown} RollHandler */
/** @typedef {RollHandler & {"acks-extras"?: boolean}} RollAction core's `rollSurprise`, or the wrapper standing for it */
/** @typedef {{options: {classes: string[], pools?: Pools, actions: {rollSurprise: RollAction}}}} SurpriseApp The Surprise Matrix instance. */
/** @typedef {{author?: unknown, speaker?: unknown, content?: unknown, whisper?: unknown}} ChatData A chat message's data as the capture reads it. */

/**
 * Readers that pull `{result}` and `{formula}` back out of a rendered core
 * message, built from the very template that rendered it — sentinels in place
 * of the data say where in the sentence the two values sit. Returns null when
 * a template carries no `{result}` at all, the pre-flight for standing the
 * patch down rather than blocking output it cannot reproduce. See
 * docs/lib/DECISIONS.md, "Surprise results consolidate onto one card".
 * @returns {ResultReader[] | null}
 */
function resultReaders() {
  /** @type {ResultReader[]} */
  const readers = [];
  for (const { key, surprised } of RESULT_KEYS) {
    const probe = game.i18n.format(key, { result: TOTAL_MARK, formula: FORMULA_MARK });
    if (!probe.includes(TOTAL_MARK)) return null;
    const pattern = escapeRx(probe)
      .replace(TOTAL_MARK, "(-?\\d+)")
      .replace(FORMULA_MARK, "([\\s\\S]*)");
    readers.push({ rx: new RegExp(`^${pattern}$`, "u"), surprised });
  }
  return readers;
}

/**
 * Which side of the matrix each combatant is on, and by which id a chat speaker
 * will name them.
 *
 * Both ids are indexed because `ChatMessage.getSpeaker` fills `token` for a
 * combatant with a token on the canvas and leaves it null otherwise; the token
 * id is looked up first because unlinked duplicates ("Goblin #1", "Goblin #2")
 * share one actor id and only the token id tells them apart.
 * @param {Pools | null | undefined} pools
 * @returns {{byToken: Map<string, Group>, byActor: Map<string, Group>}}
 */
function groupIndex(pools) {
  /** @type {Map<string, Group>} */
  const byToken = new Map();
  /** @type {Map<string, Group>} */
  const byActor = new Map();
  /**
   * @param {Pools[PoolKey]} combatants
   * @param {Group} group
   */
  const add = (combatants, group) => {
    for (const combatant of combatants ?? []) {
      if (combatant?.token?.id) byToken.set(combatant.token.id, group);
      if (combatant?.actor?.id && !byActor.has(combatant.actor.id)) byActor.set(combatant.actor.id, group);
    }
  };
  // Core rolls the hostile, neutral and secret pools as one "monsters" side.
  add(pools?.hostile, "monsters");
  add(pools?.neutral, "monsters");
  add(pools?.secret, "monsters");
  add(pools?.friendly, "adventurers");
  return { byToken, byActor };
}

/**
 * The lang key of one row's outcome.
 * @param {SurpriseRow} row
 * @returns {string}
 */
function outcomeOf({ asleep, surprised }) {
  if (asleep) return "surprise.asleep";
  return surprised ? "surprise.surprised" : "surprise.notSurprised";
}

/**
 * The whole card for one audience, or "" when that audience has no rows,
 * rendered through the shared `renderRollCard` (lib/roll-card.mjs). See
 * docs/lib/DECISIONS.md, "`neutral` is a third emphasis, not a missing
 * verdict".
 * @param {SurpriseRow[]} rows
 * @param {{hidden: boolean}} audience
 * @returns {string}
 */
function cardHtml(rows, { hidden }) {
  /**
   * @param {Group} group
   * @returns {RollCardRow[]}
   */
  const side = (group) =>
    rows
      .filter((r) => r.group === group)
      .map((r) => ({
        name: r.name,
        total: r.asleep ? "" : r.total,
        tooltip: r.asleep ? "" : r.formula,
        outcome: loc(outcomeOf(r)),
        ...(r.surprised || r.asleep ? { emphasis: /** @type {const} */ ("neutral") } : {}),
      }));
  return renderRollCard({
    title: loc("surprise.cardTitle"),
    ...(hidden ? { subtitle: loc("surprise.hiddenNote") } : {}),
    sections: [
      { title: loc("surprise.monsters"), rows: side("monsters") },
      { title: loc("surprise.adventurers"), rows: side("adventurers") },
    ],
  });
}

/**
 * Run core's roll with its chat output diverted into `rows`, which the caller
 * owns so that what was captured before a throw is still in its hands.
 *
 * The capture is deliberately narrow — this user's own messages, speaking for a
 * combatant in this matrix's pools, matching one of core's two result templates.
 * Anything else posted while the roll is in flight is left alone and posts
 * normally, which is what keeps an unrelated message from vanishing into a card
 * it has nothing to do with.
 * @param {{app: SurpriseApp, original: RollHandler, event: Event, target: HTMLElement}} roll core's handler and what it is called with
 * @param {ResultReader[]} readers
 * @param {SurpriseRow[]} rows
 * @returns {Promise<void>}
 */
async function captureRolls({ app, original, event, target }, readers, rows) {
  const { byToken, byActor } = groupIndex(app.options.pools);
  const sleepers = new Set(sleepersIn(app.options.pools).map((c) => c.token?.id ?? c.actor?.id));

  /**
   * @param {unknown} _message
   * @param {ChatData | null | undefined} data
   * @returns {boolean}
   */
  const capture = (_message, data) => {
    if (data?.author !== game.user.id) return true;
    const speaker = isRecord(data.speaker) ? data.speaker : {};
    const group = idLookup(byToken, speaker["token"]) ?? idLookup(byActor, speaker["actor"]);
    if (!group) return true;
    for (const reader of readers) {
      const match = reader.rx.exec(typeof data.content === "string" ? data.content : "");
      if (!match) continue;
      const alias = speaker["alias"];
      rows.push({
        group,
        name: typeof alias === "string" ? alias : "",
        total: match[1] ?? "",
        formula: match[2] ?? "",
        surprised: reader.surprised,
        asleep: sleepers.has(textOf(speaker["token"]) ?? textOf(speaker["actor"])),
        whisper: Array.isArray(data.whisper) ? data.whisper : [],
      });
      return false; // captured — core's own message never reaches the log
    }
    return true;
  };

  Hooks.on("preCreateChatMessage", capture);
  try {
    await original.call(app, event, target);
  } finally {
    Hooks.off("preCreateChatMessage", capture);
  }
}

/**
 * The group a speaker's id names in `index`; nothing for an id that is not text.
 * @param {Map<string, Group>} index
 * @param {unknown} id
 * @returns {Group | undefined}
 */
function idLookup(index, id) {
  return typeof id === "string" ? index.get(id) : undefined;
}

/**
 * Post the public card, and the Judges-only card for rows core would whisper.
 * @param {SurpriseRow[]} rows
 * @returns {Promise<void>}
 */
async function postCards(rows) {
  const open = rows.filter((r) => !r.whisper.length);
  const secret = rows.filter((r) => r.whisper.length);

  const openHtml = cardHtml(open, { hidden: false });
  if (openHtml) await ChatMessage.create({ content: openHtml });

  const secretHtml = cardHtml(secret, { hidden: true });
  if (secretHtml) {
    // Core chose these recipients per row; the union is who it already told.
    const whisper = /** @type {Whisper} */ ([...new Set(secret.flatMap((r) => r.whisper))]);
    await ChatMessage.create({ content: secretHtml, whisper });
  }
}

/**
 * The Surprise Matrix, identified by what it DECLARES, not by what it is
 * called — `render<ClassName>` is unusable on a minified build. The action is
 * required alongside the class so a future app that merely borrows it is not
 * mistaken for this one. See docs/lib/DECISIONS.md, "Found live, and only
 * live: the class name is not usable as a hook".
 * @param {{options?: {classes?: string[], actions?: {rollSurprise?: unknown}}} | null | undefined} app
 * @returns {app is SurpriseApp}
 */
function isSurpriseMatrix(app) {
  return Boolean(app?.options?.classes?.includes("surprise-matrix-app"))
    && typeof app?.options?.actions?.rollSurprise === "function";
}

/**
 * The world's setting store as this file reads it: the module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown}} the game's settings
 */
function settingStore() {
  return /** @type {{get: (scope: string, key: string) => unknown}} */ (/** @type {unknown} */ (game.settings));
}

/**
 * The pools core rolls as each side.
 * @type {Record<Group, PoolKey[]>}
 */
const SIDES = { monsters: ["hostile", "neutral", "secret"], adventurers: ["friendly"] };

/**
 * Take out of the matrix's own pools every combatant with no surprise figures:
 * no actor, or an actor type with no `system.surprise` (a party, a group, a
 * vehicle). Core reads both figures from every combatant on either side with no
 * guard, so one such combatant throws the roll. The arrays are the app's own
 * copies, never the combat's. Returns the names taken out.
 * @param {Pools | null | undefined} pools
 * @returns {string[]}
 */
export function leaveOutUnrollable(pools) {
  /** @type {string[]} */
  const left = [];
  for (const key of Object.values(SIDES).flat()) {
    const pool = pools?.[key];
    if (!Array.isArray(pool)) continue;
    for (let i = pool.length - 1; i >= 0; i--) {
      const surprise = pool[i]?.actor?.system?.surprise;
      if (surprise && typeof surprise === "object") continue;
      left.unshift(pool[i]?.name ?? pool[i]?.id ?? "");
      pool.splice(i, 1);
    }
  }
  return left;
}

/** The status of a body that starts the fight asleep (RR p. 284). */
const SLEEP_STATUS = "slumbering";

/** What core's roll throws for a side with nobody in it: the highest figure of no combatants is no number. */
const NO_OPPONENT = "Infinity";

/** The status core's roll puts on a combatant that fails it. */
const SURPRISED_STATUS = "surprised";

/**
 * An id as text, or undefined.
 * @param {unknown} id
 * @returns {string | undefined}
 */
const textOf = (id) => (typeof id === "string" ? id : undefined);

/**
 * The combatants of the pools that are asleep.
 * @param {Pools | null | undefined} pools
 * @returns {PoolCombatant[]}
 */
const sleepersIn = (pools) => Object.values(pools ?? {}).flat().filter((c) => c !== null && c !== undefined).filter((c) => c.actor?.statuses?.has(SLEEP_STATUS));

/**
 * Run core's roll and keep its mark off a sleeper, who makes none. Core rolls
 * for a whole side and throws on a pool with nobody in it, so a sleeper stays
 * in. Core sets the mark without waiting for it, so it is refused as it is
 * asked for and never taken back after.
 * @param {Pools} pools
 * @param {() => Promise<unknown>} run
 * @returns {Promise<unknown>}
 */
async function sparingSleepers(pools, run) {
  /** @type {(() => void)[]} */
  const restore = [];
  for (const { actor } of sleepersIn(pools)) {
    const mark = actor?.toggleStatusEffect;
    if (!actor || !mark) continue;
    actor.toggleStatusEffect = (id, options) => (id === SURPRISED_STATUS ? Promise.resolve() : mark.call(actor, id, options));
    restore.push(() => {
      actor.toggleStatusEffect = mark;
    });
  }
  try {
    return await run();
  } finally {
    for (const undo of restore) undo();
  }
}

/**
 * The sides with no combatant left in their pools.
 * @param {Pools | null | undefined} pools
 * @returns {string[]}
 */
export function emptySides(pools) {
  return Object.entries(SIDES)
    .filter(([, keys]) => keys.every((key) => !pools?.[key]?.length))
    .map(([side]) => side);
}

/**
 * Swap one instance's `rollSurprise` for the consolidating wrapper. Core's
 * roll runs inside `withSurpriseConditions` whether or not the card is on:
 * the wrapper is the only handle on that roll, so the combatants' conditions
 * reach it from here.
 *
 * The setting is read at CLICK time rather than at install, so turning the card
 * off takes effect on the next encounter with no reload. The wrapper is marked
 * because the render hook fires again on every re-render, and a second pass
 * would wrap the wrapper.
 *
 * Foundry neither awaits nor catches an action handler, so a throw out of
 * core's roll would leave the matrix open with nothing said. The wrapper
 * catches it and says so; core's `close` was never reached, so the matrix stays
 * open for another cell. A side with nobody in it is no fault: the notice alone
 * names it, and the cell where neither side rolls still works. Rows already captured still post: their combatants'
 * statuses have landed.
 * @param {SurpriseApp} app
 */
function wrapRollAction(app) {
  const { actions } = app.options;
  if (actions.rollSurprise[MODULE_ID]) return;

  const core = actions.rollSurprise;
  /**
   * @this {SurpriseApp}
   * @param {Event} event
   * @param {HTMLElement} target
   * @returns {Promise<unknown>}
   */
  function original(event, target) {
    const pools = this.options.pools ?? {};
    return sparingSleepers(pools, () => withSurpriseConditions(pools, () => Promise.resolve(core.call(this, event, target))));
  }
  /**
   * @this {SurpriseApp}
   * @param {Event} event
   * @param {HTMLElement} target
   * @returns {Promise<void>}
   */
  async function roll(event, target) {
    if (!settingStore().get(MODULE_ID, SETTING_SURPRISE_CARD)) {
      await original.call(this, event, target);
      return;
    }
    // No readable template means no readable total: leave core's messages be
    // rather than blocking output this cannot reproduce.
    const readers = resultReaders();
    if (!readers) {
      await original.call(this, event, target);
      return;
    }
    /** @type {SurpriseRow[]} */
    const rows = [];
    try {
      await captureRolls({ app: this, original, event, target }, readers, rows);
    } finally {
      if (rows.length) await postCards(rows);
    }
  }
  /**
   * @this {SurpriseApp}
   * @param {Event} event
   * @param {HTMLElement} target
   * @returns {Promise<void>}
   */
  async function wrapper(event, target) {
    const { pools } = this.options;
    const left = leaveOutUnrollable(pools);
    if (left.length) ui.notifications.info(loc("surprise.leftOut", { names: left.join(", ") }));
    try {
      await roll.call(this, event, target);
    } catch (error) {
      const empty = emptySides(pools);
      if (empty.length && String(error).includes(NO_OPPONENT)) {
        notifyGuidance("error", loc("surprise.sideEmpty", { sides: empty.map((side) => loc(`surprise.${side}`)).join(", ") }));
        return;
      }
      console.error(`${MODULE_ID} | the surprise roll failed`, error);
      notifyFault("error", loc("surprise.failed"));
    }
  }
  wrapper[MODULE_ID] = true;
  actions.rollSurprise = wrapper;
}

/** Bind the consolidating card to every Surprise Matrix this session opens. */
export function installSurpriseCardPatch() {
  Hooks.on("renderApplicationV2", (app) => {
    if (!isSurpriseMatrix(app)) return;
    try {
      wrapRollAction(app);
    } catch (error) {
      console.warn(`${MODULE_ID} | could not bind the consolidated surprise card`, error);
    }
  });
}

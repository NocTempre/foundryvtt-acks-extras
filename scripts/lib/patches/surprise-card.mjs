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
import { notifyFault } from "../notify.mjs";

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

const escapeRx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Readers that pull `{result}` and `{formula}` back out of a rendered core
 * message, built from the very template that rendered it — sentinels in place
 * of the data say where in the sentence the two values sit. Returns null when
 * a template carries no `{result}` at all, the pre-flight for standing the
 * patch down rather than blocking output it cannot reproduce. See
 * docs/lib/DECISIONS.md, "Surprise results consolidate onto one card".
 */
function resultReaders() {
  const readers = [];
  for (const { key, surprised } of RESULT_KEYS) {
    const probe = game.i18n.format(key, { result: TOTAL_MARK, formula: FORMULA_MARK });
    if (!probe.includes(TOTAL_MARK)) return null;
    const pattern = escapeRx(probe)
      .replace(TOTAL_MARK, "(-?\\d+)")
      .replace(FORMULA_MARK, "([\\s\\S]*)");
    readers.push({ rx: new RegExp(`^${pattern}$`), surprised });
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
 */
function groupIndex(pools) {
  const byToken = new Map();
  const byActor = new Map();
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
 * The whole card for one audience, or "" when that audience has no rows,
 * rendered through the shared `renderRollCard` (lib/roll-card.mjs). See
 * docs/lib/DECISIONS.md, "`neutral` is a third emphasis, not a missing
 * verdict".
 */
function cardHtml(rows, { hidden }) {
  const side = (group) =>
    rows
      .filter((r) => r.group === group)
      .map((r) => ({
        name: r.name,
        total: r.total,
        tooltip: r.formula,
        outcome: loc(r.surprised ? "surprise.surprised" : "surprise.notSurprised"),
        emphasis: r.surprised ? "neutral" : undefined,
      }));
  return renderRollCard({
    title: loc("surprise.cardTitle"),
    subtitle: hidden ? loc("surprise.hiddenNote") : undefined,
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
 */
async function captureRolls(app, original, event, target, readers, rows) {
  const { byToken, byActor } = groupIndex(app.options?.pools);

  const capture = (_message, data) => {
    if (data?.author !== game.user.id) return true;
    const speaker = data.speaker ?? {};
    const group = byToken.get(speaker.token) ?? byActor.get(speaker.actor);
    if (!group) return true;
    for (const reader of readers) {
      const match = reader.rx.exec(data.content ?? "");
      if (!match) continue;
      rows.push({
        group,
        name: speaker.alias ?? "",
        total: match[1],
        formula: match[2] ?? "",
        surprised: reader.surprised,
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

/** Post the public card, and the Judges-only card for rows core would whisper. */
async function postCards(rows) {
  const open = rows.filter((r) => !r.whisper.length);
  const secret = rows.filter((r) => r.whisper.length);

  const openHtml = cardHtml(open, { hidden: false });
  if (openHtml) await ChatMessage.create({ content: openHtml });

  const secretHtml = cardHtml(secret, { hidden: true });
  if (secretHtml) {
    // Core chose these recipients per row; the union is who it already told.
    const whisper = [...new Set(secret.flatMap((r) => r.whisper))];
    await ChatMessage.create({ content: secretHtml, whisper });
  }
}

/**
 * The Surprise Matrix, identified by what it DECLARES, not by what it is
 * called — `render<ClassName>` is unusable on a minified build. The action is
 * required alongside the class so a future app that merely borrows it is not
 * mistaken for this one. See docs/lib/DECISIONS.md, "Found live, and only
 * live: the class name is not usable as a hook".
 */
function isSurpriseMatrix(app) {
  return (
    !!app?.options?.classes?.includes("surprise-matrix-app") &&
    typeof app?.options?.actions?.rollSurprise === "function"
  );
}

/** The pools core rolls as each side. */
const SIDES = { monsters: ["hostile", "neutral", "secret"], adventurers: ["friendly"] };

/**
 * Take out of the matrix's own pools every combatant with no surprise figures:
 * no actor, or an actor type with no `system.surprise` (a party, a group, a
 * vehicle). Core reads both figures from every combatant on either side with no
 * guard, so one such combatant throws the roll. The arrays are the app's own
 * copies, never the combat's. Returns the names taken out.
 */
export function leaveOutUnrollable(pools) {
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

/** The sides with no combatant left in their pools. */
export function emptySides(pools) {
  return Object.keys(SIDES).filter((side) => !SIDES[side].some((key) => pools?.[key]?.length));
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
 * open for another cell. Rows already captured still post: their combatants'
 * statuses have landed.
 */
function wrapRollAction(app) {
  const actions = app?.options?.actions;
  if (actions.rollSurprise[MODULE_ID]) return;

  const core = actions.rollSurprise;
  const original = function (event, target) {
    return withSurpriseConditions(this.options?.pools, () => core.call(this, event, target));
  };
  const roll = async function (event, target) {
    if (!game.settings.get(MODULE_ID, SETTING_SURPRISE_CARD)) return await original.call(this, event, target);
    // No readable template means no readable total: leave core's messages be
    // rather than blocking output this cannot reproduce.
    const readers = resultReaders();
    if (!readers) return await original.call(this, event, target);
    const rows = [];
    try {
      await captureRolls(this, original, event, target, readers, rows);
    } finally {
      if (rows.length) await postCards(rows);
    }
  };
  const wrapper = async function (event, target) {
    const pools = this.options?.pools;
    const left = leaveOutUnrollable(pools);
    if (left.length) ui.notifications.info(loc("surprise.leftOut", { names: left.join(", ") }));
    try {
      await roll.call(this, event, target);
    } catch (err) {
      console.error(`${MODULE_ID} | the surprise roll failed`, err);
      const empty = emptySides(pools);
      notifyFault("error",
        empty.length
          ? loc("surprise.sideEmpty", { sides: empty.map((side) => loc(`surprise.${side}`)).join(", ") })
          : loc("surprise.failed"),
      );
    }
  };
  wrapper[MODULE_ID] = true;
  actions.rollSurprise = wrapper;
}

/** Bind the consolidating card to every Surprise Matrix this session opens. */
export function installSurpriseCardPatch() {
  Hooks.on("renderApplicationV2", (app) => {
    if (!isSurpriseMatrix(app)) return;
    try {
      wrapRollAction(app);
    } catch (err) {
      console.warn(`${MODULE_ID} | could not bind the consolidated surprise card`, err);
    }
  });
}

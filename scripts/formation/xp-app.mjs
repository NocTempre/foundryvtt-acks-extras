/* global game, ChatMessage, Hooks */
/**
 * Dealing an adventure's experience, as the rewards window's Experience section
 * does it (`rewards-app.mjs`).
 *
 * The division is shown before it is given: each row's share and adjustment,
 * who is left out and why, and the fallen still listed. `xpSection` is that
 * view, `dealXpTotal` is the award and the card.
 */
import { MODULE_ID } from "./constants.mjs";
import { divideXp, awardXp, reasonLabel, SHARE_REASON } from "./xp-shares.mjs";
import { importedShareCite } from "../henchmen/rules/wages.mjs";
import { isFallen } from "../lib/fallen-xp.mjs";
import { elementOf, gmIds } from "../lib/util.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { byHandChip } from "../lib/greyed.mjs";
import { isJudge } from "../lib/throw-dialog.mjs";
import { xpBonusForAsync } from "../classes/xp-bonus.mjs";
import { classForActorAsync } from "../classes/registry.mjs";
import { gainCell, readersOf } from "./xp-limit.mjs";
import { henchmenSets } from "../henchmen/rules.mjs";

const LANG_PREFIX = "ACKS-FORMATION.xp";

/** The key-attribute adjustment each actor takes, with the class its experience is limited by, read once per window, after each actor's class has loaded. */
export async function readBonuses(actors) {
  await henchmenSets.wages.load();
  return new Map(await Promise.all(actors.map(async (a) => [a, { ...await xpBonusForAsync(a), classItem: await classForActorAsync(a) }])));
}

/**
 * The Experience section for a total: a row for each member who takes a share
 * (name, share and where it came from, adjustment, gain), and those taking
 * none with the reason.
 * @param {Actor[]} actors
 * @param {number} total
 * @param {Map<unknown, object>} bonuses `readBonuses`'s answer
 * @param {Record<string, string>} [gains] what was typed over a member's gain, by the actor's uuid
 * @param {boolean} [unowned] whether the characters no player owns take a share
 */
export function xpSection(actors, total, bonuses, gains = {}, unowned = false) {
  const division = divideXp(actors, total, { ...readersOf(bonuses, gains), unowned });
  return {
    division,
    rows: division.rows.map((r) => ({
      name: r.name,
      share: r.share,
      shareTip: shareTip(r),
      bonus: bonusCell(bonuses.get(r.actor)),
      xp: r.xp,
      ...gainCell(r, gains),
      gainTip: gainTip(r),
      onRecord: r.onRecord,
      fallen: isFallen(r.actor),
    })),
    excluded: division.excluded.map((r) => ({ name: r.name, reason: reasonLabel(r.reason) })),
    // No player's character takes a share, henchmen or none, and ownership alone keeps somebody from one: the rule a Judge can go past.
    unowned: division.rows.every((r) => r.reason !== SHARE_REASON.full) && division.excluded.some((r) => r.reason === SHARE_REASON.npc),
  };
}

/**
 * The section as the window shows it. What the Judge's right click would deal is there before the press: as the
 * rows, where nobody shares without it, and as the line `passed` beside the rows of a plain click, where somebody does.
 * @param {Actor[]} actors
 * @param {number} total
 * @param {Map<unknown, object>} bonuses
 * @param {Record<string, string>} gains
 * @returns {ReturnType<typeof xpSection> & {shared: boolean, passed: string}} `shared` whether a plain click deals to anybody
 */
export function shownSection(actors, total, bonuses, gains) {
  const ruled = xpSection(actors, total, bonuses, gains);
  const shared = ruled.rows.length > 0;
  if (!ruled.unowned || !isJudge(game.user)) return { ...ruled, shared, passed: "" };
  const all = xpSection(actors, total, bonuses, gains, true);
  if (!shared) return { ...all, unowned: true, shared, passed: "" };
  const named = all.rows.map((r) => `${r.name} ${r.xp}`).join(", ");
  return { ...ruled, shared, passed: total > 0 ? game.i18n.format(`${LANG_PREFIX}.passed`, { gains: named }) : "" };
}

/** The experience card: what the total is made of, the section's table and the members taking none, on the shared roll card. */
function cardContent(/** @type {ReturnType<typeof xpSection>} */ section, /** @type {number} */ total, /** @type {string[]} */ sources) {
  const say = (/** @type {string} */ key) => game.i18n.localize(`${LANG_PREFIX}.${key}`);
  return renderRollCard({
    title: game.i18n.format(`${LANG_PREFIX}.flavor`, { total }),
    labels: { name: say("who"), aside: say("share"), total: say("bonus"), target: say("gets") },
    sections: [{
      rows: section.rows.map((r) => ({
        name: r.name,
        aside: String(r.share),
        asideTooltip: r.shareTip,
        total: [r.bonus.text, r.bonus.hint].filter(Boolean).join(" "),
        tooltipText: r.bonus.tip,
        targetText: String(r.xp),
        targetTooltip: r.gainTip,
        note: [r.note, r.onRecord ? say("onRecord") : "", r.fallen ? say("fallen") : ""].filter(Boolean).join(" "),
      })),
    }],
    lines: [...sources, ...(section.excluded.length ? [say("excluded"), ...section.excluded.map((r) => `${r.name} — ${r.reason}`)] : [])],
  });
}

/**
 * Award `total` among the actors and post the card, headed by the lines of
 * `sources`, to the Judges and the seat that dealt. Nothing is dealt for a total that is not above zero.
 * `passes` is the Judge's right click: where no player's character takes a share, the characters no player owns do.
 * @returns {Promise<object|null>} the division, or null where nothing was dealt
 */
export async function dealXpTotal(actors, total, bonuses, /** @type {string[]} */ sources = [], { gains = {}, passes = false } = {}) {
  if (!(total > 0)) return null;
  const asRuled = xpSection(actors, total, bonuses, gains);
  const byHand = passes && asRuled.unowned;
  const section = byHand ? xpSection(actors, total, bonuses, gains, true) : asRuled;
  await awardXp(section.division);
  // Loaded here: the engine defines data models, which this window can be opened without.
  await (await import("../henchmen/engine/events.mjs")).endAdventure(actors);
  await ChatMessage.create({
    content: (byHand ? `<p>${byHandChip()}</p>` : "") + cardContent(section, total, sources),
    // The Judges, and the seat that dealt, so a seat dealing without the Judge's role keeps the record.
    whisper: [...new Set([...gmIds(), game.user.id])],
  });
  return section.division;
}

/**
 * A row's share tooltip: why the row takes a share, and for a henchman where
 * the figure came from — the sheet's own field, or the imported table with the page
 * its import recorded.
 */
function shareTip(row) {
  const reason = reasonLabel(row.reason);
  if (row.from === "sheet") return game.i18n.format(`${LANG_PREFIX}.shareSheet`, { reason });
  if (row.from === "imported") {
    const page = importedShareCite("xp") ?? game.i18n.localize(`${LANG_PREFIX}.shareNoPage`);
    return game.i18n.format(`${LANG_PREFIX}.shareImported`, { reason, page });
  }
  return reason;
}

/** A row's gain tooltip: the whole-number base its share comes to, the adjustment applied to it, and what that comes to. */
function gainTip(row) {
  return game.i18n.format(`${LANG_PREFIX}.gainTip`, { base: row.base, adjustment: row.bonus ? signed(row.bonus) : "—", xp: row.worked });
}

/**
 * The adjustment column: the percentage as text, a hint beside it naming where
 * it was read from, and a tooltip carrying the page where nothing is imported.
 */
function bonusCell(b) {
  if (!b) return { text: "—", hint: "", tip: "" };
  if (b.source === "tweaks") return { text: signed(b.bonus), hint: game.i18n.localize(`${LANG_PREFIX}.bonusTweaks`), tip: "" };
  if (b.source === "keyAttribute") return { text: signed(b.bonus), hint: b.attrLabel ?? "", tip: "" };
  if (b.unread) return { text: "—", hint: "", tip: game.i18n.localize(`${LANG_PREFIX}.bonusCite`) };
  return { text: "—", hint: "", tip: "" };
}

// Not lib's `signed`: zero stays unsigned and the figure is a percent, so the contract is a share's own.
const signed = (n) => `${n > 0 ? "+" : ""}${n}%`;

/**
 * Hide core's party-overview Deal XP button while `ownXpDealing` is on: core
 * counts only `character` actors with its own party flag and ignores henchman
 * shares, and the formation is the roster of record. The button is hidden, not
 * disabled, so turning the setting off restores it untouched. Core's bundle
 * minifies the application's class name, so no `render<ClassName>` hook is
 * ever raised for it: the generic hook is read, and the window is known by the
 * class it declares.
 */
export function installCoreXpSuppression() {
  Hooks.on("renderApplicationV2", (app, html) => {
    if (!app?.options?.classes?.includes?.("party-overview-app")) return;
    if (!game.settings.get(MODULE_ID, "ownXpDealing")) return;
    const root = elementOf(html);
    const button = root?.querySelector('[data-action="dealXP"]');
    if (!button) return;
    button.hidden = true;
  });
}

/* global game, foundry, ChatMessage, Hooks */
/**
 * Dealing an adventure's experience, as the rewards window's Experience section
 * does it (`rewards-app.mjs`).
 *
 * The division is shown before it is given: each row's share and adjustment,
 * who is left out and why, and the fallen still listed. `xpSection` is that
 * view, `dealXpTotal` is the award and the card.
 */
import { MODULE_ID } from "./constants.mjs";
import { divideXp, awardXp, reasonLabel } from "./xp-shares.mjs";
import { importedShareCite } from "../henchmen/rules/wages.mjs";
import { elementOf, gmIds } from "../lib/util.mjs";
import { xpBonusForAsync } from "../classes/xp-bonus.mjs";
import { ensureWageTables } from "../henchmen/rules/tables.mjs";

const LANG_PREFIX = "ACKS-FORMATION.xp";

/** The key-attribute adjustment each actor takes, read once per window, after each actor's class has loaded. */
export async function readBonuses(actors) {
  await ensureWageTables(["xpShare"]);
  return new Map(await Promise.all(actors.map(async (a) => [a, await xpBonusForAsync(a)])));
}

/**
 * The Experience section for a total: a row for each member who takes a share
 * (name, share and where it came from, adjustment, gain), and those taking
 * none with the reason.
 * @param {Actor[]} actors
 * @param {number} total
 * @param {Map<Actor, object>} bonuses `readBonuses`'s answer
 */
export function xpSection(actors, total, bonuses) {
  const division = divideXp(actors, total, { bonusOf: (a) => bonuses.get(a) });
  return {
    division,
    rows: division.rows.map((r) => ({
      name: r.name,
      share: r.share,
      shareTip: shareTip(r),
      bonus: bonusCell(bonuses.get(r.actor)),
      xp: r.xp,
      gainTip: gainTip(r),
      onRecord: r.onRecord,
    })),
    excluded: division.excluded.map((r) => ({ name: r.name, reason: reasonLabel(r.reason) })),
  };
}

/** The experience card's content: the section's table and the members taking none. */
function cardContent(section) {
  const esc = foundry.utils.escapeHTML;
  const rows = section.rows
    .map((r) => `<tr><td>${esc(r.name)}</td><td data-tooltip-text="${esc(r.shareTip)}">${r.share}</td><td${r.bonus.tip ? ` data-tooltip-text="${esc(r.bonus.tip)}"` : ""}>${r.bonus.text}${r.bonus.hint ? ` <span class="hint">${esc(r.bonus.hint)}</span>` : ""}</td>`
      + `<td><strong>${r.xp}</strong>${r.onRecord ? `<br><span class="hint">${game.i18n.localize(`${LANG_PREFIX}.onRecord`)}</span>` : ""}</td></tr>`)
    .join("");
  const left = section.excluded.map((r) => `<li>${esc(r.name)} — ${esc(r.reason)}</li>`).join("");
  return `<table class="acks-extras-xp-table">
      <tr><th>${game.i18n.localize(`${LANG_PREFIX}.who`)}</th>
          <th>${game.i18n.localize(`${LANG_PREFIX}.share`)}</th>
          <th>${game.i18n.localize(`${LANG_PREFIX}.bonus`)}</th>
          <th>${game.i18n.localize(`${LANG_PREFIX}.gets`)}</th></tr>${rows}</table>
    ${left ? `<p class="hint">${game.i18n.localize(`${LANG_PREFIX}.excluded`)}</p><ul class="acks-extras-xp-excluded">${left}</ul>` : ""}`;
}

/**
 * Award `total` among the actors and post the card to the Judges and the seat
 * that dealt. Nothing is dealt for a total that is not above zero.
 * @returns {Promise<object|null>} the division, or null where nothing was dealt
 */
export async function dealXpTotal(actors, total, bonuses) {
  if (!(total > 0)) return null;
  const section = xpSection(actors, total, bonuses);
  await awardXp(section.division);
  await ChatMessage.create({
    flavor: game.i18n.format(`${LANG_PREFIX}.flavor`, { total }),
    content: cardContent(section),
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

/** A row's gain tooltip: the whole-number base its share comes to, the adjustment applied to it, and the gain. */
function gainTip(row) {
  return game.i18n.format(`${LANG_PREFIX}.gainTip`, { base: row.base, adjustment: row.bonus ? signed(row.bonus) : "—", xp: row.xp });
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

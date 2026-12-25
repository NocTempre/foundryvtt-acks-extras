// @ts-check
/* global ChatMessage */
/**
 * The Work out XP press on a creature's Classification tab (RR ch. 6,
 * Experience from Monsters): a click writes the award and posts its working, a
 * right click opens the figures first. The tables are in hand at the press
 * (`monsterSets.experience`).
 */
import { noticeCard } from "../lib/roll-card.mjs";
import { MONSTER_XP_CITE, monsterXpTables, ratingText, wholeFigure, workMonsterXp, xpFactsOf, xpValueOf, xpValuePath } from "../lib/monster-xp.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { asksBoard, askBoard } from "../lib/throw-dialog.mjs";
import { escape, judgesAndOwners, makeLoc } from "../lib/util.mjs";

/** @typedef {import("../lib/monster-xp.mjs").WorkedXp} WorkedXp */
/** @typedef {import("../lib/monster-xp.mjs").XpActor & {name: string, update: (changes: Record<string, unknown>) => Promise<unknown>}} Creature */
/** @typedef {{worked: WorkedXp, typed: number | null}} Award the figures an award rests on, and one typed in place of their sum */

const XP_PREFIX = "ACKS-MONSTERS.xp";
const loc = makeLoc(XP_PREFIX);

/**
 * Post an award's working to the creature's owners and the Judges.
 * @param {Creature} actor
 * @param {Award} award
 * @param {number | null} was the award replaced, null where the sheet was not changed
 * @returns {Promise<void>}
 */
async function post(actor, { worked, typed }, was) {
  const lines = [
    loc("working", { rating: ratingText(worked), base: worked.base, abilities: worked.abilities, each: worked.perAbility, page: MONSTER_XP_CITE }),
    ...(typed === null ? [] : [loc("typed", { worked: worked.xp })]),
    was === null ? loc("unsaved") : loc("was", { was }),
  ];
  await ChatMessage.create({
    content: noticeCard("award", `<p><strong>${escape(loc("card", { name: actor.name, xp: typed ?? worked.xp }))}</strong></p>${lines.map((line) => `<p>${escape(line)}</p>`).join("")}`),
    whisper: judgesAndOwners(/** @type {Parameters<typeof judgesAndOwners>[0]} */ (/** @type {unknown} */ (actor))),
  });
}

/**
 * Write an award to the sheet and post it.
 * @param {Creature} actor
 * @param {Award} award
 * @returns {Promise<void>}
 */
async function keep(actor, award) {
  const was = xpValueOf(actor) ?? 0;
  await actor.update({ [xpValuePath(actor)]: award.typed ?? award.worked.xp });
  await post(actor, award, was);
}

/**
 * The board: each figure of the working, and the award.
 * @param {Creature} actor
 * @param {WorkedXp} worked
 * @returns {Promise<Award | null>} null when it was closed or saved
 */
function askAward(actor, worked) {
  /**
   * @param {string} name
   * @param {string} value
   * @param {string} [placeholder]
   * @returns {string}
   */
  const row = (name, value, placeholder = "") => `<div class="form-group"><label>${escape(loc(name))}<input class="acks-input" type="text" inputmode="numeric" name="${name}" value="${value}" placeholder="${placeholder}"></label></div>`;
  return askBoard({
    title: loc("title", { name: actor.name }),
    content: `<p class="hint">${escape(loc("boardHint", { rating: ratingText(worked), page: MONSTER_XP_CITE }))}</p>${row("base", String(worked.base))}${row("abilities", String(worked.abilities))}${row("each", String(worked.perAbility))}${row("award", "", String(worked.xp))}`,
    once: { icon: "fa-solid fa-comment", label: loc("once") },
    read: (valueOf) => {
      const base = wholeFigure(valueOf("base")) ?? worked.base;
      const abilities = wholeFigure(valueOf("abilities")) ?? worked.abilities;
      const perAbility = wholeFigure(valueOf("each")) ?? worked.perAbility;
      return { worked: { ...worked, base, abilities, perAbility, xp: base + abilities * perAbility }, typed: wholeFigure(valueOf("award")) };
    },
    save: (award) => keep(actor, award),
  });
}

/**
 * The press. A creature with no Hit Dice, or no imported figure for them, writes nothing and says why.
 * @param {unknown} pressed the creature
 * @param {unknown} event
 * @returns {Promise<void>}
 */
export async function pressMonsterXp(pressed, event) {
  const actor = /** @type {Creature} */ (pressed);
  const { rating } = xpFactsOf(actor);
  const worked = workMonsterXp(rating, monsterXpTables());
  if (!worked) {
    notifyGuidance("warn", rating ? loc("noFigure") : loc("noRating", { name: actor.name }));
    return;
  }
  if (!asksBoard(event)) {
    await keep(actor, { worked, typed: null });
    return;
  }
  const award = await askAward(actor, worked);
  if (award) await post(actor, award, null);
}

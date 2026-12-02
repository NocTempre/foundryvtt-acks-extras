/* global game */
/**
 * What the crossing reads about the Mountaineering proficiency and the
 * Climbing figure an assisted member throws (RR p. 115, RR ch. 6, Spelunking).
 *
 * The proficiency's own imported rows carry every figure: the most characters
 * its holder leads, the gear a leader and each character he assists carry, and
 * the natural result at or below which his own throw fails (`mountaineeringOf`).
 * A row the world has not imported answers null and the crossing says so; no
 * figure is written here. The Climbing figure is the proficiency's own ladder
 * read at a level the caller names (`climbingFigure`): the member's, or the
 * assisting mountaineer's. Cat Burglary's two terms on a crossing are its own
 * imported rows too: what it adds on a balancing traverse and what the second
 * throw that catches a fall costs (`catBurglaryTerm`), and what it adds to the
 * balance save (`catBurglarySaveTerm`).
 */
import { ladderLevel } from "../lib/actor-read.mjs";
import { hasCapability, itemHasCapability } from "../lib/capabilities.mjs";
import { byCookbookId } from "../lib/library.mjs";
import { PROFICIENCY_QUERIES, proficiencyRows, proficiencyTerm } from "../lib/typed-modifiers.mjs";
import { resolveLevelValue } from "../lib/vocab.mjs";
import { skillThrow } from "../abilities/adventuring-throw.mjs";
import { hasAbility } from "./formation-model.mjs";
import { conditionBonus } from "./party-rolls.mjs";
import { BALANCE_SAVE, CLIMB_CHECK } from "./crossing-logic.mjs";

/**
 * The `condition` each limitation row of Mountaineering carries, the module's
 * own labels for what the row is: the party it leads, the leader's kit and
 * the kit of each character he assists. The row's `value` and `restriction`
 * are read from the Judge's own copy.
 */
export const ROW_CONDITIONS = Object.freeze({ cap: "party size", leaderKit: "leader's kit", assistantKit: "assistant's kit" });

/** The cookbook id of the Climbing proficiency, whose ladder a mountaineer's party throws on. */
const CLIMBING_DEF = "def.prof.climbing";

/** Does this actor hold Mountaineering: by the capability an imported entry answers to, or by a hand-made ability of that name. */
export const holdsMountaineering = (actor) => !!actor
  && (hasCapability(actor, PROFICIENCY_QUERIES.mountaineering.token) || hasAbility(actor, PROFICIENCY_QUERIES.mountaineering.pattern));

/** Does this actor hold Cat Burglary, the same way. */
export const holdsCatBurglary = (actor) => !!actor
  && (hasCapability(actor, PROFICIENCY_QUERIES.catBurglary.token) || hasAbility(actor, PROFICIENCY_QUERIES.catBurglary.pattern));

/**
 * The `forWhat` of each of Cat Burglary's `proficiencyThrow` rows a crossing
 * reads: `traverse` is the term on a narrow or precarious ledge, `catchFall`
 * the term on the second throw after a fall from an obstacle.
 */
export const CAT_BURGLARY_ROWS = Object.freeze({ traverse: "balancing traverse", catchFall: "catching a fall" });

/**
 * What Cat Burglary adds to a throw a crossing makes (`which`, a key of
 * `CAT_BURGLARY_ROWS`), from the holder's own imported row (`proficiencyTerm`):
 * `null` where the actor holds none, else the term with `bonus` as the signed
 * figure the throw adds. `bonus` is null while the holder's row carries none,
 * and 0 where an Active Effect of the holder's own already writes it.
 *
 * @param {object} actor
 * @param {"traverse"|"catchFall"} which
 */
export function catBurglaryTerm(actor, which) {
  const term = proficiencyTerm(actor, { ...PROFICIENCY_QUERIES.catBurglary, target: "proficiencyThrow", forWhat: CAT_BURGLARY_ROWS[which] });
  return term && { ...term, bonus: term.standAside ? 0 : term.value };
}

/**
 * What Cat Burglary adds to the balance save a hurt member on a ledge rolls,
 * from the holder's own imported `save` row (`proficiencyTerm`, asked about the
 * roll's own save): `null` where the actor holds none, else the term with
 * `bonus` as the figure the save adds, null while the holder's row carries none
 * and 0 where an Active Effect of the holder's own already writes it.
 *
 * @param {object} actor
 */
export function catBurglarySaveTerm(actor) {
  const term = proficiencyTerm(actor, { ...PROFICIENCY_QUERIES.catBurglary, forWhat: BALANCE_SAVE });
  return term && { ...term, bonus: term.standAside ? 0 : term.value };
}

/** A whole number above zero, or null. */
const wholeAbove = (n) => (Number.isInteger(n) && n > 0 ? n : null);

/**
 * What a holder's Mountaineering rows say, or null for an actor who holds none:
 * `{label, cite, cap, kit, face}`. `cap` is the most characters he leads;
 * `kit` is `{leader, assistant}`, each the words the page prints for that
 * gear or null; `face` is `{naturalMax}`, the natural result at or below which
 * his own throw fails, or null. A row is the holder's own, else the world's
 * imported definition's, and each is null while neither holds it.
 *
 * @param {object} actor
 * @returns {{label: string, cite: string, cap: number|null,
 *   kit: {leader: string|null, assistant: string|null}, face: {naturalMax: number}|null}|null}
 */
export function mountaineeringOf(actor) {
  const found = proficiencyRows(actor, PROFICIENCY_QUERIES.mountaineering);
  if (!found) return null;
  const level = ladderLevel(actor);
  const row = (test) => found.rows.find(test) ?? found.library.find(test) ?? null;
  const limit = (condition) => row((r) => r?.type === "limitation" && r.condition === condition);
  const words = (condition) => {
    const text = typeof limit(condition)?.restriction === "string" ? limit(condition).restriction.trim() : "";
    return text || null;
  };
  const band = row((r) => r?.type === "outcome" && r.trigger === "naturalBand" && Number.isInteger(r.naturalMax) && r.naturalMax >= 1);
  return {
    label: found.label,
    cite: found.cite,
    cap: wholeAbove(resolveLevelValue(limit(ROW_CONDITIONS.cap)?.value, level)),
    kit: { leader: words(ROW_CONDITIONS.leaderKit), assistant: words(ROW_CONDITIONS.assistantKit) },
    face: band ? { naturalMax: band.naturalMax } : null,
  };
}

/**
 * The member's Climbing throw at `level`: the Climbing proficiency's own
 * ladder, read from the member's copy where they hold one and from the world's
 * imported definition where they do not, with the member's own conditions taken
 * once. Null while no ladder is imported. The level is the caller's: the
 * member's own for a mountaineer who holds no Climbing, the assisting
 * mountaineer's for an assisted member.
 *
 * @param {object} actor the member who throws
 * @param {number} level the level the ladder is read at
 * @returns {{target: number, parts: Array<{label: string, value: number, cite?: string}>, source: string, cite: string, level: number}|null}
 */
export function climbingFigure(actor, level) {
  let item = [...(actor?.items ?? [])].find((i) => i?.type === "ability" && itemHasCapability(i, CLIMB_CHECK.capability)) ?? null;
  if (!item) {
    try {
      item = byCookbookId("Item", CLIMBING_DEF, { original: true });
    } catch {
      item = null;
    }
  }
  if (!item) return null;
  // A library definition is no embedded item: a read that throws is a ladder not imported, never a dead section.
  let found = null;
  try {
    found = skillThrow(actor, item, CLIMB_CHECK.rollKey, { fallback: true, auto: false, level });
  } catch {
    found = null;
  }
  if (!found || !Number.isFinite(found.target)) return null;
  const parts = found.parts.filter((p) => p.kind !== "conditions").map(({ label, value, cite }) => ({ label, value, ...(cite ? { cite } : {}) }));
  const conditions = conditionBonus(actor);
  if (conditions) parts.push({ label: game.i18n.localize("ACKS-FORMATION.audit.part.conditions"), value: conditions });
  return { target: found.target - conditions, parts, source: String(item.name ?? ""), cite: found.cite, level };
}

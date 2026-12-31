/* global game */
/**
 * A day of rest's healing (RR ch. 6, Healing): a body that spends the whole day
 * resting recovers its healing rate's worth of hit points, once a world-clock
 * day. `rest.mjs` calls this for each member when the closing day was a camp
 * day, the journey's dedicated rest day; a night's sleep alone heals nothing.
 *
 * The die is `healRate`'s (`lib/heal-rate.mjs`): a typed rate, else the imported
 * rest die, else the system's figure. With none nothing rolls and nothing is
 * written. Rolling and writing go through the hit-point tool (`lib/hp.mjs`),
 * which reaches a member riding in the party token's stash and never lifts a
 * body past its maximum.
 */
import { MODULE_ID } from "./constants.mjs";
import { getPartyToken, isDead, memberOwnToken, patchFormation } from "./formation-model.mjs";
import { survivalStateOf } from "./provision-day.mjs";
import { adjustHp, resolveTargets, rollAmounts } from "../lib/hp.mjs";
import { HP_MODE, tokenHasStatus } from "../lib/hp-logic.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { CONDITIONS, conditionSet } from "../lib/conditions.mjs";
import { forbidden } from "../lib/survival.mjs";
import { inBed } from "../lib/bed-rest.mjs";
import { healRate } from "../lib/heal-rate.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { powerRest } from "../lib/power-place.mjs";
import { dayOfWorldTime } from "../lib/world-time.mjs";

/**
 * The actor flag stamping the world-clock day a body's rest last healed it:
 * `{day}`. A member whose own token is stashed has no actor to flag, so the
 * stamp is the member's row in the party record (`restHealedDay`).
 */
export const HEALED_FLAG = "restHealed";

/** The id a day of rest's saved change is kept under on the body. */
export const REST_HEAL = "restHeal";

const NATURAL_HEALING = "naturalHealing";

/** The conditions that take natural healing away. */
const HEALING_BARS = Object.keys(CONDITIONS).filter((key) => CONDITIONS[key].forbids?.includes(NATURAL_HEALING));

/**
 * Why a body does not heal today, or null: `dead`, `down` (at 0 or below),
 * `bedRest` (kept to bed by a wound, RR p. 301), `survival` (a hunger, thirst or cold rung that forbids natural healing) or
 * `condition` (a status that does). The statuses are read off the member's own
 * token, a stashed one's included (`tokenHasStatus`).
 */
function barredWhy(member, actor, hp) {
  if (isDead(actor, member)) return "dead";
  if (hp.value <= 0) return "down";
  if (forbidden(survivalStateOf(actor)).includes(NATURAL_HEALING)) return "survival";
  const own = memberOwnToken(member);
  const held = conditionSet(HEALING_BARS.filter((key) => tokenHasStatus(own, actor, key)));
  if ([...held].some((key) => CONDITIONS[key].forbids?.includes(NATURAL_HEALING))) return "condition";
  return inBed(actor) ? "bedRest" : null;
}

/**
 * The hit-point target of this member: the stashed one a party token holds, else the live actor's.
 * @param {string|undefined} formationId
 * @param {object} member
 * @param {object} live
 * @param {() => Map<string, object>} stash  `stashReader`'s
 * @returns {{key: string, hp: {value: number, max: number}}|null}
 */
export function restTarget(formationId, member, live, stash) {
  const own = memberOwnToken(member);
  if (own && !own.actor) return stash().get(`party.${formationId}.${member.actorId}`) ?? null;
  return resolveTargets({ actors: [live] }).find((t) => !t.reason && t.hp) ?? null;
}

/**
 * One member's day of rest. Rolls the die and writes the healing once for the
 * body, however many members share its actor (`seen`).
 *
 * @param {object} args
 * @param {object} args.formation
 * @param {object} args.member
 * @param {Actor} args.actor  the member's world actor
 * @param {Set<string>} args.seen  the bodies already handled tonight
 * @param {() => Map<string, object>} args.stash  the party's stashed hit-point targets, read once
 * @param {{name: string, die: string|null, cite: string}|null} [args.healer]  who tends the body (`healers.mjs`), whose die adds to its own
 * @param {{by: string, name: string, times: number, cite: string}|null} [args.comfort]  who consoles the body, whose power multiplies its own die
 * @param {boolean} [args.broken]  the rest was interrupted for more than a turn (RR p. 301)
 * @param {boolean} [args.tending]  the body spends the day tending others, so it does not rest
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} [args.edit]  what a hand changed before the roll
 * @returns {Promise<{status: "healed"|"full"|"already"|"barred"|"failed"|"tending", why?: string, die?: string,
 *   source?: "typed"|"imported"|"system", roll?: number, before?: number, after?: number, rolls?: object[],
 *   care?: {roll: number, die: string, name: string, cite: string}|null, ground?: {points: number, name: string},
 *   comfort?: {by: string, name: string, times: number, cite: string, points: number}|null, changed?: string}|null>}
 *   null where no die applies or the body has no hit points to heal; `source` is
 *   where `healRate` read the die
 */
export async function healRestDay({ formation, member, actor, seen, stash, healer = null, comfort = null, tending = false, broken = false, edit = null }) {
  if (isGroupActor(actor)) return null;
  const own = memberOwnToken(member);
  const live = own ? (own.actor ?? null) : actor;
  const rate = healRate(live ?? actor);
  if (!rate) return null;
  const { die, source } = rate;
  const target = restTarget(formation.id, member, live ?? actor, stash);
  if (!target?.hp) return null;
  const key = target.key;
  if (seen.has(key)) return null;
  seen.add(key);

  const why = barredWhy(member, actor, target.hp) ?? (broken ? "broken" : null);
  if (why) return { status: "barred", why };
  if (target.hp.value >= target.hp.max) return { status: "full" };
  if (tending) return { status: "tending" };

  const day = dayOfWorldTime(game.time?.worldTime);
  const last = live ? live.getFlag?.(MODULE_ID, HEALED_FLAG)?.day : member.restHealedDay;
  if (day != null && last === day) return { status: "already" };

  const { amounts, rolls } = await rollAmounts(die, 1);
  const tended = healer?.die ? await rollAmounts(healer.die, 1) : null;
  const care = tended ? { roll: tended.amounts[0], die: healer.die, name: healer.name, cite: healer.cite } : null;
  if (tended) rolls.push(...tended.rolls);
  const ground = powerRest(own ?? getPartyToken(formation));
  const { by, changed } = editedThrow({ target: null }, edit, savedChange(live ?? actor, REST_HEAL));
  const eased = comfort ? { ...comfort, points: Math.floor((amounts[0] ?? 0) * (comfort.times - 1)) } : null;
  const amount = Math.max(0, (amounts[0] ?? 0) + (eased?.points ?? 0) + (care?.roll ?? 0) + ground.points + by);
  const [result] = await adjustHp([{ target, amount }], { mode: HP_MODE.heal });
  if (!result?.ok) return { status: "failed", die, source, rolls };
  if (live) await live.setFlag?.(MODULE_ID, HEALED_FLAG, { day });
  else {
    await patchFormation(formation.id, (record) => {
      const row = record.members?.find((m) => m?.actorId === member.actorId);
      if (!row) return false;
      row.restHealedDay = day;
    });
  }
  return { status: "healed", die, source, roll: amounts[0], before: result.before, after: result.after, rolls, care, ground, comfort: eased, changed };
}

/** A party token's stashed members' hit-point targets by key, read at most once per night. */
export function stashReader(formationId) {
  let map = null;
  return () => {
    map ??= new Map(resolveTargets({ parties: [formationId] }).filter((t) => t.stash).map((t) => [t.key, t]));
    return map;
  };
}

// @ts-check
/* global CONFIG, Hooks, Roll, fromUuid, game */
/**
 * The attack of a whole platoon on another, in one press (SKS 7-8): the front
 * rank throws, then the rank behind it, the hits fall on those within reach,
 * and the platoon struck is disordered or owes a morale roll as its losses say.
 * One card tells it to the Judges with every throw behind it and can be taken
 * back; the table's says how many fell.
 */
import { cleavesInUnit } from "../equipment/cleave.mjs";
import { isLongWeapon } from "../equipment/long-weapon.mjs";
import { planAttackApply } from "../lib/attack-apply.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { attackMath } from "../lib/conditions.mjs";
import { MODULE_ID } from "../lib/constants.mjs";
import { listedDamage, throwsAsDamage } from "../lib/dice-parts.mjs";
import { adjustHp, resolveTargets } from "../lib/hp.mjs";
import { isNaturalWeapon } from "../lib/item-model.mjs";
import { attackDamageOf, previewAttack } from "../lib/patches/attack-throw.mjs";
import { postToJudges, postToTable } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { optTable } from "../lib/tables.mjs";
import { attackDie, attackHits, naturalOf } from "../lib/throws.mjs";
import { tokenSize, storedPosition } from "../lib/token-centre.mjs";
import { makeLoc, numOrNull } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { SKIRMISH_PREFIX } from "./constants.mjs";
import { breaksOf, platoonOf, sideNow, skirmishTables, writePlatoons } from "./skirmish.mjs";
import { groundOf, layOut, markOf, platoonTokens, wayTo } from "./skirmish-ground.mjs";
import { STEADFAST, gapOf, pictureOf, presses, secondRank, shaken, strike, talliedOf } from "./skirmish-logic.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish-ground.mjs").Body} Body */
/** @typedef {"melee" | "missile"} Kind */
/** @typedef {{front: number | null, second: number | null, on: number | null, bonus: number | null, cleaves: number | null, disorder: number | null, morale: number | null}} Hand */
/** @typedef {{type: string, name: string, system: {equipped?: boolean, melee?: boolean, missile?: boolean, damage?: {base?: {formula?: string}}, range?: {short?: number, medium?: number, long?: number}}}} Weapon */
/** @typedef {{uuid: string, took: number}} Hurt who was hurt, and by how much */
/** @typedef {{fight: string, hurt: Hurt[], platoon: string, disorders: boolean, brought: boolean, round: number, undone?: boolean}} Kept what an attack's card keeps to be taken back: whether it was enough to disorder, and whether the platoon was in order before */

const ATTACK_PREFIX = `${SKIRMISH_PREFIX}.attack`;
const loc = makeLoc(ATTACK_PREFIX);
const FLAG = "skirmishAttack";
const UNDO = "acksExtrasSkirmishUndo";
const MORALE = "acksExtrasMoraleDue";
export const PRESS = "acksExtrasSkirmishPress";
/** How near a body stands to one it can strike, in feet. */
const ENGAGED = 5;

const summed = (/** @type {{value: string}[]} */ rows = []) => rows.reduce((sum, { value }) => sum + (Number(value.replace("\u{2212}", "-").replaceAll(" ", "")) || 0), 0);
const boxOf = (/** @type {Body} */ token) => ({ ...storedPosition(token), ...tokenSize(/** @type {never} */ (token)) });

/**
 * What one body of a platoon strikes with: the whole of a creature's own attacks, or the one weapon it has in hand.
 * @param {Actor.Stored} actor
 * @param {Kind} kind
 * @returns {Weapon[]}
 */
function weaponsFor(actor, kind) {
  const all = /** @type {Weapon[]} */ (/** @type {unknown} */ (actor.items.filter((item) => item.type === ITEM_TYPE.weapon)));
  const of = all.filter(({ system }) => (kind === "missile" ? system.missile : system.melee !== false));
  const own = of.filter((item) => isNaturalWeapon(/** @type {never} */ (item), { ownerType: actor.type }));
  const held = of.filter((item) => !own.includes(item));
  const inHand = held.find(({ system }) => system.equipped) ?? held[0];
  return inHand ? [inHand] : own;
}

/** Whether a platoon has anything to shoot with. */
export const shoots = (/** @type {FightItem} */ item, /** @type {Platoon} */ { id }) => {
  const actor = platoonTokens(item, id).up[0]?.actor;
  return Boolean(actor) && weaponsFor(/** @type {Actor.Stored} */ (actor), "missile").length > 0;
};

/**
 * What the distance does to a platoon's shots (RR 127, 297): nothing near, the middle range's penalty beyond it, and none at all past the longest.
 * @param {Weapon | undefined} weapon
 * @param {number} feet
 * @returns {{reaches: boolean, value: number}}
 */
function shotAt(weapon, feet) {
  const { short = 0, long = 0 } = weapon?.system.range ?? {};
  const far = /** @type {{missileMedium?: number} | null} */ (optTable("battles", "figures"))?.missileMedium ?? 0;
  return { reaches: long <= 0 || feet <= long, value: short > 0 && feet > short ? 0 - far : 0 };
}

/** Who of a rank shoots at that distance, and what it does to the throw. */
function shotsOf(/** @type {Weapon | undefined} */ weapon, /** @type {number} */ feet, /** @type {Body[]} */ front) {
  const { reaches, value } = shotAt(weapon, feet);
  return { far: value, reaching: reaches ? front : [] };
}

const firstOf = (/** @type {Body[]} */ up) => /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (up[0]?.actor ?? null));

/** What one weapon of a routine throws, before the situation. */
function routineOf(/** @type {Actor.Stored} */ actor, /** @type {Weapon} */ weapon, /** @type {Kind} */ kind) {
  const parts = previewAttack(actor, /** @type {never} */ (weapon), { attackType: kind });
  const formula = weapon.system.damage?.base?.formula ?? "0";
  return { weapon, bonus: summed(parts?.attack), add: summed(parts?.damage), dice: listedDamage(formula)?.[0] ?? formula };
}

/** What a throw has to come to, null where either sheet does not say. */
function neededOn(/** @type {Actor.Stored} */ actor, /** @type {Actor.Stored} */ target) {
  const throwAt = numOrNull(/** @type {{attack?: {throw?: unknown}}} */ (/** @type {unknown} */ (actor.system)).attack?.throw);
  const ac = numOrNull(/** @type {{ac?: {value?: unknown}}} */ (/** @type {unknown} */ (target.system)).ac?.value);
  return throwAt === null || ac === null ? null : throwAt + ac;
}

/** Who of a rank is in contact with the foe, whom they can strike, and who stands behind those, the nearest first. */
export function engagedOf(/** @type {Body[]} */ front, /** @type {Body[]} */ foes, /** @type {number} */ pixels) {
  const boxes = foes.map((token) => ({ token, box: boxOf(token) }));
  const gaps = front.map((token) => ({ token, to: boxes.map((one) => ({ foe: one.token, feet: gapOf(boxOf(token), one.box, pixels) })) }));
  const pairs = gaps.map(({ token, to }) => ({ token, near: to.filter(({ feet }) => feet <= ENGAGED).map(({ foe }) => foe) })).filter(({ near }) => near.length > 0);
  const inReach = [...new Set(pairs.flatMap(({ near }) => near))];
  const least = new Map(foes.map((foe, at) => [foe, Math.min(...gaps.flatMap(({ to }) => to[at]?.feet ?? []))]));
  const beyond = foes.filter((foe) => !inReach.includes(foe)).toSorted((a, b) => (least.get(a) ?? 0) - (least.get(b) ?? 0));
  return { reaching: pairs.map(({ token }) => token), inReach, beyond };
}

/** Those of the shooters' own side in contact with the foe, whom a platoon's shots may strike too. */
const besideFoe = (/** @type {FightItem} */ item, /** @type {{side: import("./skirmish.mjs").SideKey, id: string, foes: Body[], pixels: number}} */ { side, id, foes, pixels }) => sideNow(item.system, side).platoons.filter((unit) => unit.id !== id).flatMap((unit) => engagedOf(platoonTokens(item, unit.id).up, foes, pixels).reaching);

/**
 * An attack as the sheets and the map work it, before a hand's figures and any throw.
 * @param {FightItem} item
 * @param {{id: string, against: string, kind: Kind, free?: boolean}} asked `free` for the attack a foe who turns away gives, which only those in contact make
 */
export function workAttack(item, { id, against, kind, free = false }) {
  const { side, unit: own } = platoonOf(item.system, id) ?? {};
  const foe = platoonOf(item.system, against)?.unit;
  const [ours, theirs] = [platoonTokens(item, id), platoonTokens(item, against)];
  const actor = firstOf(ours.up);
  const target = firstOf(theirs.up);
  if (!side || !own || !foe || !actor || !target) return null;
  const missile = kind === "missile";
  const weapons = weaponsFor(actor, kind);
  const [weapon] = weapons;
  const { feet: distance, pixels } = wayTo(item, id, against) ?? { feet: 0, pixels: 1 };
  const front = ours.up.slice(0, groundOf(own).across);
  const { far, reaching, inReach, beyond, astray } = missile
    ? { ...shotsOf(weapon, distance, front), inReach: theirs.up, beyond: [], astray: besideFoe(item, { side, id, foes: theirs.up, pixels }) }
    : { far: 0, ...engagedOf(front, theirs.up, pixels), astray: [] };
  const behind = free ? "" : secondRank(own.formation, { long: isLongWeapon(/** @type {never} */ (weapon ?? null)), missile });
  const statuses = (/** @type {Platoon} */ unit) => ({ statuses: new Set(unit.states) });
  const terms = attackMath({ attacker: statuses(own), target: statuses(foe), kind }).terms.reduce((sum, { value }) => sum + value, 0);
  const routine = weapons.map((one) => routineOf(actor, one, kind));
  const on = neededOn(actor, target);
  const at = breaksOf(foe);
  return {
    own, foe, behind, routine, distance, ours, theirs, terms, far, inReach, beyond, astray,
    worked: {
      front: reaching.length,
      second: behind ? Math.min(reaching.length, Math.max(0, ours.up.length - front.length)) : 0,
      on,
      bonus: (routine[0]?.bonus ?? 0) + terms + far,
      cleaves: cleavesInUnit(actor, /** @type {never} */ (weapon ?? null), kind) ?? 0,
      disorder: at.disorder, morale: at.morale,
    },
    leastFelled: at.leastFelled,
  };
}

/** @typedef {NonNullable<ReturnType<typeof workAttack>>} Worked */

const hpOf = (/** @type {Body} */ token) => Number(/** @type {{hp?: {value?: unknown}} | undefined} */ (/** @type {unknown} */ (token.actor?.system))?.hp?.value) || 0;

/** The figures an attack goes by: the worked ones, with a hand's over them. */
const over = (/** @type {Worked} */ { worked, own }, /** @type {Partial<Hand>} */ once) => /** @type {Worked["worked"]} */ (Object.fromEntries(Object.entries(worked).map(([key, value]) => {
  const name = /** @type {keyof Hand} */ (key);
  return [key, once[name] ?? own.strike[name] ?? value];
})));

/** Throw one die roll and the damage for each of these. */
const throwsOf = (/** @type {{bonus: number, add: number, dice: string}} */ { bonus, add, dice }) => (/** @type {number} */ count) => Promise.all(Array.from({ length: count }, async () => {
  const [thrown, damage] = await Promise.all([new Roll(attackDie()).evaluate(), new Roll(throwsAsDamage(dice) ? dice : "0").evaluate()]);
  return { natural: naturalOf(/** @type {never} */ (thrown)) ?? 0, total: thrown.total + bonus, damage: Math.max(1, damage.total + add) };
}));

/**
 * One platoon attacks another. Nothing is thrown where nobody is in reach or the figures cannot be read.
 * @param {FightItem} item
 * @param {{id: string, against: string, kind: Kind, free?: boolean, said?: Partial<Hand>}} asked
 * @returns {Promise<{felled: number, front: number} | null>}
 */
export async function platoonAttack(item, { said = {}, ...asked }) {
  const work = workAttack(item, asked);
  if (!work) return null;
  const { foe, routine, inReach, beyond, astray, ours } = work;
  const now = over(work, said);
  const { on } = now;
  if (on === null || routine.length === 0 || now.front < 1) return null;
  const pool = [...inReach, ...beyond, ...astray];
  const own = new Set(astray.map((token) => token.id ?? ""));
  const shooter = /** @type {Actor.Stored} */ (firstOf(ours.up));
  // Each of their own is hit on their own armor, and a hand's figure moves both alike.
  const needed = new Map(astray.map((token) => [token.id ?? "", (neededOn(shooter, /** @type {Actor.Stored} */ (token.actor)) ?? on) + on - (work.worked.on ?? on)]));
  const marks = pool.map((token) => ({ id: token.id ?? "", hp: hpOf(token), ac: 0 }));
  const health = new Map(marks.map(({ id, hp }) => [id, hp]));
  const actors = new Map(pool.map((token) => [token.id ?? "", token.actor]));
  // A typed bonus stands for the first attack; the others of a routine keep what sets them apart from it.
  const apart = now.bonus - work.worked.bonus;
  const reached = inReach.length > 0 ? inReach.length + astray.length : pool.length;
  // A hand that lets more throw than the map does has as many of the foe in reach.
  const rank = async (/** @type {number} */ count, /** @type {number} */ worked) => {
    const open = count > worked ? Math.max(reached, count) : reached;
    /** @type {import("./skirmish-logic.mjs").Blow[]} */
    const blows = [];
    for (const { weapon, bonus, add, dice } of routine) {
      const damage = attackDamageOf(/** @type {never} */ (weapon));
      const done = await strike({
        count, cleaves: now.cleaves, marks, open, random: asked.kind === "missile", chance: () => CONFIG.Dice.randomUniform(),
        throwAll: throwsOf({ bonus: bonus + work.terms + work.far + apart, add, dice }),
        hits: ({ natural, total }, { id }) => attackHits({ natural, total, target: needed.get(id) ?? on }),
        hurt: ({ id }, rolled) => planAttackApply(/** @type {never} */ ({ rolled, ...damage }), /** @type {never} */ (actors.get(id) ?? null)).applied ?? rolled,
      });
      blows.push(...done.blows);
    }
    const fatal = blows.filter(({ felled }) => felled);
    const strays = fatal.filter(({ target }) => own.has(target)).length;
    return { count, ...talliedOf(blows), felled: fatal.length - strays, strays };
  };
  const front = await rank(now.front, work.worked.front);
  const second = now.second > 0 ? await rank(now.second, work.worked.second) : null;
  const felled = front.felled + (second?.felled ?? 0);
  const struck = marks.filter(({ id, hp }) => hp < (health.get(id) ?? 0));
  const byId = new Map(pool.map((token) => [token.id ?? "", token]));
  const entries = struck.flatMap(({ id, hp }) => {
    const [target] = resolveTargets({ tokens: [/** @type {never} */ (byId.get(id))] });
    return target ? [{ target, amount: (health.get(id) ?? 0) - hp }] : [];
  });
  await adjustHp(entries);
  const down = Math.max(0, (foe.men ?? 0) - platoonTokens(item, foe.id).up.length);
  const after = shaken({ felled, down, at: { disorder: now.disorder, morale: foe.states.includes(STEADFAST) ? null : now.morale, leastFelled: work.leastFelled } });
  const states = after.disordered ? [...new Set([...foe.states, "disordered"])] : foe.states;
  if (after.disordered) await writePlatoons(item, { [foe.id]: { states } });
  await layOut(item, { ...foe, states });
  await closeRanks(item, astray);
  await postAttack(item, { asked, work, now, front, second, felled, down, after, hurt: struck.map(({ id, hp }) => ({ uuid: byId.get(id)?.uuid ?? "", took: (health.get(id) ?? 0) - hp })) });
  return { felled, front: now.front };
}

/** Close the ranks of the platoons these bodies stand in. */
async function closeRanks(/** @type {FightItem} */ item, /** @type {Body[]} */ bodies) {
  for (const id of new Set(bodies.map((token) => markOf(token)?.platoon ?? ""))) {
    const unit = platoonOf(item.system, id)?.unit;
    if (unit) await layOut(item, unit);
  }
}

/* ------------------------- its card ------------------------- */

function toldStrays(/** @type {string} */ foe, /** @type {(Rank | null)[]} */ ranks) {
  const count = ranks.reduce((sum, rank) => sum + (rank?.strays ?? 0), 0);
  return count > 0 ? loc("astray", { foe, n: String(count) }) : "";
}

/** One throw as the Judges' card lists it: a cleave with a plus, a hit with a dot, and one that fells with a cross. */
function toldBlow(/** @type {import("./skirmish-logic.mjs").Blow} */ { natural, total, hit, felled, cleave }) {
  const mark = felled ? " ✕" : " •";
  return `${cleave ? "+" : ""}${total} (${natural})${hit ? mark : ""}`;
}

/**
 * @typedef {{count: number, throws: number, hits: number, felled: number, strays: number, fellers: number, blows: import("./skirmish-logic.mjs").Blow[]}} Rank
 * @param {FightItem} item
 * @param {{asked: {kind: Kind, free?: boolean}, work: Worked, now: Worked["worked"], front: Rank, second: Rank | null, felled: number, down: number, after: {disordered: boolean, morale: boolean}, hurt: Hurt[]}} done
 */
async function postAttack(item, { asked, work, now, front, second, felled, down, after, hurt }) {
  const { own, foe, behind, theirs } = work;
  const names = { name: own.name, foe: foe.name };
  const standing = platoonTokens(item, foe.id).up;
  const next = behind === "reach" ? "reach" : "rotate";
  const words = (/** @type {Record<string, number>} */ said) => Object.fromEntries(Object.entries(said).map(([key, value]) => [key, String(value)]));
  const toneOf = (/** @type {Rank} */ { felled: fell }) => /** @type {"success" | "neutral"} */ (fell > 0 ? "success" : "neutral");
  const row = (/** @type {string} */ key, /** @type {Rank | null} */ rank) => (rank ? [{ name: loc(key), detail: loc("thrown", words({ count: rank.count, throws: rank.throws })), total: loc("hits", words({ hits: rank.hits })), outcome: loc("felled", words({ felled: rank.felled })), emphasis: toneOf(rank) }] : []);
  const rows = [...row("front", front), ...row(next, second)];
  const every = (/** @type {string} */ key, /** @type {Rank | null} */ rank) => (rank ? [`${loc(key)}: ${rank.blows.map(toldBlow).join(", ")}`] : []);
  const strays = toldStrays(foe.name, [front, second]);
  const told = [
    after.disordered ? loc("disordered", names) : "",
    strays,
    after.morale ? loc("morale", { ...names, down: String(down), men: String(foe.men ?? 0) }) : "",
    pictureOf(foe.formation) === "mounted" ? loc("mounts") : "",
  ].filter(Boolean);
  const speaker = [...standing, ...theirs.up][0]?.actor?.uuid ?? "";
  const pressed = asked.kind === "melee" && !asked.free && standing.length > 0 && presses(skirmishTables().figures, front.fellers, front.count);
  await postToJudges(/** @type {never} */ ({
    content: renderRollCard({
      title: loc(asked.free ? "freeTitle" : "title"), subtitle: loc("subtitle", names),
      sections: [{ rows }],
      footnote: loc("needed", { on: String(now.on), bonus: String(now.bonus), cleaves: String(now.cleaves) }),
      lines: [...told, ...every("front", front), ...every(next, second), loc("cite")],
      buttons: [
        ...(after.morale && speaker ? [{ action: MORALE, label: loc("rollMorale", names), rolls: true, data: { actorUuid: speaker } }] : []),
        ...(pressed ? [{ action: PRESS, label: loc("press"), icon: "fa-solid fa-person-military-pointing", tooltip: loc("pressTip"), data: { fight: item.id, platoon: own.id, against: foe.id } }] : []),
        { action: UNDO, label: loc("undo"), icon: "fa-solid fa-rotate-left" },
      ],
    }),
    flags: { [MODULE_ID]: { [FLAG]: { fight: item.id, hurt, platoon: foe.id, disorders: after.disordered, brought: after.disordered && !foe.states.includes("disordered"), round: roundOf(item) } } },
  }));
  await postToTable(/** @type {never} */ ({ content: renderRollCard({
    title: loc(asked.free ? "freeTitle" : "title"), subtitle: loc("subtitle", names),
    sections: [{ rows: rows.map(({ name, outcome, emphasis }) => ({ name, total: "", outcome, emphasis })) }],
    lines: [after.disordered ? loc("disordered", names) : "", strays].filter(Boolean).concat(loc("fell", { ...names, felled: String(felled) })),
  }) }));
}

const roundOf = (/** @type {FightItem} */ { system }) => game.combats.get(system.skirmish.combatId)?.round ?? 0;
const keptOn = (/** @type {{flags: object}} */ { flags }) => /** @type {Kept | undefined} */ (/** @type {Record<string, Record<string, unknown> | undefined>} */ (flags)[MODULE_ID]?.[FLAG]);

/** Whether taking an attack back ends a platoon's disorder: the attacks of its round brought it, and none that is left is enough for it. */
function calms(/** @type {Kept} */ { fight, platoon, round }, /** @type {string | null} */ id) {
  const shook = game.messages.contents.flatMap((message) => {
    const told = keptOn(message);
    return told?.disorders === true && told.fight === fight && told.platoon === platoon && told.round === round ? [{ ...told, id: message.id }] : [];
  });
  return shook.some(({ brought }) => brought) && shook.every((one) => one.id === id || one.undone);
}

/**
 * Take an attack back: the hit points it took and the disorder it brought, and nothing of what fell on the platoon since.
 * @param {ChatMessage.Stored} message
 */
async function undo(message) {
  const kept = keptOn(message);
  if (!game.user.isGM || !kept || kept.undone) return;
  await message.update(/** @type {never} */ ({ flags: { [MODULE_ID]: { [FLAG]: { undone: true } } } }));
  /** @type {Body[]} */
  const healed = [];
  for (const { uuid, took } of kept.hurt) {
    const token = /** @type {Body | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid))));
    if (token) healed.push(token);
    if (token) await adjustHp(/** @type {never} */ (resolveTargets({ tokens: [/** @type {never} */ (token)] }).map((target) => ({ target, amount: took }))), { mode: "heal" });
  }
  const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(kept.fight)));
  const unit = item && platoonOf(item.system, kept.platoon)?.unit;
  if (!unit) return;
  // An order of a later round has ended the disorder this one brought.
  if (kept.disorders && kept.round === roundOf(item) && calms(kept, message.id)) await writePlatoons(item, { [unit.id]: { states: unit.states.filter((state) => state !== "disordered") } });
  await closeRanks(item, healed);
}

/**
 * Listen for what is pressed on an attack's card.
 * @param {(said: {fight: string, platoon: string, against: string}) => unknown} press moves a platoon up after its attack
 */
export function installAttackCards(press) {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    if (keptOn(message)?.undone) for (const button of html.querySelectorAll(`[data-action="${UNDO}"]`)) /** @type {HTMLButtonElement} */ (button).disabled = true;
    bindCardButtons(html, {
      [`[data-action="${UNDO}"]`]: () => undo(/** @type {ChatMessage.Stored} */ (message)),
      [`[data-action="${PRESS}"]`]: (button) => press({ fight: button.dataset["fight"] ?? "", platoon: button.dataset["platoon"] ?? "", against: button.dataset["against"] ?? "" }),
    });
  });
}

// @ts-check
/* global game, Roll */
/**
 * A fight in the wilds as an item (JJ 281-286): how one is made from an
 * encounter or a lair, who goes, the one roll and what it does, and the press
 * that writes it to the sheets. Until that press nothing but the item changes.
 * The arithmetic is `fight-logic.mjs`, the window `fight-sheet.mjs`.
 */
import { classLevel, hirelingKind } from "../lib/actor-read.mjs";
import { automationOn } from "../lib/automations.mjs";
import { groupTree, isGroupActor } from "../lib/group-logic.mjs";
import { gpLabel } from "../lib/figure-text.mjs";
import { signed } from "../lib/frame-model.mjs";
import { monsterXpTables, workMonsterXp, xpFactsOf } from "../lib/monster-xp.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { bandsFrom } from "./unit-source.mjs";
import { postToJudges, postToTable } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import * as services from "../lib/services.mjs";
import { loadVariantCreatures } from "../lib/template-variants.mjs";
import { rollThrow } from "../lib/throws.mjs";
import { docOf, makeLoc } from "../lib/util.mjs";
import { dayOfWorldTime } from "../lib/world-time.mjs";
import { writeUnit } from "./battle-army.mjs";
import { battleSet, battleTables } from "./battle.mjs";
import { calamitiesOf } from "./battle-logic.mjs";
import { FIGHT_TYPE, MODULE_ID } from "./constants.mjs";
import { fullShares, hurtFor, lossOf, mostParts, recovers, spoilsOf, trooperXp, workFight } from "./fight-logic.mjs";
import { companyOf, foraySet, hurtRow, partiesNow, tablesNow, toneOf } from "./foray.mjs";
import { LOST, fallen, figure, outcomeAt } from "./foray-logic.mjs";
import { awardXp, divideXp } from "./xp-shares.mjs";
import { readBonuses } from "./xp-app.mjs";
import { readersOf } from "./xp-limit.mjs";

/** @typedef {import("./fight-logic.mjs").Fight} Fight */
/** @typedef {import("./fight-logic.mjs").Foe} Foe */
/** @typedef {import("./fight-logic.mjs").Hand} Hand */
/** @typedef {import("./fight-logic.mjs").Hero} Hero */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./foray-logic.mjs").Outcome} Outcome */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {"wounded" | "worn" | "held" | "owed" | "slain"} Happened */
/** @typedef {{id: string, happened: Happened, fell: number | null, back: number | null}} Toll */
/**
 * @typedef {{outcome: string, name: string, lost: boolean, recovers: boolean, trace: string, total: number | null, share: number | null, strength: number | null, level: number | null, worth: number,
 *   heroes: string[], hurt: string[], units: Toll[], gains: {uuid: string, xp: number | null}[], trooper: number | null, coin: number | null, magic: number | null, letter: string, pot: string, hoard: boolean,
 *   thrown: boolean, items: string[], parts: boolean, partsGp: number | null, done: string[]}} Result
 */
/** @typedef {{commander: string, points: number | null, reach: number | null, strategic: number | null, spent: number, against: string}} Side a side of a skirmish: a hand's figures over its commander's, and what is spent this round */
/**
 * @typedef {Fight & {placeUuid: string, messageId: string, parties: string[], heroes: string[], out: string[], rear: string[], earlier: number | null, splitThrown: boolean, reason: string, dice: string,
 *   shows: "nothing" | "difficulty" | "all", state: "open" | "rolled" | "evaded" | "applied", at: number | null, result: Result, bands: Platoon[],
 *   skirmish: {scale: "" | "combat" | "skirmish" | "battle", sceneId: string, combatId: string, ours: Side, theirs: Side}}} FightSystem
 */
/** @typedef {Item.Stored & {system: FightSystem}} FightItem */
/** @typedef {{modifier?: number | null, outcome?: string, name?: string, lost?: boolean, recovers?: boolean, wounds?: number | null, share?: number | null, byHand?: boolean, felled?: Record<string, number>, hurt?: string[]}} Said What a hand said of the roll; the rest is worked out or thrown. */

export const FIGHT_PREFIX = "ACKS-FORMATION.fight";
const loc = makeLoc(FIGHT_PREFIX);

/** The world settings of the optional rules, off until a Judge asks for one, and the pages each is on. */
const OPTIONAL = Object.freeze({ rear: "fightRear", several: "fightSeveral", situation: "fightSituation", split: "fightSplit", parts: "fightParts" });

const PERCENT = 100;
const SAVE_DIE = "1d20";

/** Register the optional rules of a fight in the wilds. At `init`. */
export function registerFightRules() {
  const world = /** @type {{settings: {register: (scope: string, key: string, data: object) => unknown}}} */ (/** @type {unknown} */ (game));
  /** @param {string} key */
  const rule = (key) => world.settings.register(MODULE_ID, key, { name: `${FIGHT_PREFIX}.setting.${key}.name`, hint: `${FIGHT_PREFIX}.setting.${key}.hint`, scope: "world", config: false, type: Boolean, default: false });
  rule("fightRear");
  rule("fightSeveral");
  rule("fightSituation");
  rule("fightSplit");
  rule("fightParts");
}

/** Which optional rules this world plays by. */
export const optionsNow = () => /** @type {import("./fight-logic.mjs").Options} */ (Object.fromEntries(Object.entries(OPTIONAL).map(([rule, key]) => [rule, automationOn(key)])));

/** @param {{type?: string}} item */
export const isFight = (item) => item.type === FIGHT_TYPE;

/** @returns {FightItem[]} */
const fightsNow = () => /** @type {FightItem[]} */ (/** @type {unknown} */ (game.items.filter(isFight)));

/** The fights had about a place, the newest first. */
export const fightsAt = (/** @type {string} */ placeUuid) => fightsNow().filter(({ system }) => system.placeUuid === placeUuid).toReversed();

/* ------------------------- who goes ------------------------- */

/** @typedef {Hero & {img: string, going: boolean, partyId: string}} Goer */

/**
 * The characters a fight could take, its parties' and those dropped on it, and whether each goes. One with no level is no part of an expedition.
 * @param {FightSystem} system
 * @returns {Goer[]}
 */
function goersOf({ parties, heroes, out, rear }) {
  const from = parties.flatMap((partyId) => companyOf({ partyId, out }).map(({ uuid }) => ({ uuid, partyId })));
  const all = new Map([...heroes.map((uuid) => ({ uuid, partyId: "" })), ...from].map((one) => [one.uuid, one]));
  return [...all.values()].flatMap(({ uuid, partyId }) => {
    const actor = /** @type {{type: string, name: string, img: string | null, system: {retainer?: {managerid?: string}}} | null} */ (/** @type {unknown} */ (docOf(uuid)));
    if (actor?.type !== "character" || classLevel(actor) < 1) return [];
    return [{ uuid, partyId, name: actor.name, img: actor.img ?? "", level: classLevel(actor), rear: rear.includes(uuid), going: !out.includes(uuid), employer: hirelingKind(actor) ? actor.system.retainer?.managerid ?? "" : null }];
  });
}

/**
 * How many fights the same people had earlier today.
 * @param {FightItem} item
 * @param {Goer[]} goers
 */
function fightsBefore(item, goers) {
  const until = item.system.at ?? game.time.worldTime;
  const mine = new Set(goers.map(({ uuid }) => uuid));
  return fightsNow().filter(({ id, system: { state, at, result } }) => id !== item.id && (state === "rolled" || state === "applied") && at !== null && at <= until && dayOfWorldTime(at) === dayOfWorldTime(until) && result.heroes.some((uuid) => mine.has(uuid))).length;
}

/**
 * A fight as it stands: who goes and what the roll would be made on.
 * @param {FightItem} item
 */
export function fightNow(item) {
  const goers = goersOf(item.system);
  const heroes = goers.filter(({ going }) => going);
  const counted = fightsBefore(item, heroes);
  return { goers, heroes, counted, ...workFight(tablesNow(), item.system, { heroes, earlier: item.system.earlier ?? counted, options: optionsNow() }) };
}

/** The dice of the resolution roll, "" while nobody has said. */
export const diceOf = (/** @type {FightItem} */ { system: { dice } }) => dice || String(tablesNow().figures["dice"] ?? "");

/* ------------------------- the record ------------------------- */

/** @typedef {Partial<Omit<FightSystem, "hand" | "result">> & {hand?: Partial<Hand>, result?: Partial<Result>}} Change */

/**
 * Write a fight, each write in its turn; what is worked out of the fight itself is a function of it.
 * @param {FightItem} item
 * @param {Change | ((now: FightSystem) => Change)} change
 */
export const writeFight = (item, change) => inTurn(item, async () => {
  const now = /** @type {FightSystem} */ (/** @type {unknown} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (item.system)).toObject()));
  await item.update(/** @type {never} */ ({ system: typeof change === "function" ? change(now) : change }));
});

/** @typedef {{uuid?: string, variant?: string, name: string, count: number, xp?: number | null}} Met `variant`: which one of a template's */

/**
 * What one creature is worth: what its sheet states, else what the imported table makes of it.
 * @param {unknown} sheet
 * @returns {number | null}
 */
function worthOfOne(sheet) {
  const { rating, stated } = xpFactsOf(/** @type {never} */ (sheet));
  return stated ?? workMonsterXp(rating, monsterXpTables())?.xp ?? null;
}

/**
 * The rows a creature or a group makes among those met: one for each kind of body, those of the groups inside it included.
 * @param {string} uuid
 * @param {{count?: number, name?: string, variant?: string}} [said]
 * @returns {Promise<Foe[]>}
 */
export async function foesFrom(uuid, { count = 1, name = "", variant = "" } = {}) {
  /** @typedef {Actor.Stored & {system: {stacks?: {key?: string, template: {label: string, snapshot: object}, size: {current: number}}[]}}} Body */
  const actor = /** @type {Body | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid))));
  const row = (/** @type {string} */ called, /** @type {number} */ many, /** @type {unknown} */ sheet, from = { uuid, stackKey: "" }) => ({ ...from, id: foundry.utils.randomID(), name: called, count: many, xp: sheet ? worthOfOne(sheet) : null, shown: false });
  if (!actor || !isGroupActor(/** @type {never} */ (actor))) return [row(name || (actor?.name ?? ""), count, variant ? (await loadVariantCreatures()).find((one) => one.uuid === uuid && one.variant === variant) : actor)];
  return /** @type {Body[]} */ (groupTree(actor)).flatMap((group) => (group.system.stacks ?? []).filter(({ size }) => size.current > 0)
    .map(({ key = "", template, size }) => row(template.label, size.current, template.snapshot, { uuid: group.uuid, stackKey: key })));
}

/**
 * Make a fight and open its window. One already made of the same encounter card is opened instead.
 * @param {{name: string, met?: Met[], parties?: string[], placeUuid?: string, messageId?: string, lair?: boolean}} from
 */
export async function openFight({ name, met = [], messageId = "", ...said }) {
  if (!game.user.isGM) return null;
  const before = messageId ? fightsNow().find(({ system }) => system.messageId === messageId) : undefined;
  if (!before) await foraySet.load();
  const foes = before ? [] : (await Promise.all(met.map(async ({ uuid = "", ...one }) => (uuid ? foesFrom(uuid, one) : [{ id: foundry.utils.randomID(), uuid, stackKey: "", xp: null, shown: false, ...one }])))).flat();
  const item = before ?? await Item.implementation.create(/** @type {never} */ ({ name, type: FIGHT_TYPE, system: { ...said, messageId, foes, bands: await bandsFrom(foes) } }));
  const { sheet } = /** @type {{sheet?: {render: (options: {force: boolean}) => unknown} | null}} */ (/** @type {unknown} */ (item));
  sheet?.render({ force: true });
  return item;
}

/* ------------------------- the roll ------------------------- */

/**
 * @param {string} formula
 * @param {Rolled[]} rolls
 */
async function throwDice(formula, rolls) {
  const roll = await new Roll(formula).evaluate();
  rolls.push(roll);
  return roll.total;
}

/**
 * The result a roll comes to, or the one a hand named.
 * @param {FightItem} item
 * @param {number | null} modifier
 * @param {Said} said
 * @param {Rolled[]} rolls
 * @returns {Promise<{outcome: Outcome, back: boolean, trace: string, total: number | null} | null>}
 */
async function settle(item, modifier, said, rolls) {
  const { outcomes } = tablesNow();
  const named = outcomes.find(({ id }) => id === said.outcome);
  if (said.byHand) {
    const outcome = named ?? { id: said.lost ? LOST : "", name: said.name ?? "", min: null, max: null, share: said.share ?? PERCENT };
    return { outcome, back: named ? recovers(named.id) : said.recovers === true, trace: "", total: null };
  }
  const formula = diceOf(item);
  if (modifier === null || !Roll.validate(formula)) return null;
  const thrown = await rollThrow({ formula, parts: [], asked: { value: modifier, label: loc("modifier") } });
  const outcome = named ?? outcomeAt(outcomes, thrown.total);
  if (!outcome) return null;
  rolls.push(thrown.roll);
  return { outcome, back: recovers(outcome.id), trace: traceLine(thrown.roll), total: thrown.total };
}

/**
 * What became of a platoon.
 * @param {Platoon} unit
 * @param {{lost: boolean, wounded: boolean, total: number | null, felled: number | undefined}} by `total` what its save came to
 * @returns {Happened}
 */
function becameOf({ save }, { lost, wounded, total, felled }) {
  if (lost) return "slain";
  if (felled !== undefined) return felled > 0 ? "worn" : "held";
  if (wounded) return "wounded";
  if (total === null) return "owed";
  return total >= (save ?? 0) ? "held" : "worn";
}

/**
 * What the fight does to one platoon: the wounded lose their part, the rest throw Death or wear down (JJ 284).
 * @param {Platoon} unit
 * @param {Outcome} outcome
 * @param {{wounded: boolean, back: boolean, rolls: Rolled[], felled: number | undefined}} how `felled` is how many a skirmish cost it, which no die says again
 * @returns {Promise<{toll: Toll, row: RollCardRow}>}
 */
async function wearUnit(unit, outcome, { wounded, back, rolls, felled }) {
  const { figures } = tablesNow();
  const lost = outcome.id === LOST;
  const played = lost ? undefined : felled;
  const total = lost || wounded || played !== undefined || unit.save === null ? null : await throwDice(SAVE_DIE, rolls);
  const happened = becameOf(unit, { lost, wounded, total, felled: played });
  const none = happened === "held" || happened === "owed";
  const loss = none ? { fell: 0, back: 0 } : lossOf(unit, outcome.id, wounded, figures, played);
  const toll = { id: unit.id, happened, fell: loss.fell, back: back || loss.back === null ? loss.back : 0 };
  const tones = /** @type {const} */ ({ held: "success", owed: "neutral", wounded: "failure", worn: "failure", slain: "failure" });
  return { toll, row: { name: unit.name || loc("platoon"), detail: none || toll.fell === null ? "" : loc("card.fell", { fell: String(toll.fell), back: String(toll.back) }), total: total ?? "—", ...(total === null || unit.save === null ? {} : { target: unit.save }), outcome: loc(`happened.${happened}`), emphasis: tones[happened] } };
}

/**
 * How many have a mortal wound, by the hand's word or the result's die.
 * @param {Outcome} outcome
 * @param {number} participants
 * @param {Said} said
 * @param {Rolled[]} rolls
 */
async function countHurt(outcome, participants, said, rolls) {
  if (outcome.id === LOST) return participants;
  if (typeof said.wounds === "number") return Math.min(participants, Math.max(0, said.wounds));
  const thrown = outcome.wounds && Roll.validate(outcome.wounds) ? await throwDice(outcome.wounds, rolls) : 0;
  return hurtFor(thrown, participants, tablesNow().figures);
}

/**
 * Settle the fight by one roll, or by what a hand says it came to. The item keeps what came of it; no sheet is touched.
 * @param {FightItem} item
 * @param {Said} [said]
 * @returns {Promise<boolean>} whether there was anything to roll on
 */
export async function rollFight(item, said = {}) {
  const tables = tablesNow();
  const now = fightNow(item);
  /** @type {Rolled[]} */
  const rolls = [];
  const settled = now.heroes.length === 0 ? null : await settle(item, said.modifier ?? now.modifier, said, rolls);
  if (!settled) return false;
  const { outcome, back, trace, total } = settled;
  const rear = optionsNow().rear;
  const company = [...now.heroes.map((hero) => ({ id: hero.uuid, rear: rear && hero.rear, unit: false })), ...now.units.map(({ id }) => ({ id, rear: false, unit: true }))];
  const hurt = new Set(fallen(company, said.hurt ? 0 : await countHurt(outcome, company.length, said, rolls), () => CONFIG.Dice.randomUniform()).map(({ id }) => id));
  for (const uuid of said.hurt ?? []) hurt.add(uuid);
  const worn = [];
  // Every platoon that stood on the map bears what it lost there, also one the heroes are too few to lead in the one roll.
  const { felled } = said;
  const bore = felled ? item.system.units.filter(({ id }) => id in felled) : now.units;
  for (const unit of bore) worn.push(await wearUnit(unit, outcome, { wounded: hurt.has(unit.id), back, rolls, felled: felled?.[unit.id] }));
  const share = said.share ?? outcome.share;
  const { gp, letter, rolls: magic } = spoilsOf(tables, { outcome: { ...outcome, share }, worth: now.worth ?? 0, level: now.level, lair: item.system.lair });
  const people = now.heroes.filter(({ uuid }) => hurt.has(uuid));
  await writeFight(item, {
    state: "rolled", at: game.time.worldTime,
    result: {
      outcome: outcome.id, name: outcome.name, lost: outcome.id === LOST, recovers: back, trace, total, share, strength: now.strength.value, level: now.level, worth: now.worth ?? 0,
      heroes: now.heroes.map(({ uuid }) => uuid), hurt: people.map(({ uuid }) => uuid), units: worn.map(({ toll }) => toll), gains: [], trooper: trooperXp(now.level, now.strength.value, tables.figures), coin: gp, magic, letter,
      pot: "", hoard: false, thrown: false, items: [], parts: false, partsGp: null, done: [],
    },
  });
  await postCards(item, { now, outcome, trace, total, people, worn: worn.map(({ row }) => row), gp }, rolls);
  return true;
}

/**
 * The Judges' card of a roll, and the players' as far as the fight shows it to them.
 * @param {FightItem} item
 * @param {{now: ReturnType<typeof fightNow>, outcome: Outcome, trace: string, total: number | null, people: Goer[], worn: RollCardRow[], gp: number}} rolled
 * @param {Rolled[]} rolls
 */
async function postCards(item, { now, outcome, trace, total, people, worn, gp }, rolls) {
  const lost = outcome.id === LOST;
  const { shows } = item.system;
  const steps = [...now.moved, ...now.adds].filter(({ value }) => value !== 0).map(({ key, value }) => `${loc(`line.${key}`)} ${signed(value)}`).join(", ");
  const hard = now.difficulty?.name ?? "";
  const row = { name: item.name, detail: [now.base && loc("card.began", { name: now.base.name }), steps, hard && loc("card.hard", { name: hard })].filter(Boolean).join(". "), trace, total: total ?? "—", outcome: outcome.name, emphasis: toneOf(outcome) };
  const learned = trooperXp(now.level, now.strength.value, tablesNow().figures);
  const lines = lost ? [loc("card.lost")] : [
    loc("card.won", { xp: String(now.worth ?? 0), gp: gpLabel(gp) }),
    now.units.length > 0 && learned !== null ? loc("card.troopers", { xp: String(learned) }) : "",
    loc("card.next"),
  ].filter(Boolean);
  const hurt = [...people.map((one) => hurtRow(one, lost)), ...worn];
  const content = renderRollCard({ title: loc("card.title"), note: loc("card.note", { strength: String(now.strength.value), level: String(now.level ?? "—") }), sections: [{ rows: [row] }, ...(hurt.length > 0 ? [{ title: loc("card.hurt"), rows: hurt }] : [])], lines: [...lines, loc("card.cite")] });
  await postToJudges(/** @type {never} */ ({ content, rolls }));
  if (shows === "nothing") return;
  const all = shows === "all";
  const fell = people.map(({ name }) => name).join(", ");
  // The fight is named after all it was opened with, those players have not been shown included.
  const title = item.system.foes.some(({ name, shown }) => !shown && name && item.name.includes(name)) ? loc("card.title") : item.name;
  await postToTable(/** @type {never} */ ({ content: renderRollCard({
    title,
    sections: [{ rows: [all ? { ...row, name: title } : { ...row, name: title, detail: hard, trace: "", total: "—" }] }],
    lines: [fell ? loc(lost ? "card.allDead" : "card.fallen", { names: fell }) : "", all ? "" : loc("card.judgeHands"), ...(all ? lines.slice(0, -1) : [])].filter(Boolean),
  }) }));
}

/**
 * Throw whether an encounter can be taken in parts, and in how many (JJ 286).
 * @param {FightItem} item
 */
export async function throwSplit(item) {
  const { figures } = tablesNow();
  const { danger } = fightNow(item);
  const most = mostParts(danger, figures);
  const chance = figure(figures, "splitChance");
  const formula = String(figures["splitDice"] ?? "");
  if (most < 2 || !Roll.validate(formula)) return false;
  /** @type {Rolled[]} */
  const rolls = [];
  const total = await throwDice(`1d${PERCENT}`, rolls);
  const parts = total <= chance ? Math.min(most, await throwDice(formula, rolls)) : 1;
  await writeFight(item, { parts, splitThrown: true });
  await postToJudges(/** @type {never} */ ({ rolls, content: renderRollCard({
    title: loc("card.splitTitle"), subtitle: item.name,
    sections: [{ rows: [{ name: loc("line.split"), detail: loc("card.splitMost", { most: String(most) }), total, target: chance, targetSuffix: "-", outcome: loc(parts > 1 ? "card.splitInto" : "card.splitNone", { parts: String(parts) }), emphasis: "neutral" }] }],
    lines: [loc("card.splitCite")],
  }) }));
  return true;
}

/* ------------------------- what comes of it ------------------------- */

/**
 * The experience of a fight divided among those who fought, as it would be given now (JJ 284). Hirelings sent alone learn by the imported part.
 * @param {FightItem} item
 */
export async function gainsOf({ system: { result } }) {
  const actors = /** @type {Actor.Stored[]} */ (/** @type {unknown} */ (result.heroes.map(docOf).filter(Boolean)));
  const alone = actors.length > 0 && actors.every((actor) => hirelingKind(actor));
  const part = tablesNow().figures["hirelingXp"];
  const total = result.lost ? 0 : result.worth * (alone && typeof part === "number" ? part : 1);
  const typed = Object.fromEntries(result.gains.flatMap(({ uuid, xp }) => (xp === null ? [] : [[uuid, String(xp)]])));
  return divideXp(/** @type {never} */ (actors), total, /** @type {never} */ (readersOf(await readBonuses(actors), typed)));
}

/**
 * The treasure of a fight as it stands: the coin, less what is taken in monster parts, and what those who stayed away are owed.
 * @param {FightSystem} system
 */
export function treasureOf(system) {
  const { result } = system;
  const coin = result.coin ?? 0;
  const parts = optionsNow().parts && result.parts ? Math.min(coin, result.partsGp ?? Math.min(coin, result.worth)) : 0;
  const fought = new Set(result.heroes);
  const sent = fullShares(goersOf(system).filter(({ uuid }) => fought.has(uuid)));
  const left = coin - parts;
  const away = sent ? Math.round((left * sent.employers.length) / sent.shares) : 0;
  return { coin, parts, left, away, sent, each: sent ? Math.round(left / sent.shares) : 0 };
}

/** @typedef {{stage?: (found: {name: string, gp: number, letter: string, times: number, items?: unknown[], into?: string}) => Promise<{uuid: string} | null>, offer?: (found: {name: string, what: string, letter: string, creature?: unknown}) => Promise<{uuid: string} | null>}} Finds */
const finds = () => /** @type {Finds | null} */ (services.get("treasure-finds"));

/**
 * Throw a lair's own hoard into a pot, in place of the average coin and the magic the table gives for it.
 * @param {FightItem} item
 */
export async function throwHoard(item) {
  if (item.system.result.thrown) return false;
  const creature = /** @type {unknown} */ (docOf(item.system.foes.toSorted((a, b) => b.count - a.count)[0]?.uuid ?? ""));
  const pot = await finds()?.offer?.({ name: item.name, what: item.name, letter: "", creature });
  if (!pot) return false;
  await writeFight(item, { result: { pot: pot.uuid, hoard: true, coin: 0, magic: 0 } });
  return true;
}

/**
 * Throw the magic a treasure of this worth holds, into the fight's pot.
 * @param {FightItem} item
 */
export async function throwMagic(item) {
  const { magic, letter, pot, thrown } = item.system.result;
  if (thrown || !magic || !letter) return false;
  const staged = await finds()?.stage?.({ name: item.name, gp: 0, letter, times: magic, into: pot });
  if (!staged) return false;
  await writeFight(item, { result: { pot: staged.uuid, thrown: true } });
  return true;
}

/** Whether what a platoon lost shakes its loyalty (RR 429). */
export const shakes = (/** @type {Platoon | undefined} */ unit, /** @type {Toll} */ { fell }) => Boolean(unit?.groupUuid) && calamitiesOf(/** @type {never} */ ({ unit: { troops: unit?.men ?? 0, state: "" }, dead: fell ?? 0, back: 0, deserted: 0, prisoners: 0 }), battleTables().figures) > 0;

/** @typedef {{countCalamities: (group: unknown, count: number, note: string) => Promise<void>, rollLoyalty: (group: unknown, how: {more: number, event: Event}) => Promise<void>, ready: () => Promise<unknown>}} Army */
const army = () => /** @type {Army | null} */ (services.get("army"));

/**
 * Throw the loyalty of a group whose platoon was badly hurt.
 * @param {FightItem} item
 * @param {string} groupUuid
 * @param {Event} event
 */
export async function throwLoyalty(item, groupUuid, event) {
  const group = docOf(groupUuid);
  if (!group || item.system.state !== "applied") return;
  await army()?.rollLoyalty(group, { more: 0, event });
  await writeFight(item, ({ result }) => ({ result: { done: [...new Set([...result.done, groupUuid])] } }));
}

/**
 * Take the platoons' losses off the groups they came from: the dead fall, and those who recover rest for the imported time.
 * @param {FightItem} item
 * @returns {Promise<RollCardRow[]>}
 */
async function writeTolls({ name, system: { units, result } }) {
  await Promise.all([battleSet.load(), army()?.ready()]);
  const weeks = tablesNow().figures["recoverWeeks"];
  /** @type {RollCardRow[]} */
  const rows = [];
  /** @type {Set<unknown>} */
  const shaken = new Set();
  for (const toll of result.units) {
    const unit = units.find(({ id }) => id === toll.id);
    const { fell, back } = toll;
    if (!unit || unit.men === null || !unit.groupUuid || !fell) continue;
    const dead = fell - Math.min(fell, back ?? 0);
    const told = await writeUnit(/** @type {never} */ (army()), { ...unit, troops: unit.men, left: null }, { back: fell - dead, deserted: 0, prisoners: 0, left: unit.men - dead }, { note: name, weeks: typeof weeks === "number" ? weeks : undefined });
    if (!told) continue;
    rows.push({ name: told.name, detail: loc("card.rests", { back: String(told.hurt) }), total: told.dead });
    if (shakes(unit, toll) && told.group.system.stacks.some(({ size }) => size.current > 0)) shaken.add(told.group);
  }
  for (const group of shaken) await army()?.countCalamities(group, 1, name);
  return rows;
}

/**
 * Put the treasure in a pot, and what is owed to those who sent hirelings alone in another.
 * @param {FightItem} item
 */
async function stageTreasure(item) {
  const { name, system } = item;
  const { result } = system;
  const { left, away, parts, sent } = treasureOf(system);
  const items = /** @type {object[]} */ (result.items.map(docOf).filter(Boolean));
  const { implementation: Thing } = Item;
  if (parts > 0) items.push(new Thing(/** @type {never} */ ({ name: loc("partsItem"), type: "item", system: { cost: parts } })));
  const times = result.thrown ? 0 : result.magic ?? 0;
  if (left - away > 0 || items.length > 0 || times > 0) await finds()?.stage?.({ name, gp: left - away, letter: result.letter, times, items, into: result.pot });
  if (away > 0) await finds()?.stage?.({ name: loc("awayPot", { name, names: employersOf(sent?.employers ?? []) }), gp: away, letter: "", times: 0 });
}

/** The names of those who stayed away, by their ids. */
export const employersOf = (/** @type {string[]} */ ids) => ids.map((id) => game.actors.get(id)?.name ?? loc("someone")).join(", ");

/**
 * Write a rolled fight to the sheets, once: losses, experience and treasure.
 * @param {FightItem} item
 */
export async function applyFight(item) {
  // Marked first, by what stands when its turn comes, so a second press gives nothing twice.
  const claim = { mine: false };
  await writeFight(item, ({ state }) => {
    claim.mine = state === "rolled";
    return claim.mine ? { state: "applied" } : {};
  });
  if (!claim.mine) return false;
  const { result } = item.system;
  const rows = await writeTolls(item);
  const division = await gainsOf(item);
  await awardXp(division);
  if (!result.lost) await stageTreasure(item);
  const { left } = treasureOf(item.system);
  await postToJudges(/** @type {never} */ ({ content: renderRollCard({
    title: loc("card.appliedTitle"), subtitle: item.name,
    sections: [
      ...(division.rows.length > 0 ? [{ title: loc("experience"), rows: division.rows.map(({ name, xp }) => ({ name, total: xp })) }] : []),
      ...(rows.length > 0 ? [{ title: loc("platoons"), rows }] : []),
    ],
    lines: [!result.lost && left > 0 ? loc("card.pot", { gp: gpLabel(left) }) : "", result.trooper && result.units.length > 0 && !result.lost ? loc("card.troopers", { xp: String(result.trooper) }) : "", loc("card.cite")].filter(Boolean),
  }) }));
  return true;
}

/** Whether a party still stands in the world, by its id. */
export const partyNamed = (/** @type {string} */ id) => partiesNow().find((party) => party.id === id) ?? null;

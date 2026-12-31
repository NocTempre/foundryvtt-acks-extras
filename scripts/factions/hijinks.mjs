// @ts-check
/* global game, Roll, foundry, ChatMessage */
/**
 * The hijinks of a live syndicate (RR 360-369): the fee and the days of an
 * order, the crew's throws, the arrests, the trials and the tribute. The
 * arithmetic is `hijinks-logic.mjs`. Every figure a press works out lands in a
 * field of the Hijinks tab, and each press writes the syndicate once.
 */
import { FACTION_TYPE, LANG_PREFIX } from "./constants.mjs";
import {
  aidsOf, bandAt, bareKinds, chargeAt, sameCrime, crewOutcome, crewParts, daysLeft, defenceCost, earningLevel, honchoOf, incomeWith, isCaught, memberTribute, pleaOf, ruffianAid, rungAt,
  sentenceOf, syndicateLimits, takeoverParts, takingsOf, totalOf, trialParts,
} from "./hijinks-logic.mjs";
import { keepsMoney, moneyRow } from "./money.mjs";
import DEFINITIONS from "./rule-sets.mjs";
import { skillThrow } from "../abilities/adventuring-throw.mjs";
import { importedLadderTarget } from "../lib/skill-ladders.mjs";
import { getRetainMax } from "../henchmen/acks-adapter.mjs";
import { henchmanLimitBase } from "../henchmen/rules/wages.mjs";
import { henchmanWage } from "../lib/henchman-wage.mjs";
import { abilityMod, hitDiceOrLevel, inService } from "../lib/actor-read.mjs";
import { automationOn } from "../lib/automations.mjs";
import { heldAbility, itemHasCapability } from "../lib/capabilities.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { ruleSets } from "../lib/rules/rule-set.mjs";
import { optTable } from "../lib/tables.mjs";
import { editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { autoVerdict, rollThrow } from "../lib/throws.mjs";
import { docOf, makeLoc, wholeDoc } from "../lib/util.mjs";
import { slug } from "../lib/vocab.mjs";
import { monthStart, secondsPerDay, spanDays } from "../lib/world-time.mjs";

/** @typedef {import("./hijinks-logic.mjs").Hijink} Hijink */
/** @typedef {import("./hijinks-logic.mjs").Hand} Hand */
/** @typedef {import("./hijinks-logic.mjs").Arrest} Arrest */
/** @typedef {import("./hijinks-logic.mjs").Kind} Kind */
/** @typedef {import("./hijinks-logic.mjs").Part} Part */
/** @typedef {import("./hijinks-logic.mjs").Crime} Crime */
/** @typedef {import("./hijinks-logic.mjs").Figures} Figures */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdit} ThrowEdit */
/** @typedef {import("../lib/throw-dialog.mjs").ThrowRow} ThrowRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{marketClass: number | null, hideoutGp: number | null, treasuryGp: number | null, tributeAt: number | null, formerLevel: number | null, formerCha: number, takeoverModifier: number, income: {at: number, gp: number}[]}} Base */
/** @typedef {{uuid: string, name: string, quantity?: number, hidden?: boolean}} MemberRow */
/**
 * @typedef {Actor.Stored & {system: {kind: string, syndicate: Base, hijinks: Hijink[], arrests: Arrest[], seatUuid: string, leaderUuid: string, log: import("./money.mjs").MoneyRow[], record: import("./people-logic.mjs").Deed[], affiliation: MemberRow[],
 *   strength: {rows: import("./hijinks-logic.mjs").StrengthRow[]}, headcount: number, strengthTotal: number}}} Syndicate
 */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>[]} Dice */
/** @typedef {{hand: Hand, actor: Actor.Stored | null, index: number, name: string, target: number | null, parts: Part[], source: string}} Thrower */

const HIJINKS_PREFIX = `${LANG_PREFIX}.hijinks`;
const loc = makeLoc(HIJINKS_PREFIX);

/** The tables the tab reads, loaded as a press begins. */
export const hijinksSet = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (ruleSets(DEFINITIONS)["hijinks"]);

/** The skill a hijink of force is thrown on, which is no ability but the attack throw. */
const ATTACK = "attack";
/** What counts as another proficiency for a hijink: the thief's own ears, for a spy. */
const COUNTS_AS = Object.freeze(/** @type {Record<string, string>} */ ({ Eavesdropping: "listening" }));
/** The hijink whose perpetrator charms for it. */
const CHARMED = "soliciting";

/**
 * The rows of one of the document's tables, none where it is not imported.
 * @param {string} id
 * @returns {unknown[]}
 */
const rows = (id) => /** @type {{rows?: unknown[]} | null} */ (optTable("hijinks", id))?.rows ?? [];

const kindRows = () => /** @type {Kind[]} */ (rows("kinds"));
/** Whether the hijinks were read from the book. */
export const isImported = () => kindRows().length > 0;

/** The document's tables as the tab reads them. */
export const tablesNow = () => ({
  hideouts: /** @type {import("./hijinks-logic.mjs").Hideout[]} */ (rows("hideouts")),
  kinds: isImported() ? kindRows() : bareKinds((id) => loc(`kind.${id}`)),
  tribute: /** @type {{level: number, gp: number | null}[]} */ (rows("memberTribute")),
  times: /** @type {import("./hijinks-logic.mjs").Times[]} */ (rows("times")),
  crimes: /** @type {Crime[]} */ (rows("crimes")),
  verdicts: /** @type {import("./hijinks-logic.mjs").Verdict[]} */ (rows("verdicts")),
  management: /** @type {import("./hijinks-logic.mjs").Band[]} */ (rows("management")),
  figures: /** @type {Figures} */ (optTable("hijinks", "figures") ?? {}),
});

const signed = (/** @type {number} */ n) => (n < 0 ? `−${Math.abs(n)}` : `+${n}`);

/**
 * The parts of a throw in words, each with its sign.
 * @param {Part[]} parts
 * @returns {string}
 */
export const partsText = (parts) => parts.map(({ key, value }) => `${loc(`part.${key}`)} ${signed(value)}`).join(", ");

/**
 * Rows as plain objects, for a write that replaces the list.
 * @template {object} Row
 * @param {Row[]} list
 * @returns {Row[]}
 */
export const plain = (list) => list.map((row) => /** @type {{toObject?: () => Row}} */ (row).toObject?.() ?? { ...row });

/**
 * The market class the syndicate works in: the one typed, else its seat's.
 * @param {Syndicate} syndicate
 * @returns {number | null}
 */
export function classOf({ system }) {
  const seat = /** @type {{system?: {marketClass?: number | null}} | null} */ (docOf(system.seatUuid));
  return system.syndicate.marketClass ?? seat?.system?.marketClass ?? null;
}

/** The most a syndicate may be, where it is and in the hideout it has. */
export const limitsOf = (/** @type {Syndicate} */ syndicate) => syndicateLimits(tablesNow().hideouts, { marketClass: classOf(syndicate), hideoutGp: syndicate.system.syndicate.hideoutGp });

/* ------------------------- the crew ------------------------- */

/**
 * What one of the crew throws against before anything is added, and the page of it.
 * @param {Kind} kind
 * @param {Hand} hand
 * @param {Actor.Stored | null} actor
 * @returns {{target: number | null, parts: Part[], source: string}}
 */
function skillOf(kind, hand, actor) {
  if (kind.skill === ATTACK) {
    const { attack } = /** @type {{attack?: {throw?: number}}} */ (/** @type {unknown} */ (actor?.system ?? {}));
    const own = typeof attack?.throw === "number" ? attack.throw : null;
    const arm = actor ? Math.max(abilityMod(actor, "str"), abilityMod(actor, "dex")) : 0;
    return { target: own === null ? null : own + (kind.againstAc ?? 0), parts: arm === 0 ? [] : [{ key: "arm", value: arm }], source: loc("source.attack", { ac: String(kind.againstAc ?? "—") }) };
  }
  const held = [...(actor?.items ?? [])].flatMap((item) => {
    const thrown = itemHasCapability(/** @type {never} */ (item), `kw:${kind.skill}`) ? skillThrow(/** @type {never} */ (actor), /** @type {never} */ (item), null, { fallback: true, auto: false }) : null;
    return typeof thrown?.target === "number" ? [{ target: thrown.target, name: item.name }] : [];
  }).toSorted((a, b) => a.target - b.target)[0];
  const name = loc(`skill.${kind.skill}`);
  if (held) return { target: held.target, parts: [], source: loc("source.held", { name: held.name }) };
  // Nobody wrote an unnamed ruffian down, so the skill is read at the level given.
  const target = actor ? null : importedLadderTarget(kind.skill, null, Math.max(1, hand.level));
  return { target, parts: [], source: loc(target === null ? "source.none" : "source.ladder", { name, level: String(Math.max(1, hand.level)) }) };
}

/**
 * The proficiencies of one of the crew that help the hijink.
 * @param {Kind} kind
 * @param {Hand} hand
 * @param {Actor.Stored | null} actor
 * @param {Figures} figures
 * @returns {number}
 */
function aidOf(kind, hand, actor, figures) {
  if (!actor) return ruffianAid(hand.level, figures);
  const holds = (/** @type {string} */ name) => heldAbility(/** @type {never} */ (actor), `kw:${slug(name).replaceAll("-", "")}`, (own) => slug(own).startsWith(slug(name))) !== null;
  const known = aidsOf(kind).filter((name) => holds(name) || holds(COUNTS_AS[name] ?? name));
  return known.length * (kind.aidBonus ?? 0);
}

/**
 * Each of a hijink's crew with what their own throw is made of.
 * @param {Kind} kind
 * @param {Hijink} hijink
 * @returns {Thrower[]}
 */
export function crewOf(kind, hijink) {
  const { figures } = tablesNow();
  return hijink.crew.map((hand, index) => {
    const actor = /** @type {Actor.Stored | null} */ (wholeDoc(hand.uuid));
    const own = skillOf(kind, hand, actor);
    const parts = [
      ...own.parts,
      { key: "aid", value: aidOf(kind, hand, actor, figures) },
      { key: "cha", value: kind.id === CHARMED && actor ? abilityMod(actor, "cha") : 0 },
    ].filter(({ value }) => value !== 0);
    return { hand, actor, index, name: actor?.name ?? (hand.name || loc("ruffian")), target: hand.target ?? own.target, parts, source: hand.target === null ? own.source : loc("source.typed") };
  });
}

/** Who leads the crew, with the henchmen they may lead. */
function leadOf(/** @type {Thrower[]} */ crew) {
  const lead = honchoOf(crew.map((thrower) => ({ thrower, level: thrower.hand.level, cha: thrower.actor ? abilityMod(thrower.actor, "cha") : 0 })))?.thrower ?? null;
  return { level: lead?.hand.level ?? 0, slots: Number(lead?.actor ? getRetainMax(lead.actor) : henchmanLimitBase()) };
}

/**
 * Whether one of the crew is still being looked for from an earlier hijink here.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {Hand} hand
 */
function isHot({ system }, hijink, hand) {
  if (hijink.hot) return hijink.hot === "yes";
  const now = game.time.worldTime;
  return Boolean(hand.uuid) && system.hijinks.some((other) => other.id !== hijink.id && other.phase === "lyingLow"
    && other.crew.some((row) => row.uuid === hand.uuid && daysLeft({ since: other.since, days: row.lowDays ?? other.days }, now, secondsPerDay()) > 0));
}

/**
 * The rows of a hijink's board, one for each of the crew. Players read that work was left undone from the card alone.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @returns {ThrowRow[]}
 */
export function throwRows(syndicate, hijink) {
  return throwersOf(syndicate, hijink, game.user.isGM).map(({ index, name, parts, target, source, actor }) => ({
    key: String(index), name, source: [source, partsText(parts)].filter(Boolean).join(". "), modifier: totalOf(parts), target, blank: true, holder: actor, id: `hijink-${hijink.kind}`,
  }));
}

/**
 * The crew with every part of their throws; `told` false leaves out the days still to do.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {boolean} told
 * @returns {Thrower[]}
 */
function throwersOf({ system }, hijink, told) {
  const { kinds, figures } = tablesNow();
  const kind = kinds.find((row) => row.id === hijink.kind);
  if (!kind) return [];
  const crew = crewOf(kind, hijink);
  const left = told && ["planning", "performing"].includes(hijink.phase) ? daysLeft(hijink, game.time.worldTime, secondsPerDay()) : 0;
  const shared = crewParts(kind, system.hijinks.find((row) => row.id === hijink.id) ?? hijink, { left, slots: leadOf(crew).slots, figures });
  return crew.map((thrower) => ({ ...thrower, parts: [...thrower.parts, ...shared] }));
}

/* ------------------------- the acts ------------------------- */

const speakerOf = (/** @type {Syndicate} */ syndicate) => ChatMessage.getSpeaker({ actor: syndicate });

/**
 * One roll of dice, null for a formula the page did not give.
 * @param {string | undefined} formula
 * @returns {Promise<number | null>}
 */
async function daysOf(formula) {
  if (!formula) return null;
  const roll = await new Roll(formula).evaluate();
  return roll.total;
}

/**
 * What a hijink's order costs, and how long it takes: the level of who leads it says which dice.
 * @param {Hijink} hijink
 */
export function orderOf(hijink) {
  const { kinds, times, figures } = tablesNow();
  const kind = kinds.find((row) => row.id === hijink.kind);
  const crew = kind ? crewOf(kind, hijink) : [];
  const time = rungAt(times, leadOf(crew).level);
  const feeOf = (/** @type {Hand} */ { level }) => Number(level > 0 ? henchmanWage(level) : figures["feeZeroGp"] ?? 0);
  const feeGp = crew.reduce((n, { hand }) => n + feeOf(hand), 0);
  if (kind?.planned) return { feeGp, phase: "planning", dice: time?.plan ?? "" };
  return { feeGp, phase: "performing", dice: (hijink.hasty ? time?.hasty : time?.perform) ?? "" };
}

/**
 * The loyalty a second order in one month calls for, as buttons.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @returns {{lines: string[], buttons: import("../lib/roll-card.mjs").RollCardAction[]}}
 */
function overworked({ system }, hijink) {
  const month = monthStart(game.time.worldTime);
  const again = hijink.crew.filter(({ uuid }) => uuid && system.hijinks.some((other) => other.id !== hijink.id && other.since !== null && monthStart(other.since) === month && other.crew.some((row) => row.uuid === uuid)));
  const actors = again.flatMap(({ uuid }) => /** @type {Actor.Stored | null} */ (docOf(uuid)) ?? []);
  return {
    lines: actors.map((actor) => loc("card.again", { name: actor.name })),
    buttons: actors.filter((actor) => inService(actor)).map((actor) => ({
      action: "rollLoyaltySecret", label: `${game.i18n.localize("ACKS-HENCHMEN.card.rollLoyalty")}: ${actor.name}`, icon: "fas fa-eye-slash acks-extras-gi--hooded-figure",
      data: { acksExtrasAction: "rollLoyaltySecret", payload: JSON.stringify({ actorUuid: actor.uuid, reason: loc("card.againReason") }) },
    })),
  };
}

/**
 * What a syndicate's update holds where coin moved: its treasury, the month's income its boss learns from, and a row of its ledger.
 * @param {Syndicate["system"]} system
 * @param {number} coin
 * @param {{what: string, who?: string}} row what the coin was for
 */
const coinMoved = ({ syndicate: { treasuryGp, income }, log }, coin, row) => ({
  "system.syndicate.treasuryGp": (treasuryGp ?? 0) + coin,
  "system.syndicate.income": incomeWith(income, monthStart(game.time.worldTime), Math.round(coin)),
  ...(keepsMoney() ? { "system.log": [...plain(log), moneyRow({ ...row, gp: coin })] } : {}),
});

/** @typedef {{uuid: string, name: string, mark: string, gp?: number | null}} Done one of a crew, and how it went for them */

/**
 * A hijink written on the record of each of its crew somebody wrote down.
 * @param {Syndicate["system"]} system
 * @param {string} what
 * @param {Done[]} done
 */
function deedsOf({ record }, what, done) {
  if (!automationOn("automateFactionRecord")) return {};
  const deeds = done.filter(({ uuid }) => uuid).map(({ uuid, name, mark, gp = null }) => ({ id: foundry.utils.randomID(), uuid, name, at: Math.floor(game.time.worldTime), what, mark, gp, hidden: false }));
  return deeds.length > 0 ? { "system.record": [...plain(record), ...deeds] } : {};
}

/**
 * Write one hijink's row, and the syndicate's treasury where coin moved.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {Partial<Hijink>} changes
 * @param {{coin?: number, arrests?: Arrest[], done?: Done[]}} [also]
 */
async function writeHijink(syndicate, hijink, changes, { coin = 0, arrests = [], done = [] } = {}) {
  await inTurn(syndicate, async () => {
    const { system } = syndicate;
    await syndicate.update(/** @type {never} */ ({
      "system.hijinks": plain(system.hijinks).map((row) => (row.id === hijink.id ? { ...row, ...changes } : row)),
      ...(coin === 0 ? {} : coinMoved(system, coin, { what: coin < 0 ? "fee" : "takings", who: kindName(hijink.kind) })),
      ...deedsOf(system, kindName(hijink.kind), done),
      ...(arrests.length > 0 ? { "system.arrests": [...plain(system.arrests), ...arrests] } : {}),
    }));
  });
}

/**
 * Give the order: the crew is paid, and the Judge learns how long the work will take.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {{feeGp?: number, days?: number}} [edit]
 */
export async function beginHijink(syndicate, hijink, edit = {}) {
  const { feeGp, phase, dice } = orderOf(hijink);
  const fee = edit.feeGp ?? feeGp;
  const days = edit.days ?? (await daysOf(dice));
  const more = overworked(syndicate, hijink);
  await writeHijink(syndicate, hijink, { phase, since: game.time.worldTime, days, takingsGp: null }, { coin: 0 - fee });
  await postInChatMode(/** @type {never} */ ({
    speaker: speakerOf(syndicate),
    content: renderRollCard({
      title: loc("card.order"), subtitle: syndicate.name, bare: true, note: `${kindName(hijink.kind)}: ${hijink.crew.map((hand) => hand.name || loc("ruffian")).join(", ")}`,
      lines: [loc("card.fee", { gp: gpText(fee) }), loc(`card.${phase}`), ...more.lines, loc("card.orderCite")], buttons: more.buttons,
    }),
  }));
}

/** @param {string} id */
export const kindName = (id) => tablesNow().kinds.find((row) => row.id === id)?.name ?? id;

/** @typedef {{thrower: Thrower, natural: number | null, total: number, target: number | null, success: boolean, caught: boolean, changed: string}} Thrown */

/**
 * One throw of a hijink's skill, with the change its maker keeps and the one a hand made.
 * @param {string} kindId
 * @param {Thrower} thrower
 * @param {ThrowEdit | null} edit
 * @param {Dice} dice the die thrown is added here
 */
export async function throwSkill(kindId, thrower, edit, dice) {
  const { asked, target, changed } = editedThrow({ modifier: totalOf(thrower.parts), target: thrower.target }, edit, savedChange(thrower.actor, `hijink-${kindId}`));
  const { roll, natural, total } = await rollThrow({ parts: thrower.parts.map(({ key, value }) => ({ value, label: loc(`part.${key}`) })), asked });
  dice.push(roll);
  const success = autoVerdict(natural, { proficient: true }) ?? (target !== null && total >= target);
  return { roll, natural, total, target, changed, success };
}

/**
 * One of the crew's throw, and for a hasty one that would be caught the second die that settles it.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {Thrower} thrower
 * @param {ThrowEdit | null} edit
 * @param {Dice} dice every die thrown is added here
 * @returns {Promise<Thrown>}
 */
async function throwOne(syndicate, hijink, thrower, edit, dice) {
  const { figures } = tablesNow();
  const once = () => throwSkill(hijink.kind, thrower, edit, dice);
  const first = await once();
  let caught = isCaught(first, isHot(syndicate, hijink, thrower.hand), figures);
  if (caught && hijink.hasty) caught = !(await once()).success;
  return { thrower, ...first, caught };
}

/**
 * What the crew's success brings: the coin rolled for, and whether a hasty rumour was worth any.
 * @param {Kind} kind
 * @param {Hijink} hijink
 * @param {number} levels
 * @param {Dice} dice
 * @returns {Promise<{gp: number | null, line: string}>}
 */
async function rollTakings(kind, hijink, levels, dice) {
  const worth = takingsOf(kind, { ...hijink, levels });
  if (!worth) return { gp: null, line: kind.outcome };
  if (hijink.hasty && kind.hastyChance !== null) {
    const roll = await new Roll("1d100").evaluate();
    dice.push(roll);
    if (roll.total > kind.hastyChance) return { gp: 0, line: loc("card.worthless", { roll: String(roll.total), chance: String(kind.hastyChance) }) };
  }
  let rolled = 1;
  if (worth.dice) {
    const roll = await new Roll(worth.dice).evaluate();
    dice.push(roll);
    rolled = roll.total;
  }
  const gp = Math.floor(rolled * worth.times + worth.plus);
  return { gp, line: loc("card.takings", { gp: gpText(gp), dice: worth.dice ? `${worth.dice} (${rolled}) × ${gpText(worth.times)}` : gpText(worth.times) }) };
}

/**
 * The crime one caught is charged with, by the charge die; null where the page gives none.
 * @param {Kind} kind
 * @param {Dice} dice
 * @returns {Promise<Crime | null>}
 */
export async function rollCharge(kind, dice) {
  const { crimes, figures } = tablesNow();
  const formula = /** @type {unknown} */ (figures["chargeDie"]);
  if (typeof formula !== "string" || !formula) return null;
  const die = await new Roll(formula).evaluate();
  dice.push(die);
  return crimes.find((row) => sameCrime(row.name, chargeAt(kind, die.total, figures))) ?? null;
}

/**
 * The arrest of one caught, with the charge and the days to the trial rolled.
 * @param {Syndicate} syndicate
 * @param {Kind} kind
 * @param {Thrown} thrown
 * @param {Dice} dice
 * @returns {Promise<Arrest>}
 */
async function arrestOf({ system }, kind, { thrower: { hand, name } }, dice) {
  const crime = await rollCharge(kind, dice);
  const count = await daysOf(crime?.waitDice);
  const priors = system.arrests.filter((row) => (hand.uuid ? row.uuid === hand.uuid : hand.name !== "" && row.name === name)).length;
  return {
    id: foundry.utils.randomID(), uuid: hand.uuid, name, level: hand.level, crime: crime?.id ?? "", since: game.time.worldTime, days: count === null ? null : spanDays({ count, unit: crime?.waitUnit }),
    priors, lawyer: 0, bribe: 0, briber: false, branded: false, maimed: false, proscribed: false, modifier: 0, sentence: "",
  };
}

/**
 * A crew's card rows.
 * @param {Thrown[]} rowsThrown
 * @returns {RollCardRow[]}
 */
const cardRows = (rowsThrown) => rowsThrown.map(({ thrower, total, target, success, caught, natural, changed }) => ({
  name: thrower.name,
  detail: [thrower.source, partsText(thrower.parts)].filter(Boolean).join(". "),
  total,
  ...(target === null ? {} : { target, targetSuffix: "+" }),
  tooltipText: loc("card.die", { n: String(natural ?? "—") }),
  outcome: `${loc(success ? "card.success" : "card.failure")}${caught ? `, ${loc("card.caught")}` : ""}`,
  emphasis: success ? "success" : "failure",
  changed,
}));

/**
 * Throw for a hijink: every one of the crew, then the takings, the arrests and the lying low.
 * @param {Syndicate} syndicate
 * @param {Hijink} hijink
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits} [edits]
 */
export async function throwHijink(syndicate, hijink, edits = {}) {
  const { kinds, times } = tablesNow();
  const kind = kinds.find((row) => row.id === hijink.kind);
  const crew = throwersOf(syndicate, hijink, true);
  if (!kind || crew.length === 0) return;
  /** @type {Dice} */
  const dice = [];
  /** @type {Thrown[]} */
  const thrown = [];
  for (const thrower of crew) thrown.push(await throwOne(syndicate, hijink, thrower, edits[String(thrower.index)] ?? null, dice));
  const { success, rows: settled } = crewOutcome(thrown);
  const { level: most } = limitsOf(syndicate);
  const levelOf = (/** @type {Thrown} */ row) => earningLevel(row.thrower.hand.level, most);
  const paid = settled.filter((row) => row.success);
  const takings = success ? await rollTakings(kind, hijink, paid.reduce((n, row) => n + levelOf(row), 0), dice) : { gp: null, line: "" };
  /** @type {Arrest[]} */
  const arrests = [];
  for (const row of settled) if (row.caught) arrests.push(await arrestOf(syndicate, kind, row, dice));
  const free = settled.filter((row) => !row.caught);
  /** @type {Hand[]} */
  const hands = plain(hijink.crew);
  if (kind.planned) for (const { thrower } of free) Object.assign(hands[thrower.index] ?? {}, { lowDays: await daysOf(rungAt(times, thrower.hand.level)?.layLow) });
  creditHands(free, hands, takings.gp, levelOf);
  const low = kind.planned && free.length > 0;
  const longest = Math.max(0, ...free.map(({ thrower }) => hands[thrower.index]?.lowDays ?? 0));
  await writeHijink(syndicate, hijink, { phase: low ? "lyingLow" : "done", crew: hands, since: game.time.worldTime, days: low ? longest : null, takingsGp: takings.gp }, { coin: takings.gp ?? 0, arrests, done: settled.map((row) => doneOf(row, hands)) });
  const { crimes } = tablesNow();
  await postInChatMode(/** @type {never} */ ({
    speaker: speakerOf(syndicate),
    rolls: dice,
    content: renderRollCard({
      title: kind.name, subtitle: syndicate.name, note: loc(success ? "card.done" : "card.undone"),
      sections: [{ rows: cardRows(settled) }],
      lines: [
        takings.line,
        ...sharesOf(free, takings.gp, levelOf),
        ...arrests.map((arrest) => loc("card.charged", { name: arrest.name, crime: crimes.find((row) => row.id === arrest.crime)?.name ?? "—" })),
        low ? loc("card.lyingLow") : "",
        loc("card.throwCite"),
      ].filter(Boolean),
    }),
  }));
}

/**
 * How a hijink went for one of its crew.
 * @param {Thrown} row
 * @param {Hand[]} hands
 * @returns {Done}
 */
function doneOf({ thrower: { hand, name, index }, success, caught }, hands) {
  const mark = success ? "won" : "lost";
  return { uuid: hand.uuid, name, mark: caught ? "caught" : mark, gp: hands[index]?.earnedGp ?? null };
}

/**
 * Write on each hand who got away its part of the takings, by level: what the hijink teaches it is counted from that.
 * @param {Thrown[]} free
 * @param {Hand[]} hands
 * @param {number | null} gp
 * @param {(row: Thrown) => number} levelOf
 */
function creditHands(free, hands, gp, levelOf) {
  if (!gp) return;
  const all = free.reduce((n, row) => n + levelOf(row), 0);
  for (const row of free) Object.assign(hands[row.thrower.index] ?? {}, { earnedGp: Math.floor((gp * levelOf(row)) / all), earnedAt: game.time.worldTime });
}

/**
 * What each of a crew would take had no boss sent them, by level.
 * @param {Thrown[]} paid
 * @param {number | null} gp
 * @param {(row: Thrown) => number} levelOf
 * @returns {string[]}
 */
function sharesOf(paid, gp, levelOf) {
  if (paid.length < 2 || !gp) return [];
  const all = paid.reduce((n, row) => n + levelOf(row), 0);
  return [loc("card.shares", { shares: paid.map((row) => `${row.thrower.name} ${gpText(Math.floor((gp * levelOf(row)) / all))}`).join(", ") })];
}

/**
 * What an actor earned by hijinks: the months of each syndicate it leads, and its own part of each hijink done for another (`campaign-income.hijinks`).
 * @param {Actor.Stored} actor
 * @returns {import("../classes/campaign-xp-logic.mjs").Income[]}
 */
export function hijinkIncome({ uuid }) {
  return game.actors.filter((other) => /** @type {string} */ (other.type) === FACTION_TYPE).flatMap((other) => {
    const { leaderUuid, syndicate, hijinks } = /** @type {Syndicate} */ (/** @type {unknown} */ (other)).system;
    if (leaderUuid === uuid) return syndicate.income.map(({ at, gp }) => ({ key: "hijinks", at, gp }));
    return hijinks.flatMap(({ crew }) => crew.flatMap(({ uuid: hand, earnedGp, earnedAt }) => (hand === uuid && earnedGp && typeof earnedAt === "number" ? [{ key: "crew", at: earnedAt, gp: earnedGp }] : [])));
  });
}

/* ------------------------- the trials ------------------------- */

/**
 * What a trial is rolled with before the evidence, and who stands it.
 * @param {Arrest} arrest
 */
export function trialOf(arrest) {
  const { crimes, figures } = tablesNow();
  const crime = crimes.find((row) => row.id === arrest.crime) ?? null;
  const actor = /** @type {Actor.Stored | null} */ (wholeDoc(arrest.uuid));
  return { crime, actor, parts: trialParts(arrest, { cha: actor ? abilityMod(actor, "cha") : 0, severity: crime?.severity ?? null, figures }), costGp: defenceCost(arrest, figures) };
}

/**
 * Write one arrest's row, and what it cost the boss.
 * @param {Syndicate} syndicate
 * @param {Arrest} arrest
 * @param {{sentence: string, cost: number}} end
 */
async function writeSentence(syndicate, arrest, { sentence, cost }) {
  await inTurn(syndicate, async () => {
    const { system } = syndicate;
    await syndicate.update(/** @type {never} */ ({
      "system.arrests": plain(system.arrests).map((row) => (row.id === arrest.id ? { ...row, sentence, days: null } : row)),
      ...(cost === 0 ? {} : coinMoved(system, 0 - cost, { what: "fine" })),
    }));
  });
}

/** The card's lines of what a sentence and its defence cost. */
const costLines = (/** @type {number} */ costGp, /** @type {number} */ fineGp) => [
  costGp > 0 ? loc("card.defence", { gp: gpText(costGp) }) : "",
  fineGp === 0 ? "" : loc(fineGp > 0 ? "card.fine" : "card.damages", { gp: gpText(Math.abs(fineGp)) }),
];

/**
 * Plead guilty: the punishment is certain, and lighter the first time.
 * @param {Syndicate} syndicate
 * @param {Arrest} arrest
 */
export async function pleadGuilty(syndicate, arrest) {
  const { crime } = trialOf(arrest);
  const { text, gp } = sentenceOf(crime, pleaOf(arrest.priors));
  await writeSentence(syndicate, arrest, { sentence: text, cost: gp });
  await postInChatMode(/** @type {never} */ ({
    speaker: speakerOf(syndicate),
    content: renderRollCard({ title: loc("card.plea"), subtitle: arrest.name, bare: true, note: `${crime?.name ?? "—"}: ${text || "—"}`, lines: [...costLines(0, gp), arrest.priors > 1 ? loc("card.mustStand", { n: String(arrest.priors) }) : "", loc("card.pleaCite")].filter(Boolean) }),
  }));
}

/**
 * Stand trial: the evidence is thrown for, then the verdict.
 * @param {Syndicate} syndicate
 * @param {Arrest} arrest
 * @param {ThrowEdit | null} [edit]
 */
export async function standTrial(syndicate, arrest, edit = null) {
  const { verdicts, figures } = tablesNow();
  const { crime, actor, parts, costGp } = trialOf(arrest);
  const evidence = [];
  for (const [key, sign] of /** @type {[string, number][]} */ ([["evidenceFor", 1], ["evidenceAgainst", -1]])) {
    const formula = /** @type {unknown} */ (figures[key]);
    if (typeof formula === "string" && formula) evidence.push({ key, sign, roll: await new Roll(formula).evaluate() });
  }
  const weighed = [...parts, ...evidence.map(({ key, sign, roll }) => ({ key, value: sign * roll.total }))];
  const { asked, changed } = editedThrow({ modifier: totalOf(parts), target: null }, edit, savedChange(actor, "trial"));
  const { roll, total } = await rollThrow({ formula: "2d6", parts: weighed.map(({ key, value }) => ({ value, label: loc(`part.${key}`) })), asked });
  const verdict = bandAt(verdicts, total);
  const { text, gp } = sentenceOf(crime, verdict?.punishment ?? "none");
  const natural = roll.dice[0]?.total ?? Infinity;
  await writeSentence(syndicate, arrest, { sentence: [verdict?.name, text].filter(Boolean).join(": "), cost: costGp + gp });
  await postInChatMode(/** @type {never} */ ({
    speaker: speakerOf(syndicate),
    rolls: [...evidence.map((row) => row.roll), roll],
    content: renderRollCard({
      title: loc("card.trial"), subtitle: arrest.name, note: crime?.name ?? "—",
      sections: [{ rows: [{ name: arrest.name, detail: partsText(weighed), total, tooltipText: `2d6 ${roll.dice[0]?.total ?? ""}`, outcome: verdict?.name ?? loc("card.noVerdict"), emphasis: "neutral", changed }] }],
      lines: [text, ...costLines(costGp, gp), arrest.bribe > 0 && natural <= (figures["briberCaughtLow"] ?? 0) ? loc("card.briberCharged", { n: String(natural) }) : "", loc("card.trialCite")].filter(Boolean),
    }),
  }));
}

/* ------------------------- the syndicate ------------------------- */

/**
 * The levels of everyone in the syndicate: each member, then each count of the strength table.
 * @param {Syndicate} syndicate
 * @returns {{named: {name: string, uuid: string, level: number}[], counted: {level: number, label: string, count: number}[]}}
 */
export function rosterOf({ system }) {
  const named = system.affiliation.filter((row) => (game.user.isGM || !row.hidden) && row.uuid !== system.leaderUuid).flatMap((row) => {
    const actor = /** @type {Actor.Stored | null} */ (wholeDoc(row.uuid));
    return actor?.system && "details" in actor.system ? [{ name: actor.name, uuid: row.uuid, level: Math.floor(hitDiceOrLevel(actor) || 0) }] : [];
  });
  const counted = system.strength.rows.map((row) => ({ level: row.level ?? 0, label: row.label, count: row.counts.reduce((n, count) => n + count, 0) })).filter((row) => row.count > 0);
  return { named, counted };
}

/**
 * What the members given no hijink this month owe their boss.
 * @param {Syndicate} syndicate
 */
export function tributeOf(syndicate) {
  const month = monthStart(game.time.worldTime);
  const busy = syndicate.system.hijinks.filter((row) => row.since !== null && row.phase !== "ordered" && monthStart(row.since) === month).flatMap((row) => row.crew);
  const sent = new Set(busy.map((hand) => hand.uuid).filter(Boolean));
  const { named, counted } = rosterOf(syndicate);
  const unnamed = counted.flatMap(({ level, count }) => Array.from({ length: count }, () => level));
  for (const hand of busy) if (!hand.uuid && unnamed.includes(hand.level)) unnamed.splice(unnamed.indexOf(hand.level), 1);
  return memberTribute([...named.filter((row) => !sent.has(row.uuid)).map((row) => row.level), ...unnamed], tablesNow().tribute, limitsOf(syndicate).level);
}

/**
 * Collect the month's tribute.
 * @param {Syndicate} syndicate
 * @param {number | null} [typed] what a hand set in place of the worked-out sum
 */
export async function collectTribute(syndicate, typed = null) {
  const { gp, counted } = tributeOf(syndicate);
  const paid = typed ?? gp;
  await syndicate.update(/** @type {never} */ ({ ...coinMoved(syndicate.system, paid, { what: "tribute" }), "system.syndicate.tributeAt": game.time.worldTime }));
  await postInChatMode(/** @type {never} */ ({
    speaker: speakerOf(syndicate),
    content: renderRollCard({
      title: loc("tribute"), subtitle: syndicate.name,
      sections: [{ rows: counted.map((line) => ({ name: loc("card.tributeLine", { level: String(line.level), count: String(line.count) }), total: gpText(line.gp) })) }],
      empty: loc("card.noMembers"),
      lines: [loc(typed === null || typed === gp ? "card.collected" : "card.collectedTyped", { gp: gpText(paid), worked: gpText(gp) }), loc("card.tributeCite")],
    }),
  }));
}

/** What each member's answer to a new boss is rolled with. */
export function takeoverOf(/** @type {Syndicate} */ { system }) {
  const boss = /** @type {Actor.Stored | null} */ (wholeDoc(system.leaderUuid));
  const { formerCha, formerLevel, takeoverModifier } = system.syndicate;
  return { boss, parts: takeoverParts({ cha: boss ? abilityMod(boss, "cha") : 0, level: boss ? hitDiceOrLevel(boss) || 0 : 0 }, { formerCha, formerLevel: boss ? formerLevel : null, modifier: takeoverModifier }, tablesNow().figures) };
}

/**
 * Roll how each member takes the new boss: one roll for each named one, and one for each row of the strength table.
 * @param {Syndicate} syndicate
 * @param {ThrowEdit | null} [edit]
 */
export async function rollTakeover(syndicate, edit = null) {
  const { management } = tablesNow();
  const { boss, parts } = takeoverOf(syndicate);
  const { asked, changed } = editedThrow({ modifier: totalOf(parts), target: null }, edit, savedChange(syndicate, "takeover"));
  const { named, counted } = rosterOf(syndicate);
  const answering = [...named.map((row) => row.name), ...counted.map(({ level, label, count }) => loc("card.batch", { who: label || loc("ruffian"), level: String(level), count: String(count) }))];
  /** @type {Dice} */
  const rolls = [];
  /** @type {RollCardRow[]} */
  const answers = [];
  for (const name of answering) {
    const { roll, total } = await rollThrow({ formula: "2d6", parts: parts.map(({ key, value }) => ({ value, label: loc(`part.${key}`) })), asked });
    rolls.push(roll);
    answers.push({ name, total, outcome: bandAt(management, total)?.name ?? "—", emphasis: "neutral" });
  }
  await postInChatMode(/** @type {never} */ ({
    speaker: speakerOf(syndicate),
    rolls,
    content: renderRollCard({
      title: loc("takeover.title"), subtitle: boss?.name ?? syndicate.name, note: partsText(parts), sections: [{ rows: answers }], empty: loc("card.noMembers"), lines: [changed, loc("card.takeoverCite")].filter(Boolean),
    }),
  }));
}

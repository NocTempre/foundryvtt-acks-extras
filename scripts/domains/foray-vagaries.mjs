// @ts-check
/* global game, foundry, Hooks */
/**
 * The vagaries of battle (JJ 116-117). A foray throws for how many come and for
 * each, and is set up by them; the card's button has the fight follow them, and
 * from then each round's strikes and arrivals are thrown and posted as the
 * round begins. The battle asks through the `foray-vagaries` contract
 * (docs/lib/API.md).
 */
import { MODULE_ID } from "./constants.mjs";
import { actsIn, courseOf, holdsOf, savesAgainst, setupOf, shownOf, strikeAt, strikes } from "./foray-logic.mjs";
import { button } from "./vagary-acts.mjs";
import { VAGARY_PREFIX, diceBox, drawVagary, drawnRow, entriesOf, figuresNow, postVagary, signedText, vagarySet } from "./vagary-throw.mjs";
import { automated, automationOn } from "../lib/automations.mjs";
import { combatantDown } from "../lib/hp-logic.mjs";
import { addAttackContributor } from "../lib/patches/attack-throw.mjs";
import { saveThrow } from "../lib/saves.mjs";
import * as services from "../lib/services.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";

/** @typedef {import("./foray-logic.mjs").Followed} Followed */
/** @typedef {import("./foray-logic.mjs").Strike} Strike */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {import("../lib/roll-card.mjs").RollCardAction} RollCardAction */
/** @typedef {Combat.Implementation} Fight */
/** @typedef {{stake: number, distance: number, surprise: number}} Setup */
/** @typedef {{stake: number, count: number | null, first: string, defending: boolean | null}} Asked `count` is null where the die says it, `defending` whether the heroes' army defends, null where neither does */

const loc = makeLoc(VAGARY_PREFIX);

/** The combat flag that holds what a fight is followed for. */
const FOLLOW_FLAG = "forayVagaries";

/** @type {(combat: Fight | null | undefined) => Followed[]} */
const followedIn = (combat) => /** @type {Followed[] | undefined} */ (/** @type {Record<string, Record<string, unknown> | undefined> | undefined} */ (combat?.flags)?.[MODULE_ID]?.[FOLLOW_FLAG]) ?? [];

/** @type {(combat: Fight) => Combatant.Implementation[]} everybody still in the fight */
const standing = (combat) => /** @type {{contents: Combatant.Implementation[]}} */ (/** @type {unknown} */ (combat.combatants)).contents.filter((one) => one.actor && !combatantDown(/** @type {never} */ (one)));

/** @type {(course: import("./foray-logic.mjs").Course) => string} The words for the rounds something acts in. */
function whenText({ first, last }) {
  if (first === null) return loc("battle.noRound");
  if (last === null) return loc("battle.everyRound");
  return first === last ? loc("battle.inRound", { n: String(first) }) : loc("battle.rounds", { a: String(first), b: String(last) });
}

/** @type {(how: Setup) => string[]} */
const setupLines = ({ stake, distance, surprise }) => [
  stake === 1 ? "" : loc("battle.stake", { n: String(stake) }),
  distance === 1 ? "" : loc("battle.distance", { n: String(distance) }),
  surprise === 0 ? "" : loc("battle.surprise", { n: signedText(surprise) }),
];

/** @typedef {{results: RollCardRow[], buttons: RollCardAction[], follow: Omit<Followed, "start">[]}} Told What a card says and offers of its vagaries. */

/** @type {(defending: boolean | null) => {side: Followed["side"], text: string}} whom the high ground helps: the army that defends (JJ 117) */
function heightFor(defending) {
  if (defending === null) return { side: "", text: "battle.attackUnsaid" };
  return defending ? { side: "friends", text: "battle.attackFriends" } : { side: "foes", text: "battle.attackFoes" };
}

/**
 * How many vagaries a foray has: a hand's number, or the die's; none where the switch is off and nothing was picked.
 * @param {Asked} asked
 * @param {import("./vagary-throw.mjs").Figures} figures
 * @param {(formula: string) => Promise<number>} throwOne
 */
async function countOf({ count, first }, figures, throwOne) {
  if (count !== null) return count;
  if (!automationOn("automateForayVagaries")) return first ? 1 : 0;
  const dice = figures["forayDice"];
  return dice ? throwOne(String(dice)) : 1;
}

/**
 * Tell one vagary: its rounds, its figures, and the presses that carry it out.
 * @param {Told} told
 * @param {import("./vagary-logic.mjs").Vagary} entry
 * @param {{place: Actor.Stored, staked: number, defending: boolean | null, figures: import("./vagary-throw.mjs").Figures, throwOne: (formula: string) => Promise<number>}} how
 */
async function tell({ results, buttons, follow }, { does = "", name }, { place, staked, defending, figures, throwOne }) {
  const course = await courseOf(does, staked, figures, throwOne);
  const holds = holdsOf(does, figures);
  const high = heightFor(defending);
  const bodies = does === "bodies" && figures["bodyDice"] ? (await throwOne(String(figures["bodyDice"]))) * Number(figures["bodyStep"] ?? 1) : null;
  const row = (/** @type {string} */ text, /** @type {string | number} */ total) => ({ name, detail: text, total });
  results.push(
    ...(course ? [row(whenText(course), course.strike ? "" : loc("battle.hd", { n: String(course.hd ?? "—") }))] : []),
    ...shownOf(does, figures).map(({ key, value }) => row(loc(`battle.${key}`), value ?? "—")),
    ...(holds.morale === 0 ? [] : [row(loc("battle.morale"), signedText(holds.morale))]),
    ...(holds.attack === 0 ? [] : [row(loc(high.text), signedText(holds.attack))]),
    ...(does === "traps" ? [row(loc("battle.traps"), staked)] : []),
    ...(bodies === null ? [] : [row(loc("battle.bodies"), bodies)]),
  );
  if (does === "traps") buttons.push(button("trap", "fa-triangle-exclamation", { speaker: place.uuid, walk: String(figures["trapWalk"] ?? "") }));
  if (course?.strike) buttons.push(button("strike", "fa-burst", { strike: course.strike, name, saves: 0 }, { name }));
  if (course || holds.morale !== 0 || holds.attack !== 0) follow.push({ id: foundry.utils.randomID(), does, name, course, ...holds, side: holds.attack === 0 ? "" : high.side });
}

/**
 * Throw a foray's vagaries, post them, and answer how they set it up; null where none come.
 * @param {Actor.Stored} place
 * @param {Asked} asked
 * @returns {Promise<Setup | null>}
 */
async function draw(place, asked) {
  await vagarySet.load();
  const figures = figuresNow();
  const { rolls, throwOne } = diceBox();
  const many = await countOf(asked, figures, throwOne);
  /** @type {import("./vagary-throw.mjs").Drawn[]} */
  const drawn = [];
  for (let i = 0; i < many; i += 1) drawn.push(await drawVagary("battle", { entry: i === 0 ? asked.first : "" }, { parts: [], keep: null, throwOne }));
  if (drawn.length === 0) return null;
  const setup = setupOf(drawn.map(({ entry }) => entry?.does ?? ""), figures);
  /** @type {Told} */
  const told = { results: [], buttons: [], follow: [] };
  for (const { entry } of drawn) if (entry) await tell(told, entry, { place, staked: asked.stake * setup.stake, defending: asked.defending, figures, throwOne });
  const { results, buttons, follow } = told;
  if (follow.length > 0) buttons.unshift(button("follow", "fa-hand-fist", { rows: JSON.stringify(follow), side: follow.find(({ attack }) => attack !== 0)?.side ?? "" }));
  await postVagary(place, {
    title: loc("title.battle"),
    rows: drawn.map((one) => drawnRow(one).row),
    results,
    lines: [...new Set(drawn.map(({ entry }) => (entry ? `${entry.name}: ${entry.text}` : loc("card.blank")))), ...setupLines(setup), loc("card.cite.battle")],
    buttons,
  }, rolls);
  return setup;
}

/* ------------------------- the presses ------------------------- */

/**
 * Have the fight on screen follow a card's vagaries from the round it is in.
 * @param {string} rows the vagaries, as the card's button carries them
 * @param {string} side whom the high ground helps, as a hand left it
 * @returns {Promise<"noCombat" | null>} why nothing was done
 */
export async function followFight(rows, side) {
  const combat = /** @type {Fight | null} */ (/** @type {unknown} */ (game.combat));
  if (!combat) return "noCombat";
  const start = Math.max(1, combat.round);
  /** @type {Followed["side"]} */
  const sided = side === "friends" || side === "foes" ? side : "";
  /** @type {unknown} */
  const read = JSON.parse(rows);
  const held = /** @type {Omit<Followed, "start">[]} */ (read);
  const added = held.map((/** @type {Omit<Followed, "start">} */ row) => /** @type {Followed} */ ({ ...row, start, side: row.attack === 0 ? "" : sided }));
  await combat.update(/** @type {never} */ ({ [`flags.${MODULE_ID}.${FOLLOW_FLAG}`]: [...followedIn(combat), ...added] }));
  // A round that has begun already has had its own passed by: what is due in it is thrown now.
  if (combat.round > 0) await playRound(combat, added, combat.round);
  return null;
}

/** @type {(save: {total: number | null, target: number | null} | null) => string} */
const saveText = (save) => (save ? loc("battle.save", { total: String(save.total ?? "—"), target: String(save.target ?? "—") }) : "");

/**
 * Throw a strike at one creature: the attack against it, the save it may make, and the damage.
 * @param {Actor.Stored} actor
 * @param {Strike} strike
 * @param {ReturnType<typeof diceBox> & {saves: number}} dice `saves` is what a hand adds to the save
 * @returns {Promise<{row: Omit<RollCardRow, "name">, amount: number}>}
 */
async function strikeOne(actor, strike, { rolls, throwOne, saves }) {
  const ac = Number(/** @type {{ac?: {value?: unknown}}} */ (/** @type {unknown} */ (actor.system)).ac?.value) || 0;
  const { throws, target, damage } = strikeAt(strike, figuresNow(), ac);
  if (throws && target === null) return { row: { total: "—", outcome: loc("result.unread") }, amount: 0 };
  /** @type {Omit<RollCardRow, "name">} */
  let thrown = { total: "" };
  if (target !== null) {
    const natural = await throwOne("1d20");
    thrown = { trace: String(natural), total: natural, target };
    if (!strikes(natural, target)) return { row: { ...thrown, outcome: loc("battle.missed"), emphasis: "muted" }, amount: 0 };
  }
  const save = savesAgainst(strike) ? await saveThrow(/** @type {never} */ (actor), "blast", { situational: saves }) : null;
  if (save?.roll) rolls.push(/** @type {never} */ (save.roll));
  const detail = saveText(save);
  if (save?.success) return { row: { ...thrown, detail, outcome: loc("battle.saved"), emphasis: "success" }, amount: 0 };
  const amount = damage ? await throwOne(damage) : 0;
  return { row: { ...thrown, detail, outcome: damage ? loc("battle.damage", { n: String(amount) }) : loc("result.unread"), emphasis: "failure" }, amount };
}

/**
 * Throw a strike at everybody in a fight: who is hit, who saves, and a button for each hurt.
 * @param {Fight} combat
 * @param {{strike: Strike, name: string, saves?: number}} what
 */
export async function strikeAll(combat, { strike, name, saves = 0 }) {
  await vagarySet.load();
  const dice = { ...diceBox(), saves };
  /** @type {RollCardRow[]} */
  const rows = [];
  /** @type {RollCardAction[]} */
  const buttons = [];
  const struck = standing(combat).flatMap(({ actor, name: who }) => (actor ? [{ actor: /** @type {Actor.Stored} */ (actor), who: who ?? actor.name }] : []));
  for (const { actor, who } of struck) {
    const { row, amount } = await strikeOne(actor, strike, dice);
    rows.push({ name: who, ...row });
    if (amount > 0) buttons.push(button("harm", "fa-heart-crack", { actor: actor.uuid, amount }, { name: who, n: String(amount) }));
  }
  const [first] = struck;
  if (first) await postVagary(first.actor, { title: name, rows, lines: [loc("card.cite.battle")], buttons }, dice.rolls);
}

/**
 * An adventurer who moves over trapped ground: the chance, the fall and the spikes (JJ 116).
 * @param {Actor.Stored} speaker
 * @param {number} chance in how many of the die's faces a trap is stepped in
 */
export async function throwTrap(speaker, chance) {
  await vagarySet.load();
  const { trapDie, trapFall, trapSpikes, trapSpikeDamage } = figuresNow();
  if (typeof trapDie !== "number") return false;
  const { rolls, throwOne } = diceBox();
  const natural = await throwOne(`1d${trapDie}`);
  const sprung = natural <= chance;
  /** @type {RollCardRow[]} */
  const rows = [{ name: loc("battle.step"), detail: loc("battle.chance", { n: String(chance), of: String(trapDie) }), total: natural, outcome: loc(sprung ? "battle.falls" : "battle.safe"), emphasis: sprung ? "failure" : "success" }];
  if (sprung) {
    rows.push({ name: loc("battle.fall"), total: trapFall ? await throwOne(String(trapFall)) : "—" });
    const spikes = trapSpikes && trapSpikeDamage ? await throwOne(String(trapSpikes)) : 0;
    let hurt = 0;
    for (let i = 0; i < spikes; i += 1) hurt += await throwOne(String(trapSpikeDamage));
    rows.push({ name: loc("battle.spikes", { n: String(spikes) }), total: hurt });
  }
  await postVagary(speaker, { title: loc("press.trap"), rows, lines: [loc("card.cite.battle")] }, rolls);
  return true;
}

/* ------------------------- the rounds ------------------------- */

/**
 * What the followed vagaries bring in a round.
 * @param {Fight} combat
 * @param {Followed[]} followed
 * @param {number} round
 */
async function playRound(combat, followed, round) {
  const due = followed.filter((row) => actsIn(row, round));
  for (const { name, course } of due) if (course?.strike) await strikeAll(combat, { strike: course.strike, name });
  const come = due.filter(({ course }) => course && !course.strike);
  const [speaker] = standing(combat);
  if (come.length === 0 || !speaker?.actor) return;
  await postVagary(/** @type {Actor.Stored} */ (speaker.actor), {
    title: loc("battle.arrive", { n: String(round) }),
    rows: come.map(({ name, course }) => ({ name, total: loc("battle.hd", { n: String(course?.hd ?? "—") }) })),
    lines: [loc("card.cite.battle")],
  }, []);
}

/** @type {(actor: Actor.Stored | null | undefined) => number} What the fight's vagaries add to a creature's morale (JJ 116-117). */
const moraleOf = (actor) => (actor && automationOn("automateForayRounds") ? followedIn(fightOf(actor)).reduce((sum, { morale }) => sum + morale, 0) : 0);

/** @type {(actor: {uuid: string}) => Fight | undefined} the fight a creature is in */
const fightOf = ({ uuid }) => /** @type {{contents: Fight[]}} */ (/** @type {unknown} */ (game.combats)).contents.find((combat) => /** @type {{contents: Combatant.Implementation[]}} */ (/** @type {unknown} */ (combat.combatants)).contents.some(({ actor }) => actor?.uuid === uuid));

/** The high ground's bonus to the attacks of whoever holds it (JJ 117). */
const HEIGHT = Object.freeze({
  /** @type {(ctx: {actor: Actor.Stored, token?: {disposition?: number} | null}, attackType: string, modifiers: {label: string, value: number | string}[]) => {label: string, value: number | string}[]} */
  attack(ctx, _attackType, modifiers) {
    const mine = (ctx.token?.disposition ?? 0) > 0 ? "friends" : "foes";
    const held = followedIn(fightOf(ctx.actor)).filter(({ attack, side }) => attack !== 0 && side === mine);
    return held.length > 0 ? [...modifiers, ...held.map(({ name, attack }) => ({ label: name, value: attack }))] : modifiers;
  },
});

/** Answer the battle, and watch the rounds. Called once, at init. */
export function installForayVagaries() {
  services.register("foray-vagaries", {
    draw, moraleOf,
    ready: () => vagarySet.load(),
    choices: () => entriesOf("battle").map(({ id, min, max, name }) => ({ value: id, label: `${min}-${max} ${name}` })),
  });
  addAttackContributor(HEIGHT, "automateForayRounds");
  Hooks.on("combatTurnChange", automated("automateForayRounds", (combat, prior, current) => {
    if (current.round <= prior.round || !isPrimaryGM()) return;
    playRound(combat, followedIn(combat), current.round).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a round's vagaries could not be thrown`, error);
    });
  }));
}

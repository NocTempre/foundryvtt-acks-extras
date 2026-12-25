// @ts-check
/* global ChatMessage, Roll, game */
/**
 * The Work out its parts press on a creature's Spoils tab (MM 366-373): a click
 * throws what the pages leave to dice, adds each part of the body the tab does
 * not have yet and posts what every figure came from; a right click opens the
 * rows, the age, the weight and the scores first. The worth is
 * `lib/body-worth.mjs`, and what each part asks of a harvester rides on the
 * item (`flags["acks-extras"].bodyPart`) for the scene's harvest to read. The
 * tables are in hand at the press (`bodySet`).
 */
import { MODULE_ID } from "./constants.mjs";
import { PELT_SCORES, bodySet, creatureOf, recordOf, weaponsOf } from "./body-facts.mjs";
import { AGE_CATEGORIES, choicesOf } from "./config.mjs";
import { strikeOf } from "../equipment/item-sheet/poison-fields.mjs";
import { abilityMod, actorAlignment, enteredScore } from "../lib/actor-read.mjs";
import { ageShare, bodyParts, componentBar, componentCount, isGame, picksFor, scoreShare, thrownGp } from "../lib/body-worth.mjs";
import { formulaBounds, scaleFormula } from "../lib/dice-bounds.mjs";
import { signed } from "../lib/frame-model.mjs";
import { gpText, stoneLabel } from "../lib/figure-text.mjs";
import { bodyTables, harvestCite, harvestFigures } from "../lib/harvest.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { roundsPerTurn } from "../lib/time-unit.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {import("../lib/body-worth.mjs").Creature} Creature */
/** @typedef {import("../lib/body-worth.mjs").Picks} Picks */
/** @typedef {import("../lib/body-worth.mjs").BodyTables} BodyTables */
/** @typedef {import("../lib/body-worth.mjs").WorkedPart} WorkedPart */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */
/** @typedef {import("./body-facts.mjs").BodyItem} BodyItem */
/** @typedef {import("./body-facts.mjs").Body} Body */
/** @typedef {{creature: Creature, picks: Picks, dressed: boolean, claws: string[], great: boolean, summoned: boolean, anew: boolean}} Said What the parts are worked out from. */

const BODY_PREFIX = "ACKS-MONSTERS.body";
const loc = makeLoc(BODY_PREFIX);
/** A select's value as the board reads it. */
const textOf = (/** @type {unknown} */ value) => (typeof value === "string" ? value : "");

/** The kinds of row the pages list by creature, each with its table. */
const LISTED = Object.freeze(/** @type {const} */ ([["horn", "horns"], ["feather", "feathers"], ["fur", "furs"], ["hide", "hides"]]));

const flagsOf = (/** @type {BodyItem} */ item) => item.flags?.[MODULE_ID] ?? {};
const partKindOf = (/** @type {BodyItem} */ item) => /** @type {{kind?: string}|undefined} */ (flagsOf(item)["bodyPart"])?.kind ?? "";
const componentsOf = (/** @type {Body} */ actor) => actor.items.contents.filter((item) => flagsOf(item)["spoil"] === true && flagsOf(item)["component"] === true);

/** Whether a creature is one of the great-souled as far as its sheet says: lawful, with a crusader's spells of its own. */
const seemsGreat = (/** @type {Body} */ actor) => actorAlignment(actor) === "lawful" && recordOf(actor).spellcasting?.class === "crusader";

/**
 * What a click works from: the sheet, the pages' rows for its name, and the natural weapons that carry an attack of their own.
 * @param {Body} actor
 * @param {BodyTables} tables
 * @returns {Said}
 */
function plainly(actor, tables) {
  const creature = creatureOf(actor);
  return { creature, picks: picksFor(tables, creature), dressed: isGame(creature.types), claws: weaponsOf(actor).filter((item) => strikeOf(item) !== null).map(({ id }) => id), great: seemsGreat(actor), summoned: false, anew: false };
}

/**
 * Throw a formula, kept for the card.
 * @param {string} formula
 * @param {Rolled[]} dice
 */
async function thrown(formula, dice) {
  if (!formula) return 0;
  const roll = await new Roll(formula).evaluate();
  if (roll.dice.length > 0) dice.push(roll);
  return Math.max(0, roll.total);
}

/**
 * What the pages leave to dice: each horn's worth, how many feathers and what they fetch.
 * @param {Picks} picks
 * @param {Rolled[]} dice
 */
async function throwWorths({ horn, feather }, dice) {
  /** @type {number[]} */
  const horns = [];
  for (let i = 0; i < (horn?.count ?? 0); i += 1) horns.push(thrownGp(await thrown(horn?.dice ?? "", dice), horn?.silver === true));
  if (!feather) return { horns, feathers: null };
  const count = await thrown(feather.countDice, dice);
  const worth = await thrown(scaleFormula(feather.dice, count) ?? "", dice);
  return { horns, feathers: { count, gp: thrownGp(worth, feather.silver) } };
}

/**
 * The prized weapons and the most each can do, a strong creature's Strength counted in.
 * @param {Body} actor
 * @param {string[]} ids
 * @param {BodyTables} tables
 */
function clawsOf(actor, ids, { bodyRules }) {
  const strength = enteredScore(actor, "str") ?? 0;
  const bonus = bodyRules.clawScore && strength >= bodyRules.clawScore ? abilityMod(actor, "str") : 0;
  return weaponsOf(actor).filter(({ id }) => ids.includes(id)).map(({ name, system }) => ({ name, damage: (formulaBounds(system?.damage?.base?.formula)?.max ?? 0) + bonus }));
}

/** The item a part of the body stands as on the Spoils tab. */
const itemOf = (/** @type {string} */ creature, /** @type {WorkedPart} */ part) => ({
  name: loc("itemName", { creature, part: part.name }),
  type: "item",
  system: { cost: part.gp, weight6: part.sixths },
  flags: { [MODULE_ID]: { spoil: true, bodyPart: part.how } },
});

/** The items of special components a creature should have and its sheet does not name, their worth shared alike. */
const blankComponents = (/** @type {number} */ count, /** @type {number} */ gp) => Array.from({ length: count }, (_, i) => ({
  name: loc("componentName", { n: String(i + 1) }),
  type: "item",
  system: { cost: Math.round((gp / count) * 100) / 100 },
  flags: { [MODULE_ID]: { spoil: true, component: true } },
}));

/**
 * The special components: what the sheet lists beside what the creature should have, and the blank ones to add.
 * @param {Body} actor
 * @param {Said} said
 * @param {BodyTables} tables
 * @returns {{items: object[], lines: string[]}}
 */
function specialsOf(actor, { creature, great, summoned }, { bodyRules }) {
  const held = componentsOf(actor);
  const bar = summoned ? "summoned" : componentBar(creature, bodyRules, held.length > 0);
  if (bar) return { items: [], lines: [loc(`bar.${bar}`)] };
  const xp = /** @type {{details?: {xp?: number}}} */ (actor.system).details?.xp ?? 0;
  const times = great ? harvestFigures("storage")?.["greatSouledTimes"] : 1;
  const should = typeof times === "number" ? xp * times : 0;
  if (held.length > 0) return { items: [], lines: [loc("components", { n: String(held.length), gp: gpText(held.reduce((sum, { system }) => sum + (Number(system?.cost) || 0), 0)), should: gpText(should) })] };
  const count = componentCount(creature, bodyRules);
  if (count === null || should <= 0) return { items: [], lines: [] };
  return { items: blankComponents(count, should), lines: [loc("componentsAdded", { n: String(count), gp: gpText(should) })] };
}

/** One part's row on the card. */
const rowOf = (/** @type {WorkedPart} */ { name, gp, sixths, count, how }) => ({
  name: count > 1 ? `${name} (${count})` : name,
  detail: [loc("card.stone", { stone: stoneLabel(sixths) }), how.turns === null ? "" : loc("card.turns", { n: String(how.turns) })].filter(Boolean).join(", "),
  total: `${gpText(gp)} gp`,
});

/**
 * What the figures came from, in the card's small print.
 * @param {Said} said
 * @param {BodyTables} tables
 */
function reasons({ creature, picks }, { peltScores, bodyRules }) {
  const rows = [...new Set(Object.values(picks).filter((row) => row !== null).map((row) => row.name))];
  const scores = scoreShare(creature.scores, peltScores);
  const age = ageShare(creature.age, bodyRules);
  return [
    creature.pounds === null ? loc("card.noWeight") : loc("card.weight", { lbs: gpText(creature.pounds) }),
    rows.length > 0 ? loc("card.rows", { rows: rows.join("; ") }) : "",
    scores === 0 ? "" : loc("card.scores", { pct: signed(scores) }),
    age === 100 ? "" : loc("card.age", { pct: String(age) }),
    loc("card.cite", { cite: harvestCite("bodyRules") ?? "MM p. 366" }),
  ].filter(Boolean);
}

/**
 * Work the parts out, put on the sheet the ones it lacks, and post them.
 * @param {Body} actor
 * @param {Said} said
 * @param {BodyTables} tables
 * @param {boolean} write
 */
async function settle(actor, said, tables, write) {
  /** @type {Rolled[]} */
  const dice = [];
  const parts = bodyParts(said.creature, said.picks, tables, {
    ...(await throwWorths(said.picks, dice)),
    claws: clawsOf(actor, said.claws, tables),
    special: componentsOf(actor).map(({ name, system }) => ({ name, gp: Number(system?.cost) || 0 })),
    names: { pelt: loc("part.pelt"), hide: loc("part.hide"), meat: loc("part.meat"), feather: loc("part.feather") },
    roundsToTurn: roundsPerTurn(),
    dressed: said.dressed,
  });
  const specials = specialsOf(actor, said, tables);
  const mine = actor.items.contents.filter((item) => partKindOf(item) !== "");
  const kept = said.anew ? [] : mine;
  const added = parts.filter(({ how }) => kept.every((item) => partKindOf(item) !== how.kind));
  if (write) {
    if (said.anew && mine.length > 0) await actor.deleteEmbeddedDocuments("Item", mine.map(({ id }) => id));
    const items = [...added.map((part) => itemOf(actor.name, part)), ...specials.items];
    if (items.length > 0) await actor.createEmbeddedDocuments("Item", /** @type {never} */ (items));
  }
  const content = renderRollCard({
    title: loc("card.title"),
    subtitle: actor.name,
    sections: added.length > 0 ? [{ rows: added.map(rowOf) }] : [],
    empty: loc(kept.length > 0 ? "card.nothingNew" : "card.nothing"),
    lines: [...reasons(said, tables), ...specials.lines, ...(write ? [] : [loc("card.unsaved")])],
  });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (actor) }), rolls: dice }));
}

const group = (/** @type {string} */ name, /** @type {string} */ control, hint = "") => `<div class="form-group"><label for="body-${name}">${esc(loc(`field.${name}`))}</label>${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
const figure = (/** @type {string} */ name, /** @type {number|null} */ value) => group(name, `<input type="number" min="0" step="any" id="body-${name}" name="${name}" value="${value ?? ""}">`);
const tick = (/** @type {string} */ name, /** @type {boolean} */ on, hint = "") => group(name, `<input type="checkbox" id="body-${name}" name="${name}"${on ? " checked" : ""}>`, hint);
const choice = (/** @type {string} */ name, /** @type {{value: string, label: string}[]} */ options, /** @type {string} */ chosen) =>
  group(name, `<select id="body-${name}" name="${name}">${[{ value: "", label: loc("field.none") }, ...options].map(({ value, label }) => `<option value="${esc(value)}"${value === chosen ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`);

/**
 * The board: everything the parts are worked out from. Saving puts them on the sheet; once only posts them.
 * @param {Body} actor
 * @param {Said} said
 * @param {BodyTables} tables
 * @returns {Promise<Said | null>} null when the board was closed or saved
 */
function askBody(actor, said, tables) {
  const { creature, picks } = said;
  const ages = Object.entries(choicesOf(AGE_CATEGORIES)).map(([value, label]) => ({ value, label: game.i18n.localize(label) }));
  const weapons = weaponsOf(actor);
  const content = [
    ...LISTED.map(([kind, table]) => choice(kind, tables[table].map(({ id, name }) => ({ value: id, label: name })), picks[kind]?.id ?? "")),
    choice("age", ages, creature.age),
    figure("pounds", creature.pounds),
    ...PELT_SCORES.map((key) => figure(key, creature.scores[key] ?? null)),
    tick("dressed", said.dressed),
    ...weapons.map(({ id, name }) => `<div class="form-group"><label for="body-claw-${id}">${esc(loc("field.claw", { name }))}</label><input type="checkbox" id="body-claw-${id}" name="claw-${id}"${said.claws.includes(id) ? " checked" : ""}></div>`),
    tick("great", said.great),
    tick("summoned", said.summoned),
    tick("anew", said.anew, loc("field.anewHint")),
  ].join("");
  return askBoard({
    title: loc("title", { name: actor.name }),
    content,
    once: { icon: "fa-solid fa-comment", label: loc("once"), class: "acks-btn--roll" },
    read: (valueOf) => ({
      creature: { ...creature, age: textOf(valueOf("age")), pounds: numOrNull(valueOf("pounds")), scores: Object.fromEntries(PELT_SCORES.map((key) => [key, numOrNull(valueOf(key))])) },
      picks: /** @type {Picks} */ (Object.fromEntries(LISTED.map(([kind, table]) => [kind, /** @type {{id: string}[]} */ (tables[table]).find(({ id }) => id === valueOf(kind)) ?? null]))),
      dressed: valueOf("dressed") === "1",
      claws: weapons.map(({ id }) => id).filter((id) => valueOf(`claw-${id}`) === "1"),
      great: valueOf("great") === "1",
      summoned: valueOf("summoned") === "1",
      anew: valueOf("anew") === "1",
    }),
    save: (answer) => settle(actor, answer, tables, true),
  });
}

/**
 * The press. With no page read it writes nothing and says so.
 * @param {unknown} creature
 * @param {unknown} event
 * @returns {Promise<void>}
 */
async function press(creature, event) {
  const actor = /** @type {Body} */ (creature);
  const tables = bodyTables();
  if (tables.dressing.length === 0) {
    notifyGuidance("warn", loc("notImported"));
    return;
  }
  const said = plainly(actor, tables);
  if (!asksBoard(event)) {
    await settle(actor, said, tables, true);
    return;
  }
  const answer = await askBody(actor, said, tables);
  if (answer) await settle(actor, answer, tables, false);
}

/** The press behind its tables' load, for the sheet and the scene's own column. */
export const pressBody = bodySet.command(press);

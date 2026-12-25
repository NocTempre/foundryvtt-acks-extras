// @ts-check
/* global ChatMessage, Roll, game */
/**
 * The Work out its figures press on a creature's Classification tab and the
 * Gain a Hit Die press on its Henchman tab (MM pp. 349-353). A click rebuilds
 * the figures from the creature as its entry prints it, writes them and posts
 * what moved each; a right click opens the age, the attributes and the Hit
 * Dice gained first. A figure changed by hand is left as it is and named. The
 * rules are `lib/creature-growth.mjs`; the tables are in hand at the press.
 */
import { AGE_CATEGORIES, SIZES, choicesOf } from "./config.mjs";
import { FIGURE_KEYS, entryOf, figuresOf, grownScores, growthRecord, handKept, kindOf, sameFigure, writeFigures } from "./growth-facts.mjs";
import { monsterSets } from "./rules.mjs";
import { classByKey, classDocuments } from "../classes/registry.mjs";
import { importedThrowLadder, ladderThrowAt, throwStep } from "../importer/leader-roles.mjs";
import { attributeModifier } from "../lib/actor-read.mjs";
import { asCombatant, diceLimits, grow, nextDieXp, proficienciesOf, tricksOf } from "../lib/creature-growth.mjs";
import { growthCite, growthTables } from "../lib/creature-tables.mjs";
import { errataMark, errataOn } from "../lib/errata.mjs";
import { creditedExperience } from "../lib/experience.mjs";
import { signed } from "../lib/frame-model.mjs";
import { gpText } from "../lib/figure-text.mjs";
import { ratingText } from "../lib/monster-xp.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {import("../lib/creature-growth.mjs").Figures} Figures */
/** @typedef {import("../lib/creature-growth.mjs").Grown} Grown */
/** @typedef {import("../lib/creature-growth.mjs").GrowthTables} GrowthTables */
/** @typedef {import("./growth-facts.mjs").Creature} Creature */
/** @typedef {import("./growth-facts.mjs").GrowthRecord} GrowthRecord */
/** @typedef {{base: Figures, age: string, byScores: boolean, gained: number[], scores: Record<string, number|null>, grownYears: number|null, kept: string[]}} Said What the figures are worked out from. */
/** @typedef {Said & {count: number, anew: boolean}} Answer What the board says: how many Hit Dice gained in all, and whether to start again. */
/** @typedef {Roll.Evaluated<Roll<Record<string, unknown>>>} Rolled */

const GROWTH_PREFIX = "ACKS-MONSTERS.growth";
const loc = makeLoc(GROWTH_PREFIX);
const SCORES = Object.freeze(["str", "int", "wis", "dex", "con", "cha"]);
const AGED = Object.freeze(["str", "dex", "con"]);
const set = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (monsterSets["growth"]);
/** The sides of a Hit Die whose size the sheet leaves blank, core's own. */
const HIT_DIE = 8;
/** The class an arcane caster's spells are kept as. */
const ARCANE = "mage";
/** The class whose learning a monster's Hit Dice follow. */
const LEARNS_AS = "fighter";

const modifierOf = (/** @type {number} */ score) => attributeModifier(score);

/** What a click works from: the last press's record brought up to the sheet, or the sheet as the entry prints it. */
function plainly(/** @type {Creature} */ actor) {
  const now = figuresOf(actor);
  const record = growthRecord(actor);
  const scores = grownScores(now, record);
  /** @type {Said} */
  const said = {
    base: record?.base ?? now,
    age: entryOf(actor).age ?? "",
    byScores: record?.byScores ?? AGED.some((key) => scores[key]),
    gained: [...(record?.gained ?? [])],
    scores,
    grownYears: record?.grownYears ?? null,
    kept: handKept(now, record),
  };
  return said;
}

/** How many class and general proficiencies a fighter has learned past its first level, by its class's own list. */
async function learnedBy() {
  await classDocuments();
  const awards = /** @type {{atLevel?: number, kind?: string, choice?: {from?: string}}[]} */ (/** @type {{system?: {awards?: object[]}} | null} */ (classByKey(LEARNS_AS))?.system?.awards ?? []);
  return (/** @type {number} */ level) => {
    const past = awards.filter((award) => award.kind === "choice" && (award.atLevel ?? 1) > 1 && (award.atLevel ?? 1) <= level);
    return { class: past.filter(({ choice }) => choice?.from === "classInventory").length, general: past.filter(({ choice }) => choice?.from === "generalList").length };
  };
}

/** A figure as the card words it. */
function shown(/** @type {typeof FIGURE_KEYS[number]} */ key, /** @type {Figures} */ figures) {
  if (key === "rating") return ratingText({ ...figures.rating, abilities: 0 });
  if (key === "speeds") return figures.speeds.map(({ combat, run }) => `${combat ?? "–"}'/${run ?? "–"}'`).join(", ");
  if (key === "attacks") return figures.attacks.map(({ name, formula }) => `${name} ${formula}`).join(", ");
  if (key === "scores") return SCORES.filter((score) => figures.scores[score]).map((score) => `${game.i18n.localize(`ACKS.scores.${score}.short`)} ${figures.scores[score]}`).join(", ");
  if (key === "size") return game.i18n.localize(/** @type {Record<string, {label: string}>} */ (SIZES)[figures.size]?.label ?? figures.size);
  if (key === "noncombatant") return loc(figures.noncombatant ? "yes" : "no");
  return key === "throw" ? `${figures.throw ?? "–"}+` : String(figures[key] ?? "–");
}

/** The entry of the Hit Dice's rounding in `docs/importer/ERRATA.md`. */
const DICE_ERRATUM = "mm-p353-age-hit-dice";

/** What the mark says of figures the erratum gave. */
const dicePrinted = (/** @type {import("./growth-facts.mjs").ByRule} */ byRule) => loc("byRule", { figures: byRule.map(([key, value]) => `${loc(`figure.${key}`)} ${value}`).join(", ") });

/**
 * The mark beside the sheet's Hit Dice, "" where the written rule gives them or a hand changed them since.
 * @param {Creature} actor
 */
export function diceMark(actor) {
  const record = growthRecord(actor);
  const byRule = record?.byRule ?? [];
  if (byRule.length === 0 || handKept(figuresOf(actor), record).includes("rating")) return "";
  return errataMark({ id: DICE_ERRATUM, says: dicePrinted(byRule) });
}

/** The figures that moved or that an erratum gave, each with what it was and why. */
const rowsOf = (/** @type {Figures} */ base, /** @type {Grown} */ grown, /** @type {string[]} */ kept, /** @type {import("./growth-facts.mjs").ByRule} */ byRule) => FIGURE_KEYS.filter((key) => (!sameFigure(base[key], grown[key]) && !kept.includes(key)) || byRule.some(([one]) => one === key)).map((key) => ({
  name: loc(`figure.${key}`),
  detail: [loc("was", { was: shown(key, base) }), ...(grown.causes[key] ?? []).map((cause) => loc(`cause.${cause}`))].join(", "),
  total: shown(key, grown),
  ...(byRule.some(([one]) => one === key) ? { errata: { id: DICE_ERRATUM, says: dicePrinted(byRule.filter(([one]) => one === key)) } } : {}),
}));

/** What a bright creature gains beside: tongues and spells for a sapient one, the makings of speech for a beast. */
function brightness(/** @type {Creature} */ actor, /** @type {number} */ intelligence, /** @type {number|undefined} */ speechFrom) {
  const { secondary, spellcasting } = entryOf(actor);
  if (kindOf(actor).sapient) return intelligence > 0 ? [loc(spellcasting?.class === ARCANE ? "tonguesAndSpells" : "tongues", { n: String(intelligence) })] : [];
  const bright = intelligence + (secondary?.trainingModifier ?? 0);
  return speechFrom !== undefined && secondary?.intelligence === "bestial" && bright >= speechFrom ? [loc("clever")] : [];
}

/** What it knows: tricks or proficiencies, by its mind. */
async function learning(/** @type {Creature} */ actor, /** @type {Said} */ said, /** @type {GrowthTables} */ { creatureRules }) {
  const kind = kindOf(actor);
  const { secondary } = entryOf(actor);
  const intelligence = said.scores["int"] ? modifierOf(said.scores["int"]) ?? 0 : 0;
  const gained = said.gained.length;
  const tricks = secondary?.untrainable ? null : tricksOf({ kind, gained, intelligence, trainability: secondary?.trainingModifier ?? 0 }, creatureRules);
  const bright = brightness(actor, intelligence, creatureRules.speechFrom);
  if (tricks !== null) return [loc("tricks", { n: String(tricks) }), ...bright];
  const known = proficienciesOf({ kind, age: said.age, gained, intelligence }, await learnedBy(), creatureRules);
  if (!known) return [];
  const years = said.grownYears === null ? 0 : (creatureRules.agelessYears ?? []).filter((from) => from <= (said.grownYears ?? 0)).length;
  return [loc("proficiencies", { kind: actor.name, class: String(known.class), general: String(known.general + years) }), ...bright];
}

/** What its Hit Dice may still become, and the experience the next asks. */
function prospects(/** @type {Creature} */ actor, /** @type {Said} */ said, /** @type {Grown} */ grown, /** @type {GrowthTables} */ tables) {
  const entry = entryOf(actor);
  const limit = diceLimits(kindOf(actor), said.base.size, tables);
  const reached = said.base.rating.count + said.gained.length;
  const full = limit !== null && reached >= limit.most;
  const need = full ? null : nextDieXp({ rating: { ...said.base.rating, count: reached }, noncombatant: said.base.noncombatant }, entry.hd?.asterisks ?? 0, tables.creatureRules);
  const earned = creditedExperience(/** @type {never} */ (actor)).total;
  return { full, need, earned, most: limit?.most ?? null, weak: grown.weak };
}

/**
 * Work the figures out, write them where asked, and post them.
 * @param {Creature} actor
 * @param {Said} said
 * @param {GrowthTables} tables
 * @param {{write: boolean, dice?: Rolled[], lead?: string[]}} how
 */
async function settle(actor, said, tables, { write, dice = [], lead = [] }) {
  const ladder = importedThrowLadder().rows;
  const worked = (/** @type {boolean} */ diceDown) => grow(said.base, kindOf(actor), said, tables, { modifierOf, throwAt: (rating) => ladderThrowAt(ladder, throwStep(rating)), diceDown });
  const grown = worked(errataOn());
  const written = worked(false);
  const byRule = /** @type {import("./growth-facts.mjs").ByRule} */ (FIGURE_KEYS.filter((key) => !said.kept.includes(key) && !sameFigure(written[key], grown[key])).map((key) => [key, shown(key, written)]));
  const base = { ...said.base, scores: { ...said.scores } };
  const { full, need, earned, most } = prospects(actor, said, grown, tables);
  const led = said.scores["cha"] && !kindOf(actor).mindless ? modifierOf(said.scores["cha"]) ?? 0 : 0;
  const lines = [
    ...lead,
    ...(await learning(actor, said, tables)),
    led === 0 ? "" : loc("leads", { n: signed(led) }),
    grown.weak ? loc("weak") : "",
    grown.grounded ? loc("grounded") : "",
    full ? loc("fullGrown", { n: String(most) }) : "",
    need === null ? "" : loc("next", { need: gpText(need), earned: gpText(earned) }),
    said.kept.length > 0 ? loc("kept", { figures: said.kept.map((key) => loc(`figure.${key}`)).join(", ") }) : "",
    loc("cite", { cite: growthCite() }),
    write ? "" : loc("unsaved"),
  ].filter(Boolean);
  if (write) await writeFigures(actor, grown, { record: { base, gained: said.gained, byScores: said.byScores, grownYears: said.grownYears, byRule }, kept: said.kept, age: said.age, beyondHp: tables.creatureRules.beyondHp ?? 0 });
  const rows = rowsOf(base, grown, said.kept, byRule);
  const content = renderRollCard({ title: loc("card"), subtitle: actor.name, sections: rows.length > 0 ? [{ rows }] : [], empty: loc("asPrinted"), lines });
  await postToJudges(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (actor) }), rolls: dice }));
}

/**
 * The hit points of Hit Dice newly gained: a die each while its size allows a full one, the page's fixed few past that.
 * @param {Creature} actor
 * @param {Said} said
 * @param {number} count how many it is to have gained in all
 * @param {GrowthTables} tables
 */
async function throwDice(actor, said, count, tables) {
  const full = diceLimits(kindOf(actor), said.base.size, tables)?.full ?? Number.POSITIVE_INFINITY;
  const gained = said.gained.slice(0, count);
  /** @type {Rolled[]} */
  const dice = [];
  while (gained.length < count) {
    if (said.base.rating.count + gained.length + 1 > full) gained.push(tables.creatureRules.beyondHp ?? 0);
    else {
      const roll = await new Roll(`1d${entryOf(actor).hd?.dieType ?? HIT_DIE}`).evaluate();
      dice.push(/** @type {Rolled} */ (roll));
      gained.push(roll.total);
    }
  }
  return { gained, dice };
}

const field = (/** @type {string} */ name, /** @type {string} */ label, /** @type {string} */ control, hint = "") => `<div class="form-group"><label for="growth-${name}">${esc(label)}</label>${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
const figure = (/** @type {string} */ name, /** @type {string} */ label, /** @type {number|null} */ value, hint = "") => field(name, label, `<input class="acks-input" type="number" min="0" step="1" id="growth-${name}" name="${name}" value="${value ?? ""}">`, hint);
const tick = (/** @type {string} */ name, /** @type {boolean} */ on, hint = "") => field(name, loc(`field.${name}`), `<input type="checkbox" id="growth-${name}" name="${name}"${on ? " checked" : ""}>`, hint);

/** The age's choices, a grown creature among them. */
function ageField(/** @type {string} */ age) {
  const options = Object.entries(choicesOf(AGE_CATEGORIES)).map(([value, label]) => `<option value="${esc(value)}"${value === age ? " selected" : ""}>${esc(game.i18n.localize(label))}</option>`);
  return field("age", loc("field.age"), `<select class="acks-input" id="growth-age" name="age"><option value=""></option>${options.join("")}</select>`);
}

/** Read what the board says into what the figures are worked out from. */
async function answered(/** @type {Creature} */ actor, /** @type {Said} */ said, /** @type {Answer} */ answer, /** @type {GrowthTables} */ tables) {
  const { count, anew, ...rest } = answer;
  const next = anew ? { ...rest, base: figuresOf(actor), gained: [], kept: [] } : { ...rest, gained: said.gained };
  const { gained, dice } = await throwDice(actor, next, count, tables);
  return { said: { ...next, gained }, dice };
}

/**
 * The board: the age, the attributes and the Hit Dice the figures are worked out from.
 * @param {Creature} actor
 * @param {Said} said
 * @param {GrowthTables} tables
 * @returns {Promise<Answer | null>} null when the board was closed or saved
 */
function askGrowth(actor, said, tables) {
  const content = [
    ageField(said.age),
    tick("byScores", said.byScores, loc("field.byScoresHint")),
    ...SCORES.map((key) => figure(key, game.i18n.localize(`ACKS.scores.${key}.long`), said.scores[key] ?? null)),
    figure("count", loc("field.count"), said.gained.length, loc("field.countHint")),
    figure("grownYears", loc("field.grownYears"), said.grownYears, loc("field.grownYearsHint")),
    tick("anew", false, loc("field.anewHint")),
  ].join("");
  return askBoard({
    title: loc("title", { name: actor.name }),
    content,
    once: { icon: "fa-solid fa-comment", label: loc("once") },
    read: (valueOf) => ({
      ...said,
      age: /** @type {string|null} */ (valueOf("age")) ?? "",
      byScores: valueOf("byScores") === "1",
      scores: Object.fromEntries(SCORES.map((key) => [key, numOrNull(valueOf(key))])),
      grownYears: numOrNull(valueOf("grownYears")),
      count: Math.max(0, Math.trunc(numOrNull(valueOf("count")) ?? 0)),
      anew: valueOf("anew") === "1",
    }),
    save: async (answer) => {
      const next = await answered(actor, said, answer, tables);
      await settle(actor, next.said, tables, { write: true, dice: next.dice });
    },
  });
}

/** The tables, a warning where the book is not imported. */
function tablesInHand() {
  const tables = growthTables();
  if (!tables) notifyGuidance("warn", loc("notImported"));
  return tables;
}

/**
 * The press that works the figures out. With no page read it writes nothing and says so.
 * @param {unknown} creature
 * @param {unknown} event
 * @returns {Promise<void>}
 */
async function pressFigures(creature, event) {
  const actor = /** @type {Creature} */ (creature);
  const tables = tablesInHand();
  if (!tables) return;
  const said = plainly(actor);
  if (!asksBoard(event)) {
    await settle(actor, said, tables, { write: true });
    return;
  }
  const answer = await askGrowth(actor, said, tables);
  if (!answer) return;
  const next = await answered(actor, said, answer, tables);
  await settle(actor, next.said, tables, { write: false, dice: next.dice });
}

/**
 * The creature with one Hit Die more, or, for one that does not fight, as one that does.
 * @param {Creature} actor
 * @param {Said} said
 * @param {number|null} typed the hit points of the new die where they were typed
 * @param {GrowthTables} tables
 * @param {boolean} write
 */
async function advance(actor, said, typed, tables, write) {
  if (said.base.noncombatant) {
    const fighting = asCombatant(said.base, tables.creatureRules);
    if (fighting) await settle(actor, { ...said, base: { ...said.base, ...fighting, noncombatant: false } }, tables, { write, lead: [loc("fights")] });
    return;
  }
  const count = said.gained.length + 1;
  const { gained, dice } = typed === null ? await throwDice(actor, said, count, tables) : { gained: [...said.gained, typed], dice: [] };
  await settle(actor, { ...said, gained }, tables, { write, dice, lead: [loc("gained", { hp: String(gained.at(-1)) })] });
}

/**
 * The gain's board: the die's hit points. Saving gains it whatever experience was earned.
 * @param {Creature} actor
 * @param {Said} said
 * @param {GrowthTables} tables
 * @param {string} standing
 * @returns {Promise<{hp: number|null} | null>} null when the board was closed or saved
 */
const askDie = (actor, said, tables, standing) => askBoard({
  title: loc("dieTitle", { name: actor.name }),
  content: `<p class="hint">${esc(standing)}</p>${figure("hp", loc("field.hp"), null, loc("field.hpHint"))}`,
  read: (valueOf) => ({ hp: numOrNull(valueOf("hp")) }),
  save: ({ hp }) => advance(actor, said, hp, tables, true),
});

/**
 * The press that gains a Hit Die. A click asks for the experience earned to be enough; the board does not.
 * @param {unknown} creature
 * @param {unknown} event
 * @returns {Promise<void>}
 */
async function pressGain(creature, event) {
  const actor = /** @type {Creature} */ (creature);
  const tables = tablesInHand();
  if (!tables) return;
  const said = plainly(actor);
  const { full, need, earned, most } = prospects(actor, said, /** @type {Grown} */ ({ ...said.base, weak: false }), tables);
  const standing = full ? loc("fullGrown", { n: String(most) }) : loc("next", { need: need === null ? "–" : gpText(need), earned: gpText(earned) });
  if (asksBoard(event)) {
    const answer = await askDie(actor, said, tables, standing);
    if (answer) await advance(actor, said, answer.hp, tables, false);
    return;
  }
  if (full || need === null || earned < need) {
    notifyGuidance("warn", `${actor.name}: ${standing} ${loc("boardGains")}`);
    return;
  }
  await advance(actor, said, null, tables, true);
}

/** The presses behind their tables' load. */
export const pressGrowth = set.command(pressFigures);
export const pressDie = set.command(pressGain);

// @ts-check
/* global ChatMessage, Roll, game */
/**
 * The two presses of a creature's training on its Training tab (MM pp.
 * 354-357). "Tame or train" begins the lesson the tab names, and once its time
 * has run writes what was learned; "Take it in hand" makes the throw of a
 * handler who meets a tame creature off the leash. A click asks the pages'
 * rules; a right click opens the figures and goes on whatever stands in the way.
 */
import { MODULE_ID } from "./constants.mjs";
import { entryOf, figuresOf, growthRecord, kindOf } from "./growth-facts.mjs";
import { monsterSets } from "./rules.mjs";
import { TAME, TRAINING_FLAG, beastFriend, bondOf, goalLabels, kindAs, nextGoal, personOf, progressOf, pupilOf, roleOf, trainerOf, trainingLoc as loc, trainingRecord, tricksKnown } from "./training-facts.mjs";
import { abilityMod, attributeModifier, enteredScore } from "../lib/actor-read.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { growthTables, trainingCite, trainingTables } from "../lib/creature-tables.mjs";
import { ANIMAL_TYPE } from "../lib/constants.mjs";
import { BONDS, RIDDEN, controlled, heartened, lessonBars, lessonMonths, needsTaming, rankFor, roleTricks, wearsBarding } from "../lib/creature-training.mjs";
import { errataMark, errataOn } from "../lib/errata.mjs";
import { signed } from "../lib/frame-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postInChatMode } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { escape as esc, numOrNull } from "../lib/util.mjs";
import { dateLabel, spanSeconds } from "../lib/world-time.mjs";

/** @typedef {import("./growth-facts.mjs").Creature} Creature */
/** @typedef {import("./training-facts.mjs").TrainingRecord} TrainingRecord */
/** @typedef {import("./training-facts.mjs").Course} Course */
/** @typedef {import("./training-facts.mjs").Tables} Tables */
/** @typedef {import("../lib/creature-training.mjs").Lesson} Lesson */
/** @typedef {import("../lib/creature-training.mjs").Bond} Bond */
/** @typedef {{lesson: Lesson, months: number|null, bars: string[], race: string}} Plan */
/** @typedef {{goal: string, bond: Bond, alone: boolean, charmed: boolean, months: number|null}} Answer What the board says; `months` null to work them out. */

const set = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (monsterSets["training"]);
const now = () => Math.floor(game.time.worldTime);
const write = (/** @type {Creature} */ actor, /** @type {TrainingRecord} */ changes, /** @type {Record<string, unknown>} */ others = {}) => actor.update(/** @type {never} */ ({ ...Object.fromEntries(Object.entries(changes).map(([key, value]) => [`flags.${MODULE_ID}.${TRAINING_FLAG}.${key}`, value])), ...others }));

/** Post a card in the seat's chat mode. */
function post(/** @type {Creature} */ actor, /** @type {string} */ title, /** @type {string[]} */ lines, /** @type {{rows?: import("../lib/roll-card.mjs").RollCardRow[], rolls?: unknown[]}} */ { rows = [], rolls = [] } = {}) {
  const content = renderRollCard({ title, subtitle: actor.name, sections: rows.length > 0 ? [{ rows }] : [], lines: [...lines.filter(Boolean), loc("cite", { cite: trainingCite() })] });
  return postInChatMode(/** @type {never} */ ({ content, speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (actor) }), rolls }));
}

/** How many tricks a goal counts as: none for a taming, a role's own figure, one for a trick. */
function tricksIn(/** @type {string} */ goal, /** @type {Bond} */ bond, /** @type {Tables} */ { roles, rules }) {
  if (goal === TAME) return 0;
  return roles.some(({ id }) => id === goal) ? roleTricks(roles, goal, bond, rules) ?? 0 : 1;
}

/**
 * The lesson and what it comes to.
 * @param {Creature} actor
 * @param {Tables} tables
 * @param {Answer|null} answer the board's, or null to read the tab
 * @returns {Plan}
 */
function planOf(actor, tables, answer) {
  const record = trainingRecord(actor);
  const person = personOf(record.trainer);
  const pupil = pupilOf(actor);
  const trainer = trainerOf(actor, person);
  const said = answer ?? record;
  const goal = answer?.goal ?? nextGoal(record, needsTaming(pupil));
  const { row, bond } = bondOf(actor, person, said, tables);
  /** @type {Lesson} */
  const lesson = {
    goal,
    tricks: tricksIn(goal, bond, tables),
    alone: said.alone === true || trainer?.friend === true,
    charmed: said.charmed === true,
    bond,
    kind: kindAs(actor, record),
  };
  const progress = progressOf(actor, record, tables);
  const tame = progress.tame || lesson.charmed || trainer?.friend === true;
  const period = entryOf(actor).secondary?.trainingMonths ?? null;
  const months = answer?.months ?? lessonMonths({ period, age: pupil.age, learned: progress.learned }, lesson, tables.rules);
  const bars = lessonBars(pupil, trainer, { ...progress, tame }, lesson, tables.rules);
  const race = row ? loc("race", { race: row.race, bond: row.bond, estranged: row.estranged }) : "";
  return { lesson, months, bars: [...(goal ? [] : ["noGoal"]), ...bars, ...(months === null ? ["noPeriod"] : [])], race };
}

/** What a lesson rests on, for the card. */
function workings(/** @type {Creature} */ actor, /** @type {Plan} */ { lesson, months, race }, /** @type {Tables} */ tables) {
  const { age } = pupilOf(actor);
  return [
    months === null ? "" : loc("takes", { months: String(months) }),
    lesson.tricks > 0 ? loc("counts", { n: String(lesson.tricks) }) : "",
    loc(`kindLine`, { kind: loc(`kind.${lesson.kind}`), rank: String(rankFor(lesson.kind, tables.rules) ?? "–") }),
    lesson.charmed || age === "baby" || age === "juvenile" ? loc("young") : loc("grown"),
    lesson.bond === "plain" ? "" : loc(`bondLine.${lesson.bond}`),
    race,
    lesson.alone ? loc("aloneLine", { n: signed(tables.rules.aloneTricks ?? 0) }) : "",
  ];
}

/** Begin a lesson, or only post what it comes to. */
async function begin(/** @type {Creature} */ actor, /** @type {Plan} */ plan, /** @type {Tables} */ tables, /** @type {boolean} */ keep) {
  const { lesson, months, bars } = plan;
  const record = trainingRecord(actor);
  const goal = /** @type {Record<string, string>} */ (goalLabels(tables))[lesson.goal] ?? lesson.goal;
  const from = now();
  const seconds = months === null ? null : spanSeconds(months, "month");
  const until = seconds === null ? null : from + Math.round(seconds);
  if (keep) {
    const first = !record.tame && !record.course && progressOf(actor, record, tables).learned === 0;
    await write(actor, { goal: "", wholly: lesson.alone && (first || record.wholly === true), course: { goal: lesson.goal, tricks: lesson.tricks, alone: lesson.alone, bond: lesson.bond, from, until } });
  }
  await post(actor, loc("begins", { goal }), [
    loc("trainer", { name: personOf(record.trainer)?.name ?? "–" }),
    ...workings(actor, plan, tables),
    until === null ? "" : loc("until", { date: dateLabel(until) }),
    ...bars.map((bar) => loc(`bar.${bar}`)),
    keep ? "" : loc("unsaved"),
  ]);
}

/** How much a creature turns out able to learn: by its Intelligence where one is entered, else thrown. */
async function limitOf(/** @type {Creature} */ actor, /** @type {Tables} */ { rules }) {
  const score = enteredScore(actor, "int");
  const growth = growthTables()?.creatureRules ?? {};
  const trainability = entryOf(actor).secondary?.trainingModifier ?? 0;
  const more = trainability + (growthRecord(actor)?.gained.length ?? 0) * (growth.tricksEach ?? 0);
  if (score !== null) return { limit: Math.max(0, Math.max(growth.trickLeast ?? 0, (growth.tricks ?? 0) + (attributeModifier(score) ?? 0)) + more), rolls: [] };
  const roll = await new Roll(rules.trickDice ?? "0").evaluate();
  return { limit: Math.max(0, roll.total + more), rolls: [roll] };
}

/** Find out how much a creature can learn, where no taming has: one of its own will, or made tame by a spell. */
async function soundOut(/** @type {Creature} */ actor, /** @type {Tables} */ tables) {
  const record = trainingRecord(actor);
  if ((record.limit ?? null) !== null || nextGoal(record, needsTaming(pupilOf(actor))) === TAME) return;
  const { limit, rolls } = await limitOf(actor, tables);
  await write(actor, { limit });
  await post(actor, loc("limitCard"), [loc("limit", { n: String(limit) })], { rolls });
}

/** What a role changes beside the creature's lessons: its morale, and an animal's own field. */
function roleChanges(/** @type {Creature} */ actor, /** @type {string} */ role, /** @type {Tables} */ { rules }) {
  const morale = figuresOf(actor).morale ?? 0;
  const after = heartened(morale, role, kindOf(actor).sapient, rules);
  const grown = growthRecord(actor);
  const by = after - morale;
  return {
    by,
    changes: {
      ...(/** @type {string} */ (actor.type) === ANIMAL_TYPE ? { "system.animal.training": role } : {}),
      ...(by === 0 ? {} : { "system.details.morale": after }),
      // The creature its figures are rebuilt from is heartened with it, or the next press takes the gain back.
      ...(by !== 0 && grown ? { [`flags.${MODULE_ID}.growth.base.morale`]: (grown.base.morale ?? 0) + by, [`flags.${MODULE_ID}.growth.written.morale`]: (grown.written.morale ?? morale) + by } : {}),
    },
  };
}

/** Write what a finished lesson taught, and post it. */
async function finish(/** @type {Creature} */ actor, /** @type {Course} */ course, /** @type {Tables} */ tables) {
  const record = trainingRecord(actor);
  const goal = /** @type {Record<string, string>} */ (goalLabels(tables))[course.goal] ?? course.goal;
  if (course.goal === TAME) {
    const { limit, rolls } = await limitOf(actor, tables);
    await write(actor, { tame: true, limit, handler: record.trainer ?? "", course: null });
    await post(actor, loc("learned", { goal }), [loc("limit", { n: String(limit) })], { rolls });
    return;
  }
  if (tables.roles.every(({ id }) => id !== course.goal)) {
    const trick = tables.tricks.find(({ id }) => id === course.goal);
    await write(actor, { tricks: [...tricksKnown(record), trick?.label ?? course.goal].join(", "), course: null });
    await post(actor, loc("learned", { goal }), [trick?.text ?? ""]);
    return;
  }
  const { by, changes } = roleChanges(actor, course.goal, tables);
  await write(actor, { role: course.goal, roleTricks: course.tricks, course: null }, changes);
  await post(actor, loc("learned", { goal }), [by === 0 ? "" : loc("heartened", { n: signed(by) }), wearsBarding(course.goal) ? loc("barding") : ""]);
}

const field = (/** @type {string} */ name, /** @type {string} */ control, hint = "", mark = "") => `<div class="form-group"><label for="taming-${name}">${esc(loc(`field.${name}`))} ${mark}</label>${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
const tick = (/** @type {string} */ name, /** @type {boolean} */ on, hint = "") => field(name, `<input type="checkbox" id="taming-${name}" name="${name}"${on ? " checked" : ""}>`, hint);
const figure = (/** @type {string} */ name, /** @type {string} */ placeholder, hint = "", mark = "") => field(name, `<input class="acks-input" type="number" step="any" id="taming-${name}" name="${name}" value="" placeholder="${esc(placeholder)}">`, hint, mark);
const choice = (/** @type {string} */ name, /** @type {Record<string, string>} */ options, /** @type {string} */ chosen) =>
  field(name, `<select class="acks-input" id="taming-${name}" name="${name}">${Object.entries(options).map(([value, label]) => `<option value="${esc(value)}"${value === chosen ? " selected" : ""}>${esc(label)}</option>`).join("")}</select>`);

/**
 * The board: the lesson and what its time rests on. Saving begins it whatever stands in the way.
 * @param {Creature} actor
 * @param {Tables} tables
 * @returns {Promise<Answer | null>} null when the board was closed or saved
 */
function askLesson(actor, tables) {
  const { lesson, months, bars } = planOf(actor, tables, null);
  return askBoard({
    title: loc("title", { name: actor.name }),
    content: [
      ...bars.map((bar) => `<p class="hint">${esc(loc(`bar.${bar}`))}</p>`),
      choice("goal", goalLabels(tables), lesson.goal),
      choice("bond", Object.fromEntries(BONDS.map((bond) => [bond, loc(`bond.${bond}`)])), lesson.bond),
      tick("alone", lesson.alone, loc("field.aloneHint")),
      tick("charmed", lesson.charmed, loc("field.charmedHint")),
      figure("months", months === null ? "" : String(months), loc("field.monthsHint")),
    ].join(""),
    once: { icon: "fa-solid fa-comment", label: loc("once") },
    read: (valueOf) => ({
      goal: /** @type {string|null} */ (valueOf("goal")) ?? "",
      bond: BONDS.find((bond) => bond === valueOf("bond")) ?? "plain",
      alone: valueOf("alone") === "1",
      charmed: valueOf("charmed") === "1",
      months: numOrNull(valueOf("months")),
    }),
    save: (answer) => begin(actor, planOf(actor, tables, answer), tables, true),
  });
}

/** The board of a lesson under way: finish it now, or give it up. */
async function askEnd(/** @type {Creature} */ actor, /** @type {Course} */ course, /** @type {Tables} */ tables) {
  const goal = /** @type {Record<string, string>} */ (goalLabels(tables))[course.goal] ?? course.goal;
  await askBoard({
    title: loc("title", { name: actor.name }),
    content: `<p class="hint">${esc(loc("standing", { goal, date: course.until === null ? loc("noDate") : dateLabel(course.until) }))}</p>${tick("stop", false, loc("field.stopHint"))}`,
    once: { icon: "fa-solid fa-xmark", label: loc("leave") },
    read: (valueOf) => ({ stop: valueOf("stop") === "1" }),
    save: async ({ stop }) => {
      if (stop) await write(actor, { course: null });
      else await finish(actor, course, tables);
    },
  });
}

/** The tables, a warning where the book is not imported. */
function tablesInHand() {
  const tables = trainingTables();
  if (!tables) notifyGuidance("warn", loc("notImported"));
  return tables;
}

/**
 * The press of the lessons.
 * @param {unknown} creature
 * @param {unknown} event
 * @returns {Promise<void>}
 */
async function pressLesson(creature, event) {
  const actor = /** @type {Creature} */ (creature);
  const tables = tablesInHand();
  if (!tables) return;
  const { course } = trainingRecord(actor);
  if (course) {
    if (asksBoard(event)) await askEnd(actor, course, tables);
    else if (course.until === null || now() < course.until) notifyGuidance("warn", loc("notDone", { date: course.until === null ? loc("noDate") : dateLabel(course.until) }));
    else await finish(actor, course, tables);
    return;
  }
  await soundOut(actor, tables);
  if (asksBoard(event)) {
    const answer = await askLesson(actor, tables);
    if (answer) await begin(actor, planOf(actor, tables, answer), tables, false);
    return;
  }
  const plan = planOf(actor, tables, null);
  if (plan.bars.length > 0) {
    notifyGuidance("warn", `${plan.bars.map((bar) => loc(`bar.${bar}`)).join(" ")} ${loc("boardBegins")}`);
    return;
  }
  await begin(actor, plan, tables, true);
}

/** Whether a handler knows how to manage a creature in a role: a trainer of its kind, a friend to beasts, or a rider for a mount. */
function able(/** @type {Creature} */ actor, /** @type {Actor.Stored} */ person, /** @type {string} */ role, /** @type {Tables} */ { rules }) {
  const kind = kindAs(actor, trainingRecord(actor));
  const trained = abilityRank(person, "Animal Training") >= (rankFor(kind, rules) ?? Number.POSITIVE_INFINITY);
  return { trained: trained || beastFriend(person), rides: RIDDEN.includes(role) && abilityRank(person, "Riding") > 0 };
}

/** How many tame creatures of a role a person has in hand already. */
const inHand = (/** @type {Creature} */ actor, /** @type {Actor.Stored} */ person, /** @type {string} */ role) => game.actors.filter((/** @type {Actor.Stored} */ one) => {
  const other = /** @type {Creature} */ (/** @type {unknown} */ (one));
  return one.id !== actor.id && trainingRecord(other).handler === person.uuid && roleOf(other) === role;
}).length;

/**
 * What a handler who knows such creatures adds to the throw: the throw's own page, or by the errata the trainer's page.
 * @param {Tables} tables
 * @returns {{value: number, errata?: import("../lib/errata.mjs").Erratum}}
 */
function knowing({ rules }) {
  const written = rules.meetBonus ?? 0;
  const { approachBonus } = rules;
  if (!errataOn() || approachBonus === undefined || approachBonus === written) return { value: written };
  return { value: approachBonus, errata: { id: "mm-p357-tame-approach", says: loc("byRule", { bonus: signed(written) }) } };
}

/** @typedef {{more: number, trained: number|null}} Meeting `trained` is the bonus typed for knowing such creatures, null for the book's. */

/** The throw of a handler who takes a tame creature in hand, and what the handler can control. */
async function meet(/** @type {Creature} */ actor, /** @type {Actor.Stored} */ person, /** @type {Meeting} */ said, /** @type {Tables} */ tables, /** @type {boolean} */ keep) {
  const { rules, roles } = tables;
  const role = roleOf(actor);
  const { trained, rides } = able(actor, person, role, tables);
  const known = said.trained === null ? knowing(tables) : { value: said.trained };
  /** @type {{name: string, value: number, errata?: import("../lib/errata.mjs").Erratum}[]} */
  const parts = [
    { name: loc("part.cha"), value: abilityMod(person, "cha") },
    ...(trained || said.trained !== null ? [{ name: loc("part.trained"), ...known }] : []),
    { name: loc("part.more"), value: said.more },
  ].filter(({ value }) => value !== 0);
  const roll = await new Roll(["2d6", ...parts.map(({ value }) => String(value))].join(" + ")).evaluate();
  const target = rules.meetTarget ?? Number.POSITIVE_INFINITY;
  const takes = roll.total >= target;
  if (takes && keep) await write(actor, { handler: person.uuid });
  const most = controlled(roles, role, trained || rides, rules);
  const { bond } = bondOf(actor, person, trainingRecord(actor), tables);
  await post(actor, loc(takes ? "taken" : "shies", { name: person.name }), [
    loc("needs", { target: String(target) }),
    most === null ? "" : loc("controls", { most: String(most), held: String(inHand(actor, person, role)) }),
    bond === "estranged" ? loc("strangers", { n: String(rules.estrangedSpirit ?? 0) }) : "",
    bond === "estranged" && RIDDEN.includes(role) ? loc("noRider") : "",
    keep ? "" : loc("unsaved"),
  ], { rows: [...parts.map(({ value, ...part }) => ({ ...part, detail: "", total: signed(value) })), { name: loc("part.total"), detail: "", total: String(roll.total) }], rolls: [roll] });
}

/**
 * The press of a handler who meets a tame creature off the leash.
 * @param {unknown} creature
 * @param {unknown} event
 * @returns {Promise<void>}
 */
async function pressHandler(creature, event) {
  const actor = /** @type {Creature} */ (creature);
  const tables = tablesInHand();
  if (!tables) return;
  const record = trainingRecord(actor);
  const person = personOf(record.trainer) ?? game.user.character ?? null;
  if (!person || (!record.tame && !asksBoard(event))) {
    notifyGuidance("warn", loc(person ? "bar.wild" : "bar.noTrainer"));
    return;
  }
  if (!asksBoard(event)) {
    await meet(actor, person, { more: 0, trained: null }, tables, true);
    return;
  }
  const { value, errata } = able(actor, person, roleOf(actor), tables).trained ? knowing(tables) : { value: 0 };
  const answer = /** @type {Meeting | null} */ (await askBoard({
    title: loc("meetTitle", { name: actor.name }),
    content: [figure("trained", signed(value), loc("field.trainedHint"), errata ? errataMark(errata) : ""), figure("more", "0", loc("field.moreHint"))].join(""),
    read: (valueOf) => ({ more: numOrNull(valueOf("more")) ?? 0, trained: numOrNull(valueOf("trained")) }),
    save: (said) => meet(actor, person, said, tables, true),
  }));
  if (answer) await meet(actor, person, answer, tables, false);
}

/** The presses behind their tables' load. */
export const pressTraining = set.command(pressLesson);
export const pressMeeting = set.command(pressHandler);

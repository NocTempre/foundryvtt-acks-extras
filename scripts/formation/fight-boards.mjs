// @ts-check
/* global foundry */
/**
 * What a fight's window asks before it writes: the figures of its one roll, the
 * result of a fight played out, and how a platoon stands. Beside them, the
 * changes that keep those met and the platoons they stand in counting the same.
 */
import { signed } from "../lib/frame-model.mjs";
import { fieldHtml } from "../lib/roll-dialog.mjs";
import { artOf, loadArt } from "../lib/scene-art.mjs";
import { askBoard } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { SKIRMISH_PREFIX } from "./constants.mjs";
import { FIGHT_PREFIX, diceOf, fightNow, writeFight } from "./fight.mjs";
import { tablesNow } from "./foray.mjs";
import { LOST } from "./foray-logic.mjs";
import { platoonOf, personOf, skirmishTables } from "./skirmish.mjs";
import { onGround, reform } from "./skirmish-ground.mjs";
import { FORMATIONS, SIZES, STEADFAST, apportion } from "./skirmish-logic.mjs";
import { FRESH } from "./unit-source.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight.mjs").FightSystem} FightSystem */
/** @typedef {import("./fight.mjs").Change} Change */
/** @typedef {import("./fight.mjs").Said} Said */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */

const loc = makeLoc(FIGHT_PREFIX);
const say = makeLoc(SKIRMISH_PREFIX);

/** The share of the treasure that is all of it, in percent. */
const WHOLE = 100;

const orBlank = (/** @type {string | null} */ said) => numOrNull((said ?? "").replace("−", "-"));
const outcomesFor = (/** @type {string} */ none) => [{ value: "", label: none }, ...tablesNow().outcomes.map(({ id, name }) => ({ value: id, label: name }))];

/* ------------------------- the one roll ------------------------- */

/**
 * The board of the roll: its dice and what is added, and what is to come of it where a hand says.
 * @param {FightItem} item
 * @returns {Promise<Said | null>} null when nothing is to be rolled
 */
export function askRoll(item) {
  const { modifier } = fightNow(item);
  const rolled = loc("board.rolled");
  return askBoard({
    title: loc("board.title", { name: item.name }),
    content: `<p class="hint">${esc(loc("board.hint", { dice: diceOf(item) }))}</p>${[
      fieldHtml({ name: "modifier", label: loc("modifier"), kind: "text", value: modifier === null ? "" : signed(modifier) }),
      fieldHtml({ name: "outcome", label: loc("result"), kind: "select", value: "", options: outcomesFor(rolled) }),
      fieldHtml({ name: "wounds", label: loc("wounds"), kind: "number", value: "", hint: loc("board.blank") }),
      fieldHtml({ name: "share", label: loc("board.share"), kind: "number", value: "", hint: loc("board.blank") }),
    ].join("")}`,
    read: (said) => ({ modifier: orBlank(said("modifier")), outcome: said("outcome") ?? "", wounds: orBlank(said("wounds")), share: orBlank(said("share")) }),
    save: (/** @type {Said} */ { modifier: kept }) => writeFight(item, { hand: { modifier: kept ?? null } }),
  });
}

/**
 * The result a fight played out most likely had: with anybody of ours on their feet the one that wins what it would in play (JJ 281, 283), else the one where all fell.
 * @param {FightItem} item
 * @param {{felled: Record<string, number>, hurt: string[]} | null} losses
 * @returns {string}
 */
function likely(item, losses) {
  const { outcomes } = tablesNow();
  const { units, heroes } = fightNow(item);
  const stands = !losses || heroes.length > losses.hurt.length || units.some(({ id, men }) => (men ?? 1) > (losses.felled[id] ?? 0));
  const found = stands ? outcomes.find(({ id, share }) => id !== LOST && share === WHOLE) : outcomes.find(({ id }) => id === LOST);
  return found?.id ?? outcomes.at(-1)?.id ?? "";
}

/**
 * The board of a result decided another way: with the table imported, one of its results; without it, what it did. A skirmish hands it who fell on the map, each of them a field.
 * @param {FightItem} item
 * @param {{felled: Record<string, number>, hurt: string[]} | null} [losses]
 * @returns {Promise<Said | null>}
 */
export function askResult(item, losses = null) {
  const { result, units } = item.system;
  const { outcomes } = tablesNow();
  const own = outcomes.length === 0;
  const tick = (/** @type {string} */ name) => fieldHtml({ name, label: loc(`board.${name}`), kind: "checkbox", value: false });
  const fields = own
    ? [fieldHtml({ name: "name", label: loc("result"), kind: "text", value: result.name }), tick("lost"), tick("recovers")]
    : [fieldHtml({ name: "outcome", label: loc("result"), kind: "select", value: result.outcome || likely(item, losses), options: outcomesFor("—").slice(1) })];
  const led = losses ? units.filter(({ id }) => id in losses.felled) : [];
  const fallen = losses
    ? [
        ...led.map(({ id, name, men }) => fieldHtml({ name: `felled-${id}`, label: say("finishFell", { name }), kind: "number", value: String(losses.felled[id] ?? 0), hint: say("finishOf", { men: String(men ?? 0) }) })),
        ...losses.hurt.map((uuid, at) => fieldHtml({ name: `hurt-${at}`, label: say("finishDown", { name: personOf(uuid)?.name ?? "" }), kind: "checkbox", value: true })),
      ]
    : [fieldHtml({ name: "wounds", label: loc("wounds"), kind: "number", value: own ? "0" : "", hint: own ? "" : loc("board.blank") })];
  return askBoard({
    title: losses ? say("finishTitle", { name: item.name }) : loc("board.byHandTitle", { name: item.name }),
    content: `<p class="hint">${esc(losses ? say("finishHint") : loc("board.byHandHint"))}</p>${[
      ...fields, ...fallen,
      fieldHtml({ name: "share", label: loc("board.share"), kind: "number", value: "", hint: own ? loc("board.whole") : loc("board.blank") }),
    ].join("")}`,
    read: (said) => ({
      byHand: true, outcome: said("outcome") ?? "", name: (said("name") ?? "").trim() || loc("byHand"), lost: said("lost") === "1", recovers: said("recovers") === "1", share: orBlank(said("share")),
      wounds: losses ? losses.hurt.length : orBlank(said("wounds")) ?? (own ? 0 : null),
      ...(losses ? { felled: Object.fromEntries(led.map(({ id }) => [id, orBlank(said(`felled-${id}`)) ?? 0])), hurt: losses.hurt.filter((_uuid, at) => said(`hurt-${at}`) === "1") } : {}),
    }),
    once: { icon: "fa-solid fa-check", label: loc("board.set") },
    cancel: true,
  });
}

/* ------------------------- how a platoon stands ------------------------- */

/** The article's drawings of the formations, where the Judge's own copy was read. */
const DRAWN = Object.freeze(["formation-foot", "formation-mounted"]);
/** The states a platoon keeps until its next order, or to the end. */
const HELD_STATES = ["disordered", STEADFAST];

/**
 * Ask how a platoon stands, how large its bodies are and what state it is in, and draw it so.
 * @param {FightItem} item
 * @param {string} id
 */
export async function askFormation(item, id) {
  const unit = platoonOf(item.system, id)?.unit;
  if (!unit) return;
  await loadArt();
  const choices = (/** @type {readonly string[]} */ ids, /** @type {string} */ key) => ids.map((value) => ({ value, label: say(`${key}.${value}`) }));
  const pictures = DRAWN.flatMap((kind) => artOf(kind) || []).map((src) => `<img src="${esc(src)}" alt="">`).join("");
  // What an attack or a morale throw left the platoon in, once it stands on a map, is the Judge's to set too.
  const marks = onGround(unit) ? HELD_STATES : [];
  const said = /** @type {{formation: string, size: string, states: string[]} | null} */ (await askBoard({
    title: say("formationTitle", { name: unit.name }),
    content: `${pictures ? `<div class="acks-extras-fight__formations">${pictures}</div>` : ""}${[
      fieldHtml({ name: "formation", label: say("formationHead"), kind: "select", value: unit.formation, options: choices(FORMATIONS, "formation"), hint: "SKS p. 4, SKS p. 5" }),
      fieldHtml({ name: "size", label: say("sizeHead"), kind: "select", value: unit.size, options: choices(SIZES, "size"), hint: "SKS p. 4" }),
      ...marks.map((state) => fieldHtml({ name: state, label: say(state), kind: "checkbox", value: unit.states.includes(state) })),
    ].join("")}`,
    read: (value) => ({ formation: value("formation") ?? unit.formation, size: value("size") ?? unit.size, states: [...unit.states.filter((state) => !marks.includes(state)), ...marks.filter((state) => value(state) === "1")] }),
    once: { icon: "fa-solid fa-check", label: say("formationSet") },
    cancel: true,
  }));
  if (said) await reform(item, id, said);
}

/* ------------------------- those met and their platoons ------------------------- */

const made = (/** @type {Platoon} */ like) => ({ ...like, ...foundry.utils.deepClone(FRESH), id: foundry.utils.randomID(), foeId: like.foeId, size: like.size, formation: like.formation, speed: like.speed });

/**
 * Another number of one creature met: its platoons fill up to it, or thin out.
 * @param {FightSystem} now
 * @param {string} foeId
 * @param {number} count
 * @returns {Platoon[]} every platoon of the other side
 */
export function bandsAt({ bands }, foeId, count) {
  const own = apportion(bands.filter((unit) => unit.foeId === foeId), count, { sizes: skirmishTables().sizes, made });
  const first = bands.findIndex((unit) => unit.foeId === foeId);
  return first === -1 ? bands : [...bands.slice(0, first), ...own, ...bands.slice(first).filter((unit) => unit.foeId !== foeId)];
}

/**
 * The rows of those met once their platoons were changed by hand: each counts what its platoons hold, and one with none left goes.
 * @param {FightSystem} now
 * @param {Platoon[]} bands as changed
 * @returns {Change}
 */
export function metBy({ foes, bands: before }, bands) {
  const held = (/** @type {Platoon[]} */ list, /** @type {string} */ id) => list.filter(({ foeId }) => foeId === id);
  return {
    bands,
    foes: foes.filter(({ id }) => held(before, id).length === 0 || held(bands, id).length > 0)
      .map((foe) => (held(before, foe.id).length === 0 ? foe : { ...foe, count: held(bands, foe.id).reduce((sum, { men }) => sum + (men ?? 0), 0) })),
  };
}

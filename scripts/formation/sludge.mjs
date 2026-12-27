// @ts-check
/* global Actor, ChatMessage, Hooks, game */
/**
 * What the sludge does to a party (AX3 p. 64): the fumes' save each turn spent
 * in it, the sickness a fall may bring, and that sickness day by day. What a
 * person carries of it is a flag on them, and what it does to them is an
 * effect, which its removal ends. With the automation off nothing here moves by
 * itself but a sick person's calendar; every act stays in the window.
 */
import { MODULE_ID } from "./constants.mjs";
import { creatureKinds } from "../lib/actor-read.mjs";
import { automated, automationOn, unswitched } from "../lib/automations.mjs";
import { FLAG_ROLL_MODS } from "../lib/constants.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { registerRollModSource } from "../lib/roll-mods.mjs";
import { askThrows, editedSave, saveRow } from "../lib/throw-dialog.mjs";
import { lengthSeconds, rolledCount } from "../lib/timed-condition.mjs";
import { isPrimaryGM, makeLoc } from "../lib/util.mjs";
import { secondsPerDay } from "../lib/world-time.mjs";
import { WOUND_FLAG } from "../character-sheet/constants.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { getFormationForActor, getPartyToken } from "./formation-model.mjs";
import { bodiesOf, isParty } from "./party-record.mjs";
import { CLEAN, aired, breathed, owedBy, saveBonus, sickAt, threw } from "./sludge-logic.mjs";
import { SLUDGE_PREFIX, registerSludgePlace, sludgeCite, sludgeFigures, sludgeLoaded, sludgeOf, sludgeRollEntries, sludgeUnder } from "./sludge-place.mjs";

/** @typedef {import("./sludge-logic.mjs").SludgeState} SludgeState */
/** @typedef {import("./sludge-logic.mjs").SludgeSave} SludgeSave */
/** @typedef {import("./sludge-logic.mjs").Figures} Figures */
/** @typedef {import("../lib/throw-dialog.mjs").Saver} Saver */
/** @typedef {import("../lib/roll-card.mjs").RollCardRow} RollCardRow */
/** @typedef {{actor: Actor.Stored, kind: SludgeSave}} Owed */
/** @typedef {"air" | "sick"} Mark */

const loc = makeLoc(SLUDGE_PREFIX);
const FLAG = "sludge";
/** The flag that marks an effect as the sludge's, and which of its two it is. */
const EFFECT_FLAG = "sludgeEffect";
/** The save every one of them is, as the sheet keys it. */
const SAVE = "death";
const PRONE = "prone";
const UNBREATHING = Object.freeze(["undead", "construct"]);
const ICONS = Object.freeze({ air: "icons/svg/poison.svg", sick: "icons/svg/pill.svg", scar: "icons/svg/blood.svg" });

/** @type {Set<(formationId: string, tab: string) => void>} what opens the window, so this file draws nothing */
const openers = new Set();

/** @param {(formationId: string, tab: string) => void} open */
export function onSludgeCalls(open) {
  openers.add(open);
}

/**
 * Show the Judge who owes a save.
 * @param {string | undefined} formationId
 * @param {string} tab
 */
function call(formationId, tab) {
  if (formationId !== undefined) for (const open of openers) open(formationId, tab);
}

/**
 * What somebody carries of the sludge.
 * @param {Actor.Stored} actor
 * @returns {SludgeState}
 */
export function sludgeState(actor) {
  const held = /** @type {Partial<SludgeState> | undefined} */ (actor.getFlag(MODULE_ID, FLAG));
  return { ...CLEAN, ...held, owes: { ...CLEAN.owes, ...held?.owes } };
}

/**
 * @param {Actor.Stored} actor
 * @param {SludgeState} state
 */
async function keep(actor, state) {
  await actor.setFlag(MODULE_ID, FLAG, state);
}

/**
 * The effect of one kind the sludge left on somebody.
 * @param {Actor.Stored} actor
 * @param {Mark} mark
 */
export const sludgeEffect = (actor, mark) => actor.effects.find((effect) => effect.getFlag(MODULE_ID, EFFECT_FLAG) === mark) ?? null;

/**
 * Those of a party the sludge can reach: whoever breathes.
 * @param {unknown} formation
 * @returns {Actor.Stored[]}
 */
export const breathers = (formation) => bodiesOf(formation).map(({ actor }) => /** @type {Actor.Stored} */ (/** @type {unknown} */ (actor)))
  .filter((actor) => (actor.type === "character" || actor.type === "monster") && UNBREATHING.every((kind) => !creatureKinds(actor).has(kind)));

/**
 * Whether somebody cannot sicken (RR p. 110).
 * @param {Actor.Stored} actor
 */
const isImmune = (actor) => holdsAbility(actor, "kw:divineHealth", /^divine health$/iu);

/** @param {number | null} value */
const has = (value) => value !== null && value !== 0;

/**
 * An effect of the sludge's.
 * @param {Mark} mark
 * @param {{on: string, value: number | null}[]} parts
 * @param {object} [rest]
 */
function effectData(mark, parts, rest = {}) {
  const label = loc(`effect.${mark}`);
  const held = parts.filter(({ value }) => has(value)).map(({ on, value }) => ({ on, key: `sludge:${on}`, value }));
  return { name: label, img: ICONS[mark], description: `<p>${sludgeCite()}</p>`, flags: { [MODULE_ID]: { [EFFECT_FLAG]: mark, [FLAG_ROLL_MODS]: { id: "sludge", label, cite: sludgeCite(), sourceAlignment: null, parts: held } } }, ...rest };
}

/**
 * @param {Actor.Stored} actor
 * @param {object} data
 */
async function addEffect(actor, data) {
  await actor.createEmbeddedDocuments("ActiveEffect", [/** @type {ActiveEffect.CreateData} */ (data)]);
}

/**
 * The fumes got to somebody.
 * @param {Actor.Stored} actor
 * @param {Figures} figures
 */
async function weaken(actor, { attack, damage }) {
  if (!sludgeEffect(actor, "air")) await addEffect(actor, effectData("air", [{ on: "attack", value: attack }, { on: "damage", value: damage }]));
}

/**
 * Somebody's head clears.
 * @param {Actor.Stored} actor
 */
export async function clearHead(actor) {
  await sludgeEffect(actor, "air")?.delete();
}

/**
 * Somebody takes the sickness, which shows after its onset. One who has it already takes no second.
 * @param {Actor.Stored} actor
 * @param {Figures} figures
 * @param {{eaten?: boolean, hours?: number | null}} [how] `hours` in place of the onset's dice
 * @returns {Promise<boolean>} false where neither says when it shows
 */
export async function sicken(actor, { onset }, { eaten = false, hours = null } = {}) {
  const state = sludgeState(actor);
  if (state.sickness) return true;
  const wait = hours ?? (await rolledCount(onset));
  const seconds = wait === null ? null : lengthSeconds(wait, "hour");
  if (seconds === null) return false;
  const showsAt = game.time.worldTime + seconds;
  await keep(actor, { ...state, sickness: { showsAt, nextAt: showsAt + secondsPerDay(), shown: false, eaten } });
  return true;
}

/**
 * The scabs show.
 * @param {Actor.Stored} actor
 * @param {Figures} figures
 */
async function show(actor, { reaction, surprise, initiative }) {
  if (sludgeEffect(actor, "sick")) return;
  const changes = [{ key: "system.surprise.avoidsurprise", value: surprise }, { key: "system.initiative.mod", value: initiative }].filter(({ value }) => has(value)).map(({ key, value }) => ({ key, type: "add", value: String(value) }));
  await addEffect(actor, effectData("sick", [{ on: "reaction", value: reaction }], { statuses: ["diseased"], system: { changes } }));
}

/**
 * Bring somebody's sickness to the time it is: it shows, and each day since owes its save. `owing` false lets the days pass without one.
 * @param {Actor.Stored} actor
 * @param {{owing: boolean, now?: number}} how
 * @returns {Promise<boolean>} whether anything is newly owed or shown
 */
export async function settleSickness(actor, { owing, now = game.time.worldTime }) {
  const state = sludgeState(actor);
  if (!state.sickness) return false;
  const { sickness, due } = sickAt(state.sickness, now, secondsPerDay());
  const appears = sickness.shown && !state.sickness.shown;
  if (!appears && due === 0) return false;
  if (!owing) {
    if (due > 0) await keep(actor, { ...state, sickness: { ...sickness, shown: state.sickness.shown } });
    return false;
  }
  await keep(actor, { ...state, sickness, owes: { ...state.owes, day: state.owes.day + due } });
  if (appears) await show(actor, sludgeFigures(sludgeOf(actor)));
  return true;
}

/**
 * End somebody's sickness, and what it did to them.
 * @param {Actor.Stored} actor
 */
export async function cure(actor) {
  const state = sludgeState(actor);
  await keep(actor, { ...state, sickness: null, owes: { ...state.owes, fall: 0, day: 0 } });
  await sludgeEffect(actor, "sick")?.delete();
}

/**
 * Set or take away the cloth over somebody's mouth.
 * @param {Actor.Stored} actor
 */
export async function toggleCloth(actor) {
  const state = sludgeState(actor);
  await keep(actor, { ...state, cloth: !state.cloth });
}

/**
 * Somebody owes a save.
 * @param {Actor.Stored} actor
 * @param {SludgeSave} kind
 */
export async function owe(actor, kind) {
  const state = sludgeState(actor);
  await keep(actor, { ...state, owes: { ...state.owes, [kind]: state.owes[kind] + 1 } });
}

/**
 * A party's turn in the sludge, or out of it.
 * @param {import("./party-record.mjs").PartyRecord | {id: string}} formation
 * @param {{resting?: boolean, byHand?: boolean}} [how] `byHand` counts it as one in the sludge wherever the party stands
 */
export async function passTurn(formation, { resting = false, byHand = false } = {}) {
  const place = sludgeUnder(getPartyToken(formation));
  const figures = sludgeFigures(place);
  let owing = false;
  for (const actor of breathers(formation)) {
    const state = sludgeState(actor);
    if (place || byHand) {
      const next = breathed(state, figures, sludgeEffect(actor, "air") !== null);
      await keep(actor, next);
      owing ||= next.owes.air > 0;
    } else if (state.turns > 0 || sludgeEffect(actor, "air")) {
      const { state: next, cleared } = aired(state, figures, resting);
      await keep(actor, next);
      if (cleared) await clearHead(actor);
    }
  }
  if (owing) call(formation.id, "air");
}

/**
 * The turn hook's half: nothing happens with the automation off.
 * @param {unknown} formation
 * @param {unknown} resting
 */
export async function sludgeTurn(formation, resting) {
  if (isParty(formation) && automationOn("automateSludge")) await passTurn(formation, { resting: resting === true });
}

/**
 * How a save of the sludge's is thrown.
 * @param {Owed} owed
 */
function saveOptions({ actor, kind }) {
  const value = saveBonus(kind, sludgeState(actor), sludgeFigures(sludgeOf(actor)));
  return { magical: false, parts: value === null || kind === "day" ? [] : [{ key: `sludge:${kind}`, label: loc(`bonus.${kind}`), value }] };
}

/** @param {Owed} owed */
const keyOf = ({ actor, kind }) => `${actor.id}:${kind}`;
/** @param {Actor.Stored} actor */
const saverOf = (actor) => /** @type {Saver} */ (/** @type {unknown} */ (actor));

/**
 * What a failed save does.
 * @param {Owed} owed
 */
async function fail({ actor, kind }) {
  const figures = sludgeFigures(sludgeOf(actor));
  if (kind === "air") await weaken(actor, figures);
  else if (kind === "fall") await sicken(actor, figures);
  else await addEffect(actor, { name: loc("effect.scar"), img: ICONS.scar, description: `<p>${sludgeCite()}</p>`, flags: { [MODULE_ID]: { [WOUND_FLAG]: { tier: "minor", cite: sludgeCite() } } } });
}

/**
 * Throw one save and do what it comes to.
 * @param {Owed} owed
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit | null} edit
 * @returns {Promise<{row: RollCardRow, roll: Roll} | null>}
 */
async function throwOne(owed, edit) {
  const { actor, kind } = owed;
  const { roll, total, target, success, source, changed } = await editedSave(saverOf(actor), SAVE, saveOptions(owed), edit);
  if (!roll || total === null || target === null) return null;
  const saved = success === true;
  await keep(actor, threw(sludgeState(actor), kind, { rolled: total, target, saved }));
  if (!saved) await fail(owed);
  return { roll: /** @type {Roll} */ (roll), row: { name: actor.name, total, target, detail: source, trace: traceLine(roll), changed, outcome: loc(`${kind}.${saved ? "saved" : "failed"}`), emphasis: saved ? "success" : "failure" } };
}

/**
 * Throw saves the sludge calls for, one card for each kind. The fumes' is
 * everyone's to see; whether somebody sickens is the Judges' to know.
 * @param {Owed[]} owed
 * @param {Event} event a right click opens the board first
 */
export async function throwSaves(owed, event) {
  const rows = owed.flatMap((one) => saveRow(keyOf(one), one.actor.name, saverOf(one.actor), SAVE, saveOptions(one)) ?? []);
  const edits = await askThrows({ title: loc("saves"), rows, event });
  if (!edits) return;
  for (const kind of /** @type {const} */ (["air", "fall", "day"])) {
    /** @type {{row: RollCardRow, roll: Roll}[]} */
    const thrown = [];
    for (const one of owed) {
      const made = one.kind === kind ? await throwOne(one, edits[keyOf(one)] ?? null) : null;
      if (made) thrown.push(made);
    }
    if (thrown.length === 0) continue;
    const card = { content: renderRollCard({ title: loc(`${kind}.title`), sections: [{ rows: thrown.map(({ row }) => row) }], lines: [sludgeCite()].filter(Boolean) }), rolls: thrown.map(({ roll }) => roll) };
    await (kind === "air" ? postInChatMode({ speaker: ChatMessage.getSpeaker(), ...card }) : postToJudges({ ...card, blind: true }));
  }
}

/**
 * Every save a party owes.
 * @param {unknown} formation
 * @returns {Owed[]}
 */
export const owedIn = (formation) => breathers(formation).flatMap((actor) => owedBy(sludgeState(actor)).map((kind) => ({ actor, kind })));

/**
 * Run one of the hooks' writes, a failure logged and never thrown.
 * @param {Promise<void>} work
 */
function logged(work) {
  work.catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the sludge could not be worked`, error);
  });
}

/**
 * The party somebody marches in, by id.
 * @param {Actor.Stored} actor
 */
function partyIdOf(actor) {
  /** @type {unknown} */
  const formation = getFormationForActor(actor.id);
  return isParty(formation) ? formation.id : undefined;
}

/**
 * Somebody fell: in the sludge they owe its save.
 * @param {ActiveEffect.Implementation} effect
 */
async function onProne(effect) {
  const actor = /** @type {Actor.Stored | null} */ (effect.parent instanceof Actor ? effect.parent : null);
  if (!actor || !effect.statuses.has(PRONE) || !sludgeOf(actor)) return;
  if (isImmune(actor) || sludgeState(actor).sickness || UNBREATHING.some((kind) => creatureKinds(actor).has(kind))) return;
  await owe(actor, "fall");
  call(partyIdOf(actor), "sick");
}

/** The clock moved: every sickness moves with it. */
async function onTime() {
  const owing = automationOn("automateSludge");
  await sludgeLoaded();
  for (const actor of game.actors) if (actor.getFlag(MODULE_ID, FLAG) && await settleSickness(actor, { owing })) call(partyIdOf(actor), "sick");
}

/**
 * A cure took the effect off: the sickness is over.
 * @param {ActiveEffect.Implementation} effect
 */
async function onGone(effect) {
  const actor = effect.getFlag(MODULE_ID, EFFECT_FLAG) === "sick" && effect.parent instanceof Actor ? /** @type {Actor.Stored} */ (effect.parent) : null;
  if (actor && sludgeState(actor).sickness) await cure(actor);
}

/** Register the place, the throws it hinders and the hooks. Once, at `init`. */
export function registerSludge() {
  registerSludgePlace();
  registerRollModSource(sludgeRollEntries);
  Hooks.on("createActiveEffect", automated("automateSludge", (effect) => {
    if (isPrimaryGM()) logged(onProne(effect));
  }));
  Hooks.on("deleteActiveEffect", unswitched((effect) => {
    if (isPrimaryGM()) logged(onGone(effect));
  }));
  // Off, the days still pass, so none of them lands at once when it is switched on.
  Hooks.on("updateWorldTime", unswitched(() => {
    if (isPrimaryGM()) logged(onTime());
  }));
}

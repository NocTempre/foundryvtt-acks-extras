/* global game, foundry, Roll */
/**
 * The sea's throws on the table: the navigation and hazard throws, the override
 * board a right click opens on each, and the sinking clock. Every figure comes
 * from `navigation.mjs`'s registry reads; a missing table renders as its stated
 * reason and nothing is rolled, so the Judge is asked to import or to roll from
 * the book, never handed a guess.
 *
 * The waters and the hazard are the vessel's own, set on its Travel tab. The arts
 * and the helm are read from the people aboard: an occupant with the Pathfinding
 * power or the Navigation proficiency lights the navigation bonus, and a captain
 * whose Seafaring reaches the imported master-mariner rank (RR ch. 3, RR ch. 7)
 * reads the hazard water better. No imported rank leaves the box unticked. The
 * board can set each otherwise, once or for good.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc, fractionLabel } from "../lib/util.mjs";
import { postToJudges, postSecretThrow } from "../lib/roll-audience.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { rollThrow, autoVerdict, naturalDecidedLine } from "../lib/throws.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { askBoard, asksBoard, editedThrow, fieldAnswer, keepEntry, readEdit, savedChange, savedEntry } from "../lib/throw-dialog.mjs";
import { occupantsOf } from "./occupants.mjs";
import { isMasterMariner } from "./vehicle-speed.mjs";
import { WATERS, HAZARD_KINDS, navigationThrow, hazardThrow, hazardSpec, reducedSpeed } from "./navigation.mjs";
import { sinkFormula, isSinking, hullValue } from "./vessel-damage.mjs";

const loc = makeLoc("ACKS-VEHICLES");

/** The flag holding a sinking vessel's countdown. */
export const SINKING_FLAG = "sinking";

/** Whether anyone aboard carries the named art. */
function aboardHas(vehicleActor, name, token) {
  return occupantsOf(vehicleActor).some((o) => {
    const actor = o.actor ?? game.actors?.get(o.id);
    return actor && abilityRank(actor, name, token) > 0;
  });
}

/**
 * The best Seafaring rank among the crew, for the master-mariner read.
 * @returns {number}
 */
export function bestSeafaring(vehicleActor) {
  let best = Number(vehicleActor?.system?.seafaringRank) || 0;
  for (const o of occupantsOf(vehicleActor)) {
    const actor = o.actor ?? game.actors?.get(o.id);
    if (actor) best = Math.max(best, abilityRank(actor, "Seafaring", "kw:seafaring"));
  }
  return best;
}

const partsList = (parts) =>
  parts
    .filter((p) => p.key !== "tablesMissing")
    .map((p) => {
      // A part that read its share from the book names it; the plain label otherwise.
      const label = p.share != null ? loc(`reason.${p.key}At`, { speed: fractionLabel(p.share) }) : loc(`reason.${p.key}`);
      return p.missing ? `<li class="hint">${label}</li>` : `<li>${label}: <strong>${p.value}</strong></li>`;
    })
    .join("");

/** The flag holding what the Seamanship controls of the Travel tab say: `{water, hazard}`, keys of `WATERS` and `HAZARD_KINDS`. */
export const SEA_FLAG = "seaThrow";

/** What the Seamanship controls stand at where nobody has set them. */
const SEA_DEFAULTS = Object.freeze({ water: "openSea", hazard: "kelpForest" });

/** @typedef {{isOwner: boolean, getFlag: (scope: string, key: string) => unknown, setFlag: (scope: string, key: string, value: unknown) => Promise<unknown>}} Vessel A vehicle's actor, as its throws read and write it. */

/**
 * The waters and the hazard a vessel's throws are made in, as its Travel tab holds them.
 * @param {Vessel} vehicleActor
 * @returns {{water: string, hazard: string}}
 */
export function seaChoice(vehicleActor) {
  const kept = vehicleActor.getFlag(MODULE_ID, SEA_FLAG);
  const chosen = (/** @type {"water"|"hazard"} */ key, /** @type {object} */ options) => {
    /** @type {unknown} */
    const value = kept !== null && typeof kept === "object" ? Reflect.get(kept, key) : null;
    return typeof value === "string" && Object.hasOwn(options, value) ? value : SEA_DEFAULTS[key];
  };
  return { water: chosen("water", WATERS), hazard: chosen("hazard", HAZARD_KINDS) };
}

/**
 * Set the waters a vessel sails in.
 * @param {Vessel} vehicleActor
 * @param {string} water  a key of `WATERS`; any other changes nothing
 */
export async function setWaters(vehicleActor, water) {
  if (Object.hasOwn(WATERS, water)) await vehicleActor.setFlag(MODULE_ID, SEA_FLAG, { water });
}

/**
 * A sea throw as the press and its board read it: `choice` the select it is made
 * in, `ticks` the boxes with what the crew says of each, `spec` its figures for a
 * choice and a set of ticks.
 * @typedef {{id: string, title: string, choice: {key: "water"|"hazard", label: string, options: Record<string, {label: string}>}, ticks: {name: string, label: string, crew: boolean}[], spec: (said: SeaSaid) => SeaSpec}} SeaThrow
 */

/** @typedef {{choice: string, ticks: Record<string, boolean>}} SeaSaid What a sea throw is made on. */

/** @typedef {{parts: {key: string, value?: number|string, share?: number|null, missing?: boolean}[], bonus: number, target: number|null, effective: number|null}} SeaSpec */

/** @typedef {{said: SeaSaid, edit: import("../lib/throw-dialog.mjs").ThrowEdit}} SeaBoard What the board answers. */

/** @typedef {{said: SeaSaid, spec: SeaSpec, thrown: ReturnType<typeof editedThrow>, effective: number|null}} SettledThrow The throw once its saved change and its edit are applied. */

/** The id a saved change to the course-keeping throw is kept under on the vessel. */
const NAVIGATION_ID = "sea-navigation";

/**
 * A course-keeping spec with what the sky takes from it.
 * @param {SeaSpec} spec
 * @param {number} sky
 * @returns {SeaSpec}
 */
const underSky = (spec, sky) => (sky === 0 ? spec : {
  ...spec,
  bonus: spec.bonus + sky,
  effective: spec.effective === null ? null : spec.effective - sky,
  parts: [...spec.parts, { key: "sky", value: sky }],
});

/**
 * The day's course-keeping throw, its two arts read from the crew.
 * @param {Vessel} vehicleActor
 * @param {number} [sky]  the modifier the weather puts on it
 * @returns {SeaThrow}
 */
const navigationOf = (vehicleActor, sky = 0) => ({
  id: NAVIGATION_ID,
  title: loc("sea.navigationTitle"),
  choice: { key: "water", label: loc("sea.water"), options: WATERS },
  ticks: [
    { name: "pathfinding", label: loc("sea.pathfinding"), crew: aboardHas(vehicleActor, "Pathfinding", "kw:pathfinding") },
    { name: "navigation", label: loc("sea.navigationArt"), crew: aboardHas(vehicleActor, "Navigation", "kw:navigation") },
  ],
  spec: ({ choice, ticks }) => underSky(navigationThrow({ terrain: choice, ...ticks }), sky),
});

/**
 * The captain's throw at a hazard, the helm's quality read from the best Seafaring aboard.
 * @param {Vessel} vehicleActor
 * @returns {SeaThrow}
 */
function hazardOf(vehicleActor) {
  const { speedShare } = reducedSpeed();
  return {
    id: "sea-hazard",
    title: loc("sea.hazardTitle"),
    choice: { key: "hazard", label: loc("sea.hazard"), options: HAZARD_KINDS },
    ticks: [
      { name: "masterMariner", label: loc("sea.masterMariner"), crew: isMasterMariner(bestSeafaring(vehicleActor)) },
      { name: "halfSpeed", label: speedShare != null ? loc("sea.halfSpeedAt", { speed: fractionLabel(speedShare) }) : loc("sea.halfSpeed"), crew: false },
      { name: "shallowDraft", label: loc("sea.shallowDraft"), crew: false },
    ],
    spec: ({ ticks }) => hazardThrow(ticks),
  };
}

/**
 * What a sea throw is made on with no hand on it: the Travel tab's choice, and each box as saved, else as the crew has it.
 * @param {Vessel} vehicleActor
 * @param {SeaThrow} sea
 * @returns {SeaSaid}
 */
function standingSaid(vehicleActor, sea) {
  const kept = savedEntry(vehicleActor, sea.id) ?? {};
  return {
    choice: seaChoice(vehicleActor)[sea.choice.key],
    ticks: Object.fromEntries(sea.ticks.map(({ name, crew }) => [name, typeof kept[name] === "boolean" ? kept[name] : crew])),
  };
}

/**
 * Settle a sea throw. The die is read against the target less the bonus
 * (`effective`), so a changed target moves that figure and a changed bonus joins the roll.
 * @param {Vessel} vehicleActor
 * @param {SeaThrow} sea
 * @param {{said?: SeaSaid, edit?: import("../lib/throw-dialog.mjs").ThrowEdit|null}} [by]
 * @returns {SettledThrow}
 */
function settle(vehicleActor, sea, { said = standingSaid(vehicleActor, sea), edit = null } = {}) {
  const spec = sea.spec(said);
  const thrown = editedThrow({ modifier: spec.bonus, target: spec.target }, edit, savedChange(vehicleActor, sea.id));
  return { said, spec, thrown, effective: thrown.target === null ? null : thrown.target - spec.bonus };
}

/**
 * What a sea throw's figures are made of, on one line.
 * @param {SeaSpec} spec
 * @returns {string}
 */
const sourceOf = (spec) => spec.parts.map((p) => (p.missing ? loc(`reason.${p.key}`) : `${loc(`reason.${p.key}`)} ${p.value}`)).join(", ");

/**
 * The board's fields: the choice, the boxes, then the figures they come to.
 * @param {SeaThrow} sea
 * @param {SettledThrow} opened
 * @returns {string}
 */
function boardHtml(sea, { said, spec, thrown }) {
  const options = Object.entries(sea.choice.options)
    .map(([value, cfg]) => `<option value="${value}"${value === said.choice ? " selected" : ""}>${game.i18n.localize(cfg.label)}</option>`);
  const boxes = sea.ticks.map(({ name, label }) => `<label class="checkbox"><input type="checkbox" name="${name}"${said.ticks[name] ? " checked" : ""}> ${label}</label>`);
  const figure = (name, label, value) => `<label>${label} <input type="number" step="1" name="${name}" value="${value ?? ""}"${value === null ? " disabled" : ""}></label>`;
  return `<p class="hint">${game.i18n.localize("ACKS-LIB.throwDialog.hint")}</p>
    <div class="acks-extras-sea-throw-dialog">
      <label>${sea.choice.label} <select name="choice">${options.join("")}</select></label>
      ${boxes.join("")}
      ${figure("modifier", game.i18n.localize("ACKS-LIB.throwDialog.modifier"), thrown.modifier)}
      ${figure("target", game.i18n.localize("ACKS-LIB.throwDialog.target"), thrown.target)}
      <p class="hint" data-sea-source>${sourceOf(spec)}</p>
    </div>`;
}

/**
 * Keep the figures in step with the choice and the boxes: a change to either works them out again.
 * @param {Vessel} vehicleActor
 * @param {SeaThrow} sea
 * @param {HTMLElement} root the board's element
 */
function followFields(vehicleActor, sea, root) {
  const field = (name) => root.querySelector(`[name="${name}"]`);
  root.addEventListener("change", (event) => {
    if (["modifier", "target"].includes(event.target?.name)) return;
    const { spec, thrown } = settle(vehicleActor, sea, { said: saidOn(sea, (name) => fieldAnswer(field(name))) });
    for (const name of ["modifier", "target"]) {
      field(name).value = thrown[name] ?? "";
      field(name).disabled = thrown[name] === null;
    }
    root.querySelector("[data-sea-source]").textContent = sourceOf(spec);
  });
}

/**
 * What the board's fields say the throw is made on.
 * @param {SeaThrow} sea
 * @param {(name: string) => unknown} valueOf
 * @returns {SeaSaid}
 */
const saidOn = (sea, valueOf) => ({
  choice: /** @type {string|null} */ (valueOf("choice")) ?? "",
  ticks: Object.fromEntries(sea.ticks.map(({ name }) => [name, Boolean(valueOf(name))])),
});

/**
 * Keep what the board changed: the choice on the Travel tab's own field, a box
 * where it differs from the crew's, and the figures as the difference from the worked-out ones.
 * @param {Vessel} vehicleActor
 * @param {SeaThrow} sea
 * @param {SeaBoard} board
 */
async function saveSea(vehicleActor, sea, { said, edit }) {
  const { spec, thrown } = settle(vehicleActor, sea, { said, edit });
  const boxes = Object.fromEntries(sea.ticks.map(({ name, crew }) => [name, said.ticks[name] === crew ? null : said.ticks[name]]));
  const entry = { modifier: thrown.by, target: spec.target === null ? 0 : thrown.target - spec.target, ...boxes };
  if (said.choice !== seaChoice(vehicleActor)[sea.choice.key]) await vehicleActor.setFlag(MODULE_ID, SEA_FLAG, { [sea.choice.key]: said.choice });
  const moved = entry.modifier !== 0 || entry.target !== 0 || Object.values(boxes).some((box) => box !== null);
  await keepEntry(vehicleActor, sea.id, moved ? entry : null);
}

/**
 * A sea throw as this press makes it: settled as it stands on a click, by the override board on a right click.
 * @param {Vessel} vehicleActor
 * @param {SeaThrow} sea
 * @param {unknown} event
 * @returns {Promise<SettledThrow|null>} null when the board was closed or saved
 */
async function pressed(vehicleActor, sea, event) {
  const opened = settle(vehicleActor, sea);
  if (!asksBoard(event)) return opened;
  const board = /** @type {SeaBoard|null} */ (await askBoard({
    title: sea.title,
    content: boardHtml(sea, opened),
    read: (valueOf) => {
      const said = saidOn(sea, valueOf);
      const { thrown } = settle(vehicleActor, sea, { said });
      const typed = readEdit({ modifier: valueOf("modifier"), target: valueOf("target") }) ?? {};
      /** @type {import("../lib/throw-dialog.mjs").ThrowEdit} */
      const edit = {};
      if (typed.modifier !== undefined && typed.modifier !== thrown.modifier) edit.modifier = typed.modifier;
      if (typed.target !== undefined && typed.target !== thrown.target) edit.target = typed.target;
      return { said, edit };
    },
    save: vehicleActor.isOwner ? (/** @type {SeaBoard} */ made) => saveSea(vehicleActor, sea, made) : null,
    render: (_event, dialog) => {
      followFields(vehicleActor, sea, dialog.element);
    },
  }));
  return board ? settle(vehicleActor, sea, board) : null;
}

/**
 * The choice and the boxes a sea throw was made on, in words for its card.
 * @param {SeaThrow} sea
 * @param {SeaSaid} said
 * @returns {string}
 */
const madeOn = (sea, said) => [
  `${sea.choice.label}: ${game.i18n.localize(sea.choice.options[said.choice]?.label ?? "")}`,
  ...sea.ticks.filter(({ name }) => said.ticks[name]).map(({ label }) => label),
].join(" · ");

/**
 * The verdict of a sea throw: the general rule's reading of the natural die
 * first (the succeeding edge only for a thrower proficient in the task), the
 * total against the effective target otherwise. False where nothing was rolled.
 */
function seaVerdict({ roll, natural, effective, proficient }) {
  if (roll == null || effective == null) return false;
  return autoVerdict(natural, { proficient }) ?? roll.total >= effective;
}

/**
 * Posts a settled throw's card; `success` is the one verdict the caller settled, the card and any consequence read it alike.
 * @param {SeaThrow} sea
 * @param {SettledThrow} settled
 * @param {{roll: Roll|null, natural?: number|null, success?: boolean, extra?: string, secret?: boolean}} outcome
 */
async function whisperThrowCard(sea, { said, spec, thrown, effective }, { roll, natural = null, success = false, extra = "", secret = false }) {
  const decided = roll && effective != null ? naturalDecidedLine({ natural, total: roll.total, target: effective, success }) : null;
  const hints = [traceLine(roll), decided, thrown.changed].filter(Boolean).map((line) => `<p class="hint">${foundry.utils.escapeHTML(line)}</p>`);
  const content = `
    <div class="acks-extras-sea-throw-card">
      <header><i class="fa-solid fa-compass"></i> <strong>${sea.title}</strong></header>
      <p class="hint">${madeOn(sea, said)}</p>
      <ol class="acks-extras-sea-throw-parts">${partsList(spec.parts)}</ol>
      ${effective != null ? `<p>${loc("sea.effective", { target: effective })}</p>` : ""}
      ${roll ? `<p class="acks-extras-sea-throw-result ${success ? "success" : "failure"}">
        ${loc(success ? "sea.made" : "sea.failed", { total: roll.total })}</p>` : ""}
      ${hints.join("")}
      ${extra}
    </div>`;
  await (secret ? postSecretThrow : postToJudges)({
    speaker: { alias: loc("sea.speaker") },
    content,
    rolls: roll ? [roll] : [],
  });
}

/**
 * The Navigation throw: one d20 whispered to the Judge, in the Travel tab's
 * waters with the arts the crew holds. A right click's `event` opens the override board first.
 * @param {Vessel} vehicleActor
 * @param {unknown} [event]
 * @returns {Promise<SeaSpec|null>} null when the board was closed or saved
 */
export async function throwNavigation(vehicleActor, event = null) {
  const sea = navigationOf(vehicleActor);
  const settled = await pressed(vehicleActor, sea, event);
  if (!settled) return null;
  const { said, thrown, effective } = settled;
  const cast = effective != null ? await rollThrow({ asked: thrown.asked }) : null;
  const roll = cast?.roll ?? null;
  // The two arts' boxes say who is proficient.
  const success = seaVerdict({ roll, natural: cast?.natural, effective, proficient: ["pathfinding", "navigation"].some((art) => said.ticks[art]) });
  await whisperThrowCard(sea, settled, { roll, natural: cast?.natural, success, secret: true });
  return { ...settled.spec, target: thrown.target, effective };
}

/**
 * The course-keeping throw as a row of another board (the day at sea), its saved change the vessel's own.
 * @param {Vessel} vehicleActor
 * @param {number} sky  the modifier the weather puts on it
 * @returns {{name: string, source: string, modifier: number, target: number|null, holder: Vessel, id: string}}
 */
export function courseRow(vehicleActor, sky) {
  const sea = navigationOf(vehicleActor, sky);
  const spec = sea.spec(standingSaid(vehicleActor, sea));
  return { name: sea.title, source: sourceOf(spec), modifier: spec.bonus, target: spec.target, holder: vehicleActor, id: NAVIGATION_ID };
}

/**
 * Throw the course-keeping for another card: the total with every modifier in
 * it, and null where no target is imported, when nothing is rolled.
 * @param {Vessel} vehicleActor
 * @param {{sky?: number, edit?: import("../lib/throw-dialog.mjs").ThrowEdit|null}} [by]
 * @returns {Promise<{total: number, target: number, success: boolean, source: string, trace: string, decided: string|null, changed: string, roll: Roll}|null>}
 */
export async function castCourse(vehicleActor, { sky = 0, edit = null } = {}) {
  const sea = navigationOf(vehicleActor, sky);
  const { said, spec, thrown, effective } = settle(vehicleActor, sea, { edit });
  if (effective === null || thrown.target === null) return null;
  const { roll, natural } = await rollThrow({ asked: thrown.asked });
  const success = seaVerdict({ roll, natural, effective, proficient: ["pathfinding", "navigation"].some((art) => said.ticks[art]) });
  const total = roll.total + spec.bonus;
  return {
    total, target: thrown.target, success, roll, source: sourceOf(spec), trace: traceLine(roll),
    decided: naturalDecidedLine({ natural, total: roll.total, target: effective, success }), changed: thrown.changed,
  };
}

/**
 * What a failed throw meets, for the Judge to apply: the hazard's own imported
 * dice, stranding and the slowed passage's reduction.
 * @param {string} kind
 * @param {boolean} slowed
 * @returns {string}
 */
function hazardHtml(kind, slowed) {
  const hz = hazardSpec(kind);
  const { damageShare } = reducedSpeed();
  const lines = [];
  if (hz?.damage) {
    lines.push(
      !slowed
        ? loc("sea.hazardDamage", { dice: hz.damage })
        : damageShare != null
          ? loc("sea.hazardDamageShare", { dice: hz.damage, share: fractionLabel(damageShare) })
          : loc("sea.hazardDamageReduced", { dice: hz.damage }),
    );
  } else if (hz?.harmless) {
    lines.push(loc("sea.hazardHolds"));
  }
  if (hz?.immobile && !hz?.harmless) lines.push(loc("sea.hazardAground"));
  return lines.length ? `<p class="acks-extras-sea-throw-hazard">${game.i18n.localize(HAZARD_KINDS[kind].label)} — ${lines.join(" ")}</p>` : "";
}

/**
 * The captain's throw at the Travel tab's hazard, with the hazard's effects on a
 * failure. A right click's `event` opens the override board first.
 * @param {Vessel} vehicleActor
 * @param {unknown} [event]
 * @returns {Promise<SeaSpec|null>} null when the board was closed or saved
 */
export async function throwHazard(vehicleActor, event = null) {
  const sea = hazardOf(vehicleActor);
  const settled = await pressed(vehicleActor, sea, event);
  if (!settled) return null;
  const { said, thrown, effective } = settled;
  const cast = effective != null ? await rollThrow({ asked: thrown.asked }) : null;
  const roll = cast?.roll ?? null;
  // The captain's throw is proficient when Seafaring is held aboard or the master-mariner box is ticked.
  const success = seaVerdict({ roll, natural: cast?.natural, effective, proficient: bestSeafaring(vehicleActor) > 0 || said.ticks.masterMariner });
  await whisperThrowCard(sea, settled, { roll, natural: cast?.natural, success, extra: roll && !success ? hazardHtml(said.choice, said.ticks.halfSpeed) : "" });
  return { ...settled.spec, target: thrown.target, effective };
}

/** What a right click's event says. */
const BOARD = Object.freeze({ type: "contextmenu" });

/**
 * The Navigation throw's override board, for a macro.
 * @param {Vessel} vehicleActor
 * @returns {Promise<SeaSpec|null>}
 */
export const openNavigationDialog = (vehicleActor) => throwNavigation(vehicleActor, BOARD);

/**
 * The hazard throw's override board, for a macro.
 * @param {Vessel} vehicleActor
 * @returns {Promise<SeaSpec|null>}
 */
export const openHazardDialog = (vehicleActor) => throwHazard(vehicleActor, BOARD);

/**
 * The sinking clock. Starting it rolls the imported die once and writes the
 * count to a flag; each tick counts a round down; at zero she is gone. No
 * die imported = no clock to start, and the sheet offers no Start button.
 */
export async function startSinkingClock(vehicleActor) {
  const formula = sinkFormula();
  if (!formula || !isSinking(vehicleActor.system)) return null;
  const roll = await new Roll(formula).evaluate();
  await vehicleActor.setFlag(MODULE_ID, SINKING_FLAG, { rounds: roll.total, rolled: roll.total });
  await postToJudges({
    speaker: { alias: loc("sea.speaker") },
    content: `<div class="acks-extras-sea-throw-card"><header><i class="fa-solid fa-water"></i>
      <strong>${loc("sea.sinkStarted", { name: vehicleActor.name, rounds: roll.total })}</strong></header></div>`,
    rolls: [roll],
  });
  return roll.total;
}

/**
 * Drop a countdown whose hull has since been put back above zero, so the next
 * sinking starts a clock of its own. Reports whether a flag was cleared.
 */
export async function clearSinkingClockIfAfloat(vehicleActor) {
  if (!vehicleActor?.getFlag?.(MODULE_ID, SINKING_FLAG)) return false;
  const value = hullValue(vehicleActor.system);
  if (value === null || value <= 0) return false;
  await vehicleActor.unsetFlag(MODULE_ID, SINKING_FLAG);
  return true;
}

/** One round off the clock; announces the water closing over her at zero. */
export async function tickSinkingClock(vehicleActor) {
  const state = vehicleActor.getFlag(MODULE_ID, SINKING_FLAG);
  if (!state) return null;
  // A clock already at zero has said its piece; ticking it again posts nothing.
  if ((Number(state.rounds) || 0) <= 0) return 0;
  const rounds = Math.max(0, (Number(state.rounds) || 0) - 1);
  await vehicleActor.setFlag(MODULE_ID, SINKING_FLAG, { ...state, rounds });
  if (rounds === 0) {
    await postToJudges({
      speaker: { alias: loc("sea.speaker") },
      content: `<div class="acks-extras-sea-throw-card"><header><i class="fa-solid fa-water"></i>
        <strong>${loc("sea.sunk", { name: vehicleActor.name })}</strong></header></div>`,
    });
  }
  return rounds;
}

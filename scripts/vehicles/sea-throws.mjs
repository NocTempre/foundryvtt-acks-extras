/* global game, foundry, ChatMessage, Roll */
/**
 * The sea's throws on the table: the navigation and hazard dialogs in the
 * door-helper shape — the throw decomposed into its parts and shown BEFORE
 * anything is rolled — and the sinking clock. Every figure the dialogs show
 * comes from `navigation.mjs`'s registry reads; a missing table renders as
 * its stated reason and the roll buttons stand down, so the Judge is asked
 * to import or to roll from the book, never handed a guess.
 *
 * The arts and the helm are read from the people actually aboard: an
 * occupant with the Pathfinding power or the Navigation proficiency lights
 * the navigation bonus, and a captain whose Seafaring reaches the imported
 * master-mariner rank (RR ch. 3, RR ch. 7) reads the hazard water better —
 * both prefilled, both overridable, because the dialog is a helper and the
 * Judge is the authority. No imported rank leaves the box unticked.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { makeLoc, gmIds, fractionLabel } from "../lib/util.mjs";
import { postToJudges, postSecretThrow } from "../lib/roll-audience.mjs";
import { abilityRank } from "../lib/capabilities.mjs";
import { rollThrow, autoVerdict, naturalDecidedLine } from "../lib/throws.mjs";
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

/** The best Seafaring rank among the crew, for the master-mariner read. */
function bestSeafaring(vehicleActor) {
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

/**
 * The verdict of a sea throw: the general rule's reading of the natural die
 * first (the succeeding edge only for a thrower proficient in the task), the
 * total against the effective target otherwise. False where nothing was rolled.
 */
function seaVerdict({ roll, natural, effective, proficient }) {
  if (roll == null || effective == null) return false;
  return autoVerdict(natural, { proficient }) ?? roll.total >= effective;
}

/** Posts the sea throw's card; `success` is the one verdict the caller settled, the card and any consequence read it alike. */
async function whisperThrowCard({ title, parts, target, effective, roll, natural = null, success = false, extra = "", secret = false }) {
  const decided = roll && effective != null ? naturalDecidedLine({ natural, total: roll.total, target: effective, success }) : null;
  const content = `
    <div class="acks-extras-sea-throw-card">
      <header><i class="fa-solid fa-compass"></i> <strong>${title}</strong></header>
      <ol class="acks-extras-sea-throw-parts">${partsList(parts)}</ol>
      ${effective != null ? `<p>${loc("sea.effective", { target: effective })}</p>` : ""}
      ${roll ? `<p class="acks-extras-sea-throw-result ${success ? "success" : "failure"}">
        ${loc(success ? "sea.made" : "sea.failed", { total: roll.total })}</p>` : ""}
      ${decided ? `<p class="hint">${decided}</p>` : ""}
      ${extra}
    </div>`;
  await (secret ? postSecretThrow : postToJudges)({
    speaker: { alias: loc("sea.speaker") },
    content,
    rolls: roll ? [roll] : [],
  });
}

/**
 * The Navigation dialog: water, the arts aboard (prefilled from the crew),
 * the decomposed target — then one d20 whispered to the Judge.
 */
export async function openNavigationDialog(vehicleActor) {
  const { DialogV2 } = foundry.applications.api;
  const prePath = aboardHas(vehicleActor, "Pathfinding", "kw:pathfinding");
  const preNav = aboardHas(vehicleActor, "Navigation", "kw:navigation");

  const waterOptions = Object.entries(WATERS)
    .map(([value, cfg]) => `<option value="${value}">${game.i18n.localize(cfg.label)}</option>`)
    .join("");
  const check = (name, label, on) =>
    `<label class="checkbox"><input type="checkbox" name="${name}" ${on ? "checked" : ""}> ${label}</label>`;

  const result = await DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("sea.navigationTitle") },
    content: `
      <div class="acks-extras-sea-throw-dialog">
        <label>${loc("sea.water")} <select name="terrain">${waterOptions}</select></label>
        ${check("pathfinding", loc("sea.pathfinding"), prePath)}
        ${check("navigation", loc("sea.navigationArt"), preNav)}
      </div>`,
    ok: { label: loc("sea.roll"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false,
  });
  if (!result) return null;

  const spec = navigationThrow({
    terrain: result.terrain,
    pathfinding: !!result.pathfinding,
    navigation: !!result.navigation,
  });
  const thrown = spec.effective != null ? await rollThrow() : null;
  const roll = thrown?.roll ?? null;
  // The Pathfinding and Navigation boxes are the dialog's statement of who is proficient.
  const success = seaVerdict({
    roll,
    natural: thrown?.natural,
    effective: spec.effective,
    proficient: !!result.pathfinding || !!result.navigation,
  });
  await whisperThrowCard({
    title: loc("sea.navigationTitle"),
    parts: spec.parts,
    target: spec.target,
    effective: spec.effective,
    roll,
    natural: thrown?.natural,
    success,
    extra: "",
    secret: true,
  });
  return spec;
}

/**
 * The hazard dialog: which hazard, the helm's quality (prefilled from the
 * best Seafaring aboard), the two cautions — then the captain's throw, and
 * on a failure the hazard's own imported effects, stated for the Judge.
 */
export async function openHazardDialog(vehicleActor) {
  const { DialogV2 } = foundry.applications.api;
  const seafaring = bestSeafaring(vehicleActor);
  const master = isMasterMariner(seafaring);

  const hazardOptions = Object.entries(HAZARD_KINDS)
    .map(([value, cfg]) => `<option value="${value}">${game.i18n.localize(cfg.label)}</option>`)
    .join("");
  const check = (name, label, on) =>
    `<label class="checkbox"><input type="checkbox" name="${name}" ${on ? "checked" : ""}> ${label}</label>`;
  const slow = reducedSpeed();
  const slowedLabel = slow.speedShare != null ? loc("sea.halfSpeedAt", { speed: fractionLabel(slow.speedShare) }) : loc("sea.halfSpeed");

  const result = await DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("sea.hazardTitle") },
    content: `
      <div class="acks-extras-sea-throw-dialog">
        <label>${loc("sea.hazard")} <select name="kind">${hazardOptions}</select></label>
        ${check("masterMariner", loc("sea.masterMariner"), master)}
        ${check("halfSpeed", slowedLabel, false)}
        ${check("shallowDraft", loc("sea.shallowDraft"), false)}
      </div>`,
    ok: { label: loc("sea.roll"), callback: (event, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
    rejectClose: false,
  });
  if (!result) return null;

  const spec = hazardThrow({
    masterMariner: !!result.masterMariner,
    halfSpeed: !!result.halfSpeed,
    shallowDraft: !!result.shallowDraft,
  });
  const thrown = spec.effective != null ? await rollThrow() : null;
  const roll = thrown?.roll ?? null;
  // The captain's throw is proficient when Seafaring is held aboard or the master-mariner box is ticked.
  const success = seaVerdict({
    roll,
    natural: thrown?.natural,
    effective: spec.effective,
    proficient: seafaring > 0 || !!result.masterMariner,
  });

  // A failed throw meets the hazard: state its imported effects — dice,
  // stranding, the slowed passage's reduction — for the Judge to apply.
  let extra = "";
  if (roll && !success) {
    const hz = hazardSpec(result.kind);
    const lines = [];
    if (hz?.damage) {
      lines.push(
        !result.halfSpeed
          ? loc("sea.hazardDamage", { dice: hz.damage })
          : slow.damageShare != null
            ? loc("sea.hazardDamageShare", { dice: hz.damage, share: fractionLabel(slow.damageShare) })
            : loc("sea.hazardDamageReduced", { dice: hz.damage }),
      );
    } else if (hz?.harmless) {
      lines.push(loc("sea.hazardHolds"));
    }
    if (hz?.immobile && !hz?.harmless) lines.push(loc("sea.hazardAground"));
    if (lines.length) extra += `<p class="acks-extras-sea-throw-hazard">${game.i18n.localize(HAZARD_KINDS[result.kind].label)} — ${lines.join(" ")}</p>`;
  }
  await whisperThrowCard({
    title: loc("sea.hazardTitle"),
    parts: spec.parts,
    target: spec.target,
    effective: spec.effective,
    roll,
    natural: thrown?.natural,
    success,
    extra,
  });
  return spec;
}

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
    await ChatMessage.create({
      speaker: { alias: loc("sea.speaker") },
      whisper: gmIds(),
      content: `<div class="acks-extras-sea-throw-card"><header><i class="fa-solid fa-water"></i>
        <strong>${loc("sea.sunk", { name: vehicleActor.name })}</strong></header></div>`,
    });
  }
  return rounds;
}

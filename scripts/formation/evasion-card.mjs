// @ts-check
/* global game, Hooks */
/**
 * Evading a wilderness encounter (RR pp. 284-285), pressed on the Judge's
 * encounter card. A click throws at once with the figures read off the party
 * and the creature; a right click opens the board on the same figures, every
 * one open to change. The result card lists what the throw was made of. A party
 * that gets away is told how far and which way it ran, and its card offers the
 * navigation throw it owes where it halts (`navigation-card.mjs`).
 *
 * A party that splits up throws once for each group: each press is one group's,
 * and the board's size field says how many it is.
 *
 * What the board saves is the party's own: its explorer and the change to the
 * modifier and the target, on the party actor. The rest belongs to one encounter.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { signed } from "../lib/frame-model.mjs";
import { ownSpeeds } from "../lib/movement-scales.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { getMonsterExtras } from "../lib/senses.mjs";
import { askBoard, asksBoard, editedThrow, keepEntry, savedChange, savedEntry } from "../lib/throw-dialog.mjs";
import { autoVerdict, naturalDecidedLine, rollThrow } from "../lib/throws.mjs";
import { actorAt, elementOf, escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { ENCOUNTER_TERRAINS, aftermath, flightModifier } from "./encounters.mjs";
import { SPEED_ORDERS, creaturePace, evasionFigures, speedOrder } from "./evasion.mjs";
import { getFormation, getMemberActor, getPartyActor, partySpeed, realMembers } from "./formation-model.mjs";
import { askNavigation, postFlightNavigation } from "./navigation-card.mjs";
import { formationSets, refuseCard } from "./rules.mjs";
import { isParty } from "./party-record.mjs";
import { travelOf } from "./travel-state.mjs";
import { wideCost, wideFigure } from "./wide-march.mjs";

/**
 * @typedef {import("./evasion.mjs").Circumstances} Circumstances
 * @typedef {import("./evasion.mjs").SpeedOrder} SpeedOrder
 * @typedef {{id: string, name: string}} Party
 * @typedef {{formationId: string, terrain: string | null, partySize?: number, trackless?: string[], creature?: string | null, creatureUuid?: string | null}} EncounterFacts What the encounter card's message keeps of its encounter.
 * @typedef {{now: Circumstances, modifier?: number, target?: number}} EvasionSaid The circumstances the board holds, and a figure typed over the one they give.
 */

const EVASION_PREFIX = "ACKS-FORMATION.evasion";
const loc = makeLoc(EVASION_PREFIX);

/** The name the party's saved change to the throw is kept under. */
const EVASION_THROW = "evasion";

/** The circumstances the board offers as a tick, in the order it lists them. */
const TICKS = Object.freeze(/** @type {const} */ (["explorer", "theyFly", "partyFlies", "forlornHope", "wide", "sure"]));

/**
 * Whether anyone in the marching order has the explorer's own way of evading.
 * @param {Party} formation
 * @returns {boolean}
 */
const explorerGuides = (formation) => realMembers(formation).some((/** @type {object} */ member) => {
  const actor = getMemberActor(member);
  return Boolean(actor) && holdsAbility(actor, "kw:evasion", /^evasion$/iu);
});

/**
 * The circumstances as the party and the creature stand. What cannot be read
 * is left as if it did not hold: no creature gives no speed and no flight.
 * @param {Party} formation
 * @param {EncounterFacts} facts
 * @returns {Promise<Circumstances>}
 */
async function circumstancesOf(formation, facts) {
  const creature = /** @type {Parameters<typeof ownSpeeds>[0]} */ (/** @type {unknown} */ (facts.creatureUuid ? await actorAt(facts.creatureUuid) : null));
  const rows = /** @type {import("./evasion.mjs").SpeedRow[] | undefined} */ (getMonsterExtras(creature)?.["speeds"]);
  const pace = creaturePace(creature ? ownSpeeds(creature).exploration : null, Array.isArray(rows) ? rows : []);
  const kept = savedEntry(getPartyActor(formation), EVASION_THROW)?.["explorer"];
  return {
    size: Math.max(1, Math.floor(facts.partySize ?? realMembers(formation).length)),
    speeds: speedOrder(partySpeed(formation, { dark: false }), pace.fastest),
    theyFly: pace.flies,
    partyFlies: travelOf(formation).movement.mode === "flying",
    explorer: typeof kept === "boolean" ? kept : explorerGuides(formation),
    forlornHope: false,
    wide: wideCost(formation, travelOf(formation).ground, "evade") !== null,
    sure: false,
  };
}

/**
 * The line that says what a modifier is made of.
 * @param {import("./evasion.mjs").EvasionPart[]} parts
 * @returns {string}
 */
const partsLine = (parts) => (parts.length > 0 ? parts.map((part) => `${game.i18n.localize(`ACKS-FORMATION.travel.enc.mod.${part.key}`)} ${signed(part.value)}`).join(", ") : loc("noParts"));

/**
 * Who the party's size leaves out for passing without trace; empty where nobody does.
 * @param {EncounterFacts} facts
 * @returns {string}
 */
const tracklessLine = ({ trackless = [] }) => (trackless.length > 0 ? loc("trackless", { names: trackless.join(", ") }) : "");

/**
 * The figures as the throw would be made: the circumstances', then the party's saved change, then what was typed.
 * @param {Party} formation
 * @param {string} terrain
 * @param {EvasionSaid} said
 */
function thrownOn(formation, terrain, { now, modifier, target }) {
  const worked = evasionFigures(terrain, now, wideFigure("evade"));
  const edit = { ...(modifier === undefined ? {} : { modifier }), ...(target === undefined ? {} : { target }) };
  return { worked, thrown: editedThrow(worked, edit, savedChange(getPartyActor(formation), EVASION_THROW)) };
}

/**
 * Keep the party's half of what the board holds.
 * @param {Party} formation
 * @param {string} terrain
 * @param {EvasionSaid} said
 */
async function saveSaid(formation, terrain, said) {
  const { worked, thrown } = thrownOn(formation, terrain, said);
  const target = worked.target === null || thrown.target === null ? 0 : thrown.target - worked.target;
  await keepEntry(getPartyActor(formation), EVASION_THROW, { modifier: thrown.by, target, explorer: said.now.explorer });
}

/**
 * One row of the board.
 * @param {string} key
 * @param {string} control
 * @param {string} [source] the line under a figure the circumstances work out
 * @returns {string}
 */
const boardRow = (key, control, source = "") => `<div class="form-group"><label for="evasion-${key}">${esc(loc(`board.${key}`))}</label>${control}${source ? `<p class="hint" data-source="${key}">${esc(source)}</p>` : ""}</div>`;

/**
 * The board, open on the figures as they stand. A circumstance changed works the
 * modifier and the target out again, unless one was typed over; one cleared is worked out again.
 * @param {Party} formation
 * @param {string} terrain
 * @param {Circumstances} opened
 * @param {string} uncounted who the size leaves out, or empty
 * @returns {Promise<EvasionSaid | null>} null when nothing is to be thrown
 */
async function askEvasion(formation, terrain, opened, uncounted) {
  /** @type {EvasionSaid} */
  let said = { now: opened };
  const { worked, thrown } = thrownOn(formation, terrain, said);
  const targetSource = loc("board.targetSource", { terrain: game.i18n.localize(/** @type {Record<string, {label: string}>} */ (ENCOUNTER_TERRAINS)[terrain]?.label ?? "") });
  const orders = SPEED_ORDERS.map((order) => `<option value="${order}"${order === opened.speeds ? " selected" : ""}>${esc(loc(`speeds.${order}`))}</option>`).join("");
  const content = [
    `<p class="hint">${esc(loc("board.hint"))}</p>`,
    boardRow("size", `<input type="number" id="evasion-size" name="size" min="1" step="1" value="${opened.size}">`, uncounted),
    boardRow("speeds", `<select id="evasion-speeds" name="speeds">${orders}</select>`),
    ...TICKS.map((key) => boardRow(key, `<input type="checkbox" id="evasion-${key}" name="${key}"${opened[key] ? " checked" : ""}>`)),
    boardRow("modifier", `<input type="number" id="evasion-modifier" name="modifier" step="1" value="${thrown.modifier}">`, partsLine(worked.parts)),
    boardRow("target", `<input type="number" id="evasion-target" name="target" step="1" value="${thrown.target ?? ""}">`, targetSource),
  ].join("");
  return askBoard({
    title: loc("boardTitle", { name: formation.name }),
    content,
    read: () => said,
    save: (kept) => saveSaid(formation, terrain, kept),
    render: (_event, dialog) => {
      const root = elementOf(dialog.element);
      /**
       * @param {string} name
       * @returns {HTMLInputElement | null}
       */
      const field = (name) => root?.querySelector(`[name="${name}"]`) ?? null;
      root?.addEventListener("input", (event) => {
        const { name } = /** @type {HTMLInputElement} */ (event.target);
        if (name === "modifier" || name === "target") {
          const { [name]: _cleared, ...others } = said;
          const typed = numOrNull(field(name)?.value);
          said = typed === null ? others : { ...others, [name]: Math.trunc(typed) };
        } else {
          const ticks = /** @type {Record<typeof TICKS[number], boolean>} */ (Object.fromEntries(TICKS.map((key) => [key, field(key)?.checked === true])));
          const order = SPEED_ORDERS.find((o) => o === field("speeds")?.value) ?? "even";
          said = { ...said, now: { ...ticks, size: Math.max(1, Math.floor(numOrNull(field("size")?.value) ?? 1)), speeds: order } };
        }
        const next = thrownOn(formation, terrain, said);
        for (const key of /** @type {const} */ (["modifier", "target"])) {
          const input = field(key);
          if (input && input !== event.target) input.value = String(next.thrown[key] ?? "");
        }
        const source = root.querySelector('[data-source="modifier"]');
        if (source) source.textContent = partsLine(next.worked.parts);
      });
    },
  });
}

/**
 * What a party that got away is told: how far it ran, which way, and what comes next.
 * @param {string} terrain
 * @returns {string[]}
 */
function flightLines(terrain) {
  const ran = aftermath({ terrain });
  return [ran.ok ? loc("ran", { feet: String(ran.feet), clock: String(ran.clock) }) : loc("ranUnread", { clock: String(ran.clock) }), loc("halt")];
}

/**
 * Throw one group's evasion and whisper the result to the Judges. A flight that
 * needs no throw rolls nothing; one with no target is refused and says so.
 * @param {Party} formation
 * @param {EncounterFacts & {terrain: string}} facts
 * @param {EvasionSaid} said
 * @returns {Promise<{success: boolean} | null>}
 */
async function throwEvasion(formation, facts, said) {
  const { worked, thrown } = thrownOn(formation, facts.terrain, said);
  if (!worked.sure && thrown.target === null) {
    notifyGuidance("warn", loc("noTarget"));
    return null;
  }
  const detail = [loc("sizeLine", { size: String(said.now.size) }), tracklessLine(facts), partsLine(worked.parts)].filter(Boolean).join("; ");
  /** @type {import("../lib/roll-card.mjs").RollCardRow} */
  let row = { name: formation.name, detail, total: "—", targetText: loc("noThrow"), outcome: loc("away"), emphasis: "success" };
  let success = true;
  if (!worked.sure) {
    const { roll, natural, total } = await rollThrow({ parts: worked.parts.map((part) => ({ value: part.value, label: game.i18n.localize(`ACKS-FORMATION.travel.enc.mod.${part.key}`) })), asked: thrown.asked });
    const target = Number(thrown.target);
    success = autoVerdict(natural, { proficient: said.now.explorer }) ?? total >= target;
    row = {
      name: formation.name,
      detail,
      trace: traceLine(roll),
      changed: thrown.changed,
      decided: naturalDecidedLine({ natural, total, target, success }) ?? "",
      total,
      target,
      targetTooltip: loc("targetTip"),
      outcome: loc(success ? "away" : "caught"),
      emphasis: success ? "success" : "failure",
    };
  }
  await postToJudges({
    speaker: { alias: game.i18n.localize("ACKS-FORMATION.travel.enc.speaker") },
    content: renderRollCard({
      title: loc("title"),
      subtitle: facts.creature ?? "",
      sections: [{ rows: [row] }],
      lines: success ? flightLines(facts.terrain) : [loc("caughtNext")],
      buttons: success ? [{ action: "acks-extras-evasion-navigate", label: loc("navigate"), icon: "fa-solid fa-compass", rolls: true, data: { formationId: formation.id }, tooltip: loc("navigateTip") }] : [],
    }),
  });
  return { success };
}

const flights = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["evasion"]);

/** One press of an encounter card's Evade: a click throws, a right click asks the board first. */
export const pressEvasion = flights.command(
  /**
   * @param {EncounterFacts} facts
   * @param {Event} event
   */
  async (facts, event) => {
    /** @type {unknown} */
    const formation = getFormation(facts.formationId);
    const { terrain } = facts;
    if (!isParty(formation) || !terrain) return null;
    const now = await circumstancesOf(formation, facts);
    const said = asksBoard(event) ? await askEvasion(formation, terrain, now, tracklessLine(facts)) : { now };
    return said === null ? null : throwEvasion(formation, { ...facts, terrain }, said);
  },
  { refuse: refuseCard },
);

/** The navigation throw a party owes where its flight ends. */
const pressNavigation = flights.command(
  /**
   * @param {string} formationId
   * @param {Event} event
   */
  async (formationId, event) => {
    /** @type {unknown} */
    const formation = getFormation(formationId);
    if (!isParty(formation)) return null;
    const flight = flightModifier();
    const edit = await askNavigation(formation, event, { flight });
    return edit === null ? null : postFlightNavigation(formation, edit, flight);
  },
  { refuse: refuseCard },
);

/** Bind Evade on the encounter card and Find the way on the evasion's own. Judges only: both cards are whispered to them. Called once. */
export function installEvasionActions() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    const facts = /** @type {EncounterFacts | undefined} */ (message.flags[MODULE_ID]?.["encounter"]);
    bindCardButtons(root, {
      '[data-action="acks-extras-encounter-evade"]': (_button, event) => (facts ? pressEvasion(facts, event) : null),
      '[data-action="acks-extras-evasion-navigate"]': (button, event) => pressNavigation(button.dataset["formationId"] ?? "", event),
    }, { board: true, failed: "the evasion could not be thrown" });
  });
}

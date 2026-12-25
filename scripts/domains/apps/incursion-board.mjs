// @ts-check
/* global game */
/**
 * The Encounters tab of a domain, which only the Judge is shown: what it draws
 * and its presses. A click runs a press with what the tab shows; a right click
 * opens the figures of it first. Its fields are the sheet's own form.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { ATTITUDES, BORDERS, METHODS, STAYS, TERRITORIES } from "../incursion-logic.mjs";
import {
  RAID_DICE, daysOwed, followsText, incursionSet, layUnease, oddsOf, partsText, pillage, raidOf, reactionOf, readGroup, reconOf, rollReaction, rollRecon, shown, tablesNow, throwIncursions,
  workedRecon, writeEncounter,
} from "../incursions.mjs";
import { OUTCOMES } from "../recon-logic.mjs";
import { ENCOUNTER_TERRAINS, RARITIES } from "../../formation/encounters.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { scaleOf } from "../../lib/scale.mjs";
import { askBoard, askThrow, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { ALIGNMENTS } from "../../lib/vocab.mjs";
import { dateLabel } from "../../lib/world-time.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../incursions.mjs").Encounter} Encounter */
/** @typedef {import("../incursions.mjs").Said} Said */
/** @typedef {import("../incursions.mjs").Sides} Sides */
/** @typedef {import("../incursions.mjs").RaidSaid} RaidSaid */
/** @typedef {{actor: DomainActor, isEditable: boolean, submit: () => Promise<unknown>}} Sheet */

const BOARD_PREFIX = `${LANG_PREFIX}.incursion`;
const loc = makeLoc(BOARD_PREFIX);

/**
 * The lines of a picker, the first standing for none picked.
 * @param {readonly string[]} values
 * @param {(value: string) => string} label
 * @param {string} chosen
 * @param {string | null} [blank] the first line's words; none for a picker that always holds something
 */
const options = (values, label, chosen, blank = null) => [...(blank === null ? [] : [{ value: "", label: blank, selected: chosen === "" }]), ...values.map((value) => ({ value, label: label(value), selected: value === chosen }))];

/* ------------------------- what the tab draws ------------------------- */

/**
 * The line that says what a press will throw against.
 * @param {DomainActor} domain
 * @param {ReturnType<typeof oddsOf>} odds
 */
function oddsText(domain, { hexes, territory, chance, every }) {
  const { method, nextAt } = domain.system.incursions;
  const counts = loc("counts", { hexes: String(hexes), territory: territory ? loc(`territory.${territory}`) : "—" });
  if (method === "periodic") return [counts, loc("periodic", { every: shown(every) }), nextAt === null ? "" : loc("next", { when: dateLabel(nextAt) })].filter(Boolean).join(" ");
  return `${counts} ${loc("daily", { chance: chance === null ? "—" : String(chance), days: String(daysOwed(domain)) })}`;
}

/**
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {number} index
 */
function groupView(domain, row, index) {
  const { outcomes, reaction } = tablesNow();
  const outcomeName = (/** @type {string} */ id) => outcomes.find((band) => band.id === id)?.name ?? loc(`outcome.${id}`);
  const attitudeName = (/** @type {string} */ id) => reaction.find((band) => band.id === id)?.name ?? loc(`attitude.${id}`);
  const settled = row.attitude === "neutral" && !row.deployed && !row.uneasy;
  return {
    ...row,
    index,
    title: row.name || loc("unnamed"),
    came: row.at === null ? "" : loc("came", { when: dateLabel(row.at) }),
    follows: followsText(domain, row),
    leftAlone: settled,
    reactionTip: loc("tip.reaction", { parts: partsText(reactionOf(domain, row)) || "+0" }),
    stayOptions: options(STAYS, (key) => loc(`stay.${key}`), row.stay),
    attitudeOptions: options(ATTITUDES, attitudeName, row.attitude, "—"),
    attitudeScale: scaleOf({ label: loc("field.attitude"), steps: ATTITUDES.map((id) => ({ value: id, label: attitudeName(id) })), on: row.attitude, small: true }),
    alignmentOptions: options(Object.keys(ALIGNMENTS), (key) => game.i18n.localize(`ACKS-DOMAINS.alignment.${key}`), row.alignment, "—"),
    rulerOptions: options(OUTCOMES, outcomeName, row.rulerSaw, "—"),
    monstersOptions: options(OUTCOMES, outcomeName, row.monstersSaw, "—"),
  };
}

/**
 * What the tab draws, once its tables have been asked for.
 * @param {DomainActor} domain
 */
export async function incursionView(domain) {
  await incursionSet.load();
  const { incursions, encounters } = domain.system;
  const odds = oddsOf(domain);
  const territoryName = (/** @type {string} */ key) => loc(`territory.${key}`);
  return {
    blank: tablesNow().reaction.length > 0 ? "" : loc("blank"),
    periodic: incursions.method === "periodic",
    odds: oddsText(domain, odds),
    secured: loc(odds.secured ? "secured" : "unsecured"),
    workedHexes: odds.workedHexes,
    workedChance: odds.workedChance ?? "",
    workedEvery: odds.workedEvery,
    methodOptions: options(METHODS, (key) => loc(`method.${key}`), incursions.method),
    borderOptions: options(BORDERS, (key) => loc(`borders.${key}`), incursions.borders, loc("borders.safe")),
    territoryOptions: options(TERRITORIES, territoryName, incursions.classification, odds.workedTerritory ? loc("worked", { name: territoryName(odds.workedTerritory) }) : "—"),
    terrainOptions: options(Object.keys(ENCOUNTER_TERRAINS), (key) => game.i18n.localize(ENCOUNTER_TERRAINS[/** @type {keyof typeof ENCOUNTER_TERRAINS} */ (key)].label), incursions.terrain, "—"),
    rows: encounters.map((row, index) => groupView(domain, row, index)),
  };
}

/* ------------------------- the boards ------------------------- */

/**
 * One labelled control of a board, with a line under it.
 * @param {string} name
 * @param {string} control
 * @param {string} [hint]
 */
const field = (name, control, hint = "") => `<div class="form-group"><label for="incursion-${name}">${esc(loc(`board.${name}`))}</label>
  ${control}${hint ? `<p class="hint">${esc(hint)}</p>` : ""}</div>`;
/**
 * @param {string} name
 * @param {string | number | null} value
 * @param {string} [placeholder]
 */
const numberBox = (name, value, placeholder = "") => `<input type="number" id="incursion-${name}" name="${name}" step="any" value="${esc(String(value ?? ""))}" placeholder="${esc(placeholder)}">`;
/**
 * @param {string} name
 * @param {string} value
 */
const textBox = (name, value) => `<input type="text" id="incursion-${name}" name="${name}" value="${esc(value)}">`;

/**
 * What a throw for encounters is to throw against, and what is to come of it where a hand says.
 * @param {DomainActor} domain
 * @returns {Promise<Said | null>} null when nothing is to be thrown
 */
async function askIncursions(domain) {
  const { chance, every } = oddsOf(domain);
  const periodic = domain.system.incursions.method === "periodic";
  const rolled = loc("board.rolled");
  const rarities = [`<option value="">${esc(rolled)}</option>`, ...RARITIES.map((key) => `<option value="${key}">${esc(loc(`rarity.${key}`))}</option>`)].join("");
  const odds = periodic ? field("every", textBox("every", every), loc("board.everyHint")) : `${field("days", numberBox("days", daysOwed(domain)), loc("board.daysHint"))}${field("chance", numberBox("chance", chance))}`;
  return askBoard({
    title: loc("card.throwTitle"),
    content: `${odds}${field("come", numberBox("come", null, rolled), loc("board.comeHint"))}
      ${field("rarity", `<select id="incursion-rarity" name="rarity">${rarities}</select>`)}
      ${field("creature", textBox("creature", ""), loc("board.creatureHint"))}${field("count", numberBox("count", null, rolled))}`,
    read: (valueOf) => {
      const words = (/** @type {string} */ name) => {
        const typed = valueOf(name);
        return typeof typed === "string" ? typed.trim() : "";
      };
      return {
        come: numOrNull(valueOf("come")), rarity: words("rarity"), creature: words("creature"), count: numOrNull(valueOf("count")),
        ...(periodic ? { every: words("every") } : { days: numOrNull(valueOf("days")), chance: numOrNull(valueOf("chance")) }),
      };
    },
    save: async (/** @type {Said} */ said) => {
      await domain.update(/** @type {never} */ (periodic ? { "system.incursions.every": said.every ?? "" } : { "system.incursions.chance": said.chance ?? null }));
    },
  });
}

/**
 * The board of a reconnaissance: each modifier of the page, and what it is worth to either side.
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @returns {Promise<Sides | null>}
 */
async function askRecon(domain, row) {
  const { modifiers } = tablesNow();
  const now = reconOf(domain, row);
  const worked = workedRecon(domain, row);
  const names = { ruler: loc("recon.ruler"), monsters: row.name || loc("unnamed") };
  const sides = /** @type {const} */ (["ruler", "monsters"]);
  const lines = [...modifiers, { id: "other", group: "", name: loc("part.other"), value: null }];
  let group = "";
  const body = lines.map(({ id, name, group: under, value }) => {
    const head = under && under !== group ? `<tr><th colspan="4">${esc(under)}</th></tr>` : "";
    group = under;
    const cells = sides.map((side) => `<td class="acks-nums"><input type="number" step="1" name="${side}-${id}" value="${now[side][id] ?? ""}" aria-label="${esc(`${name}: ${names[side]}`)}"></td>`);
    return `${head}<tr><td>${esc(name)}</td><td class="acks-nums">${value ?? "—"}</td>${cells.join("")}</tr>`;
  });
  return askBoard({
    title: loc("card.reconTitle"),
    content: `<p class="hint">${esc(loc("board.reconHint"))}</p><table class="acks-table acks-table--compact"><thead><tr><th>${esc(loc("board.modifier"))}</th><th class="acks-nums">${esc(loc("board.worth"))}</th><th class="acks-nums">${esc(names.ruler)}</th><th class="acks-nums">${esc(names.monsters)}</th></tr></thead><tbody>${body.join("")}</tbody></table>`,
    read: (valueOf) => {
      const read = (/** @type {string} */ side) => Object.fromEntries(lines.map(({ id }) => [id, numOrNull(valueOf(`${side}-${id}`)) ?? 0]));
      return { ruler: read("ruler"), monsters: read("monsters") };
    },
    save: async (/** @type {Sides} */ said) => {
      const kept = sides.flatMap((side) => Object.entries(said[side]).filter(([id, value]) => value !== (worked[side][id] ?? 0)).map(([id, value]) => /** @type {[string, number]} */ ([`${side}-${id}`, value])));
      await writeEncounter(domain, row.id, ({ edits }) => ({ edits: Object.fromEntries([...Object.entries(edits).filter(([key]) => sides.every((side) => !key.startsWith(`${side}-`))), ...kept]) }));
    },
  });
}

/** A saved figure of a raid, among a group's saved figures. */
const RAID_KEY = "raid-";

/**
 * The figures a hand saved for this group's raid.
 * @param {Encounter} row
 * @returns {RaidSaid}
 */
const savedRaid = ({ edits }) => Object.fromEntries(Object.entries(edits).filter(([key]) => key.startsWith(RAID_KEY)).map(([key, value]) => [key.slice(RAID_KEY.length), value]));

/**
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @returns {Promise<RaidSaid | null>}
 */
async function askPillage(domain, row) {
  const saved = savedRaid(row);
  const { troops, needed, days, share, plunder } = raidOf(domain, row, saved.troops ?? null);
  const dice = RAID_DICE.map(([key, from]) => field(key, numberBox(key, saved[key] ?? null, shown(plunder[from]))));
  return askBoard({
    title: loc("card.pillageTitle"),
    content: `<p class="hint">${esc(loc("board.pillageHint"))}</p>${field("troops", numberBox("troops", troops), loc("board.troopsHint", { needed: needed === null ? "—" : gpText(needed), days: shown(days) }))}
      ${field("share", numberBox("share", saved.share ?? null, String(Math.round(share * 100))), loc("board.shareHint"))}${dice.join("")}${field("fled", numberBox("fled", saved["fled"] ?? null), loc("board.fledHint"))}${field("morale", numberBox("morale", saved.morale ?? 0 - (plunder.moralePenalty ?? 0)))}`,
    read: (valueOf) => /** @type {RaidSaid} */ (Object.fromEntries(["troops", "share", "fled", "morale", ...RAID_DICE.map(([key]) => key)].flatMap((key) => {
      const value = numOrNull(valueOf(key));
      return value === null ? [] : [[key, value]];
    }))),
    save: async (/** @type {RaidSaid} */ said) => {
      const kept = Object.entries(said).map(([key, value]) => /** @type {[string, number]} */ ([`${RAID_KEY}${key}`, value ?? 0]));
      await writeEncounter(domain, row.id, ({ edits }) => ({ edits: Object.fromEntries([...Object.entries(edits).filter(([key]) => !key.startsWith(RAID_KEY)), ...kept]) }));
    },
  });
}

/* ------------------------- the presses ------------------------- */

/**
 * @param {DomainActor} domain
 * @param {Event} event
 */
async function runThrow(domain, event) {
  const said = asksBoard(event) ? await askIncursions(domain) : {};
  if (said) await throwIncursions(domain, said);
}
export const pressThrow = incursionSet.command(runThrow);

/**
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {Event} event
 */
async function runReaction(domain, row, event) {
  const parts = reactionOf(domain, row);
  const modifier = parts.reduce((n, part) => n + part.value, 0);
  const edit = await askThrow({ title: loc("card.reactionTitle"), name: row.name || loc("unnamed"), source: partsText(parts), modifier, holder: domain, id: "incursion-reaction", event });
  if (edit) await rollReaction(domain, row, edit);
}
const pressReaction = incursionSet.command(runReaction);

/**
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {Event} event
 */
async function runRecon(domain, row, event) {
  const sides = asksBoard(event) ? await askRecon(domain, row) : reconOf(domain, row);
  if (sides) await rollRecon(domain, row, sides);
}
const pressRecon = incursionSet.command(runRecon);

/**
 * @param {DomainActor} domain
 * @param {Encounter} row
 * @param {Event} event
 */
async function runPillage(domain, row, event) {
  const said = asksBoard(event) ? await askPillage(domain, row) : savedRaid(row);
  if (said) await pillage(domain, row, said);
}
const pressPillage = incursionSet.command(runPillage);

const pressRead = incursionSet.command(readGroup);
const pressUnease = incursionSet.command(layUnease);

/**
 * A press on one group, once what is being typed is kept.
 * @param {(domain: DomainActor, row: Encounter, event: Event) => unknown} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onGroup = (press) => async function pressed(event, target) {
  if (!game.user.isGM) return;
  const id = target.dataset["id"];
  await this.submit();
  const row = this.actor.system.encounters.find((group) => group.id === id);
  if (row) await press(this.actor, row, event);
};

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const INCURSION_ACTIONS = {
  throwIncursions: rollAction(/** @type {(this: Sheet, event: Event) => Promise<void>} */ (async function throwPress(event) {
    if (!game.user.isGM) return;
    await this.submit();
    await pressThrow(this.actor, event);
  })),
  incursionReaction: rollAction(onGroup(pressReaction)),
  incursionRecon: rollAction(onGroup(pressRecon)),
  incursionPillage: rollAction(onGroup(pressPillage)),
  incursionRead: onGroup((domain, row) => pressRead(domain, row)),
  incursionUnease: onGroup((domain, row) => pressUnease(domain, row)),
};

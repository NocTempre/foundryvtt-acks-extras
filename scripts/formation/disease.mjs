// @ts-check
/* global game, Roll */
/**
 * Exposure to a disease (JJ pp. 66, 84): which one it is, the save of everyone
 * exposed, and what a failed save brings after the onset.
 *
 * A click rolls the disease for the whole party; a right click opens the board
 * first, where one is named and those exposed are ticked. The save card is the
 * item runner's (`lib/item-run.mjs`), so each player saves for their own. Its
 * illness is the Judge's to know: a player reads only that the save failed.
 * What is owed later rides the delayed records a poison's onset uses
 * (`lib/delayed-damage.mjs`), and the card's Undo takes them off, for a cure.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { delayedDamageEffectData } from "../lib/delayed-damage.mjs";
import { signed } from "../lib/frame-model.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { bracketRow, optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { lengthSeconds, rolledCount } from "../lib/timed-condition.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { secondsPerDay } from "../lib/world-time.mjs";
import { holdsAbility } from "./ability-bridge.mjs";
import { ENCOUNTER_TERRAINS } from "../lib/encounter-terrains.mjs";
import { ENCOUNTERS_DOC } from "./encounters.mjs";
import { forageThrowers } from "./forage-run.mjs";
import { getPartyActor } from "./formation-model.mjs";
import { isParty } from "./party-record.mjs";
import { formationSets, sayUnloaded } from "./rules.mjs";

/**
 * @typedef {{name: string, saveBonus: number | null, onset: string, onsetUnit: string, lasts: string, lastsUnit: string, margin: number | null}} Disease A row of the disease table; `margin` is how far a failed save misses to be fatal, null for a natural 1 alone.
 * @typedef {{disease: Disease, saveMagical: boolean, exposedAt: number}} DiseaseFacts What the save card holds of its own.
 * @typedef {{id: string, name: string, uuid: string}} Exposed
 * @typedef {import("../lib/capabilities.mjs").AbilityHolder & Exposed & {type: string}} Body
 * @typedef {{type: string, shift: number, result: number | null, who: string[]}} Exposure What the board holds: `type` a disease's name, blank to roll for it, `OWN` for one typed on the card.
 */

const DISEASE_PREFIX = "ACKS-FORMATION.disease";
const loc = makeLoc(DISEASE_PREFIX);

/** The card kind of a disease's save. */
const DISEASE_KIND = "disease";

/** The save a disease calls for, as the actor's sheet keys it. */
const DISEASE_SAVE = "death";

/** The conditions of a body whose illness shows. */
const SYMPTOMS = Object.freeze(["diseased", "incapacitated"]);

/** The board's pick for a disease the table does not hold. */
const OWN = "own";

/** The refusal where the tables did not load. */
const refuseDisease = () => {
  sayUnloaded();
  return false;
};

/** The spans a disease runs for. */
const UNITS = Object.freeze(["day", "week"]);

const DIE = "1d100";

/** A disease with every figure blank, for a Judge's own. */
const BLANK = Object.freeze({ name: "", saveBonus: null, onset: "", onsetUnit: "day", lasts: "", lastsUnit: "day", margin: null });

/**
 * The imported diseases, none until the Judge's copy is read.
 * @returns {(Disease & {min?: number | null, max?: number | null})[]}
 */
const diseases = () => /** @type {{rows?: (Disease & {min?: number | null, max?: number | null})[]} | null} */ (optTable(ENCOUNTERS_DOC, "diseases"))?.rows ?? [];

/**
 * What the country adds to the roll for the disease (JJ p. 66), 0 where neither band of country names it or nothing is imported.
 * @param {string | null | undefined} terrain an `ENCOUNTER_TERRAINS` key
 * @returns {number}
 */
export function countryShift(terrain) {
  const finds = /** @type {Record<string, number> | null} */ (optTable(ENCOUNTERS_DOC, "terrainFinds"));
  const ground = /** @type {Record<string, {ground: string | null}>} */ (ENCOUNTER_TERRAINS)[terrain ?? ""]?.ground;
  if (ground === "swamp" || ground === "jungle") return -(finds?.["plagueWet"] ?? 0);
  return ground === "grassland" || ground === "scrubland" ? finds?.["plagueOpen"] ?? 0 : 0;
}

/**
 * The bodies a disease can reach: everyone in the marching order but a vehicle.
 * `safe` marks a holder of the proficiency that shuts disease out (RR p. 110), who opens unticked.
 * @param {{id: string, name: string}} formation
 * @returns {(Exposed & {safe: boolean})[]}
 */
const bodies = (formation) => /** @type {{actor: Body}[]} */ (/** @type {unknown} */ (forageThrowers(formation)))
  .filter(({ actor }) => actor.type !== `${MODULE_ID}.vehicle`)
  .map(({ actor }) => ({ id: actor.id, name: actor.name, uuid: actor.uuid, safe: holdsAbility(actor, "kw:divineHealth", /^divine health$/iu) }));

/** A board's text field, trimmed; blank for anything else. */
const textOf = (/** @type {unknown} */ said) => (typeof said === "string" ? said.trim() : "");

/**
 * The exposure board.
 * @param {ReturnType<typeof bodies>} party
 * @param {Exposure} opened
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<Exposure | null>}
 */
function askExposure(party, opened, swap) {
  const names = () => [...diseases().map((row) => ({ value: row.name, label: row.name })), { value: OWN, label: loc("own") }];
  const options = () => [{ value: "", label: loc("rollIt") }, ...names()].map(({ value, label }) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
  const ticks = party.map(({ id, name }) => `<div class="form-group"><label for="disease-${id}">${esc(name)}</label><input type="checkbox" id="disease-${id}" name="who-${id}"${opened.who.includes(id) ? " checked" : ""}></div>`).join("");
  return askBoard({
    title: loc("title"),
    tables: { keys: ["encounters.diseases"], swap },
    content: () => [
      `<p class="hint">${esc(loc("boardHint"))}</p>`,
      `<div class="form-group"><label for="disease-type">${esc(loc("type"))}</label><select id="disease-type" name="type">${options()}</select></div>`,
      `<div class="form-group"><label for="disease-shift">${esc(loc("shift"))}</label><input type="number" id="disease-shift" name="shift" step="1" value="${opened.shift}"></div>`,
      `<div class="form-group"><label for="disease-result">${esc(loc("result"))}</label><input type="number" id="disease-result" name="result" min="1" step="1"></div>`,
      ticks,
    ].join(""),
    read: (valueOf) => ({
      type: textOf(valueOf("type")),
      shift: Math.trunc(numOrNull(valueOf("shift")) ?? 0),
      result: numOrNull(valueOf("result")),
      who: party.filter(({ id }) => valueOf(`who-${id}`) === "1").map(({ id }) => id),
    }),
  });
}

/**
 * Which disease it is, with the Judge's row that says how it was come by.
 * @param {Exposure} said
 * @returns {Promise<{disease: Disease, row: import("../lib/roll-card.mjs").RollCardRow | null} | null>} null where nothing is imported to roll on
 */
async function pickDisease({ type, shift, result }) {
  if (type === OWN) return { disease: { ...BLANK }, row: null };
  const table = diseases();
  if (type) {
    const named = table.find((row) => row.name === type);
    return named ? { disease: named, row: { name: named.name, detail: loc("chosen"), total: "—" } } : null;
  }
  if (table.length === 0) return null;
  const roll = result === null ? await new Roll(DIE).evaluate() : null;
  const natural = roll?.total ?? result ?? 0;
  const total = natural + shift;
  const found = /** @type {Disease | null | undefined} */ (bracketRow(table, total));
  if (!found) return null;
  return {
    disease: found,
    row: { name: found.name, detail: shift === 0 ? "" : loc("shifted", { shift: signed(shift) }), trace: roll ? traceLine(roll) : "", changed: roll ? "" : loc("typed"), total, outcome: spans(found) },
  };
}

/**
 * How long a disease takes to show and how long it lasts, in words.
 * @param {Disease} disease
 * @returns {string}
 */
const spans = ({ onset, onsetUnit, lasts, lastsUnit }) => loc("spans", { onset: onset || loc("blank"), onsetUnit: loc(`unit.${onsetUnit}`), lasts: lasts || loc("blank"), lastsUnit: loc(`unit.${lastsUnit}`) });

/**
 * @param {unknown} formation a party, or nothing to expose
 * @param {{event?: unknown, shift?: number}} asked
 * @param {import("../lib/table-swaps.mjs").TableSwap} swap
 * @returns {Promise<boolean>}
 */
async function exposeOn(formation, { event = null, shift = 0 }, swap) {
  if (!isParty(formation)) return false;
  const party = bodies(formation);
  /** @type {Exposure} */
  const opened = { type: "", shift, result: null, who: party.filter(({ safe }) => !safe).map(({ id }) => id) };
  const said = asksBoard(event) ? await askExposure(party, opened, swap) : opened;
  if (!said) return false;
  const picked = await pickDisease(said);
  if (!picked) {
    notifyGuidance("warn", loc("noTable"));
    return false;
  }
  const exposed = party.filter(({ id }) => said.who.includes(id));
  const speaker = getPartyActor(formation) ?? exposed[0];
  if (exposed.length === 0 || !speaker) {
    notifyGuidance("warn", loc("nobody"));
    return false;
  }
  const { postOutcomeCard } = await import("../lib/item-run.mjs");
  /** @type {DiseaseFacts} */
  const facts = { disease: { ...BLANK, ...picked.disease }, saveMagical: false, exposedAt: game.time.worldTime };
  const posted = /** @type {{ok?: boolean} | undefined} */ (await postOutcomeCard({
    kind: DISEASE_KIND,
    title: loc("card.title"),
    subtitle: formation.name,
    subjects: exposed.map(({ uuid, name }) => ({ key: uuid, name })),
    saveName: DISEASE_SAVE,
    saveMod: picked.disease.saveBonus,
    facts,
    speakerActorUuid: speaker.uuid,
  }));
  if (!posted?.ok) {
    notifyGuidance("warn", loc("notPosted"));
    return false;
  }
  if (picked.row) await postToJudges({ content: renderRollCard({ title: loc("title"), subtitle: formation.name, sections: [{ rows: [picked.row] }], lines: [loc("cite")] }) });
  return true;
}

/**
 * @param {unknown} formation
 * @param {{event?: unknown, shift?: number}} [asked]
 */
const expose = (formation, asked = {}) => withSwap((swap) => exposeOn(formation, asked, swap));

/** Expose a party to a disease: pick or roll which, and post the save card; answers whether it was posted. The party's own rules set does not name the document it reads. */
export const exposeParty = /** @type {typeof expose} */ (/** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["encounters"]).command(expose, { refuse: refuseDisease }));

/** What a passed save, or a card with a blank figure, answers. */
const WELL = Object.freeze({ records: [], names: [], life: "raised" });
const NO_FIGURE = Object.freeze({ ...WELL, judge: true, why: "figure" });

/**
 * The writer of the card's Save press. A failed save is infected until the
 * onset, then ill for the disease's length; a natural 1, or a miss by the
 * disease's margin, ends in death (JJ p. 84). Every length is rolled before
 * anything is written.
 * @param {{phase: string, card: DiseaseFacts, saved: boolean, actor: object | null, verdict?: {total?: number, natural?: number, target?: number}}} press
 */
async function diseaseOutcome({ phase, card, saved, actor, verdict = {} }) {
  if (phase !== "verdict" || saved || !actor) return WELL;
  const { disease } = card;
  const onset = await rolledCount(disease.onset);
  const lasts = await rolledCount(disease.lasts);
  const wait = onset === null ? null : lengthSeconds(onset, disease.onsetUnit);
  const run = lasts === null ? null : lengthSeconds(lasts, disease.lastsUnit);
  if (wait === null || run === null) return NO_FIGURE;
  const missed = (verdict.target ?? 0) - (verdict.total ?? Infinity);
  const fatal = verdict.natural === 1 || (disease.margin !== null && missed >= disease.margin);
  const shows = card.exposedAt + wait;
  const owed = { source: loc("illness"), cite: loc("cite") };
  return {
    records: [
      ...SYMPTOMS.map((status) => delayedDamageEffectData({ ...owed, dueAt: shows, state: { status, lasts: String(run / secondsPerDay()), unit: "day" } })),
      ...(fatal ? [delayedDamageEffectData({ ...owed, dueAt: shows + run, state: { status: "dead", lasts: "", unit: "" } })] : []),
    ],
    names: [loc(fatal ? "card.dies" : "card.recovers", { onset: String(onset), onsetUnit: loc(`unit.${disease.onsetUnit}`), lasts: String(lasts), lastsUnit: loc(`unit.${disease.lastsUnit}`) })],
    life: "timed",
  };
}

/**
 * The Judge's change to the disease a card holds, before its saves are made.
 * @param {ChatMessage} message
 */
async function changeCard(message) {
  if (!game.user.isGM) return;
  const { cardOf, patchCard, serialized } = await import("../lib/item-run.mjs");
  const card = /** @type {(DiseaseFacts & {saveMod?: number | null}) | null} */ (cardOf(message.id).card);
  if (!card) return;
  const { disease } = card;
  const row = (/** @type {string} */ key, /** @type {string} */ control) => `<div class="form-group"><label for="disease-${key}">${esc(loc(`field.${key}`))}</label>${control}</div>`;
  const input = (/** @type {string} */ key, /** @type {string} */ type, /** @type {string | number | null | undefined} */ value) => row(key, `<input type="${type}" id="disease-${key}" name="${key}" value="${esc(String(value ?? ""))}">`);
  const unit = (/** @type {"onsetUnit" | "lastsUnit"} */ key) => row(key, `<select id="disease-${key}" name="${key}">${UNITS.map((one) => `<option value="${one}"${one === disease[key] ? " selected" : ""}>${esc(loc(`unit.${one}`))}</option>`).join("")}</select>`);
  const said = /** @type {Disease | null} */ (await askBoard({
    title: loc("changeTitle"),
    content: `<p class="hint">${esc(loc("changeHint"))}</p>${input("name", "text", disease.name)}${input("saveBonus", "number", card.saveMod)}${input("onset", "text", disease.onset)}${unit("onsetUnit")}${input("lasts", "text", disease.lasts)}${unit("lastsUnit")}${input("margin", "number", disease.margin)}`,
    once: { icon: "fa-solid fa-check", label: loc("changeDo") },
    read: (valueOf) => {
      const text = (/** @type {string} */ key) => textOf(valueOf(key));
      const saveBonus = numOrNull(valueOf("saveBonus"));
      return { name: text("name"), saveBonus, onset: text("onset"), onsetUnit: text("onsetUnit"), lasts: text("lasts"), lastsUnit: text("lastsUnit"), margin: numOrNull(valueOf("margin")) };
    },
  }));
  if (!said) return;
  await serialized(message.id, async () => {
    await patchCard(message, { disease: said, saveMod: said.saveBonus });
  });
}

/** What a disease's card draws beyond the common save card. Which disease it is, and how it ends, is the Judge's to tell. */
const VIEW = Object.freeze({
  lines: (/** @type {DiseaseFacts} */ { disease }) => {
    if (!game.user.isGM) return [];
    const fatal = disease.margin === null ? loc("card.fatalOne") : loc("card.fatal", { margin: String(disease.margin) });
    return [disease.name, spans(disease), fatal, loc("cite")].filter(Boolean);
  },
  result: (/** @type {DiseaseFacts} */ _card, /** @type {{state?: string, saved?: boolean, names?: string[]}} */ { state, saved, names }) => (
    state === "applied" && saved === false ? { text: game.user.isGM ? (names ?? []).join(", ") : loc("card.failed") } : null),
  extras: (/** @type {DiseaseFacts} */ _card, /** @type {{state: string}} */ { state }) => (
    game.user.isGM && (state === "open" || state === "undone")
      ? [{ action: "itemRun.kind", label: loc("change"), icon: "fa-solid fa-pen", data: { press: "figures" }, tooltip: loc("changeTip") }]
      : []),
  press: (/** @type {ChatMessage} */ message, /** @type {string} */ name) => (name === "figures" ? changeCard(message) : null),
});

/** Register the card kind's writer and its view. Called once. */
export async function installDisease() {
  const { registerPressOutcome } = await import("../lib/item-run.mjs");
  const { registerOutcomeView } = await import("../lib/item-run-presenter.mjs");
  registerPressOutcome(DISEASE_KIND, diseaseOutcome);
  registerOutcomeView(DISEASE_KIND, VIEW);
}

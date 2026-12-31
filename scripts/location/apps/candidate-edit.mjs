// @ts-check
/* global foundry */
/**
 * The Judge's pen on one market candidate: a row the market's rolls filled in is
 * corrected here before anyone is hired from it. The write goes through the
 * market's chain (`editPlaceList`, op `patchCandidate`), which keeps only the
 * fields a hand may set.
 */
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { editPlaceList } from "../../henchmen/apps/refused.mjs";
import { peopleWage, wageTroopType } from "../../henchmen/rules/wages.mjs";
import { peopleName, troopTitle } from "../../henchmen/spec-label.mjs";
import { PEOPLES, peopleIn } from "../../lib/peoples.mjs";

const CANDIDATE_PREFIX = "ACKS-HENCHMEN.candidate";
const loc = makeLoc(CANDIDATE_PREFIX);

/** The spans a wage may be stated over, as `monthlyWage` converts them. */
const WAGE_UNITS = Object.freeze(["month", "week", "day"]);

/**
 * @typedef {{id: string, name: string, kind: string, quantity: number, age: number | null, level: number | null, classKey: string, occupation: string, wageGp: number | null, wageUnit: string, wageTyped?: boolean, troopType?: string, people?: string}} Candidate
 */

/**
 * One captioned control of the form.
 * @param {string} name
 * @param {string} label
 * @param {string} control
 * @returns {string}
 */
const group = (name, label, control) => `<div class="form-group"><label for="ce-${name}">${esc(label)}</label><div class="form-fields">${control}</div></div>`;

/**
 * @param {string} name
 * @param {string} label
 * @param {string | null} value
 * @returns {string}
 */
const text = (name, label, value) => group(name, label, `<input type="text" id="ce-${name}" name="${name}" value="${esc(value ?? "")}">`);

/**
 * @param {string} name
 * @param {string} label
 * @param {number | null} value
 * @param {{min?: number, step?: string}} [limits]
 * @returns {string}
 */
const figure = (name, label, value, { min = 0, step = "1" } = {}) => group(name, label, `<input type="number" id="ce-${name}" name="${name}" min="${min}" step="${step}" value="${value ?? ""}">`);

/**
 * Whether a candidate answers as a henchman, with a level and a class.
 * @param {Candidate} candidate
 * @returns {boolean}
 */
const isHenchman = (candidate) => candidate.kind.startsWith("henchman");

/**
 * The form of one candidate.
 * @param {Candidate} candidate
 * @returns {string}
 */
function formHtml(candidate) {
  const unit = candidate.wageUnit || "month";
  const units = WAGE_UNITS.map((value) => `<option value="${value}"${value === unit ? " selected" : ""}>${esc(loc(`unit.${value}`))}</option>`).join("");
  const person = candidate.kind === "mercenary" ? [] : [figure("age", loc("age"), candidate.age)];
  const henchman = isHenchman(candidate)
    ? [figure("level", loc("level"), candidate.level), text("classKey", loc("class"), candidate.classKey), text("occupation", loc("occupation"), candidate.occupation)]
    : [];
  const troops = candidate.kind === "mercenary"
    ? [group("people", loc("people"), `<select id="ce-people" name="people">${PEOPLES.map((people) => `<option value="${people}"${people === peopleIn(candidate.people) ? " selected" : ""}>${esc(peopleName(people))}</option>`).join("")}</select>`)]
    : [];
  return [
    text("name", loc("name"), candidate.name),
    ...troops,
    ...person,
    ...henchman,
    figure("quantity", loc("qty"), candidate.quantity, { min: 1 }),
    figure("wageGp", loc("wageField"), candidate.wageGp, { step: "any" }),
    group("wageUnit", loc("wageUnit"), `<select id="ce-wageUnit" name="wageUnit">${units}</select>`),
  ].join("");
}

/**
 * @param {unknown} value
 * @returns {string}
 */
const textOf = (value) => (typeof value === "string" ? value.trim() : "");

/** The fields the form answers in figures; every other is text. */
const FIGURES = new Set(["age", "level", "quantity", "wageGp"]);

/**
 * What a new people brings with it where no hand set it: the troop's name and its wage.
 * @param {Candidate} candidate
 * @param {string} people
 * @param {Record<string, unknown>} changes
 * @returns {Record<string, unknown>}
 */
function ofPeople({ name, troopType = "", people: before, wageTyped }, people, changes) {
  const type = (/** @type {string} */ of) => wageTroopType(troopType, "composite", of);
  const auto = !("name" in changes) && name === troopTitle(type(peopleIn(before)), peopleIn(before));
  return { ...(auto ? { name: troopTitle(type(people), people) } : {}), ...(wageTyped || !troopType ? {} : { tableWage: peopleWage(type(people), people) }) };
}

/**
 * What the form changed against the row it opened on.
 * @param {Candidate} candidate
 * @param {Record<string, unknown>} said
 * @returns {Record<string, unknown>}
 */
function candidateChanges(candidate, said) {
  /** @type {Record<string, unknown>} */
  const held = { ...candidate, wageUnit: candidate.wageUnit || "month", people: peopleIn(candidate.people) };
  /** @type {Record<string, unknown>} */
  const changes = {};
  for (const [key, value] of Object.entries(said)) {
    const answer = FIGURES.has(key) ? numOrNull(value) : textOf(value);
    if (answer !== held[key] && !(key === "quantity" && answer === null)) changes[key] = answer;
  }
  return "people" in changes ? { ...changes, ...ofPeople(candidate, peopleIn(changes["people"]), changes) } : changes;
}

/**
 * What a form's fields hold, by name.
 * @param {HTMLFormElement | null} form
 * @returns {Record<string, unknown>}
 */
function saidIn(form) {
  /** @type {Record<string, unknown>} */
  const said = {};
  if (form) for (const [name, value] of new FormData(form)) said[name] = value;
  return said;
}

/**
 * Ask for a candidate's figures and write what was changed.
 * @param {Actor} location
 * @param {Candidate} candidate
 * @returns {Promise<void>}
 */
export async function openCandidateEdit(location, candidate) {
  /** @type {unknown} */
  const answer = await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("editTitle", { name: candidate.name }), icon: "fa-solid fa-pen" },
    content: formHtml(candidate),
    ok: {
      label: loc("save"),
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => saidIn(button.form),
    },
  });
  if (answer === null || typeof answer !== "object") return;
  const changes = candidateChanges(candidate, { .../** @type {Record<string, unknown>} */ (answer) });
  if (Object.keys(changes).length > 0) await editPlaceList(location, "patchCandidate", { id: candidate.id, changes });
}

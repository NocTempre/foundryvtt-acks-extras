/**
 * What a character can do for a hired unit, read from plain facts: the figure
 * he adds to its morale and the level its personal command turns on (RR 169,
 * RR 171, RR 436), and what he can train (RR 114). Pure: the engine reads the
 * world and tables (`engine/troop-capability.mjs`) and hands the facts here, so
 * a hired officer, a marshal and a player's character are answered by one
 * function and never by three.
 *
 * Every figure here is read or null. A row whose figure is not imported
 * contributes none and the total is then unknown (null), never zero. The
 * parts list each source with its page reference; a part that is offered and
 * not added carries `counted: false`.
 */
import { officerTitle } from "./wages.mjs";

/** The page that prints a mercenary officer's row. */
export const OFFICER_CITE = "RR 171";
/** The page that prints what changes a unit's morale modifier. */
export const MORALE_CITE = "RR 436";
/** The page that prints which troops a Manual of Arms rank trains. */
export const TRAIN_CITE = "RR 114";

/**
 * The role a specialist type id names for a unit: `{role: "officer", title}`
 * for a mercenary officer (the title keys its imported row), `{role:
 * "marshal"}` for a marshal, null for any other id. Which ids name which role
 * is code, as it is for `specialistMorale`.
 * @param {string} specialistType
 * @returns {{role: "officer", title: string}|{role: "marshal"}|null}
 */
export function roleOfType(specialistType) {
  const title = officerTitle(specialistType);
  if (title) return { role: "officer", title };
  if (/^marshal/i.test(String(specialistType ?? ""))) return { role: "marshal" };
  return null;
}

const whole = (v) => (Number.isInteger(v) ? v : null);

/**
 * Whether a capability's `command` is one a unit can be given as its officer:
 * there is one, and it is not a marshal's, who commands no troops of his own
 * (`leads: false`). The one test the Officer select and the hire's own check
 * both ask, so neither reads a specialist type.
 * @param {{leads?: boolean}|null|undefined} command a capability's `command`
 * @returns {boolean}
 */
export const leadsUnit = (command) => !!command && command.leads !== false;

/**
 * A mercenary officer's command: the imported row's level and morale
 * modifier, with his Charisma modifier added where his scores were rolled.
 * His proficiencies are not added: the row already embodies them (RR 171). The
 * level is the row's alone: where it reads none the command has no level, and
 * the unit is led by its employer.
 * @param {{row: object|null, chaMod: number|null}} facts `chaMod` is null where no scores were rolled
 * @param {(key: string) => string} say
 */
function officerCommand({ row, chaMod }, say) {
  const rowFigure = whole(row?.moraleModifier);
  const parts = [{ label: say("officerRow"), value: rowFigure, cite: OFFICER_CITE, counted: true }];
  if (whole(chaMod) !== null) parts.push({ label: say("charisma"), value: chaMod, cite: MORALE_CITE, counted: true });
  return {
    level: whole(row?.level),
    moraleBonus: rowFigure === null ? null : rowFigure + (whole(chaMod) ?? 0),
    parts,
  };
}

/**
 * A character's command: his level, and Charisma plus the counted rows of the
 * powers that raise hirelings' morale. A situational row is listed and never
 * added, as is a power named with no figure imported.
 * @param {{level: number|null, chaMod: number|null, modifiers: {label: string, value: number, situational?: boolean, condition?: string|null}[], unvalued: string[]}} facts
 * @param {(key: string) => string} say
 */
function characterCommand({ level, chaMod, modifiers, unvalued }, say) {
  const parts = [];
  if (whole(chaMod) !== null) parts.push({ label: say("charisma"), value: chaMod, cite: MORALE_CITE, counted: true });
  for (const m of modifiers ?? []) {
    parts.push({ label: m.label, value: m.value, cite: MORALE_CITE, counted: !m.situational, ...(m.condition ? { condition: m.condition } : {}) });
  }
  for (const name of unvalued ?? []) parts.push({ label: name, value: null, cite: MORALE_CITE, counted: false });
  const counted = parts.filter((p) => p.counted && Number.isFinite(p.value));
  return {
    level: whole(level),
    moraleBonus: whole(chaMod) === null && !counted.length ? null : counted.reduce((sum, p) => sum + p.value, 0),
    parts,
  };
}

/**
 * What a subject can do for a unit.
 *
 * `facts.kind` names the one source the figures come from: `officer` (a
 * mercenary officer, by his row), `marshal` (leads nobody in person and adds
 * no morale of his own to a unit), `character` (any other character, by his
 * own scores and powers), or anything else for a subject that is none of
 * these (a monster, a market row of another kind), which commands nothing.
 * @param {object} facts
 * @param {"officer"|"marshal"|"character"|"none"} facts.kind
 * @param {number|null} [facts.level] the subject's own level, for `character`
 * @param {number|null} [facts.chaMod] his Charisma modifier, null where he has none to read
 * @param {object|null} [facts.row] the imported mercenary-officer row, for `officer`
 * @param {{label: string, value: number, situational?: boolean, condition?: string|null}[]} [facts.modifiers] the hirelings'-morale rows his powers carry, for `character`
 * @param {string[]} [facts.unvalued] the powers that name the modifier and carry no figure
 * @param {{rank: number}} [facts.train] his Manual of Arms rank, where one is read
 * @param {(key: string) => string} [say] the label of a module-made part, by its key (`officerRow`, `charisma`, `manualOfArms`)
 * @returns {{command: {level: number|null, moraleBonus: number|null, parts: object[], leads?: false}|null, train: {types: string[], max: number|null, parts: object[]}}} a marshal's `command` carries `leads: false` (`leadsUnit`)
 */
export function capabilityOf(facts = {}, say = (key) => key) {
  let command = null;
  if (facts.kind === "officer") command = officerCommand({ row: facts.row ?? null, chaMod: facts.chaMod ?? null }, say);
  else if (facts.kind === "marshal") command = { level: null, moraleBonus: null, parts: [], leads: false };
  else if (facts.kind === "character") command = characterCommand({ level: facts.level ?? null, chaMod: facts.chaMod ?? null, modifiers: facts.modifiers, unvalued: facts.unvalued }, say);
  const rank = whole(facts.train?.rank);
  const parts = rank ? [{ label: say("manualOfArms"), value: rank, cite: TRAIN_CITE, counted: true }] : [];
  return { command, train: { types: [], max: null, parts } };
}

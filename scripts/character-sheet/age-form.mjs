/**
 * A character's age on the sheet (RR p. 19): the age tag under the portrait
 * with its category, and the Age row and Age group the Edit Tags dialog draws
 * between the title and the fate points. The row's die rolls the class's
 * `startingAge` into the box (`classes/starting-age.mjs`); the group's Race
 * select writes `flags["acks-extras"].vitals.race`, the race whose row of the
 * imported Character Aging table the character reads (`lib/aging.mjs`), and its
 * Birthday row (a month of the world's calendar by its own name, and a day) the
 * date the world clock raises the age on (`birthday.mjs`). Under it, on a
 * Judge's seat and while an old-age save is scheduled, the Next old age save row
 * sets that save's date the same way (`setOldAgeDue`).
 * Nothing printed is held here: the category's years are the imported row's,
 * and with nothing imported the tag keeps its plain text with the page
 * reference as its tooltip and the race select offers only its blank option.
 *
 * Builds strings and plain objects only, so the lang lookups resolve at call
 * time and nothing here needs a Foundry global beyond `game` (`i18n`, and the
 * clock a new birthday is counted from). A tag is a
 * `{label, tip, cls, action?}` object that `templates/lib/frame/about.hbs`
 * draws. The age tag's file also words the age effect's Effects row
 * (`age-effect.mjs` writes the effect).
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { raceItems } from "../classes/builder.mjs";
import { rollStartingAge } from "../classes/starting-age.mjs";
import { classRaceOf } from "../lib/actor-read.mjs";
import { AGE_CATEGORIES, AGING_DOC, OPEN_END, ageCategoryOf, agingRow } from "../lib/aging.mjs";
import { dateLabel, dateOfYearOf, dateOnOrAfter, monthCalendar, monthMaxDaysOf } from "../lib/world-time.mjs";
import { BIRTHDAY_PATH, birthdayOf, birthdayUpdate } from "./birthday.mjs";
import { agingPage, oldAgeStateOf, oldAgeTagOf } from "./old-age.mjs";
import { dueOf, scheduledSave } from "./old-age-schedule.mjs";
import { AGE_EFFECT_FLAG, ageEffectState } from "./age-effect.mjs";
import { optTable } from "../lib/tables.mjs";
import { elementOf, escape as esc, makeLoc, toNum as num, unset } from "../lib/util.mjs";
import { VITALS_FLAG, vitalsOf } from "../lib/vitals.mjs";
import { row } from "./vitals-form.mjs";

const loc = makeLoc(LANG);

/** The race keys the Character Aging table has rows for, in the order the Race select lists them. */
export const AGING_RACES = Object.freeze(["human", "dwarf", "elf", "beastman", "people1", "people2"]);

/** The class on the age tag. */
const AGE_TAG = "acks-extras-age-tag";

/** The class the tag wears while the character's age effect is missing or does not carry the figures read now: dashed. */
const AGE_TAG_UNWRITTEN = "acks-extras-age-tag--unwritten";

/** The sheet action a press on the age tag runs (`sheet.mjs` names it in its `actions`). */
const WRITE_AGE_ACTION = "writeAge";

/** The Character Aging table is imported when it has a row to read. */
const tableImported = () => agingRow("human") !== null;

/**
 * A race key's name: the name of the imported race document that carries the
 * key where one is held (the two peoples the book names itself), else the
 * module's own word for the key; an unknown key is shown as it is.
 */
export function raceLabel(key) {
  const held = raceItems().find((item) => String(item.system?.key ?? "").toLowerCase() === key)?.name;
  if (held && (key === "people1" || key === "people2")) return String(held);
  return AGING_RACES.includes(key) ? loc(`aging.raceName.${key}`) : String(key);
}

/** One race's row is usable when the table holds it as an object of categories. */
const hasRow = (table, race) => Boolean(table?.[race]) && typeof table[race] === "object" && !Array.isArray(table[race]);

/**
 * The race a character's age is read against and where it came from:
 * `{race, source}`, the source `stated` (the vitals' own), `class` (the race
 * its class implies) or `human` (nothing stated, or the table has no row for
 * the race, which reads as the human row).
 */
function raceRead(actor) {
  const stated = vitalsOf(actor).race;
  const implied = classRaceOf(actor);
  const race = stated || implied;
  if (!race || !hasRow(optTable(AGING_DOC, "characterAging"), race)) return { race: "human", source: "human" };
  return { race, source: stated ? "stated" : "class" };
}

/** A category's years as words: its first to its last year, or its first and over where the band is open. */
function spanText([first, last]) {
  return Number(last) >= OPEN_END ? loc("aging.span.from", { first }) : loc("aging.span.between", { first, last });
}

/** The icon the age tag wears while an old-age Death save is owed. */
const OWED_ICON = "fa-solid fa-hourglass-half acks-extras-gi--hourglass";

/**
 * The lines the age tag's tooltip adds for the old-age schedule: the save owed
 * with its date and the window it was rolled by, and the save ahead.
 */
function oldAgeLines(tag) {
  const lines = [];
  const owed = tag.owed;
  if (owed) {
    const rolled = { months: owed.months, age: owed.age };
    const due = dueOf(owed);
    if (owed.dueSet) lines.push(loc("oldAge.tip.owedSet", { date: dateLabel(due), was: Number.isFinite(owed.dueAt) ? dateLabel(owed.dueAt) : "—", ...rolled, cite: agingPage() }));
    else lines.push(due !== null ? loc("oldAge.tip.owed", { date: dateLabel(due), ...rolled, cite: agingPage() }) : loc("oldAge.tip.owedUndated", { ...rolled, cite: agingPage() }));
  }
  const next = tag.next;
  if (next?.key === "last") lines.push(loc("oldAge.tip.nextLast", { age: next.age }));
  else if (next) {
    const category = loc(`aging.category.${next.key}`);
    lines.push(next.con === null ? loc("oldAge.tip.nextOpen", { category, first: next.first }) : loc("oldAge.tip.next", { age: next.age, category, first: next.first, con: next.con }));
  }
  return lines;
}

/**
 * The age tag. With the Character Aging table imported and an age above zero
 * stated it reads `Age 41 · Middle Aged` and its tooltip names the category's
 * first and last year for the character's race, the race and where it was
 * read from, and the page. Where the seat owns the character and the age
 * adjustments are imported it is also a button that writes the age effect now
 * (`writeAge`), its tooltip saying so; it is dashed while the effect is missing
 * or does not carry what the age and the tables give. It wears an hourglass
 * while an old-age Death save is owed, its tooltip then naming the save, its
 * date and the save ahead (`old-age.mjs`), and once the Judge has marked the
 * character dead of old age it reads `Age 91 · Died of old age`, no longer a
 * button. Otherwise it is the plain `Age n` tag with the page
 * reference alone as its tooltip; a blank or zero age counts as unstated.
 * @param {object} actor
 * @returns {{label: string, tip: string, cls: string, action?: string}}
 */
export function ageTag(actor) {
  const stated = num(actor.system?.details?.age);
  const plain = { label: loc("art.age", { n: stated }), tip: agingPage(), cls: AGE_TAG };
  const died = oldAgeTagOf(actor, null, stated).dead;
  if (died) return { label: loc("art.ageDied", { n: stated }), tip: loc(died.failed ? "oldAge.tip.dead" : "oldAge.tip.deadUnrolled", { date: dateLabel(died.at), cite: agingPage() }), cls: AGE_TAG };
  if (!(stated > 0)) return plain;
  const { race, source } = raceRead(actor);
  const band = agingRow(race);
  const index = ageCategoryOf(band, stated);
  const key = AGE_CATEGORIES[index];
  if (index === null || !Array.isArray(band[key])) return plain;
  const category = loc(`aging.category.${key}`);
  const state = ageEffectState(actor);
  const press = Boolean(actor.isOwner) && state !== null;
  const old = oldAgeTagOf(actor, band, stated);
  return {
    label: loc("art.ageCategory", { n: stated, category }),
    cls: state?.stale ? `${AGE_TAG} ${AGE_TAG_UNWRITTEN}` : AGE_TAG,
    ...(old.owed ? { icon: OWED_ICON } : {}),
    ...(press ? { action: WRITE_AGE_ACTION } : {}),
    tip: [
      loc("aging.tip.category", { category, span: spanText(band[key]) }),
      loc("aging.tip.race", { race: raceLabel(race), from: loc(`aging.from.${source}`) }),
      agingPage(),
      ...(press ? [loc("aging.tip.press")] : []),
      ...oldAgeLines(old),
    ].join(" · "),
  };
}

/** A score's change as the Effects row writes it: `STR −1`, `CON +1`. */
const changeText = (score, delta) => `${loc(`pdf.score.${score}`)} ${delta < 0 ? "−" : "+"}${Math.abs(delta)}`;

/** The scores an age effect changes, as `STR −1 · DEX −1`; a line saying every score is held where it changes none. */
export function ageEffectLine(effect) {
  const parts = (effect.changes ?? [])
    .map((c) => [(/^system\.scores\.(\w+)\.value$/.exec(String(c.key)))?.[1], Number(c.value)])
    .filter(([score, delta]) => score && Number.isFinite(delta) && delta !== 0)
    .map(([score, delta]) => changeText(score, delta));
  return parts.length ? parts.join(" · ") : loc("aging.effect.allHeld");
}

/**
 * The age effect's tooltip on the Effects tab: the category and the race it was
 * read for, that its changes are the running total of the age adjustments (the
 * page), each score's change, and for every score a bound held the bound and
 * where it held it. Read from the effect's own record, so it needs neither the
 * class nor the tables.
 * @param {object} effect the age effect
 * @returns {string}
 */
export function ageEffectTip(effect) {
  const record = effect.getFlag?.(MODULE_ID, AGE_EFFECT_FLAG) ?? {};
  const category = AGE_CATEGORIES.includes(record.category) ? loc(`aging.category.${record.category}`) : "";
  const held = (Array.isArray(record.held) ? record.held : []).map((h) =>
    h.by === "class"
      ? loc("aging.effect.tip.heldClass", { score: loc(`pdf.score.${h.score}`), at: h.at, class: h.name || loc("aging.effect.tip.classWord") })
      : loc("aging.effect.tip.heldFloor", { score: loc(`pdf.score.${h.score}`), at: h.at }),
  );
  return [
    loc("aging.effect.tip.category", { category }),
    loc("aging.effect.tip.race", { race: raceLabel(record.race ?? "human") }),
    loc("aging.effect.tip.total", { cite: agingPage(), changes: ageEffectLine(effect) }),
    ...held,
  ].join(" · ");
}

/** The month select's and day box's names in the form; `readAge` and `readOldAgeDue` read them. */
const BIRTHDAY_MONTH = "birthdayMonth";
const BIRTHDAY_DAY = "birthdayDay";
const DUE_MONTH = "oldAgeDueMonth";
const DUE_DAY = "oldAgeDueDay";

/** A month of the calendar by its own name, a numbered month where it states none. */
const monthName = (month, index) => (month?.name ? game.i18n.localize(month.name) : loc("aging.birthday.monthN", { n: index + 1 }));

/**
 * A date row's two controls over the world calendar: a month select listing its
 * months by their own names after a blank option, and a day box. `shown` (the
 * date as the calendar's own components, or null) is selected, a month past the
 * calendar's last as its last month and a day past the month's most as its last
 * day; each option carries the month's most days, which bound the day box
 * (`wireAge`).
 */
function dateControls(cal, id, { shown, none, monthField, dayField, monthLabel, dayLabel }) {
  const months = cal.months.values;
  const longest = monthMaxDaysOf(cal);
  const held = shown ? { ...shown, month: Math.min(shown.month, months.length - 1) } : null;
  const options = [`<option value=""${held ? "" : " selected"}>${esc(none)}</option>`]
    .concat(months.map((m, i) => `<option value="${i}" data-days="${longest[i]}"${held?.month === i ? " selected" : ""}>${esc(monthName(m, i))}</option>`))
    .join("");
  const max = held ? longest[held.month] : Math.max(...longest);
  return `<select id="${id}" name="${monthField}" aria-label="${esc(monthLabel)}">${options}</select>`
    + `<input class="acks-input acks-extras-birthday-day" type="number" name="${dayField}" min="1" max="${max}" step="1" value="${held ? Math.min(held.day + 1, max) : ""}" aria-label="${esc(dayLabel)}">`;
}

/**
 * The Birthday row: the date controls with the stored date shown, the flag
 * itself untouched where it is clamped. With no usable calendar the row says so
 * in one line and offers no field.
 */
function birthdayRow(actor, id) {
  const cal = monthCalendar();
  const label = loc("aging.field.birthday");
  if (!cal) return `<div class="form-group"><label>${esc(label)}</label><p class="hint acks-extras-age-none">${esc(loc("aging.birthday.noCalendar"))}</p></div>`;
  const control = dateControls(cal, id, { shown: birthdayOf(actor), none: loc("aging.birthday.none"), monthField: BIRTHDAY_MONTH, dayField: BIRTHDAY_DAY, monthLabel: loc("aging.birthday.month"), dayLabel: loc("aging.birthday.day") });
  return row(id, label, control, loc("aging.birthday.hint"));
}

/**
 * The old-age save the Next old age save row sets the date of, or null where
 * there is none to set: this seat is not a Judge's, the world has no usable
 * calendar, or no save is scheduled (owed, its card not yet posted, and dated).
 * @param {object} actor
 * @returns {(object & {id: string})|null}
 */
function dueSaveOf(actor) {
  if (!game.user?.isGM || !monthCalendar()) return null;
  const save = scheduledSave(oldAgeStateOf(actor));
  return save && dueOf(save) !== null ? save : null;
}

/**
 * The Next old age save row, as markup: the date controls showing the date the
 * save falls due, which a Judge's change replaces until that save is answered.
 * Empty where `dueSaveOf` finds no save.
 */
function dueRow(actor, id) {
  const save = dueSaveOf(actor);
  if (!save) return "";
  const cal = monthCalendar();
  const control = dateControls(cal, id, { shown: dateOfYearOf(dueOf(save), cal), none: loc("aging.oldAgeDue.none"), monthField: DUE_MONTH, dayField: DUE_DAY, monthLabel: loc("aging.oldAgeDue.month"), dayLabel: loc("aging.oldAgeDue.day") });
  const hint = save.dueSet ? loc("aging.oldAgeDue.hintSet", { was: Number.isFinite(save.dueSet.was) ? dateLabel(save.dueSet.was) : "—" }) : loc("aging.oldAgeDue.hint");
  return row(id, loc("aging.field.oldAgeDue"), control, hint);
}

/** The race keys the select offers: all six where the table is imported, none where it is not. */
const offeredRaces = () => (tableImported() ? AGING_RACES : []);

/**
 * The Age row and the Age group of the Edit Tags dialog, as markup, apart so
 * the fate points can sit between them. The row is the Age number with a die
 * that rolls the class's starting age, disabled with a line saying why where
 * `cls` carries no formula; the group holds Race, whose blank option names the
 * race the class gives, Birthday under it and, on a Judge's seat while an
 * old-age save is scheduled, Next old age save. `seed` makes the ids unique to the window.
 * @param {object} actor
 * @param {string} seed
 * @param {{cls: object|null, formula: string}} starting the actor's class and its starting age formula, "" where none
 * @returns {{row: string, group: string}}
 */
export function ageFields(actor, seed, { cls, formula }) {
  const id = (name) => `acks-extras-age-${seed}-${name}`;
  const age = actor.system?.details?.age;
  const why = cls ? loc("aging.roll.none", { class: cls.name }) : loc("aging.roll.noClass");
  const tip = formula ? loc("aging.roll.tip", { formula }) : why;
  const note = formula ? "" : `<p class="hint acks-extras-age-none">${esc(why)}</p>`;
  const roll = `<button type="button" class="acks-extras-age-roll" data-age-roll data-formula="${esc(formula)}" aria-label="${esc(tip)}"${formula ? ` data-tooltip-text="${esc(tip)}"` : " disabled"}>`
    + `<i class="fa-solid fa-dice" inert></i></button>`;
  const ageRow = `<div class="form-group"><label for="${id("age")}">${esc(game.i18n.localize("ACKS.details.age"))}</label>`
    + `<div class="form-fields"><input class="acks-input" id="${id("age")}" type="number" name="age" value="${esc(String(age ?? ""))}">${roll}</div>${note}</div>`;

  const stated = vitalsOf(actor).race;
  const offered = offeredRaces();
  const options = [`<option value=""${offered.includes(stated) ? "" : " selected"}>${esc(loc("aging.race.fromClass", { race: raceLabel(classRaceOf(actor) || "human") }))}</option>`]
    .concat(offered.map((key) => `<option value="${key}"${key === stated ? " selected" : ""}>${esc(raceLabel(key))}</option>`))
    .join("");
  const raceRow = row(id("race"), loc("aging.field.race"), `<select id="${id("race")}" name="race">${options}</select>`, loc("aging.race.hint", { cite: agingPage() }));
  return { row: ageRow, group: `<fieldset class="acks-extras-vitals-group"><legend>${esc(loc("aging.group"))}</legend>${raceRow}${birthdayRow(actor, id("birthday"))}${dueRow(actor, id("due"))}</fieldset>` };
}

/**
 * Wires what `ageFields` drew: a press on the die rolls the starting age it
 * carries, posts the roll to chat and puts the result in the Age box, which the
 * dialog's Save writes (the button stays disabled while the roll is out); and
 * each date row's month sets the most its day box takes.
 */
export function wireAge(element, actor) {
  const root = elementOf(element);
  for (const [monthField, dayField] of [[BIRTHDAY_MONTH, BIRTHDAY_DAY], [DUE_MONTH, DUE_DAY]]) {
    const month = root?.querySelector(`[name="${monthField}"]`);
    const day = root?.querySelector(`[name="${dayField}"]`);
    if (!month || !day) continue;
    month.addEventListener("change", () => {
      const days = Number(month.selectedOptions?.[0]?.dataset?.days);
      if (days > 0) day.max = String(days);
    });
  }
  const button = root?.querySelector("[data-age-roll]");
  const box = root?.querySelector('[name="age"]');
  const formula = button?.dataset.formula;
  if (!button || !box || !formula) return;
  const roll = async () => {
    button.disabled = true;
    try {
      const age = await rollStartingAge(actor, formula);
      if (age !== null) box.value = String(age);
    } finally {
      button.disabled = false;
    }
  };
  button.addEventListener("click", () => {
    void roll();
  });
}

/** The update data for the Race select (`readAge`). */
function raceChange(elements, actor) {
  const stated = vitalsOf(actor).race;
  const picked = elements.race?.value ?? "";
  const key = `flags.${MODULE_ID}.${VITALS_FLAG}.race`;
  if (picked === stated) return {};
  if (picked) return { [key]: picked };
  return offeredRaces().includes(stated) ? { [key]: unset() } : {};
}

/**
 * The update data for the Birthday row (`readAge`). The month's index and the
 * day, less one, are the calendar's own components (`birthday.mjs`); a month
 * with no day typed reads as its first and a day is kept inside the month's
 * most days. A blank month removes the birthday, which is a character that does
 * not age by the clock. Nothing is written where the row offered no field, for
 * a date the form still shows unchanged (so an age-only save leaves the
 * watermark where it is; a stored day past its month's length shows as the
 * month's last day and a stored month past the calendar's last as its last
 * month, and neither is changed by it). A new date is counted from now.
 */
function birthdayChange(elements, actor) {
  const cal = monthCalendar();
  if (!elements[BIRTHDAY_MONTH] || !cal) return {};
  const stored = birthdayOf(actor);
  const picked = elements[BIRTHDAY_MONTH].value;
  if (picked === "") return stored ? { [BIRTHDAY_PATH]: unset() } : {};
  const month = Number(picked);
  const most = monthMaxDaysOf(cal)[month];
  if (!Number.isInteger(month) || !(most > 0)) return {};
  const typed = Math.floor(Number(elements[BIRTHDAY_DAY]?.value));
  const day = Math.min(Math.max(Number.isFinite(typed) ? typed : 1, 1), most) - 1;
  const storedMonth = stored ? Math.min(stored.month, cal.months.values.length - 1) : null;
  if (stored && storedMonth === month && Math.min(stored.day, most - 1) === day) return {};
  return birthdayUpdate({ month, day }, game.time.worldTime);
}

/**
 * The update data for the Age group: the Race select's, set under
 * `flags["acks-extras"].vitals` or removed where the select is blank (a stored
 * race the select does not offer, because the table is not imported or the key
 * is outside the six, is kept while the select reads blank, and an unchanged
 * race writes nothing), and the Birthday row's.
 * @param {object} elements the form's `elements`
 */
export function readAge(elements, actor) {
  return { ...raceChange(elements, actor), ...birthdayChange(elements, actor) };
}

/**
 * What the Next old age save row asks for: `{id, at}` for `setOldAgeDue`, or
 * null where the row asks for nothing (no row was drawn, the date is the one it
 * showed, or the date typed is not one the calendar has). The month's index and
 * the day, less one, are the calendar's own components; the date is read as the
 * first such day not before today. A blank month, or the date the window gave,
 * asks to remove the Judge's date (`at` null) where one is set.
 * @param {object} elements the form's `elements`
 * @param {object} actor
 * @returns {{id: string, at: number|null}|null}
 */
export function readOldAgeDue(elements, actor) {
  const save = elements[DUE_MONTH] ? dueSaveOf(actor) : null;
  const cal = monthCalendar();
  if (!save || !cal) return null;
  const clear = save.dueSet ? { id: save.id, at: null } : null;
  const picked = elements[DUE_MONTH].value;
  if (picked === "") return clear;
  const month = Number(picked);
  const most = monthMaxDaysOf(cal)[month];
  if (!Number.isInteger(month) || !(most > 0)) return null;
  const typed = Math.floor(Number(elements[DUE_DAY]?.value));
  const day = Math.min(Math.max(Number.isFinite(typed) ? typed : 1, 1), most) - 1;
  const held = dateOfYearOf(dueOf(save), cal);
  if (held && held.month === month && held.day === day) return null;
  const at = dateOnOrAfter(game.time.worldTime, { month, day });
  if (at === null) return null;
  return dateLabel(at) === dateLabel(save.dueAt) ? clear : { id: save.id, at };
}

/**
 * A character's homeland, size, weight and height on the sheet (RR ch. 1,
 * Homeland p. 18 and Size & Weight p. 20): the tags under the portrait and the
 * two groups the Edit Tags dialog adds below its four fields. Reads and writes
 * `flags["acks-extras"].vitals` through `lib/vitals.mjs`; the homeland tag's
 * tooltip names the language the people is paired with, resolved by
 * `classes/languages.mjs`; the size bands come
 * from `monsters/sizes.mjs`, the man-sized body weight from `lib/capacity.mjs`
 * and the peoples from the imported `people.cultures` table. Nothing printed is
 * held here: with nothing imported a figure's slot shows its page reference
 * alone, and no stand-in figure is written.
 *
 * A stated weight outside the band of the size beside it is a warning and is
 * never a refusal: the dialog shows it as the figure is typed and still saves
 * it. A tag is a `{label, tip, cls?, icon?, srNote?}` object that
 * `templates/lib/frame/rails.hbs` draws beside the plain-string tags.
 *
 * Builds strings and plain objects only, so the lang lookups resolve at call
 * time and nothing here needs a Foundry global beyond `game.i18n`.
 */
import { LANG, MODULE_ID } from "./constants.mjs";
import { SIZES } from "../monsters/config.mjs";
import { sizeBandsCite, sizeHeightBand, sizeWeightBand, weightOutsideBand } from "../monsters/sizes.mjs";
import { sizeKeyOf } from "../lib/actor-read.mjs";
import { riderBody6, riderBodyTip } from "../lib/capacity.mjs";
import { STONE } from "../lib/item-model.mjs";
import { citeOf, optOrigin, optTable } from "../lib/tables.mjs";
import { elementOf, escape as esc, makeLoc } from "../lib/util.mjs";
import { VITALS_FLAG, homelandLanguageRef, homelandOf, vitalsOf } from "../lib/vitals.mjs";
import { resolveHomelandLanguage } from "../classes/languages.mjs";

const loc = makeLoc(LANG);

/** The people table's document and table ids. */
const PEOPLE_DOC = "people";
const CULTURES_TABLE = "cultures";

/** A figure as shown: at most two decimals, no trailing zeros. */
const fig = (n) => String(Math.round(n * 100) / 100);

/** A size key's label, in the module's existing size vocabulary. */
export const sizeLabel = (key) => game.i18n.localize(SIZES[key]?.label ?? key);

/** A word with case, accents and everything but letters and digits folded away. */
const fold = (word) => String(word ?? "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

/**
 * The size category a written word names: a size key or a size's label as the
 * sheet shows it, case and punctuation folded ("man sized" is Man-Sized). Null
 * for a blank or for text that names no category.
 */
export function sizeKeyOfText(text) {
  const word = fold(text);
  if (!word) return null;
  return Object.keys(SIZES).find((key) => fold(key) === word || fold(sizeLabel(key)) === word) ?? null;
}

/** The page the size bands were read from, else the page the module ships as the citation. */
const sizePage = () => sizeBandsCite() ?? loc("vitals.page.size");

/**
 * The peoples the world imported as `[{id, label}]`, each labelled with its
 * imported row's name; empty where nothing is imported.
 */
export function peopleRows() {
  const list = optTable(PEOPLE_DOC, CULTURES_TABLE)?.list;
  if (!list || typeof list !== "object") return [];
  return Object.entries(list)
    .filter(([, row]) => row && typeof row === "object")
    .map(([id, row]) => ({ id, label: String(row.label ?? id) }));
}

/** One end-bounded band as words: `{min, max, minExclusive, maxExclusive}` to "a to b", "a or more", "less than b" and so on. */
function rangeText(band) {
  const { min, max, minExclusive, maxExclusive } = band;
  if (min !== null && max !== null) return loc("vitals.range.between", { min: fig(min), max: fig(max) });
  if (min !== null) return loc(minExclusive ? "vitals.range.over" : "vitals.range.atLeast", { min: fig(min) });
  if (max !== null) return loc(maxExclusive ? "vitals.range.under" : "vitals.range.atMost", { max: fig(max) });
  return "";
}

/**
 * A size's band as words, `{weight} stone, {height} ft tall`, either half left
 * out where it is not imported; the empty string where neither is.
 */
function bandParts(sizeKey) {
  const weight = sizeWeightBand(sizeKey);
  const height = sizeHeightBand(sizeKey);
  return [
    weight ? loc("vitals.band.weight", { range: rangeText(weight) }) : "",
    height ? loc("vitals.band.height", { range: rangeText(height) }) : "",
  ].filter(Boolean).join(", ");
}

/** The band line under the Size select: the band with its page, or the page alone where nothing is imported. */
export function bandLine(sizeKey) {
  const parts = bandParts(sizeKey);
  return parts ? loc("vitals.band.line", { parts, cite: sizePage() }) : loc("vitals.band.page", { cite: sizePage() });
}

/** The warning for a stated weight outside its size's band, or the empty string where it is inside or nothing is imported. */
export function weightWarning(sizeKey, stone) {
  if (weightOutsideBand(sizeKey, stone) !== true) return "";
  return loc("vitals.outside", { n: fig(Number(stone)), size: sizeLabel(sizeKey), cite: sizePage() });
}

/** The man-sized body weight in stone, or null where none is imported. */
function bodyStone() {
  const body6 = riderBody6();
  return body6 === null ? null : body6 / STONE;
}

/** Where a homeland language was matched, in words: the import's key or the Judge's entry. */
export const languageSourceText = (from) => loc(from === "judge" ? "vitals.tip.languageJudge" : "vitals.tip.languageImport");

/**
 * The language a character's homeland people is paired with, `{name, from}`
 * (`from` is `"judge"` or `"import"`), or null where none is stated or the
 * pairing names no language the world holds. Never throws.
 */
export async function homelandLanguageNote(actor) {
  const ref = homelandLanguageRef(actor);
  if (!ref) return null;
  try {
    const doc = await resolveHomelandLanguage(ref);
    return doc?.name ? { name: doc.name, from: ref.from } : null;
  } catch {
    return null;
  }
}

/** The tooltip on a homeland tag: the people with where its name was read, the language it is paired with and where that was matched, then the place as written. */
function homelandTip(label, place, language) {
  if (!label) return loc("vitals.tip.placeOnly");
  const { state, cite } = optOrigin(PEOPLE_DOC, CULTURES_TABLE);
  const from = state === "override" ? loc("vitals.tip.judge") : loc("vitals.tip.read", { cite: cite ?? loc("vitals.page.people") });
  const tongue = language
    ? loc("vitals.tip.language", { language: language.name, cite: loc("vitals.page.homeland"), from: languageSourceText(language.from) })
    : "";
  return [loc("vitals.tip.people", { people: label, from }), tongue, place ? loc("vitals.tip.place") : ""].filter(Boolean).join(" · ");
}

/**
 * The tags the art panel shows after the shipped four, as objects. Homeland
 * (no tag with both parts blank), the size (always: man-sized when unstated),
 * the weight (dashed with the imported body weight when unstated, no tag while
 * that is not imported either, a warning mark outside the band) and the height
 * (no tag when blank). `language` is the homeland's language
 * (`homelandLanguageNote`), which the homeland tag's tooltip names with where
 * it was matched.
 */
export function vitalsTags(actor, { language = null } = {}) {
  const v = vitalsOf(actor);
  const tags = [];

  const { culture, place } = homelandOf(actor);
  const people = culture ? peopleRows().find((row) => row.id === culture)?.label ?? "" : "";
  const where = [people, place].filter(Boolean).join(" · ");
  if (where) tags.push({ label: where, tip: homelandTip(people, place, language) });

  const sizeKey = sizeKeyOf(actor);
  if (sizeKey && Object.hasOwn(SIZES, sizeKey)) {
    const stated = v.size === sizeKey;
    const band = bandParts(sizeKey);
    const sizeName = sizeLabel(sizeKey);
    const tip = stated
      ? band ? loc("vitals.tip.sizeBand", { size: sizeName, band, cite: sizePage() }) : loc("vitals.tip.size", { size: sizeName, cite: sizePage() })
      : loc("vitals.tip.sizeDefault", { size: sizeName, cite: sizePage() });
    tags.push({ label: sizeName, tip });
  }

  if (v.stone !== null) {
    const warning = weightWarning(sizeKey, v.stone);
    tags.push({
      label: loc("vitals.stone", { n: fig(v.stone) }),
      tip: [loc("vitals.tip.weight"), warning].filter(Boolean).join(" · "),
      ...(warning ? { cls: "is-warn", icon: "fa-solid fa-triangle-exclamation", srNote: loc("vitals.warnMark") } : {}),
    });
  } else {
    const body = bodyStone();
    if (body !== null) tags.push({ label: loc("vitals.stone", { n: fig(body) }), tip: riderBodyTip(actor), cls: "is-implied" });
  }

  if (v.height) tags.push({ label: v.height, tip: loc("vitals.tip.height") });
  return tags;
}

/** One form row: a label, its control and the hint under it. `extra` is hint markup that follows the hint. */
export const row = (id, label, control, hint, extra = "") =>
  `<div class="form-group"><label for="${id}">${esc(label)}</label><div class="form-fields">${control}</div>`
  + `<p class="hint">${esc(hint)}</p>${extra}</div>`;

const input = (id, name, value, attrs = "") =>
  `<input class="acks-input" id="${id}" type="text" name="${name}" value="${esc(value)}"${attrs}>`;

/**
 * The Homeland and the Size-and-weight groups of the Edit Tags dialog, as
 * markup. People offers the imported peoples after a blank option and holds the
 * homeland the tag reads; Size holds the size the tag shows; Weight's
 * placeholder is the imported man-sized body weight. `seed` makes the ids
 * unique to the window.
 */
export function vitalsFields(actor, seed) {
  const v = vitalsOf(actor);
  const id = (name) => `acks-extras-vitals-${seed}-${name}`;
  const group = (title, body) => `<fieldset class="acks-extras-vitals-group"><legend>${esc(title)}</legend>${body}</fieldset>`;

  const rows = peopleRows();
  const held = homelandOf(actor).culture;
  const options = [`<option value=""${held && rows.some((r) => r.id === held) ? "" : " selected"}>${esc(loc("vitals.people.none"))}</option>`]
    .concat(rows.map((r) => `<option value="${esc(r.id)}"${r.id === held ? " selected" : ""}>${esc(r.label)}</option>`))
    .join("");
  const peopleCite = citeOf(PEOPLE_DOC, CULTURES_TABLE) ?? loc("vitals.page.people");

  const sizeKey = sizeKeyOf(actor);
  const sizes = Object.keys(SIZES)
    .map((key) => `<option value="${key}"${key === sizeKey ? " selected" : ""}>${esc(sizeLabel(key))}</option>`)
    .join("");
  const body = bodyStone();
  const stoneAttrs = ` step="any" min="0"${body === null ? "" : ` placeholder="${esc(fig(body))}"`}${v.stone === null ? "" : ` value="${esc(fig(v.stone))}"`}`;
  const warn = `<p class="hint acks-extras-vitals-warn" data-vitals-warn role="status" hidden><i class="fa-solid fa-triangle-exclamation" inert></i> <span></span></p>`;

  return [
    group(loc("vitals.group.homeland"),
      row(id("culture"), loc("vitals.field.people"), `<select id="${id("culture")}" name="culture">${options}</select>`, loc("vitals.people.hint", { cite: peopleCite }))
      + row(id("place"), loc("vitals.field.place"), input(id("place"), "place", homelandOf(actor).place), loc("vitals.place.hint"))),
    group(loc("vitals.group.size"),
      row(id("size"), loc("vitals.field.size"), `<select id="${id("size")}" name="size">${sizes}</select>`, bandLine(sizeKey))
      + row(id("stone"), loc("vitals.field.weight"),
        `<input class="acks-input" id="${id("stone")}" type="number" name="stone"${stoneAttrs}><span class="units">${esc(loc("vitals.unit"))}</span>`,
        loc("vitals.weight.hint", { cite: loc("vitals.page.body") }), warn)
      + row(id("height"), loc("vitals.field.height"), input(id("height"), "height", v.height), loc("vitals.height.hint"))),
  ].join("");
}

/**
 * Keeps the Size band line and the weight warning in step with what is picked
 * and typed in the dialog `vitalsFields` drew: the band follows the Size
 * select, the warning follows both it and the Weight input. The warning is
 * shown and nothing is blocked.
 */
export function wireVitals(element) {
  const root = elementOf(element);
  if (!root) return;
  const size = root.querySelector('[name="size"]');
  const stone = root.querySelector('[name="stone"]');
  const warn = root.querySelector("[data-vitals-warn]");
  const band = size?.closest(".form-group")?.querySelector(".hint");
  if (!size || !stone || !warn || !band) return;
  const sync = () => {
    band.textContent = bandLine(size.value);
    const text = weightWarning(size.value, stone.value);
    warn.hidden = !text;
    warn.querySelector("span").textContent = text;
  };
  size.addEventListener("change", sync);
  stone.addEventListener("input", sync);
  sync();
}

/**
 * The update data for the dialog's fields: dotted keys under
 * `flags["acks-extras"].vitals`, so the stored `race` is never touched (the
 * Age group's `readAge` writes it). A blank
 * text stores blank and a blank or non-positive weight stores null. Two things
 * stay as they were: a stored people the world no longer offers is kept while
 * the select is still blank, and a size left on the man-sized default stays
 * unstated while none was stated.
 * @param {object} elements the form's `elements`
 */
export function readVitals(elements, actor) {
  const v = vitalsOf(actor);
  const base = `flags.${MODULE_ID}.${VITALS_FLAG}`;
  const data = {};

  const culture = elements.culture.value;
  const offered = peopleRows().some((r) => r.id === v.homeland.culture);
  const unchangedRolled = !v.homeland.culture && culture === homelandOf(actor).culture;
  const unseen = v.homeland.culture && !offered && culture === "";
  if (!unseen && !unchangedRolled) data[`${base}.homeland.culture`] = culture;
  data[`${base}.homeland.place`] = elements.place.value.trim();

  const size = elements.size.value;
  data[`${base}.size`] = !v.size && size === sizeKeyOf(actor) ? "" : size;

  const stone = elements.stone.value === "" ? NaN : Number(elements.stone.value);
  data[`${base}.stone`] = Number.isFinite(stone) && stone > 0 ? stone : null;
  data[`${base}.height`] = elements.height.value.trim();
  return data;
}

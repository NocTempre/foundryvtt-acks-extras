// @ts-check
/**
 * The sources magic comes from, each with an icon, a word and a colour of the
 * style board (`--acks-extras-source-<key>`), which a part marked
 * `data-magic-source` wears; and the icon of each spell type. FOUNDRY-FREE.
 */
import { MAGIC_SOURCES, SPELL_TYPES } from "./magic-vocab.mjs";

/** What a source of no name of its own wears: magic's own colour and mark. */
const ANY = { key: "", icon: "fa-wand-sparkles", label: "" };

/**
 * Other spellings of a source's name.
 * @type {Record<string, string>}
 */
const ALSO = { faery: "fae", faerie: "fae", fairy: "fae", gnostic: "gnosis" };

/** @type {Record<string, string>} */
const TYPE_ICONS = {
  blast: "fa-explosion", death: "fa-skull", detection: "fa-binoculars", elemental: "fa-volcano", enchantment: "fa-brain", esoteric: "fa-infinity", healing: "fa-heart-pulse",
  illusion: "fa-masks-theater", movement: "fa-person-running", protection: "fa-shield-heart", summoning: "fa-dragon", transmogrification: "fa-frog", wall: "fa-trowel-bricks",
};

/**
 * The source a list casts from: the look picked for it, else by its key, its label, or how it casts.
 * @param {{key?: string, label?: string, kind?: string, look?: string} | null | undefined} list  a row of a class's `system.casting`
 * @returns {{key: string, icon: string, label: string}}
 */
export function sourceOf(list) {
  const words = [list?.look, list?.key, list?.label, list?.kind].map((word) => (word ?? "").trim().toLowerCase());
  const key = words.map((word) => ALSO[word] ?? word).find((word) => Object.hasOwn(MAGIC_SOURCES, word));
  const source = key && MAGIC_SOURCES[/** @type {keyof typeof MAGIC_SOURCES} */ (key)];
  return source ? { key, icon: source.icon, label: [list?.look && list.label, source.label].find(Boolean) ?? "" } : { ...ANY, label: [list?.label, list?.key].find(Boolean) ?? "" };
}

/**
 * The box a spell wears: its type's icon in its source's colour, with both in words. A spell of no known type wears the source's icon.
 * @param {{type?: string} | null | undefined} extras  the spell's own flag
 * @param {ReturnType<typeof sourceOf>} source
 * @returns {{source: string, icon: string, tip: string}}
 */
export function spellMark(extras, source) {
  const type = extras?.type ?? "";
  const word = Object.hasOwn(SPELL_TYPES, type) ? SPELL_TYPES[/** @type {keyof typeof SPELL_TYPES} */ (type)].label : "";
  return { source: source.key, icon: TYPE_ICONS[type] ?? source.icon, tip: [word, source.label].filter(Boolean).join(" · ") };
}

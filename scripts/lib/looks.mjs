// @ts-check
/**
 * What a setting of adventure, a kind of training and a race look like: an icon
 * each, on a colour of the style board. A part marked `data-setting`,
 * `data-training` or `data-race-look` wears the colour. FOUNDRY-FREE.
 */
import { worded } from "./words.mjs";

/** Where the adventure is, by a map's or a party's travel mode. */
export const SETTING_LOOKS = Object.freeze({
  delve: { icon: "fa-dungeon" },
  journey: { icon: "fa-mountain-sun" },
  settlement: { icon: "fa-city" },
  sea: { icon: "fa-sailboat" },
});

/** A party only kept together on a map: no setting of its own, so plain ink and no colour. */
export const TOGETHER_ICON = "fa-people-group";

/** What a class trains in: the metals, tactics among them for a list of a warlord's kind. */
export const TRAINING = Object.freeze(worded("ACKS-LIB.enum.training.", {
  fighting: { icon: "fa-swords acks-extras-gi--crossed-swords" },
  thievery: { icon: "fa-mask acks-extras-gi--hood" },
  tactics: { icon: "fa-flag acks-extras-gi--rally-the-troops" },
}));

/** The icon of hit points and Hit Dice, drawn in blood. */
export const BLOOD_ICON = "fa-heart acks-extras-blood";

/** The looks a race chooses from, each named for the natural colour it is. */
export const RACE_LOOKS = Object.freeze(worded("ACKS-LIB.enum.raceLook.", {
  clay: { icon: "fa-person acks-extras-gi--person" },
  earth: { icon: "fa-hammer acks-extras-gi--beard" },
  pine: { icon: "fa-leaf acks-extras-gi--elf-ear" },
  straw: { icon: "fa-shoe-prints acks-extras-gi--barefoot" },
  mushroom: { icon: "fa-seedling acks-extras-gi--mushroom" },
  marble: { icon: "fa-crown acks-extras-gi--crown" },
  porphyry: { icon: "fa-teeth-open acks-extras-gi--fangs" },
  reed: { icon: "fa-dragon acks-extras-gi--gecko" },
}));

/** @typedef {keyof typeof RACE_LOOKS} RaceLook */

/**
 * The look of a race that chose none, by its key.
 * @type {Readonly<Record<string, RaceLook>>}
 */
const BY_KEY = Object.freeze({ human: "clay", dwarf: "earth", elf: "pine", halfling: "straw", gnome: "mushroom", people1: "marble", people2: "porphyry", people3: "reed" });

/**
 * The look a race wears: the one picked on it, else its key's, else none.
 * @param {{key?: string, look?: string} | null | undefined} race  a race's `system`, or its key alone
 * @returns {{look: RaceLook, icon: string} | null}
 */
export function raceLookOf(race) {
  const picked = race?.look ?? "";
  const look = /** @type {RaceLook | undefined} */ (picked === "" ? BY_KEY[(race?.key ?? "").toLowerCase()] : picked);
  return look && Object.hasOwn(RACE_LOOKS, look) ? { look, icon: RACE_LOOKS[look].icon } : null;
}

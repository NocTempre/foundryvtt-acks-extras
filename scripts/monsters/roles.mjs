// @ts-check
/** The roles of a family template: the leaders, casters and dependants, and the standard rank. */

/** The role keys, in the order the sheet lists them. */
export const ROLE_ORDER = Object.freeze(["champion", "subChieftain", "chieftain", "shaman", "witchDoctor", "drudge", "whelp"]);

/** The young, the mates and the others a page gives a stat block of their own (`young-roles.mjs`), in the sheet's order. */
export const YOUNG_ROLES = Object.freeze(["mare", "tritone", "foal", "juvenile", "baby", "hatchling", "larva", "tadpole", "noncombatant"]);

/** The role an unpinned generation takes. */
export const STANDARD_ROLE = "standard";

/** The Role axis's option labels by role key; the standard rank has none here, being the axis's default. */
export const ROLE_LABELS = {
  champion: "Champion", subChieftain: "Sub-Chieftain", chieftain: "Chieftain",
  shaman: "Shaman", witchDoctor: "Witch Doctor", drudge: "Drudge", whelp: "Whelp",
  mare: "Mare", tritone: "Tritone", foal: "Foal", juvenile: "Juvenile", baby: "Baby",
  hatchling: "Hatchling", larva: "Larva", tadpole: "Tadpole", noncombatant: "Noncombatant",
};

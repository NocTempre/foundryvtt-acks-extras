/**
 * The rules documents the character sheet's updates and first frame read, as
 * data. `frame` is the formation's figures (the dungeonbashing throw, the
 * squeeze and escape throws of the Rolls tab) and the survival document (the
 * healing rate's rest die), which the sheet loads as an explanation. `wounds`
 * is the wounds document: a wound recorded, a row applied, the death saves a
 * wound owes and the scarring standing's effect each load it at their own entry,
 * and the Effects tab's wounds section loads it where a wound is listed.
 */
export default {
  frame: { docs: ["formation", "survival"] },
  wounds: { docs: ["wounds"] },
};

/**
 * The rules documents the character sheet's updates and first frame read, as
 * data. `frame` is the formation's figures (the dungeonbashing throw, the
 * squeeze and escape throws of the Rolls tab), the survival document (the
 * healing rate's rest die), the monsters document (the vitals' size bands) and
 * the weapon lists (the Stats tab places weapons by them), the light table (the Stats tab's light
 * rows and the burn totals of a carried light), the senses tables (the reach a dark sense shows) and
 * the throws document (the size step of an escape row), which every part of the sheet but its band waits on. `wounds`
 * is the wounds document: a wound recorded, a row applied, the death saves a
 * wound owes and the scarring standing's effect each load it at their own entry,
 * and the Effects tab's wounds section loads it where a wound is listed; it
 * names `influence` for the loyalty penalty a wound's row offers a henchman.
 * `aging` is the influence document's aging tables and the experience document's
 * key attribute bands (the least a class asks of a key attribute): the age effect's write, and
 * every read of an age (the sheet's age line, the Edit Tags form) loads it where
 * the character has an age set; the birthday and old-age passes load it once a
 * birthday or a schedule is owed, and the official-sheet import is its command.
 * `homeland` is the peoples document: the stored homeland figure's pass and
 * writes, the language a homeland settles, Edit Tags' people select and the
 * Judge's Homeland languages form each load it as they begin.
 */
export default {
  frame: { docs: ["formation", "survival", "monsters", "weaponLists", "light", "senses", "throws"] },
  wounds: { docs: ["wounds", "influence"] },
  aging: { docs: ["influence", "experience"] },
  homeland: { docs: ["people"] },
};

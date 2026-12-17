/**
 * The rules documents the equipment's commands read, as data. `bash` is a
 * container's bash, a door's bash, whose figures are the formation's. `escape`
 * is a press of a way out of a held condition, the menus that list the ways out
 * with their figures and the Judge's seat's write of a web another creature cut
 * or burnt: the escape and conditions tables (`conditions`) and the
 * Dungeonbashing figure the break throw reads (`formation`). `webs` is the escape tables' printed web count alone, which
 * the Grabbed that webs add is kept by (`conditions`). `loadout` is a write of
 * the loadout effect and the veto's reissue: the equipment tables its figures
 * derive from and the class builder's armour limits. `gear` is every other
 * command that reads the equipment tables, and the item sheet's console, which
 * also draws the weapon classifications the lists place. `weapons` is the lists
 * the weapon rows are placed against, loaded with the rows (`weapon-rows.mjs`
 * `rowsSettled`).
 */
export default {
  bash: { docs: ["formation"] },
  escape: { docs: ["conditions", "formation"] },
  webs: { docs: ["conditions"] },
  loadout: { docs: ["equipment", "acks.classBuilder"] },
  gear: { docs: ["equipment", "weaponLists"] },
  weapons: { docs: ["weaponLists"] },
};

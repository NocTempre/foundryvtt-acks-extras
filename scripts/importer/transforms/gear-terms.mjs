/**
 * The gear vocabulary the Stage 2 kit transforms read their stored clauses by
 * (`human-troop-kits.mjs`, `mm-loadouts.mjs`): the folded-letters hash
 * (`printKey`) of a gear token to what it is, the register ids of the item it
 * names (the first held is given), a mount's creature id, a launcher's kind, or
 * a marker (`judge`, a clause the Judge settles; `within`, a clause the item
 * before it already is; `ammo`). A transform holds positions, the word range
 * where a stored clause holds its token and the word that holds its count;
 * `readClause` reads them. The vocabulary names no printed word: each key is
 * a hash and each comment the module's own neutral word for the item.
 */
import { printKey } from "../printed-name.mjs";

/** What a gear token is, by the `printKey` of the token. */
export const VOCAB = {
  "2o0ks6": { ammo: true }, // ammo
  "7r3klj": { ids: ["def.weapon.arbalest"], launcher: "crossbow" }, // arbalest
  "ytj6bv": { ids: ["def.equip.backpack"] }, // backpack
  "1ulq87s": { ids: ["def.armor.bandedPlateArmor"] }, // banded
  "4vuocx": { ids: ["def.weapon.battleAxe"] }, // battleAxe
  "qxf0o1": { ids: ["def.equip.blanket"] }, // blanket
  "1r5bxat": { ids: ["def.weapon.bola"] }, // bola
  "18s1fyd": { mount: "mm.camel" }, // camel
  "503ujp": { ids: ["def.armor.chainMailArmor"] }, // chain
  "19og2d0": { ids: ["def.armor.chainMailArmor"] }, // chain
  "3sfenn": { ids: ["def.equip.cloak"] }, // cloak
  "u91t3h": { ids: ["def.weapon.club"] }, // club
  "muratc": { ids: ["def.weapon.compositeBow"], launcher: "bow" }, // compositeBow
  "17q99c9": { ids: ["def.weapon.compositeBow"], launcher: "bow" }, // compositeBow
  "1bztzv5": { ids: ["def.weapon.crossbow"], launcher: "crossbow" }, // crossbow
  "1uobdom": { ids: ["def.weapon.crossbow"], launcher: "crossbow" }, // crossbow
  "zkxgor": { ids: ["def.weapon.dagger"] }, // dagger
  "1ajlmmw": { ids: ["def.weapon.dagger"] }, // dagger
  "w85ndt": { ids: ["def.weapon.dart"] }, // dart
  "19d9ppp": { ids: ["def.weapon.dart"] }, // dart
  "eead5p": { ids: ["def.weapon.quiver20Arrows"] }, // arrows
  "13xobm9": { ids: ["def.weapon.case20Bolts"] }, // bolts
  "1cm1eeh": { ids: ["def.equip.grapplingHook"] }, // grapplingHook
  "1q22nam": { ids: ["def.weapon.greatAxe"] }, // greatAxe
  "f5div0": { ids: ["def.weapon.handAxe"] }, // handAxe
  "1hydja5": { ids: ["def.weapon.handAxe"] }, // handAxe
  "13bvvha": { ids: ["def.weapon.handAxe"] }, // handAxe
  "qalb64": { ids: ["def.armor.hideAndFurArmor"] }, // hide
  "znsr8l": { ids: ["def.weapon.javelin"] }, // javelin
  "1gfesjs": { judge: true }, // judge
  "u423iq": { judge: true }, // judge
  "1g028xy": { judge: true }, // judge
  "w5k211": { judge: true }, // judge
  "dryunu": { ids: ["def.equip.laborerSTools"] }, // labourTools
  "4knl7q": { ids: ["def.armor.lamellarArmor"] }, // lamellar
  "1qcf7r8": { ids: ["def.weapon.lance"] }, // lance
  "d552s5": { ids: ["def.weapon.lance"] }, // lance
  "12gh045": { ids: ["def.armor.leatherArmor"] }, // leather
  "14pa49y": { ids: ["def.armor.leatherArmor"] }, // leather
  "cax8w4": { mount: "mm.equineLightHorse" }, // lightHorse
  "rzmsyx": { ids: ["def.weapon.longBow"], launcher: "bow" }, // longBow
  "14x61cp": { mount: "mm.equineMediumHorse" }, // mediumHorse
  "16v6x5r": { ids: ["def.equip.messKit"] }, // messKit
  "ka12nn": { ids: ["def.weapon.morningStar"] }, // morningStar
  "afkorc": { ids: ["def.weapon.net"] }, // net
  "15bqixu": { ids: ["def.armor.plateArmor"] }, // plate
  "1jrrwg3": { ids: ["def.armor.plateArmor"] }, // plate
  "lm0k9f": { ids: ["def.weapon.polearm"] }, // polearm
  "19cmjgd": { ids: ["def.equip.rope50"] }, // rope
  "157mse6": { ids: ["def.equip.saddleTack"] }, // saddle
  "1f2yb1t": { ids: ["def.equip.saddlebag"] }, // saddlebag
  "mkmj5j": { ids: ["def.equip.sandalsShoes"] }, // sandals
  "1mm2oxk": { ids: ["def.armor.scaleArmor"] }, // scale
  "108fh4h": { ids: ["def.armor.scaleArmor"] }, // scale
  "e9zs1c": { ids: ["def.armor.shield"] }, // shield
  "1ih7egp": { ids: ["def.armor.shield"] }, // shield
  "7pmu7v": { ids: ["def.weapon.shortBow"], launcher: "bow" }, // shortBow
  "1jupod4": { ids: ["def.weapon.shortBow"], launcher: "bow" }, // shortBow
  "1l43dd2": { ids: ["def.weapon.shortSword"] }, // shortSword
  "11vcf0f": { ids: ["def.weapon.shortSword"] }, // shortSword
  "8mzkzz": { ids: ["def.weapon.shortSword"] }, // shortSword
  "wlsk9i": { ids: ["def.weapon.sling"], launcher: "sling" }, // sling
  "16kyezi": { ids: ["def.weapon.spear"] }, // spear
  "awt7di": { ids: ["def.weapon.sword"] }, // sword
  "1kxduv3": { ids: ["def.weapon.sword"] }, // sword
  "s1krgd": { ids: ["def.priced.tent-small", "def.equip.tent"] }, // tent
  "68eoos": { ids: ["def.equip.tunic"] }, // tunic
  "kbc7t3": { ids: ["def.weapon.warhammer"] }, // warhammer
  "1vtf0do": { mount: "mm.equineMule" }, // mule
  "c4s29y": { ids: ["def.weapon.twoHandedSword"] }, // twoHandedSword
  "6897q1": { ids: ["def.equip.waterskinWineskin", "def.priced.waterskin"] }, // waterskin
  "1t51gcj": { within: true }, // within
};

/** The English words a count may be printed as. */
export const COUNT_WORDS = { pair: 2 };

/**
 * What one stored clause says, read at `at` (`[from, to, countAt?]`, word positions of the clause): `{dest, count}`,
 * or null where the positions fall outside the clause, the token at them is not in the vocabulary or the count
 * word is neither whole digits nor a `COUNT_WORDS` entry. The count is 1 where no count word is given.
 * @param {string} clause the stored text the positions index (words split on white space)
 * @param {number[]} at
 */
export function readClause(clause, at) {
  if (!Array.isArray(at)) return null;
  const [from, to, countAt = null] = at;
  const w = clause.split(/\s+/);
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to <= from || to > w.length) return null;
  const dest = VOCAB[printKey(w.slice(from, to).join(" "))];
  if (!dest) return null;
  let count = 1;
  if (countAt !== null) {
    const word = w[countAt] ?? "";
    const read = /^\d+$/.test(word) ? Number(word) : COUNT_WORDS[word.toLowerCase()];
    if (!read) return null;
    count = read;
  }
  return { dest, count };
}

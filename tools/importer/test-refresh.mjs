/**
 * `refreshPlan` — what a repair in place writes onto an imported document, and
 * what it leaves as the Judge's.
 *
 * Every document below is invented: the names, the numbers and the prose are
 * shaped like an import's, and no book's are reproduced.
 */
import assert from "node:assert";
import {
  refreshPlan,
  actorPolicy,
  REPAIR,
  policyFor,
  decidedPolicy,
  handWrittenProse,
  libraryName,
  repairTally,
  repairCounts,
  countRepair,
  unrepaired,
  asMinted,
  unstampedTwins,
  withBlockSums,
  refreshImported,
} from "../../scripts/importer/refresh.mjs";
import { blockDigest, bookText, sumKey } from "../../scripts/importer/prose.mjs";
import { domainRecordData } from "../../scripts/importer/domain-record-binding.mjs";
import { keepsJudgeProse, withRewrite } from "../../scripts/importer/importing/target.mjs";
import { setPath } from "../../scripts/lib/dotted-path.mjs";
import { holds as check, passed as pass } from "../suite.mjs";

// Core's forced-deletion operator, for the plans that delete a key (`unset`).
globalThis.foundry ??= { data: { operators: { ForcedDeletion: class ForcedDeletion {} } } };

const M = "acks-extras";
const stamped = (text) => bookText([text], "XX p.9", { id: "def.trap.test", book: "xx", page: 11 });

/* --- the ownership test ---------------------------------------------------- */
check("a stamped block alone is the module's", !handWrittenProse(stamped("A wire runs across the floor.")));
check("an editor's empty paragraph is nobody's", !handWrittenProse(`${stamped("Text.")}<p>&nbsp;</p>`));
check("a word beside the block is the Judge's", handWrittenProse(`${stamped("Text.")}<p>Reset by the warden.</p>`));

/* --- a trap: the level in force and each row's judged fields stay ---------- */
const judgedRow = (text) => ({
  text,
  resolution: "save",
  onSuccess: "none",
  saveKey: "paralysis",
  attackThrow: 7,
  damageFormula: "",
  pitDepthFeet: 20,
  spiked: true,
  radiusFeet: 5,
  rider: "prone",
});
const trapSource = {
  type: "acks-extras.trap",
  name: "Wire (XX)",
  system: {
    level: 3,
    triggerOn: 2,
    description: stamped("Old passage."),
    levels: [judgedRow("old one"), judgedRow("old two")],
  },
  flags: { [M]: { cookbook: { id: "def.trap.test", cite: "XX p.8", printed: "Wire", merged: ["def.trap.twin"] } } },
};
const trapBuilt = {
  name: "Wire",
  type: "acks-extras.trap",
  img: "modules/fixture/old.webp",
  flags: { [M]: { cookbook: { id: "def.trap.test", cite: "XX p.9" } } },
  system: {
    source: { book: "xx", cite: "XX p.9", ref: "def.trap.test" },
    description: stamped("New passage."),
    level: 1,
    levels: [
      { text: "new one", damageFormula: "2d4" },
      { text: "new two", damageFormula: "4d4" },
    ],
  },
};
const trap = refreshPlan(trapSource, trapBuilt, REPAIR.trap);
check("the level in force is not written", !("level" in trap.update.system));
check("a row takes the new reading", trap.update.system.levels[0].text === "new one" && trap.update.system.levels[1].damageFormula === "4d4");
check("a row keeps what the Judge set on it", trap.update.system.levels[0].saveKey === "paralysis" && trap.update.system.levels[1].pitDepthFeet === 20);
check("a stamped description is rewritten", /New passage/.test(trap.update.system.description));
check("the name and image stay", !("name" in trap.update) && !("img" in trap.update));
check("the stamp takes the new citation", trap.update.flags[M].cookbook.cite === "XX p.9");
check(
  "the stamp's identity is never written",
  ["id", "merged", "printed", "book"].every((key) => !(key in trap.update.flags[M].cookbook)),
);
check("the build is not changed", trapBuilt.system.level === 1 && !("saveKey" in trapBuilt.system.levels[0]));

const annotated = refreshPlan(
  { ...trapSource, system: { ...trapSource.system, description: `${stamped("Old passage.")}<p>Reset by the warden.</p>` } },
  trapBuilt,
  REPAIR.trap,
);
check("a description the Judge wrote in is kept", !("description" in annotated.update.system));
check("and reported", annotated.keptProse.includes("description"));

check(
  "a build of another document type is refused",
  refreshPlan({ ...trapSource, type: "item" }, { ...trapBuilt, type: "weapon" }, REPAIR.equipment).refused === "type",
);

/* --- a vehicle: its crew and its damage are the table's, not the book's --- */
const vehicle = refreshPlan(
  {
    type: "acks-extras.vehicle",
    system: {
      crew: { roles: [{ key: "driver", required: 1, aboard: 1, motive: true }] },
      shp: { value: 3, max: 9 },
      cargo: { capacityStone: 10, passengerStone: 40, passengers: 0 },
      speeds: { tiers: [{ maxLoadStone: 10, feetPerTurn: 60, team: 2 }] },
    },
  },
  {
    type: "acks-extras.vehicle",
    system: {
      crew: { roles: [{ key: "driver", required: 2, aboard: 0, motive: true }] },
      shp: { value: 12, max: 12 },
      cargo: { capacityStone: 14 },
      speeds: { tiers: [{ maxLoadStone: 14, feetPerTurn: 60, team: 0 }] },
    },
  },
  REPAIR.vehicle,
);
check("the crew aboard is not written", !("crew" in vehicle.update.system));
check("damage taken stays, the maximum is re-read", !("value" in vehicle.update.system.shp) && vehicle.update.system.shp.max === 12);
check("a tier keeps the team the Judge gave it", vehicle.update.system.speeds.tiers[0].team === 2);
check("a tier takes the new load", vehicle.update.system.speeds.tiers[0].maxLoadStone === 14);
check("cargo writes only what was read", vehicle.update.system.cargo.capacityStone === 14 && !("passengerStone" in vehicle.update.system.cargo));

/* --- equipment: the stack is the Judge's ------------------------------------ */
const gear = refreshPlan(
  { type: "item", system: { quantity: 12, cost: 5, subtype: "clothing" } },
  {
    type: "item",
    system: { quantity: 1, cost: 6, subtype: "item" },
    flags: { [M]: { light: true, minted: true } },
  },
  REPAIR.equipment,
);
check("the quantity is not written", !("quantity" in gear.update.system));
check("a subtype annotation settled is not written", !("subtype" in gear.update.system));

/* --- a spell: play's counters stay; authored rows survive an empty build --- */
const spellSource = {
  type: "spell",
  system: { lvl: 1, class: "Arcane", cast: 2, memorized: true, favorite: true, description: stamped("Old text.") },
  flags: {
    [M]: {
      cookbook: { id: "def.spell.test" },
      spell: { lists: [{ source: "arcane", level: 1, classes: [] }], effects: [{ type: "damage", roll: "1d6" }], notableUse: "" },
    },
  },
};
const spellBuilt = {
  type: "spell",
  system: { lvl: 2, class: "Arcane", cast: 0, memorized: false, favorite: false, description: stamped("New text.") },
  flags: { [M]: { cookbook: { id: "def.spell.test" }, spell: { lists: [{ source: "arcane", level: 2, classes: [] }], effects: [] } } },
};
const spell = refreshPlan(spellSource, spellBuilt, REPAIR.spell);
check("the cast counter, the memorized mark and the star are play's", !("cast" in spell.update.system) && !("memorized" in spell.update.system) && !("favorite" in spell.update.system));
check("the level is re-read", spell.update.system.lvl === 2);
check("the primitive is rewritten", spell.update.flags[M].spell.lists[0].level === 2);
check("authored rows survive a build with none", spell.update.flags[M].spell.effects.length === 1 && spell.update.flags[M].spell.effects[0].roll === "1d6");
const spellRows = refreshPlan(spellSource, { ...spellBuilt, flags: { [M]: { spell: { effects: [{ type: "heal" }] } } } }, REPAIR.spell);
check("a build that carries rows writes them", spellRows.update.flags[M].spell.effects[0].type === "heal");
const spellLost = refreshPlan({ ...spellSource, flags: { [M]: {} } }, spellBuilt, REPAIR.spell);
check("nothing stored, nothing kept", spellLost.update.flags[M].spell.effects.length === 0);
const thrown = refreshPlan(
  { type: "weapon", system: { melee: true, missile: true, damage: { base: { formula: "1d4" } } } },
  { type: "weapon", system: { melee: true, missile: false, damage: { base: { formula: "1d6" } } } },
  REPAIR.equipment,
);
check("a weapon keeps its melee and missile", !("melee" in thrown.update.system) && !("missile" in thrown.update.system));
check("and takes its damage", thrown.update.system.damage.base.formula === "1d6");
check("a read value is", gear.update.system.cost === 6);
check("an equipment marker is the binder's", gear.update.flags[M].light === true);
check("only the listed flags are written", !("minted" in gear.update.flags[M]));

/* --- a monster: stats, prose per field, minted attacks --------------------- */
const monsterSource = {
  type: "monster",
  system: { details: { morale: 2, xp: 50 }, hp: { hd: "2", value: 9, max: 9 } },
  items: [
    { _id: "mintedAttack0001", name: "Claw", flags: { [M]: { minted: true } } },
    { _id: "judgeAttack00001", name: "Club", flags: {} },
  ],
  flags: {
    [M]: {
      extras: {
        description: {
          appearance: stamped("Old look."),
          lore: `${stamped("Old lore.")}<p>The locals fear it.</p>`,
        },
        judgeKey: "kept",
      },
    },
  },
};
const monsterBuilt = {
  type: "monster",
  system: { details: { xp: 60 }, hp: { hd: "3", value: 13, max: 13 } },
  prototypeToken: { width: 2, height: 2 },
  items: [{ name: "Bite", type: "weapon", flags: { [M]: {} } }],
  flags: {
    [M]: {
      cookbook: { id: "mm.test", cite: "XX p.40", type: "beast" },
      extras: { description: { appearance: stamped("New look."), lore: stamped("New lore.") }, size: "large" },
    },
  },
};
const monster = refreshPlan(monsterSource, monsterBuilt, REPAIR.monster);
check("a stat the page no longer yields is retracted", monster.retract.includes("details.morale"));
check("a stat it yields is not", !monster.retract.includes("details.xp"));
check("the token is re-read", monster.update.prototypeToken.width === 2);
check("a stamped prose field is rewritten", /New look/.test(monster.update.flags[M].extras.description.appearance));
check("a prose field the Judge wrote in is kept", !("lore" in monster.update.flags[M].extras.description));
check("and reported by its flag path", monster.keptProse.includes("flags.extras.description.lore"));
check("only minted items are removed", monster.replace.items.remove.join() === "mintedAttack0001");
check("the build's items arrive minted", monster.replace.items.add[0].flags[M].minted === true);
const unstamped = refreshPlan(
  { ...monsterSource, items: [{ _id: "unstampedBite001", name: "Bite", type: "weapon", flags: {} }] },
  monsterBuilt,
  REPAIR.monster,
);
check(
  "an unstamped item of the build's type and name stands in for it",
  !unstamped.replace.items.add.length && !unstamped.replace.items.remove.length,
);
const appearing = refreshPlan(
  { type: "monster", system: { details: { appearing: { d: "3d5", w: "2d7" } } }, flags: {} },
  { type: "monster", system: { details: { appearing: { d: "3", w: "" } } }, flags: {} },
  REPAIR.monster,
);
check("a corrected appearing formula is written", appearing.update.system.details.appearing.d === "3");
check("a formula the page's count no longer gives is written blank", appearing.update.system.details.appearing.w === "");

/* --- a class: rewritten whole, an effect a Judge took over stands --------- */
const KEYS = { weapons: `flags.${M}.weaponProf`, styles: `flags.${M}.styleProficient` };
const training = (id, minted, key = KEYS.weapons) => ({
  _id: id,
  name: "Training",
  changes: [{ key, type: "add", value: "all" }],
  flags: minted ? { [M]: { minted: true } } : {},
});
const classBuilt = {
  name: "Wanderer",
  type: "acks-extras.class",
  img: "modules/fixture/new.webp",
  system: { description: stamped("New class text."), levels: [{ level: 1 }] },
  effects: [training(undefined, true)],
  flags: { [M]: { cookbook: { id: "def.class.test", cite: "XX p.20" }, tongues: { race: "folk", parsed: true } } },
};
const classSource = (effects) => ({
  type: "acks-extras.class",
  name: "Wanderer (old)",
  system: { description: stamped("Old class text."), levels: [{ level: 1, judgeNote: "x" }] },
  effects,
});
const cls = refreshPlan(classSource([training("mintedEffect0001", true), training("judgeEffect00001", false, "flags.other.key")]), classBuilt, REPAIR.class);
check("a class takes the build's name and image", cls.update.name === "Wanderer" && cls.update.img === "modules/fixture/new.webp");
check("a class's rows are written as built", !("judgeNote" in cls.update.system.levels[0]));
check(
  "the minted training is rewritten in place, keeping its id",
  cls.replace.effects.update.map((u) => u._id).join() === "mintedEffect0001" && !cls.replace.effects.remove.length && !cls.replace.effects.add.length,
);
check("the tongues flag is the binder's", cls.update.flags[M].tongues.race === "folk");
const taken = refreshPlan(classSource([training("judgeTraining001", false)]), classBuilt, REPAIR.class);
check("a training the Judge took over is not doubled", taken.replace.effects.add.length === 0);
check("and is not removed", taken.replace.effects.remove.length === 0);

/* --- a forced repair: the prose guard is lifted, the rest stays ------------- */
const forcedMonster = refreshPlan(monsterSource, monsterBuilt, policyFor(REPAIR.monster, repairTally({ force: true })));
check("force: a prose field the Judge wrote in is rewritten", /New lore/.test(forcedMonster.update.flags[M].extras.description.lore));
check("force: nothing is reported kept", forcedMonster.keptProse.length === 0);
check("force: only minted items are still removed", forcedMonster.replace.items.remove.join() === "mintedAttack0001");
check("force: an unstamped item stays and stands in for the build's", forcedMonster.replace.items.add.length === 1 && !forcedMonster.replace.items.remove.includes("judgeAttack00001"));
check("policyFor leaves an ordinary tally's policy alone", policyFor(REPAIR.monster, repairTally()) === REPAIR.monster);
check("and a forced one's carries force, leaving REPAIR unfrozen of it", policyFor(REPAIR.monster, repairTally({ force: true })).force === true && !("force" in REPAIR.monster));
const judgedTrap = { ...trapSource, system: { ...trapSource.system, description: `${stamped("Old passage.")}<p>Seen it fail.</p>` } };
const heldTrap = refreshPlan(judgedTrap, trapBuilt, REPAIR.trap);
const forcedTrap = refreshPlan(judgedTrap, trapBuilt, policyFor(REPAIR.trap, repairTally({ force: true })));
check("an ordinary repair keeps a trap's hand-written description", heldTrap.keptProse.join() === "description" && !("description" in heldTrap.update.system));
check("force writes it", /New passage/.test(forcedTrap.update.system.description) && forcedTrap.keptProse.length === 0);
check("force still leaves the level in force", !("level" in forcedTrap.update.system));
const forceSpellStored = { type: "acks-extras.spell", system: { description: stamped("Old.") }, flags: { [M]: { spell: { effects: [{ id: "judge" }] } } } };
const forceSpellBuilt = { type: "acks-extras.spell", system: { description: stamped("New.") }, flags: { [M]: { spell: { effects: [] } } } };
const forcedSpell = refreshPlan(forceSpellStored, forceSpellBuilt, policyFor(REPAIR.spell, repairTally({ force: true })));
check("force still keeps effect rows a Judge authored where the build has none", forcedSpell.update.flags[M].spell.effects.length === 1);
const forcedClass = refreshPlan(
  { ...classSource([]), system: { description: stamped("Old."), levels: [{ level: 1, xp: 900, title: "Typed" }] } },
  { ...classBuilt, system: { description: stamped("New."), levels: [{ level: 1, xp: null, title: "" }] } },
  policyFor(REPAIR.class, repairTally({ force: true })),
);
check("force still keeps a level's experience and title the build could not read", forcedClass.update.system.levels[0].xp === 900 && forcedClass.update.system.levels[0].title === "Typed");
const forcedType = refreshPlan({ ...trapSource, type: "weapon" }, trapBuilt, policyFor(REPAIR.trap, repairTally({ force: true })));
check("force still refuses a document of another type", forcedType.refused === "type");
const forcedCounts = repairTally({ force: true });
forcedCounts.handMade = 2;
check("a forced tally's counts carry handMade, an ordinary one's do not", repairCounts(forcedCounts).handMade === 2 && !("handMade" in repairCounts(repairTally())));

/* --- a variation: a repair puts the page's figures and the stamp back ------- */
{
  const { bindVariation } = await import("../../scripts/importer/importing.mjs");
  const { sourceOf } = await import("../../scripts/equipment/printed-layers.mjs");
  const ID = "def.variation.testLayer";
  const entry = { name: "Test Layer 1", book: "xx", cite: "XX p.7", meta: { key: "test.layer", variationKind: "quality", appliesTo: ["weapon"], supersedes: [] } };
  const read = (cost, bonus) => ({ fields: { variation: [{ field: "cost.add", amount: cost }, { field: "deltas.bonus", amount: bonus }], description: [{ text: "Invented text." }] } });
  const built = bindVariation(entry, read(9, 2), ID);
  // The document as a world holds it: the build's data, written by the import.
  const world = structuredClone(built);
  // Applies a plan's update the way Foundry merges one: objects merge, scalars and arrays replace.
  const merge = (into, from) => {
    for (const [key, value] of Object.entries(from)) {
      const plain = value && typeof value === "object" && !Array.isArray(value);
      into[key] = plain ? merge(into[key] && typeof into[key] === "object" ? into[key] : {}, value) : structuredClone(value);
    }
    return into;
  };
  const apply = (doc, plan) => merge(doc, plan.update);
  const where = (doc) => sourceOf(doc);

  check("a minted variation reads as read from its page: stamped, cited, not edited", (() => {
    const s = where(world);
    return !s.byHand && !s.edited && s.cite === "XX p.7";
  })());

  world.system.cost.add += 1;
  check("a Judge's edit to one figure reads as edited by hand, the page the import read still named", (() => {
    const s = where(world);
    return s.edited && !s.byHand && s.cite === "XX p.7";
  })());

  const plan = refreshPlan(world, built, REPAIR.variation);
  check("the repair writes the page's figures", plan.update.system.cost.add === 9 && plan.update.system.deltas.bonus === 2);
  check("and the stamp's record of them", plan.update.flags[M].cookbook.read.cost.add === 9 && plan.update.flags[M].cookbook.read.deltas.bonus === 2);
  check("and the stamp's page", plan.update.flags[M].cookbook.cite === "XX p.7");
  check("the key that names the variation is the build's", plan.update.system.key === "test.layer");
  check("the stamp's identity is never written", !("id" in plan.update.flags[M].cookbook));
  apply(world, plan);
  check("a repaired document reads from its page again, with the id it was minted under", (() => {
    const s = where(world);
    return !s.edited && !s.byHand && world.system.cost.add === 9 && world.flags[M].cookbook.id === ID;
  })());

  // A page that now reads other figures: the repair carries the new reading and the stamp follows it.
  const reread = bindVariation(entry, read(12, 3), ID);
  const next = refreshPlan(world, reread, REPAIR.variation);
  apply(world, next);
  check("a changed page's figures replace the stored ones and the stamp records them, so the document is not an edit", (() => {
    const s = where(world);
    return world.system.cost.add === 12 && world.system.deltas.bonus === 3 && world.flags[M].cookbook.read.cost.add === 12 && !s.edited;
  })());
}

/* --- the tally ------------------------------------------------------------ */
const tally = repairTally();
countRepair(tally, trap);
countRepair(tally, annotated);
const { warn } = console;
const said = /** @type {string[]} */ ([]);
console.warn = (line) => said.push(String(line));
countRepair(tally, "book-closed", "Rope");
countRepair(tally, { refused: "type" }, "Lamp");
console.warn = warn;
check("the tally counts each outcome, and names what it left", tally.replaced === 2 && tally.keptProse === 1 && tally.refused === 2 && said[0]?.endsWith("Rope: book-closed") && said[1]?.endsWith("Lamp: type"));
const doc = { uuid: "Item.a" };
check("a document is met once per tally", unrepaired(tally, doc) && !unrepaired(tally, doc) && !unrepaired(null, doc));
check("the counts leave the seen set out", JSON.stringify(repairCounts(tally)) === '{"replaced":2,"keptProse":1,"refused":2}');

/* --- table rows and whole-actor kinds ------------------------------------- */
const weaponStored = { type: "weapon", system: { description: stamped("Old."), equipped: true, damage: "1d4" }, flags: { [M]: { weapon: { mode: "a" } } } };
const weaponBuilt = { type: "weapon", system: { description: stamped("New."), equipped: false, damage: "1d6" }, flags: { [M]: { weapon: { mode: "b" } } } };
const weaponPlan = refreshPlan(weaponStored, weaponBuilt, REPAIR.weapon);
check("a weapon row takes the build's figures and keeps what is equipped", weaponPlan.update.system.damage === "1d6" && !("equipped" in weaponPlan.update.system));
check("a weapon row takes the build's structured mode", weaponPlan.update.flags[M].weapon.mode === "b");
const pricedPlan = refreshPlan({ type: "equipment", system: { quantity: 4, cost: 1 } }, { type: "equipment", system: { quantity: 1, cost: 2 } }, REPAIR.priced);
check("a priced row takes its cost and keeps its quantity", pricedPlan.update.system.cost === 2 && !("quantity" in pricedPlan.update.system));

const actorBuilt = {
  type: "monster",
  system: { details: { biography: stamped("Bio.") } },
  flags: { [M]: { cookbook: { id: "x" }, extras: { a: 1 }, minted: true, kit: { b: 2 } } },
  prototypeToken: { name: "T" },
  items: [{ name: "Claw", type: "weapon" }],
};
const policy = actorPolicy(actorBuilt);
check("an actor policy writes the flags the build stamps and not its cookbook or minted marks", policy.flags.join() === "extras,kit");
check("an actor policy rewrites the biography, the token and the items", policy.prose[0] === "details.biography" && policy.top[0] === "prototypeToken" && policy.minted[0] === "items");
check("an actor policy replaces rows and takes the monster prose flags only with extras", policy.rows === "replace" && policy.proseFlags.length > 0);
const bare = actorPolicy({ type: "character", system: {}, flags: { [M]: { cookbook: { id: "y" } } } });
check("a build with nothing to write carries no flags, token, items or prose", bare.flags.length === 0 && bare.top.length === 0 && bare.minted.length === 0 && bare.prose.length === 0 && bare.proseFlags.length === 0);
const platedBuilt = { type: "acks-extras.template", system: {}, flags: { [M]: { cookbook: { id: "fam" }, plate: "art/new-plate.png" } } };
const platedPolicy = actorPolicy(platedBuilt);
const platedHeld = { type: "acks-extras.template", system: {}, flags: { [M]: { cookbook: { id: "fam" }, plate: "art/held-plate.png" } } };
const platedPlan = refreshPlan(platedHeld, platedBuilt, platedPolicy);
check("a build that carries a plate writes it over the held one", platedPolicy.flags.join() === "plate" && platedPlan.update.flags[M].plate === "art/new-plate.png");
const unplatedBuilt = { type: "acks-extras.template", system: {}, flags: { [M]: { cookbook: { id: "fam" } } } };
const unplatedPlan = refreshPlan(platedHeld, unplatedBuilt, actorPolicy(unplatedBuilt));
check("a build that read no plate leaves the held plate and writes no plate key", !("plate" in (unplatedPlan.update.flags?.[M] ?? {})) && Object.keys(unplatedPlan.update.flags ?? {}).every((k) => !k.includes("plate")));
const tableTally = repairTally({ force: true });
tableTally.tables = new Set(["priced"]);
check("a tally carries the table importers a run repairs, and counts skip it", tableTally.tables.has("priced") && !("tables" in repairCounts(tableTally)));

/* --- a decision meets the Judge's prose -------------------------------------- */
const judgedBio = `${stamped("Bio.")}<p>The Judge's line.</p>`;
const judgedSource = { name: "Kept", type: "monster", system: { details: { biography: judgedBio } }, flags: { [M]: { cookbook: { id: "x" }, extras: { a: 1 } } } };
const bioKey = "Actor.kept#system.details.biography";
const keptByDefault = decidedPolicy(judgedSource, actorBuilt, policyFor(policy, { force: true }), { uuid: "Actor.kept", cite: "XX p.9" });
check("with no decision a hand-written biography is an edit, held whatever the tally's force",
  keptByDefault.edits.length === 1 && keptByDefault.policy.force === false && keptByDefault.policy.prose.includes("details.biography"));
check("the edit names the document, the field, both values and the page",
  JSON.stringify(keptByDefault.edits[0]) === JSON.stringify({
    key: bioKey, uuid: "Actor.kept", name: "Kept", path: "system.details.biography", current: judgedBio, page: actorBuilt.system.details.biography, cite: "XX p.9",
  }));
check("and the plan it narrows writes no biography", !("biography" in (refreshPlan(judgedSource, actorBuilt, keptByDefault.policy).update.system?.details ?? {})));
const bioTaken = decidedPolicy(judgedSource, actorBuilt, policy, { uuid: "Actor.kept", decision: { take: new Set([bioKey]) } });
check("a decision that takes the key lifts its guard, and nothing is held", bioTaken.edits.length === 0 && !bioTaken.policy.prose.includes("details.biography"));
check("so the plan writes the page's biography", refreshPlan(judgedSource, actorBuilt, bioTaken.policy).update.system.details.biography === actorBuilt.system.details.biography);
check("a stamped block alone is no edit", decidedPolicy({ ...judgedSource, system: { details: { biography: stamped("Old.") } } }, actorBuilt, policy, {}).edits.length === 0);

/* --- items an import left unstamped: the build's own are adopted, a Judge's never --- */
{
  const attack = { name: "Axe", type: "weapon", system: { damage: { base: { formula: "1d6" } }, equipped: true, melee: true } };
  const build = [asMinted(attack)];
  check("asMinted stamps the module's minted mark and keeps the document's own flags",
    build[0].flags[M].minted === true && asMinted({ ...attack, flags: { other: { a: 1 }, [M]: { x: 1 } } }).flags.other.a === 1);
  const stored = (over = {}, id = "old00000000001") => ({ _id: id, ...attack, system: { ...attack.system, weight: 0, cost: 0 }, ...over });
  check("an unstamped item that still holds the build's figures is adopted, defaults beside them and all", unstampedTwins([stored()], build).join() === "old00000000001");
  check("one a Judge edited is left", unstampedTwins([stored({ system: { ...attack.system, damage: { base: { formula: "1d8" } } } })], build).length === 0);
  check("one of another name or type is left", unstampedTwins([stored({ name: "Mace" }), stored({ type: "feature" }, "old00000000002")], build).length === 0);
  check("a stamped item is not offered again", unstampedTwins([stored({ flags: { [M]: { minted: true } } })], build).length === 0);
  check("a build with no items adopts nothing", unstampedTwins([stored()], []).length === 0);
  const unstamped = { type: "monster", name: "Guard", system: {}, flags: { [M]: { cookbook: { id: "x" } } }, items: [stored()] };
  const keptAsIs = refreshPlan(unstamped, { type: "monster", system: {}, items: build }, actorPolicy({ items: build }));
  check("unstamped, the stored item stands in for the build's and is never refreshed", keptAsIs.replace.items.remove.length === 0 && keptAsIs.replace.items.add.length === 0);
  const adopted = refreshPlan({ ...unstamped, items: [stored({ flags: { [M]: { minted: true } } })] }, { type: "monster", system: {}, items: build }, actorPolicy({ items: build }));
  check("stamped, a repair rewrites it in place and creates nothing", adopted.replace.items.update.map((u) => u._id).join() === "old00000000001" && !adopted.replace.items.remove.length && !adopted.replace.items.add.length);
  const judge = { _id: "mine0000000001", name: "Lantern", type: "item", system: {} };
  const both = refreshPlan({ ...unstamped, items: [stored({ flags: { [M]: { minted: true } } }), judge] }, { type: "monster", system: {}, items: build }, actorPolicy({ items: build }));
  check("and a Judge's own item stays", !both.replace.items.remove.includes("mine0000000001"));
}

/* --- an edit inside the block the import wrote: read against the digest the stamp records --- */
{
  const ID = "def.trap.test";
  const KEY = sumKey("system.description", ID);
  const page = (text) => stamped(text);
  const built = (text) => ({ type: "acks-extras.trap", system: { level: 1, description: page(text) }, flags: { [M]: { cookbook: { id: ID } } } });
  const stored = (description, sums) => ({
    type: "acks-extras.trap",
    name: "Wire (XX)",
    system: { level: 3, description },
    flags: { [M]: { cookbook: { id: ID, ...(sums ? { sums } : {}) } } },
  });
  const sumsOfPlan = (plan) => plan.update.flags?.[M]?.cookbook?.sums;
  const written = (plan) => "description" in (plan.update.system ?? {});
  // What the editor does to a block without changing a word.
  const reserialized = (block) =>
    block.replace(/<div data-acks-entry="([^"]*)" class="([^"]*)">/, '<div class="$2" data-acks-entry="$1">\n').replaceAll("</p>", "</p>\n").replace("Old passage.", "Old&nbsp;passage.");

  const old = page("Old passage.");
  const sums = { [KEY]: blockDigest(old) };

  const plain = refreshPlan(stored(old, sums), built("New passage."), REPAIR.trap);
  check("an untouched block is rewritten, and the stamp records the digest of the block written",
    written(plain) && plain.keptProse.length === 0 && sumsOfPlan(plain)[KEY] === blockDigest(page("New passage.")));

  const edited = refreshPlan(stored(page("Old passage, reworded by hand."), sums), built("New passage."), REPAIR.trap);
  check("an edit inside the block is kept and reported, the stamp left as the import wrote it",
    !written(edited) && edited.keptProse.join() === "description" && !sumsOfPlan(edited));

  check("a block the editor re-serialized, its words as written, is rewritten",
    written(refreshPlan(stored(reserialized(old), sums), built("New passage."), REPAIR.trap)) && reserialized(old) !== old);

  const unstamped = refreshPlan(stored(page("Old passage, reworded by hand."), null), built("New passage."), REPAIR.trap);
  check("a document with no stamp reads as unedited and is rewritten", written(unstamped) && unstamped.keptProse.length === 0);
  check("as does one whose stamp holds a digest of some other field", written(refreshPlan(stored(page("Anything."), { [sumKey("system.details.biography", ID)]: "00000000" }), built("New passage."), REPAIR.trap)));

  const forced = refreshPlan(stored(page("Old passage, reworded by hand."), sums), built("New passage."), { ...REPAIR.trap, force: true });
  check("a forced repair writes over the edit and stamps what it wrote", written(forced) && sumsOfPlan(forced)[KEY] === blockDigest(page("New passage.")));

  check("a block the Judge took out is no edit of this kind", written(refreshPlan(stored("", sums), built("New passage."), REPAIR.trap)));
  check("a page that equals the stored text is not held", written(refreshPlan(stored(old, { [KEY]: "00000000" }), built("Old passage."), REPAIR.trap)));

  // Held, taken, then the page changes again: the stamp advanced with the take, so the block it wrote is not an edit.
  const heldRun = decidedPolicy(stored(page("Old passage, reworded by hand."), sums), built("New passage."), REPAIR.trap, { uuid: "Item.t1", cite: "XX p.9" });
  check("under a decision an edit inside the block is listed as an edit of the field",
    heldRun.edits.length === 1 && heldRun.edits[0].path === "system.description" && heldRun.edits[0].current === page("Old passage, reworded by hand."));
  const takeKey = "Item.t1#system.description";
  const takenRun = decidedPolicy(stored(page("Old passage, reworded by hand."), sums), built("New passage."), REPAIR.trap, { uuid: "Item.t1", decision: { take: new Set([takeKey]) } });
  const takenPlan = refreshPlan(stored(page("Old passage, reworded by hand."), sums), built("New passage."), takenRun.policy);
  check("taken, the page's block is written and the stamp records it, though the guard was lifted",
    takenRun.edits.length === 0 && written(takenPlan) && sumsOfPlan(takenPlan)[KEY] === blockDigest(page("New passage.")));
  const afterTake = stored(page("New passage."), sumsOfPlan(takenPlan));
  const nextRun = refreshPlan(afterTake, built("New passage, reread."), REPAIR.trap);
  check("and a later read of a changed page rewrites the block it wrote, holding nothing", written(nextRun) && nextRun.keptProse.length === 0);

  // A monster's prose is one stamped block per flag field, each its own slot.
  const lore = (text) => bookText([text], "XX p.9", { id: "def.monster.test", book: "xx", page: 11 });
  const FKEY = sumKey("flags.extras.description.lore", "def.monster.test");
  const monsterBuilt = (a, b) => ({ type: "monster", system: {}, flags: { [M]: { cookbook: { id: "def.monster.test" }, extras: { description: { lore: lore(a), combat: lore(b) } } } } });
  const monsterStored = (text, sums) => ({ type: "monster", name: "Beast", system: {}, flags: { [M]: { cookbook: { id: "def.monster.test", ...(sums ? { sums } : {}) }, extras: { description: { lore: text, combat: lore("Old combat.") } } } } });
  const fresh = refreshPlan(monsterStored(lore("Old lore."), { [FKEY]: blockDigest(lore("Old lore.")) }), monsterBuilt("New lore.", "New combat."), REPAIR.monster);
  check("a monster's prose fields are each stamped as written",
    fresh.update.flags[M].cookbook.sums[FKEY] === blockDigest(lore("New lore.")) && fresh.update.flags[M].extras.description.combat === lore("New combat."));
  const hand = refreshPlan(monsterStored(lore("Old lore, as the Judge has it."), { [FKEY]: blockDigest(lore("Old lore.")) }), monsterBuilt("New lore.", "New combat."), REPAIR.monster);
  check("an edit inside one field's block keeps that field alone, and only the other is stamped",
    hand.keptProse.join() === "flags.extras.description.lore" && !("lore" in hand.update.flags[M].extras.description)
    && hand.update.flags[M].extras.description.combat === lore("New combat.") && !(FKEY in hand.update.flags[M].cookbook.sums));

  // A biography is two blocks under one id; both are read.
  const bio = (text) => `${stamped(text)}<div class="acks-extras-importer-book-text" data-acks-entry="def.trap.test"><p>As printed.</p></div>`;
  const BKEY = sumKey("system.details.biography", ID);
  const bioStored = (text, sums) => ({ type: "monster", name: "Beast", system: { details: { biography: text } }, flags: { [M]: { cookbook: { id: ID, ...(sums ? { sums } : {}) } } } });
  const bioBuilt = { type: "monster", system: { details: { biography: bio("New bio.") } }, flags: { [M]: { cookbook: { id: ID } } } };
  const bioPolicy = actorPolicy(bioBuilt);
  const bioSums = { [BKEY]: blockDigest(bio("Old bio.")) };
  check("a biography whose two blocks read as written is rewritten and stamped",
    refreshPlan(bioStored(bio("Old bio."), bioSums), bioBuilt, bioPolicy).update.flags[M].cookbook.sums[BKEY] === blockDigest(bio("New bio.")));
  check("an edit inside its second block is kept",
    refreshPlan(bioStored(bio("Old bio.").replace("As printed.", "As printed, amended."), bioSums), bioBuilt, bioPolicy).keptProse.includes("details.biography"));
}

/* --- a new document records the digests of the blocks it is created with --- */
{
  const ID = "def.trap.test";
  const data = { type: "acks-extras.trap", name: "Wire", system: { description: stamped("A passage."), notes: "" }, flags: { [M]: { cookbook: { id: ID, book: "xx" } } } };
  const out = withBlockSums(data);
  check("creation data carries the digest of its description block under its stamp, beside what it had",
    out.flags[M].cookbook.sums[sumKey("system.description", ID)] === blockDigest(stamped("A passage.")) && out.flags[M].cookbook.id === ID && out.flags[M].cookbook.book === "xx");
  check("the data it was given is not changed", !("sums" in data.flags[M].cookbook));
  const monster = withBlockSums({ type: "monster", flags: { [M]: { cookbook: { id: ID }, extras: { description: { lore: stamped("Lore."), combat: "" } } } } });
  check("a monster's prose flags are stamped by their path", Object.keys(monster.flags[M].cookbook.sums).join() === sumKey("flags.extras.description.lore", ID));
  const table = withBlockSums({ name: "Table", description: stamped("Rows."), flags: { [M]: { cookbook: { id: ID } } } });
  check("a roll table's description is stamped as `description`", Object.keys(table.flags[M].cookbook.sums).join() === sumKey("description", ID));
  const bare = { name: "x", system: { description: stamped("A passage.") } };
  check("data with no cookbook stamp, or no block, is returned as it came", withBlockSums(bare) === bare && withBlockSums({ ...data, system: { description: "<p>Plain.</p>" } }).flags[M].cookbook.sums === undefined);
}

/* --- a library document's name and picture are edits of a reset, and are written only where taken --- */
{
  const source = { name: "Hall", img: "pictures/old.webp", type: "monster", system: { ac: { value: 5 } } };
  const built = { name: "Great Hall", img: "modules/fixture/art/hall.png", type: "monster", system: { ac: { value: 6 } } };
  const held = decidedPolicy(source, built, {}, { uuid: "Actor.lib1", library: true });
  check("a library document's differing name and picture are held as edits, in that order", held.edits.map((e) => e.path).join() === "name,img");
  check("each names what the document holds and what the build gives", held.edits[0].current === "Hall" && held.edits[0].page === "Great Hall" && held.edits[1].page === "modules/fixture/art/hall.png");
  const heldPlan = refreshPlan(source, built, held.policy);
  check("kept, neither is written, while the system fields are", !("name" in heldPlan.update) && !("img" in heldPlan.update) && heldPlan.update.system.ac.value === 6);
  const taken = decidedPolicy(source, built, {}, { uuid: "Actor.lib1", library: true, decision: { all: "take" } });
  const takenPlan = refreshPlan(source, built, taken.policy);
  check("taken, both are written and neither is left standing", taken.edits.length === 0 && takenPlan.update.name === "Great Hall" && takenPlan.update.img === "modules/fixture/art/hall.png");
  const oneKey = decidedPolicy(source, built, {}, { uuid: "Actor.lib1", library: true, decision: { take: new Set(["Actor.lib1#name"]) } });
  const onePlan = refreshPlan(source, built, oneKey.policy);
  check("a name alone taken writes the name and holds the picture", onePlan.update.name === "Great Hall" && !("img" in onePlan.update) && oneKey.edits.map((e) => e.path).join() === "img");
  const noArt = decidedPolicy(source, { ...built, img: undefined }, {}, { uuid: "Actor.lib1", library: true, decision: { all: "take" } });
  check("a build with no picture writes none and never a blank", !("img" in refreshPlan(source, { ...built, img: undefined }, noArt.policy).update) && noArt.edits.length === 0);
  const same = decidedPolicy({ ...source, name: "Great Hall" }, built, {}, { uuid: "Actor.lib1", library: true });
  check("a name the build matches is no edit", same.edits.map((e) => e.path).join() === "img");
  const plain = decidedPolicy(source, built, {}, { uuid: "Actor.lib1" });
  check("without `library` the name and picture stay out of it, as before", plain.edits.length === 0 && !("name" in refreshPlan(source, built, plain.policy).update));
  const cls = decidedPolicy(source, built, REPAIR.class, { uuid: "Item.c1", library: true });
  check("a library class's name is held like any other, though its policy writes the name", !("name" in refreshPlan(source, built, cls.policy).update) && cls.edits[0].path === "name");
}

/* --- a repair of a document nobody edited lists nothing, whatever kind it is and whichever version wrote it --- */

/** @typedef {{prose?: string[], proseFlags?: string[]}} Prosed */
/** @typedef {{name: string, system: {gmNotes: string}, flags: Record<string, {cookbook: {sums: Record<string, string>}}>}} Stored */

/** @type {(html: string) => string} A block as an earlier version wrote it, its attributes in another order. */
const asEarlier = (html) => html.replaceAll(/<(?<tag>div|a) (?<rest>[^>]*?) (?<cls>class="[^"]*")>/gu, "<$<tag> $<cls> $<rest>>");
/** @type {(paths: string[] | undefined, value: string) => object} */
const valueAt = (paths, value) => {
  const out = {};
  for (const path of paths ?? []) setPath(out, path, value);
  return out;
};
/** @type {(type: string, policy: Prosed, html: string, title: string) => Stored} */
const ledger = (type, rules, html, title) => /** @type {Stored} */ (withBlockSums({
  name: title, img: "modules/fixture/ledger.webp", type, system: valueAt(rules.prose, html),
  flags: { [M]: { ...valueAt(rules.proseFlags, html), cookbook: { id: "def.trap.test", book: "rr", printed: "Ledger" } } },
}));
/** @type {(have: Stored, page: Stored, policy: Prosed) => string} */
const listedPaths = (have, page, rules) => decidedPolicy(have, page, rules, { uuid: "Item.a", library: true }).edits.map(({ path }) => path).join();

const pageText = `${stamped("A passage.")}<p>A line of the module's.</p>`;
const personPolicy = /** @type {Prosed} */ (actorPolicy({ system: { details: { biography: pageText } }, flags: { [M]: { extras: {} } } }));
for (const [kind, rules] of /** @type {[string, Prosed][]} */ (Object.entries({ ...REPAIR, person: personPolicy }))) {
  const page = ledger(kind, rules, pageText, "Ledger");
  check(`${kind}: nothing is listed`, listedPaths(ledger(kind, rules, asEarlier(pageText), "Ledger (RR)"), page, rules) === "");
  check(`${kind}: a name that lost its book's tag is offered it back`, listedPaths(page, page, rules) === "name" && libraryName(page, page) === "Ledger (RR)");
}
const hall = ledger("acks-extras.location", {}, "", "Ledger");
check("a place's name takes no tag", listedPaths(hall, hall, {}) === "");

// A domain with its liege's figures, as an earlier version stored them beside the page's text and as they are built now.
const domainRead = {
  rulerName: "", classification: "", alignment: "", peasant: null, urban: null, marketClass: null, investmentGp: null, structures: [], revenue: {}, expenses: {},
  otherRevenue: [], otherExpenses: [], tributeGp: null, morale: {}, vassals: new Map(),
};
const liegeRow = { tract: false, count: null, hexLabels: [], families: 0, notes: "<p><strong>Realm</strong>: 12</p>" };
const domain = /** @type {Stored} */ (withBlockSums(domainRecordData({ entryId: "xx.domain", book: "xx", name: "Hold", read: domainRead, gmNotes: stamped("A passage."), taken: liegeRow })));
const domainNotes = domain.system.gmNotes;
/** @type {(current: string, held: object) => Promise<number>} How many edits a repair lists for the notes a domain holds. */
const notesListed = async (current, held) => {
  /** @type {{edits: object[], seen: Set<string>, refused: number}} */
  const count = { edits: [], seen: new Set(), refused: 0 };
  const ask = () => Promise.resolve(keepsJudgeProse(/** @type {Parameters<typeof keepsJudgeProse>[0]} */ (held), "system.gmNotes", current, domainNotes));
  await withRewrite({ held: new Map(), tally: count, decision: "keep" }, ask);
  return count.edits.length;
};
check("a domain's figures stand in the import's own block", domainNotes.includes("Realm") && !handWrittenProse(domainNotes));
check("notes stored with the figures beside the block are no edit", (await notesListed(asEarlier(`${stamped("A passage.")}${liegeRow.notes}`), {})) === 0);
check("a figure changed in the block is one", (await notesListed(domainNotes.replace("12", "13"), domain)) === 1);
check("and so is a line added", (await notesListed(`${domainNotes}<p>Seen at dusk.</p>`, domain)) === 1);

/* --- a retired stamp key is deleted; every key STAMP_KEYS lists stays, the build's or another step's --- */
{
  const Deletion = globalThis.foundry.data.operators.ForcedDeletion;
  const held = { id: "def.monster.test", merged: ["def.monster.old"], printed: "Printed", book: "xx", unaudited: true, cite: "XX p.1", sums: { "system.x": "abc" }, read: { stamp: "kept" }, controls: ["def.place.test"] };
  const source = { type: "monster", system: {}, flags: { [M]: { cookbook: held } } };
  const build = { type: "monster", system: {}, flags: { [M]: { cookbook: { id: "def.monster.test", cite: "XX p.2", type: "beast" } } } };
  const stamp = refreshPlan(source, build, REPAIR.monster).update.flags[M].cookbook;
  check("a retired stamp key is deleted", stamp.unaudited instanceof Deletion);
  check("the key the build still writes is written", stamp.cite === "XX p.2" && stamp.type === "beast");
  check("the identity keys are not deleted", ["id", "merged", "printed", "book"].every((k) => !(stamp[k] instanceof Deletion)));
  check("the digests and the record of what was read are not deleted", !(stamp.sums instanceof Deletion) && !(stamp.read instanceof Deletion));
  check("a relation another step writes after the build is not deleted", !("controls" in stamp));
  const written = refreshPlan(source, monsterBuilt, REPAIR.monster).update.flags[M].cookbook;
  check("the digests the plan writes merge as before", written.sums && typeof written.sums === "object" && !(written.sums instanceof Deletion));
}

/* --- minted embedded documents are rewritten in place, so their ids stay --- */
{
  const Deletion = globalThis.foundry.data.operators.ForcedDeletion;
  const rec = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  // Foundry's merge of an update: objects merge, a forced deletion removes the key, the rest replace.
  const merge = (to, from) => {
    for (const [k, v] of Object.entries(from)) {
      if (v instanceof Deletion) delete to[k];
      else if (rec(v) && rec(to[k])) merge(to[k], v);
      else to[k] = structuredClone(v);
    }
  };
  let serial = 0;
  const filled = (data) => ({ _id: `made${++serial}`, _stats: { c: 1 }, img: "default.svg", sort: 0, effects: [], ...structuredClone(data) });
  class Holder {
    constructor(store, calls) {
      this.store = store;
      this.calls = calls;
    }

    #collection(name) {
      return { get: (id) => (this.store[name].find((d) => d._id === id) ? new Row(this.store[name].find((d) => d._id === id), this.calls, true) : undefined) };
    }

    get items() { return this.#collection("items"); }
    get effects() { return this.#collection("effects"); }
    async deleteEmbeddedDocuments(type, ids) {
      this.calls.push(["delete", type, ids]);
      for (const id of ids) this.store[type === "Item" ? "items" : "effects"].splice(this.store[type === "Item" ? "items" : "effects"].findIndex((d) => d._id === id), 1);
    }

    async updateEmbeddedDocuments(type, updates) {
      this.calls.push(["update", type, updates.map((u) => u._id)]);
      const list = this.store[type === "Item" ? "items" : "effects"];
      for (const { _id, ...rest } of updates) merge(list.find((d) => d._id === _id), rest);
    }

    async createEmbeddedDocuments(type, datas) {
      this.calls.push(["create", type, datas.map((d) => d.name)]);
      this.store[type === "Item" ? "items" : "effects"].push(...datas.map(filled));
    }
  }
  class Row extends Holder {
    constructor(data, calls, held = false) {
      const row = held ? data : filled(data);
      super({ effects: row.effects }, calls);
      this.row = row;
    }

    toObject() { return structuredClone(this.row); }
  }
  class Actor extends Holder {
    name = "Guard";
    async update() {}
    toObject() { return { type: "monster", name: "Guard", system: {}, flags: { [M]: { cookbook: { id: "x" } } }, items: structuredClone(this.store.items) }; }
  }
  const weapon = (name, formula, over = {}) => ({ type: "weapon", name, system: { damage: { base: { formula } } }, flags: { [M]: {} }, ...over });
  const heldWeapon = (id, name, formula, over = {}) => ({ _id: id, _stats: { c: 0 }, img: "old.svg", sort: 0, effects: [], ...weapon(name, formula), flags: { [M]: { minted: true } }, ...over });
  const run = async (items, build) => {
    const calls = [];
    const doc = new Actor({ items: structuredClone(items), effects: [] }, calls);
    await refreshImported(doc, { type: "monster", system: {}, items: build }, actorPolicy({ items: build }));
    return { doc, calls, items: doc.store.items };
  };

  const kept = await run([heldWeapon("axe000000000001", "Axe", "1d4")], [weapon("Axe", "1d6")]);
  check("a repair keeps the held id and recreates nothing", kept.items.map((d) => d._id).join() === "axe000000000001" && kept.calls.every(([kind]) => kind === "update"));
  check("the held item takes the build's figures", kept.items[0].system.damage.base.formula === "1d6");

  const twins = await run([heldWeapon("bite00000000001", "Bite", "1"), heldWeapon("bite00000000002", "Bite", "2")], [weapon("Bite", "5"), weapon("Bite", "6")]);
  check("duplicates pair one to one in order", twins.items.map((d) => `${d._id}:${d.system.damage.base.formula}`).join() === "bite00000000001:5,bite00000000002:6");
  const fewer = await run([heldWeapon("bite00000000001", "Bite", "1"), heldWeapon("bite00000000002", "Bite", "2")], [weapon("Bite", "5")]);
  check("a held minted item the build no longer has is deleted", fewer.items.map((d) => d._id).join() === "bite00000000001" && fewer.calls.some(([kind, , ids]) => kind === "delete" && ids.join() === "bite00000000002"));
  const more = await run([heldWeapon("bite00000000001", "Bite", "1")], [weapon("Bite", "5"), weapon("Kick", "3")]);
  check("a built item with no match is created, the match kept", more.items.map((d) => d.name).join() === "Bite,Kick" && more.items[0]._id === "bite00000000001" && more.calls.some(([kind, , names]) => kind === "create" && names.join() === "Kick"));
  const retyped = await run([heldWeapon("claw00000000001", "Claw", "1")], [{ ...weapon("Claw", "1"), type: "feature" }]);
  check("a type change is a delete and a create", retyped.items.length === 1 && retyped.items[0]._id !== "claw00000000001" && retyped.items[0].type === "feature");

  const stale = await run(
    [heldWeapon("axe000000000001", "Axe", "1d4", { system: { damage: { base: { formula: "1d4" }, gone: { x: 1 } }, retiredField: true }, flags: { [M]: { minted: true, retiredFlag: 1 }, other: { a: 1 } }, effects: [{ _id: "fx0000000000001", name: "Glow", changes: [{ key: "old" }], icon: "old.svg" }, { _id: "fx0000000000002", name: "Dim" }] })],
    [weapon("Axe", "1d6", { effects: [{ name: "Glow", changes: [{ key: "new" }] }, { name: "Shine" }] })],
  );
  const axe = stale.items[0];
  check("a nested system field the build dropped does not survive", !("gone" in axe.system.damage) && !("retiredField" in axe.system));
  check("a module flag the build dropped, and another module's, do not survive", !("retiredFlag" in axe.flags[M]) && !("other" in axe.flags) && axe.flags[M].minted === true);
  check("a picture the build does not name returns to the default", axe.img === "default.svg");
  const equal = (a, b) => {
    try {
      assert.deepStrictEqual(a, b);
      return true;
    } catch {
      return false;
    }
  };
  check("the item equals a fresh create apart from its id, stats and effects", equal({ ...axe, _id: 0, _stats: 0, effects: 0 }, { ...filled(weapon("Axe", "1d6", { flags: { [M]: { minted: true } } })), _id: 0, _stats: 0, effects: 0 }));
  check("an item's own effect keeps its id and takes the build's, a dropped one goes and a new one comes", axe.effects.map((e) => e._id).slice(0, 1).join() === "fx0000000000001" && axe.effects[0].changes[0].key === "new" && !("icon" in axe.effects[0]) && axe.effects.map((e) => e.name).join() === "Glow,Shine");

  const judge = { _id: "judge0000000001", type: "weapon", name: "Axe", system: { damage: { base: { formula: "9" } } }, flags: {}, effects: [] };
  const mixed = await run([judge, heldWeapon("lamp000000000001", "Lamp", "1")], [weapon("Axe", "1d6"), weapon("Lamp", "2")]);
  check("a Judge's unminted item stands in and is not touched", mixed.items.find((d) => d._id === "judge0000000001").system.damage.base.formula === "9" && mixed.items.filter((d) => d.name === "Axe").length === 1);
  check("and the minted one beside it is still rewritten in place", mixed.items.find((d) => d._id === "lamp000000000001").system.damage.base.formula === "2");
  const activation = (over) => ({ flags: { [M]: { minted: true, itemRun: { activation: { kind: "consume", ...over } } } } });
  const stamped = await run(
    [heldWeapon("fuse000000000001", "Fuse", "1", activation({ bearerUuid: "Actor.a", left: 2 }))],
    [weapon("Fuse", "1", { flags: { [M]: { itemRun: { activation: { kind: "consume" } } } } })],
  );
  check("the stamp a create hook wrote on an item is carried through its rewrite", stamped.items[0].flags[M].itemRun.activation.bearerUuid === "Actor.a" && stamped.items[0].flags[M].itemRun.activation.left === 2);
  const quiet = await run([heldWeapon("axe000000000001", "Axe", "1d6", { system: { damage: { base: { formula: "1d6" } } }, img: "default.svg", flags: { [M]: { minted: true } } })], [weapon("Axe", "1d6")]);
  check("a document that already equals the build is not written", quiet.calls.length === 0);
  const owned = await run([heldWeapon("axe000000000001", "Axe", "1d4", { ownership: { default: 0, user00000000001: 3 } })], [weapon("Axe", "1d6")]);
  check("an embedded item's ownership is left out of its rewrite", owned.items[0].ownership?.user00000000001 === 3 && owned.items[0].system.damage.base.formula === "1d6");
  const versioned = await run([heldWeapon("axe000000000001", "Axe", "1d4", { system: { damage: { base: { formula: "1d4" } }, _schemaVersion: 8 } })], [weapon("Axe", "1d6")]);
  check("the schema version the system stamped at create survives a rewrite whose build names none", versioned.items[0].system._schemaVersion === 8 && versioned.items[0].system.damage.base.formula === "1d6");
}

console.log(`test-refresh: ${pass} passed`);

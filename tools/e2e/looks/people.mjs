// @ts-check
/** The windows about people and creatures, each with the documents it stands on. Every name and figure is the walk's own. */
import { menuRow, openRow, pressed, sheetRow, toolRow, windowOf, call } from "./windows.mjs";

/** @typedef {import("./windows.mjs").WindowRow} WindowRow */
/** A class of the walk's own with four levels. */
export const WARDEN = {
  type: "acks-extras.class",
  system: { key: "reedWarden", hitDie: "1d6", levels: [1, 2, 3, 4].map((level) => ({ level, xp: (level - 1) * 1000, title: "", hd: `${String(level)}d6` })) },
};
/** A henchman on a market's list, every field the list keeps. */
export const CANDIDATE = {
  id: "", segment: "", privateToUuid: "", name: "", gender: "", culture: "", age: 30, occupation: "", appearance: "", hitDice: "", profCount: null,
  lastResolutionId: "", highlightFor: "", monthLong: true, networkFor: "", kind: "henchman", quantity: 1, level: 0, classKey: "", classRarity: "", template: "",
  attributes: { str: 10, int: 10, wil: 10, dex: 10, con: 10, cha: 10 }, hpRoll: null, doubleD100: [], wageGp: 5, wageUnit: "month", troopType: "", specialistType: "",
  availableFromTime: 0, status: "available", refusals: [], notes: "",
};
const CASTER = { type: "character", system: { spells: { enabled: true } } };
/** A character with something on every page a figure can stand on. */
const PERSON = {
  type: "character",
  system: { hp: { value: 6, max: 9 }, spells: { enabled: true }, details: { level: 2 } },
  items: [
    { name: "Eel spear", type: "weapon", system: { damage: { base: { formula: "1d6" } } } }, { name: "Reed coat", type: "armor" }, { name: "Rope", type: "item" },
    { name: "Gold Pieces", type: "money", system: { coppervalue: 100, quantity: 30 } }, { name: "Reed Sense", type: "ability", system: { rollTarget: 11, rollType: "above" } },
    { name: "Still water", type: "spell", system: { lvl: 1 } },
  ],
};
const follower = (/** @type {string} */ type) => ({ type, flags: { core: { sheetClass: "acks-extras.FollowerCardSheet" } } });
/** One stack of eight in a group, its creature kept with it. */
const BAND = {
  type: "acks-extras.group",
  system: { stacks: [{ key: "reedstack0000001", template: { type: "monster", label: "Reed folk", snapshot: { name: "Reed folk", type: "monster", system: { hp: { hd: "1d8", value: 4, max: 4 } } } }, size: { current: 8, initial: 8 } }] },
};
const TOWN = { type: "acks-extras.location", system: { market: { marketClassOverride: 4 } } };

/** @type {WindowRow[]} */
export const PEOPLE = [
  sheetRow("character sheet", "AcksCharacterSheet", "Actor", PERSON),
  sheetRow("monster sheet", "FullMonsterSheet", "Actor", { type: "monster", system: { hp: { hd: "2d8", value: 9, max: 9 } }, flags: { core: { sheetClass: "acks-extras.FullMonsterSheet" } } }),
  sheetRow("follower card", "FollowerCardSheet", "Actor", follower("character")),
  sheetRow("group sheet", "GroupSheet", "Actor", BAND),
  sheetRow("creature template", "TemplateSheet", "Actor", { type: "acks-extras.template" }),
  sheetRow("attitude", "AttitudeSheet", "Item", { type: "acks-extras.attitude" }),
  sheetRow("class", "ClassSheet", "Item", { ...WARDEN, system: { ...WARDEN.system, builder: { enabled: true } } }),
  sheetRow("race", "RaceSheet", "Item", { type: "acks-extras.race" }),
  sheetRow("magic type", "MagicTypeSheet", "Item", { type: "acks-extras.magicType" }),
  sheetRow("starting template", "StartingTemplateSheet", "Item", { type: "bundle", flags: { core: { sheetClass: "acks-extras.StartingTemplateSheet" } } }),
  {
    name: "class picker", shows: "ClassAssignApp",
    ground: async ({ judge, ledger, tag }) => {
      await ledger.create("Item", { name: `Reed Warden ${tag}`, ...WARDEN });
      const { uuid } = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
      return async () => {
        await call(judge, "classes/assign-app.mjs", "openClassPicker", { doc: uuid });
        return windowOf(judge, "ClassAssignApp");
      };
    },
  },
  openRow({ name: "legacy", shows: "LegacyApp", kind: "Actor", data: PERSON, file: "classes/legacy.mjs", opener: "openLegacy" }),
  openRow({ name: "official sheet", shows: "SheetPdfApp", kind: "Actor", data: PERSON, file: "character-sheet/pdf/app.mjs", opener: "openSheetPdf", args: (uuid) => [{ actor: { doc: uuid } }] }),
  openRow({ name: "roster", shows: "RosterApp", kind: "Actor", data: PERSON, file: "henchmen/apps/roster-app.mjs", opener: "openRosterApp" }),
  openRow({ name: "hiring board", shows: "BoardWindow", kind: "Actor", data: TOWN, file: "henchmen/apps/board-window.mjs", opener: "openHiringBoard" }),
  toolRow("hireling throw", "ThrowDialog", "henchmen/apps/throw-dialog.mjs", "openThrowDialog", "reactionToHiring", {}),
  openRow({ name: "influence", shows: "InfluenceApp", kind: "Actor", data: PERSON, file: "influence/influence-app.mjs", opener: "new default", args: (uuid) => [{ actor: { doc: uuid } }] }),
  openRow({ name: "hit points", shows: "HpApp", kind: "Actor", data: PERSON, file: "lib/apps/hp-app.mjs", opener: "openHpTool", args: (uuid) => [{ actors: [{ doc: uuid }] }] }),
  toolRow("group generator", "GroupGenerator", "monsters/group-generator.mjs", "openGroupGenerator", {}),
  openRow({ name: "recipe editor", shows: "RecipeEditor", kind: "Actor", data: { type: "monster" }, file: "monsters/recipe-editor.mjs", opener: "openRecipeEditor" }),
  openRow({ name: "kits", shows: "KitsWindow", kind: "Actor", data: BAND, file: "monsters/kits-app.mjs", opener: "openKits", args: (uuid) => [{ doc: uuid }, { scope: "stack" }] }),
  openRow({ name: "congregation", shows: "DevotionWindow", kind: "Actor", data: CASTER, file: "magic/apps/devotion-window.mjs", opener: "openDevotion" }),
  openRow({ name: "blood sacrifice", shows: "SacrificeWindow", kind: "Actor", data: CASTER, file: "magic/sacrifice-record-live.mjs", opener: "openSacrifice" }),
  {
    name: "cast", shows: "CastDialog",
    ground: async ({ judge, ledger, tag }) => {
      const hero = await ledger.create("Actor", { name: `Wren ${tag}`, ...CASTER });
      const spell = await ledger.create("Item", { name: "Still water", type: "spell", system: { lvl: 1 } }, { parent: hero.uuid });
      return () => pressed(judge, hero.uuid, { page: "magic", control: `[data-item-id="${spell.id}"] [data-action="spellCast"]`, shows: "CastDialog", button: "right" });
    },
  },
  menuRow("homeland languages", "HomelandLanguagesMenu", "homelandLanguages"),
];

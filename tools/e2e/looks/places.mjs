// @ts-check
/** The windows about places, factions and domains, and what is opened from a place. Every name and figure is the walk's own. */
import { eachLook, openRow, pressed, sheetRow } from "./windows.mjs";

/** @typedef {import("./windows.mjs").WindowRow} WindowRow */
const PLACE = "acks-extras.location";
const TOWN = { type: PLACE, system: { market: { marketClassOverride: 4, urbanFamilies: 500 } } };
const BOUT = { id: "reedbout00000001", kind: "To a fall", a: { name: "Reed" }, b: { name: "Sedge" }, oddsA: 3, oddsB: 1, value: 60, prize: null, fix: 0, winner: "" };
const LAIR = { id: "reedlair", name: "Reed cell", who: "Moss folk (3)", minds: 0, feet: 40 };
const UNREST = {
  type: PLACE,
  system: { unrest: {
    noise: { levels: [{ id: "loud", name: "Loud", steps: [{ feet: 50, needs: 1 }] }], causes: [{ id: "drum", name: "A drum", level: "loud" }], lairs: [LAIR] },
    sleeper: { chance: 100, wakes: [{ id: "guard", name: "Reed guard", roll: "2", unit: "round" }] },
    altars: { list: [{ id: "slab", name: "Moss slab" }], brings: [{ id: "shade", name: "Moss shade" }] },
    clearing: { bands: [{ id: "reeve", name: "Reeve", here: 9, stops: 2, come: 1, most: 4 }], rooms: [{ id: "cell", name: "Reed cell", who: "Moss folk (3)" }] },
  } },
};
const RING = { type: PLACE, system: { market: { urbanFamilies: 50 }, games: { heading: "The ring", card: [BOUT], sponsoring: { open: true, perFamily: 2 } } } };
const SCHOOL = { type: "acks-extras.faction", system: { kind: "school", school: { terms: { worth: 100, rent: 50 } } } };

/** @type {WindowRow[]} */
export const PLACES = [
  ...eachLook(sheetRow("place", "LocationSheet", "Actor", TOWN)),
  sheetRow("domain", "DomainSheet", "Actor", { type: "acks-extras.domain" }),
  sheetRow("faction", "FactionSheet", "Actor", { type: "acks-extras.faction" }),
  sheetRow("school", "FactionSheet", "Actor", SCHOOL),
  openRow({ name: "vagaries", shows: "VagariesWindow", kind: "Actor", data: { type: "acks-extras.domain" }, file: "domains/apps/vagaries-window.mjs", opener: "openVagaries" }),
  openRow({ name: "who is here", shows: "OccupantsWindow", kind: "Actor", data: TOWN, file: "location/apps/occupants-window.mjs", opener: "openOccupants" }),
  openRow({ name: "what stirs", shows: "UnrestWindow", kind: "Actor", data: UNREST, file: "location/apps/unrest-window.mjs", opener: "openUnrest" }),
  openRow({ name: "meeting", shows: "MeetingWindow", kind: "Actor", data: UNREST, file: "location/apps/unrest-meet.mjs", opener: "openMeeting", args: (uuid) => [{ doc: uuid }, { lair: LAIR.id }] }),
  openRow({ name: "games setup", shows: "GamesSetup", kind: "Actor", data: RING, file: "location/apps/games-setup.mjs", opener: "openGamesSetup" }),
  {
    name: "games", shows: "GamesWindow",
    ground: async ({ judge, ledger, tag }) => {
      const { uuid } = await ledger.create("Actor", { name: `Reed ring ${tag}`, ...RING });
      return () => pressed(judge, uuid, { page: "games", control: '[data-action="openGames"]', shows: "GamesWindow" });
    },
  },
  openRow({ name: "sponsor", shows: "SponsorWindow", kind: "Actor", data: RING, file: "location/apps/sponsor-window.mjs", opener: "openSponsor" }),
  openRow({ name: "storage", shows: "StorageManager", kind: "Actor", data: TOWN, file: "location/apps/storage-manager.mjs", opener: "openStorageManager" }),
  openRow({ name: "demand generator", shows: "DemandGenerator", kind: "Actor", data: TOWN, file: "markets/apps/demand-generator.mjs", opener: "openDemandGenerator" }),
  {
    name: "shop item", shows: "ShopItemWindow",
    ground: async ({ judge, ledger, tag }) => {
      await ledger.create("Item", { name: `Tarn lantern ${tag}`, type: "item", system: { cost: 3 } });
      const { uuid } = await ledger.create("Actor", { name: `Reed market ${tag}`, ...TOWN });
      return () => pressed(judge, uuid, { page: "trade", control: '[data-action="openShopItem"]', shows: "ShopItemWindow" });
    },
  },
  {
    name: "item design", shows: "ItemDesignWindow",
    ground: async ({ judge, ledger, tag }) => {
      const mage = await ledger.create("Actor", { name: `Wren ${tag}`, type: "character" });
      const project = { id: "reedproject00001", kind: "item", subject: { name: "Reed wand" }, researcher: mage.uuid, status: "open" };
      return openRow({ name: "item design", shows: "ItemDesignWindow", kind: "Actor", data: { type: PLACE, flags: { "acks-extras": { magic: { projects: [project] } } } }, file: "magic/apps/item-design-window.mjs", opener: "openItemDesign", args: (uuid) => [{ doc: uuid }, project.id] })
        .ground({ judge, ledger, tag });
    },
  },
];

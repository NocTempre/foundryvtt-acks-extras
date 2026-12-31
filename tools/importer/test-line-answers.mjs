// @ts-check
/**
 * What an import owes and what it makes twice, over invented rows and mocked documents: no PDFs, no Foundry.
 *
 * A deleted sheet whose room line another creature stands for now, a family template two books share, and two callers after one creature.
 */
import { libraryPackLabel } from "../../scripts/lib/library.mjs";
import { creatureKeys } from "../../scripts/lib/vocab.mjs";
import { stableDocId } from "../../scripts/lib/source-stamp.mjs";
import { answeredKeyedRows, statedOccupantRows } from "../../scripts/importer/importing/adventure-places.mjs";
import { claimMergedFamilies } from "../../scripts/importer/importing/family-claims.mjs";
import { claimActorImport } from "../../scripts/importer/importing/target.mjs";
import { data } from "../../scripts/importer/importing/state.mjs";
import { noteWiped, settleWiped } from "../../scripts/importer/importing/wiped.mjs";
import { lostEntries, startBlanks, takeBlanks } from "../../scripts/importer/blank-reads.mjs";
import { passed, same } from "../suite.mjs";

/**
 * An actor the import stamped, under the document id its claim derives or the one named.
 * @param {string} claim
 * @param {string} name
 * @param {{under?: string, merged?: string[]}} [given]
 */
function actor(claim, name, { under = claim, merged } = {}) {
  const cookbook = { id: claim, ...(merged ? { merged } : {}) };
  return {
    id: stableDocId(under), uuid: `Actor.${claim}`, name, img: "", type: "monster", system: {}, cookbook,
    flags: { "acks-extras": { cookbook } },
    getFlag: () => cookbook,
    toObject: () => ({}),
    /** @param {Record<string, string[]>} change */
    update(change) {
      cookbook.merged = Object.values(change).flat();
      return Promise.resolve();
    },
  };
}

/**
 * The library's shelf of actors, its index read as it stands when asked and answered some moments later.
 * @param {ReturnType<typeof actor>[]} docs
 */
const shelfOf = (docs) => ({
  collection: "world.x", documentName: "Actor", metadata: { packageType: "world", label: libraryPackLabel("Actor") },
  async getIndex() {
    const seen = docs.map(({ id, flags }) => ({ _id: id, flags }));
    await moments(6);
    return seen;
  },
  getDocument: (/** @type {string} */ id) => Promise.resolve(docs.find((doc) => doc.id === id) ?? null),
});

/** @param {number} count */
async function moments(count) {
  for (let n = 0; n < count; n++) await Promise.resolve();
}

const folders = Object.assign([], { get: () => null });
/** @param {object[]} packs */
const worldOf = (packs) => {
  Object.assign(globalThis, {
    game: { actors: [], items: [], journal: [], tables: [], folders, packs, user: { isGM: true }, i18n: { format: String, localize: String } },
    Folder: { create: (/** @type {{name: string}} */ row) => Promise.resolve({ id: row.name, folder: null, ...row }) },
    Actor: { documentName: "Actor", create: () => Promise.resolve(null) },
  });
};
const books = /** @type {Map<string, object>} */ (/** @type {unknown} */ (data.books));

{
  // A repair deleted two sheets of one room: the first's line is the library's moth now, the second's creature can't be made.
  worldOf([]);
  books.set("zz", { entries: { "zz.room": {} } });
  const moth = actor("yy.dustMoth", "Dust Moth");
  const core = new Map([...creatureKeys(moth.name)].map((key) => [key, moth]));
  const node = { page: 1, fields: { occupants: { "0.name": { text: "Dust Moths" }, "1.name": { text: "Pale Newt" } } } };
  const run = { targetsOf: () => ({ core, own: new Map() }), tally: { rostered: 0, creatures: 0 }, created: { creatures: [] }, unmade: new Set() };
  await noteWiped([actor("zz.room-o0", "Dust Moths"), actor("zz.room-o1", "Pale Newt")], { saved: false, stepOf: () => "" });
  startBlanks();
  await answeredKeyedRows("zz", "zz.room", node, run);
  await settleWiped();
  same("a line the library's creature answers now has lost no sheet, one nobody answers has", lostEntries(), ["zz.room-o1"]);
  takeBlanks();
}

{
  // The room's prose counts two creatures the library holds: one names nobody of the page, one stands for the name at index 1.
  const moth = actor("yy.dustMoth", "Dust Moth");
  worldOf([shelfOf([moth])]);
  const text = "Here a pale newt sleeps.";
  const named = [text.indexOf("pale"), text.indexOf(" sleeps")];
  books.set("zz", { entries: { "zz.room": { occupantsInText: [{ ref: "yy.dustMoth" }, { ref: "yy.dustMoth", named, index: 1 }] } } });
  const run = { tally: { rostered: 0 } };
  await noteWiped([actor("zz.room-o0", "Slate Crawler"), actor("zz.room-o1", "Pale newt")], { saved: false, stepOf: () => "" });
  startBlanks();
  const rows = await statedOccupantRows("zz", "zz.room", { fields: { description: [{ text }] } }, run);
  await settleWiped();
  same("a creature counted by its id stands for the line it names, never for the room's first", [rows?.length, lostEntries()], [2, ["zz.room-o0"]]);
  takeBlanks();
}

{
  // One template made under a family of another book without the note, one that has it, and a creature.
  const old = actor("zz.familyWisp", "Wisp", { under: "yy.familyEmber" });
  const told = actor("zz.familyNewt", "Newt", { under: "yy.familySalamander", merged: ["yy.familySalamander"] });
  worldOf([shelfOf([old, told, actor("zz.emberWisp", "Ember Wisp")])]);
  books.set("yy", { families: { "yy.familyEmber": {}, "yy.familySalamander": {} } });
  const written = [await claimMergedFamilies(), await claimMergedFamilies()];
  same("a merged family template is written the family it was made as, once", [written, old.cookbook.merged], [[1, 0], ["yy.familyEmber"]]);
}

/**
 * How often one creature is built when a second caller asks some moments after the first.
 * @param {number} wait
 */
async function buildsWhenAskedAfter(wait) {
  /** @type {ReturnType<typeof actor>[]} */
  const docs = [];
  worldOf([shelfOf(docs)]);
  let builds = 0;
  const build = async () => {
    builds++;
    await moments(1);
    docs.push(actor("zz.twin", "Twin"));
    return docs.at(-1);
  };
  const ask = /** @type {(id: string, make: () => Promise<unknown>) => Promise<unknown>} */ (/** @type {unknown} */ (claimActorImport));
  const first = ask("zz.twin", build);
  await moments(wait);
  await Promise.all([first, ask("zz.twin", build)]);
  return builds;
}

{
  /** @type {number[]} */
  const made = [];
  for (let wait = 0; wait < 24; wait++) made.push(await buildsWhenAskedAfter(wait));
  same("two callers after one creature make it once, whenever the second asks", [...new Set(made)], [1]);
}

console.log(`line answers: ${passed} checks passed`);

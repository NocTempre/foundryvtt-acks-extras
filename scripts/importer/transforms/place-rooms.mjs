// @ts-check
/**
 * Stage 2 transform: the rooms of an entry that describes several (`meta.room`), and who stands in each. A room's row
 * states its `occupants`: the printed `index` of a stat line of the entry, with `count` a span of the entry's text that
 * holds how many, or `dice` a span of the line's printed count, `note` a span of the text that says when they are there, and `of` the entry that prints the line where another does. It opens no book, matches no word and links nothing by name.
 */
import { noteBlank } from "../blank-reads.mjs";
import { amountOf, descriptionText, diceExpression, spanText } from "../text-spans.mjs";

/** @typedef {[number, number]} Span */
/** @typedef {{index: number, count?: Span, dice?: Span, note?: Span, of?: string}} Stated */
/** @typedef {{meta?: {parent?: string, roster?: string[]}, occupants?: Stated[], occupantsInText?: object[]}} RoomRow */
/** @typedef {{occupants?: Record<string, unknown>, description?: {text?: string}[]}} EntryFields the entry's executed fields */
/** @typedef {{index: number, name: {text: string}, stats: {hp?: number, text?: string, proficiencies?: string[]}|null, quantity: number|null, formula: string, hp: number[], note: string}} Occupant */

/** The cookbook ids of the rooms. */
const ROOMS = new Set([
  "ax1.fort9a-rn1", "ax1.fort9a-rn2", "ax1.fort9a-rn3", "ax1.fort9a-rn4", "ax1.fort9a-rn5", "ax1.fort9a-rn6", "ax1.fort9a-rn7", "ax1.fort9a-rn8",
  "ax1.fort9a-rn9", "ax1.fort9a-rn10", "ax1.fort9a-rs1", "ax1.fort9a-rs2", "ax1.fort9a-rs3", "ax1.fort9a-rs4", "ax1.fort9a-rs5", "ax1.fort9a-rs6",
  "ax1.fort9a-rs7", "ax1.fort9a-rs8", "ax1.fort9a-rs9", "ax1.fort9a-rs10", "ax1.fort9b-rn1", "ax1.fort9b-rn2", "ax1.fort9b-rn3", "ax1.fort9b-rn4",
  "ax1.fort9b-rn5", "ax1.fort9b-rn6", "ax1.fort9b-rn7", "ax1.fort9b-rn8", "ax1.fort9b-rn9", "ax1.fort9b-rn10", "ax1.fort9b-rs1", "ax1.fort9b-rs2",
  "ax1.fort9b-rs3", "ax1.fort9b-rs4", "ax1.fort9b-rs5", "ax1.fort9b-rs6", "ax1.fort9b-rs7", "ax1.fort9b-rs8", "ax1.fort9b-rs9", "ax1.fort9b-rs10",
  "ax1.fort9c-rn1", "ax1.fort9c-rn2", "ax1.fort9c-rn3", "ax1.fort9c-rn4", "ax1.fort9c-rn5", "ax1.fort9c-rn6", "ax1.fort9c-rn7", "ax1.fort9c-rn8",
  "ax1.fort9c-rn9", "ax1.fort9c-rn10", "ax1.fort9c-rs1", "ax1.fort9c-rs2", "ax1.fort9c-rs3", "ax1.fort9c-rs4", "ax1.fort9c-rs5", "ax1.fort9c-rs6",
  "ax1.fort9c-rs7", "ax1.fort9c-rs8", "ax1.fort9c-rs9", "ax1.fort9c-rs10", "ax1.fort9d-rn11", "ax1.fort9d-rs11", "ax1.fort9e-rn11",
  "ax1.fort9e-rs11", "ax1.fort9f-rn11", "ax1.fort9f-rs11", "ax1.fort14a-r1", "ax1.fort14a-r2", "ax1.fort14a-r3", "ax1.fort14a-r4", "ax1.fort14a-r5",
  "ax1.fort14a-r6", "ax1.fort14a-r7", "ax1.fort14a-r8", "ax1.fort14a-r9", "ax1.fort14a-r10", "ax1.fort14a-r11", "ax1.fort14a-r12", "ax1.fort14b-r1",
  "ax1.fort14b-r2", "ax1.fort14b-r3", "ax1.fort14b-r4", "ax1.fort14b-r5", "ax1.fort14b-r6", "ax1.fort14b-r7", "ax1.fort14b-r8", "ax1.fort14b-r9",
  "ax1.fort14b-r10", "ax1.fort14b-r11", "ax1.fort14b-r12", "ax1.fort11c-l-rc1", "ax1.fort11c-l-rc2", "ax1.fort11c-l-rc3", "ax1.fort11c-l-rd1",
  "ax1.fort11c-l-rd2", "ax1.fort11c-l-rd3", "ax1.fort11c-l-re1", "ax1.fort11c-l-re2", "ax1.fort11c-l-re3", "ax1.fort11c-l-rf1", "ax1.fort11c-l-rf2",
  "ax1.fort11c-l-rf3", "ax1.fort11c-l-rg1", "ax1.fort11c-l-rg2", "ax1.fort11c-l-rg3", "ax1.fort11c-l-rh1", "ax1.fort11c-l-rh2", "ax1.fort11c-l-rh3",
  "ax1.fort11c-l-ri1", "ax1.fort11c-l-ri2", "ax1.fort11c-l-ri3", "ax1.fort11c-l-rj1", "ax1.fort11c-l-rj2", "ax1.fort11c-l-rj3", "ax1.fort11c-l-rk1",
  "ax1.fort11c-l-rk2", "ax1.fort11c-l-rk3", "ax1.fort11c-l-rl1", "ax1.fort11c-l-rl2", "ax1.fort11c-l-rl3", "ax1.fort11m-p-rm", "ax1.fort11m-p-rn",
  "ax1.fort11m-p-ro", "ax1.fort11m-p-rp", "ax1.fort11q-r-rq", "ax1.fort11q-r-rr", "ax1.fort11q-r-rs", "ax1.fort11u-x-ru", "ax1.fort11u-x-rv", "ax1.fort11u-x-rw",
  "ax1.fort11u-x-rx", "ax1.fort20e-f-re", "ax1.fort20e-f-rf", "ax1.fort20h-k-rh", "ax1.fort20h-k-ri", "ax1.fort20h-k-rj", "ax1.fort20h-k-rk",
  "ax1.fort23f-k-rf", "ax1.fort23f-k-rg", "ax1.fort23f-k-rh", "ax1.fort23f-k-ri", "ax1.fort23f-k-rj", "ax1.fort23f-k-rk", "ax1.l1-46-47-r46",
  "ax1.l1-46-47-r47", "ax1.l1-66-69-r66", "ax1.l1-66-69-r67", "ax1.l1-66-69-r68", "ax1.l1-66-69-r69",
  "ax1.fort1-r1", "ax1.fort1-r2", "ax1.fort2-3-r1", "ax1.fort2-3-r2", "ax1.fort5-8-r1", "ax1.fort5-8-r2", "ax1.fort5-8-r3",
  "ax1.fort10-r1", "ax1.fort15-17-r1", "ax1.fort24-r1",
  "ax3.special11u-8-9-r8", "ax3.special11u-8-9-r9", "ax3.special11u-12-13-r12", "ax3.special11u-12-13-r13", "ax3.special13u-2-r1",
  "ax3.special13u-2-r2", "ax3.special13u-2-r3", "ax3.special13u-2-r4", "ax3.special13u-3-r1", "ax3.special13u-3-r2", "ax3.special14u-6-r1",
  "ax3.special14u-6-r2", "ax3.special28u-3-r1", "ax3.special28u-3-r2", "ax3.special36u-10-r1", "ax3.special36u-10-r2", "ax3.special36u-11-r1",
  "ax3.special36u-11-r2", "ax3.special68u-4-r1", "ax3.special68u-4-r2", "ax3.special68u-9-r1", "ax3.special68u-9-r2", "ax3.special69u-1-r1", "ax3.special69u-1-r2", "ax3.special69u-3-r1",
  "ax3.special69u-3-r2",
  "ax3.special11-6-r1", "ax3.special11-6-r2", "ax3.special11-6-r3", "ax3.special11-6-r4", "ax3.special11-6-r5",
  "ax3.special11-6-r6", "ax3.special11-6-r7", "ax3.special11-6-r8", "ax3.special11-6-r9", "ax3.special25-7-r1",
  "ax3.special25-7-r2", "ax3.special25-7-r3", "ax3.special25-7-r4", "ax3.special25-7-r5", "ax3.special25-7-r6",
  "ax3.special25-7-r7",
  "jj.scenario4-6-ra", "jj.scenario4-6-rb", "jj.scenario5-2-r1", "jj.scenario5-2-r2", "jj.scenario5-2-r3", "jj.scenario5-2-r4", "jj.scenario5-2-r5",
  "jj.scenario5-2-r6", "jj.scenario6-1-ra", "jj.scenario6-1-rb", "jj.scenario6-1-rc", "jj.scenario6-1-r1", "jj.scenario6-1-r2", "jj.scenario6-1-r3",
  "jj.scenario6-1-r4", "jj.scenario6-1-r5", "jj.scenario6-1-r6", "jj.scenario6-1-r7", "jj.scenario6-1-r8", "jj.scenario6-1-r9", "jj.scenario6-1-r10",
  "jj.scenario6-1-r11", "jj.scenario6-1-r12", "jj.scenario6-1-r13", "jj.scenario6-1-r14",
  "ax4.part2-17-r1", "ax4.part2-17-r2", "ax4.part2-17-r3", "ax4.part2-17-r4", "ax4.part2-17-r5", "ax4.part2-17-r6", "ax4.part2-17-r7",
  "ax4.part2-17-r8", "ax4.part2-17-r9", "ax4.part2-21-r1", "ax4.part2-21-r2", "ax4.part2-21-r3", "ax4.part3-23a-r1", "ax4.part3-23a-r2", "ax4.part3-23a-r3",
  "ax5.map1-A8C-r1", "ax5.map1-A8C-r2", "ax5.map1-A8C-r3", "ax5.map1-A8C-r4", "ax5.map3-C5A-r1", "ax5.map3-C5A-r2", "ax5.map3-C5A-r3",
  "ax5.map3-C5A-r4", "ax5.map3-C5A-r5", "ax5.map3-C5B-r1", "ax5.map3-C5B-r2", "ax5.map3-C5B-r3", "ax5.map3-C5B-r4", "ax5.map3-C5C-r1",
  "ax5.map3-C5C-r2", "ax5.map3-C5D-r1", "ax5.map3-C5D-r2",
  "ax6.areaA27-rh", "ax6.areaA27-rw1", "ax6.areaA27-rw2", "ax6.areaA27-rw3", "ax6.areaA27-rw4", "ax6.areaA27-rw5", "ax6.areaA27-re1",
  "ax6.areaA27-re2", "ax6.areaA27-re3", "ax6.areaA27-re4", "ax6.areaA27-re5", "ax6.areaB5-rh", "ax6.areaB5-rw1", "ax6.areaB5-rw2", "ax6.areaB5-rw3",
  "ax6.areaB5-rw4", "ax6.areaB5-rw5", "ax6.areaB5-rw6", "ax6.areaB5-rw7", "ax6.areaB5-re1", "ax6.areaB5-re2", "ax6.areaB5-re3", "ax6.areaB5-re4",
  "ax6.areaB5-re5", "ax6.areaB5-re6", "ax6.areaB5-re7", "ax6.areaB12-rv", "ax6.areaB12-rs", "ax6.areaB14-rv", "ax6.areaB14-rs",
]);

/** @type {(id: string) => boolean} Whether a cookbook id is a room listed here. */
export const isListedRoom = (id) => ROOMS.has(id);

/** @type {(id: string, entries: Record<string, RoomRow>) => boolean} Whether a room of the entry holds the occupants the entry prints, so that the entry's own place holds none. */
export const roomsHoldOccupants = (id, entries) => Object.entries(entries).some(([at, { meta, occupants }]) => ROOMS.has(at) && meta?.parent === id && Boolean(occupants?.length));

/**
 * A room's stated occupants by the entry that prints their lines, in the order the row first names each.
 * @param {RoomRow} row
 * @returns {Map<string, Stated[]>}
 */
export const occupantsByEntry = ({ meta, occupants = [] }) => Map.groupBy(occupants, ({ of }) => of ?? meta?.parent ?? "");

/** @type {(text: string, from: number, to: number) => string|null} */
const rollAt = diceExpression;

/** @type {(text: string, span: Span) => number|null} The whole number a span of the text holds, in figures or words. */
const wholeAt = (text, span) => {
  const amount = amountOf(text, span);
  return Number.isInteger(amount) ? amount : null;
};

/** @type {(text: string, span: Span) => string|null} The words a span of the text holds, null where it holds none. */
const noteAt = (text, span) => {
  const words = spanText(text, span)?.trim() ?? "";
  return words === "" ? null : words;
};

/**
 * One stated occupant read over its entry, with what does not prove named and left blank.
 * @param {Stated} stated
 * @param {EntryFields} fields
 * @returns {{occupant: Occupant|null, problems: string[]}}
 */
function occupantAt({ index, count, dice, note }, { occupants = {}, description = [] }) {
  const name = /** @type {{text: string}|undefined} */ (occupants[`${index}.name`]);
  if (!name?.text) return { occupant: null, problems: [`occupant ${index} is no stat line of the entry`] };
  // A Roll takes a hyphen where the page prints a minus.
  const cell = occupants[`${index}.count`];
  const printed = typeof cell === "string" ? cell.replaceAll("−", "-") : "";
  const text = descriptionText(description);
  const quantity = count ? wholeAt(text, count) : null;
  const formula = dice ? rollAt(printed, dice[0], dice[1]) : null;
  const stats = /** @type {Occupant["stats"]} */ (occupants[`${index}.stats`] ?? null);
  const said = note ? noteAt(text, note) : null;
  /** @type {[Span|undefined, unknown, string][]} */
  const reads = [[count, quantity, "count holds no amount"], [dice, formula, "dice hold no roll"], [note, said, "note holds no words"]];
  const problems = reads.flatMap(([span, value, fault]) => (span && value === null ? [`occupant ${index}: its ${fault}`] : []));
  return { occupant: { index, name, stats, quantity, formula: formula ?? "", hp: stats?.hp === undefined ? [] : [stats.hp], note: said ?? "" }, problems };
}

/**
 * What is wrong with a room's `occupants` against its entry, naming the row and never a word; empty where it is sound.
 * @param {string} id
 * @param {RoomRow} row the register row
 * @param {EntryFields} fields
 * @returns {string[]}
 */
export function roomProblems(id, { occupants = [] }, fields) {
  return [...(ROOMS.has(id) ? [] : ["the room is not listed in place-rooms.mjs"]), ...occupants.flatMap((stated) => occupantAt(stated, fields).problems)];
}

/**
 * Who stands in a room, in the order its row states them; a part that does not prove is left out and noted.
 * @param {string} id
 * @param {RoomRow} row the cookbook entry
 * @param {EntryFields} fields
 * @returns {Occupant[]}
 */
export function roomOccupants(id, { occupants = [] }, fields) {
  return occupants.flatMap((stated) => {
    const { occupant, problems } = occupantAt(stated, fields);
    for (const problem of problems) noteBlank(id, `${problem}, left out`);
    return occupant ? [occupant] : [];
  });
}

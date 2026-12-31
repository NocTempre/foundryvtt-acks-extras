/**
 * The scene screen's view model on plain data: what each seat is shown of the
 * entries, the log, the counts and the presses, the check rows lit for whoever
 * is looking, a body's parts and who is assigned, the drag a member tile carries, and the names an
 * entry and a plan option answer to. Every name, clue and figure here is this
 * file's own invention.
 */
import { THING_KINDS } from "../scripts/lib/place-things-logic.mjs";
import { CODE } from "../scripts/scene-search/constants.mjs";
import { playerLog, sessionEntries } from "../scripts/scene-search/session-logic.mjs";
import { sceneView } from "../scripts/scene-search/scene-logic.mjs";
import { plateNames } from "../scripts/scene-search/plate-logic.mjs";
import { KIND_ROOT, ROOT, beyondParty, buildScreen, entryStatus, findsOf, firstOpenLayer, judgeNotes, logLineOf, memberDragData, memberDropOf, pressOf, tellOf } from "../scripts/scene-search/screen-logic.mjs";
import { holdsThat as ok, passed as checks, sameAs as eq } from "./suite.mjs";

/** @type {(key: string, data?: Record<string, unknown>) => string} Words: the key under the screen's prefix, then its data, so a case reads the exact wording it asserts. */
const t = (key, data = {}) => {
  const bare = key.startsWith(ROOT) ? key.slice(ROOT.length) : key;
  const tail = Object.entries(data).map(([k, v]) => `${k}=${String(v)}`).join(",");
  return tail ? `${bare}[${tail}]` : bare;
};

/** @type {(id: string, kind: string, over?: object) => {id: string, kind: string}} */
const base = (id, kind, over = {}) => ({ id, kind, ref: null, hidden: false, hint: null, point: null, params: {}, layers: {}, state: {}, ...over });
const LIST = [
  base("fresco", THING_KINDS.FIXTURE, { hint: "Cold air at its edge", layers: { hasty: { check: "inspect", yields: { clue: "A procession" } }, methodical: { check: "search", yields: { reveal: ["thing:door"] } } } }),
  base("door", THING_KINDS.EXIT, { hidden: true }),
  base("chest", THING_KINDS.CONTAINER, { layers: { methodical: { check: "search", turns: 3, yields: { lots: ["chest/1", "chest/2"] } } } }),
  base("floor", THING_KINDS.FLOOR),
  base("floor2", THING_KINDS.FLOOR),
];
const session = { sceneId: "s1", placeUuid: "Actor.p", recordMessageId: null, potUuid: "Cards.pot", shown: true, bodies: [], lots: [], log: [] };
const entriesOf = (list = LIST) => sessionEntries({ things: list, session });
const names = (entries) => plateNames(entries, { nameOf: () => "", kindWord: (kind) => t(`${KIND_ROOT}${kind}`) });
const MEMBERS = [
  { actorId: "m1", name: "Sela", owned: true },
  { actorId: "m2", name: "Tobin", owned: false },
];
const readOf = (isGM, list = LIST, over = {}) => {
  const all = entriesOf(list);
  const seen = sceneView(all, { isGM });
  return { session, place: { uuid: "Actor.p", name: "The hall" }, entries: seen, log: [], ...over };
};
const build = (isGM, over = {}, listOver = {}) => {
  const read = readOf(isGM, listOver.list ?? LIST, over.read ?? {});
  return buildScreen({ isGM, read, assignments: [], members: MEMBERS, names: names(read.entries), turn: 14, t, ...over, read });
};
/** @type {(model: {cards: Array<{key: string, name: string, [field: string]: unknown}>}, key: string) => {name: string, [field: string]: unknown}} */
const card = (model, key) => model.cards.find((c) => c.key === key);

/* ---------------- who sees what ---------------- */
{
  const judge = build(true);
  const player = build(false);
  eq(judge.cards.map((c) => c.key), ["thing:fresco", "thing:door", "thing:chest", "thing:floor", "thing:floor2"], "the Judge's board has every entry, the hidden door included");
  eq(player.cards.map((c) => c.key), ["thing:fresco", "thing:chest", "thing:floor", "thing:floor2"], "a player's board lacks the hidden entry");
  eq([card(judge, "thing:door").hidden, card(judge, "thing:door").statusWord, card(judge, "thing:fresco").hidden], [true, "state.hidden", false], "the Judge's hidden entry carries the Hidden tag and state");
  eq(card(judge, "thing:door").notes, [`judge.behind[name=${card(judge, "thing:fresco").name},how=how.methodical]`], "a hidden entry a clue names says which check it is behind");
  const loose = entriesOf([base("pit", THING_KINDS.TRAP, { hidden: true })]);
  eq(judgeNotes(loose[0], loose, names(loose), t), ["judge.showsItself"], "and one no clue names says the Judge shows it");
  eq(card(judge, "thing:chest").notes, ["judge.lots[n=2,how=how.methodical]"], "the Judge reads the lots waiting under the chest's check");
  eq(card(player, "thing:chest").notes, [], "a player reads no Judge notes");
  const dump = JSON.stringify(player);
  ok(!dump.includes("chest/1") && !dump.includes("A procession"), "no unfound lot key and no unfound clue is anywhere in a player's model");
  ok(!JSON.stringify(player).includes("thing:door"), "nor the hidden entry's key");
}

/* ---------------- the open-sheet control ---------------- */
{
  const slain = base("slain", THING_KINDS.BODY, { ref: "Actor.a1" });
  const list = [...LIST, slain];
  const open = () => true;
  const judge = build(true, { sheetOf: open }, { list });
  const word = card(judge, "thing:slain").name;
  eq(card(judge, "thing:slain").sheet, { label: `sheet.label[name=${word}]`, button: "sheet.button", tip: "sheet.tip", gone: false }, "a body's card carries the control, named for the body, with its tooltip");
  eq(judge.cards.filter((c) => c.sheet).map((c) => c.key), ["thing:slain"], "only a body's card carries it: a container, a fixture, an exit and a floor get none");
  const player = build(false, { sheetOf: open }, { list });
  ok(card(player, "thing:slain"), "the player's board still shows the body");
  eq(card(player, "thing:slain").sheet, { label: `sheet.label[name=${card(player, "thing:slain").name}]`, button: "sheet.button", tip: "sheet.tip", gone: false }, "a seat that may view the body's actor is drawn the control");
  const blind = build(false, { sheetOf: () => false }, { list });
  eq(card(blind, "thing:slain").sheet, null, "a seat that may not view it is drawn none, not a disabled one");
  ok(!JSON.stringify(blind).includes("sheet.label"), "no word of the control is anywhere in that seat's model");
  eq(card(build(true, { sheetOf: () => false }, { list }), "thing:slain").sheet, { label: `sheet.label[name=${word}]`, button: "sheet.button", tip: "sheet.goneTip", gone: true }, "a body whose actor and token are gone is drawn disabled with its own tooltip");
  eq(card(build(true, {}, { list }), "thing:slain").sheet.gone, true, "with no resolver handed in, nothing is claimed to open");

  // A body the fight dealt (not a place's thing) reads the same, keyed to its own entry.
  const fought = { ...session, bodies: [{ id: "c1", ref: "Actor.a2", name: "Mossback", hidden: false, hint: null, point: null, state: {}, layers: {} }] };
  const read = { session: fought, place: { uuid: "Actor.p", name: "The hall" }, entries: sceneView(sessionEntries({ things: [], session: fought }), { isGM: true }), log: [] };
  const seen = buildScreen({ isGM: true, read, assignments: [], members: MEMBERS, names: names(read.entries), sheetOf: (key) => key === "body:c1", t });
  eq(card(seen, "body:c1").sheet.gone, false, "a body from the fight's record carries the control and asks the resolver by its entry key");
}

/* ---------------- the waiting screen ---------------- */
{
  const hold = { ...session, shown: false };
  const read = { session: hold, place: { name: "The hall" }, entries: [], log: [] };
  const model = buildScreen({ isGM: false, read, assignments: [], members: MEMBERS, names: new Map(), t });
  eq([model.waiting, model.cards], [true, undefined], "a player's screen has nothing to read until the scene is shown");
  const judge = buildScreen({ isGM: true, read: { ...read, entries: readOf(true).entries }, assignments: [], members: MEMBERS, names: names(readOf(true).entries), t });
  eq([judge.waiting, judge.header.shown, judge.header.showState], [false, false, "shown.no"], "the Judge's screen draws and says it is not yet shown");
  eq(build(true).header.showState, "shown.yes", "and says so once it is");
}

/* ---------------- state, finds, the tell ---------------- */
{
  const done = (name, extra = {}) => ({ layers: { [name]: { done: true, by: ["m1"], found: false, ...extra } } });
  const fresco = (state) => entriesOf(LIST.map((x) => (x.id === "fresco" ? { ...x, state } : x))).find((e) => e.key === "thing:fresco");
  eq(entryStatus(fresco({})), "seen", "an entry nobody has checked is Seen");
  eq(entryStatus(fresco(done("hasty"))), "hastily", "one checked hastily says so");
  eq(entryStatus(fresco({ layers: { hasty: { done: true }, methodical: { done: true } } })), "methodically", "and methodically once that check is made, whichever came first");

  const found = fresco(done("hasty", { found: true }));
  const view = sceneView([found, ...entriesOf().filter((e) => e.key !== "thing:fresco")], { isGM: false }).find((e) => e.key === "thing:fresco");
  eq(findsOf(view, undefined, t), ["finds.clue[clue=A procession]"], "a found clue is listed under the plate");
  eq(tellOf(view, [], t), "Cold air at its edge", "the Judge's own line is the tell while something more remains");
  eq(tellOf({ ...view, hint: null }, [{ key: "thing:fresco", code: CODE.VAGUE }], t), "tell.vague", "with no line written, a vague answer reads as the vague words");
  eq(tellOf({ ...view, hint: null }, [], t), "tell.generic", "and otherwise the generic words");
  eq(tellOf(view, [], t) !== "", true, "something more is shown once a check was made");
  const untouched = sceneView(entriesOf(), { isGM: false }).find((e) => e.key === "thing:fresco");
  eq(tellOf(untouched, [], t), "", "but nothing is said at an entry nobody has checked");

  const missed = fresco(done("hasty"));
  eq(findsOf(sceneView([missed], { isGM: true })[0], undefined, t), ["finds.nothing"], "a layer checked in vain reads Found nothing");

  const chest = entriesOf().find((e) => e.key === "thing:chest");
  const chestFound = { ...chest, state: { layers: { methodical: { done: true, found: true } } } };
  const chestView = sceneView([chestFound], { isGM: false })[0];
  eq(findsOf(chestView, { n: 2, who: ["Sela"] }, t), ["finds.itemsBy.other[n=2,who=Sela]", "finds.complete"], "the items found there are counted and credited, and nothing more is said to be here");
  eq(findsOf(chestView, { n: 1, who: [] }, t)[0], "finds.items.one[n=1,who=]", "with nobody credited, the count stands alone");
}

/* ---------------- who is looking, the rows, chips and the bar ---------------- */
{
  const read = readOf(true);
  const opt = (key, hasty, methodical, data) => ({ key, layers: [{ layer: "hasty", refusal: hasty, data }, { layer: "methodical", refusal: methodical }] });
  const options = new Map([
    ["m1", [opt("thing:fresco", null, null), opt("thing:chest", "scene:x", null), opt("thing:floor", null, null), opt("thing:floor2", null, null)]],
    ["m2", [opt("thing:fresco", "scene:locked", null), opt("thing:chest", "scene:x", null)]],
  ]);
  const assignments = [
    { actorId: "m1", layer: "hasty", entryKey: "thing:fresco", remaining: 1, resolved: false },
    { actorId: "m2", layer: "methodical", entryKey: "thing:chest", remaining: 1, resolved: false },
    { actorId: "m1", layer: "hasty", entryKey: "thing:floor2", remaining: 1, resolved: true },
  ];
  const reason = (refusal, name) => `${name}:${refusal}`;
  const model = build(true, { read, assignments, options, lookerId: "m1", reason });
  const [fresco, chest] = [card(model, "thing:fresco"), card(model, "thing:chest")];
  eq(fresco.rows.map((r) => [r.layer, r.label, r.sub, r.chips.map((c) => c.name), r.assign, r.barred]), [
    ["hasty", "check.inspect.hasty", "row.cost.round", ["Sela"], "", false],
    ["methodical", "check.search.methodical", "row.cost.turn.one[n=1]", [], "assign.button[name=Sela]", false],
  ], "a card has its two checks with their cost, and lights the one whoever is looking may still be given");
  eq([chest.rows[0].sub, chest.rows[0].barred, chest.rows[0].assign], ["row.cost.round. Sela:scene:x", true, ""], "a check they may not make is greyed and says why");
  eq([chest.rows[1].sub, chest.rows[1].bar, chest.rows[1].barTip, chest.rows[1].chips[0].name], ["row.cost.turn.other[n=3]", 67, "row.barTip[done=2,total=3]", "Tobin"], "a check of several turns shows a bar at the share done");
  eq(card(model, "thing:floor2").rows[0].chips, [], "an entry resolved this turn lists no chip");
  eq(fresco.rows[0].chips[0].tip, `chip.unassign[name=Sela,entry=${fresco.name},check=check.inspect.hasty]`, "a chip the seat may remove carries its own label");
  eq(fresco.rows[0].states.map((s) => [s.to, s.on]), [["unchecked", true], ["nothing", false], ["found", false]], "the Judge sets a check's state by hand, the standing one marked");
  eq(model.members.map((m) => [m.name, m.at, m.on]), [["Sela", `member.at[entry=${fresco.name},how=how.hasty]`, true], ["Tobin", `member.at[entry=${chest.name},how=how.methodical]`, false]], "the party says where each member is assigned and who is looking");
  eq([model.round, model.spend], ["button.round.one[n=1]", "button.spend.one[n=1]"], "each press says how many checks it resolves");
  const other = build(true, { read, options, lookerId: "m2", reason });
  eq([card(other, "thing:fresco").rows[0].sub, card(other, "thing:fresco").rows[0].assign], ["row.cost.round. Tobin:scene:locked", ""], "another looker lights other checks");
  const player = build(false, { lookerId: "m1", options });
  eq([player.members.map((m) => m.mayLook), player.round, player.spend], [[true, false], "button.askRound.other[n=0]", "button.askSpend.other[n=0]"], "a player looks with their own character only, and their presses ask");
  ok(player.cards.every((c) => c.rows.every((r) => r.states.length === 0)) && player.needs.length === 0, "and is drawn no hand control and no Judge's warning");
  const none = new Map(MEMBERS.map((m) => [m.actorId, [opt("thing:chest", "scene:x", "scene:x")]]));
  eq(beyondParty(read.entries, none).map((e) => e.key), ["thing:chest"], "what nobody in the party may look for is named to the Judge");
  eq(beyondParty(read.entries, options), [], "and nothing is where one of them may");
  const state = (extra) => ({ read: { entries: read.entries.map((e) => (e.key === "thing:chest" ? { ...e, state: { layers: { hasty: { done: true }, methodical: { done: true, found: true, by: ["m1"] } } }, moreRemains: false } : e)) }, lookerId: "m1", options, ...extra });
  const over = build(true, state({}));
  eq([over.done.map((d) => d.key), card(over, "thing:chest")], [["thing:chest"], undefined], "an entry with nothing left leaves the board for the looked-through list");
  const glanced = { state: { layers: { hasty: { done: true } } }, hidden: true, more: ["reveal"], moreRemains: false };
  ok(card(build(true, { lookerId: "m1", options, read: { entries: read.entries.map((e) => (e.key === "thing:chest" ? { ...e, ...glanced } : e)) } }), "thing:chest"), "a hidden entry that was only glanced at stays on the Judge's board");
  const again = card(build(true, state({ reopened: ["thing:chest"] })), "thing:chest").rows[1];
  eq([again.sub, again.assign, again.barred], ["result.foundBy[who=Sela]", "", true], "opened again it says who found it, and a found check offers no assigning");
}

/* ---------------- a body's parts ---------------- */
{
  const list = [base("slain", THING_KINDS.BODY)];
  const part = (id, over = {}) => ({ id, name: `Part ${id}`, value: 5, turns: 2, done: false, ruined: false, ...over });
  const parts = new Map([["thing:slain", [part("a"), part("b", { turns: null }), part("c", { done: true })]]]);
  const seen = (isGM) => card(build(isGM, { parts, lookerId: "m1", partReason: (_key, id) => (id === "b" ? "why" : "") }, { list }), "thing:slain");
  eq(seen(true).parts.map((p) => [p.name, p.sub, p.over, p.assign, p.byHand]), [
    ["Part a", "row.cost.turn.other[n=2]. part.worth[gp=5]", "", "part.assign[name=Sela]", "part.byHand[part=Part a]"],
    ["Part b", "part.worth[gp=5]. why", "", "", "part.byHand[part=Part b]"],
    ["Part c", "row.cost.turn.other[n=2]. part.worth[gp=5]", "part.taken", "", ""],
  ], "each part says its turns and worth, who may take it, why not, and that it is gone");
  eq([seen(false).parts[0].sub, seen(false).parts[0].byHand], ["row.cost.turn.other[n=2]", ""], "a player reads no worth and has no hand control");
  eq(seen(true).rows[0].label, "check.pockets", "a body's hasty check turns out its pockets");
}

/* ---------------- counts and the presses ---------------- */
{
  const model = build(true, { unfound: 3 });
  eq([model.openText, model.unfoundText], ["count.open.other[n=4]", "count.unfound.other[n=3]"], "the bar counts what is left to look into, the hidden entry apart, and tells the Judge what is unfound");
  eq(build(false, { unfound: 3 }).unfoundText, "", "a player is never told how much is unfound");
  eq(pressOf([{ layer: "hasty", resolved: false }, { layer: "hasty", resolved: true }, { layer: "methodical", resolved: false }, { layer: "harvest", resolved: false }]), { round: 1, turn: 2 }, "a press counts what is assigned and not yet resolved, a harvest among a turn's");
  eq([model.turnText, build(true, { turn: null }).turnText], ["turn.label[n=14]", ""], "the party's turn count prints where the clock is known");
}

/* ---------------- the log ---------------- */
{
  const rows = [
    { actorId: "m1", key: "thing:fresco", layer: "hasty", code: CODE.FOUND, clue: "A procession", more: ["reveal"], card: "msg1" },
    { actorId: "m2", key: "thing:floor", layer: "hasty", code: CODE.FOUND_NOTHING, clue: null, more: ["lots"], card: "msg2" },
    { actorId: "m2", key: "thing:chest", layer: "methodical", code: CODE.VAGUE, clue: null, more: [] },
    { actorId: "m1", key: "thing:door", layer: "methodical", code: CODE.FOUND, clue: null, more: [] },
  ];
  const throwOf = (id) => (id === "msg1" ? { total: 17, target: 12 } : null);
  const judge = build(true, { read: { log: rows }, throwOf });
  eq(judge.log.length, 4, "the Judge's log has every row");
  eq(judge.log[3].throw, "log.throw[total=17,target=12]", "the Judge reads the throw from the Judges' card, newest row first so the oldest is last");
  eq(judge.log[2].text, "finds.nothing log.more", "and a miss as Found nothing");
  const keep = playerLog(rows, ["thing:fresco", "thing:floor", "thing:chest"]);
  const player = build(false, { read: { log: keep }, throwOf });
  eq(player.log.map((l) => [l.cls, l.text, l.throw]), [
    ["is-miss", "tell.vague", ""],
    ["is-miss", "", ""],
    ["is-hit", "finds.clue[clue=A procession] log.more", ""],
  ], "a player's log blanks a miss, keeps a found clue and the vague words, and carries no throw even where the Judges' card is readable");
  const line = logLineOf({ actorId: "zz", key: "thing:nope", layer: "methodical", code: null, more: [] }, { names: new Map(), memberName: () => "", throwOf, isGM: false, t });
  eq(line.head, "log.checked[lead=log.lead.methodical,who=log.someone,entry=,how=how.methodical]", "a row naming a member or entry the seat cannot read still prints who-and-what words");
}

/* ---------------- the drag and the drop ---------------- */
{
  eq(memberDropOf(memberDragData("m1")), "m1", "a member tile's drag reads back as the member");
  eq([memberDropOf("not json"), memberDropOf('{"type":"other","actorId":"m1"}'), memberDropOf('{"type":"acks-extras.sceneMember"}'), memberDropOf("")], [null, null, null, null], "a drop that is no member drag names nobody");
  eq(firstOpenLayer({ layers: [{ layer: "hasty", refusal: "r" }, { layer: "methodical", refusal: null }] }), "methodical", "a drop on a card takes the first check the member may attempt");
  eq([firstOpenLayer({ layers: [{ layer: "hasty", refusal: "r" }] }), firstOpenLayer(null)], [null, null], "and none where every check is refused");
}

/* ---------------- plate names ---------------- */
{
  const list = [{ key: "a", kind: "floor" }, { key: "b", kind: "floor" }, { key: "c", kind: "container" }, { key: "d", kind: "body" }];
  const out = plateNames(list, { nameOf: (e) => (e.key === "d" ? "  Ogre " : ""), kindWord: (k) => `K${k}` });
  eq([...out], [["a", "Kfloor 1"], ["b", "Kfloor 2"], ["c", "Kcontainer"], ["d", "Ogre"]], "an entry is named by its document, else the word for its kind, and two alike are told apart by order");
  eq([...plateNames([{ key: "x", kind: "floor" }, { key: "y", kind: "body" }], { nameOf: (e) => (e.key === "x" ? "Same" : "Same"), kindWord: () => "" })], [["x", "Same 1"], ["y", "Same 2"]], "two documents with one name are told apart too");
  eq([...plateNames(null, { nameOf: () => "", kindWord: () => "" })], [], "no entries, no names");
  eq(judgeNotes({ key: "x", layers: { hasty: { yields: { lots: [], reveal: [] } }, methodical: { yields: { lots: [], reveal: [] } } }, state: {}, hidden: false }, [], new Map(), t), [], "an entry with nothing waiting has no note");
}

console.log(`test-scene-screen: ${checks} checks passed`);

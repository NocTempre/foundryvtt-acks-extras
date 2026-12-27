/**
 * Factions: standing is a ledger of the Judge's values, and everything a
 * faction does is a reading of that ledger.
 *
 * What is pinned here. A row counts for a subject set on exactly one branch
 * (everyone, the party, one character), so a party favour and a member's own
 * offence never sum twice. The hunt is asked once per QUARTER: the board
 * changes when the party crosses into another district and never while it
 * stays, so a Judge who cleared the flag is not re-armed by the next turn.
 * The reaction listener names each faction once and stays silent for a mode
 * outside the reaction family. The social-rank fact reads the same chain as
 * every other fact and feeds the status row only when both ranks are known.
 * A market's rarity override answers before the rarity table, and the
 * standing shift prices nothing at the default knob.
 *
 * Run: npm test
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Semaphore } from "./semaphore-mock.mjs";
import { importingSource } from "./importer/importing-source.mjs";

// --- the world the Foundry-bound modules load against -------------------------
class FieldStub {
  constructor(...args) { this.args = args; }
}
globalThis.foundry = {
  utils: { deepClone: (v) => structuredClone(v), randomID: () => "id", setProperty: () => {}, hasProperty: () => false },
  data: { regionBehaviors: { RegionBehaviorType: class {} }, fields: new Proxy({}, { get: () => FieldStub }) },
};
globalThis.Hooks = { on() {}, once() {}, call() {}, callAll() {} };
globalThis.CONST = { TOKEN_DISPLAY_MODES: {}, TOKEN_DISPOSITIONS: {} };
let standingStep = 0;
globalThis.game = {
  user: { isGM: true },
  i18n: { localize: (k) => k, format: (k, d = {}) => `${k}|${d.name ?? `${d.other}>${d.own}:${d.stance}`}` },
  settings: { get: (_m, key) => (key === "standingPerClassStep" ? standingStep : undefined), set() {}, register() {} },
  modules: { get: () => undefined },
  tables: { find: () => null },
  packs: { filter: () => [], get: () => undefined },
  actors: { filter: () => [], find: () => null },
  scenes: [],
};
globalThis.acksExtras ??= {};

const {
  subjectsOf, matchesSubject, sumStanding, rowsFor, isWanted, huntersAmong, classStepsFor, factionRecord,
  relationOf, regardedBy, placesHeld, readableRows, readableLeaderUuid, headcountOf, normalizeStrength, strengthTotal,
  strengthColumnTotals, strengthRevenue,
} = await import("../scripts/factions/standing-logic.mjs");
const { applyHunt, freshSettlement } = await import("../scripts/formation/settlement.mjs");
const { pushFactionModifiers } = await import("../scripts/factions/influence-listener.mjs");
const { addHolding, groundHolder, marketClassShift, setGroundHolder, subjectsOfActor, subjectsOfFormation } = await import("../scripts/factions/standing.mjs");
const { FACTION_TYPE, NOBODY } = await import("../scripts/factions/constants.mjs");
const { LOCATION_TYPE } = await import("../scripts/location/constants.mjs");
const { groundBeside, groundsOf, installFactionWalls } = await import("../scripts/battlemap/faction-walls.mjs");
const { installWallTintPatch } = await import("../scripts/lib/patches/wall-tint.mjs");
const { registerAutomations } = await import("../scripts/lib/automations.mjs");
const { getSocialRank } = await import("../scripts/henchmen/facts.mjs");
const { computeDefaults } = await import("../scripts/influence/actor-data.mjs");
const { overrideRarity, rollMonthlyPool } = await import("../scripts/henchmen/rules/availability.mjs");
const { resolveLevelValue } = await import("../scripts/lib/vocab.mjs");
const { wouldCycle } = await import("../scripts/lib/place-logic.mjs");
globalThis.acksExtras.lib = { resolveLevelValue };

// --- subjects ------------------------------------------------------------------
const subjects = subjectsOf({ partyUuid: "Actor.party", memberUuids: ["Actor.a", "Actor.b", "Actor.a", ""] });
assert.deepEqual(subjects, { partyUuid: "Actor.party", characterUuids: ["Actor.a", "Actor.b"], factionUuids: [] });
assert.deepEqual(subjectsOf(), { partyUuid: "", characterUuids: [], factionUuids: [] });
const withGuild = subjectsOf({ partyUuid: "Actor.party", memberUuids: ["Actor.a"], factionUuids: ["Actor.guild", "", "Actor.guild"] });
assert.deepEqual(withGuild.factionUuids, ["Actor.guild"], "the organisations a side answers for are deduped like its people");

assert.equal(matchesSubject({ scope: "all" }, subjects), true);
assert.equal(matchesSubject({ scope: "faction", uuid: "Actor.guild" }, withGuild), true);
assert.equal(matchesSubject({ scope: "faction", uuid: "Actor.guild" }, subjects), false, "a side in no organisation takes no organisation's row");
assert.equal(matchesSubject({ scope: "faction", uuid: "" }, withGuild), false, "a faction row with no uuid names nobody");
assert.equal(matchesSubject({ scope: "character", uuid: "Actor.guild" }, withGuild), false, "an organisation is not a character");
assert.equal(matchesSubject({ scope: "party", uuid: "Actor.party" }, subjects), true);
assert.equal(matchesSubject({ scope: "party", uuid: "Actor.other" }, subjects), false);
assert.equal(matchesSubject({ scope: "party", uuid: "" }, subjects), false, "a party row with no uuid names nobody");
assert.equal(matchesSubject({ scope: "character", uuid: "Actor.b" }, subjects), true);
assert.equal(matchesSubject({ scope: "character", uuid: "Actor.party" }, subjects), false, "the party is not a character");
assert.equal(matchesSubject({ scope: "nonsense", uuid: "Actor.a" }, subjects), false);
assert.equal(matchesSubject(undefined, subjects), true, "a row with no subject is everyone's");

// --- the ledger ----------------------------------------------------------------
const ledger = [
  { subject: { scope: "all" }, value: 1, source: "manual" },
  { subject: { scope: "party", uuid: "Actor.party" }, value: 2, source: "favour" },
  { subject: { scope: "character", uuid: "Actor.a" }, value: -4, source: "offence" },
  { subject: { scope: "character", uuid: "Actor.z" }, value: -10, source: "offence" },
  { subject: { scope: "party", uuid: "Actor.party" }, value: "3", source: "favour" },
  { subject: { scope: "character", uuid: "Actor.b" }, value: 0, source: "wanted" },
];
assert.equal(sumStanding(ledger, subjects), 2, "1 + 2 - 4 + 3 + 0; the stranger's row is not ours");
assert.equal(sumStanding(ledger, subjects, { source: "favour" }), 5);
assert.equal(sumStanding(ledger, subjects, { source: "crime" }), 0);
assert.equal(sumStanding(undefined, subjects), 0);
assert.deepEqual(rowsFor(ledger, subjects, { source: "offence" }).map((r) => r.value), [-4]);
assert.equal(rowsFor(ledger, subjects).length, 5);
assert.equal(isWanted(ledger, subjects), true, "a member's wanted row wants the party");
assert.equal(isWanted(ledger, subjectsOf({ partyUuid: "Actor.party", memberUuids: ["Actor.a"] })), false);
assert.equal(isWanted([{ subject: { scope: "all" }, value: 0, source: "wanted" }], subjectsOf()), true);

// A row about an organisation counts for every side that answers for it, and
// for no other — the numeric half of a rivalry.
const guildRow = [{ subject: { scope: "faction", uuid: "Actor.guild" }, value: -3, source: "offence" }];
assert.equal(sumStanding(guildRow, withGuild), -3, "the guild's people carry the guild's row");
assert.equal(sumStanding(guildRow, subjects), 0, "a side outside the guild carries none of it");
assert.equal(sumStanding([...ledger, ...guildRow], withGuild), sumStanding(ledger, withGuild) - 3, "a faction row adds once, beside the rest");

// --- hunters -------------------------------------------------------------------
const watch = { uuid: "Actor.watch", controls: ["Region.r1"], standing: [{ subject: { scope: "party", uuid: "Actor.party" }, source: "wanted", value: 0 }] };
const guild = { uuid: "Actor.guild", controls: ["Region.r1"], standing: [{ subject: { scope: "all" }, source: "favour", value: 3 }] };
const cult = { uuid: "Actor.cult", controls: ["Region.r2"], standing: [{ subject: { scope: "all" }, source: "wanted", value: 0 }] };
assert.deepEqual(huntersAmong([watch, guild, cult], "Region.r1", subjects).map((f) => f.uuid), ["Actor.watch"]);
assert.deepEqual(huntersAmong([watch, guild, cult], "Region.r2", subjects).map((f) => f.uuid), ["Actor.cult"]);
assert.deepEqual(huntersAmong([watch, guild, cult], "", subjects), [], "no quarter, no hunt");
assert.deepEqual(huntersAmong([watch], "Region.r1", subjectsOf({ partyUuid: "Actor.others" })), []);

// --- market steps --------------------------------------------------------------
assert.equal(classStepsFor(5, 2), 2);
assert.equal(classStepsFor(-5, 2), -2, "bad standing shrinks the market by whole steps");
assert.equal(classStepsFor(1, 2), 0, "short of a step moves nothing");
assert.equal(classStepsFor(9, 0), 0, "the default knob prices nothing");
assert.equal(classStepsFor(9, -3), 0);
assert.equal(classStepsFor("6", "3"), 2);

// --- the parent walk -----------------------------------------------------------
const index = new Map([
  ["Actor.top", { uuid: "Actor.top", parentUuid: "" }],
  ["Actor.mid", { uuid: "Actor.mid", parentUuid: "Actor.top" }],
  ["Actor.leaf", { uuid: "Actor.leaf", parentUuid: "Actor.mid" }],
]);
assert.equal(wouldCycle("Actor.top", "Actor.leaf", index), true, "the top under its own leaf is a loop");
assert.equal(wouldCycle("Actor.leaf", "Actor.top", index), false);
assert.equal(wouldCycle("Actor.x", "Actor.x", index), true);
assert.equal(wouldCycle("Actor.x", "", index), false);
assert.equal(wouldCycle("Actor.mid", "Actor.stranger", index), false, "an unknown parent walks nowhere");

const record = factionRecord({
  uuid: "Actor.f",
  name: "Watch",
  system: {
    kind: "watch",
    seatUuid: "Actor.keep",
    controls: ["Region.r1"],
    standing: [{ toObject: () => ({ value: 1 }) }],
    members: [{ uuid: "Actor.a" }],
    holdings: [{ toObject: () => ({ uuid: "Actor.gaol", hidden: true }) }],
    relations: [{ uuid: "Actor.guild", stance: "rival" }],
  },
});
assert.deepEqual(record, {
  uuid: "Actor.f", name: "Watch", kind: "watch", parentUuid: "", seatUuid: "Actor.keep", controls: ["Region.r1"],
  standing: [{ value: 1 }], members: [{ uuid: "Actor.a" }], holdings: [{ uuid: "Actor.gaol", hidden: true }],
  relations: [{ uuid: "Actor.guild", stance: "rival" }],
}, "every schema array arrives as plain rows");
assert.equal(factionRecord(null).kind, "other");
assert.deepEqual(factionRecord(null).relations, []);

// --- relations, and the places a faction is behind the door of ------------------
{
  const watchRec = factionRecord({
    uuid: "Actor.watch", name: "Watch",
    system: { seatUuid: "Actor.keep", holdings: [{ uuid: "Actor.gaol" }, { uuid: "Actor.keep" }, { uuid: "" }], relations: [{ uuid: "Actor.guild", stance: "rival", note: "smuggling" }] },
  });
  const guildRec = factionRecord({
    uuid: "Actor.guild", name: "Guild",
    system: { seatUuid: "", relations: [{ uuid: "Actor.watch", stance: "hostile", hidden: true }, { uuid: "Actor.cult", stance: "allied" }] },
  });
  const cultRec = factionRecord({ uuid: "Actor.cult", name: "Cult", system: {} });

  assert.equal(relationOf(watchRec, "Actor.guild").stance, "rival");
  assert.equal(relationOf(watchRec, "Actor.cult"), null, "no row is null, not a neutral one");
  assert.equal(relationOf(watchRec, ""), null);
  assert.equal(relationOf(null, "Actor.guild"), null);
  assert.equal(relationOf(guildRec, "Actor.watch").stance, "hostile", "the two sides are read apart — the relation is directed");

  assert.deepEqual(regardedBy([watchRec, guildRec, cultRec], "Actor.watch"),
    [{ uuid: "Actor.guild", name: "Guild", stance: "hostile", note: "", hidden: true }],
    "the reverse view names who holds the opinion, not whom it is about");
  assert.deepEqual(regardedBy([watchRec, guildRec, cultRec], "Actor.cult").map((r) => r.uuid), ["Actor.guild"]);
  assert.deepEqual(regardedBy([watchRec, guildRec], "Actor.guild").map((r) => r.uuid), ["Actor.watch"]);
  assert.deepEqual(regardedBy([watchRec], "Actor.nobody"), []);
  assert.deepEqual(regardedBy([watchRec], ""), []);

  assert.deepEqual(placesHeld(watchRec), ["Actor.keep", "Actor.gaol"], "the seat comes first and is never listed twice");
  assert.deepEqual(placesHeld(guildRec), [], "a faction with no seat and no holding is behind no door");
  assert.deepEqual(placesHeld(null), []);
}

// --- the hunt, asked once per quarter -------------------------------------------
{
  const fresh = freshSettlement();
  assert.equal(fresh.huntRegion, "");
  assert.equal(fresh.huntedBy, "");
  const hunted = applyHunt(fresh, { regionUuid: "Region.r1", hunterUuid: "Actor.watch" });
  assert.equal(hunted.wanted, true, "entering the hunter's quarter sets the flag");
  assert.equal(hunted.huntedBy, "Actor.watch");
  assert.equal(hunted.huntRegion, "Region.r1");
  assert.equal(applyHunt(hunted, { regionUuid: "Region.r1", hunterUuid: "" }), hunted, "the same quarter is not asked again");
  const cleared = { ...hunted, wanted: false, huntedBy: "" };
  assert.equal(applyHunt(cleared, { regionUuid: "Region.r1", hunterUuid: "Actor.watch" }), cleared, "the Judge's clearing stands while the party stays");
  const moved = applyHunt(cleared, { regionUuid: "Region.r2", hunterUuid: "" });
  assert.equal(moved.huntRegion, "Region.r2");
  assert.equal(moved.wanted, false, "a quarter nobody hunts in leaves the flag as the Judge had it");
  assert.equal(moved.huntedBy, "");
  const kept = applyHunt({ ...hunted }, { regionUuid: "Region.r2", hunterUuid: "" });
  assert.equal(kept.wanted, true, "a ticked flag survives the crossing; only the name clears");
  assert.equal(kept.huntedBy, "");
  const outside = applyHunt(hunted, { regionUuid: "", hunterUuid: "" });
  assert.equal(outside.huntRegion, "");
  assert.equal(outside.huntedBy, "");
  assert.equal(applyHunt(fresh, {}), fresh, "no quarter from no quarter is nothing");
}

// --- whose rows a speaker answers for --------------------------------------------
{
  const lodge = { uuid: "Actor.guild", type: "acks-extras.faction", system: { hasMember: (uuid) => uuid === "Actor.b" } };
  const march = { actorId: "party", members: [{ actorId: "a" }, { actorId: "b" }] };
  /** @type {unknown} */
  const stub = game;
  const world = /** @type {Record<string, unknown>} */ (stub);
  const before = { ...world };
  Object.assign(world, { actors: [lodge], settings: { get: () => ({ f1: march }) } });
  const deeds = [
    { subject: { scope: "party", uuid: "Actor.party" }, value: 1 },
    { subject: { scope: "character", uuid: "Actor.b" }, value: -3 },
    { subject: { scope: "faction", uuid: "Actor.guild" }, value: -10 },
  ];
  /** @param {string} id */
  const held = (id) => sumStanding(deeds, subjectsOfActor({ id, uuid: `Actor.${id}` }));
  assert.equal(held("a"), 1, "a speaker takes the party's rows and none of another member's or their guild's");
  assert.equal(held("b"), -12, "the member takes the party's rows, their own and their guild's");
  assert.equal(held("party"), 1, "the party's own document answers for no single member");
  assert.equal(held("c"), 0, "one who marches in no party takes no party's rows");
  assert.equal(sumStanding(deeds, subjectsOfFormation(march)), -12, "a hunt still looks for the party and every member");
  Object.assign(world, before);
}

// --- the reaction listener -------------------------------------------------------
{
  const guildDoc = { uuid: "Actor.guild", name: "Guild" };
  const watchDoc = { uuid: "Actor.watch", name: "Watch" };
  const nobody = { uuid: "Actor.nobody", name: "Nobody" };
  const values = new Map([["Actor.guild", 2], ["Actor.watch", -1], ["Actor.nobody", 0]]);
  const finders = {
    subjectsOfActor: () => subjects,
    isFaction: (doc) => doc === guildDoc,
    factionsOfMember: () => [guildDoc, watchDoc],
    factionsControlling: () => [guildDoc, nobody],
    authoritiesRostering: () => [watchDoc],
    standingFor: (faction) => values.get(faction.uuid) ?? 0,
    districtUnder: () => ({ uuid: "Region.r1" }),
  };
  const rows = [];
  pushFactionModifiers({ actor: { uuid: "Actor.a" }, targetActor: guildDoc, mode: null, modifiers: rows }, finders);
  assert.deepEqual(rows, [
    { label: "ACKS-FACTIONS.influence.standing|Guild", value: 2 },
    { label: "ACKS-FACTIONS.influence.standing|Watch", value: -1 },
    { label: "ACKS-FACTIONS.influence.authority|Watch", value: 0, note: true },
  ], "each faction once, a zero standing silent, the authority a note the roller keeps");

  const silent = [];
  pushFactionModifiers({ actor: {}, targetActor: guildDoc, mode: "seduction", modifiers: silent }, finders);
  assert.deepEqual(silent, [], "a mode outside the reaction family gets no rows");
  const reaction = [];
  pushFactionModifiers({ actor: {}, targetActor: guildDoc, mode: "hiring", modifiers: reaction }, finders);
  assert.equal(reaction.length, 3, "a reaction-family mode is priced");

  const noDistrict = [];
  pushFactionModifiers({ actor: {}, targetActor: nobody, mode: null, modifiers: noDistrict }, { ...finders, districtUnder: () => null });
  assert.deepEqual(noDistrict, [
    { label: "ACKS-FACTIONS.influence.standing|Guild", value: 2 },
    { label: "ACKS-FACTIONS.influence.standing|Watch", value: -1 },
  ], "outside a district only the target's own factions speak");
  assert.doesNotThrow(() => pushFactionModifiers({ actor: {}, targetActor: null, mode: null, modifiers: null }, finders));
  assert.doesNotThrow(() => pushFactionModifiers(null, finders));
}

// --- what the other side's organisation thinks of the speaker's ------------------
{
  const guildDoc = { uuid: "Actor.guild", name: "Guild" };
  const watchDoc = { uuid: "Actor.watch", name: "Watch" };
  const cultDoc = { uuid: "Actor.cult", name: "Cult" };
  // The target speaks for the Guild; the influencer for the Watch and the Cult.
  const rowsBetween = new Map([
    ["Actor.guild>Actor.watch", { uuid: "Actor.watch", stance: "hostile", hidden: false }],
    ["Actor.guild>Actor.cult", { uuid: "Actor.cult", stance: "rival", hidden: true }],
  ]);
  const base = {
    subjectsOfActor: () => subjects,
    isFaction: (doc) => doc === guildDoc,
    factionsOfMember: (uuid) => (uuid === "Actor.a" ? [watchDoc, cultDoc] : []),
    factionsControlling: () => [],
    authoritiesRostering: () => [],
    standingFor: () => 0,
    districtUnder: () => null,
    relationBetween: (a, b) => rowsBetween.get(`${a.uuid}>${b.uuid}`) ?? null,
    isGM: () => true,
  };
  const context = () => ({ actor: { uuid: "Actor.a" }, targetActor: guildDoc, mode: null, modifiers: [] });

  const judge = context();
  pushFactionModifiers(judge, base);
  assert.deepEqual(judge.modifiers, [
    { label: "ACKS-FACTIONS.influence.relation|Guild>Watch:ACKS-FACTIONS.stance.hostile", value: 0, note: true },
    { label: "ACKS-FACTIONS.influence.relation|Guild>Cult:ACKS-FACTIONS.stance.rival", value: 0, note: true },
  ], "a relation is said, never added: value 0 and marked a note");

  const player = context();
  pushFactionModifiers(player, { ...base, isGM: () => false });
  assert.deepEqual(player.modifiers.map((r) => r.label), ["ACKS-FACTIONS.influence.relation|Guild>Watch:ACKS-FACTIONS.stance.hostile"],
    "a hidden row is the Judge's alone");

  const neutral = context();
  pushFactionModifiers(neutral, { ...base, relationBetween: () => ({ stance: "neutral" }) });
  assert.deepEqual(neutral.modifiers, [], "neutral is the absence of an opinion and says nothing");

  const none = context();
  pushFactionModifiers(none, { ...base, relationBetween: () => null });
  assert.deepEqual(none.modifiers, []);

  const offFamily = { actor: { uuid: "Actor.a" }, targetActor: guildDoc, mode: "seduction", modifiers: [] };
  pushFactionModifiers(offFamily, base);
  assert.deepEqual(offFamily.modifiers, [], "a mode outside the reaction family gets no relation note either");

  // The speaker's own organisation on both sides of the table is not an
  // opinion about anyone: a faction never regards itself.
  const itself = { actor: { uuid: "Actor.a" }, targetActor: watchDoc, mode: null, modifiers: [] };
  pushFactionModifiers(itself, { ...base, isFaction: (doc) => doc === watchDoc, relationBetween: () => ({ stance: "hostile" }) });
  assert.deepEqual(itself.modifiers.filter((r) => r.label.includes("Watch>Watch")), []);
}

// --- a concealed membership never reaches a player's dialog -----------------------
{
  const { isConcealedMember } = await import("../scripts/factions/standing-logic.mjs");
  assert.equal(isConcealedMember([{ uuid: "Actor.t", hidden: true }], "Actor.t"), true);
  assert.equal(isConcealedMember([{ uuid: "Actor.t", hidden: false }], "Actor.t"), false);
  assert.equal(isConcealedMember([{ uuid: "Actor.other", hidden: true }], "Actor.t"), false, "another member's concealment is not this actor's");
  assert.equal(isConcealedMember([{ toObject: () => ({ uuid: "Actor.t", hidden: true }) }], "Actor.t"), true, "a model-backed row reads the same");
  assert.equal(isConcealedMember(undefined, "Actor.t"), false);
  assert.equal(isConcealedMember([{ uuid: "Actor.t", hidden: true }], ""), false);

  // Two organisations roster the target and the speaker: the first openly, the
  // second on a concealed row. An invented pair; neither name is anybody's.
  const openDoc = { uuid: "Actor.open", name: "Open Lodge", system: { members: [{ uuid: "Actor.t", hidden: false }, { uuid: "Actor.s", hidden: false }] } };
  const secretDoc = { uuid: "Actor.secret", name: "Secret Lodge", system: { members: [{ uuid: "Actor.t", hidden: true }, { uuid: "Actor.s", hidden: true }] } };
  const target = { uuid: "Actor.t" };
  const speaker = { uuid: "Actor.s" };
  const standings = new Map([["Actor.open", 1], ["Actor.secret", 4]]);
  const stances = new Map([["Actor.open>Actor.secret", { stance: "rival", hidden: false }], ["Actor.secret>Actor.open", { stance: "hostile", hidden: false }]]);
  const finders = (isGM) => ({
    subjectsOfActor: () => subjects,
    isFaction: () => false,
    factionsOfMember: () => [openDoc, secretDoc],
    factionsControlling: () => [],
    authoritiesRostering: () => [openDoc, secretDoc],
    standingFor: (faction) => standings.get(faction.uuid) ?? 0,
    districtUnder: () => ({ uuid: "Region.r1" }),
    relationBetween: (a, b) => stances.get(`${a.uuid}>${b.uuid}`) ?? null,
    isGM: () => isGM,
  });
  const labelsFor = (isGM) => {
    const context = { actor: speaker, targetActor: target, mode: null, modifiers: [] };
    pushFactionModifiers(context, finders(isGM));
    return context.modifiers.map((r) => r.label);
  };

  const judge = labelsFor(true).join("\n");
  assert.match(judge, /Secret Lodge/, "the Judge's dialog names the concealed organisation");
  const player = labelsFor(false);
  assert.equal(player.some((label) => label.includes("Secret Lodge")), false, "a player's dialog never names it, in a standing row, a relation note or an authority note");
  assert.equal(player.some((label) => label.includes("Open Lodge")), true, "an open membership still speaks");
  assert.deepEqual(
    player.filter((label) => label.includes("standing")),
    ["ACKS-FACTIONS.influence.standing|Open Lodge"],
    "the standing row of a concealed membership is withheld with its label",
  );

  // No finder is supplied for the concealment test, so the listener reads the
  // roster rows the documents carry; a document with no roster conceals nothing.
  const plain = { actor: speaker, targetActor: target, mode: null, modifiers: [] };
  pushFactionModifiers(plain, { ...finders(false), factionsOfMember: () => [{ uuid: "Actor.bare", name: "Bare Lodge" }], authoritiesRostering: () => [], standingFor: () => 2 });
  assert.deepEqual(plain.modifiers.map((r) => r.label), ["ACKS-FACTIONS.influence.standing|Bare Lodge"]);
}

// --- the standing shift at the knob ---------------------------------------------
standingStep = 0;
assert.equal(marketClassShift({ system: {} }, { uuid: "Actor.a" }), 0, "the default knob prices nothing");
standingStep = 2;
assert.equal(marketClassShift({ system: {} }, { uuid: "Actor.a" }), 0, "no faction in the world, no shift");
assert.equal(marketClassShift(null, null), 0);
standingStep = 0;

// --- the social rank fact -------------------------------------------------------
{
  const actor = (items = [], flag = undefined) => ({
    items: items.map((name) => ({ name })),
    getFlag: (_m, key) => (key === "socialRank" ? flag : undefined),
  });
  assert.equal(getSocialRank(actor()), null, "nothing stated is null, not zero");
  assert.deepEqual(getSocialRank(actor([], 3)), { rank: 3, title: "" });
  assert.deepEqual(getSocialRank(actor([], "3")), { rank: 3, title: "" });
  assert.deepEqual(getSocialRank(actor([], { rank: 2, title: "Baron" })), { rank: 2, title: "Baron" });
  assert.deepEqual(getSocialRank(actor([], { title: "Baron" })), { rank: null, title: "Baron" });
  assert.deepEqual(getSocialRank(actor(["Rank: 3 (Baron)"])), { rank: 3, title: "Baron" });
  assert.deepEqual(getSocialRank(actor(["Social Rank: 5 (Count)"])), { rank: 5, title: "Count" });
  assert.deepEqual(getSocialRank(actor(["Rank - 4"])), { rank: 4, title: "" });
  assert.deepEqual(getSocialRank(actor(["Rank: Baron"])), { rank: null, title: "Baron" }, "a title with no rung is a title");
  assert.deepEqual(getSocialRank(actor(["Stronghold: Fort", "rank: 1 (Knight)"])), { rank: 1, title: "Knight" });
  assert.equal(getSocialRank(actor(["Ranking: 3"])), null, "the marker word is exact");
  assert.deepEqual(getSocialRank(actor(["Rank: 9 (King)"], 2)), { rank: 2, title: "" }, "the flag outranks the marker");
}

// --- the status row -----------------------------------------------------------------
{
  const fake = (rank) => ({
    name: `r${rank}`,
    type: "character",
    rank,
    system: { details: { alignment: "", level: 1 } },
    items: [],
    effects: [],
    getFlag: () => undefined,
  });
  const facts = { getSocialRank: (a) => (a.rank == null ? null : { rank: a.rank, title: "" }) };
  globalThis.acksExtras.henchmen = { facts };
  assert.equal(computeDefaults(fake(5), fake(2)).seduction.socialStatus, 3, "rungs above the target");
  assert.equal(computeDefaults(fake(2), fake(5)).seduction.socialStatus, 0, "below the target is nothing, not a penalty");
  assert.equal(computeDefaults(fake(null), fake(2)).seduction.socialStatus, 0, "an unknown rank leaves the row untouched");
  delete globalThis.acksExtras.henchmen;
  assert.equal(computeDefaults(fake(5), fake(2)).seduction.socialStatus, 0, "no facts provider, no auto value");
}

// --- the market's rarity override ---------------------------------------------------
{
  const overrides = [{ classKey: "Mage", rarity: "common" }, { classKey: "thief", rarity: "nonsense" }];
  assert.equal(overrideRarity(overrides, "mage"), "common", "the class is matched without regard to case");
  assert.equal(overrideRarity(overrides, " MAGE "), "common");
  assert.equal(overrideRarity(overrides, "thief"), null, "a tier off the ladder is no override");
  assert.equal(overrideRarity(overrides, "fighter"), null);
  assert.equal(overrideRarity(overrides, ""), null);
  assert.equal(overrideRarity(undefined, "mage"), null);
  const roll = async () => 1;
  // No rarity tables are registered here, so the table cannot answer either
  // way: without the override the class is unknown; with it the override
  // has already answered and the search goes on to what it reads next — the
  // availability table, or for a class proficiency the imported per-rank
  // step, which is not imported here either.
  const bare = await rollMonthlyPool({ kind: "henchmanByClass", classKey: "mage" }, 3, roll);
  assert.equal(bare.error, "unknown-class");
  const overridden = await rollMonthlyPool({ kind: "henchmanByClass", classKey: "mage" }, 3, roll, Math.random, "default", overrides);
  assert.equal(overridden.error, "unknown-rarity", "the override answers before the rarity table");
  const byProf = await rollMonthlyPool({ kind: "henchmanByClassProficiency", classKey: "mage" }, 3, roll, Math.random, "default", overrides);
  assert.equal(byProf.error, "tables-missing", "a class-proficiency search reads the same override, then the per-rank step");
}

// --- what a reader who is not the Judge is told -------------------------------------
{
  // Concealment is a DISPLAY rule: the row is stored either way, and a reader
  // who is not the Judge is simply not handed it. Model-backed rows arrive as
  // documents, so the copy has to survive `toObject`.
  const rows = [
    { uuid: "Actor.open", hidden: false, quantity: 3 },
    { uuid: "Actor.secret", hidden: true, quantity: 40 },
    { toObject: () => ({ uuid: "Actor.doc", hidden: false, quantity: 1 }) },
  ];
  assert.equal(readableRows(rows, true).length, 3, "the Judge holds every row");
  assert.deepEqual(readableRows(rows, false).map((r) => r.uuid), ["Actor.open", "Actor.doc"]);
  assert.deepEqual(readableRows(rows, true).at(-1), { uuid: "Actor.doc", hidden: false, quantity: 1 }, "a document row comes back plain");
  assert.deepEqual(readableRows(undefined, false), []);

  // A secret head is a concealed member row, and the OFFICE is concealed with
  // it: naming a leader beside a roster that leader is missing from publishes
  // the very tie the row hides.
  const body = { leaderUuid: "Actor.secret", members: rows };
  assert.equal(readableLeaderUuid(body, true), "Actor.secret", "the Judge is told who runs it");
  assert.equal(readableLeaderUuid(body, false), "", "a player is not");
  assert.equal(readableLeaderUuid({ leaderUuid: "Actor.open", members: rows }, false), "Actor.open", "an open head is named to anyone");
  assert.equal(readableLeaderUuid({ leaderUuid: "Actor.stranger", members: rows }, false), "Actor.stranger", "a head on no roster is not concealed by absence");
  assert.equal(readableLeaderUuid({ members: rows }, false), "", "a body with no head names none");

  // The tally counts what THIS reader can see. A total carrying the concealed
  // rows announces that there are some.
  assert.equal(headcountOf(rows), 44, "the Judge's strength is every row, each worth its quantity");
  assert.equal(headcountOf(readableRows(rows, false)), 4, "a player counts only what a player can read");
  assert.equal(headcountOf([{ uuid: "Actor.x" }, { quantity: 0 }, { quantity: -2 }]), 3, "a row with no usable quantity is one body");
  assert.equal(headcountOf(), 0);
  // An emptied group is a member holding no bodies, not a body.
  assert.equal(headcountOf([{ uuid: "Actor.g", kind: "group", quantity: 0 }, { uuid: "Actor.p", kind: "actor" }]), 1, "an emptied group row counts none");
  assert.equal(headcountOf([{ uuid: "Actor.g", kind: "group", quantity: 6 }]), 6);
}

// --- an imported body's overview is the Judge's --------------------------------------
{
  const { organisationData } = await import("../scripts/importer/faction-binding.mjs");
  const built = organisationData({
    stamp: { id: "book.org1", cite: "", book: "book", kind: "kind.faction" }, name: "Some Body", kind: "guild",
    gmNotes: "<p>the page's own paragraph</p>", seatUuid: "Actor.seat",
  });
  assert.equal(built.system.gmNotes, "<p>the page's own paragraph</p>", "the briefing lands on the Judge's side of the sheet");
  assert.equal(built.system.notes, "", "and the public field is left for what the city is told");
}

// --- a person is named from the page, never from the row's label ----------------------
{
  // The register ships a NEUTRAL label, so every path that turns an aliased
  // entry into a document has to go and read the printed name. A dropped call
  // here is invisible offline and names a whole book "NPC 1"… "NPC 63".
  const src = importingSource();
  for (const fn of ["async function importAdventureActor", "export async function cookbookImportPoiPlaces", "async function cookbookImportFactions"]) {
    const at = src.indexOf(fn);
    assert.ok(at > 0, `${fn} is still the name of the path this pins`);
    const body = src.slice(at, at + 12_000);
    assert.ok(/name: printedNameOf\(|printedNameOf\(node/.test(body), `${fn} names its document from the page`);
  }
  const transform = readFileSync(new URL("../scripts/importer/transforms/region-places.mjs", import.meta.url), "utf8");
  const build = transform.slice(transform.indexOf("export function placeBuild"), transform.indexOf("\n}\n", transform.indexOf("export function placeBuild")));
  assert.ok(build.length > 0 && build.includes("printedNameOf(node"), "a keyed place is named from the page");
}

// --- strength: the unnamed people, counted --------------------------------------
{
  // The sheet writes what its inputs hold — strings, blanks, a level typed
  // over — and the importer writes what the grid parsed. Both land through
  // one normaliser, so a stored block is always rectangular: every row as
  // wide as the columns, a blank count a zero, a blank level or revenue none.
  const s = normalizeStrength({
    columns: ["Fighters", { label: " Mages " }, {}],
    rows: [
      { level: "3", label: " veterans ", counts: ["4", "", "x", 9], revenue: "12.5" },
      { level: "", label: "", counts: [1], revenue: "" },
      { level: -2, counts: [-3, 2.9], revenue: "none" },
      null,
    ],
    note: "  p.7 ",
    hidden: 1,
  });
  assert.deepEqual(s.columns, [{ label: "Fighters" }, { label: "Mages" }, { label: "" }], "columns are labels, trimmed, from strings or objects");
  assert.deepEqual(s.rows.map((r) => r.counts), [[4, 0, 0], [1, 0, 0], [0, 2, 0]], "every row is cut or padded to the width; blanks and garbage count zero, fractions floor");
  assert.deepEqual(s.rows.map((r) => r.level), [3, null, null], "a level is a whole number or none; a negative one is none");
  assert.deepEqual(s.rows.map((r) => r.label), ["veterans", "", ""], "labels are trimmed");
  assert.deepEqual(s.rows.map((r) => r.revenue), [12.5, null, null], "revenue is a number or none");
  assert.equal(s.note, "p.7");
  assert.equal(s.hidden, false, "only a true boolean hides the table");
  assert.equal(strengthTotal(s), 7);
  assert.deepEqual(strengthColumnTotals(s), [5, 2, 0]);
  assert.equal(strengthRevenue(s), 12.5, "revenue sums the rows that state one");
  assert.equal(strengthRevenue({ columns: [{ label: "a" }], rows: [{ counts: [1], revenue: null }] }), null, "and is none when no row does");
  assert.deepEqual(normalizeStrength(undefined), { columns: [], rows: [], note: "", hidden: false }, "nothing stored is an empty table");
  assert.equal(strengthTotal(normalizeStrength({ columns: [], rows: [{ counts: [5] }] })), 0, "a count with no column to stand under is not counted");
}

// --- who a faction affiliates: members and the holders of its chart, through one getter ---
{
  globalThis.foundry.abstract ??= { TypeDataModel: class {} };
  const { FactionData } = await import("../scripts/factions/data/faction-data.mjs");
  const { default: GroupData } = await import("../scripts/lib/data/group-data.mjs");
  const { isConcealedMember } = await import("../scripts/factions/standing-logic.mjs");
  const unit = (key, parentKey, holderUuid, extra = {}) => ({ key, parentKey, label: key, holderUuid, kind: "", notes: "", hidden: false, gen: {}, ...extra });
  const world = new Map();
  const group = (id, bodies, parent = "") => {
    const system = Object.assign(Object.create(GroupData.prototype), { stacks: [{ size: { current: bodies } }], unit: { parentGroupUuid: parent } });
    const doc = { uuid: `Actor.${id}`, type: "acks-extras.group", system };
    world.set(doc.uuid, doc);
    return doc;
  };
  const priorGame = globalThis.game;
  const priorLookup = globalThis.fromUuidSync;
  globalThis.game = { ...priorGame, actors: { [Symbol.iterator]: () => world.values() } };
  globalThis.fromUuidSync = (uuid) => world.get(uuid) ?? null;

  const war = group("war", 4);
  const gang = group("gang", 3, war.uuid);
  const away = group("away", 2);
  const gone = "Actor.deleted";
  const lone = { uuid: "Actor.lone", type: "character", name: "Lone", system: {} };
  world.set(lone.uuid, lone);
  const faction = Object.assign(Object.create(FactionData.prototype), {
    leaderUuid: lone.uuid,
    members: [{ uuid: war.uuid, name: "Warband", kind: "group", quantity: 99, hidden: false }],
    units: [unit("w", "", war.uuid), unit("g", "w", gang.uuid), unit("a", "w", away.uuid, { hidden: true }), unit("x", "w", gone), unit("e", "w", ""), unit("l", "", lone.uuid, { hidden: true })],
  });

  assert.deepEqual(faction.affiliation.map((r) => r.uuid), [war.uuid, gang.uuid, away.uuid, lone.uuid], "a member row, then each holder once; an empty row and a deleted holder affiliate nobody");
  assert.equal(faction.hasMember(gang.uuid), true, "the holder of a chart row belongs");
  assert.equal(faction.hasMember(gone), false, "a holder the world no longer resolves does not");
  assert.equal(faction.hasMember("Actor.stranger"), false);
  assert.equal(faction.headcount, 4 + 3 + 2 + 1, "the warband and the gang inside it once (its member row and chart row name one holder), the gang away, and the lone leader");
  assert.equal(factionRecord({ uuid: "Actor.f", name: "F", system: faction }).members.length, 4, "the record carries the one list");
  assert.equal(readableLeaderUuid(faction, false), "", "a head held on a hidden chart row is concealed from a player");
  assert.equal(readableLeaderUuid(faction, true), lone.uuid);
  assert.equal(isConcealedMember(faction.affiliation, away.uuid), true, "a hidden chart row conceals its holder's membership");
  assert.equal(isConcealedMember(faction.affiliation, gang.uuid), false);

  // The reaction listener asks the one list: a concealed chart row keeps the faction off a player's dialog.
  const guild = { uuid: "Actor.village", name: "Village", system: faction };
  const dialog = (isGM) => {
    const modifiers = [];
    pushFactionModifiers(
      { actor: { uuid: "Actor.t" }, targetActor: { uuid: away.uuid }, mode: null, modifiers },
      { subjectsOfActor: () => ({}), isFaction: () => false, factionsOfMember: (uuid) => (uuid === away.uuid ? [guild] : []), factionsControlling: () => [], authoritiesRostering: () => [], standingFor: () => 3, districtUnder: () => null, relationBetween: () => null, isGM: () => isGM },
    );
    return modifiers;
  };
  assert.equal(dialog(true).length, 1, "a Judge is told the standing");
  assert.equal(dialog(false).length, 0, "a player is not, since the chart row that affiliates the actor is hidden");

  globalThis.game = priorGame;
  globalThis.fromUuidSync = priorLookup;
}

// --- whose ground a place is, and the colour of its walls ----------------------
{
  /** @type {unknown} */
  const priorGame = globalThis.game;
  let switched = true;
  /** @typedef {{uuid: string, name: string}} Row */
  /** @typedef {Row & {type: string, getFlag?: (scope: string, key: string) => string | undefined}} Actor */
  const faction = (/** @type {string} */ id, /** @type {string | null} */ color, /** @type {Row[]} */ holdings, seat = "") => {
    /** @type {{color: string | null, holdings: Row[], seatUuid: string, controlsRegion: () => boolean, holdsPlace: (uuid: string) => boolean}} */
    const system = { color, holdings, controlsRegion: () => false, seatUuid: seat, holdsPlace: (uuid) => seat === uuid || system.holdings.some((h) => h.uuid === uuid) };
    return {
      documentName: "Actor", uuid: `Actor.${id}`, name: id, type: FACTION_TYPE, system, isOwner: true,
      update: (/** @type {{"system.holdings": Row[]}} */ change) => Promise.resolve(Object.assign(system, { holdings: change["system.holdings"] })),
    };
  };
  const place = (/** @type {string} */ id, parentUuid = "") => {
    /** @type {Map<string, string>} */
    const flags = new Map();
    return { documentName: "Actor", uuid: `Actor.${id}`, name: id, type: LOCATION_TYPE, isOwner: true, system: { parentUuid }, getFlag: (/** @type {string} */ _m, /** @type {string} */ k) => flags.get(k), setFlag: (/** @type {string} */ _m, /** @type {string} */ k, /** @type {string} */ v) => Promise.resolve(flags.set(k, v)), unsetFlag: (/** @type {string} */ _m, /** @type {string} */ k) => Promise.resolve(flags.delete(k)) };
  };
  const area = place("area");
  const room = place("room", area.uuid);
  const other = place("other");
  const seated = place("seated");
  const mill = faction("mill", "#1f3f73", [{ uuid: area.uuid, name: "area" }]);
  const quay = faction("quay", null, [{ uuid: other.uuid, name: "other" }], seated.uuid);
  /** @type {Actor[]} */
  const world = [area, room, other, seated, mill, quay];
  const user = { isGM: true };
  globalThis.game = {
    user, i18n: { localize: (/** @type {string} */ key) => key }, actors: { contents: world, filter: (/** @type {(actor: Actor) => boolean} */ fn) => world.filter(fn), get: (/** @type {string} */ id) => world.find((a) => a.uuid === `Actor.${id}`), [Symbol.iterator]: () => world[Symbol.iterator]() },
    settings: { register: () => undefined, get: (/** @type {string} */ _m, /** @type {string} */ key) => (key === "colorFactionWalls" ? switched : undefined) },
  };
  globalThis.fromUuidSync = (/** @type {string} */ uuid) => world.find((a) => a.uuid === uuid) ?? null;

  assert.equal(groundHolder(area)?.name, "mill", "a holding is what the socket shows");
  assert.equal(groundHolder(room), null, "what a room is inside of is not in its own socket");
  assert.equal(groundHolder(seated)?.name, "quay", "a seat is ground too");
  assert.equal(groundHolder(null), null);

  // Two rooms of the area, one of the other faction's, and open ground: squares of 100, side by side.
  const square = (/** @type {string} */ id, /** @type {number} */ x, /** @type {Row} */ at) => ({
    id, uuid: `Scene.s.Region.${id}`, area: 10_000, behaviors: [], shapes: [], flags: { "acks-extras": { location: at.uuid } }, getFlag: (/** @type {string} */ _m, /** @type {string} */ k) => (k === "location" ? at.uuid : undefined),
    includedInLevel: (/** @type {string} */ level) => level === "ground",
    polygonTree: Object.assign([{ isHole: false, points: [x, 0, x + 100, 0, x + 100, 100, x, 100] }], { testPoint: (/** @type {{x: number, y: number}} */ p) => p.x >= x && p.x <= x + 100 && p.y >= 0 && p.y <= 100 }),
  });
  const regions = [square("a", 0, room), square("b", 100, area), square("c", 200, other)];
  const held = groundsOf(regions);
  const wall = (/** @type {number[]} */ ...c) => ({ c, levels: ["ground"] });
  /** @type {(w: {c: number[], levels: string[]}) => string | null} */
  const named = (w) => /** @type {{faction: Row | null} | null} */ (groundBeside(w, held, 100))?.faction?.name ?? null;
  assert.equal(held.length, 3, "a room answers by the area it is inside of");
  assert.equal(named(wall(0, 0, 0, 100)), "mill", "a wall with ground on one side");
  assert.equal(named(wall(100, 0, 100, 100)), "mill", "a wall inside one faction's ground");
  assert.equal(named(wall(200, 0, 200, 100)), null, "a wall two factions share is neither's");
  assert.equal(named(wall(200, 0, 300, 0)), "quay", "the other faction's own wall");
  assert.equal(named(wall(0, 0, 300, 0)), null, "one long wall past both");
  assert.equal(named(wall(600, 0, 600, 100)), null, "nobody's ground");
  assert.equal(named(wall(0, 0, 0, 0)), null, "a wall of no length");
  assert.equal(named({ c: [0, 0, 0, 100], levels: ["cellar"] }), null, "another level's ground is not beside it");
  assert.equal(named({ c: [0, 0, 0, 100], levels: [] }), "mill", "a wall on every level");
  assert.equal(groundBeside(wall(200, 0, 300, 0), held, 100)?.color, null, "a faction with no colour gives none");

  /** The colour core's drawing is told, for a wall of the drawn scene. */
  /** @type {(wall: Wall) => unknown} */
  let tint = (_wall) => null;
  const core = "core";
  class Wall {
    constructor(/** @type {string} */ category, /** @type {object} */ document) {
      this.document = { ...document, getWallCategory: () => category };
    }

    _getWallColor() {
      return core;
    }
  }
  const scene = { regions, grid: { size: 100 } };
  let redraws = 0;
  globalThis.canvas = { ready: true, scene, walls: { setAllRenderFlags: () => (redraws += 1) } };
  globalThis.foundry.canvas = { placeables: { Wall } };
  globalThis.foundry.utils.debounce = (/** @type {() => void} */ fn) => fn;
  globalThis.libWrapper = {
    register: (/** @type {string} */ _m, /** @type {string} */ _t, /** @type {(this: Wall, wrapped: () => unknown) => unknown} */ fn) => {
      tint = (w) => fn.call(w, () => w._getWallColor());
    },
  };
  registerAutomations();
  installWallTintPatch();
  /** @type {Map<string, (actor: Actor) => void>} */
  const listeners = new Map();
  const changed = (/** @type {Actor} */ actor) => listeners.get("updateActor")?.(actor);
  /** @type {unknown} */
  const priorHooks = globalThis.Hooks;
  globalThis.Hooks = { on: (/** @type {string} */ name, /** @type {(actor: Actor) => void} */ fn) => listeners.set(name, fn) };
  installFactionWalls();
  const own = (category = "normal", c = [0, 0, 0, 100]) => tint(new Wall(category, { c, levels: ["ground"], parent: scene }));
  assert.equal(own(), 0x3D_73_CB, "the faction's colour, light enough for a black map");
  for (const kind of ["door", "secret", "window", "terrain"]) assert.equal(own(kind), core, `a ${kind} keeps core's colour`);
  mill.system.color = "#ffffff";
  changed(mill);
  assert.equal(own(), 0xFF_FF_FF, "a new colour shows with nothing written on the wall");
  assert.equal(redraws, 1, "and the walls are drawn again");
  switched = false;
  assert.equal(own(), core, "switched off");
  switched = true;
  user.isGM = false;
  assert.equal(own(), core, "a player");
  user.isGM = true;

  await setGroundHolder(area, quay);
  assert.deepEqual([groundHolder(area)?.name, mill.system.holdings], ["quay", []], "the faction dropped in takes the place from the one that was there");
  await addHolding(mill, area);
  assert.equal(groundHolder(area)?.name, "quay", "what the Judge dropped in stays when an import adds the first one's holding again");
  await setGroundHolder(room, mill);
  changed(mill);
  assert.deepEqual([own(), own("normal", [100, 0, 200, 0])], [0xFF_FF_FF, core], "a room's own socket comes before its area's");
  await setGroundHolder(room, null);
  changed(mill);
  assert.deepEqual([groundHolder(room), own()], [null, core], "emptied, it is its area's again, whose faction has no colour");
  await setGroundHolder(area, mill);
  await setGroundHolder(room, NOBODY);
  changed(room);
  assert.deepEqual([own(), own("normal", [100, 0, 200, 0]), own("normal", [100, 0, 100, 100])], [core, 0xFF_FF_FF, 0xFF_FF_FF], "a room said to be nobody's stands out of its area");
  await setGroundHolder(room, null);
  changed(room);
  assert.equal(own(), 0xFF_FF_FF, "and an emptied one is the area's");
  await setGroundHolder(seated, mill);
  assert.deepEqual([groundHolder(seated)?.name, quay.system.seatUuid], ["mill", seated.uuid], "a seat is left where it is, and the holder comes first");

  globalThis.Hooks = priorHooks;
  globalThis.game = priorGame;
  delete globalThis.fromUuidSync;
  delete globalThis.canvas;
}

// --- the front page -------------------------------------------------------------
{
  const { FRONT_ACTIONS, frontView } = await import("../scripts/factions/apps/front-page.mjs");
  const covert = { text: "The council in the dark", when: "", page: "", hidden: true };
  const known = { text: "A lamp on every corner", when: "", page: "", hidden: false };
  const faction = { documentName: "Actor", uuid: "Actor.lamps", type: FACTION_TYPE, name: "Lamps", isOwner: true, system: { aims: [covert, known] }, toObject: () => ({ system: { aims: [...faction.system.aims] } }), update: (/** @type {{ "system.aims": object[] }} */ changes) => Promise.resolve(Object.assign(faction.system, { aims: changes["system.aims"] })) };
  const members = [{ uuid: "Actor.head", title: "First lamp" }, { uuid: "Actor.clerk", title: "Clerk" }, { uuid: "Actor.crew", title: "" }];
  const drawn = { leaderUuid: "Actor.head", members, standing: [1, 2, 3, 4, 5, 6].map((time) => ({ subject: { scope: "all" }, value: 1, source: "favour", time })) };
  const texts = () => frontView(faction, drawn).aims.map((aim) => aim.text);
  const sit = (/** @type {boolean} */ isGM) => Reflect.set(globalThis.game, "user", { isGM });
  sit(true);
  const view = frontView(faction, drawn);
  assert.deepEqual([view.leading.uuid, view.titled.map(({ uuid }) => uuid)], ["Actor.head", ["Actor.clerk"]], "the leader, then whoever has a title");
  assert.ok(!("people" in view), "the sheet lays the front page over its context, where `people` is the Members page's");
  assert.deepEqual(view.between.map(({ time }) => time), [6, 5, 4, 3, 2], "the newest five rows of the ledger");
  assert.deepEqual(texts(), [covert.text, known.text], "the Judge reads every aim");
  sit(false);
  assert.deepEqual(frontView(faction, drawn).aims.map((aim) => [aim.text, aim.index]), [[known.text, 1]], "a player reads the open ones, each by its place in the stored list");
  const press = (/** @type {"raiseAim" | "removeAim"} */ action, /** @type {number} */ at) => FRONT_ACTIONS[action].call({ actor: faction, isEditable: true }, {}, { closest: () => ({ dataset: { index: String(at) } }) });
  await press("removeAim", 0);
  assert.equal(faction.system.aims.length, 2, "a player's press on a hidden aim changes nothing");
  sit(true);
  await press("raiseAim", 1);
  assert.deepEqual(texts(), [known.text, covert.text], "an aim moved up");
  await press("removeAim", 1);
  assert.deepEqual(texts(), [known.text], "and one deleted");
  sit(true);
}

// --- dealings --------------------------------------------------------------------
{
  const { countedParts, rowAt, shareOf, turnsAway } = await import("../scripts/factions/dealings-logic.mjs");
  const person = { alignment: "lawful", classes: ["Paladin"], party: [{ name: "Paladin", alignment: "lawful" }, { name: "Assassin", alignment: "neutral" }], ability: () => 2, spell: 3, rank: (/** @type {string} */ name) => (name === "Lamp lore" ? 3 : 0) };
  const refuses = (/** @type {object} */ on) => turnsAway(/** @type {never} */ ({ does: "refuse", alignment: "", classes: "", ...on }), person);
  assert.deepEqual([refuses({}), refuses({ alignment: "lawful" }), refuses({ alignment: "lawful", classes: "Thief" }), refuses({ alignment: "lawful", classes: "thief, PALADIN" }), refuses({ does: "buy", alignment: "lawful" })],
    [false, true, false, true, false], "a line that states nothing turns nobody away, and one that states two things needs both");
  const part = (/** @type {string} */ kind, /** @type {object} */ more) => ({ kind, label: kind, key: "", rank: 1, each: false, value: 1, ...more });
  const parts = [part("ability", { key: "int" }), part("spell", {}), part("skill", { key: "Lamp lore", rank: 2 }), part("skill", { key: "Lamp lore", rank: 2, each: true }), part("skill", { key: "Lamp lore", rank: 4 }),
    part("party", { key: "Assassin", value: 2 }), part("party", { key: "Assassin", alignment: "lawful" }), part("class", { key: "Assassin" }), part("gift", { value: 100 }), part("asked", { value: -4 }), part("asked", { value: 5 }), part("always", { value: null })];
  assert.deepEqual(countedParts(parts, person, { gift: 250, counted: [9] }).map(({ value }) => value), [2, 3, 1, 2, 0, 2, 0, 0, 2, -4, 0, 0], "each part reads its own thing, and one the Judge ticks counts only then");
  assert.deepEqual([-3, 2, 3, 7, 40].map((total) => rowAt([[2, 2], [3, 6], [7, 12]], total)), [1, 1, 2, 3, 3], "a total past either end falls on the end");
  assert.deepEqual([shareOf(33.33, 65), shareOf(100, null)], [21.66, 0], "a share is to the copper");
}

// --- its people, their record and its money ----------------------------------------
{
  // The pages load windows and data models, of which nothing is asked here.
  /** @type {() => object} */
  const bare = () => new Proxy(FieldStub, { get: (own, key) => {
    if (key === "prototype") return /** @type {object} */ (own.prototype);
    return typeof key === "symbol" || key === "then" ? undefined : bare();
  } });
  const priorFoundry = globalThis.foundry;
  Reflect.set(globalThis, "foundry", { ...priorFoundry, utils: { ...priorFoundry.utils, Semaphore, escapeHTML: String }, abstract: bare(), applications: bare(), canvas: bare(), data: bare(), dice: bare(), documents: bare(), helpers: bare() });
  const { byPerson, standingOf, tallyOf } = await import("../scripts/factions/people-logic.mjs");
  const { peopleView } = await import("../scripts/factions/apps/members-tab.mjs");
  const { staffView } = await import("../scripts/factions/apps/staff-tab.mjs");
  const { moneyView } = await import("../scripts/factions/apps/money-tab.mjs");
  const { payWages } = await import("../scripts/factions/money.mjs");
  const { stripView } = await import("../scripts/lib/record-strip.mjs");
  const { boardView, pickOn } = await import("../scripts/lib/portrait-board.mjs");

  const hand = (/** @type {string} */ uuid, lowDays = /** @type {number | null} */ (null)) => ({ uuid, name: uuid, lowDays });
  const job = (/** @type {string} */ id, /** @type {string} */ phase, /** @type {object[]} */ ...crew) => ({ id, kind: "k", phase, crew, since: 0, days: 5 });
  const work = { hijinks: [job("1", "ordered", hand("waits")), job("2", "performing", hand("busy"), hand("spy")), job("3", "lyingLow", hand("low", 4), hand("taken")), job("4", "planning", hand(""))], arrests: [{ id: "a", uuid: "taken", name: "taken", since: 0, days: 7, sentence: "" }, { id: "b", uuid: "waits", name: "", since: 0, days: 0, sentence: "fined" }] };
  assert.deepEqual(["waits", "busy", "low", "taken", "nobody"].map((uuid) => standingOf(/** @type {never} */ (work), uuid).zone), ["home", "job", "low", "held", "home"], "an order not given and a trial over keep nobody away");
  const deed = (/** @type {string} */ uuid, /** @type {string} */ mark, at = 0, /** @type {object} */ more = {}) => ({ id: `${uuid}${at}`, uuid, name: uuid, at, what: "", mark, gp: null, hidden: false, ...more });
  const deeds = [deed("busy", "won", 9, { gp: 40 }), deed("busy", "caught", 2, { gp: -5 }), deed("spy", "won", 3), deed("left", "died", 1), deed("busy", "won", 4, { hidden: true })];
  assert.deepEqual(byPerson(deeds, [{ uuid: "busy", name: "Busy" }]).map(({ name, here, deeds: own }) => [name, here, own.map(({ at }) => at)]), [["Busy", true, [2, 4, 9]], ["left", false, [1]], ["spy", false, [3]]], "oldest first, and whoever left keeps a row");
  assert.deepEqual(tallyOf(deeds.slice(0, 2)), { deeds: 2, won: 1, caught: 1, gp: 35 });
  assert.deepEqual(stripView(Array.from({ length: 3 }, () => ({ mark: "won", tip: "" })), 2), { earlier: 1, letters: [{ letter: "V", tip: "" }, { letter: "V", tip: "" }] }, "the newest letters, and how many came before");
  const crowd = (/** @type {number} */ n) => boardView({ zones: [{ id: "z", icon: "", title: "" }], tiles: Array.from({ length: n }, (_, i) => ({ key: String(i), zone: "z", name: "" })), picked: "0" }).crowded;
  assert.deepEqual([crowd(12), crowd(13)], [false, true]);

  const prior = /** @type {{ game: object }} */ (/** @type {unknown} */ (globalThis)).game;
  const DAY = 86_400;
  const calendar = { days: { hoursPerDay: 24, minutesPerHour: 60, secondsPerMinute: 60, daysPerYear: 360 }, months: { values: Array.from({ length: 12 }, () => ({ days: 30 })) }, componentsToTime: (/** @type {{ year: number, day: number }} */ { year, day }) => (year * 360 + day) * DAY, timeToComponents: (/** @type {number} */ t) => {
    const all = Math.floor(t / DAY);
    return { year: Math.floor(all / 360), day: all % 360, month: Math.floor((all % 360) / 30), dayOfMonth: all % 30, leapYear: false };
  } };
  /** @type {{ content: string, whisper?: string[] }[]} */
  const cards = [];
  const user = { isGM: true, id: "gm", can: () => true };
  Reflect.set(globalThis, "game", { ...prior, user, time: { worldTime: 100 * DAY, calendar }, actors: Object.assign([], { get: () => null }), users: [user], settings: { get: () => true, set: () => Promise.resolve(null) } });
  Reflect.set(globalThis, "fromUuidSync", () => null);
  Reflect.set(globalThis, "ChatMessage", { getSpeaker: () => ({}), create: (/** @type {never} */ card) => Promise.resolve(cards.push(card)), getWhisperRecipients: () => [user], applyRollMode: (/** @type {never} */ card) => card, applyMode: (/** @type {never} */ card) => card });
  const member = (/** @type {string} */ uuid, /** @type {object} */ more = {}) => ({ uuid, name: uuid, img: "", title: "", post: "watch", kind: "actor", quantity: 1, hidden: false, ...more });
  const members = [member("busy"), member("low", { quantity: 2 }), member("spy", { hidden: true }), member("waits", { post: "" })];
  const system = { kind: "syndicate", ...work, record: deeds, members, affiliation: members, leaderUuid: "", log: /** @type {object[]} */ ([]), paidTo: 35 * DAY, syndicate: { treasuryGp: /** @type {number | null} */ (100) }, posts: [{ id: "watch", name: "Watch", need: 5, wage: 10 }, { id: "cook", name: "Cook", need: null, wage: null }] };
  const faction = { uuid: "Actor.f", id: "f", name: "Lamps", isOwner: true, system, toObject: () => structuredClone({ system }), update: (/** @type {Record<string, unknown>} */ changes) => {
    for (const [at, value] of Object.entries(changes)) {
      if (at === "system.syndicate.treasuryGp") Reflect.set(system.syndicate, "treasuryGp", value);
      else Reflect.set(system, at.replace("system.", ""), value);
    }
    return Promise.resolve();
  } };
  const sheet = /** @type {never} */ ({ actor: faction, isEditable: true });
  const seat = (/** @type {boolean} */ isGM) => {
    user.isGM = isGM;
    return members.filter(({ hidden }) => isGM || !hidden);
  };
  const seen = (/** @type {boolean} */ isGM) => peopleView(sheet, /** @type {never} */ ({ members: seat(isGM), leader: null }));
  const names = (/** @type {ReturnType<typeof seen>} */ { board }) => board.zones.flatMap(({ id, tiles }) => tiles.map(({ name }) => `${id}:${name}`)).filter((said) => !said.includes("ACKS-"));
  pickOn(sheet, "busy");
  const judge = seen(true);
  assert.deepEqual(names(judge), ["home:waits", "job:busy", "job:spy", "low:low", "held:taken"], "each where the work puts them, and one no row names as well");
  assert.equal(judge.who?.deeds.length, 3);
  const player = seen(false);
  assert.ok(!JSON.stringify(player).includes("spy"), "a player is told nothing of somebody hidden, on the board or the record");
  assert.equal(player.who?.deeds.length, 2, "nor of a hidden deed");
  assert.deepEqual([true, false].map((isGM) => staffView(sheet, /** @type {never} */ (seat(isGM))).posts[0]?.bucket.rows.length), [3, 2], "and the post counts whom the reader knows of");

  seat(true);
  assert.deepEqual([moneyView(/** @type {never} */ (faction)).monthly, moneyView(/** @type {never} */ (faction)).payIsDue], ["40", true]);
  seat(false);
  const open = moneyView(/** @type {never} */ (faction));
  assert.deepEqual([open.monthly, open.lines.length], ["30", 1]);
  await Promise.all([1, 2].map(async () => payWages(/** @type {never} */ (faction), { months: 2, gp: null })));
  const rows = () => /** @type {{ what: string, gp: number, hidden: boolean }[]} */ (system.log).map(({ what, gp, hidden }) => [what, gp, hidden]);
  assert.deepEqual([system.syndicate.treasuryGp, rows()], [40, [["wages", -60, false], ["unpaid", 0, true]]], "a player pays those they know of, once for two quick presses, and the Judge finds the rest");
  await payWages(/** @type {never} */ (faction), { months: 2, gp: null });
  assert.equal(system.syndicate.treasuryGp, 40, "a player may not pay out more than there is");
  assert.equal(moneyView(/** @type {never} */ (faction)).rows.length, 1, "which the player is not shown");
  assert.equal(moneyView(/** @type {never} */ (faction)).payIsDue, false);
  seat(true);
  system.log = [];
  await payWages(/** @type {never} */ (faction), { months: 1, gp: 55 });
  assert.deepEqual([system.syndicate.treasuryGp, rows()], [-15, [["wages", -30, false], ["wages", -25, true]]], "a sum over the lines is paid, short or not, and the open row tells no more than the open lines");
  system.log = [];
  system.syndicate.treasuryGp = null;
  await payWages(/** @type {never} */ (faction), { months: 1, gp: null });
  assert.equal(system.syndicate.treasuryGp, null, "a blank treasury is not kept");
  assert.equal(cards.length, 3);
  for (const post of system.posts) post.wage = null;
  assert.deepEqual([true, false].map((isGM) => {
    seat(isGM);
    const { pay, payLocked } = moneyView(/** @type {never} */ (faction));
    return [Boolean(pay), payLocked?.held];
  }), [[true, false], [true, true]], "with no wage to pay the button stays, held for a player and a right click away for the Judge");
  Reflect.set(globalThis, "game", prior);
  Reflect.set(globalThis, "foundry", priorFoundry);
  Reflect.deleteProperty(globalThis, "fromUuidSync");
  Reflect.deleteProperty(globalThis, "ChatMessage");
}

{
  const { worldLinks } = await import("../scripts/factions/world-links.mjs");
  const copies = new Map([["Compendium.a.b.Actor.x", "Actor.x"], ["Compendium.a.b.Actor.s", "Actor.s"]]);
  const rows = [{ uuid: "Compendium.a.b.Actor.x", note: "n" }, { uuid: "Compendium.a.b.Actor.y", note: "" }];
  assert.deepEqual(worldLinks({ seatUuid: "Compendium.a.b.Actor.s", holdings: rows, relations: [] }, copies), { "system.seatUuid": "Actor.s", "system.holdings": [{ uuid: "Actor.x", note: "n" }, rows[1]] }, "an organisation names the world's copy of its seat and holding, and keeps what the world lacks");
  assert.deepEqual(worldLinks({ seatUuid: "Actor.s", holdings: [{ uuid: "Actor.x" }] }, copies), {}, "one that already does is not written");
}

console.log("test-factions: all checks passed");

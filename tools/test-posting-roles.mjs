/**
 * `createPosting` reads the sender, not the server role, for permission: a
 * relayed request is refused where the sender does not own the employer, the
 * level-only kind is open to an owner as to a GM, a directed search that names
 * no target is refused, and a GM's request (no `requestUserId`) skips the
 * sender checks. A posting already standing for the employer and segment stands
 * in for the rest of the post: reaching `duplicate-segment` proves a request got
 * past the sender checks. One block then posts the level-only kind for real and
 * reads the fee it charges. Every figure below is invented.
 *
 * Nothing here renders the posting dialog or drops an actor on a place's
 * sheet.
 *
 * Run: node tools/test-posting-roles.mjs
 */
import assert from "node:assert";
import { Semaphore } from "./semaphore-mock.mjs";
import { statedTables } from "./foundry-mock.mjs";

class Field {
  constructor(options = {}) {
    this.options = options;
  }
}
const fieldsProxy = new Proxy({}, { get: () => Field });
globalThis.foundry = { abstract: { TypeDataModel: class {} }, data: { fields: fieldsProxy }, utils: { Semaphore } };
const USERS = { player: { id: "p1", isGM: false } };
globalThis.game = {
  i18n: { localize: (k) => k, format: (k) => k },
  time: { worldTime: 0 },
  settings: { get: () => null },
  users: { get: (id) => Object.values(USERS).find((u) => u.id === id) },
};
globalThis.Hooks = { once() {}, on() {}, callAll() {} };

// The arrival shares are the one table a generic post reads before the sender checks.
const TABLES = { "availability.arrivalProse": { firstShare: 0.5, secondShare: 0.5, secondMin: 1 } };
globalThis.acksExtras = {
  lib: {
    tables: statedTables(TABLES),
  },
};

const { createPosting } = await import("../scripts/henchmen/engine/recruitment.mjs");

const owned = { uuid: "Actor.owned", testUserPermission: (user) => user.id === "p1" };
const foreign = { uuid: "Actor.foreign", testUserPermission: () => false };
const standing = (segment, spec) => ({
  toObject: () => ({ id: `post-${segment}`, status: "active", segment, employerUuid: owned.uuid, spec }),
});
const place = () => ({
  system: {
    hasMarket: true,
    marketClass: 4,
    market: {},
    postings: [standing("henchman:1", { kind: "henchman", level: 1 }), standing("henchman:*", { kind: "henchman", general: true })],
  },
});
const post = (spec, employer, requestUserId) => createPosting(place(), spec, employer, { requestUserId });

const LEVEL_ONLY = { kind: "henchman", level: 1 };
const PAST_THE_CHECKS = { error: "duplicate-segment" };

// ---- the level-only kind: an owner of the employer and a GM both pass the sender checks ----
assert.deepStrictEqual(await post(LEVEL_ONLY, owned, USERS.player.id), PAST_THE_CHECKS, "a player's level-only post for an employer they own passes the sender checks");
assert.deepStrictEqual(await post(LEVEL_ONLY, owned, null), PAST_THE_CHECKS, "the same post from a GM (no requestUserId) passes them too");

// ---- ownership of the employer decides who may post for it ----
assert.deepStrictEqual(await post({ kind: "henchman", general: true }, owned, USERS.player.id), PAST_THE_CHECKS, "a player posting the general kind for an employer they own passes");
assert.deepStrictEqual(await post({ kind: "henchman", general: true }, foreign, USERS.player.id), { error: "not-yours" }, "a player posting for an employer they do not own is refused");
assert.deepStrictEqual(await post({ kind: "henchman", general: true }, null, USERS.player.id), { error: "not-yours" }, "a player posting with no employer is refused");
assert.deepStrictEqual(await post(LEVEL_ONLY, foreign, USERS.player.id), { error: "not-yours" }, "ownership is checked before the kind");

// ---- a directed search names its target ----
assert.deepStrictEqual(await post({ kind: "henchmanByClass", classKey: "" }, owned, USERS.player.id), { error: "criteria-required" }, "a player's by-class search with no class is refused");
assert.deepStrictEqual(await post({ kind: "henchmanByClassProficiency", classKey: "", proficiencyName: "x" }, owned, USERS.player.id), { error: "criteria-required" }, "a by-class-and-proficiency search with no class is refused");
assert.deepStrictEqual(await post({ kind: "henchmanByProficiency", proficiencyName: "  " }, owned, USERS.player.id), { error: "criteria-required" }, "a by-proficiency search with a blank proficiency is refused");

// ---- the sender's own refusals answer before a missing import ----
// With no arrival shares imported a generic post cannot be scheduled, but a
// request the sender may not make is refused as theirs first.
{
  const key = "availability.arrivalProse";
  const saved = TABLES[key];
  delete TABLES[key];
  try {
    assert.deepStrictEqual(await post(LEVEL_ONLY, foreign, USERS.player.id), { error: "not-yours" }, "a level-only post for an employer the sender does not own names that, not the import");
    assert.deepStrictEqual(await post(LEVEL_ONLY, owned, USERS.player.id), { error: "arrivals-missing" }, "a player's level-only post for an employer they own then meets the missing import");
    assert.deepStrictEqual(await post({ kind: "henchman", general: true }, foreign, USERS.player.id), { error: "not-yours" }, "a post for an employer the sender does not own names that, not the import");
    assert.deepStrictEqual(await post({ kind: "henchman", general: true }, owned, USERS.player.id), { error: "arrivals-missing" }, "a request the sender may make then meets the missing import");
    assert.deepStrictEqual(await post(LEVEL_ONLY, owned, null), { error: "arrivals-missing" }, "the Judge's own post meets the missing import");
  } finally {
    TABLES[key] = saved;
  }
}

{
  const { candidateMasked } = await import("../scripts/henchmen/engine/recruitment.mjs");

  // ---- masking: an employer sees their own candidates in a segment their posting hides from others ----
  const masked = new Set(["henchman:2"]);
  const view = (over) => candidateMasked({ isGM: false, segment: "henchman:2", maskedSegments: masked, coveredSegments: new Set(), coversAllHenchmen: false, ...over });
  assert.strictEqual(view({}), true, "another player's view of a masked segment stays masked");
  assert.strictEqual(view({ coveredSegments: new Set(["henchman:2"]) }), false, "the employer whose own active posting covers the segment is not masked");
  assert.strictEqual(view({ coversAllHenchmen: true }), false, "nor is the holder of the general henchman posting, for a henchman segment");
  assert.strictEqual(view({ segment: "specialist:x", maskedSegments: new Set(["specialist:x"]), coversAllHenchmen: true }), true, "the general henchman posting covers no other kind");
  assert.strictEqual(view({ coveredSegments: new Set(["henchman:3"]) }), true, "a posting in another segment does not unmask this one");
  assert.strictEqual(view({ isGM: true }), false, "a GM is never masked");
  assert.strictEqual(view({ segment: "" }), false, "a candidate in no shared segment is never masked");
  assert.strictEqual(view({ segment: "henchman:4" }), false, "a segment no posting hides is not masked");
}

// ---- a level-only post is a paid search: the owner is charged and the posting joins henchman:<level> ----
{
  const paid = [];
  const cards = [];
  globalThis.Roll = class {
    constructor(formula) {
      this.formula = formula;
    }

    async evaluate() {
      this.total = Number(this.formula);
      return this;
    }

    async render() {
      return "";
    }
  };
  globalThis.ChatMessage = { create: async (m) => void cards.push(m), getSpeaker: () => ({}) };
  globalThis.foundry.utils = { Semaphore, randomID: () => `post-${paid.length}-${cards.length}`, deepClone: (v) => structuredClone(v) };
  game.users.filter = () => [];
  TABLES["availability.searchFees"] = { byMarketClass: { 4: "7" } };
  acksExtras.lib.money = {
    transferCoin: async (args) => {
      paid.push(args);
      return { ok: true };
    },
  };
  const fresh = () => {
    const writes = [];
    return {
      writes,
      name: "Market",
      system: {
        hasMarket: true,
        marketClass: 4,
        market: {},
        monthAnchorTime: 1,
        marketRolls: [{ segment: "henchman:2", total: 3, detail: "2: 3" }],
        postings: [],
        candidates: [],
        marketLog: [],
        searchLedger: [],
      },
      update: async (data) => void writes.push(data),
    };
  };
  const employer = { ...owned, name: "Employer" };
  const level2 = { kind: "henchman", level: 2 };

  const byPlayer = fresh();
  const posted = await createPosting(byPlayer, level2, employer, { requestUserId: USERS.player.id });
  assert.strictEqual(posted.error, undefined, "a player's level-only post for an employer they own is made");
  assert.strictEqual(posted.posting.segment, "henchman:2", "it joins the segment of its level");
  assert.strictEqual(posted.fee.gp, 7, "its fee is the place's search fee");
  assert.strictEqual(paid.length, 1, "the employer is charged once");
  assert.strictEqual(paid[0].from, employer, "the purse charged is the employer's");
  assert.strictEqual(paid[0].gp, 7, "for the fee rolled");
  assert.strictEqual(paid[0].judge, false, "as a player's act, not the Judge's");
  assert.strictEqual(byPlayer.writes[0]["system.market.searchLedger"][0].gp, 7, "and the search ledger holds the fee");
  assert.strictEqual(byPlayer.writes[0]["system.market.postings"][0].segment, "henchman:2", "and the posting is written");

  paid.length = 0;
  const refused = fresh();
  assert.deepStrictEqual(await createPosting(refused, level2, { ...foreign, name: "Other" }, { requestUserId: USERS.player.id }), { error: "not-yours" }, "a player posting the kind for an employer they do not own is refused");
  assert.strictEqual(paid.length + refused.writes.length, 0, "and nothing is charged or written");

  const byGm = fresh();
  const gmPosted = await createPosting(byGm, level2, null, {});
  assert.strictEqual(gmPosted.error, undefined, "a GM's level-only post with no employer is made");
  assert.strictEqual(gmPosted.posting.segment, "henchman:2", "in the same segment");
  assert.strictEqual(paid.length, 0, "with no purse to charge");
}

console.log("test-posting-roles: OK (level-only open to an owner and a GM, employer ownership, paid level-only post, directed criteria, masking)");

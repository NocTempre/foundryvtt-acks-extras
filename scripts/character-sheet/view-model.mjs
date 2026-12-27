/**
 * The character sheet's view-model — every decision about what the band, the
 * rails, the tab strip and the folded bar show, made once, on plain data,
 * with no Foundry in reach.
 *
 * The frame's own decisions — the bar, the heart, the AC readings, the
 * movement cell, the save cells, the party cell, the surviving tab, the pins
 * and the load bar — are `lib/frame-model.mjs`, re-exported here; this file
 * adds the cells only a character has (the grip, the light), the tab list
 * and the whole frame.
 *
 * `snapshot.mjs` reads the actor into the snapshot shape this file consumes;
 * `sheet.mjs` hands the result to the templates. Keeping the decisions here
 * keeps the XP bar's gold state, the HP fill, the grip glyphs, the light cell's
 * reading, the condition riders and the pin store readable without a running world.
 *
 * Shape of the snapshot (see `snapshot.mjs` for the reads behind each field):
 *   xp        {value, next, bonus}
 *   hp        {value, max}
 *   ac        {value, shield, naked, shielded, conditions: {defending}}   (the system's ac fields; `defending` is `defendReading`'s)
 *   move      {modes: {key: number}, pct, breakpoints: {low, mid, high}, slowed}
 *   grip      {weapons: [{name, twoHanded, canTwoHand}], shieldInHand, cleaves}
 *   light     {lit: {type, remaining, turns, reach} | null, ambient: "day"|"dark"|null,
 *              sense: {kind, range, cite, stat?, statCite?} | null, blinded}   (`range` is
 *              null where the sense's radius is not imported; `stat` marks a reach read
 *              off the creature's own stat line)
 *   saves     {key: number}                    riders [{save, statuses[], name, remaining, total, clock}]
 *   saveMods  {key: number}                    (signed change in force on that save, all-save mod folded in)
 *   formation {name} | null
 *   party     {formation: {name, onScene, membersOnScene}|null, henchmen: [{onScene}],
 *              summons: [{}] on the scene, calamity: number}
 *   cast      {owner, spells: [{id, name, level, summon}], records: [{id, name, img, clock, remaining, total, created, ended}]}
 *   caster, spellLists (their names), listsWaiting (which start at a later level), trader (set by the sheet), pending, followers, timers, hasClass, unansweredPaths, tracked
 *   pins      string[]
 */
import { LIGHT_ICONS, LIST_TABS, TAB_ORDER } from "./constants.mjs";
import { inService } from "../lib/actor-read.mjs";
import { countKey, toNum as num } from "../lib/util.mjs";
import { clampPct, xpBar, hpCell, acCell, moveCell, partyCell, saveCells, resolveTab } from "../lib/frame-model.mjs";
import { groupByCast, groupBySpell } from "../lib/summons-logic.mjs";

export {
  RAIL_ROWS, signed, xpBar, hpCell, nextAcMode, acCell, slowedTone, moveCell, partyCell, saveCells, resolveTab, effectivePins, togglePin,
} from "../lib/frame-model.mjs";

/**
 * The system data an EDITABLE field renders: the stored source, never the
 * prepared value. An active effect adds to the prepared value in memory, and
 * an input showing that value submits it back as the base on the next save —
 * once per save, compounding. A read-only figure shows the prepared value.
 */
export const storedSystem = (actor) => actor?._source?.system ?? actor?.system ?? {};

/**
 * Whether the character carries a morale score: a serving hireling, or one no
 * player owns — the Judge's own NPC. A player's character makes no morale roll
 * (RR ch. 6, Morale), so its sheet shows none.
 */
export const carriesMorale = (actor) => inService(actor) || actor?.hasPlayerOwner === false;

/* -------------------------------------------- */
/*  The right rail                               */
/* -------------------------------------------- */

/**
 * The grip cell: two hands, each open (free) or clenched (holding), joined on
 * one haft only for a two-handed weapon; the shield hand wears the shield.
 * The cleave count shows only while a weapon is held and the count is above
 * zero. Tone: burgundy identity when both hands close on one weapon, tint
 * when one hand holds, none when both are open.
 */
export function gripCell({ weapons = [], shieldInHand = false, cleaves = 0 }) {
  const held = weapons.length;
  const twoHanded = held === 1 && Boolean(weapons[0].twoHanded) && !shieldInHand;
  const hands = [];
  if (twoHanded) hands.push("fist", "fist");
  else {
    hands.push(held >= 1 ? "fist" : "open");
    hands.push(shieldInHand ? "shield" : held >= 2 ? "fist" : "open");
  }
  const n = num(cleaves);
  return {
    hands,
    joined: twoHanded,
    sub: held && n > 0 ? `×${n}` : "",
    tone: twoHanded ? "full" : held ? "hi" : null,
    held,
  };
}

/**
 * The light cell answers "what can I see by": blinded first, then a source
 * you carry with its reach and its burn-down as the fill, then daylight, then
 * a sense that needs no light, and finally the dark, which is explicit 0′.
 */
export function lightCell({ lit = null, ambient = null, sense = null, blinded = false }) {
  if (blinded) return { key: "blind", icon: LIGHT_ICONS.blind, sub: "0′", tone: "bad", pct: null };
  if (lit) {
    /** @type {{type: string, cite?: string|null, remaining?: number|null}} */
    const { type, cite, remaining } = lit;
    const turns = num(lit.turns);
    const pct = turns > 0 && lit.remaining != null ? clampPct((num(lit.remaining) / turns) * 100) : null;
    // A reach not imported is a blank figure.
    const imported = lit.reach != null;
    const sub = imported ? `${num(lit.reach)}′` : "";
    return { key: type, icon: LIGHT_ICONS[type] ?? LIGHT_ICONS.torch, sub, tone: "tm", pct, imported, cite: cite ?? null, turns: remaining };
  }
  if (ambient === "day") return { key: "day", icon: LIGHT_ICONS.day, sub: "∞", tone: null, pct: null };
  if (sense) {
    const icon = sense.kind === "shadowy" ? LIGHT_ICONS.shadowy : LIGHT_ICONS.lightless;
    const tone = sense.kind === "shadowy" ? null : "hi";
    // A radius not imported is a blank figure.
    if (sense.range == null) return { key: sense.kind, icon, sub: "", tone, pct: null, imported: false };
    return { key: sense.kind, icon, sub: `${num(sense.range)}′`, tone, pct: null, cite: sense.cite ?? null, ...(sense.stat ? { stat: true, statCite: sense.statCite ?? "" } : {}) };
  }
  return { key: "dark", icon: LIGHT_ICONS.dark, sub: "0′", tone: "bad", pct: null };
}

/* -------------------------------------------- */
/*  The party menu                               */
/* -------------------------------------------- */

/**
 * The party cell's menu, as plain items the sheet localizes and hangs under
 * the cell. An item's `key` (with `data`) is its label's lang key under the
 * sheet's root; a token row carries its name as `label` instead. `tipKey` and
 * `valueKey` are lang keys too.
 *
 * Who of the party is on the scene comes first, for every viewer: each
 * henchman and summon on the scene, then how many of the party are elsewhere.
 * An owner then gets the roster, and every seat gets the Followers tab. The
 * management of summons is the cast menu's (`castMenuModel`).
 * @param {object} o
 * @param {{henchmen?: object[], summons?: object[]}} o.party  `partyOf`'s facts
 * @param {boolean} [o.owner]  the seat owns the character
 * @param {boolean} [o.roster]  whether the roster entry shows
 * @returns {object[]}
 */
export function partyMenuModel({ party = {}, owner = false, roster = false } = {}) {
  const items = [];
  const henchmen = party.henchmen ?? [];
  const summons = party.summons ?? [];
  for (const h of henchmen.filter((x) => x.onScene)) {
    items.push({ kind: "token", tokenId: h.tokenIds?.[0], img: h.img, label: h.name, valueKey: h.calamity ? "party.calamity" : "party.henchman", on: Boolean(h.calamity) });
  }
  // A summon riding in the party token has no token on the scene to pick.
  for (const s of summons) items.push({ kind: "token", tokenId: s.tokenId, img: s.img, label: s.name, valueKey: "party.summon", ...(s.tokenId ? {} : { disabled: true }) });
  const away = henchmen.filter((x) => !x.onScene).length;
  if (away) items.push({ kind: "info", icon: "fa-solid fa-person-walking-arrow-right", key: "party.away", data: { n: away }, disabled: true });
  if (owner && roster) items.push({ kind: "roster", icon: "fa-solid fa-people-group", key: "followers.roster" });
  items.push({ kind: "tab", icon: "fa-solid fa-users", key: "tab.followers" });
  return items;
}

/**
 * How many of a character's summons stand for each of its spells, by the spell
 * id their record names, with the entries themselves: what the Magic tab shows
 * on a summoning spell's row and what its Dismiss removes, a held summon
 * included.
 * @param {{tokenId: string|null, held: object|null, record: object|null}[]} summons  `partyOf`'s summons
 * @returns {Map<string, object[]>}  spell id → `summonsOnScene` entries
 */
export function standingBySpell(summons) {
  const out = new Map();
  for (const s of summons ?? []) {
    const id = s?.record?.spellId;
    if (!id) continue;
    if (!out.has(id)) out.set(id, []);
    out.get(id).push(s);
  }
  return out;
}

/* -------------------------------------------- */
/*  The cast column                              */
/* -------------------------------------------- */

/** How many tracker cells the cast column holds under its entry. */
export const CAST_TRACKERS = 2;

/**
 * Whether a character gets the cast column: it holds a spell item, a
 * caster-side cast record (an ended one still marks a caster), or a summon
 * standing on the scene, whose Dismiss or Release lives in the cast menu.
 * @param {{spells?: object[], records?: object[], summons?: object[]}} [cast]  `castOf`'s facts, with `partyOf`'s summons
 */
export const isCaster = ({ spells = [], records = [], summons = [] } = {}) => spells.length > 0 || records.length > 0 || summons.length > 0;

/**
 * The cast cell's menu, as plain items the sheet localizes (the keys and
 * `label`s follow `partyMenuModel`). Nothing for a seat that does not own the
 * character. An owner gets one row per spell, by spell level and then name. A
 * spell that does not summon is cast through the spell's own use. A summoning
 * spell is Cast while none of its creatures stand, else Dismiss with the count
 * standing, which covers every cast of that spell. A recorded summon whose
 * spell is no summoning spell of the character (deleted, or a bare
 * summoning) is a loose cast, dismissed cast by cast. A creature bound to the
 * character before binding by hand was retired carries no record, and only
 * Release lets it go. Each standing summon is
 * reached by exactly one of those three. The spell-less Summon… is offered
 * only where `bare` says the seat may make one (`bareSummonAllowed`).
 * @param {object} o
 * @param {{id: string, name: string, level?: number, summon?: boolean}[]} [o.spells]  the character's spells
 * @param {{summons?: object[]}} [o.party]  `partyOf`'s facts
 * @param {boolean} [o.owner]  the seat owns the character
 * @param {boolean} [o.bare]  the seat may summon with no spell
 * @returns {object[]}
 */
export function castMenuModel({ spells = [], party = {}, owner = false, bare = false } = {}) {
  if (!owner) return [];
  const items = [];
  const summons = party.summons ?? [];
  const byId = new Map(spells.filter((s) => s.summon).map((s) => [s.id, s]));
  const { casts, loose, bound } = groupBySpell(summons, byId);
  const dismissals = [];
  const ordered = [...spells].sort((a, b) => (Number(a.level) || 0) - (Number(b.level) || 0) || String(a.name).localeCompare(String(b.name)));
  for (const spell of ordered) {
    if (!spell.summon) {
      items.push({ kind: "use", spellId: spell.id, icon: "fa-solid fa-wand-magic-sparkles", label: spell.name, valueKey: "cast.level", valueData: { n: Number(spell.level) || 0 }, tipKey: "cast.levelTip" });
      continue;
    }
    const entries = casts.filter((c) => c.spellId === spell.id).flatMap((c) => c.tokens);
    if (!entries.length) {
      items.push({ kind: "cast", spellId: spell.id, icon: "fa-solid fa-wand-magic-sparkles", key: "party.cast", data: { name: spell.name }, tipKey: "party.castTip" });
      continue;
    }
    const row = { kind: "dismiss", spellId: spell.id, entries, icon: "fa-solid fa-ghost", key: "party.dismiss", data: { name: spell.name, n: entries.length }, tipKey: countKey("party.dismissTip", entries.length), tipData: { n: entries.length } };
    items.push(row);
    dismissals.push(row);
  }
  for (const c of groupByCast(loose).casts) {
    const row = { kind: "dismiss", castId: c.castId, entries: c.entries, icon: "fa-solid fa-ghost", key: "party.dismiss", data: { name: c.spellName || c.name, n: c.entries.length }, tipKey: countKey("party.dismissTip", c.entries.length), tipData: { n: c.entries.length } };
    items.push(row);
    dismissals.push(row);
  }
  if (dismissals.length > 1) {
    const n = dismissals.reduce((sum, d) => sum + d.entries.length, 0);
    items.push({ kind: "dismissAll", entries: dismissals.flatMap((d) => d.entries), icon: "fa-solid fa-ghost", key: "party.dismissAll", tipKey: countKey("party.dismissTip", n), tipData: { n } });
  }
  if (bare) items.push({ kind: "summon", icon: "fa-solid fa-hand-sparkles", key: "party.summonNew" });
  if (bound.length) {
    items.push({ kind: "release", tokenIds: bound.map((s) => s.tokenId), icon: "fa-solid fa-link-slash", key: countKey("party.release", bound.length), data: { n: bound.length }, tipKey: countKey("party.releaseTip", bound.length), tipData: { n: bound.length } });
  }
  if (!items.length) items.push({ kind: "none", icon: "fa-solid fa-wand-magic-sparkles", key: "cast.nothing", disabled: true });
  return items;
}

/**
 * The cast column's tracker cells: at most `slots` of them, one per active
 * cast of this character's own, newest first. A record whose end the module
 * has announced is over and takes no cell. Past `slots` records the last cell
 * stands for the rest (`more`, with how many it hides). A record's fill is
 * what is left of its duration, as the Effects tab draws it, and none while it
 * has no set duration; its `state` says which of "time left", "lasts" (the time left is unknown) and "no set duration" its
 * tooltip reads.
 * @param {{id: string, name: string, img: string|null, clock: string, remaining: number|null, total: number,
 *   created: number, ended?: boolean}[]} [records]  `castOf`'s records
 * @param {number} [slots]
 * @returns {object[]}
 */
export function castTrackers(records = [], slots = CAST_TRACKERS) {
  const live = records
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => !record.ended)
    .sort((a, b) => num(b.record.created) - num(a.record.created) || b.index - a.index)
    .map(({ record }) => record);
  const over = live.length > slots;
  const shown = over ? live.slice(0, slots - 1) : live;
  const cells = shown.map((r) => {
    const total = num(r.total);
    const timed = total > 0;
    const pct = timed ? (r.remaining != null ? clampPct((num(r.remaining) / total) * 100) : 100) : null;
    return { kind: "record", id: r.id, name: r.name, img: r.img ?? null, clock: r.clock ?? "", pct, state: !timed ? "open" : r.remaining != null ? "left" : "lasts" };
  });
  if (over) cells.push({ kind: "more", n: live.length - shown.length });
  return cells;
}

/**
 * What the sheet shows of the tracker cells, as one string: the sheet compares
 * it across clock advances so a fill that moved re-renders and one that did not
 * does not.
 * @param {object[]} [records]  `castOf`'s records
 */
export const castTrackerKey = (records = []) => castTrackers(records).map((c) => [c.kind, c.id ?? c.n ?? "", c.pct ?? "", c.clock ?? ""].join(":")).join("|");

/**
 * Which casts the tracker cells stand for, as one string, without their fills
 * or clocks: a clock advance that leaves it as it was is drawn on the cells
 * in place, and one that changes it re-renders.
 * @param {object[]} [trackers]  `castTrackers`' cells
 */
export const castTrackerShape = (trackers = []) => trackers.map((c) => [c.kind, c.id ?? c.n ?? ""].join(":")).join("|");

/**
 * The cast column, or null for a character that is no caster, so the rails
 * stay as they were.
 * @param {{owner?: boolean, spells?: object[], records?: object[], summons?: object[]}} [cast]  `castOf`'s facts, with `partyOf`'s summons
 * @returns {{owner: boolean, trackers: object[]}|null}
 */
export function castRail(cast = {}) {
  if (!isCaster(cast)) return null;
  return { owner: Boolean(cast.owner), trackers: castTrackers(cast.records) };
}

/* -------------------------------------------- */
/*  The tab strip                                */
/* -------------------------------------------- */

/**
 * @param {unknown} list
 * @returns {string[]} its words, none where it is no list.
 */
const wordsOf = (list) => (Array.isArray(list) ? list.map(String) : []);

/**
 * Which tabs exist and what each badges. The Magic group's appear for a caster only,
 * one for each list the class casts from (`lists`), each named for its list and, outside edit mode, not before the
 * list starts (`waiting`); edit mode shows the group for any class that names a list,
 * Trade for a trader, Service for a hireling in service, Disguise for its owner, Throws in edit mode;
 * a count sits on Followers and Effects (how many is the reason to open
 * them), and on Service while a calamity's loyalty throw is owed; a gold
 * pending badge on Abilities and Class is a choice waiting, on Trade a market that needs its trader;
 * Class goes gold (`dyn`) while the XP bar is full.
 * @param {{caster?: boolean, lists?: string[], waiting?: boolean[], trader?: boolean, retainer?: boolean, calamity?: number, pending?: number,
 *   followers?: number, timers?: number, full?: boolean, hasClass?: boolean, unansweredPaths?: number, tradeWaiting?: number, owner?: boolean, editing?: boolean}} shown
 */
export function tabList({ caster = false, lists = [], waiting = [], trader = false, retainer = false, calamity = 0, pending = 0, followers = 0, timers = 0, full = false, hasClass = false, unansweredPaths = 0, tradeWaiting = 0, owner = false, editing = false }) {
  const last = LIST_TABS.length - 1;
  // The last tab holds every list past it, so it waits for the first of them.
  const waits = (/** @type {number} */ i) => !editing && i < lists.length && (i === last ? lists.slice(last).every((_list, n) => waiting[last + n]) : waiting[i]);
  const absent = new Set(caster || (editing && lists.length) ? LIST_TABS.filter((_tab, i) => i >= Math.max(1, lists.length) || waits(i)) : [...LIST_TABS, "casting", "spellbook"]);
  return TAB_ORDER.filter((k) => !absent.has(k) && (k !== "trade" || trader) && (k !== "service" || retainer) && (k !== "disguise" || owner) && (k !== "targets" || editing)).map((key) => {
    const tab = { key };
    const list = lists[LIST_TABS.indexOf(key)];
    if (list) tab.label = list;
    if (key === "abilities" && pending > 0) tab.p = pending;
    if (key === "trade" && tradeWaiting > 0) tab.p = tradeWaiting;
    if (key === "service" && calamity > 0) tab.n = calamity;
    if (key === "class") {
      if (full && hasClass) tab.dyn = true;
      if (unansweredPaths > 0) tab.p = unansweredPaths;
    }
    if (key === "followers" && followers > 0) tab.n = followers;
    if (key === "effects" && timers > 0) tab.n = timers;
    return tab;
  });
}

/* -------------------------------------------- */
/*  The whole                                    */
/* -------------------------------------------- */

/**
 * Build the render context for the frame — band, rails, tabs, folded bar.
 * The tab panels are built by their own modules; this decides the chrome.
 * @param {object} snap the snapshot (shape above)
 * @param {object} viewer {editable, folded, activeTab, acMode, moveMode, owner, editing}
 */
export function buildFrameModel(snap, viewer = {}) {
  const xp = xpBar(snap.xp ?? {});
  const tabs = tabList({
    caster: Boolean(snap.caster),
    lists: wordsOf(snap.spellLists),
    waiting: Array.isArray(snap.listsWaiting) ? snap.listsWaiting : [],
    trader: Boolean(snap.trader),
    tradeWaiting: num(snap.tradeWaiting),
    retainer: Boolean(snap.retainer),
    calamity: num(snap.pendingCalamity),
    pending: num(snap.pending),
    followers: num(snap.followers),
    timers: num(snap.timers),
    full: xp.full && snap.tracked !== false,
    hasClass: Boolean(snap.hasClass),
    unansweredPaths: num(snap.unansweredPaths),
    owner: Boolean(viewer.owner),
    editing: Boolean(viewer.editing),
  });
  const keys = tabs.map((t) => t.key);
  const active = resolveTab(viewer.activeTab ?? "rolls", keys);
  for (const t of tabs) t.active = t.key === active;

  const rails = {
    saves: saveCells(snap),
    hp: hpCell(snap.hp ?? {}),
    ac: acCell(snap.ac ?? {}, viewer.acMode ?? snap.acMode ?? "shield"),
    move: moveCell(snap.move ?? {}, viewer.moveMode ?? "exploration"),
    grip: gripCell(snap.grip ?? {}),
    light: lightCell(snap.light ?? {}),
    formation: snap.formation ? { name: snap.formation.name } : null,
    party: partyCell(snap.party ?? {}),
    cast: castRail({ ...snap.cast, summons: snap.party?.summons ?? [] }),
  };
  return { xp, tabs, active, rails, folded: Boolean(viewer.folded) };
}

/* global game, Roll, ChatMessage */
/**
 * Spending the day's hours on the country, and what comes back.
 * [foraging.mjs](./foraging.mjs) prices the throws and owns no dice; this
 * rolls them and deposits what is found into the forager's own pack.
 */
import { MODULE_ID, RATION_PATTERN } from "./constants.mjs";
import { escape as esc, makeLoc, numOrNull, tenths } from "./../lib/util.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { STONE } from "../lib/item-model.mjs";
import { SURVIVAL_DOC } from "../lib/survival.mjs";
import { ensure, optTable } from "../lib/tables.mjs";
import { inGoodsTurn } from "../lib/goods-turn.mjs";
import { figureOf, tidy } from "./provisions.mjs";
import { getMemberActor, getPartyActor, realMembers, isDown, mouthsOf } from "./formation-model.mjs";
import { isParty } from "./party-record.mjs";
import { holdsAbility } from "../lib/capabilities.mjs";
import { travelOf } from "./travel-state.mjs";
import { forageSpecsOf, huntSpec, forageYield, partyGroups, standingWaterOf, yieldDays, FORAGE_KINDS } from "./foraging.mjs";
import { markFed } from "./provision-spend.mjs";
import { refillVessels } from "./provision-day.mjs";
import { automationOn } from "../lib/automations.mjs";
import { autoVerdict, rollThrow } from "../lib/throws.mjs";
import { traceOf } from "../lib/roll-dialog.mjs";
import { askThrows, editedThrow, savedChange } from "../lib/throw-dialog.mjs";
import { headOf } from "./camp-head.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects, foragePenalty } from "./weather-effects.mjs";
import { sightingLines } from "./sightings.mjs";
import { addSighting } from "./sighting-store.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** Item names the deposit uses. Presentation — the RULES never name an item. */
const DEPOSIT_NAMES = Object.freeze({
  food: "Foraged Food", water: "Foraged Water", firewood: "Firewood", hunt: "Fresh Game",
});

/**
 * One throw of the day's work as it came out, plain values only: `parts` are the
 * roll's terms (`{value, label}`, the label "" on the worked-out modifier),
 * `target` the one it was read against and `changed` the line saying what a hand
 * changed, "" for nothing.
 * @typedef {{kind: string, name: string, parts: Array<{value: number, label: string}>, natural: number|null, total: number, target: number, beat: boolean, changed: string}} ForageThrow
 */

/** @typedef {import("./party-record.mjs").MemberActor} MemberActor */

/** @typedef {{key: string, name: string, actor: MemberActor, holder: unknown, target: number, modifier: number, proficient: boolean}} Thrower One priced throw of the day's work; `holder` keeps a saved change to it, the party for the party's own. */

/** @typedef {{ok: boolean, automatic?: boolean, perParty?: boolean, missing?: string, target: number, bonus: number, territory?: string}} WorkSpec A forage or hunt spec; the figures are absent where it is not `ok`. */

/** @typedef {{kind: string, unpriced?: string|true, automatic?: boolean, perParty?: boolean, by?: string, groups?: number[], territory?: string, throwers?: Thrower[], find?: {perThrow: number, unit: string|null}}} Work `find` is what a success brings where the foraging tables do not price it. */

/** @typedef {{kind: string, unpriced?: string|true, automatic?: boolean, throws?: number, found?: number|null, unit?: string|null, rolls?: ForageThrow[], fed?: string[], perParty?: boolean, by?: string, territory?: string}} ForageResult */

/** @typedef {{k: string, label?: string, names?: string, amount?: unknown, throws?: number, by?: string}} ForageLine */

/** @typedef {{kinds?: string[], hunting?: boolean, thrower?: string|null}} DayAsked */

/**
 * The id a saved change to a kind's throw is kept under.
 * @param {string} kind
 * @returns {string}
 */
export const savedIdOf = (kind) => `forage-${kind}`;

/**
 * Make one priced throw, with its saved change and its edit: the general rule's edges first
 * (`proficient`: the thrower holds Survival) and the total after. The one place a
 * foraging or hunting throw is finished.
 * @param {string} kind
 * @param {Thrower} thrower
 * @param {import("../lib/throw-dialog.mjs").ThrowEdit|null} [edit]
 * @returns {Promise<ForageThrow>}
 */
async function throwAgainst(kind, { name, holder, target: worked, modifier, proficient }, edit = null) {
  const { asked, target, changed } = editedThrow({ modifier, target: worked }, edit, savedChange(holder, savedIdOf(kind)));
  const { roll, natural } = await rollThrow({ parts: [modifier], asked });
  return {
    kind,
    name,
    parts: [{ value: modifier, label: "" }, ...(asked ? [asked] : [])],
    natural,
    total: roll.total,
    target,
    beat: autoVerdict(natural, { proficient }) ?? roll.total >= target,
    changed,
  };
}

/** @type {Readonly<Record<string, {label: string}>>} */
const KINDS = FORAGE_KINDS;

/**
 * The label of a kind of the day's work.
 * @param {string} kind
 */
export const kindLabel = (kind) => KINDS[kind]?.label ?? (kind === "fish" ? "ACKS-FORMATION.sea.fishing.item" : null) ?? "ACKS-FORMATION.travel.activity.hunt";

/**
 * Add days of a provision to an actor's pack.
 *
 * Stacks onto an existing foraged item rather than littering the sheet with
 * one item per successful day. The pack is read and written in the goods turn.
 */
export async function deposit(actor, kind, days) {
  if (!actor || !(days > 0)) return null;
  return inGoodsTurn(() => depositNow(actor, kind, days));
}

/**
 * What a unit of a find weighs, in sixths of a stone: a day of food or water by
 * the imported ration (RR p. 276), wood by the stone it is counted in. Null
 * where the ration was not imported.
 * @param {string} kind
 * @returns {Promise<number | null>}
 */
async function foundWeight6(kind) {
  if (kind === "firewood") return STONE;
  await ensure(SURVIVAL_DOC, ["ration"]);
  const ration = /** @type {Record<string, unknown> | null} */ (optTable(SURVIVAL_DOC, "ration"));
  return numOrNull(ration?.[kind === "water" ? "waterWeight6" : "foodWeight6"]);
}

/** `deposit`, inside its goods turn. */
async function depositNow(actor, kind, days) {
  const fish = kind === "fish";
  const name = fish ? loc("sea.fishing.item") : DEPOSIT_NAMES[kind] ?? DEPOSIT_NAMES.food;
  const existing = actor.items.find((i) => i.name === name);
  if (existing) {
    const held = quantityOf(existing);
    const patch = { [held?.path ?? "system.quantity"]: (held?.value ?? 0) + days };
    // A water deposit End day has drawn on keeps what is left; what is found
    // adds to it, or the larger stack would still read as drawn down.
    const left = kind === "water" ? figureOf(existing.getFlag(MODULE_ID, "provision")?.left) : null;
    if (left !== null) patch[`flags.${MODULE_ID}.provision.left`] = tidy(Math.max(0, left) + days);
    await existing.update(patch);
    return existing;
  }
  const weight6 = await foundWeight6(kind);
  const [made] = await actor.createEmbeddedDocuments("Item", [{
    name,
    type: "item",
    system: { quantity: days, ...(weight6 === null ? {} : { weight6 }) },
    // Fish feeds as food does and is no fresh food (RR p. 321).
    flags: { [MODULE_ID]: fish ? { foraged: "food", provision: { fresh: false } } : { foraged: kind } },
  }]);
  return made ?? null;
}

/** Does this actor hold Survival, which a forage throw is made on? */
export const holdsSurvival = (actor) => holdsAbility(actor, "kw:survival", /survival/i);

/**
 * The members who throw a day's foraging, each with what prices their own
 * throw: that actor's Survival and that head's willingness to steal
 * (`camp-head.mjs`). A member who has left and a vehicle throw as they always
 * did but are never named the party's best (`eligible`), nor is a member who is
 * down (`isDown`). The party sheet's
 * thrower pick reads the same list, so what it marks best is what the run
 * throws.
 * @param {object} formation
 * @param {object} t  `travelOf(formation)`
 * @returns {{member: import("./party-record.mjs").Member, actor: MemberActor, survival: boolean, willingToSteal: boolean, eligible: boolean}[]}
 */
export function forageThrowers(formation, t = travelOf(formation)) {
  return realMembers(formation)
    .map((member) => ({ member, actor: getMemberActor(member) }))
    .filter((f) => f.actor)
    .map(({ member, actor }) => ({
      member,
      actor,
      survival: holdsSurvival(actor),
      willingToSteal: headOf(t.camp.heads[member.actorId]).steal,
      eligible: !member.left && actor.type !== VEHICLE_TYPE && !isDown(actor, member),
    }));
}

/**
 * The row id a key of the day's throws names, "" for the party's own throw.
 * @param {string} key
 */
export const forageKeyActor = (key) => key.slice(key.indexOf(":") + 1);

/**
 * The one throw the whole party makes of a kind, `by` the member who makes it ("" for the party's best).
 * @param {unknown} formation
 * @param {string} kind
 * @param {WorkSpec} spec
 * @param {ReturnType<typeof forageThrowers>} traits
 * @param {string} by
 * @returns {Work}
 */
function pooledWork(formation, kind, spec, traits, by) {
  const name = by === "" ? loc("forageRun.pooledOption") : by;
  // The party's throw is priced on the party's best Survival, so any forager holding it makes the throw proficient.
  const proficient = traits.some((f) => f.survival);
  return {
    kind,
    perParty: true,
    by,
    // The group the page caps counts creatures, so a stack counts the bodies it holds.
    groups: partyGroups(mouthsOf(formation).total),
    throwers: traits.slice(0, 1).map(({ actor }) => ({ key: `${kind}:`, name, actor, holder: getPartyActor(formation), target: spec.target, modifier: spec.bonus, proficient })),
  };
}

/**
 * The day's work priced before a die is rolled, one entry a kind: `unpriced`
 * (a figure never imported), `automatic`, or the `throwers`, each with its key
 * (`<kind>:<row id>`, the id "" for the party's own throw), and for whom each of
 * its throws finds: `groups` holds one count of creatures a throw.
 * @param {unknown} formation
 * @param {Required<DayAsked>} asked
 */
function pricedWork(formation, { kinds, hunting, thrower }) {
  const t = travelOf(formation);
  const traits = forageThrowers(formation, t);
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  const standingWater = standingWaterOf(t);
  /** @type {(kind: string, specs: WorkSpec[]) => Thrower[]} */
  const each = (kind, specs) => traits.flatMap((f, n) => {
    const spec = specs[n];
    return spec ? [{ key: `${kind}:${f.member.actorId}`, name: f.actor.name, actor: f.actor, holder: f.actor, target: spec.target, modifier: spec.bonus, proficient: f.survival }] : [];
  });

  /** @type {Work[]} */
  const work = [];
  for (const kind of traits.length ? kinds : []) {
    if (!KINDS[kind]) continue;
    /** @type {{own: WorkSpec[], party: WorkSpec, best: number}} */
    const { own, party, best } = forageSpecsOf({
      kind, terrain: t.ground, territory: t.territory, standingWater, weather: foragePenalty(fx, kind),
    }, traits);
    // A picked member throws the party's water on their own figures.
    const picked = kind === "water" && thrower ? traits.findIndex((f) => f.actor.id === thrower) : -1;
    const spec = picked >= 0 && party.ok && !party.automatic ? own[picked] ?? party : party;
    if (!spec.ok) work.push({ kind, unpriced: spec.missing ?? true });
    else if (spec.automatic) work.push({ kind, automatic: true });
    else if (spec.perParty) {
      work.push(pooledWork(formation, kind, spec, traits, traits[picked >= 0 ? picked : best]?.actor.name ?? ""));
    } else work.push({ kind, groups: [1], throwers: each(kind, own) });
  }
  /** @type {WorkSpec[]} */
  const hunts = hunting ? traits.map((f) => huntSpec({ territory: t.territory, survival: f.survival })) : [];
  const [first] = hunts;
  if (first) work.push(first.ok ? { kind: "hunt", groups: [1], territory: first.territory, throwers: each("hunt", hunts) } : { kind: "hunt", unpriced: first.missing ?? true });
  return { work, traits };
}

/**
 * The override board of the day's foraging and hunting throws, on the seat that
 * pressed: a row for each throw `may` lets this seat change.
 * @param {unknown} formation
 * @param {DayAsked} asked  what `runForageDay` will be asked
 * @param {{event?: unknown, may?: (key: string) => boolean}} [opts]
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdits|null>} `runForageDay`'s `edits`; null when the board was closed or saved
 */
export async function askForageDay(formation, { kinds = ["food"], hunting = false, thrower = null }, { event = null, may = () => true } = {}) {
  const { work } = pricedWork(formation, { kinds, hunting, thrower });
  const rows = work.flatMap(({ kind, throwers = [] }) => throwers.filter((who) => may(who.key))
    .map((who) => ({ key: who.key, name: who.name, source: game.i18n.localize(kindLabel(kind)), modifier: who.modifier, target: who.target, holder: who.holder, id: savedIdOf(kind) })));
  return askThrows({ title: loc("forageRun.work"), rows, event });
}

/**
 * What one success brings each creature it finds for, and the unit it is counted
 * in: a kind that feeds is counted in days; firewood feeds no one, so its stone stays stone.
 * @param {ReturnType<typeof forageYield>} yielded
 * @returns {{perThrow: number, unit: string|null}}
 */
function findOf(yielded) {
  const days = yieldDays(yielded);
  return { perThrow: days ?? yielded?.amount ?? 0, unit: days === null ? yielded?.unit ?? null : "days" };
}

/**
 * Make one kind's throws and put what they find in the finders' packs.
 * @param {Work} work
 * @param {import("../lib/throw-dialog.mjs").ThrowEdits} edits
 * @returns {Promise<ForageResult>}
 */
export async function throwWork({ kind, throwers = [], groups = [], perParty = false, by = "", territory, find }, edits) {
  const { perThrow, unit } = find ?? findOf(forageYield(kind));
  /** @type {ForageThrow[]} */
  const rolls = [];
  let found = 0;
  for (const who of throwers) {
    for (const group of groups) {
      const thrown = await throwAgainst(kind, who, edits[who.key] ?? null);
      rolls.push(thrown);
      if (!thrown.beat || perThrow <= 0) continue;
      found += perThrow * group;
      if (!perParty) await deposit(who.actor, kind, perThrow);
    }
  }
  if (perParty && found > 0) await deposit(throwers[0]?.actor, kind, found);
  return { kind, throws: rolls.length, found, unit, rolls, ...(perParty ? { perParty, by } : {}), ...(territory ? { territory } : {}) };
}

/**
 * Work the country for one day. Water is thrown for the party once; food
 * and firewood are each forager's own attempt, priced on that forager's own
 * Survival and willingness to steal; hunting is its own throw again, on the
 * hunter's own Survival. A Survival holder who forages for food feeds themselves
 * without the throw (RR ch. 6, Hunting and Foraging), so the day counts them fed
 * and the throw is for more.
 *
 * `thrower` is an actor id: the member who throws the party's water, each of
 * its throws priced on that member's own willingness to steal and the party's
 * Survival (`forageSpecsOf`). An id that is no forager, or none, leaves the
 * throw the party's best, which the card names as the member who holds that
 * figure, or as the party's best where no one named does. Food, firewood and
 * hunting ignore it. Each result carries its throws (`rolls`, `ForageThrow`),
 * and the feed's entry keeps them all as `data.throws`.
 * @param {unknown} formation
 * @param {DayAsked & {edits?: import("../lib/throw-dialog.mjs").ThrowEdits}} [o]
 *   `edits` are the figures changed before the throws, by the throw's key (`askForageDay`)
 */
export async function runForageDay(formation, { kinds = ["food"], hunting = false, thrower = null, edits = {} } = {}) {
  if (!game.user?.isGM || !isParty(formation)) return null;
  const { work, traits } = pricedWork(formation, { kinds, hunting, thrower });
  if (!traits.length) return null;

  /** @type {ForageResult[]} */
  const results = [];
  for (const entry of work) {
    const { kind, unpriced, automatic } = entry;
    if (unpriced) results.push({ kind, unpriced });
    // Standing water needs no throw: everyone fills what they can carry.
    else if (automatic) {
      const filled = kind === "water" && automationOn("automateDrinkAtWater") ? (await refillVessels(formation)).filled.length : 0;
      results.push({ kind, automatic: true, filled, found: forageYield(kind)?.amount ?? null });
    } else {
      const fed = kind === "food" ? traits.filter((f) => f.survival && f.eligible) : [];
      for (const { actor } of fed) await markFed(actor, formation, 1);
      const done = await throwWork(entry, edits);
      results.push(fed.length ? { ...done, fed: fed.map((f) => f.actor.name) } : done);
    }
  }

  await postForage(formation, results);
  return results;
}

/**
 * What the day's work turned up, as lines of data (a lang key for the kind's
 * label, and its figures) that the card and the feed both read. A kind with a
 * figure nobody imported has no line.
 * @param {ForageResult[]} results
 * @returns {ForageLine[]}
 */
function forageLines(results) {
  const fed = results.flatMap((r) => (r.fed ? [{ k: "fed", names: r.fed.join(", ") }] : []));
  return [...fed, ...results.filter((r) => !r.unpriced).map((r) => {
    const label = kindLabel(r.kind);
    if (r.automatic) return r.filled ? { k: "automaticFilled", label, n: r.filled } : { k: "automatic", label };
    // A party-wide throw (water) names who threw it; "" is the party's best with no one named.
    const by = r.perParty ? { by: r.by ?? "" } : {};
    if (!r.found || r.found <= 0) return { k: "nothing", label, throws: r.throws, ...by };
    return { k: r.unit === "days" ? "found" : "foundStone", label, amount: tenths(r.found), throws: r.throws, ...by };
  })];
}

/**
 * What the day's work turned up, told to the table in one card and kept in the feed.
 * @param {import("./party-record.mjs").PartyRecord} formation
 * @param {ForageResult[]} results
 * @param {{title?: string, notes?: string[]}} [card]  its heading, and more trace lines as plain text
 */
export async function postForage(formation, results, { title = loc("forageRun.title"), notes = [] } = {}) {
  const lines = forageLines(results);
  if (!lines.length) return;
  const throws = results.flatMap((r) => r.rolls ?? []);
  const data = { lines, throws };
  // The die of each throw and the target it was read against, then what was changed about it.
  const traces = [...throws.map((r) => {
    const line = loc("forageRun.trace", { kind: game.i18n.localize(kindLabel(r.kind)), name: r.name, throw: traceOf(r), target: r.target });
    return r.changed ? `${line} ${r.changed}` : line;
  }), ...notes];
  // The feed prints lines as text; the card is markup, so a name is escaped for it alone.
  const cardData = { lines: lines.map((l) => ({ ...l, ...(l.by ? { by: esc(l.by) } : {}), ...(l.names ? { names: esc(l.names) } : {}) })) };
  const message = await ChatMessage.create({
    speaker: { alias: loc("forageRun.speaker") },
    content: `<div class="acks-extras-forage-card"><h3>${title}</h3>`
      + `<ul>${sightingLines({ summary: "forage", data: cardData }).map((l) => `<li>${l}</li>`).join("")}</ul>${traces.map((line) => `<p class="hint">${esc(line)}</p>`).join("")}</div>`,
  });
  await addSighting(formation, { kind: "forage", summary: "forage", data, messageId: message?.id ?? null });
}

/** Rations pattern re-export, so callers need not reach into constants. */
export { RATION_PATTERN };

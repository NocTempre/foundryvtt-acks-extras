/* global game, Roll, ChatMessage */
/**
 * Spending the day's hours on the country, and what comes back.
 * [foraging.mjs](./foraging.mjs) prices the throws and owns no dice; this
 * rolls them and deposits what is found into the forager's own pack.
 */
import { MODULE_ID, RATION_PATTERN } from "./constants.mjs";
import { escape as esc, makeLoc, tenths } from "./../lib/util.mjs";
import { VEHICLE_TYPE } from "../vehicles/constants.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { inGoodsTurn } from "../lib/goods-turn.mjs";
import { figureOf, tidy } from "./provisions.mjs";
import { getMemberActor, realMembers, isDown, mouthsOf } from "./formation-model.mjs";
import { holdsAbility } from "../lib/capabilities.mjs";
import { travelOf } from "./travel.mjs";
import { forageSpecsOf, huntSpec, forageYield, partyThrows, standingWaterOf, FORAGE_KINDS } from "./foraging.mjs";
import { autoVerdict, rollThrow } from "../lib/throws.mjs";
import { headOf } from "./camp-head.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects, foragePenalty } from "./weather-effects.mjs";
import { addSighting, sightingLines } from "./sightings.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** Item names the deposit uses. Presentation — the RULES never name an item. */
const DEPOSIT_NAMES = Object.freeze({
  food: "Foraged Food", water: "Foraged Water", firewood: "Firewood", hunt: "Fresh Game",
});

/**
 * Does this yield feed anybody?
 *
 * A yield that states who its weight feeds, or that is already counted in
 * days, is provisions. Anything else is material — firewood is the case, and
 * it is measured in the weight the party has to carry.
 */
function provisioning(yielded) {
  return Boolean(yielded) && (yielded.feeds != null || yielded.unit === "days");
}

/**
 * One d20 against a target and its modifier, settled on the general rule's
 * edges first (`proficient`: the thrower holds Survival) and the total after.
 */
async function throwAgainst(target, modifier = 0, proficient = false) {
  const { roll, natural } = await rollThrow({ parts: [modifier] });
  return { roll, total: roll.total, beat: autoVerdict(natural, { proficient: Boolean(proficient) }) ?? roll.total >= target };
}

/**
 * Add days of a provision to an actor's pack.
 *
 * Stacks onto an existing foraged item rather than littering the sheet with
 * one item per successful day. The pack is read and written in the goods turn.
 */
async function deposit(actor, kind, days) {
  if (!actor || !(days > 0)) return null;
  return inGoodsTurn(() => depositNow(actor, kind, days));
}

/** `deposit`, inside its goods turn. */
async function depositNow(actor, kind, days) {
  const name = DEPOSIT_NAMES[kind] ?? DEPOSIT_NAMES.food;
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
  const [made] = await actor.createEmbeddedDocuments("Item", [{
    name,
    type: "item",
    system: { quantity: days },
    flags: { [MODULE_ID]: { foraged: kind } },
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
 * @returns {{member: object, actor: object, survival: boolean, willingToSteal: boolean, eligible: boolean}[]}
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
 * Work the country for one day. Water is thrown for the party once; food
 * and firewood are each forager's own attempt, priced on that forager's own
 * Survival and willingness to steal; hunting is its own throw again.
 *
 * `thrower` is an actor id: the member who throws the party's water, each of
 * its throws priced on that member's own willingness to steal and the party's
 * Survival (`forageSpecsOf`). An id that is no forager, or none, leaves the
 * throw the party's best, which the card names as the member who holds that
 * figure, or as the party's best where no one named does. Food, firewood and
 * hunting ignore it.
 * @param {object} formation
 * @param {{kinds?: string[], hunting?: boolean, thrower?: string|null}} [o]
 */
export async function runForageDay(formation, { kinds = ["food"], hunting = false, thrower = null } = {}) {
  if (!game.user?.isGM) return null;
  const t = travelOf(formation);
  const traits = forageThrowers(formation, t);
  const actors = traits.map((f) => f.actor);
  if (!actors.length) return null;
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  const standingWater = standingWaterOf(t);

  const results = [];

  for (const kind of kinds) {
    if (!FORAGE_KINDS[kind]) continue;
    const { own, party, best } = forageSpecsOf({
      kind, terrain: t.ground, territory: t.territory, standingWater, weather: foragePenalty(fx, kind),
    }, traits);
    // A picked member throws the party's water on their own figures.
    const picked = kind === "water" && thrower ? traits.findIndex((f) => f.actor.id === thrower) : -1;
    const spec = picked >= 0 && party.ok && !party.automatic ? own[picked] : party;
    if (!spec.ok) { results.push({ kind, unpriced: spec.missing ?? true }); continue; }

    const yielded = forageYield(kind);
    if (spec.automatic) {
      // Standing water needs no throw: everyone fills what they can carry.
      results.push({ kind, automatic: true, found: yielded?.amount ?? null });
      continue;
    }

    // A kind that feeds converts its weight into days; firewood does not
    // feed anyone, so its stone stays stone.
    const perThrow = yielded ? yielded.amount * (yielded.feeds ?? 1) : 0;
    const unit = provisioning(yielded) ? "days" : (yielded?.unit ?? null);

    if (spec.perParty) {
      // The group the page caps counts creatures, so a stack counts the bodies it holds.
      const throws = partyThrows(mouthsOf(formation).total);
      let found = 0;
      // The party's throw is priced on the party's best Survival, so any forager holding it makes the throw proficient.
      const skilled = traits.some((f) => f.survival);
      for (let n = 0; n < throws; n++) {
        const r = await throwAgainst(spec.target, spec.bonus, skilled);
        if (r.beat && yielded) found += perThrow;
      }
      if (found > 0) await deposit(actors[0], kind, found);
      const by = traits[picked >= 0 ? picked : best]?.actor.name ?? "";
      results.push({ kind, throws, found, unit, perParty: true, by });
    } else {
      let found = 0;
      for (const [n, actor] of actors.entries()) {
        const r = await throwAgainst(own[n].target, own[n].bonus, traits[n].survival);
        if (!r.beat || !yielded) continue;
        found += perThrow;
        await deposit(actor, kind, perThrow);
      }
      results.push({ kind, throws: actors.length, found, unit });
    }
  }

  if (hunting) {
    const spec = huntSpec({ territory: t.territory });
    if (!spec.ok) results.push({ kind: "hunt", unpriced: spec.missing });
    else {
      const yielded = forageYield("food");
      let found = 0;
      for (const [n, actor] of actors.entries()) {
        const r = await throwAgainst(spec.target, spec.bonus, traits[n].survival);
        if (!r.beat || !yielded) continue;
        const days = yielded.amount * (yielded.feeds ?? 1);
        found += days;
        await deposit(actor, "hunt", days);
      }
      results.push({ kind: "hunt", throws: actors.length, found, territory: spec.territory });
    }
  }

  await postForage(formation, results);
  return results;
}

/**
 * What the day's work turned up, as lines of data (a lang key for the kind's
 * label, and its figures) that the card and the feed both read. A kind with a
 * figure nobody imported has no line.
 */
function forageLines(results) {
  return results.filter((r) => !r.unpriced).map((r) => {
    const label = FORAGE_KINDS[r.kind]?.label ?? "ACKS-FORMATION.travel.activity.hunt";
    if (r.automatic) return { k: "automatic", label };
    // A party-wide throw (water) names who threw it; "" is the party's best with no one named.
    const by = r.perParty ? { by: r.by ?? "" } : {};
    if (!(r.found > 0)) return { k: "nothing", label, throws: r.throws, ...by };
    return { k: r.unit === "days" ? "found" : "foundStone", label, amount: tenths(r.found), throws: r.throws, ...by };
  });
}

/** What the day's work turned up, told to the table in one card and kept in the feed. */
async function postForage(formation, results) {
  const lines = forageLines(results);
  if (!lines.length) return;
  const data = { lines };
  // The feed prints lines as text; the card is markup, so a thrower's name is escaped for it alone.
  const cardData = { lines: lines.map((l) => (l.by ? { ...l, by: esc(l.by) } : l)) };
  const message = await ChatMessage.create({
    speaker: { alias: loc("forageRun.speaker") },
    content: `<div class="acks-extras-forage-card"><h3>${loc("forageRun.title")}</h3>`
      + `<ul>${sightingLines({ summary: "forage", data: cardData }).map((l) => `<li>${l}</li>`).join("")}</ul></div>`,
  });
  await addSighting(formation, { kind: "forage", summary: "forage", data, messageId: message?.id ?? null });
}

/** Rations pattern re-export, so callers need not reach into constants. */
export { RATION_PATTERN };

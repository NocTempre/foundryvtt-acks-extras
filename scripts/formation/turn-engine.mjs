/* global game, foundry, ChatMessage, Roll, fromUuid, Hooks */
import { makeLoc, gmIds, tenths } from "../lib/util.mjs";
import { keptCheck, keptParams } from "./kept-encounters.mjs";
import { isNightNow, mayAdvanceWorldTime } from "../lib/world-time.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { askThrows, editedSave, saveRow } from "../lib/throw-dialog.mjs";
import { saveSpec } from "../lib/saves.mjs";
import { atBase } from "./base-logic.mjs";
import { baseOf, settleErrands } from "./base-errands.mjs";
import { bodiesOf } from "./party-record.mjs";
import { naturalDecidedLine } from "../lib/throws.mjs";
import { postInChatMode, postToJudges } from "../lib/roll-audience.mjs";
import { askDelve, meetDelve } from "./encounter-delve.mjs";
import { encounterUse, postNoRoll } from "./encounter-use.mjs";
import { delveZones } from "./encounter-zone.mjs";
import { zoneAnswers } from "./zone-layers.mjs";
import {
  DELVE_ENCOUNTER_DOC,
  importedEncounterCadence,
  LIGHT_SOURCES,
  MODULE_ID,
  ENCOUNTER_DRAWN,
  restEnforced,
  restInterval,
  WINDED_EFFECT_NAME,
} from "./constants.mjs";
import { roundSeconds, roundsPerTurn, turnSeconds, turnsPerDay } from "../lib/time-unit.mjs";
import { effectiveSpeed, formationHasLight, getMemberActor, getFormation, getPartyToken, hasEndurance, isDown, isHurried, mouthsOf, partyHeadcount, updateFormation } from "./formation-model.mjs";
import { fightBeside, followMove } from "./fight-rounds.mjs";
import { restTheWinded } from "./running.mjs";
import { sludgeTurn } from "./sludge.mjs";
import { feetPerTurn, settlementOf } from "./settlement.mjs";
import { cityTurnCompleted, creditHoledUpDays } from "./settlement-turn.mjs";
import { sceneBlockFeet } from "../battlemap/scene-setup.mjs";
import { roadDistance } from "../battlemap/roads.mjs";
import { feetPerUnit, isExpeditionScale, sceneFeetPerCell, sceneMilesPerCell } from "../lib/distance-units.mjs";
import { prepareToLight, struckLight } from "../lib/light.mjs";
import { suppressedByWear } from "../lib/patches/worn-effects.mjs";
import { EPSILON, tidy } from "./provisions.mjs";
import { fedPartOf, markFed, spendFood, spendShares } from "./provision-spend.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { citeOf } from "../lib/tables.mjs";
import { storedPosition, tokenCentre } from "../lib/token-centre.mjs";
import { equipForLight } from "./judge-override.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

/**
 * The dungeon-turn engine: marking off the turn, the periodic wandering monster
 * throw, spell-duration expiry, rest and winded tracking, light-source burn and
 * the elapsed-time bookkeeping for rations. Runs on the GM client only.
 */

const loc = makeLoc("ACKS-FORMATION");

/** "Xh YYm" for a number of dungeon turns (the turn's length, `lib/time-unit.mjs`). */
export function formatTurns(turns) {
  const minutes = Math.round((turns * turnSeconds()) / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${m}m`;
}

/* -------------------------------------------- */
/*  Effect expiry                               */
/* -------------------------------------------- */

function memberEffects(actor) {
  const effects = [];
  if (!actor) return effects;
  // An effect the wear rule holds back never ran, so it has no time to report; an expired one is
  // suppressed too and must stay, which is why this asks the wear reason and not `active`.
  for (const effect of actor.allApplicableEffects()) if (!suppressedByWear(effect)) effects.push(effect);
  return effects;
}

/** Effects on members that still have time on the clock (duration in seconds/rounds/turns). */
export function snapshotRunningEffects(formation) {
  const running = [];
  for (const member of formation.members) {
    const actor = getMemberActor(member);
    for (const effect of memberEffects(actor)) {
      const remaining = effect.duration?.remaining;
      if (typeof remaining === "number" && remaining > 0) {
        running.push({ actorName: actor.name, uuid: effect.uuid, name: effect.name });
      }
    }
  }
  return running;
}

/** Which of the snapshotted effects have run out now that time advanced. */
function findExpiredEffects(formation, snapshot) {
  const expired = [];
  for (const member of formation.members) {
    const actor = getMemberActor(member);
    for (const effect of memberEffects(actor)) {
      const was = snapshot.find((s) => s.uuid === effect.uuid);
      if (!was) continue;
      const remaining = effect.duration?.remaining;
      if (typeof remaining === "number" && remaining <= 0) {
        expired.push({ actorName: was.actorName, name: effect.name });
      }
    }
  }
  return expired;
}

/**
 * Push a warning note for every snapshotted effect that has run out since the
 * snapshot was taken (`snapshotRunningEffects`).
 */
export function expiredEffectNotes(formation, snapshot, notes) {
  for (const e of findExpiredEffects(formation, snapshot)) {
    notes.push({ type: "warn", text: loc("chat.effectExpired", { effect: e.name, actor: e.actorName }) });
  }
}

/* -------------------------------------------- */
/*  Winded marker                               */
/* -------------------------------------------- */

async function setWindedMarkers(formation, winded) {
  for (const member of formation.members) {
    const actor = getMemberActor(member);
    if (!actor) continue;
    const existing = actor.effects.find((e) => e.getFlag(MODULE_ID, "winded"));
    if (winded && !existing && !hasEndurance(actor)) {
      await actor.createEmbeddedDocuments("ActiveEffect", [
        {
          name: game.i18n.localize("ACKS-FORMATION.winded.effectName") || WINDED_EFFECT_NAME,
          img: "icons/svg/degen.svg",
          description: game.i18n.localize("ACKS-FORMATION.winded.effectDescription"),
          statuses: ["winded"],
          flags: { [MODULE_ID]: { winded: true } },
        },
      ]);
    } else if (!winded && existing) {
      await existing.delete();
    }
  }
}

/* -------------------------------------------- */
/*  Wandering monster throw                     */
/* -------------------------------------------- */

/**
 * The effective wandering-monster cadence for a formation. Each figure comes
 * from the first layer that states it: the Encounter Zones under the party
 * token, composed smallest first (`delveZones`; 0 inherits from the zone
 * around; `night` reads a zone's target after dark where it states one), the world setting (blank inherits; an interval of
 * 0 turns the automatic throw off), then the imported cadence. The throw's
 * die and the distance dice have only the imported layer, which a Judge's
 * override replaces. A figure no layer states is null: with no die, interval
 * or target the delve schedules no throw, and with no distance dice an
 * encounter rolls no distance. Where the zones say the cadence is `entry` and
 * none at or inside that zone states an interval, the interval throws stop:
 * the interval is 0 and `entryOnly` is true.
 *
 * @param {object} formation
 * @param {object} [o]
 * @param {object|null} [o.zones] the zones to read in place of those under the party token (`entryZones`'s answer, for a crossing)
 * @param {boolean} [o.night] whether it is dark; the world clock's reading by default
 * @param {boolean} [o.own] false leaves out a place's own table (`location/unrest/`)
 * @returns {{kept?: import("../location/unrest/fields.mjs").UnrestPlace, zones: object, die: string|null, every: number|null, target: number|null,
 *   distance: string|null, entryOnly: boolean, from: Record<"die"|"every"|"target"|"distance", "zone"|"setting"|"import"|null>}}
 *   `zones` is `delveZones`'s answer
 */
export function getEncounterParams(formation, { zones: given = null, night = isNightNow(), own = true } = {}) {
  const zones = given ?? delveZones(formation, { night });
  const zone = zones.fields;
  const imported = importedEncounterCadence();
  const stated = (value) => (Number.isInteger(value) ? value : null);
  const pick = (zoneValue, settingValue, importedValue, settingFloor) => {
    if (zoneValue > 0) return [zoneValue, "zone"];
    if (settingValue != null && settingValue >= settingFloor) return [settingValue, "setting"];
    if (importedValue != null) return [importedValue, "import"];
    return [null, null];
  };
  const entryOnly = Boolean(zones.cadence?.only);
  // The world's own cadence is a dungeon's (JJ p. 36): on any other map only a zone's is thrown.
  const delved = formation.travel?.mode !== "together";
  const [every, everyFrom] = entryOnly
    ? [0, "zone"]
    : pick(zone.encounterEvery, delved ? stated(game.settings.get(MODULE_ID, "encounterEvery")) : null, delved ? imported.every : null, 0);
  const [target, targetFrom] = pick(
    zone.encounterTarget, stated(game.settings.get(MODULE_ID, "encounterTarget")), imported.target, 1,
  );
  const { die, distance } = imported;
  const kept = own ? keptParams(formation, zones, { every, everyFrom, distance, entryOnly }) : null;
  if (kept) return kept;
  return {
    zones, die, every, target, distance, entryOnly,
    from: { die: die ? "import" : null, every: everyFrom, target: targetFrom, distance: distance ? "import" : null },
  };
}

/** The board of a delve's encounter check, null when nothing is to be rolled (`askDelve`). */
export const askEncounterCheck = (formation) => askDelve(formation, delveZones(formation, { night: isNightNow() }), getPartyToken(formation)?.parent);

/** Whether the cadence states every figure a scheduled throw needs. */
export const cadenceStated = (params) => params?.die != null && params?.every != null && params?.target != null;

/** The zone field each cadence figure is read from. */
const ZONE_FIELD_OF = Object.freeze({ every: "encounterEvery", target: "encounterTarget" });

/**
 * Where one cadence figure came from, for its tooltip: the zone that set it,
 * the world setting, the page it was imported from, or a Judge's override
 * layer, which holds no page. A figure nothing supplied answers an empty string.
 */
export function cadenceProvenance(params, key) {
  const from = params?.from?.[key];
  if (from === "zone") return loc("chat.cadenceFrom.zone", { name: params.zones?.sources?.[ZONE_FIELD_OF[key]]?.region?.name ?? "" });
  if (from === "setting") return loc("chat.cadenceFrom.setting");
  if (from === "import") {
    const cite = citeOf(DELVE_ENCOUNTER_DOC, key);
    return cite ? loc("chat.cadenceFrom.import", { cite }) : loc("chat.cadenceFrom.override");
  }
  return "";
}

/**
 * What gave the party away, reported on the throw's card, or the base it was made for; the throw is the stated die regardless.
 * @param {unknown} formation
 * @param {string} base
 * @returns {string}
 */
function signatureOf(formation, base) {
  if (base) return loc("chat.atBase", { base: foundry.utils.escapeHTML(base) });
  const light = formationHasLight(formation) ? "ACKS-FORMATION.chat.sigLit" : "ACKS-FORMATION.chat.sigDark";
  const noise = isHurried(formation) ? "ACKS-FORMATION.chat.sigLoud" : "ACKS-FORMATION.chat.sigQuiet";
  return loc("chat.signature", { light: game.i18n.localize(light), noise: game.i18n.localize(noise) });
}

/** The uuid of the token a party's base stands by, or of the base itself where it has none. */
function baseTokenOf(formation) {
  const base = baseOf(formation);
  return base?.token?.uuid ?? base?.place.uuid ?? "";
}

/** The Judges' line naming the place a zone answers with: a link, or that the place is gone. */
async function zonePlaceCard(uuid) {
  let place = null;
  try {
    place = await fromUuid(uuid);
  } catch (error) {
    console.warn(`${MODULE_ID} | the zone's place ${uuid} could not be read`, error);
  }
  // The chat message enriches the link when it renders.
  const text = place
    ? loc("chat.zonePlace", { place: `@UUID[${uuid}]{${foundry.utils.escapeHTML(place.name ?? "")}}` })
    : loc("chat.zonePlaceGone");
  return `<div class="acks-formation-card">${text}</div>`;
}

/**
 * Make the wandering-monster encounter throw (JJ p. 36): an encounter on
 * `target`+. Result is whispered to GMs; on an encounter the distance and
 * minute-of-turn are pre-rolled and the zone/formation encounter table (if
 * any) is drawn from privately. With no die or no target stated by any
 * layer it throws nothing and returns false; with no distance dice an
 * encounter rolls no distance and its card carries the minute alone.
 *
 * A throw made on the party's crossing into the zone `entering` names is met
 * at once: its card says so in place of "manual", draws no minute and schedules
 * no pending encounter. `zones` and `night` are `getEncounterParams`'s.
 * `base` names the party's base where the throw is made for whoever keeps it.
 * A hit is answered by the smallest zone that states a table or a place; a
 * place is named on a card of its own, and a zone that names only a place
 * draws nothing. Where the zone or the scene is marked "No roll" nothing is
 * thrown, and a manual check says who marked it. `over` is the board's answer
 * for this one check (`askEncounterCheck`). The creatures a drawn row names are
 * counted and offered to the Judge on a card of their own (`ENCOUNTER_DRAWN`).
 */
export async function encounterCheck(formation, { manual = false, params = null, zones: given = null, night, entering = "", base = "", over = null } = {}) {
  const read = (zones, own) => getEncounterParams(formation, { zones, own, ...(night === undefined ? {} : { night }) });
  let resolved = params ?? read(given, true);
  // The board may answer with a table other than the one the place keeps.
  if (resolved.kept && over && over.choice.uuid !== resolved.kept.system.unrest.kept.uuid) resolved = read(resolved.zones, false);
  const { zones, target, die } = resolved;
  const party = /** @type {import("./encounter-delve.mjs").Party} */ (formation);
  const use = encounterUse(party, zones?.layers);
  if ((over?.choice ?? use.choice).noRoll) {
    if (manual) await postNoRoll(party, use);
    return false;
  }
  if (!over?.met && (target == null || die == null)) return false;
  if (resolved.kept && !over?.met) return keptCheck(formation, resolved, { now: !manual && !entering ? totalRounds(formation.clock) : null, base: base ? baseTokenOf(formation) : "" });

  const roll = over?.met ? null : await new Roll(die).evaluate();
  const encounter = !roll || roll.total >= target;

  const tipped = (key, text) => `<span data-tooltip-text="${foundry.utils.escapeHTML(cadenceProvenance(resolved, key))}">${text}</span>`;
  let content = `<div class="acks-formation-card"><strong>${foundry.utils.escapeHTML(formation.name)}</strong> — ${roll ? loc(
    "chat.encounterCheck",
    { target: tipped("target", target), die: tipped("die", die) },
  ) : loc("encounterUse.byJudge")}`;
  if (entering) content += ` <em>(${loc("chat.entering", { name: foundry.utils.escapeHTML(entering) })})</em>`;
  else if (zones?.name) content += ` <em>${loc("chat.inZone", { name: foundry.utils.escapeHTML(zones.name) })}</em>`;
  if (manual) content += ` <em>(${loc("chat.manual")})</em>`;
  content += `<br><span class="src">${signatureOf(formation, base)}</span>`;
  content += `</div>`;

  const messages = [
    {
      rolls: [roll].filter(Boolean),
      flavor: content,
      speaker: { alias: formation.name },
    },
  ];

  let distance = null;
  if (encounter) {
    distance = resolved.distance ? await new Roll(resolved.distance).evaluate() : null;
    // The minute of the turn is a die the size of the rounds to a turn; a throw on
    // entering is met at once and has none.
    const minute = entering ? null : await new Roll(`1d${roundsPerTurn()}`).evaluate();
    let detail = "";
    if (!minute) detail = distance ? loc("chat.encounterDetailAtOnce", { distance: tipped("distance", distance.total) }) : "";
    else if (distance) detail = loc("chat.encounterDetail", { distance: tipped("distance", distance.total), minute: minute.total });
    else detail = loc("chat.encounterDetailNoDistance", { minute: minute.total });
    messages.push({
      rolls: [distance, minute].filter(Boolean),
      flavor: `<div class="acks-formation-card encounter"><strong>${loc("chat.encounterTriggered")}</strong>${detail ? `<br>${detail}` : ""}</div>`,
      speaker: { alias: formation.name },
    });
    // Turn-boundary throws fire when the clock reaches the rolled minute of
    // the turn now beginning; manual checks and entering throws are immediate.
    if (!manual && !entering) {
      formation.clock.pendingEncounter = {
        atRounds: totalRounds(formation.clock) + (minute.total - 1),
        minute: minute.total,
      };
    }
  }

  for (const msg of messages) await postToJudges(msg);

  if (encounter) {
    const results = await meetDelve(party, use, zones?.fields ?? {}, over);
    if (results.length) Hooks.callAll(ENCOUNTER_DRAWN, { formation, results, distance: distance?.total ?? null, base: base ? baseTokenOf(formation) : "" });
    if (use.place) await postToJudges({ content: await zonePlaceCard(use.place), speaker: { alias: formation.name } });
  }
  return encounter;
}

/* -------------------------------------------- */
/*  Rations                                     */
/* -------------------------------------------- */

/**
 * Feed the rows still owed from the packs they share, in the order the packs stand.
 * @param {unknown} formation
 * @param {{actor: {name: string}, bodies: number, owes: number, part: number}[]} rows `owes` in days, `part` the share of the day each body already had
 * @param {unknown[]} packs
 * @param {{fed: {name: string, ration: string}[], hungry: string[]}} said the card's lines, added to
 */
async function feedTogether(formation, rows, packs, { fed, hungry }) {
  if (rows.every(({ owes }) => owes <= 0)) return;
  /** @type {{days: number, short: number, from: {name: string, owner: string, days: number}[]}[]} */
  const shares = await spendShares(packs, rows.map(({ owes }) => owes), (actor, days) => spendFood(actor, days));
  const twoPlaces = (/** @type {number} */ count) => String(Math.round(count * 100) / 100);
  for (const [n, { actor, bodies, owes, part }] of rows.entries()) {
    const share = shares[n];
    if (owes <= 0 || !share) continue;
    if (share.days > EPSILON) {
      const ration = share.from.map(({ name, owner, days }) => loc("chat.rationsFrom", { item: name, owner, days: twoPlaces(days) })).join("; ");
      fed.push({ name: bodies > 1 || isGroupActor(actor) ? loc("chat.rationsStack", { name: actor.name, n: bodies }) : actor.name, ration });
      await markFed(actor, formation, part + (share.days / bodies));
    }
    if (share.short > EPSILON) hungry.push(actor.name);
  }
}

/**
 * Spend one day of food per mouth (`mouthsOf`) through `spendFood`, the
 * consumer End day shares, and report who ate what and who is out. A dead
 * member, a vehicle and an empty stack are no mouth and are not listed. An
 * individual eats from their own pack. A stack eats by its living bodies and
 * has no pack (its sheet takes coin only): what its bodies are owed is drawn by
 * `spendShares` from the packs this press covers, after the individuals have
 * eaten. Whoever keeps the base eats from the packs and stores there alone.
 * Every row it spent anything for, a whole day or part, is marked with
 * the formation, its End-day counter and the days given (`FED_FLAG`; a stack's
 * is the share of its day each body had), so End day, which spends for the
 * same day, counts what the press gave and does not feed them again. A row the
 * press gave nothing keeps whatever mark it had. A press again on the same day
 * for the same formation tops up: it asks only for the days the mark says are
 * still owed, adds what it spent to the mark, and lists a row already given a
 * whole day as already fed. Only food is spent, never hunted game, and never an
 * item with no size.
 *
 * `only` is a predicate over a member's actor: one it refuses is neither fed
 * nor reported nor drawn on, so a seat feeds just the members whose packs it
 * may write.
 */
export async function consumeRations(formation, { only = null } = {}) {
  const fed = [];
  const hungry = [];
  const already = [];
  // The rows this seat may write; the packs of every one of them are drawn on.
  const pool = mouthsOf(formation).rows.filter((r) => r.actor && (!only || only(r.actor)));
  const parts = pool.map(() => 0);
  const owes = pool.map(() => 0);
  for (const [i, { member, actor, bodies }] of pool.entries()) {
    if (!bodies) continue;
    // Read at the row's turn.
    parts[i] = fedPartOf(actor, formation);
    if (parts[i] >= 1 - EPSILON) {
      already.push(actor.name);
      continue;
    }
    if (isGroupActor(actor) || bodies > 1 || atBase(member)) {
      owes[i] = tidy(bodies * (1 - parts[i]));
      continue;
    }
    const got = await spendFood(actor, 1 - parts[i]);
    if (got.spent > EPSILON) {
      const ration = got.from.map((f) => (f.perUnit > 1 ? `${f.name} (${f.eaten || f.perUnit}/${f.perUnit})` : f.name));
      fed.push({ name: actor.name, ration: ration.join(", ") });
      await markFed(actor, formation, parts[i] + got.spent);
    }
    if (got.short > EPSILON) hungry.push(actor.name);
  }
  const rows = pool.map((row, i) => ({ ...row, owes: owes[i], part: parts[i] }));
  const walking = rows.filter(({ member }) => !atBase(member));
  await feedTogether(formation, walking, walking.map(({ actor }) => actor), { fed, hungry });
  // The base's stores feed whoever keeps it, and nobody else.
  const away = rows.filter(({ member }) => atBase(member));
  const stores = [baseOf(formation)?.place].filter((place) => place && (!only || only(place)));
  await feedTogether(formation, away, [...away.map(({ actor }) => actor), ...stores], { fed, hungry });
  let content = `<div class="acks-formation-card"><strong>${foundry.utils.escapeHTML(formation.name)}</strong> — ${loc("chat.rationsTitle")}<ul>`;
  for (const f of fed) content += `<li>${foundry.utils.escapeHTML(f.name)}: ${foundry.utils.escapeHTML(f.ration)}</li>`;
  content += "</ul>";
  if (hungry.length) {
    content += `<p class="warning">${foundry.utils.escapeHTML(loc("chat.rationsMissing", { names: hungry.join(", ") }))}</p>`;
  }
  if (already.length) content += `<p>${foundry.utils.escapeHTML(loc("chat.rationsAlready", { names: already.join(", ") }))}</p>`;
  content += "</div>";
  await ChatMessage.create({ content, speaker: { alias: formation.name } });
}

/* -------------------------------------------- */
/*  The clock: rounds and turns                 */
/* -------------------------------------------- */

/** Absolute rounds elapsed: the rounds to a turn (RR p. 263) to each turn, plus the partial turn. */
export function totalRounds(clock) {
  return (clock.turnsTotal ?? 0) * roundsPerTurn() + (clock.roundsPartial ?? 0);
}

/** Fire the pre-rolled wandering encounter when the clock reaches its round. */
async function firePendingEncounter(formation, notes) {
  const pending = formation.clock.pendingEncounter;
  if (!pending || totalRounds(formation.clock) < pending.atRounds) return;
  formation.clock.pendingEncounter = null;
  notes.push({ type: "bad", text: loc("chat.encounterNow", { minute: pending.minute }) });
  await postToJudges({
    content: `<div class="acks-formation-card encounter"><strong>${loc("chat.encounterNowTitle")}</strong><br>${loc(
      "chat.encounterNow",
      { minute: pending.minute },
    )}</div>`,
    speaker: { alias: formation.name },
  });
}

/**
 * Burn `turns` turns off every lit light and every tracked spell on the
 * record, noting each one that gutters, goes out or ends. This is the elapsed-time
 * part of a completed turn, which a journey's world clock also calls. A spent
 * light stays on the record, unlit at zero; the caller prunes.
 */
export function burnTurns(formation, turns, notes) {
  formation.spells ??= [];
  for (let n = 0; n < turns; n++) {
    /* --- Light sources burn down --- */
    for (const light of formation.lights) {
      // A light with no burn time (none imported) never counts down.
      if (!light.lit || !Number.isFinite(light.remaining)) continue;
      light.remaining -= 1;
      const bearer = game.actors.get(light.bearerId);
      const bearerName = bearer?.name ?? "?";
      const label = game.i18n.localize(LIGHT_SOURCES[light.type]?.label ?? light.type);
      if (light.remaining <= 0) {
        light.lit = false;
        light.remaining = 0;
        notes.push({ type: "bad", text: loc("chat.lightOut", { light: label, bearer: bearerName }) });
        lightChanged(light.bearerId, light, "burntOut"); // frees the hand it occupied
      } else if (light.remaining === 1) {
        notes.push({ type: "warn", text: loc("chat.lightGuttering", { light: label, bearer: bearerName }) });
      }
    }

    /* --- Tracked spell durations burn down --- */
    for (const spell of formation.spells) {
      spell.remaining -= 1;
      const caster = game.actors.get(spell.casterId)?.name ?? "?";
      if (spell.remaining <= 0) {
        notes.push({ type: "bad", text: loc("chat.spellExpired", { spell: spell.name, caster }) });
      } else if (spell.remaining === 1) {
        notes.push({ type: "warn", text: loc("chat.spellEnding", { spell: spell.name, caster }) });
      }
    }
    formation.spells = formation.spells.filter((s) => s.remaining > 0);
  }
}

/** Per-turn bookkeeping: rest, lights, spells, and the encounter throw. */
async function onTurnCompleted(formation, notes, /** @type {boolean} */ resting, /** @type {boolean} */ still) {
  if (resting) await restTheWinded(formation);
  await sludgeTurn(formation, resting);
  /* --- Rest & winded (RR p. 271) --- */
  if (!restEnforced()) {
    // No rest is owed: none is counted, and a winded party is released without a card line.
    formation.clock.turnsSinceRest = 0;
    formation.clock.winded = false;
  } else if (resting) {
    formation.clock.turnsSinceRest = 0;
    if (formation.clock.winded) {
      formation.clock.winded = false;
      notes.push({ type: "good", text: loc("chat.restedRecovered") });
    }
  } else if (formation.travel?.mode !== "together") {
    formation.clock.turnsSinceRest += 1;
    const restEvery = restInterval(formation);
    if (restEvery != null && formation.clock.turnsSinceRest > restEvery && !formation.clock.winded) {
      formation.clock.winded = true;
      notes.push({ type: "bad", text: loc("chat.becameWinded") });
    }
  }

  burnTurns(formation, 1, notes);
  await settleErrands(formation, notes);

  /* --- Wandering monster throw every N turns (JJ p. 36) ---
   * Made at the turn boundary; on a hit the minute is pre-rolled and the
   * encounter fires when the clock reaches that round of the turn now beginning. */
  formation.clock.movedThisTurn = false;

  /* --- A city keeps its own cadence --- */
  // The city's tick owns the cadence and its navigation throw, so this returns
  // before the wandering-monster throw.
  if (formation.travel?.mode === "settlement") {
    await cityTurnCompleted(formation, notes, { still: resting || still });
    return;
  }

  // A cadence no layer states, or an interval of 0, schedules nothing and holds
  // the counter at zero, so a later cadence starts its count fresh.
  const params = getEncounterParams(formation);
  if (!cadenceStated(params) || params.every === 0 || zoneAnswers(params.zones.layers)?.noRoll) {
    formation.clock.encounterCounter = 0;
    return;
  }
  formation.clock.encounterCounter += 1;
  if (formation.clock.encounterCounter >= params.every) {
    formation.clock.encounterCounter = 0;
    await encounterCheck(formation, { params });
  }
}

/**
 * Advance the clock by bookkeeping rounds (the rounds to a turn,
 * `lib/time-unit.mjs`). Movement, hasty one-round actions and combat all spend
 * the same currency; full-turn bookkeeping fires whenever a turn completes.
 * @param {object} formation                the formation record (mutated & saved)
 * @param {number} rounds                   rounds to advance
 * @param {object} [options]
 * @param {boolean} [options.resting]       the party is resting through these rounds
 * @param {boolean} [options.still]         the party works where it stands, so a city turn covers no street
 * @param {string}  [options.reason]        display hint ("movement", "action", "combat", ...)
 */
export async function advanceRounds(formation, rounds, { resting = false, still = false, reason = "manual" } = {}) {
  if (!game.user.isGM) return;
  rounds = Math.max(1, Math.floor(rounds));
  const perTurn = roundsPerTurn();
  const perDay = turnsPerDay();

  const notes = [];
  const snapshot = snapshotRunningEffects(formation);
  const dayBefore = Math.floor(formation.clock.turnsTotal / perDay);
  let completedTurns = 0;

  // Advance world time so effect durations and calendar modules stay in sync;
  // the gate lives in lib because henchmen downtime shares the clock.
  if (mayAdvanceWorldTime()) {
    await game.time.advance(roundSeconds() * rounds);
    // Settle the holed-up day credit this advance owes before the turn ticks,
    // and take the stored board back into this copy. See docs/formation/DECISIONS.md,
    // "A stay is credited once per advance, by the queue and not by the caller (2026-09-15)".
    await creditHoledUpDays();
    const stored = getFormation(formation.id)?.travel?.settlement;
    if (stored) {
      // The stored board wins except `measuredAlong`, which this call may have
      // set from the drag and which has not reached the record yet.
      const next = { ...stored };
      const board = formation.travel?.settlement;
      if (board?.measuredAlong != null) next.measuredAlong = board.measuredAlong;
      formation.travel = { ...formation.travel, settlement: next };
    }
  }

  for (let i = 0; i < rounds; i++) {
    formation.clock.roundsPartial = (formation.clock.roundsPartial ?? 0) + 1;
    await firePendingEncounter(formation, notes);
    if (formation.clock.roundsPartial >= perTurn) {
      formation.clock.roundsPartial = 0;
      formation.clock.turnsTotal += 1;
      completedTurns += 1;
      await onTurnCompleted(formation, notes, resting, still);
    }
  }

  // Remove spent lights. One with no burn time is never spent.
  formation.lights = formation.lights.filter((l) => l.lit || !Number.isFinite(l.remaining) || l.remaining > 0);

  /* --- Expired spell/effect durations --- */
  expiredEffectNotes(formation, snapshot, notes);

  /* --- Day boundary: ration reminder --- */
  if (Math.floor(formation.clock.turnsTotal / perDay) > dayBefore) {
    notes.push({ type: "warn", text: loc("chat.dayPassed") });
  }

  await setWindedMarkers(formation, formation.clock.winded);
  await updateFormation(formation);

  if (completedTurns > 0) {
    await postTurnCard(formation, completedTurns, { resting, reason, notes });
  } else if (notes.length) {
    // Round-level events (mid-turn expiries, fired encounters) reach the GM.
    await postNotesCard(formation, notes);
  }

  // Keep the working Map item's record current (skips when the GM is not
  // viewing the scene; the next tick catches up).
  if (completedTurns > 0 && formation.mapSession) {
    try {
      const { archiveSession } = await import("./map-items.mjs");
      await archiveSession(formation);
    } catch (error) {
      console.error(`${MODULE_ID} | map archive failed`, error);
    }
  }
}

/** Advance whole dungeon turns (the rounds to a turn, each). */
export async function advanceTurns(formation, n = 1, options = {}) {
  return advanceRounds(formation, Math.max(1, Math.floor(n)) * roundsPerTurn(), options);
}

/* -------------------------------------------- */
/*  Chat card                                   */
/* -------------------------------------------- */

/** A card's notes as list items, their text escaped. */
const noteItems = (notes) => notes.map((note) => `<li class="${note.type}">${foundry.utils.escapeHTML(note.text)}</li>`).join("");

/** A GM-whispered card of bare notes: events that happened between turn cards. */
export async function postNotesCard(formation, notes) {
  let html = `<div class="acks-formation-card"><ul class="notes">`;
  html += noteItems(notes);
  html += `</ul></div>`;
  await postToJudges({ content: html, speaker: { alias: formation.name } });
}

async function postTurnCard(formation, n, { resting, reason, notes }) {
  const litLights = formation.lights.filter((l) => l.lit);
  const rest = formation.clock.turnsSinceRest;
  // Only the wording differs between a dungeon turn and a city turn.
  const city = formation.travel?.mode === "settlement";

  let html = `<div class="acks-formation-card">`;
  html += `<header><strong>${foundry.utils.escapeHTML(formation.name)}</strong> — `;
  html += resting ? loc("chat.turnRested", { n }) : loc(city ? "chat.turnAdvancedCity" : "chat.turnAdvanced", { n });
  if (reason === "movement") html += ` <em>(${loc("chat.byMovement")})</em>`;
  html += `</header>`;

  html += `<ul class="status">`;
  html += `<li>${loc(city ? "chat.elapsedCity" : "chat.elapsed", { turns: formation.clock.turnsTotal, time: formatTurns(formation.clock.turnsTotal) })}</li>`;
  if (formation.clock.winded) {
    html += `<li class="bad">${loc("chat.windedStatus")}</li>`;
  } else if (!resting && restEnforced() && formation.travel?.mode !== "together") {
    html += `<li>${loc("chat.restStatus", { n: rest, max: restInterval(formation) ?? "?" })}</li>`;
  }
  if (isHurried(formation)) html += `<li class="warn">${loc("chat.hurriedStatus")}</li>`;
  for (const light of litLights) {
    const label = game.i18n.localize(LIGHT_SOURCES[light.type]?.label ?? light.type);
    const bearer = foundry.utils.escapeHTML(game.actors.get(light.bearerId)?.name ?? "?");
    html += Number.isFinite(light.remaining)
      ? `<li>${loc("chat.lightStatus", { light: label, bearer, turns: light.remaining })}</li>`
      : `<li>${loc("chat.lightStatusUncounted", { light: label, bearer })}</li>`;
  }
  // A member's shining magic light is a light too; the record's flames are only the listed ones.
  if (!litLights.length && !formationHasLight(formation)) html += `<li class="warn">${loc("chat.noLight")}</li>`;
  for (const spell of formation.spells ?? []) {
    const caster = foundry.utils.escapeHTML(game.actors.get(spell.casterId)?.name ?? "?");
    html += `<li>${loc("chat.spellStatus", { spell: foundry.utils.escapeHTML(spell.name), caster, turns: spell.remaining })}</li>`;
  }
  html += `</ul>`;

  if (notes.length) {
    html += `<ul class="notes">`;
    html += noteItems(notes);
    html += `</ul>`;
  }
  html += `</div>`;

  const publicCard = game.settings.get(MODULE_ID, "publicTurnCards");
  await ChatMessage.create({
    content: html,
    speaker: { alias: formation.name },
    whisper: publicCard ? [] : gmIds(),
  });
}

/* -------------------------------------------- */
/*  Movement-driven turns                       */
/* -------------------------------------------- */

/**
 * How far one turn carries the party on this scene, in feet.
 *
 * The one place the adventuring modes differ as trackers. A delve spends an
 * exploration move a turn, so the party's own speed is the rate. A city spends
 * the pace's blocks, in the feet this scene draws them at; a scene with no
 * block size falls back to the walking speed. Feet on both sides of the
 * comparison: the block is typed in the scene's units and converted here. See
 * docs/formation/DECISIONS.md, "A block is typed in the map's units and spent in feet (2026-09-15)".
 */
export function turnDistance(formation, scene) {
  if (formation.travel?.mode === "settlement") {
    const s = settlementOf(formation.travel);
    const city = feetPerTurn({
      pace: s.pace,
      headcount: partyHeadcount(formation) || 1,
      // A scene with no block yields 0, which `feetPerTurn` refuses as it does null.
      blockFeet: sceneBlockFeet(scene) * feetPerUnit(scene?.grid?.units),
    });
    if (city.feet) return city.feet;
  }
  // A hurried party moves at combat speed (RR p. 263).
  return effectiveSpeed(formation);
}

/**
 * The path a drag walked, as core measured it (`passed.distance`: every
 * waypoint, the grid's own diagonal rule), read where the move is heard because
 * a later move overwrites it. `origin` is the corner the path began at, which
 * the clock compares with its own baseline (`onPartyTokenMoved`).
 * @param {TokenDocument} tokenDoc
 * @param {object} [options] the update's options; `_movement` holds the path core recorded
 * @returns {{feet: number, origin: {x: number, y: number}}|null} null where core recorded no path
 */
export function walkedFeet(tokenDoc, options) {
  const movement = options?._movement?.[tokenDoc?.id];
  const distance = Number(movement?.passed?.distance);
  const origin = movement?.origin;
  if (!(distance >= 0) || !Number.isFinite(Number(origin?.x)) || !Number.isFinite(Number(origin?.y))) return null;
  return { feet: distance * feetPerUnit(tokenDoc?.parent?.grid?.units), origin: { x: Number(origin.x), y: Number(origin.y) } };
}

/** A token's centre with its corner at `at`, so both ends of a move are measured from the same part of the token. */
const centreOf = (tokenDoc, at) => tokenCentre(tokenDoc, tokenDoc.parent, at);

/**
 * Process a party-token position change on the turn clock: convert the
 * distance to feet, accumulate it, and mark off turns each time a full
 * exploration move's (or, in a city, a pace's blocks) worth is spent. Distance
 * is the path core measured for the drag (`walked`, from `walkedFeet`), so a
 * bent or out-and-back drag costs its walked length; a drag that did not begin
 * at the last processed position (a move that followed a pause, a fight or a
 * scripted write of the baseline) and one with no path measured cost the
 * straight line from that position to the new one, and a party kept together bills
 * nothing. `to` is the corner the
 * move put the token at (`storedPosition`). A journeying formation never
 * reaches here: `journey.mjs` owns its movement.
 * @param {object} [options]
 * @param {{feet: number, origin: {x: number, y: number}}|null} [options.walked] the drag's path, from `walkedFeet`
 */
export async function onPartyTokenMoved(tokenDoc, formationId, to = storedPosition(tokenDoc), { walked = null } = {}) {
  const formation = getFormation(formationId);
  if (!formation) return;
  // Off a dungeon the party is only kept together: its walking spends nothing.
  if (formation.travel?.mode === "together") {
    await followMove(formationId, to);
    return;
  }
  if (formation.clock.paused) return;
  // While members are deployed for combat, camp moves consume no turns.
  if (formation.combat?.active) return;
  // Nor does a move beside a fight the party token is no combatant of, whose
  // rounds the clock counts; the baseline follows, so none of it is billed after.
  if (fightBeside(tokenDoc)) {
    await followMove(formationId, to);
    return;
  }
  return billMove(tokenDoc, formation, to, walked);
}

/** The billing of a move that has turns to bill; it runs inside `journey.mjs`'s entry for the move, which loads the party's tables. */
async function billMove(tokenDoc, formation, to, walked) {
  const scene = tokenDoc.parent;
  // An expedition-scale map is walked in days, not turns: nothing is billed, the
  // baseline follows the token, and the Judge is told once per arrival.
  if (isExpeditionScale(scene)) {
    formation.clock.lastPosition = { x: to.x, y: to.y };
    const tell = formation.clock.scaleWarned !== scene.id;
    if (tell) formation.clock.scaleWarned = scene.id;
    await updateFormation(formation);
    if (tell) {
      await postToJudges({
        content: `<div class="acks-formation-card"><em>${loc("chat.scaleGuard", {
          name: foundry.utils.escapeHTML(formation.name),
          miles: Math.round(sceneMilesPerCell(scene) * 100) / 100,
        })}</em></div>`,
        speaker: { alias: formation.name },
      });
    }
    return;
  }
  if (formation.clock.scaleWarned) formation.clock.scaleWarned = null;
  const last = formation.clock.lastPosition ?? { x: to.x, y: to.y };
  const dx = to.x - last.x;
  const dy = to.y - last.y;
  formation.clock.lastPosition = { x: to.x, y: to.y };
  // The measured path counts only when the drag began where the clock last left off.
  const path = walked && Math.abs(walked.origin.x - last.x) < 1 && Math.abs(walked.origin.y - last.y) < 1 ? walked.feet : null;
  // A drag that ended where it began still walked its path.
  if (!dx && !dy && !(path > 0)) return;

  // Feet through the scene's own units, not `grid.distance` raw.
  const perCell = sceneFeetPerCell(scene) || scene.grid.distance;
  const straight = (Math.hypot(dx, dy) / scene.grid.size) * perCell;
  // In a city the distance is measured along the roads under the drag; with no
  // roads, or neither end on one, it falls back to the straight line and the
  // panel says which happened.
  const measured = formation.travel?.mode === "settlement"
    ? roadDistance(scene, centreOf(tokenDoc, last), centreOf(tokenDoc, to))
    : null;
  const feet = measured?.feet ?? path ?? straight;
  if (formation.travel?.mode === "settlement" && formation.travel.settlement) {
    formation.travel.settlement.measuredAlong = Boolean(measured);
  }
  // How far one turn carries this party here (an exploration move, or a city
  // pace's blocks).
  const speed = turnDistance(formation, scene);

  if (speed <= 0) {
    await updateFormation(formation);
    notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.warn.overburdened"));
    return;
  }

  // Rounds, not whole turns: a turn's distance divides into the rounds to a turn.
  const perTurn = roundsPerTurn();
  const roundFeet = speed / perTurn;
  formation.clock.carryFeet = (formation.clock.carryFeet ?? 0) + feet;
  // A hair of tolerance: a whole step's feet divided into steps must count as that many steps.
  const rounds = Math.floor(formation.clock.carryFeet / roundFeet + 1e-9);
  formation.clock.carryFeet = Math.max(0, formation.clock.carryFeet - rounds * roundFeet);
  formation.clock.carryFeet = tenths(formation.clock.carryFeet);

  if (rounds > 0) {
    formation.clock.movedThisTurn = true;
    // A move ends the turn plan's open entries. Loaded late: the plan's
    // activities import this file. A failed cancel never stops the move being billed.
    try {
      const { cancelPlanForMove } = await import("./turn-plan-store.mjs");
      await cancelPlanForMove(formation);
    } catch (error) {
      console.error(`${MODULE_ID} | turn plan: cancelling for the move failed`, error);
    }
    await advanceRounds(formation, rounds, { reason: "movement" });
    if (rounds >= 3 * perTurn) {
      await postToJudges({
        content: `<div class="acks-formation-card"><em>${loc("chat.bigMove", { turns: Math.floor(rounds / perTurn) })}</em></div>`,
        speaker: { alias: formation.name },
      });
    }
  } else {
    await updateFormation(formation);
  }
}

/* -------------------------------------------- */
/*  Lights                                      */
/* -------------------------------------------- */

/**
 * Light a new light source carried by a member, consuming a matching
 * inventory item (torch/candle: the item itself; lantern: a flask of oil).
 *
 * @param {object} [opts]
 * @param {boolean} [opts.override] the Judge is giving them this light: supply
 *   the gear they lack and empty a hand to hold it, rather than refusing. Set
 *   from the declaring user's authority, never the executing client's.
 */
export async function addLight(formation, type, bearerId, { override = false } = {}) {
  const config = LIGHT_SOURCES[type];
  if (!config) return;
  const bearer = game.actors.get(bearerId);
  if (!bearer) return;

  // The override runs first so every check below sees the described character.
  if (override) await equipForLight(bearer, type);

  // A free hand, the required gear and one unit of fuel, asked and spent in
  // lib so a character lighting from their own sheet clears the same bar. A
  // player must free a hand first, through the equipment feature's controls.
  if (!(await prepareToLight(bearer, type, { override }))) return;

  // The burn time and the radii are imported (RR p. 265); with none the light never burns down and sheds nothing.
  const light = {
    id: foundry.utils.randomID(),
    type,
    bearerId,
    ...struckLight(type),
    lit: true,
  };
  formation.lights.push(light);
  await updateFormation(formation);
  lightChanged(bearerId, light, "lit");
  // Lighting takes a full round (RR equipment: tinderbox).
  await advanceRounds(formation, 1, { reason: "action" });
}

/** Remove a light from the record and announce `removed`. */
export async function removeLight(formation, lightId) {
  const light = formation.lights.find((l) => l.id === lightId);
  formation.lights = formation.lights.filter((l) => l.id !== lightId);
  await updateFormation(formation);
  if (light) lightChanged(light.bearerId, light, "removed");
}

/** Light or douse a light on the record; a spent light cannot be relit. */
export async function toggleLight(formation, lightId) {
  const light = formation.lights.find((l) => l.id === lightId);
  if (!light) return;
  if (!light.lit && Number.isFinite(light.remaining) && light.remaining <= 0) return;
  light.lit = !light.lit;
  await updateFormation(formation);
  lightChanged(light.bearerId, light, light.lit ? "lit" : "doused");
}

/**
 * Close/open a lantern's shutter (RR equipment: "Lanterns can be closed to
 * conceal the light"): sheds no light but keeps burning oil.
 */
export async function toggleShield(formation, lightId) {
  const light = formation.lights.find((l) => l.id === lightId);
  if (!light || !LIGHT_SOURCES[light.type]?.shieldable) return;
  light.shielded = !light.shielded;
  await updateFormation(formation);
  lightChanged(light.bearerId, light, light.shielded ? "shuttered" : "opened");
}

/**
 * Announce a light-state change so companion modules can react (the equipment
 * feature recomputes hands — a held light occupies one). Namespaced per the family rule.
 */
function lightChanged(bearerId, light, state) {
  Hooks.callAll("acksExtras.lightChanged", game.actors.get(bearerId) ?? null, { bearerId, light, state });
}

/* -------------------------------------------- */
/*  Tracked spells                              */
/* -------------------------------------------- */

/**
 * Parse a spell duration string into turns. Handles flat ("6 turns") and
 * per-level ("1 turn/level", "2 turns per caster level") durations, the
 * latter multiplied by the caster's class level from their sheet.
 */
export function parseSpellTurns(duration, casterLevel = 1) {
  const perLevel = /(\d+)\s*turns?\s*(?:\/|per)\s*(?:caster\s*)?level/i.exec(duration ?? "");
  if (perLevel) return Number(perLevel[1]) * Math.max(1, Number(casterLevel) || 1);
  const flat = /(\d+)\s*turn/i.exec(duration ?? "");
  return flat ? Number(flat[1]) : null;
}

/** Where a tracked spell's count came from, the values its record's `source` holds. */
export const SPELL_SOURCES = Object.freeze({ spell: "spell", hand: "hand", judge: "judge" });

/**
 * Track an ongoing spell: counts down 1 per dungeon turn, announced at 1 and 0.
 * The record keeps `source`: `spell` when the count is the spell's own duration,
 * `hand` for any other count a seat entered (the default).
 */
export async function addSpell(formation, { name, casterId, turns, source }) {
  if (!name || !(turns > 0)) return;
  formation.spells ??= [];
  formation.spells.push({
    id: foundry.utils.randomID(),
    name,
    casterId: casterId ?? null,
    remaining: Math.floor(turns),
    source: source === SPELL_SOURCES.spell ? SPELL_SOURCES.spell : SPELL_SOURCES.hand,
  });
  await updateFormation(formation);
}

/** Stop tracking a spell. */
export async function removeSpell(formation, spellId) {
  formation.spells = (formation.spells ?? []).filter((s) => s.id !== spellId);
  await updateFormation(formation);
}

/**
 * Change a tracked spell's remaining turns by `delta`, never below 1. The count
 * is then no longer the spell's own: the record's `source` becomes `judge` for
 * the Judge's adjustment, `hand` for an owner's.
 */
export async function adjustSpell(formation, spellId, delta, { judge = false } = {}) {
  const spell = (formation.spells ?? []).find((s) => s.id === spellId);
  if (!spell) return;
  const next = Math.max(1, spell.remaining + delta);
  if (next === spell.remaining) return;
  spell.remaining = next;
  spell.source = judge ? SPELL_SOURCES.judge : SPELL_SOURCES.hand;
  await updateFormation(formation);
}

/* -------------------------------------------- */
/*  Party saving throws                         */
/* -------------------------------------------- */

/**
 * The members a party save rolls for, each with its actor: a stored target, up, and one `only` takes.
 * @param {unknown} formation
 * @param {string} save
 * @param {((actor: import("./party-record.mjs").MemberActor) => boolean)|null} only
 * @returns {import("./party-record.mjs").Body[]}
 */
function partySavers(formation, save, only) {
  return bodiesOf(formation).filter(({ member, actor }) => saveSpec(actor, save, { magical: false, conditions: false }).baseTarget !== null && (!only || only(actor)) && !isDown(actor, member));
}

/**
 * The override board of a party save, a row for each saver, on the seat that pressed.
 * @param {unknown} formation
 * @param {string} save
 * @param {{magical?: boolean, only?: ((actor: import("./party-record.mjs").MemberActor) => boolean)|null, event?: unknown}} [opts]
 * @returns {Promise<import("../lib/throw-dialog.mjs").ThrowEdits|null>} `rollPartySave`'s `edits`; null when the board was closed or saved
 */
export async function askPartySave(formation, save, { magical = true, only = null, event = null } = {}) {
  const rows = partySavers(formation, save, only).map(({ member, actor }) => saveRow(member.actorId, actor.name, actor, save, { magical, conditions: false }));
  return askThrows({ title: loc("chat.saveTitle", { save: game.i18n.localize(`ACKS.saves.${save}.long`) }), rows: rows.filter(Boolean), event });
}

/**
 * A save called on the party: every member rolls it automatically against
 * their own sheet's target, posted as one public summary card. The `magical`
 * toggle applies the sheet's "Bonus vs Magic" (`save.mod`) and the WIS
 * modifier — both apply only against magical effects (ACKS II RR).
 *
 * `only` is a predicate over a member's actor: one it refuses does not roll,
 * so a seat rolls just for the characters it owns. `edits` are the figures
 * changed before the roll, by member (`askPartySave`).
 * @param {unknown} formation
 * @param {string} save
 * @param {{magical?: boolean, only?: ((actor: import("./party-record.mjs").MemberActor) => boolean)|null, edits?: import("../lib/throw-dialog.mjs").ThrowEdits}} [opts]
 */
export async function rollPartySave(formation, save, { magical = true, only = null, edits = {} } = {}) {
  const label = game.i18n.localize(`ACKS.saves.${save}.long`);
  const rows = [];
  const rolls = [];
  for (const { member, actor } of partySavers(formation, save, only)) {
    // The party's save reads the stored target and the roll bonuses only; the conditions are not applied here.
    const made = await editedSave(actor, save, { magical, conditions: false }, edits[member.actorId] ?? null);
    if (!made.roll) continue;
    rolls.push(made.roll);
    rows.push({ name: actor.name, total: made.total, target: made.target, detail: made.source, trace: traceLine(made.roll), success: made.success, decided: naturalDecidedLine(made), changed: made.changed });
  }
  if (!rows.length) return;

  // The shared multi-roller card (lib/roll-card.mjs).
  const html = renderRollCard({
    title: loc("chat.saveTitle", { save: label }),
    subtitle: formation.name,
    note: game.i18n.localize(magical ? "ACKS-FORMATION.chat.saveMagical" : "ACKS-FORMATION.chat.saveMundane"),
    sections: [
      {
        rows: rows.map((row) => ({
          name: row.name,
          detail: row.detail,
          total: row.total,
          target: row.target,
          trace: row.trace,
          decided: row.decided,
          changed: row.changed,
          outcome: game.i18n.localize(`ACKS-FORMATION.rolls.${row.success ? "success" : "failure"}`),
          emphasis: row.success ? "success" : "failure",
        })),
      },
    ],
  });
  await postInChatMode({ content: html, rolls, speaker: { alias: formation.name } });
}

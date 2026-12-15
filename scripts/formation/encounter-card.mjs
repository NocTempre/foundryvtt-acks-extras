/* global game, foundry, fromUuid, Hooks */
/**
 * The encounter throw on the table: runs the chain for a journeying
 * formation, resolves a drawn creature against the world and the imported
 * library, and posts ONE Judge-whispered card showing every step's roll —
 * the door-helper idiom, a decomposed throw shown before anything is acted
 * on. The feed keeps two entries of it (`sightings.mjs`): one public line the same for a throw that met nothing and one whose creature was not seen, and a Judge-only
 * entry that links this card. Detection states are GUIDANCE for core's own Surprise Matrix, which
 * opens at combat start and owns the matrix, the rolls and the evade
 * permission; reactions belong to the influence feature. This module only
 * asks the questions the chain answers.
 *
 * Triggers: the panel's own button always; walking a travel cadence unit
 * (the imported table's hex, in miles) and ending the day only under the world
 * setting — the cadence half reads the imported `encounterFrequency` table
 * (hunt and search slots throw per slot; a camp day throws its resting cells,
 * a night cell counted in nights gating the throw by its period on a die the
 * card declares).
 *
 * The encounter zones under the party's true position (`journeyZones`) shape
 * every throw here: a zone's target replaces the territory throw, a zone's
 * table is drawn onto the same card in place of the creature step, and a
 * zone's cadence decides which of the triggers above throw at all.
 */
import { isMonsterChassis } from "../lib/actor-read.mjs";
import { MODULE_ID, TEMPLATE_TYPE } from "../lib/constants.mjs";
import * as services from "../lib/services.mjs";
import { bindCardButton } from "../lib/card-buttons.mjs";
import { makeLoc, fractionLabel, numOrNull, elementOf } from "../lib/util.mjs";
import { signed } from "../lib/frame-model.mjs";
import { htmlText } from "../lib/secrets.mjs";
import { creatureFamily, creatureResolver, linkCreatureNames, resolveCreature } from "./creature-link.mjs";
import { TRAVEL_DOC } from "../vehicles/vehicle-speed.mjs";
import { uniform } from "../lib/dice-random.mjs";
import { citeOf, optTable } from "../lib/tables.mjs";
import { DELVE_ENCOUNTER_DOC, importedEncounterCadence } from "./constants.mjs";
import { travelOf, trueTravelOf, storedTravelOf, DAY_KINDS } from "./travel.mjs";
import {
  ENCOUNTER_OUTCOMES,
  ENCOUNTER_TERRAINS,
  detection,
  die,
  evasionModifiers,
  evasionTarget,
  flattenTerrainDraw,
  headEquivalents,
  runEncounter,
  visibilityMax,
} from "./encounters.mjs";
import { encounterTerrainOf } from "./encounter-terrains.mjs";
import { formationSets, refuseQuiet } from "./rules.mjs";
import { SECONDS_PER_HOUR, turnSeconds as importedTurnSeconds } from "../lib/time-unit.mjs";
import { cadenceOf } from "./march.mjs";
import { conditionsOf } from "./weather.mjs";
import { weatherEffects, throwPenalty } from "./weather-effects.mjs";
import { markTerrainEncounter } from "./poi.mjs";
import { isHexScene } from "../battlemap/terrain-paint.mjs";
import { sceneMilesPerCell } from "../lib/distance-units.mjs";
import { clockReading } from "../lib/world-time.mjs";
import { getMemberActor, getPartyScene, patchFormation } from "./formation-model.mjs";
import { mountOf } from "../lib/mount.mjs";
import { drawQuietly, postToJudges } from "../lib/roll-audience.mjs";
import { journeyZones } from "./encounter-zone.mjs";
import { addSighting } from "./sightings.mjs";

const loc = makeLoc("ACKS-FORMATION");

/** World setting: hex entries and End Day roll their owed throws. */
export const SETTING_TRAVEL_ENCOUNTERS = "travelEncounters";

/** Whether the world setting has the journey throw its owed encounters. */
export const encountersOn = () => {
  try {
    return !!game.settings.get(MODULE_ID, SETTING_TRAVEL_ENCOUNTERS);
  } catch {
    return false;
  }
};

/** `resolveCreature` (`creature-link.mjs`), exported here for the card's callers and the API. */
export { resolveCreature };

/** Deepest indent class a nested line takes. */
const MAX_DEPTH = 3;

/** The localized word for a terrain kind's list: the label its territory outcome carries. */
const kindLabel = (kind) => {
  const outcome = Object.values(ENCOUNTER_OUTCOMES).find((o) => o.terrainKind === kind);
  return outcome ? game.i18n.localize(outcome.label) : "";
};

/**
 * A drawn creature's face on the card: `{actor, link, note}`. `actor` is the
 * row its label resolves to, through the notes of the terrain table it was drawn
 * from (`creatureResolver`); `link` is the `@UUID` link text, or for a label
 * that rolls a die for its type, the label with each kind of the family as a
 * link the Judge picks among. `note` says in the module's words that nothing
 * answers the label, and is null otherwise.
 */
function creatureFace(creature) {
  const table = creature.table ?? null;
  const actor = creatureResolver({ table })(creature.name);
  if (actor) return { actor, link: `@UUID[${actor.uuid}]{${creature.name}}`, note: null };
  const family = creatureFamily(creature.name, { table });
  if (family.length) return { actor: null, link: `${creature.name}: ${family.map((r) => `@UUID[${r.uuid}]{${r.name}}`).join(" / ")}`, note: null };
  return { actor: null, link: null, note: loc("travel.enc.creatureNoRow") };
}

/**
 * A terrain draw as flat card lines, in resolution order:
 * `{ depth, text, roll, die, name, link, kind }`. `depth` is the nesting
 * depth capped for the CSS class; `trap` is the equivalent trap a hazard row
 * names, or null; `kind` is the line's type (roll,
 * discarded, rerolled, follow, lookup, either, creature, exhausted). A node
 * gives its own line, then its sub-table rolls, lookups, share-split and
 * creature one level in; a creature name resolves through
 * `resolveCreature` for a link. A missing table gives no line (the card
 * names it once). Takes an old-shaped draw as a single node.
 */
export function terrainDrawLines(draw) {
  const lines = [];
  const at = (depth, line) => lines.push({ roll: null, die: null, name: null, link: null, trap: null, ...line, depth: Math.min(depth, MAX_DEPTH) });
  for (const { depth, node } of flattenTerrainDraw(draw)) {
    if (node.exhausted) {
      at(depth, { text: loc("travel.enc.draw.exhausted"), kind: "exhausted" });
      continue;
    }
    if (!node.ok) continue;
    const lead = node.setAside ?? node.via;
    const label = kindLabel(node.kind);
    at(depth, {
      text: lead ? [loc(`travel.enc.draw.${lead}`), label].filter(Boolean).join(": ") : label,
      roll: node.roll,
      die: 12,
      name: node.name,
      kind: node.setAside ?? "roll",
    });
    if (node.setAside) continue;
    for (const f of (node.follow ?? []).filter((x) => x.ok)) {
      at(depth + 1, {
        text: loc(`travel.enc.sub.${f.table}`), roll: f.roll, die: f.die, name: f.name, kind: "follow", trap: f.trap ?? null,
      });
    }
    for (const l of (node.lookups ?? []).filter((x) => x.ok)) {
      const value = typeof l.value === "number" && l.value > 0 ? `+${l.value}` : String(l.value);
      at(depth + 1, { text: loc(`travel.enc.lookup.${l.kind}`), name: value, kind: "lookup" });
    }
    if (node.either) {
      at(depth + 1, {
        text: `${loc("travel.enc.draw.either")} ≤${node.either.share}`,
        roll: node.either.roll,
        die: 100,
        name: kindLabel(node.either.kind),
        kind: "either",
      });
    }
    if (node.creature?.name) {
      const face = creatureFace(node.creature);
      at(depth + 1, {
        text: `${loc("travel.enc.draw.monster")}: ${loc(`travel.enc.rarity.${node.creature.rarity}`)}`,
        roll: node.creature.roll,
        die: 100,
        name: node.creature.name,
        link: face.link,
        note: face.note,
        kind: "creature",
      });
    }
  }
  return lines;
}

/** The party's head count for visibility and evasion: men, mounted double. */
function partyHeads(formation) {
  let men = 0;
  let mounted = 0;
  for (const member of formation.members ?? []) {
    if (member?.blank || !member?.actorId) continue;
    const actor = getMemberActor(member);
    if (!actor) continue;
    men += 1;
    if (mountOf(actor)) {
      men -= 1;
      mounted += 1;
    }
  }
  return { men, mounted };
}

/**
 * Run one throw for a journeying formation and post its card. `night` keys
 * the settled-country column shift (a rest through the dark) and reads each
 * zone's target after dark where it states one, the activity is
 * the cadence line the card cites, and `hex` (`{label}`) names the hex the
 * throw was made in. The country is the party's true position's
 * (`trueTravelOf`), and so are the zones that supply the throw's target and
 * table (`journeyZones`); a creature step the chain hands to the zone's table
 * is drawn here, quietly, and shown on the same card.
 *
 * `nights` is the length, in nights, of the period a rest throw stands for
 * (the imported cadence cell's), so the card can say which night it falls on;
 * `rng` is a [0, 1) source for every die the throw rolls; `day` is the day the
 * feed files the throw under where that is not the open one (the day End day
 * closed). Resolves the chain,
 * with the card's ChatMessage as `chain.message`.
 */
export const postEncounterThrow = formationSets.encounters.command(async function postEncounterThrow(formation, { activity = "travel", night = false, hex = null, nights = 0, rng = uniform, day = null } = {}) {
  const t = trueTravelOf(formation);
  const terrain = encounterTerrainOf(t);
  const zones = journeyZones(formation, { night });
  const chain = runEncounter({
    territory: t.territory,
    road: t.road !== "none",
    night,
    terrain,
    restingOrKnownRoute: t.day?.kind === "camp" || activity === "rest",
    zone: { target: zones.fields.encounterTarget, table: !!zones.fields.tableUuid, die: importedEncounterCadence().die },
    rng,
  });
  const zoneDraw = chain.zoneDraw ? await drawZoneTable(zones) : null;
  chain.message = await postEncounterCard(formation, chain, { terrain, activity, night, hex, travel: t, zones, zoneDraw, nights, rng, day });
  return chain;
}, { refuse: refuseQuiet });

/**
 * Where in its period an encounter falls, as card lines `{key, n, of?}` for
 * `travel.enc.when.<key>`. Every die has one face per unit of the span it
 * places the encounter in, counted from the calendar or an imported figure:
 * the mile of a per-hex throw (`mileHex`, the cadence unit in miles), the turn
 * of a per-hour throw (`secondsPerHour` over `turnSeconds`, the turn's length in
 * `lib/time-unit.mjs`), the hour of the
 * day or night of a rest period (the bounds of `clock`, a `clockReading`) and,
 * for a rest period of `nights` nights, the night. A per-attempt throw, and a
 * span nothing states, answers no line.
 * @param {object} o
 * @param {string} o.activity  the cadence line the throw cites
 * @param {boolean} [o.night]  a rest through the dark rather than the light
 * @param {number|null} [o.mileHex]
 * @param {number|null} [o.secondsPerHour]
 * @param {number} [o.turnSeconds]
 * @param {object|null} [o.clock]
 * @param {number} [o.nights]
 * @param {() => number} [o.rng]
 * @returns {Array<{key: string, n: number, of?: number}>}
 */
export function encounterWhen({
  activity, night = false, mileHex = null, secondsPerHour = null, turnSeconds = importedTurnSeconds(),
  clock = null, nights = 0, rng = uniform,
} = {}) {
  if (activity === "travel") {
    const miles = numOrNull(mileHex);
    return miles > 0 ? [{ key: "mile", n: die(Math.max(1, Math.round(miles)), rng) }] : [];
  }
  if (activity === "search") {
    const perHour = numOrNull(secondsPerHour) > 0 ? Number(secondsPerHour) : SECONDS_PER_HOUR;
    const turns = Math.floor(perHour / turnSeconds);
    return turns >= 1 ? [{ key: "turn", n: die(turns, rng) }] : [];
  }
  if (activity !== "rest") return [];

  const lines = [];
  const period = Math.floor(Number(nights) || 0);
  if (period > 1) lines.push({ key: "night", n: die(period, rng), of: period });
  const perDay = numOrNull(clock?.hoursPerDay);
  const dawn = numOrNull(clock?.dawn);
  const dusk = numOrNull(clock?.dusk);
  if (perDay > 0 && dawn != null && dusk != null && dawn !== dusk) {
    const from = night ? dusk : dawn;
    const to = night ? dawn : dusk;
    const span = Math.floor((((to - from) % perDay) + perDay) % perDay);
    if (span >= 1) lines.push({ key: night ? "hourDusk" : "hourDawn", n: die(span, rng) });
  }
  return lines;
}

/** The zone throw's line on the card: dice, roll, target, and a tooltip each saying where it came from. */
function zoneThrowView(zone, zones) {
  const made = zone.ok === true;
  const cite = made ? citeOf(DELVE_ENCOUNTER_DOC, "die") : null;
  const region = zones?.sources?.encounterTarget?.region?.name ?? "";
  return {
    die: made ? zone.die : null,
    roll: made ? zone.roll : null,
    target: zone.target,
    dieTip: !made ? loc("travel.enc.zoneDieCite") : cite ? loc("chat.cadenceFrom.import", { cite }) : loc("chat.cadenceFrom.override"),
    targetTip: region ? loc("chat.cadenceFrom.zone", { name: region }) : "",
  };
}

/**
 * The composed zone table drawn without a post of its own: `{table, total,
 * rows}`, each row `{text, link}` (a link where the row is a document or names a
 * creature, `linkCreatureNames`), or `{missing: true, zone}` naming the
 * region whose table no longer resolves.
 */
async function drawZoneTable(zones) {
  const zone = zones.sources.tableUuid?.region?.name ?? "";
  let table = null;
  try {
    table = (await fromUuid(zones.fields.tableUuid)) ?? null;
  } catch (err) {
    console.warn(`${MODULE_ID} | encounter zone table ${zones.fields.tableUuid} could not be read`, err);
  }
  if (typeof table?.draw !== "function") return { missing: true, zone };
  const drawn = await drawQuietly(table);
  const rows = (drawn?.results ?? []).map((r) => {
    const named = String(r.name ?? "").trim() || htmlText(r.description);
    const text = named || loc("travel.enc.zoneRowBlank");
    // A row that names a creature the world or library holds links it inside the printed sentence.
    const link = r.documentUuid ? `@UUID[${r.documentUuid}]{${text}}` : (named ? linkCreatureNames(text) : null);
    return { text, link };
  });
  return { table: table.name ?? "", total: drawn?.roll?.total ?? null, rows };
}

/**
 * The chain as one whispered card. `zones` is `journeyZones`'s answer, named
 * on a line of its own; `zoneDraw` is what the zone's table drew, or names the
 * zone whose table is gone.
 *
 * An encounter (a throw that is not "no encounter") also says where in its
 * period it falls (`encounterWhen`; `nights` and `rng` as `postEncounterThrow`
 * takes them), and a terrain encounter on a scene is left on the Judge's map as
 * a persistent marker. The sky's effects the Judge needs at the encounter ride
 * the card as chips, and its visibility limits the distance the party is seen from.
 * With a terrain and a thrown distance the card also says who saw whom
 * (`detection`, fed the very distance printed). The message carries the card's
 * facts in `flags[MODULE_ID].encounter`.
 *
 * A throw that answered (`missingThrow` false) writes the feed's public entry,
 * identical whatever it met, and a throw with a result also writes the Judge-only
 * entry that links the card (`sightings.mjs`). The entries carry no hex of this
 * function's: the feed reads the believed one itself.
 * @returns the created ChatMessage
 */
export const postEncounterCard = formationSets.encounters.command(async function postEncounterCard(formation, chain, {
  terrain, activity, night, hex = null, travel, zones = null, zoneDraw = null, nights = 0, rng = uniform, day = null,
} = {}) {
  const outcomeKey = chain.outcome ?? chain.territory?.outcome ?? "none";
  const creature = chain.creature?.ok ? chain.creature : null;
  const face = creature ? creatureFace(creature) : null;
  const actor = face?.actor ?? null;
  const t = travel ?? travelOf(formation);

  const heads = partyHeads(formation);
  const size = headEquivalents(heads);
  const evasion = terrain ? evasionTarget({ terrain, partySize: size }) : { ok: false };
  const mods = terrain ? evasionModifiers({ terrain }) : { parts: [] };
  const fx = weatherEffects(conditionsOf(t.weather), { terrain: t.ground });
  const visible = visibilityMax({ light: "daylight", heads: size, weather: fx.visibility });
  // Who saw whom, from the distance this very card prints. Light stays daylight
  // after dark; the night figures need a moon the module cannot read.
  const sight = terrain && chain.distance?.ok
    ? detection({ partyTerrain: terrain, partyHeads: size, light: "daylight", weather: fx.visibility, partyRoll: chain.distance, rng })
    : null;
  const isNone = outcomeKey === "none";
  // A throw the registry could not answer leaves the card at its first lines.
  const missingThrow = !!((chain.territory && !chain.territory.ok) || (chain.zone && !chain.zone.ok));

  const effects = [];
  for (const kind of ["missile", "listening"]) {
    const value = throwPenalty(fx, kind);
    if (value) effects.push({ label: loc(`travel.enc.effects.${kind}`), value: signed(value) });
  }
  if (fx.dust) {
    effects.push({
      label: loc("travel.enc.effects.dust"),
      value: fx.dust.speed == null ? "" : `×${fractionLabel(fx.dust.speed)}`,
    });
  }

  let when = [];
  let whenLines = [];
  if (!isNone) {
    const scene = getPartyScene(formation);
    const cadence = cadenceOf({
      isHex: scene ? isHexScene(scene) : false,
      milesPerCell: scene ? sceneMilesPerCell(scene) : 0,
      mileHex: cadenceMilesFor(t.territory),
    });
    const clock = clockReading();
    whenLines = encounterWhen({
      activity, night, mileHex: cadence.miles, secondsPerHour: clock?.secondsPerHour ?? null, clock, nights, rng,
    });
    when = whenLines.map((line) => loc(`travel.enc.when.${line.key}`, { n: line.n, of: line.of }));
  }

  // A terrain encounter is a place on the map, so it stays there for the Judge.
  const terrainKind = ENCOUNTER_OUTCOMES[outcomeKey]?.terrainKind;
  let marked = false;
  if (terrainKind && !isNone && game.user?.isGM) {
    const note = await markTerrainEncounter(formation, {
      outcome: outcomeKey,
      name: chain.terrainEncounter?.ok ? chain.terrainEncounter.name : "",
      table: terrainKind,
    });
    marked = !!note;
  }

  const view = {
    activity: loc(`travel.enc.activity.${activity}`),
    hexLabel: hex?.label || null,
    night,
    terrain: terrain ? game.i18n.localize(ENCOUNTER_TERRAINS[terrain].label) : null,
    noTerrain: !terrain,
    rolls: (chain.territory?.rolls ?? []).map((r) => ({
      column: loc(`travel.enc.column.${r.column}`),
      roll: r.roll,
      outcome: game.i18n.localize(ENCOUNTER_OUTCOMES[r.outcome]?.label ?? ENCOUNTER_OUTCOMES.none.label),
    })),
    missingThrow,
    outcome: game.i18n.localize(ENCOUNTER_OUTCOMES[outcomeKey]?.label ?? ENCOUNTER_OUTCOMES.none.label),
    isNone,
    downgraded: chain.downgraded ? game.i18n.localize(ENCOUNTER_OUTCOMES[chain.downgraded]?.label ?? "") : null,
    rarity: chain.rarity?.ok ? { roll: chain.rarity.roll, label: loc(`travel.enc.rarity.${chain.rarity.rarity}`) } : null,
    creature: creature
      ? { roll: creature.roll, name: creature.name, link: face.link, note: face.note }
      : null,
    terrainLines: terrainDrawLines(chain.terrainEncounter),
    noRow: [chain.distance].some((step) => step && !step.ok && step.noRow),
    distance: chain.distance?.ok
      ? { feet: chain.distance.feet, dice: chain.distance.dice, mult: chain.distance.mult }
      : null,
    visible,
    sight: !!sight?.ok,
    start: sight?.ok ? sight.feet : null,
    startCapped: !!sight?.ok && chain.distance?.ok && sight.feet !== chain.distance.feet,
    partySees: sight?.ok ? sight.partySees : null,
    monstersSee: sight?.ok ? sight.monstersSee : null,
    partySize: size,
    evasion: evasion.ok ? evasion.target : null,
    evasionMods: (mods.parts ?? []).map((p) => ({ label: loc(`travel.enc.mod.${p.key}`), value: p.value > 0 ? `+${p.value}` : `${p.value}` })),
    zone: (zones?.regions ?? []).map((r) => r?.name).filter(Boolean).join(", ") || null,
    zoneThrow: chain.zone ? zoneThrowView(chain.zone, zones) : null,
    zoneDraw: zoneDraw && !zoneDraw.missing ? zoneDraw : null,
    zoneMissing: zoneDraw?.missing ? zoneDraw.zone || "?" : null,
    effects,
    when,
    marked,
    // The creature's uuid, where it is one the Group generator stands up (a monster, an animal or a template).
    standUp: actor && (isMonsterChassis(actor) || actor.type === TEMPLATE_TYPE) ? actor.uuid : "",
  };

  const content = await foundry.applications.handlebars.renderTemplate(
    `modules/${MODULE_ID}/templates/formation/encounter-card.hbs`,
    view,
  );
  // What the card prints also rides the message as data, so anything reading
  // the chat log later does not parse the HTML to learn who saw whom.
  const message = await postToJudges({
    speaker: { alias: loc("travel.enc.speaker") },
    content,
    flags: {
      [MODULE_ID]: {
        encounter: {
          formationId: formation.id,
          hex: hex?.label ?? null,
          activity,
          night: !!night,
          terrain: terrain || null,
          outcome: missingThrow ? null : outcomeKey,
          creature: creature?.name ?? null,
          distance: chain.distance?.ok ? chain.distance.feet : null,
          start: view.start,
          partySees: view.partySees,
          monstersSee: view.monstersSee,
          light: "daylight",
          evasion: view.evasion,
          when: whenLines,
        },
      },
    },
  });
  if (!missingThrow) {
    const seen = await addSighting(formation, { kind: "encounter", summary: "encounter", data: { night: !!night }, day });
    if (!isNone) {
      await addSighting(formation, {
        kind: "encounter",
        summary: "encounterJudge",
        secret: true,
        messageId: message?.id ?? null,
        day,
        data: {
          result: outcomeKey,
          outcomeLabel: ENCOUNTER_OUTCOMES[outcomeKey]?.label ?? null,
          creature: creature?.name ?? null,
          distance: chain.distance?.ok ? chain.distance.feet : null,
          start: view.start,
          partySees: view.partySees,
          night: !!night,
          publicId: seen?.id ?? null,
          resolved: null,
        },
      });
    }
  }
  return message;
}, { refuse: refuseQuiet });

/**
 * Bind the card's Stand up… on render, per viewer: the button is kept for a seat that may create actors,
 * where the Group generator is registered, and taken off the card for any other. A throw is made on
 * the wilderness line, so the window opens on it; the state is the window's own default, since the
 * card records none. Called once.
 */
export function installEncounterCardActions() {
  Hooks.on("renderChatMessageHTML", (_message, html) => {
    const root = elementOf(html);
    if (!root) return;
    for (const button of root.querySelectorAll(".acks-extras-encounter-card-standup")) {
      const open = services.get("group-generator")?.open;
      if (!game.user?.can?.("ACTOR_CREATE") || !open) {
        button.closest("p")?.remove();
        continue;
      }
      bindCardButton(button, () => open({ source: button.dataset.creature, context: button.dataset.context }), { busy: false, failed: "the Group generator did not open" });
    }
  });
}

/**
 * The imported travelling cadence for a territory, in miles — the distance one
 * encounter-frequency hex spans — or null when the table is not imported or
 * the cell is not a per-hex one.
 */
export function cadenceMilesFor(territory) {
  const cell = optTable(TRAVEL_DOC, "encounterFrequency")?.traveling?.[territory];
  const miles = Number(cell?.mileHex);
  return cell?.kind === "perHex" && miles > 0 ? miles : null;
}

/**
 * A cadence unit was walked on a journey, or a zone entered: throw, when the
 * setting says to. `night` keys the column shift; `hex` names the hex on the
 * card; `activity` is the cadence line it cites.
 */
export async function maybeHexThrow(formation, { night = false, hex = null, activity = "travel" } = {}) {
  if (!formation || !encountersOn()) return null;
  const t = travelOf(formation);
  if (t.mode !== "journey") return null;
  return postEncounterThrow(formation, { activity, night, hex });
}

/**
 * End Day's owed throws, from the imported frequency table and the finished
 * day's own slots: one per hunt or search hour, and the camp's resting
 * cells — a cell counted in nights gates its throw on a die of that many
 * sides (the book randomizes timing within a period; the card says which
 * die gated it). Hex throws already fired as the hexes were entered.
 *
 * Inside zones whose composed cadence is `periods`, a stated `dayThrows`
 * replaces the day's cells — the hunt and search slots and the resting day —
 * with that many throws, as travel on a day that travelled and as rest
 * otherwise; a stated `nightThrows` replaces the resting night with that many
 * night throws. A count of 0 leaves its half to the imported cells.
 *
 * Managing traps is its own cell, per attempt: the day owes one throw per
 * `per` traps declared (`entry.traps`, else the board's) plus the carry of
 * earlier days, and the remainder is written back to `travel.trapsCarry`. A
 * stated "none" owes nothing and clears the carry. `rng` is the source the
 * throws' dice use. The cells are the territory's at the party's true
 * position (`trueTravelOf`). Each throw is filed in the feed under the day End
 * day closed (`entry.day`).
 */
export async function rollDayEncounters(formation, entry, opts = {}) {
  if (!formation || !encountersOn()) return;
  if (trueTravelOf(formation).mode !== "journey") return;
  return rollDayWithTables(formation, entry, opts);
}

/** The day's owed throws with the encounter chain's tables in hand: entered only for a party that journeyed with throws on, so a day that owes none loads none. */
const rollDayWithTables = formationSets.encounters.command(async function rollDayWithTables(formation, entry, { rng = uniform } = {}) {
  const t = trueTravelOf(formation);
  // These throws belong to the day that closed, which the record has already left.
  const closedDay = Number.isFinite(Number(entry?.day)) ? Number(entry.day) : null;
  const zone = journeyZones(formation).fields;
  const periods = zone.journeyCadence === "periods";
  const dayThrows = periods ? zone.dayThrows : 0;
  const nightThrows = periods ? zone.nightThrows : 0;
  const travelled = DAY_KINDS[entry?.dayKind]?.travels !== false;

  const freq = optTable(TRAVEL_DOC, "encounterFrequency");
  const cell = (activity) => freq?.[activity]?.[t.territory];

  if (dayThrows) {
    for (let n = 0; n < dayThrows; n++) await postEncounterThrow(formation, { activity: travelled ? "travel" : "rest", rng, day: closedDay });
  } else if (freq) {
    for (const slot of entry?.activities ?? []) {
      if (slot === "hunt" && cell("hunting")) await postEncounterThrow(formation, { activity: "hunt", rng, day: closedDay });
      if (slot === "search" && cell("searching")) await postEncounterThrow(formation, { activity: "search", rng, day: closedDay });
    }
    if (!travelled) {
      const day = cell("restingDay");
      if (day?.kind === "perPeriod") await postEncounterThrow(formation, { activity: "rest", rng, day: closedDay });
    }
  }

  if (freq) {
    const traps = cell("managingTraps");
    if (traps === null || traps?.kind === "perAttempt") {
      const declared = Math.max(0, Math.floor(numOrNull(entry?.traps) ?? t.day.traps));
      const per = Math.max(1, Math.floor(Number(traps?.per) || 1));
      const owed = traps ? Math.floor((declared + t.trapsCarry) / per) : 0;
      const carry = traps ? declared + t.trapsCarry - owed * per : 0;
      for (let n = 0; n < owed; n++) await postEncounterThrow(formation, { activity: "traps", rng, day: closedDay });
      if (carry !== t.trapsCarry) {
        await patchFormation(formation.id, (record) => {
          record.travel = { ...storedTravelOf(record), trapsCarry: carry };
        });
      }
    }
  }

  if (nightThrows) {
    for (let n = 0; n < nightThrows; n++) await postEncounterThrow(formation, { activity: "rest", night: true, rng, day: closedDay });
  } else if (freq) {
    const nightCell = cell("restingNight");
    if (nightCell?.kind === "perPeriod") {
      const nights = Number(nightCell.nights) || 0;
      const due = nights <= 1 || Math.floor(rng() * nights) === 0;
      if (due) await postEncounterThrow(formation, { activity: "rest", night: true, nights, rng, day: closedDay });
    }
  }
}, { refuse: refuseQuiet });

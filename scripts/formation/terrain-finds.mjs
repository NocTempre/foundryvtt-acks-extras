// @ts-check
/* global foundry, game, Hooks, Roll, CONST */
/**
 * What a terrain result does to the party's stores and its pace, pressed on the
 * line of the Judge's encounter card that drew it: found food (JJ p. 63), a
 * fountain (JJ p. 63), a safe haven, a shortcut, useful herbs and a vista (JJ
 * p. 64), a challenge and enshrouding terrain (JJ p. 65), a hazard, rough going,
 * a plague and spoiled stores (JJ p. 66). A click applies it with the figures as they stand; a right click
 * opens them on a board first. A line is applied once, which its message keeps.
 *
 * What a find does to its hex is a Region over that hex carrying the encounter
 * zone's own fields for pace, sight and rest, so the Judge edits or deletes it on the map.
 */
import { MODULE_ID } from "../lib/constants.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { inGoodsTurn } from "../lib/goods-turn.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { postToJudges } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { quantityOf } from "../lib/storage-logic.mjs";
import { optTable } from "../lib/tables.mjs";
import { askBoard, asksBoard, keepEntry, savedEntry } from "../lib/throw-dialog.mjs";
import { elementOf, escape as esc, fractionLabel, makeLoc, numOrNull } from "../lib/util.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { hexKeyOf, isHexScene, withCellsAdded } from "../battlemap/terrain-paint.mjs";
import { TRAVEL_DOC, travelMultiplier } from "../vehicles/vehicle-speed.mjs";
import { countryShift, exposeParty } from "./disease.mjs";
import { ENCOUNTER_ZONE_TYPE, journeyTravel } from "./encounter-zone.mjs";
import { ENCOUNTERS_DOC, flattenTerrainDraw, foldName } from "./encounters.mjs";
import { findGearSource } from "../equipment/grant.mjs";
import { deposit, forageThrowers } from "./forage-run.mjs";
import { getFormation, getMemberActor, getPartyActor, patchFormation, realMembers } from "./formation-model.mjs";
import { isParty } from "./party-record.mjs";
import { refillVessels } from "./provision-day.mjs";
import { spendFood } from "./provision-spend.mjs";
import { daysCarried } from "./provisions.mjs";
import { formationSets, refuseCard } from "./rules.mjs";
import { trueTravelOf } from "./travel-state.mjs";
import { truePartyPoint } from "./zones.mjs";

/**
 * @typedef {{id: string, name: string}} Party
 * @typedef {{id: string, name: string}} Pack A member's actor, whose pack a find goes into or comes out of.
 * @typedef {Record<string, string | number | boolean | null>} Figures A find's figures by field, null for one nothing states.
 * @typedef {{key: string, input: "dice" | "number" | "text" | "carrier" | "tick", kept?: boolean, optional?: boolean, label?: string}} Field `kept` is one Save changes keeps for the party; `optional` one that may stand blank.
 * @typedef {import("../lib/roll-card.mjs").RollCardRow} Row
 * @typedef {{rolls?: boolean, icon: string, fields: (formation: Party) => Field[], worked: (formation: Party, drawn?: string) => Figures, apply: (formation: Party, figures: Figures) => Promise<Row[] | null>}} Find `drawn` is what the result's sub-table drew; `apply` answers the card's rows, or null where nothing was done.
 * @typedef {{rolls: true, icon: string, press: (formation: Party, at: {event: Event, terrain: string | null}) => Promise<boolean>}} OwnFind A find with a board and a card of its own; `press` answers whether it was applied.
 */

const FINDS_PREFIX = "ACKS-FORMATION.finds";
const loc = makeLoc(FINDS_PREFIX);

/** The flag on a Region this file made, holding the hex it covers. */
const HEX_FLAG = "terrainFindHex";

/** The document flag path of the lines already applied, on the encounter card's message. */
const APPLIED = "terrainApplied";

/**
 * A printed figure of the finds, null until the Judge's copy is imported.
 * @param {string} key
 * @returns {string | number | null}
 */
const printed = (key) => /** @type {Record<string, string | number> | null} */ (optTable(ENCOUNTERS_DOC, "terrainFinds"))?.[key] ?? null;

/**
 * The members and what they carry with, the carrier first of those who can lift a find.
 * @param {Party} formation
 * @returns {{id: string, uuid: string, name: string, eligible: boolean}[]}
 */
const carriers = (formation) => /** @type {{actor: {id: string, uuid: string, name: string}, eligible: boolean}[]} */ (/** @type {unknown} */ (forageThrowers(formation))).map(({ actor, eligible }) => ({ id: actor.id, uuid: actor.uuid, name: actor.name, eligible }));

/**
 * The actors of the marching order.
 * @param {Party} formation
 * @returns {Pack[]}
 */
const packs = (formation) => /** @type {Pack[]} */ (/** @type {unknown[]} */ (realMembers(formation)).map((member) => /** @type {unknown} */ (getMemberActor(member))).filter(Boolean));

/** `refillVessels`, typed for the members a board ticks. */
const fill = /** @type {(formation: Party, options: {only: (actor: Pack) => boolean}) => Promise<Record<"filled" | "skipped", {actor: object, item: object}[]>>} */ (/** @type {unknown} */ (refillVessels));

/**
 * A dice formula rolled, or the figure typed in its place.
 * @param {Figures} figures
 * @returns {Promise<{total: number, trace: string, changed: string}>}
 */
async function thrown(figures) {
  if (typeof figures["result"] === "number") return { total: figures["result"], trace: "", changed: loc("typed") };
  const roll = await new Roll(String(figures["dice"])).evaluate();
  return { total: roll.total, trace: traceLine(roll), changed: "" };
}

/**
 * The multiplier the hex's ground has now, a zone's in place of its own.
 * @param {Party} formation
 * @returns {number}
 */
const groundNow = (formation) => travelMultiplier({ terrain: trueTravelOf(formation).ground ?? "grassland", road: "none", driverProficient: false, raining: false, snowing: false, zone: journeyTravel(formation) }).multiplier;

/**
 * Set what the hex the party stands in does: its Region made, or the one
 * already there given these fields too, and the party counted as standing in it, since a step
 * out of a hex is priced by the zones it began in (`clock.zoneIds`).
 * @param {Party} formation
 * @param {string} name
 * @param {{travelFactor?: number, sightFactor?: number, restSafe?: boolean}} system the encounter zone's fields
 * @returns {Promise<boolean>} false where the party stands on no hex map
 */
async function setHex(formation, name, system) {
  const at = truePartyPoint(formation);
  if (!at || !isHexScene(at.scene)) {
    notifyGuidance("warn", loc("noHex"));
    return false;
  }
  const hex = hexKeyOf(at.scene.grid.getOffset(at.point));
  const { regions } = at.scene;
  const old = regions.find((r) => r.getFlag(MODULE_ID, HEX_FLAG) === hex);
  const zone = old?.behaviors.find((b) => String(b.type) === ENCOUNTER_ZONE_TYPE);
  let id = old?.id ?? "";
  if (old && zone) {
    const names = [...new Set([...old.name.split(", "), name])].join(", ");
    await old.update({ name: names });
    await zone.update({ name: names, system });
  } else {
    const data = {
      name,
      visibility: CONST.REGION_VISIBILITY.GAMEMASTER,
      shapes: withCellsAdded([], [hex]).shapes,
      behaviors: [{ type: ENCOUNTER_ZONE_TYPE, name, system }],
      flags: { [MODULE_ID]: { [HEX_FLAG]: hex } },
    };
    const [made] = await at.scene.createEmbeddedDocuments("Region", [/** @type {RegionDocument.CreateData} */ (/** @type {unknown} */ (data))]);
    id = made?.id ?? "";
  }
  if (id === "") return false;
  await patchFormation(formation.id, (/** @type {{clock?: {zoneIds?: string[]}}} */ record) => {
    record.clock = { ...record.clock, zoneIds: [...new Set([...(record.clock?.zoneIds ?? []), id])] };
  });
  return true;
}

/**
 * The result row of a hex whose pace was set.
 * @param {string} key
 * @param {number} factor
 * @param {string} detail
 * @returns {Row[]}
 */
const paceRow = (key, factor, detail) => [{ name: loc(`${key}.name`), detail, total: `×${fractionLabel(factor)}`, outcome: loc("hexSet") }];

/**
 * A find that changes how far a body is seen from its hex.
 * @param {"vista" | "enshroudingTerrain"} key
 * @param {string} figure the imported figure's key
 * @param {string} icon
 * @returns {Find}
 */
const sightFind = (key, figure, icon) => ({
  icon,
  fields: () => [{ key: "factor", input: "number", kept: true, label: loc("sightFactor") }],
  worked: () => ({ factor: printed(figure) }),
  apply: async (formation, figures) => {
    const factor = Number(figures["factor"]);
    return (await setHex(formation, loc(`${key}.name`), { sightFactor: factor })) ? paceRow(key, factor, loc("sightDetail")) : null;
  },
});

/**
 * A find the party may go around: a throw for the hours it costs, past the most of which there is no way (JJ pp. 65-66).
 * @param {"challenge" | "hazard"} key
 * @returns {Find}
 */
const detourFind = (key) => ({
  rolls: true,
  icon: "fa-solid fa-signs-post",
  fields: () => [
    { key: "dice", input: "dice", kept: true, label: loc("detour.dice") },
    { key: "most", input: "number", kept: true, label: loc("detour.most") },
    { key: "result", input: "number", optional: true, label: loc("detour.result") },
  ],
  worked: () => ({ dice: printed(`${key}Dice`), most: printed(`${key}Hours`), result: null }),
  apply: async (_formation, figures) => {
    const got = await thrown(figures);
    const most = Number(figures["most"]);
    return [{ name: loc("detour.name"), detail: loc("detour.detail", { most: String(most) }), trace: got.trace, changed: got.changed, total: got.total, outcome: got.total > most ? loc("detour.none") : loc("detour.hours", { n: String(got.total) }) }];
  },
});

/**
 * Put herbs in a pack: onto the stack it holds, else a stack of the library's
 * own item, else a plain item of the name.
 * @param {Pack} pack
 * @param {string} herb
 * @param {number} pounds
 */
async function packHerbs(pack, herb, pounds) {
  const actor = /** @type {Actor.Implementation} */ (/** @type {unknown} */ (pack));
  const names = [loc("usefulHerbs.item", { herb }), herb].map((name) => name.toLowerCase());
  const held = actor.items.find((item) => names.includes(item.name.toLowerCase()));
  const count = held && quantityOf(held);
  if (held && count) {
    await held.update({ [count.path]: count.value + pounds });
    return;
  }
  const source = (await findGearSource(names[0] ?? "")) ?? (await findGearSource(herb)) ?? { name: herb, type: ITEM_TYPE.item, system: { weight6: 1 } };
  const data = foundry.utils.mergeObject(source, { system: { quantity: pounds } });
  await actor.createEmbeddedDocuments("Item", [/** @type {Item.CreateData} */ (/** @type {unknown} */ (data))]);
}

/**
 * What each find is made of and does, by the terrain result's name.
 * @type {Readonly<Record<string, Find | OwnFind>>}
 */
const FINDS = {
  food: {
    rolls: true,
    icon: "fa-solid fa-drumstick-bite",
    fields: () => [{ key: "dice", input: "dice", kept: true }, { key: "pounds", input: "number", kept: true }, { key: "perDay", input: "number", kept: true }, { key: "result", input: "number", optional: true }, { key: "carrier", input: "carrier", kept: true }],
    worked: (formation) => {
      const able = carriers(formation);
      return { dice: printed("foodDice"), pounds: printed("foodPounds"), perDay: printed("foodPerDay"), result: null, carrier: (able.find((c) => c.eligible) ?? able[0])?.id ?? null };
    },
    apply: async (formation, figures) => {
      const got = await thrown(figures);
      const pounds = got.total * Number(figures["pounds"]);
      const days = Math.floor(pounds / Number(figures["perDay"]));
      const actor = packs(formation).find((pack) => pack.id === figures["carrier"]);
      if (!actor) return null;
      await deposit(actor, "food", days);
      return [{ name: actor.name, detail: loc("food.detail", { pounds: String(figures["pounds"]), perDay: String(figures["perDay"]) }), trace: got.trace, changed: got.changed, total: loc("food.total", { pounds: String(pounds) }), outcome: loc("days", { n: String(days) }) }];
    },
  },
  fountain: {
    icon: "fa-solid fa-droplet",
    fields: (formation) => carriers(formation).map(({ id, name }) => ({ key: id, input: "tick", label: name })),
    worked: (formation) => Object.fromEntries(carriers(formation).map(({ id }) => [id, true])),
    apply: async (formation, figures) => {
      const { filled, skipped } = await inGoodsTurn(() => fill(formation, { only: (actor) => figures[actor.id] === true }));
      if (filled.length + skipped.length === 0) {
        notifyGuidance("warn", loc("fountain.none"));
        return null;
      }
      const names = (/** @type {{actor: object, item: object}[]} */ list) => /** @type {{actor: Pack, item: Pack}[]} */ (list).map(({ actor, item }) => `${actor.name}: ${item.name}`).join(", ");
      return [
        { name: loc("fountain.filled"), detail: names(filled), total: filled.length },
        ...(skipped.length > 0 ? [{ name: loc("fountain.unsized"), detail: names(skipped), total: skipped.length }] : []),
      ];
    },
  },
  shortcut: {
    icon: "fa-solid fa-route",
    fields: () => [{ key: "factor", input: "number" }],
    worked: (formation) => {
      // Ground that slows nobody is crossed as if by road, its plainest kind.
      const roads = /** @type {Record<string, {multiplier?: unknown} | undefined> | null} */ (optTable(TRAVEL_DOC, "roads"));
      const road = roads?.["earth"]?.multiplier;
      return { factor: groundNow(formation) < 1 ? 1 : numOrNull(road) };
    },
    apply: async (formation, figures) => {
      const factor = Number(figures["factor"]);
      return (await setHex(formation, loc("shortcut.name"), { travelFactor: factor })) ? paceRow("shortcut", factor, "") : null;
    },
  },
  roughGoing: {
    icon: "fa-solid fa-mountain",
    fields: () => [{ key: "ground", input: "number" }, { key: "share", input: "number", kept: true }],
    worked: (formation) => ({ ground: groundNow(formation), share: printed("roughShare") }),
    apply: async (formation, figures) => {
      const [ground, share] = [Number(figures["ground"]), Number(figures["share"])];
      const detail = loc("roughGoing.detail", { ground: fractionLabel(ground), share: fractionLabel(share) });
      return (await setHex(formation, loc("roughGoing.name"), { travelFactor: ground * share })) ? paceRow("roughGoing", ground * share, detail) : null;
    },
  },
  vista: sightFind("vista", "vistaSight", "fa-solid fa-binoculars"),
  enshroudingTerrain: sightFind("enshroudingTerrain", "shroudSight", "fa-solid fa-smog"),
  safeHaven: {
    icon: "fa-solid fa-campground",
    fields: () => [{ key: "restSafe", input: "tick" }],
    worked: () => ({ restSafe: true }),
    apply: async (formation, figures) => {
      const restSafe = figures["restSafe"] === true;
      return (await setHex(formation, loc("safeHaven.name"), { restSafe })) ? [{ name: loc("safeHaven.name"), detail: loc(restSafe ? "safeHaven.safe" : "safeHaven.unsafe"), total: "", outcome: loc("hexSet") }] : null;
    },
  },
  challenge: detourFind("challenge"),
  hazard: detourFind("hazard"),
  usefulHerbs: {
    rolls: true,
    icon: "fa-solid fa-leaf",
    fields: () => [{ key: "herb", input: "text" }, { key: "dice", input: "dice", kept: true }, { key: "perTurn", input: "number", kept: true }, { key: "result", input: "number", optional: true }, { key: "carrier", input: "carrier", kept: true }],
    worked: (formation, drawn) => {
      const able = carriers(formation);
      return { herb: drawn ?? null, dice: printed("herbDice"), perTurn: printed("herbTurnPounds"), result: null, carrier: (able.find((c) => c.eligible) ?? able[0])?.id ?? null };
    },
    apply: async (formation, figures) => {
      const actor = packs(formation).find((pack) => pack.id === figures["carrier"]);
      if (!actor) return null;
      const got = await thrown(figures);
      const herb = String(figures["herb"]);
      await inGoodsTurn(() => packHerbs(actor, herb, got.total));
      return [{ name: actor.name, detail: herb, trace: got.trace, changed: got.changed, total: loc("food.total", { pounds: String(got.total) }), outcome: loc("usefulHerbs.turns", { n: String(Math.ceil(got.total / Number(figures["perTurn"]))) }) }];
    },
  },
  plague: {
    rolls: true,
    icon: "fa-solid fa-mosquito acks-extras-gi--rat",
    press: (formation, { event, terrain }) => exposeParty(formation, { event, shift: countryShift(terrain) }),
  },
  spoilage: {
    rolls: true,
    icon: "fa-solid fa-drumstick-bite",
    fields: () => [{ key: "dice", input: "dice", kept: true }, { key: "percent", input: "number", kept: true }, { key: "result", input: "number", optional: true }],
    worked: () => ({ dice: printed("spoilDice"), percent: printed("spoilPercent"), result: null }),
    apply: async (formation, figures) => {
      if (packs(formation).every((actor) => daysCarried(actor, { kind: "food" }) === 0)) {
        notifyGuidance("warn", loc("spoilage.none"));
        return null;
      }
      const got = await thrown(figures);
      const percent = Math.min(100, got.total * Number(figures["percent"]));
      /** @type {Row[]} */
      const rows = [];
      await inGoodsTurn(async () => {
        for (const actor of packs(formation)) {
          const held = daysCarried(actor, { kind: "food" });
          if (held === 0) continue;
          const { spent } = await spendFood(actor, (held * percent) / 100);
          rows.push({ name: actor.name, detail: loc("spoilage.detail", { percent: String(figures["percent"]) }), trace: got.trace, changed: got.changed, total: `${percent}%`, outcome: loc("lost", { n: String(spent), held: String(held) }) });
        }
      });
      return rows;
    },
  },
};

/** Each find by its result's name as the import prints it, folded. */
const BY_NAME = new Map(Object.keys(FINDS).map((key) => [foldName(key), key]));

/**
 * The button each result of a terrain draw offers, by its node. A result set
 * aside offers none, nor does anything drawn beneath a despoiling: it is spoiled already.
 * @param {unknown} draw a `terrainEncounterDraw`
 * @returns {Map<unknown, {key: string, drawn: string, label: string, tip: string, icon: string, rolls: boolean}>}
 */
export function findButtons(draw) {
  /** @type {ReturnType<typeof findButtons>} */
  const out = new Map();
  let spoiled = Infinity;
  for (const { depth, node } of /** @type {{depth: number, node: {ok?: boolean, name?: string, via?: string, setAside?: string, follow?: {ok?: boolean, name?: string}[]}}[]} */ (flattenTerrainDraw(draw))) {
    if (depth <= spoiled) spoiled = node.via === "despoiled" ? depth : Infinity;
    const key = BY_NAME.get(foldName(node.name));
    const spec = key === undefined ? undefined : FINDS[key];
    if (key === undefined || !spec || !node.ok || node.setAside || spoiled !== Infinity) continue;
    out.set(node, { key, drawn: node.follow?.find((line) => line.ok)?.name ?? "", label: loc(`${key}.press`), tip: loc("pressTip", { does: loc(`${key}.does`), cite: loc(`${key}.cite`) }), icon: spec.icon, rolls: spec.rolls === true });
  }
  return out;
}

/** The name a find's saved figures are kept under on the party. */
const entryOf = (/** @type {string} */ key) => `terrainFind-${key}`;

/**
 * The figures as they stand: the import's and the party's, then what the Judge saved.
 * @param {Party} formation
 * @param {string} key
 * @param {Find} spec
 * @param {string} drawn
 * @returns {Figures}
 */
const standing = (formation, key, spec, drawn) => ({ ...spec.worked(formation, drawn), .../** @type {Figures | null} */ (savedEntry(getPartyActor(formation), entryOf(key))) });

/**
 * One field's control, open on its figure.
 * @param {string} key the find's
 * @param {Field} field
 * @param {string | number | boolean | null | undefined} value
 * @param {Party} formation
 * @returns {string}
 */
function control(key, field, value, formation) {
  const at = `id="find-${field.key}" name="${field.key}"`;
  /** @type {string} */
  let input;
  if (field.input === "tick") input = `<input type="checkbox" ${at}${value === true ? " checked" : ""}>`;
  else if (field.input === "carrier") input = `<select ${at}>${carriers(formation).map((c) => `<option value="${esc(c.id)}" data-uuid="${esc(c.uuid)}"${c.id === value ? " selected" : ""}>${esc(c.name)}</option>`).join("")}</select>`;
  else input = `<input type="${field.input === "number" ? "number" : "text"}" ${field.input !== "number" ? "" : 'min="0" step="any" '}${at} value="${esc(String(value ?? ""))}">`;
  return `<div class="form-group"><label for="find-${field.key}">${esc(field.label ?? loc(`${key}.${field.key}`))}</label>${input}</div>`;
}

/**
 * A field read back off the board.
 * @param {Field} field
 * @param {unknown} said
 * @returns {string | number | boolean | null}
 */
function readField(field, said) {
  if (field.input === "tick") return said === true;
  if (field.input === "number") return numOrNull(said);
  return typeof said === "string" && said.trim() !== "" ? said.trim() : null;
}

/**
 * The board of a find's figures.
 * @param {Party} formation
 * @param {string} key
 * @param {Find} spec
 * @param {string} drawn
 * @returns {Promise<Figures | null>} null when the board was closed or saved
 */
function askFind(formation, key, spec, drawn) {
  const fields = spec.fields(formation);
  const open = standing(formation, key, spec, drawn);
  const worked = spec.worked(formation, drawn);
  const kept = fields.filter((field) => field.kept);
  return askBoard({
    title: loc(`${key}.name`),
    content: `<p class="hint">${esc(loc(kept.length > 0 ? "hint" : "hintOnce", { cite: loc(`${key}.cite`) }))}</p>${fields.map((field) => control(key, field, open[field.key], formation)).join("")}`,
    read: (valueOf) => Object.fromEntries(fields.map((field) => [field.key, readField(field, valueOf(field.key))])),
    save: kept.length > 0
      ? async (said) => {
        const changed = Object.fromEntries(kept.filter((field) => said[field.key] !== null && said[field.key] !== worked[field.key]).map((field) => [field.key, said[field.key] ?? null]));
        const holder = getPartyActor(formation);
        await keepEntry(holder, entryOf(key), null);
        if (Object.keys(changed).length > 0) await keepEntry(holder, entryOf(key), changed);
      }
      : null,
    ...(spec.rolls ? {} : { once: { icon: spec.icon, label: loc("applyOnce") } }),
  });
}

/**
 * Whether the figures can be used: every one stated, a formula that rolls, a divisor and a multiplier over nothing.
 * @param {Field[]} fields
 * @param {Figures} figures
 * @returns {boolean}
 */
const usable = (fields, figures) => fields.every((field) => {
  const value = figures[field.key] ?? null;
  if (field.input === "tick" || field.optional) return true;
  if (field.input === "dice") return typeof figures["result"] === "number" || (value !== null && Roll.validate(String(value)));
  return value !== null && (field.input !== "number" || Number(value) > 0);
});

/** One press of a terrain line's button: a click applies the find, a right click asks its board first. */
const pressFind = /** @type {import("../lib/rules/rule-set.mjs").RuleSet} */ (formationSets["evasion"]).command(
  /**
   * @param {ChatMessage} message
   * @param {{find?: string, line?: string, drawn?: string}} pressed
   * @param {Event} event
   * @returns {Promise<boolean>} whether the line is used up
   */
  async (message, { find = "", line = "", drawn = "" }, event) => {
    const facts = /** @type {{formationId?: string, terrain?: string | null} | undefined} */ (message.getFlag(MODULE_ID, "encounter"));
    /** @type {unknown} */
    const formation = getFormation(facts?.formationId);
    const spec = FINDS[find];
    if (!isParty(formation) || !spec) return false;
    if ("press" in spec) {
      const exposed = await spec.press(formation, { event, terrain: facts?.terrain ?? null });
      if (exposed) await message.setFlag(MODULE_ID, `${APPLIED}.${line}`, true);
      return exposed;
    }
    const figures = asksBoard(event) ? await askFind(formation, find, spec, drawn) : standing(formation, find, spec, drawn);
    if (figures === null) return false;
    if (!usable(spec.fields(formation), figures)) {
      notifyGuidance("warn", loc("noFigure", { cite: loc(`${find}.cite`) }));
      return false;
    }
    const rows = await spec.apply(formation, figures);
    if (rows === null) return false;
    await message.setFlag(MODULE_ID, `${APPLIED}.${line}`, true);
    await postToJudges({
      speaker: { alias: game.i18n.localize("ACKS-FORMATION.travel.enc.speaker") },
      content: renderRollCard({ title: loc(`${find}.name`), subtitle: formation.name, sections: [{ rows }], lines: [loc(`${find}.cite`)] }),
    });
    return true;
  },
  { refuse: refuseCard },
);

/** Bind the finds on the encounter card, off where already applied. Judges only: the card is whispered to them. Called once. */
export function installTerrainFinds() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const root = elementOf(html);
    if (!root || !game.user.isGM) return;
    /** @type {import("../lib/card-buttons.mjs").CardPress} */
    const run = (button, event) => pressFind(message, button.dataset, event);
    bindCardButtons(root, {
      '[data-action="acks-extras-terrain-roll"]': run,
      '[data-action="acks-extras-terrain-find"]': run,
    }, { board: true, spent: Boolean, failed: "the terrain find could not be applied" });
    const applied = /** @type {Record<string, boolean>} */ (message.getFlag(MODULE_ID, APPLIED) ?? {});
    for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (root.querySelectorAll("button[data-find]"))) {
      if (applied[button.dataset["line"] ?? ""]) button.disabled = true;
    }
  });
}

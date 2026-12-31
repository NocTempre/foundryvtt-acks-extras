// @ts-check
/* global foundry, fromUuid, game */
/**
 * The Battles tab of a place, which only the Judge is shown: a card for each
 * battle with its two armies unit by unit, and the press that fights the phase
 * that is due (`battle.mjs`). A click fights it as it stands; a right click opens
 * its figures first. A field writes by its own listener and stops the event
 * there, so the sheet's own form never sees it.
 */
import { serviceFigures } from "../henchmen/rules/troops.mjs";
import { peopleName } from "../henchmen/spec-label.mjs";
import { automationOn } from "../lib/automations.mjs";
import { confirmDelete } from "../lib/confirm-delete.mjs";
import { bindHeld, bindSockets, heldView, socketView } from "../lib/document-socket.mjs";
import { isGroupActor } from "../lib/group-logic.mjs";
import { creatureChoices, isCreatureOrGroup } from "../lib/library-choices.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { withSwap } from "../lib/table-swaps.mjs";
import { askBoard, asksBoard, rollAction } from "../lib/throw-dialog.mjs";
import { landTyped } from "../lib/typing-kept.mjs";
import { escape as esc, makeLoc, numOrNull } from "../lib/util.mjs";
import { AWARENESS, PEOPLES, SIDES, SITUATION_IDS, STAGES, STANCES, TERRAINS, TROOPS, UNIT_KINDS, UNIT_STATES, ZONES, armyRating, barredZones, breaking, heroRating, holding, isPiece, pursuitOf, stands, stepsOf, unitsOf, upcoming } from "./battle-logic.mjs";
import { BATTLE_PREFIX, battleSet, battleTables, canFight, countCost, fightOn, foray, forayVagaries, meet, partsText, pursue, pieceUnits, ratingRows, reliefNow, sideName, stakeRows, stepText, titleOf, volleyNow, writeBattle, writeBattles } from "./battle.mjs";
import { companiesFor, owesLosses, unitsFrom, writeLosses } from "./battle-army.mjs";
import { ENGINES } from "./siege-logic.mjs";
import { SIEGE_PREFIX } from "./siege.mjs";
import { heroFigures } from "./unit-source.mjs";

/** @typedef {import("./battle-logic.mjs").Battle} Battle */
/** @typedef {import("./battle-logic.mjs").SideKey} SideKey */
/** @typedef {import("./battle-logic.mjs").Unit} Unit */
/** @typedef {import("./battle.mjs").Place} Place */
/** @typedef {import("./battle.mjs").Said} Said */
/** @typedef {{actor: Place, element: HTMLElement}} Sheet */

const loc = makeLoc(BATTLE_PREFIX);
const siegeLoc = makeLoc(SIEGE_PREFIX);
const engineName = (/** @type {string} */ id) => siegeLoc(`engine.${id}`);
/** The zones of an assault: the walls between the two armies, and what each keeps behind it. */
const WALL_ZONES = Object.freeze(["center", "reserve", "off"]);
const FIELDS = Object.freeze(/** @type {const} */ (["right", "center", "left"]));

/** Names the sockets of a unit listed and of the next an army is given. */
const [UNIT_SOCKET, ARMY_SOCKET] = ["unit-", "army-"];
const armyKey = (/** @type {Battle} */ { id }, /** @type {SideKey} */ side) => `${ARMY_SOCKET}${id}-${side}`;

/* ------------------------- what the tab draws ------------------------- */

/**
 * @param {string} group where the choices' names are kept
 * @param {readonly string[]} values
 * @param {string} chosen
 */
const options = (group, values, chosen) => values.map((value) => ({ value, label: value === "" ? "—" : loc(`${group}.${value}`), selected: value === chosen }));

/** The zones an army can hold, how many units each may take, and whether it holds more. A piece takes no room at the walls. */
function zonesOf(/** @type {Battle} */ battle, /** @type {SideKey} */ key) {
  const side = battle[key];
  if (battle.assault) {
    const room = battle.capacity === null ? null : battle.capacity + (key === "a" ? battle.breaches : 0);
    const held = holding(battle, key, "center").filter((unit) => !isPiece(unit)).length;
    const most = side.center ?? room;
    return [{ zone: "center", label: loc(`wall.${key}.center`), most: side.center, room: room ?? "—", held, over: most !== null && held > most }];
  }
  const barred = side.surprised ? barredZones(battle.situation) : [];
  return FIELDS.map((zone) => {
    const held = holding(battle, key, zone).length;
    const most = side[zone];
    return { zone, label: loc(`zone.${zone}`), most, room: "—", held, over: (most !== null && held > most) || (battle.turn === 1 && held > 0 && barred.includes(zone)) };
  });
}

/** One army as its half of the card shows it. */
function armyOf(/** @type {Battle} */ battle, /** @type {SideKey} */ key) {
  const { figures } = battleTables(battle);
  const side = battle[key];
  const { start, gone, point } = breaking(battle, key, figures);
  const placed = (/** @type {Unit} */ { zone }) => (battle.assault ? options(`wall.${key}`, WALL_ZONES, zone) : options("zone", ZONES, zone));
  return {
    ...side,
    key,
    title: sideName(battle, key),
    heading: loc(`side.${key}`),
    stances: options("stance", STANCES, side.stance),
    zones: zonesOf(battle, key),
    outside: battle.assault && key === "a",
    assault: battle.assault,
    tally: loc("tally", { br: String(armyRating(battle, key, figures)), units: String(start), gone: String(gone), point: point === null ? "—" : String(point) }),
    next: socketView({ key: armyKey(battle, key), legend: loc("joins.legend"), hint: loc("joins.drop"), listed: true }),
    units: unitsOf(battle, key).map((unit) => ({ ...unit, held: heldView({ key: `${UNIT_SOCKET}${unit.id}`, legend: loc("unit"), uuid: unit.groupUuid || unit.uuid, name: unit.name || loc(`kind.${unit.kind}`) }), down: !stands(unit), zones: placed(unit), states: options("state", UNIT_STATES, unit.state), kindName: loc(`kind.${unit.kind}`) })),
  };
}

/**
 * Fill the sheet's context for the tab, once its tables have been asked for.
 * @param {Sheet} sheet
 * @param {Record<string, unknown>} context
 */
export async function prepareBattles(sheet, context) {
  if (!game.user.isGM) return;
  await battleSet.load();
  const ready = canFight();
  context["battles"] = {
    blank: ready ? "" : loc("blank"),
    rows: sheet.actor.system.battles.map((battle) => {
      const due = ready ? upcoming(battle, battleTables(battle)) : battle;
      return {
        ...battle,
        title: titleOf(battle),
        awarenesses: options("awareness", AWARENESS, battle.awareness),
        situations: options("situation", SITUATION_IDS, battle.situation),
        terrains: options("terrain", Object.keys(TERRAINS), battle.terrain),
        stages: options("stage", STAGES, battle.stage),
        losers: ["", ...SIDES].map((value) => ({ value, label: value ? sideName(battle, /** @type {SideKey} */ (value)) : "—", selected: value === battle.loser })),
        steps: stepsOf(battle).map((_step, i) => ({ value: i, label: stepText(battle, i), selected: i === due.step })),
        turn: due.turn,
        armies: SIDES.map((key) => armyOf(battle, key)),
        fights: ready && canFight(battle) && battle.stage === "fight" && battle.units.length > 0,
        pursues: ready && battle.stage === "pursuit" && battle.loser !== "",
        counts: ready && battle.stage === "aftermath" && battle.loser !== "",
        owes: battle.units.some((unit) => owesLosses(battle, unit)),
        next: loc("next", { step: stepText(battle, due.step) }),
      };
    }),
  };
}

/**
 * How many battles are listed, for the tab's own label.
 * @param {Record<string, unknown>} context
 */
export const battleCount = (context) => /** @type {{rows: unknown[]} | undefined} */ (context["battles"])?.rows.length;

/* ------------------------- its fields ------------------------- */

const idIn = (/** @type {HTMLElement} */ control, /** @type {"battleId" | "unitId" | "side"} */ key) => {
  const attribute = { battleId: "[data-battle-id]", unitId: "[data-unit-id]", side: "[data-side]" }[key];
  return /** @type {HTMLElement | null} */ (control.closest(attribute))?.dataset[key] ?? "";
};

/** Figures a blank leaves unsaid; any other number a blank makes nothing. */
const BLANKABLE = new Set(["capacity", "troops", "br", "officer", "wage", "xp", "left", "right", "center"]);

/** @typedef {HTMLInputElement | HTMLSelectElement} Box */

/**
 * What a box holds, typed as its field is.
 * @returns {string | number | boolean | null}
 */
function valueIn(/** @type {Box} */ box, /** @type {string} */ field) {
  if (box.type === "checkbox") return /** @type {HTMLInputElement} */ (box).checked;
  if (box.type === "number" || field === "step") return numOrNull(box.value) ?? (BLANKABLE.has(field) ? null : 0);
  return box.value.trim();
}

/**
 * Write what a field of a battle, one of its armies or one of its units holds.
 * @param {Place} actor
 * @param {Box} box
 */
async function keep(actor, box) {
  const field = box.dataset["battleField"] ?? "";
  const change = { [field]: valueIn(box, field) };
  const [unitId, side] = [idIn(box, "unitId"), idIn(box, "side")];
  await writeBattle(actor, idIn(box, "battleId"), (battle) => {
    if (unitId) return { units: battle.units.map((unit) => (unit.id === unitId ? { ...unit, ...change } : unit)) };
    return side === "a" || side === "b" ? { [side]: { ...battle[side], ...change } } : change;
  });
}

/**
 * Wire the tab's fields.
 * @param {Sheet} sheet
 */
export function bindBattles({ actor, element }) {
  const { battles } = actor.system;
  bindHeld(element, battles.flatMap(({ units }) => units.map(({ id }) => `${UNIT_SOCKET}${id}`)));
  bindSockets(element, Object.fromEntries(battles.flatMap((battle) => SIDES.map((side) => [armyKey(battle, side), {
    takes: isCreatureOrGroup, refusal: loc("joins.drop"), choices: () => joinersFor(battle), write: (/** @type {string} */ uuid) => join(actor, battle, side, uuid),
  }]))));
  for (const box of /** @type {NodeListOf<Box>} */ (element.querySelectorAll("[data-battle-field]"))) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
      keep(actor, box).catch(console.error);
    });
  }
}

/* ------------------------- its windows ------------------------- */

/**
 * @param {string} name
 * @param {{value?: string | number | null, step?: string, group?: string, tip?: string}} [how]
 */
const numberRow = (name, { value = "", step = "1", group = "board", tip } = {}) => {
  const id = `battle-${name.replaceAll(".", "-")}`;
  return `<div class="form-group"${tip ? ` data-tooltip="${esc(tip)}"` : ""}><label for="${id}">${esc(loc(`${group}.${name.split(".").pop()}`))}</label><input type="number" id="${id}" name="${name}" step="${step}" value="${value ?? ""}" placeholder="—"></div>`;
};
/**
 * @param {string} name
 * @param {{value: string, label: string, selected?: boolean}[]} choices
 */
const pickRow = (name, choices) => `<div class="form-group"><label for="battle-${name}">${esc(loc(`board.${name}`))}</label><select id="battle-${name}" name="${name}">${choices.map(({ value, label, selected }) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`).join("")}</select></div>`;
const checkRow = (/** @type {string} */ name, /** @type {string} */ label, /** @type {boolean} */ on) => `<div class="form-group"><label for="battle-${name.replaceAll(".", "-")}">${esc(loc(label))}</label><input type="checkbox" id="battle-${name.replaceAll(".", "-")}" name="${name}"${on ? " checked" : ""}></div>`;
const hint = (/** @type {string} */ text) => `<p class="hint">${esc(text)}</p>`;

/** The one button of a window that throws nothing. */
const ADD = () => ({ icon: "fa-solid fa-plus", label: loc("board.add") });

/**
 * The figures of the phase that is due, an army to each half; saving keeps the modifiers on the armies.
 * @param {Place} place
 * @param {Battle} battle
 * @returns {Promise<Said | null>}
 */
function askPhase(place, battle) {
  const due = upcoming(battle, battleTables(battle));
  const step = stepsOf(due)[due.step];
  const kind = step?.kind ?? "morale";
  const kept = /** @type {const} */ ({ fight: "attack", morale: "homeland", reinforce: "relief" })[kind];
  const now = Object.fromEntries(SIDES.map((side) => {
    if (step?.kind === "fight") {
      const { throws, target, modifier, parts } = volleyNow(due, side, step);
      return [side, { throws, target, modifier, tip: partsText(parts) }];
    }
    return [side, kind === "morale" ? { modifier: due[side].homeland } : reliefNow(due, side)];
  }));
  const half = (/** @type {SideKey} */ side) => {
    const { throws, target, modifier, tip } = /** @type {{throws?: number, target?: number | null, modifier: number, tip?: string}} */ (now[side]);
    const rows = {
      fight: () => `${numberRow(`${side}.foray`, { value: 0, step: "0.5" })}${numberRow(`${side}.throws`, { value: throws ?? 0 })}${numberRow(`${side}.target`, { value: target ?? null })}`,
      morale: () => checkRow(`${side}.anyway`, "board.anyway", false),
      reinforce: () => numberRow(`${side}.target`, { value: target ?? null }),
    };
    return `<fieldset><legend>${esc(sideName(due, side))}</legend>${rows[kind]()}${numberRow(`${side}.modifier`, { value: modifier, ...(tip ? { tip } : {}) })}</fieldset>`;
  };
  return askBoard({
    title: loc("boardTitle", { step: stepText(due, due.step), name: titleOf(battle) }),
    content: `${hint(loc(`board.${kind}Hint`))}${SIDES.map(half).join("")}`,
    read: (said) => /** @type {Said} */ (Object.fromEntries(SIDES.map((side) => [side, {
      foray: numOrNull(said(`${side}.foray`)) ?? 0, throws: numOrNull(said(`${side}.throws`)), target: numOrNull(said(`${side}.target`)), modifier: numOrNull(said(`${side}.modifier`)), anyway: said(`${side}.anyway`) === "1",
    }]))),
    save: (said) => writeBattle(place, battle.id, (held) => Object.fromEntries(SIDES.map((side) => {
      const typed = said[side]?.modifier ?? null;
      const { modifier } = /** @type {{modifier: number}} */ (now[side]);
      return [side, { ...held[side], [kept]: typed === null ? held[side][kept] : held[side][kept] + typed - modifier }];
    }))),
  });
}

/**
 * The pursuit's figures; saving keeps the modifier on the battle.
 * @param {Place} place
 * @param {Battle} battle
 * @returns {Promise<{modifier: number | null, down: number | null} | null>}
 */
function askPursuit(place, battle) {
  const { parts } = pursuitOf(battle, battle.loser === "a" ? "a" : "b", battleTables());
  const modifier = parts.reduce((sum, { value }) => sum + value, 0);
  return askBoard({
    title: loc("boardTitle", { step: loc("pursue"), name: titleOf(battle) }),
    content: `${hint(loc("board.pursueHint"))}${numberRow("modifier", { value: battle.chase ?? modifier, tip: partsText(parts) })}${numberRow("down")}`,
    read: (said) => {
      const typed = numOrNull(said("modifier"));
      return { modifier: typed === modifier ? null : typed, down: numOrNull(said("down")) };
    },
    save: ({ modifier: chase }) => writeBattle(place, battle.id, () => ({ chase })),
  });
}

/** @type {(chosen: SideKey) => {value: string, label: string, selected: boolean}[]} */
const sideChoices = (chosen) => options("side", SIDES, chosen);

/**
 * Whom the heroes of an army meet when they foray.
 * @returns {Promise<import("./battle.mjs").ForayPlan | null>}
 */
async function askForay(/** @type {Battle} */ battle, /** @type {import("../lib/table-swaps.mjs").TableSwap} */ swap) {
  const drawer = forayVagaries();
  await drawer?.ready();
  const come = () => (drawer ? `${pickRow("vagary", [{ value: "", label: loc("board.vagaryRolled") }, ...drawer.choices()])}${numberRow("vagaries", { tip: loc("board.vagariesTip") })}` : "");
  const stakes = stakeRows().map(({ br, name }) => ({ value: String(br), label: `${br} — ${name}` }));
  return askBoard({
    title: loc("boardTitle", { step: loc("foray"), name: titleOf(battle) }),
    tables: drawer ? { keys: ["vagaries.battle"], swap } : null,
    content: () => `${hint(loc("board.forayHint"))}${pickRow("side", sideChoices("a"))}${pickRow("zone", options("zone", battle.assault ? ["center"] : FIELDS, "center"))}${pickRow("range", options("range", [...(battle.assault ? ["artillery"] : []), "missile", "melee"], "melee"))}<div class="form-group"><label for="battle-stake">${esc(loc("board.stake"))}</label><input type="number" id="battle-stake" name="stake" min="0" step="0.5" value="1" list="battle-stakes"><datalist id="battle-stakes">${stakes.map(({ value, label }) => `<option value="${value}">${esc(label)}</option>`).join("")}</datalist></div>${numberRow("groups")}${come()}`,
    read: (said) => /** @type {import("./battle.mjs").ForayPlan} */ ({ side: said("side"), zone: said("zone"), range: said("range"), stake: numOrNull(said("stake")) ?? 0, groups: numOrNull(said("groups")), vagary: said("vagary") ?? "", vagaries: numOrNull(said("vagaries")) }),
  });
}

/** @type {(side: SideKey) => Unit} */
const freshUnit = (side) => ({ id: foundry.utils.randomID(), side, name: "", kind: "infantry", troops: null, br: null, zone: "reserve", missile: false, loose: false, led: false, officer: null, morale: 0, wage: null, xp: null, state: "steady", left: null, breach: false, engine: "", uuid: "", groupUuid: "", stackKey: "", written: false });

/** @typedef {{side: SideKey, people: string, troop: string, units: number, troops: number | null}} Raise */

/**
 * The units a troop type and a people make, as the imported tables rate and pay them.
 * @param {Raise} said
 * @returns {Unit[]}
 */
function raised({ side, people, troop, units, troops }) {
  const kind = TROOPS.find(({ id }) => id === troop);
  const paid = serviceFigures({ type: troop, people });
  const unit = {
    ...freshUnit(side), name: loc("unitName", { people: peopleName(people), troop: loc(`troop.${troop}`) }), troops,
    kind: kind?.kind ?? "infantry", missile: kind?.missile === true, loose: kind?.loose === true,
    br: ratingRows().find(({ id }) => id === troop)?.[people] ?? null, morale: paid?.morale ?? 0, wage: paid?.each ?? null,
  };
  return Array.from({ length: Math.max(1, units) }, () => ({ ...unit, id: foundry.utils.randomID() }));
}

/** @returns {Promise<Unit[] | null>} */
async function askUnits(/** @type {SideKey} */ side) {
  const said = await /** @type {Promise<Raise | null>} */ (askBoard({
    title: loc("addUnits"),
    content: `${hint(loc("board.unitsHint"))}${pickRow("people", PEOPLES.map((value) => ({ value, label: peopleName(value), selected: value === "human" })))}${pickRow("troop", options("troop", TROOPS.map(({ id }) => id), "heavyInfantry"))}${numberRow("units", { value: 1 })}${numberRow("troops")}`,
    read: (valueOf) => ({ side, people: /** @type {string} */ (valueOf("people")), troop: /** @type {string} */ (valueOf("troop")), units: numOrNull(valueOf("units")) ?? 1, troops: numOrNull(valueOf("troops")) }),
    once: ADD(),
  }));
  return said === null ? null : raised(said);
}

/** @type {(uuid: string) => Promise<Actor.Stored | null>} */
const actorAt = async (uuid) => (uuid ? /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (await fromUuid(/** @type {never} */ (uuid)))) : null);

/** What an army's list offers: the companies that can still send troops, then every creature. */
async function joinersFor(/** @type {Battle} */ battle) {
  const companies = await companiesFor(battle);
  return [...companies.map(({ group, troops }) => ({ uuid: group.uuid, name: group.name, img: group.img ?? "", caption: loc("joins.troops", { n: String(troops) }) })), ...await creatureChoices()];
}

/** How many of each size a regular unit holds, as imported. */
function regularSizes() {
  const { unitMen = null, unitLarge = null, unitGigantic = null } = battleTables().figures;
  return { men: unitMen, large: unitLarge, huge: unitGigantic };
}

/**
 * Bring what was dropped or picked to an army: a company as units no larger than a regular one, a creature through the hero's board.
 * @param {Place} place
 * @param {Battle} battle
 * @param {SideKey} side
 * @param {string} uuid
 */
async function join(place, battle, side, uuid) {
  await battleSet.load();
  const doc = await actorAt(uuid);
  if (!doc) return;
  /** @type {Unit[] | null} */
  let units;
  if (isGroupActor(/** @type {never} */ (doc))) {
    units = (await companiesFor(battle)).filter(({ group }) => group.uuid === uuid).flatMap((company) => unitsFrom(company, freshUnit(side), regularSizes()));
    if (units.length === 0) notifyGuidance("warn", loc("bringNone"));
  } else units = await askHero(side, uuid);
  if (units?.length) await addUnits(place, battle, units);
}

/** The companies a hand marks, as units of this army. */
async function askCompanies(/** @type {SideKey} */ side, /** @type {Battle} */ battle) {
  const companies = await companiesFor(battle);
  if (companies.length === 0) {
    notifyGuidance("warn", loc("bringNone"));
    return null;
  }
  const { men, large, huge } = regularSizes();
  const said = await /** @type {Promise<{ids: string[], sizes: import("./battle-army.mjs").Sizes} | null>} */ (askBoard({
    title: loc("bringTitle", { side: sideName(battle, side) }),
    content: `${hint(loc(men === null ? "bringFigures" : "bringHint"))}${companies.map(({ group, troops }) => `<div class="form-group"><label for="battle-${esc(group.id)}">${esc(loc("bringRow", { name: group.name, n: String(troops) }))}</label><input type="checkbox" id="battle-${esc(group.id)}" name="${esc(group.id)}"></div>`).join("")}${numberRow("men", { value: men })}${numberRow("large", { value: large })}${numberRow("huge", { value: huge })}`,
    read: (valueOf) => ({ ids: companies.map(({ group }) => group.id).filter((id) => valueOf(id) === "1"), sizes: { men: numOrNull(valueOf("men")), large: numOrNull(valueOf("large")), huge: numOrNull(valueOf("huge")) } }),
    once: ADD(),
  }));
  return said && companies.filter(({ group }) => said.ids.includes(group.id)).flatMap((company) => unitsFrom(company, freshUnit(side), said.sizes));
}

/** The hero board's figures, in the order it asks for them. */
const HERO_FIGURES = Object.freeze(/** @type {const} */ (["count", "ac", "hd", "abilities", "infantry"]));

/**
 * What a creature's sheet says of its rating, put in the hero board's fields.
 * @param {HTMLElement} root
 * @param {string} uuid
 */
async function fillHero(root, uuid) {
  const sheet = await actorAt(uuid);
  for (const [name, value] of Object.entries(sheet ? heroFigures(/** @type {never} */ (sheet)) : {})) {
    const field = /** @type {HTMLInputElement | null} */ (root.querySelector(`input[name="${name}"]`));
    if (field && value !== null) field.value = String(value);
  }
}

/**
 * A hero as a unit: who they are, and the figures their sheet or a hand gives the rating.
 * @param {SideKey} side
 * @param {string} [uuid] the creature the board opens on
 * @returns {Promise<Unit[] | null>}
 */
async function askHero(side, uuid = "") {
  const opening = { count: 1, ac: "", hd: "", abilities: "", infantry: regularSizes().men };
  const offered = (await creatureChoices()).map((one) => `<option value="${esc(one.uuid)}"${one.uuid === uuid ? " selected" : ""}>${esc(one.name)}</option>`).join("");
  const said = await /** @type {Promise<({uuid: string} & Record<typeof HERO_FIGURES[number], number>) | null>} */ (askBoard({
    title: loc("addHero"),
    content: `${hint(loc("board.heroHint"))}<div class="form-group"><label for="battle-hero">${esc(loc("board.hero"))}</label><select id="battle-hero" name="hero" data-socket-pick><option value=""></option>${offered}</select></div>${HERO_FIGURES.map((key) => numberRow(key, { value: opening[key] })).join("")}`,
    read: (valueOf) => /** @type {never} */ ({ uuid: valueOf("hero") ?? "", ...Object.fromEntries(HERO_FIGURES.map((key) => [key, numOrNull(valueOf(key)) ?? 0])) }),
    render: (_event, { element }) => {
      const pick = /** @type {HTMLSelectElement | null} */ (element.querySelector('select[name="hero"]'));
      const fill = () => {
        fillHero(element, pick?.value ?? "").catch(console.error);
      };
      pick?.addEventListener("change", fill);
      fill();
    },
    once: ADD(),
  }));
  if (said === null) return null;
  const { uuid: hero, ...figures } = said;
  const name = (await actorAt(hero))?.name ?? "";
  return [{ ...freshUnit(side), name, uuid: hero, troops: figures.count, br: heroRating(figures, battleTables().figures) }];
}

/** @returns {Promise<Unit[] | null>} */
async function askEngine(/** @type {SideKey} */ side) {
  const said = await /** @type {Promise<{engine: string, pieces: number} | null>} */ (askBoard({
    title: loc("addEngine"),
    content: `${hint(loc("board.engineHint"))}${pickRow("engine", ENGINES.map((id) => ({ value: id, label: engineName(id) })))}${numberRow("pieces", { value: 1 })}`,
    read: (valueOf) => ({ engine: String(valueOf("engine")), pieces: numOrNull(valueOf("pieces")) ?? 0 }),
    once: ADD(),
  }));
  if (said === null) return null;
  const units = pieceUnits([{ id: "", side, engine: said.engine, count: said.pieces, firing: false }]);
  if (units.length === 0) notifyGuidance("warn", loc("tooFew"));
  return units.map((unit) => ({ ...freshUnit(side), ...unit }));
}

/** What a unit's row has no room for. */
async function askUnit(/** @type {Place} */ place, /** @type {Battle} */ battle, /** @type {Unit} */ unit) {
  const numbers = /** @type {const} */ (["officer", "wage", "xp", "left"]);
  const said = await /** @type {Promise<Partial<Unit> | null>} */ (askBoard({
    title: loc("boardTitle", { step: loc("editUnit"), name: unit.name || loc(`kind.${unit.kind}`) }),
    content: `<div class="form-group"><label for="battle-label">${esc(loc("field.label"))}</label><input type="text" id="battle-label" name="label" value="${esc(unit.name)}" placeholder="${esc(loc(`kind.${unit.kind}`))}"></div>${pickRow("kind", options("kind", UNIT_KINDS, unit.kind))}${battle.assault ? pickRow("engine", ["", ...ENGINES].map((id) => ({ value: id, label: id ? engineName(id) : "—", selected: id === unit.engine }))) : ""}${checkRow("led", "field.led", unit.led)}${numbers.map((key) => numberRow(key, { value: unit[key], step: key === "wage" || key === "xp" ? "any" : "1", group: "field" })).join("")}`,
    read: (valueOf) => ({ name: String(valueOf("label")).trim(), kind: /** @type {Unit["kind"]} */ (valueOf("kind")), engine: battle.assault ? /** @type {string} */ (valueOf("engine")) : unit.engine, led: valueOf("led") === "1", ...Object.fromEntries(numbers.map((key) => [key, numOrNull(valueOf(key))])) }),
    once: { icon: "fa-solid fa-floppy-disk", label: loc("board.keep") },
  }));
  if (said) await writeBattle(place, battle.id, ({ units }) => ({ units: units.map((one) => (one.id === unit.id ? { ...one, ...said } : one)) }));
}

/* ------------------------- the presses ------------------------- */

/** What is being typed is kept before a press reads the place. */
const settle = (/** @type {Sheet} */ sheet) => landTyped(sheet, "[data-battle-field]", (/** @type {Box} */ box) => keep(sheet.actor, box));

/** @typedef {(place: Place, battle: Battle, how: {event: Event, target: HTMLElement}) => unknown} Press */

/**
 * A press on one battle, its tables read first.
 * @param {Press} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onBattle = (press) => {
  const ready = battleSet.command(press);
  return async function pressed(event, target) {
    if (!game.user.isGM) return;
    const id = idIn(target, "battleId");
    await settle(this);
    const battle = this.actor.system.battles.find((held) => held.id === id);
    if (battle) await ready(this.actor, battle, { event, target });
  };
};

const tellBlank = (/** @type {boolean} */ done) => {
  if (!done) notifyGuidance("warn", loc("blank"));
};

/** Write units onto the armies as they stand now. */
const addUnits = (/** @type {Place} */ place, /** @type {Battle} */ battle, /** @type {Unit[]} */ units) => writeBattle(place, battle.id, (held) => ({ units: [...held.units, ...units] }));

/**
 * A press that adds to the army it stands under.
 * @param {(side: SideKey, battle: Battle) => Unit[] | Promise<Unit[] | null>} ask
 */
const adding = (ask) => onBattle(async (place, battle, { target }) => {
  const units = await ask(idIn(target, "side") === "b" ? "b" : "a", battle);
  if (units) await addUnits(place, battle, units);
});

/** The unit a press stands on. */
const unitAt = (/** @type {Battle} */ battle, /** @type {HTMLElement} */ target) => battle.units.find(({ id }) => id === idIn(target, "unitId"));

/** A mark of a unit, turned on or off. */
const marking = (/** @type {"missile" | "loose" | "breach"} */ key) => onBattle((place, battle, { target }) => {
  const unit = unitAt(battle, target);
  return unit && writeBattle(place, battle.id, ({ units }) => ({ units: units.map((one) => (one.id === unit.id ? { ...one, [key]: !one[key] } : one)) }));
});

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const BATTLE_ACTIONS = {
  /** @this {Sheet} */
  async battleAdd() {
    if (!game.user.isGM) return;
    await settle(this);
    await writeBattles(this.actor, (all) => [{ id: foundry.utils.randomID() }, ...all]);
  },
  battleDelete: onBattle(async (place, battle) => {
    if (await confirmDelete({ text: loc("remove", { name: titleOf(battle) }) })) await writeBattles(place, (all) => all.filter(({ id }) => id !== battle.id));
  }),
  battleMeet: onBattle((place, battle) => meet(place, battle)),
  battleAddUnits: adding(askUnits),
  battleBring: adding(askCompanies),
  battleAddHero: adding((side) => askHero(side)),
  battleAddBlank: adding((side) => [freshUnit(side)]),
  battleEditUnit: onBattle((place, battle, { target }) => {
    const unit = unitAt(battle, target);
    return unit && askUnit(place, battle, unit);
  }),
  battleDropUnit: onBattle((place, battle, { target }) => writeBattle(place, battle.id, ({ units }) => ({ units: units.filter(({ id }) => id !== idIn(target, "unitId")) }))),
  battleMissile: marking("missile"),
  battleLoose: marking("loose"),
  battleBreach: marking("breach"),
  battleAddEngine: adding(askEngine),
  battleNext: rollAction(onBattle(async (place, battle, { event }) => {
    const said = asksBoard(event) && canFight(battle) ? await askPhase(place, battle) : {};
    if (said) tellBlank(await fightOn(place, battle, said));
  })),
  battleForay: rollAction(onBattle(async (place, battle) => {
    await withSwap(async (swap) => {
      const said = await askForay(battle, swap);
      if (said) tellBlank(await foray(place, battle, said));
    });
  })),
  battlePursue: rollAction(onBattle(async (place, battle, { event }) => {
    const said = asksBoard(event) ? await askPursuit(place, battle) : { modifier: battle.chase };
    if (said) tellBlank(await pursue(place, battle, said));
  })),
  battleCount: onBattle(async (place, battle) => {
    const counted = await countCost(place, battle);
    tellBlank(counted);
    if (counted && automationOn("automateBattleLosses")) await writeLosses(place, battle.id, loc);
  }),
  battleLosses: onBattle(async (place, battle) => {
    if (!(await writeLosses(place, battle.id, loc))) notifyGuidance("warn", loc("lossesNone"));
  }),
};

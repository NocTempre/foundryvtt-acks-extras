// @ts-check
/* global canvas, foundry, game */
/**
 * The bodies of a skirmish on its map: a token for each, laid out in its
 * platoon's formation about a standard-bearer. Moving or turning the
 * standard-bearer moves them all. The tokens are the fight's own and leave with
 * it; the group a platoon comes from is written only when the fight is applied.
 */
import { FLAG_FOOTPRINT_LOCK, KEEP_HIT_POINTS_OPTION, MODULE_ID } from "../lib/constants.mjs";
import { sceneFeetPerPixel } from "../lib/distance-units.mjs";
import { ensureBaseActor } from "../lib/group.mjs";
import { GROUP_STATE } from "../lib/data/group-data.mjs";
import { isGroupActor, memberName } from "../lib/group-logic.mjs";
import { bodyDown } from "../lib/hp-logic.mjs";
import { settled, tokenCentre, tokenCorner, tokenSize } from "../lib/token-centre.mjs";
import { unset } from "../lib/util.mjs";
import { tokenSpan } from "../battlemap/footprint.mjs";
import { isSceneLeaving } from "../lib/leaving.mjs";
import { SIDES, alone, attachedTo, personOf, platoonOf, sideNow, skirmishTables, writePlatoons } from "./skirmish.mjs";
import { facing, gridOf, onMap, placesOf } from "./skirmish-logic.mjs";

/** @typedef {import("./fight.mjs").FightItem} FightItem */
/** @typedef {import("./fight-logic.mjs").Platoon} Platoon */
/** @typedef {import("./skirmish.mjs").Mark} Mark */
/** @typedef {import("./skirmish-logic.mjs").Point} Point */
/** @typedef {TokenDocument.Implementation & {parent: Scene}} Body */
/** @typedef {{x: number, y: number, rotation: number}} Stand where a platoon's front has its middle, and which way it faces */

/** The option a write of this file carries, so its own hook leaves it be. */
const LAID = "acksExtrasLaid";
const FLAG = "skirmish";
const SOUTH = 0;
const NORTH = 180;
const CIRCLE = 360;
const HALF = 0.5;
/** How many of those gaps behind the lines the rear stands. */
const REAR = 3;
/** The module's own opening, no line of the article: how far apart the lines are drawn up, and what lies between two platoons, in feet. */
const APART = 60;
const BETWEEN = 10;
const FEET_PER_SQUARE = 5;
/** The finest a body's square is drawn, in squares of the map. */
const FINE = Object.freeze({ step: 0.1, min: 0.3 });
const FLAG_ICON = "icons/svg/tower-flag.svg";

/** What a token of a skirmish is, null for any other token. */
export const markOf = (/** @type {unknown} */ token) => /** @type {Mark | null} */ ((/** @type {{flags?: Record<string, Record<string, unknown> | undefined>} | null} */ (token))?.flags?.[MODULE_ID]?.[FLAG] ?? null);

export const sceneOf = (/** @type {FightItem} */ { system }) => /** @type {Scene | null} */ (/** @type {unknown} */ (game.scenes.get(system.skirmish.sceneId) ?? null));

/** Every token of a fight on its map. */
export const tokensIn = (/** @type {FightItem} */ item) => /** @type {Body[]} */ (/** @type {unknown} */ ([...(sceneOf(item)?.tokens ?? [])].filter((token) => markOf(token)?.fight === item.id)));

/**
 * The tokens of one platoon, its bodies from the front rank back: a map keeps its tokens in no order.
 * @param {FightItem} item
 * @param {string} id
 */
export function platoonTokens(item, id) {
  const all = tokensIn(item).filter((token) => markOf(token)?.platoon === id);
  const bodies = all.filter((token) => markOf(token)?.role === "body").toSorted((a, b) => (markOf(a)?.at ?? 0) - (markOf(b)?.at ?? 0));
  return { standard: all.find((token) => markOf(token)?.role === "standard") ?? null, bodies, up: bodies.filter((token) => !bodyDown(token)) };
}

/**
 * How many of a platoon still stand: those on the map, or all of them before it is laid out.
 * @param {FightItem} item
 * @param {Platoon} unit
 */
export function standing(item, unit) {
  const { bodies, up } = platoonTokens(item, unit.id);
  return bodies.length > 0 ? up.length : unit.men ?? 0;
}

/** The token of somebody who fights in it themselves. */
export const tokenOfPerson = (/** @type {FightItem} */ item, /** @type {string} */ uuid) => tokensIn(item).find((token) => markOf(token)?.role !== "body" && (token.actor?.uuid === uuid || token.baseActor?.uuid === uuid)) ?? null;

const pixelsPerFoot = (/** @type {Scene} */ scene) => {
  const feet = sceneFeetPerPixel(/** @type {never} */ (scene));
  return feet > 0 ? 1 / feet : 0;
};

export const groundOf = (/** @type {Platoon} */ unit) => gridOf(skirmishTables().formations.find(({ id }) => id === unit.formation), unit, unit.size === "man" ? FEET_PER_SQUARE : FEET_PER_SQUARE * 2);

/** Where a standard-bearer stands and which way it faces. */
export function standOf(/** @type {Body} */ standard) {
  return { ...tokenCentre(/** @type {never} */ (standard)), rotation: settled(standard).rotation };
}

/* ------------------------- laying them out ------------------------- */

/** Where those who go with a platoon stand: at its ends, right and left by turns. */
const besides = (/** @type {number} */ front, /** @type {number} */ at) => ({ x: (at % 2 === 0 ? 1 : -1) * (front / 2 + FEET_PER_SQUARE * (Math.floor(at / 2) + HALF)), y: FEET_PER_SQUARE / 2 });

/** The change that puts a token's middle at a point, facing the platoon's way. */
const putAt = (/** @type {Body} */ token, /** @type {Point} */ centre, /** @type {number} */ rotation) => ({ _id: token.id, ...tokenCorner(centre, /** @type {never} */ (token), token.parent), rotation });

/**
 * Write where tokens stand, past walls and without a walk.
 * @param {Scene} scene
 * @param {{_id: string | null, x: number, y: number, rotation: number}[]} moves
 */
async function put(scene, moves) {
  const movement = Object.fromEntries(moves.map(({ _id }) => [_id ?? "", { method: "api", autoRotate: false, showRuler: false, constrainOptions: { ignoreWalls: true, ignoreCost: true } }]));
  if (moves.length > 0) await scene.updateEmbeddedDocuments("Token", /** @type {never} */ (moves), /** @type {never} */ ({ [LAID]: true, movement }));
}

/**
 * Close a platoon's ranks about where its standard-bearer stands, or about a new stand. Those down lie where they fell.
 * @param {FightItem} item
 * @param {Platoon} unit
 * @param {Stand} [to]
 */
export async function layOut(item, unit, to) {
  const { standard, up } = platoonTokens(item, unit.id);
  if (!standard) return;
  const scene = standard.parent;
  const pixels = pixelsPerFoot(scene);
  const stand = to ?? standOf(standard);
  const ground = groundOf(unit);
  const at = (/** @type {Point} */ place) => onMap(stand, stand.rotation, place, pixels);
  const places = placesOf(ground, up.length);
  const people = attachedTo([unit]).flatMap((uuid) => tokenOfPerson(item, uuid) ?? []);
  await put(scene, [
    ...(to ? [putAt(standard, stand, stand.rotation)] : []),
    ...up.map((token, i) => putAt(token, at(places[i] ?? { x: 0, y: 0 }), stand.rotation)),
    ...people.map((token, i) => putAt(token, at(besides(ground.front, i)), stand.rotation)),
  ]);
}

/**
 * How far a platoon's front is from the nearest of another, in feet, and which way that lies.
 * @param {FightItem} item
 * @param {string} id
 * @param {string} against
 */
export function wayTo(item, id, against) {
  const { standard } = platoonTokens(item, id);
  const foes = platoonTokens(item, against).up;
  if (!standard || foes.length === 0) return null;
  const from = standOf(standard);
  const pixels = pixelsPerFoot(standard.parent);
  const near = foes.map((token) => {
    const middle = tokenCentre(/** @type {never} */ (token));
    return { middle, feet: (Math.hypot(middle.x - from.x, middle.y - from.y) - tokenSize(/** @type {never} */ (token)).w / 2) / pixels };
  }).toSorted((a, b) => a.feet - b.feet)[0];
  return near ? { from, feet: Math.max(0, near.feet), rotation: facing(from, near.middle), pixels } : null;
}

/**
 * March a platoon towards another, up to it and no further, or away from it.
 * @param {FightItem} item
 * @param {Platoon} unit
 * @param {{against: string, feet: number, away?: boolean, turn?: boolean}} how `turn` whether one that goes away turns its back
 * @returns {Promise<number>} how many feet it went
 */
export async function march(item, unit, { against, feet, away = false, turn = false }) {
  const way = wayTo(item, unit.id, against);
  if (!way) return 0;
  const went = away ? feet : Math.min(feet, way.feet);
  const back = (way.rotation + NORTH) % CIRCLE;
  const stand = onMap(way.from, away ? back : way.rotation, { x: 0, y: -went }, way.pixels);
  await layOut(item, unit, { ...stand, rotation: away && turn ? back : way.rotation });
  return went;
}

/* ------------------------- making and taking off ------------------------- */

const flagged = (/** @type {Mark} */ mark) => ({ [MODULE_ID]: { [FLAG]: mark, [FLAG_FOOTPRINT_LOCK]: true } });

/** @typedef {{actor: Actor.Stored | null, name: string, delta: object | null}} Maker */

/**
 * The bodies a platoon puts on the map: those its group keeps a record of first, each with its own wounds and gear, and plain ones for the rest.
 * @param {Platoon} unit
 * @param {Map<string, number>} drawn how many records of each body of troops are spoken for
 * @returns {Promise<Maker[]>}
 */
async function makersOf(unit, drawn) {
  const men = unit.men ?? 0;
  const source = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (personOf(unit.uuid)));
  if (!source) return Array.from({ length: men }, () => ({ actor: null, name: unit.name, delta: null }));
  if (!isGroupActor(/** @type {never} */ (source))) {
    const own = source.pack ? /** @type {Actor.Stored} */ (await game.actors.importFromCompendium(/** @type {never} */ (game.packs.get(source.pack)), source.id)) : source;
    return Array.from({ length: men }, (_, at) => ({ actor: own, name: men > 1 ? `${source.name} #${at + 1}` : source.name, delta: null }));
  }
  const actor = /** @type {Actor.Stored | null} */ (await ensureBaseActor(/** @type {never} */ (source), unit.stackKey));
  const stack = /** @type {{roster?: {state: string, delta?: object}[]} | undefined} */ (/** @type {{stackOf: (key: string) => object}} */ (/** @type {unknown} */ (source.system)).stackOf(unit.stackKey));
  const from = drawn.get(unit.stackKey) ?? 0;
  const roster = (stack?.roster ?? []).filter(({ state }) => state === GROUP_STATE.materialized).slice(from, from + men);
  drawn.set(unit.stackKey, from + men);
  return Array.from({ length: men }, (_, at) => {
    const member = roster[at];
    return { actor, name: member ? String(memberName(/** @type {never} */ (stack), member)) : `${unit.name} #${at + 1}`, delta: member?.delta ?? null };
  });
}

/**
 * One body's token.
 * @param {Maker} maker
 * @param {Mark} mark
 * @param {object} over
 */
async function tokenFor({ actor, name, delta }, mark, over) {
  const data = actor ? /** @type {Record<string, unknown>} */ (/** @type {{toObject: () => object}} */ (/** @type {unknown} */ (await actor.getTokenDocument())).toObject()) : {};
  delete data["_id"];
  return foundry.utils.mergeObject(data, { name, actorLink: false, ...(delta ? { delta: foundry.utils.deepClone(delta) } : {}), ...over, flags: flagged(mark) });
}

/**
 * Put one platoon on the map.
 * @param {FightItem} item
 * @param {Platoon} unit
 * @param {{scene: Scene, stand: Stand, disposition: number, drawn: Map<string, number>}} on
 * @returns {Promise<string>} its standard-bearer's id
 */
async function raise(item, unit, { scene, stand, disposition, drawn }) {
  const pixels = pixelsPerFoot(scene);
  const cell = scene.grid.size;
  const ground = groundOf(unit);
  const side = tokenSpan(Math.min(ground.file, ground.rank), cell / pixels, FINE);
  const places = placesOf(ground, unit.men ?? 0);
  const at = (/** @type {Point} */ place, /** @type {number} */ wide) => {
    const middle = onMap(stand, stand.rotation, place, pixels);
    return { x: middle.x - (wide * cell) / 2, y: middle.y - (wide * cell) / 2, width: wide, height: wide, rotation: stand.rotation, disposition };
  };
  const makers = await makersOf(unit, drawn);
  const made = await Promise.all(makers.map(async (maker, i) => ({ kept: maker.delta !== null, data: await tokenFor(maker, { fight: item.id, platoon: unit.id, role: "body", made: true, at: i }, { ...at(places[i] ?? { x: 0, y: 0 }, side), displayName: CONST.TOKEN_DISPLAY_MODES.NONE }) })));
  const bearer = { name: unit.name, texture: { src: FLAG_ICON }, displayName: CONST.TOKEN_DISPLAY_MODES.NONE, ...at({ x: 0, y: 0 }, tokenSpan(FEET_PER_SQUARE, cell / pixels, FINE)), sort: 1, flags: flagged({ fight: item.id, platoon: unit.id, role: "standard", made: true }) };
  const create = async (/** @type {object[]} */ rows, options = {}) => (rows.length > 0 ? /** @type {Body[]} */ (/** @type {unknown} */ (await scene.createEmbeddedDocuments("Token", /** @type {never} */ (rows), /** @type {never} */ (options)))) : []);
  // The system throws the hit points of each creature it is handed, but for those whose record has its own.
  await create(made.filter(({ kept }) => kept).map(({ data }) => data), { [KEEP_HIT_POINTS_OPTION]: true });
  await create(made.filter(({ kept }) => !kept).map(({ data }) => data));
  const [standard] = await create([bearer]);
  return standard?.id ?? "";
}

/**
 * The token somebody already has on a map: the very one named, and of several made from one creature the nearest to where they would stand, for a map keeps its tokens in no order.
 * @param {Scene} scene
 * @param {{uuid: string, id: string | null}} who
 * @param {Point} middle
 */
function theirOwn(scene, { uuid, id }, middle) {
  const all = /** @type {Body[]} */ (/** @type {unknown} */ ([...scene.tokens]));
  const far = (/** @type {Body} */ token) => {
    const { x, y } = tokenCentre(/** @type {never} */ (token));
    return Math.hypot(x - middle.x, y - middle.y);
  };
  const nearest = (/** @type {Body[]} */ some) => some.toSorted((a, b) => far(a) - far(b))[0];
  return nearest(all.filter(({ actor }) => actor?.uuid === uuid)) ?? nearest(all.filter((token) => token.actorId === id && !markOf(token)));
}

/**
 * Put somebody who fights for themselves on the map, or take up the token they have there.
 * @param {FightItem} item
 * @param {string} uuid
 * @param {{scene: Scene, middle: Point, rotation: number, disposition: number, platoon: string}} on `platoon` whom they go with, "" for one who is free
 */
async function placePerson(item, uuid, { scene, middle, rotation, disposition, platoon }) {
  const actor = /** @type {Actor.Stored | null} */ (/** @type {unknown} */ (personOf(uuid)));
  if (!actor) return null;
  const here = theirOwn(scene, { uuid, id: actor.id }, middle);
  const mark = { fight: item.id, platoon, role: /** @type {"with" | "free"} */ (platoon ? "with" : "free"), made: !here };
  if (here) {
    await here.update(/** @type {never} */ ({ flags: { [MODULE_ID]: { [FLAG]: mark } } }), /** @type {never} */ ({ [LAID]: true }));
    return here;
  }
  const own = actor.pack ? /** @type {Actor.Stored} */ (await game.actors.importFromCompendium(/** @type {never} */ (game.packs.get(actor.pack)), actor.id)) : actor;
  const token = /** @type {unknown} */ (await own.getTokenDocument(/** @type {never} */ ({ disposition, rotation, flags: { [MODULE_ID]: { [FLAG]: mark } } }), /** @type {never} */ ({ parent: scene })));
  const [made] = await scene.createEmbeddedDocuments("Token", /** @type {never} */ ([{ .../** @type {{toObject: () => object}} */ (token).toObject(), ...tokenCorner(middle, /** @type {never} */ (token), /** @type {never} */ (scene)) }]));
  return made ?? null;
}

/** Bring somebody into a skirmish that is under way: behind a platoon of their side, or in the middle of the view. */
export async function joinGround(/** @type {FightItem} */ item, /** @type {string} */ uuid, /** @type {import("./skirmish.mjs").SideKey} */ side) {
  const scene = sceneOf(item);
  if (!scene) return null;
  const unit = sideNow(item.system, side).platoons.find(({ id }) => platoonTokens(item, id).standard);
  const { standard = null } = unit ? platoonTokens(item, unit.id) : {};
  const rotation = standard?.rotation ?? (side === "ours" ? NORTH : SOUTH);
  const middle = unit && standard ? onMap(standOf(standard), rotation, { x: 0, y: groundOf(unit).depth + BETWEEN }, pixelsPerFoot(scene)) : middleOf(scene);
  return placePerson(item, uuid, { scene, middle, rotation, disposition: side === "ours" ? CONST.TOKEN_DISPOSITIONS.FRIENDLY : CONST.TOKEN_DISPOSITIONS.HOSTILE, platoon: "" });
}

/** Whether a map is drawn at a scale a platoon can stand on. */
export const fits = (/** @type {Scene | null} */ scene) => scene !== null && pixelsPerFoot(scene) * FEET_PER_SQUARE >= 1;

/** @typedef {{side: import("./skirmish.mjs").SideKey, tokenId: string, uuid: string}} Fighter one who has a turn of their own */

/**
 * Stand those who fight free behind their side's platoons, the rear farthest back.
 * @param {FightItem} item
 * @param {string[]} people
 * @param {{scene: Scene, line: Point, side: import("./skirmish.mjs").SideKey, disposition: number, deep: number, rear: Set<string>}} on
 * @returns {Promise<Fighter[]>}
 */
async function standFree(item, people, { scene, line, side, disposition, deep, rear }) {
  const rotation = side === "ours" ? NORTH : SOUTH;
  /** @type {Fighter[]} */
  const stood = [];
  for (const [n, uuid] of people.entries()) {
    const place = { x: (n - (people.length - 1) / 2) * BETWEEN, y: deep + BETWEEN * (rear.has(uuid) ? REAR : 1) };
    const token = await placePerson(item, uuid, { scene, middle: onMap(line, rotation, place, pixelsPerFoot(scene)), rotation, disposition, platoon: "" });
    if (token?.id) stood.push({ side, uuid, tokenId: token.id });
  }
  return stood;
}

/** Where the lines are drawn up about: the middle of the view, or of a map not in view. */
function middleOf(/** @type {Scene} */ scene) {
  const { rect } = /** @type {{rect: {center: Point}}} */ (/** @type {unknown} */ (scene.dimensions));
  const { pivot = rect.center } = canvas.scene?.id === scene.id ? canvas.stage ?? {} : {};
  return { x: pivot.x, y: pivot.y };
}

/**
 * Draw both sides up about the middle of the view, ours to the south.
 * @param {FightItem} item
 * @param {Scene} scene
 * @param {readonly {uuid: string, rear: boolean}[]} heroes the expedition's own people
 * @returns {Promise<{standards: Record<string, string>, fighters: Fighter[]}>}
 */
export async function drawUp(item, scene, heroes) {
  const pixels = pixelsPerFoot(scene);
  const middle = middleOf(scene);
  /** @type {Record<string, string>} */
  const standards = {};
  /** @type {Fighter[]} */
  const fighters = [];
  for (const side of SIDES) {
    const ours = side === "ours";
    const rotation = ours ? NORTH : SOUTH;
    const disposition = ours ? CONST.TOKEN_DISPOSITIONS.FRIENDLY : CONST.TOKEN_DISPOSITIONS.HOSTILE;
    const { platoons, singles, commander } = sideNow(item.system, side);
    const line = onMap(middle, rotation, { x: 0, y: APART / 2 }, pixels);
    const grounds = platoons.map(groundOf);
    const wide = grounds.reduce((sum, { front }) => sum + front + BETWEEN, 0 - BETWEEN);
    const deep = Math.max(0, ...grounds.map(({ depth }) => depth));
    /** @type {Map<string, number>} */
    const drawn = new Map();
    let left = 0 - wide / 2;
    for (const [i, unit] of platoons.entries()) {
      const front = grounds[i]?.front ?? 0;
      const stand = { ...onMap(line, rotation, { x: left + front / 2, y: 0 }, pixels), rotation };
      standards[unit.id] = await raise(item, unit, { scene, stand, disposition, drawn });
      for (const [n, uuid] of attachedTo([unit]).entries()) {
        const token = await placePerson(item, uuid, { scene, middle: onMap(stand, rotation, besides(front, n), pixels), rotation, disposition, platoon: unit.id });
        if (token?.id && uuid === commander?.uuid) fighters.push({ side, uuid, tokenId: token.id });
      }
      left += front + BETWEEN;
    }
    const taken = new Set(attachedTo(platoons));
    const people = [...new Set([commander?.uuid ?? "", ...(ours ? heroes.map(({ uuid }) => uuid) : []), ...singles.map(({ uuid }) => uuid)])].filter((uuid) => uuid && !taken.has(uuid));
    fighters.push(...await standFree(item, people, { scene, line, side, disposition, deep, rear: new Set(heroes.filter((hero) => hero.rear).map(({ uuid }) => uuid)) }));
  }
  return { standards, fighters };
}

/**
 * Take a fight's own tokens off its map, and let those who stood there before stay. A map that is being deleted takes them with it.
 * @param {FightItem} item
 */
export async function clearGround(item) {
  const scene = sceneOf(item);
  const all = tokensIn(item);
  if (!scene || all.length === 0 || isSceneLeaving(scene.id)) return;
  const gone = all.filter((token) => markOf(token)?.made);
  const stay = all.filter((token) => !gone.includes(token));
  if (stay.length > 0) await scene.updateEmbeddedDocuments("Token", /** @type {never} */ (stay.map(({ id }) => ({ _id: id, [`flags.${MODULE_ID}.${FLAG}`]: unset() }))), /** @type {never} */ ({ [LAID]: true }));
  if (gone.length > 0) await scene.deleteEmbeddedDocuments("Token", /** @type {never} */ (gone.map(({ id }) => id)));
}

/**
 * Move a platoon's bodies when its standard-bearer is dragged or turned.
 * @param {unknown} moved
 * @param {Record<string, unknown>} changed
 * @param {Record<string, unknown>} options
 */
export function onStandardMoved(moved, changed, options) {
  const token = /** @type {Body} */ (moved);
  const mark = markOf(token);
  if (options[LAID] || mark?.role !== "standard" || !game.user.isActiveGM || ["x", "y", "rotation"].every((key) => !(key in changed))) return null;
  const item = /** @type {FightItem | undefined} */ (/** @type {unknown} */ (game.items.get(mark.fight)));
  const unit = item && platoonOf(item.system, mark.platoon)?.unit;
  return item && unit ? layOut(item, unit) : null;
}

/** Whether a row of a fight stands on the map as a platoon. */
export const onGround = (/** @type {Platoon} */ unit) => !alone(unit) && unit.standard !== "";

/** Set what a platoon stands in after a hand changed it, and draw its ranks anew. */
export async function reform(/** @type {FightItem} */ item, /** @type {string} */ id, /** @type {Partial<Platoon>} */ change) {
  await writePlatoons(item, { [id]: change });
  const unit = platoonOf(item.system, id)?.unit;
  if (unit && onGround(unit)) await layOut(item, unit);
}

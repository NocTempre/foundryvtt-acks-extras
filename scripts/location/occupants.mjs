/* global game, canvas, Actor, foundry, fromUuid, ui */
/**
 * A place's occupants on the map: the creatures and people its roster holds, put on the
 * viewed scene as tokens and taken off it again. The rules are `occupants-logic.mjs`; this
 * file reads the documents and writes.
 *
 * Creature rows become stacks of ONE group per place (`occupantsGroup`, found by the
 * `occupantsOf` flag on the group), made when the first is placed and made the way a lair
 * rolls its one: the rows leave the roster and the group's row takes their place in one
 * write, and calls for one place run one at a time. A stack goes out through the group's
 * own `deploy` and comes back through its `recall`, so what the group already does (a body
 * is out once, keeps its hit points and wounds, is counted dead when it falls) holds for a
 * room. A person (a character, or a creature whose prototype token is linked) is a token of
 * its own world actor, flagged `occupantOf`. A group row already on the roster (a lair's, a
 * billeted unit's) goes out per stack through its own group.
 *
 * Only Foundry's own gates apply: the place's ownership and the right to create a token to
 * place, the right to create an actor where a group or a base is made, and the group's
 * ownership and the right to delete a token to recall.
 */
import { MODULE_ID } from "./constants.mjs";
import { createEncounterGroup } from "../lib/group-encounter.mjs";
import { addStack, canDeploy, deploy, deployedBodies, ensureBaseActor, isGroupActor, materializeMembers, recall } from "../lib/group.mjs";
import { bodyDown } from "../lib/hp-logic.mjs";
import { isShelved } from "../lib/lair-logic.mjs";
import { SQUARE_BOUND, floorInView, freeSquaresFrom, layOut, sceneGrid } from "../lib/body-placement.mjs";
import { occupantRow, visibleOccupants } from "../lib/place.mjs";
import { isLocation } from "../lib/place-kind.mjs";
import { regionRings } from "../lib/regions.mjs";
import { importPerson, worldPersonOf } from "../lib/world-person.mjs";
import { docOf, elementOf, makeLoc } from "../lib/util.mjs";
import { regionOnScene, sceneOfLocation } from "./scene-link.mjs";
import {
  ANCHOR,
  OCCUPANTS_FLAG,
  PERSON_FLAG,
  SIDE_OWN,
  anchorKey,
  checkPicks,
  groupRowTerms,
  parseAnchor,
  placeRefusal,
  planCreature,
  stackTerms,
  rosterAfter,
  rowKind,
  rowView,
  stackFigures,
} from "./occupants-logic.mjs";
import { keyedLanes } from "../lib/lanes.mjs";
import { notifyGuidance } from "../lib/notify.mjs";

export { ANCHOR, SIDE_OWN, anchorKey, hpFigures, parseAnchor } from "./occupants-logic.mjs";

const OUT_PREFIX = "ACKS-LOCATION.out";
const say = makeLoc(OUT_PREFIX);

/** The place's roster as plain rows. */
const storedRoster = (place) => (place?.system?.roster ?? []).map((r) => r.toObject?.() ?? r);

/** Whether an actor is a person: a character, or a creature whose prototype token is linked. */
const isPerson = (actor) => Boolean(actor) && (actor.type === "character" || actor.prototypeToken?.actorLink === true);

/**
 * The group that holds a place's occupants, or null before the first creature row is placed.
 * @param {Actor} place
 * @returns {Actor|null}
 */
export function occupantsGroup(place) {
  if (!place?.uuid) return null;
  return [...(game.actors ?? [])].find((a) => isGroupActor(a) && a.flags?.[MODULE_ID]?.[OCCUPANTS_FLAG] === place.uuid) ?? null;
}

/* -------------------------------------------- */
/*  The map: grid, anchors, squares              */
/* -------------------------------------------- */

/**
 * Where a place's occupants can be put on a scene: its own pins (every token of the place,
 * hidden ones too), its Region, the whole map where the place is the scene, and always the
 * middle of the seat's view. Each is `{key, kind, tokenId?, regionId?}`; `key` is what
 * `placeOccupants` takes as its anchor. A place with only the last has no pin on this map.
 * @param {Actor} place
 * @param {Scene} scene
 * @returns {{key: string, kind: string, tokenId?: string, regionId?: string}[]}
 */
export function anchorsOf(place, scene) {
  if (!place || !scene) return [];
  const out = [...(scene.tokens ?? [])]
    .filter((t) => t.actorId === place.id)
    .map((t) => ({ key: anchorKey(ANCHOR.pin, t.id), kind: ANCHOR.pin, tokenId: t.id }));
  const region = regionOnScene(place, scene);
  if (region) out.push({ key: anchorKey(ANCHOR.region), kind: ANCHOR.region, regionId: region.id });
  if (sceneOfLocation(place)?.id === scene.id) out.push({ key: anchorKey(ANCHOR.map), kind: ANCHOR.map });
  out.push({ key: anchorKey(ANCHOR.view), kind: ANCHOR.view });
  return out;
}

/**
 * The scenes that hold a pin of the place, for the words that say it has none on the one in view.
 * @param {Actor} place
 * @returns {Scene[]}
 */
export function pinScenes(place) {
  return [...(game.scenes ?? [])].filter((s) => [...s.tokens].some((t) => t.actorId === place?.id));
}

/**
 * A point inside a Region, nearest its middle: the middle of its outline's box where that is inside, else the nearest sample of the box one square apart.
 * Core's `RegionDocument#spawnTokens` with `placement: "center"` is not a substitute: it needs a token the seat owns and the right to create one,
 * is async, throws for a Region on several levels, and where its centroid lies outside the Region (a bent room) picks a random square.
 * This read is sync, deterministic and answers for every seat.
 */
function insideRegion(region, gs, elevation) {
  const rings = regionRings(region);
  const xs = rings.flatMap((r) => r.filter((_, i) => i % 2 === 0));
  const ys = rings.flatMap((r) => r.filter((_, i) => i % 2 === 1));
  if (!xs.length) return null;
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const mid = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const holds = (p) => region.testPoint({ ...p, elevation });
  if (holds(mid)) return mid;
  let best = null;
  const step = Math.max(gs / 2, (maxX - minX) / 80);
  for (let x = minX; x <= maxX; x += step) {
    for (let y = minY; y <= maxY; y += step) {
      const d = (x - mid.x) ** 2 + (y - mid.y) ** 2;
      if ((!best || d < best.d) && holds({ x, y })) best = { x, y, d };
    }
  }
  return best ? { x: best.x, y: best.y } : null;
}

/**
 * The level a Region stands on and the height of its floor.
 * @param {import("../lib/scene-place.mjs").PlaceRegion} region
 */
function floorOf({ levels, parent }) {
  const [level = null] = levels;
  const { levels: floors } = /** @type {{levels?: Map<string, {elevation?: {bottom?: number | null}}>}} */ (/** @type {unknown} */ (parent ?? {}));
  return { level, elevation: floors?.get(level ?? "")?.elevation?.bottom ?? 0 };
}

/**
 * What an anchor reads on a scene: the grid, the cell the fill starts from, the Region that holds
 * it or whose squares go first (`home`), the level and elevation bodies are put at, and the pin's own cell. Null where the anchor
 * names nothing on this scene.
 */
function readAnchor(place, scene, key) {
  const { kind, id } = parseAnchor(key);
  const grid = sceneGrid(scene);
  const view = { grid, region: null, level: null, elevation: 0, last: null };
  if (kind === ANCHOR.pin) {
    const token = scene.tokens.get(id);
    if (!token || token.actorId !== place.id) return null;
    const pin = grid.cellAt(token.getCenterPoint());
    const at = { ...view, level: token.level ?? null, elevation: token.elevation ?? 0, last: grid.key(pin) };
    // A map prints a small room's number beside it, so its pin can stand outside: the bodies still start in the room.
    const home = regionOnScene(place, scene);
    const floor = home && floorOf(home);
    const inside = floor && (floor.level === null || floor.level === at.level) ? insideRegion(home, grid.gs, at.elevation) : null;
    if (!inside) return { ...at, start: pin };
    const start = home.testPoint({ ...grid.centre(pin), elevation: Number(at.elevation) }) ? pin : grid.cellAt(inside);
    return { ...at, start, home };
  }
  if (kind === ANCHOR.region) {
    const region = regionOnScene(place, scene);
    if (!region) return null;
    const floor = floorOf(region);
    const point = insideRegion(region, grid.gs, floor.elevation);
    return point ? { ...view, start: grid.cellAt(point), region, ...floor } : null;
  }
  if (kind === ANCHOR.map) {
    const rect = scene.dimensions?.sceneRect;
    if (sceneOfLocation(place)?.id !== scene.id || !rect) return null;
    return { ...view, start: grid.cellAt({ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }) };
  }
  const pivot = canvas?.scene?.id === scene.id ? canvas.stage?.pivot : null;
  const rect = scene.dimensions?.sceneRect;
  const at = pivot ?? { x: (rect?.x ?? 0) + (rect?.width ?? scene.width ?? 0) / 2, y: (rect?.y ?? 0) + (rect?.height ?? scene.height ?? 0) / 2 };
  return { ...view, ...(pivot ? floorInView() : {}), start: grid.cellAt({ x: at.x, y: at.y }) };
}

/**
 * How many squares are free round an anchor, for the line that says whether the bodies fit.
 * @param {Actor} place
 * @param {Scene} scene
 * @param {string} anchor an `anchorsOf` key
 * @returns {{free: number, bound: boolean}|null} `bound` is true where the fill stopped at its limit; null where the anchor names nothing here
 */
export function freeSquares(place, scene, anchor) {
  const read = place && scene ? readAnchor(place, scene, anchor) : null;
  if (!read) return null;
  const free = freeSquaresFrom(scene, read).length;
  return { free, bound: free >= SQUARE_BOUND };
}

/* -------------------------------------------- */
/*  What the window reads                        */
/* -------------------------------------------- */

/** Whether a deployed record's token stands on the scene, and whether it is down (`bodyDown`). */
const tokenReads = (scene) => ({
  here: (m) => Boolean(scene) && docOf(m.tokenUuid)?.parent?.id === scene.id,
  down: (m) => Boolean(bodyDown(docOf(m.tokenUuid))),
});

/** The scene a person's token stands on, by name: the viewed one first, else any. "" where it stands on none. */
function sceneOfPerson(world, viewed) {
  if (!world) return "";
  const holds = (s) => [...s.tokens].some((t) => t.actorId === world.id);
  const scene = viewed && holds(viewed) ? viewed : [...(game.scenes ?? [])].find(holds);
  return scene?.name ?? "";
}

/**
 * What the occupants window reads of a place: its roster rows as the seat sees them (a row hidden
 * from Players only to a seat that placed it), each with the index it stands at in the stored roster,
 * which `placeOccupants` takes back; a group row's stacks with what each has living, out here,
 * elsewhere, down and fallen; how many bodies are out on the scene and how many of them are down,
 * which is what the Recall button and its warning read.
 * @param {Actor} place
 * @param {object} [options]
 * @param {Scene|null} [options.scene] the scene in view
 * @param {boolean} [options.isGM]
 * @param {string[]} [options.ownedUuids] uuids of the seat's own actors, for a row it placed itself
 * @returns {Promise<{shelved: boolean, group: string, rows: object[], out: number, down: number}>}
 *   a row is `rowView`'s, plus `stacks` of `{group, key, label, img, living, out, here, elsewhere, down, fallen, available, ticked}` on a group row
 */
export async function occupantsState(place, { scene = null, isGM = game.user?.isGM, ownedUuids = [] } = {}) {
  const indexed = storedRoster(place).map((row, i) => ({ ...row, _i: i }));
  const reads = tokenReads(scene);
  const rows = [];
  let out = 0;
  let down = 0;
  for (const row of visibleOccupants(indexed, { isGM, ownedUuids })) {
    const actor = await fromUuid(row.uuid).catch(() => null);
    const kind = rowKind({ missing: !actor, isGroup: isGroupActor(actor), person: isPerson(actor) });
    const stacks
      = kind === "group"
        ? (actor.system.toObject().stacks ?? []).map((s) => {
            const figures = stackFigures(s, reads);
            out += figures.here;
            down += figures.down;
            return { group: actor.uuid, key: s.key, label: s.template?.label ?? "", img: s.template?.snapshot?.img ?? "", ...figures, ticked: figures.available > 0 };
          })
        : [];
    rows.push(rowView(row, row._i, { kind, onScene: kind === "person" ? sceneOfPerson(worldPersonOf(actor), scene) : "", stacks }));
  }
  if (scene) out += [...scene.tokens].filter((t) => t.getFlag(MODULE_ID, PERSON_FLAG) === place.uuid && (isGM || !t.hidden)).length;
  return { shelved: isShelved(place), group: occupantsGroup(place)?.uuid ?? "", rows, out, down };
}

/**
 * A stack's figures as the line the window and the place sheet read, parts joined by a middle dot.
 * @param {{living: number, here: number, down: number, elsewhere: number, fallen: number}} figures a `stacks` entry of `occupantsState`
 * @param {object} [options]
 * @param {boolean} [options.short] the living and the fallen only, for the sheet, which tags what is out on the group's own row
 * @returns {string}
 */
export function stackWords(figures, { short = false } = {}) {
  const { living, here, down, elsewhere, fallen } = figures;
  const parts = [fallen && !short ? say("stateLivingOf", { n: living, total: living + fallen }) : say("stateLiving", { n: living })];
  if (!short) {
    if (here) parts.push(say("stateOut", { n: here }));
    if (down) parts.push(say("stateDown", { n: down }));
    if (elsewhere) parts.push(say("stateElsewhere", { n: elsewhere }));
  }
  if (fallen) parts.push(say("stateFallen", { n: fallen }));
  return parts.join(" · ");
}

/* -------------------------------------------- */
/*  Placing                                      */
/* -------------------------------------------- */

/** Each place's placements and recalls, which run one at a time. */
const placeQueues = keyedLanes();

/** Run `work` after what is queued for a place. */
function queued(place, work) {
  return placeQueues(place?.uuid ?? "", work);
}

/** The words of a refusal, said as a notice; the reasons without words are answered and left unsaid. */
function refuse(reason) {
  const words = { shelved: say("shelved"), notOwner: say("noOwner"), noScene: game.i18n.localize("ACKS-LIB.group.warn.noScene"), noTokenCreate: say("noTokenCreate"), noActorCreate: say("noActorCreate") }[reason];
  if (words) notifyGuidance("warn", words);
  return { ok: false, reason };
}

/** A token's size in squares, from an actor's prototype token. */
const sizeOf = (actor) => ({ w: actor?.prototypeToken?.width ?? 1, h: actor?.prototypeToken?.height ?? 1 });

/**
 * Put ticked occupants of a place on a scene. Picks name roster rows by their stored index and the
 * uuid read there (the roster may have moved since the window drew), or a stack of a group:
 * `{row, uuid, count, hp}` for a creature row (becomes a stack of the place's group, `count` of it
 * going out; `hp` replaces the printed hit points, an empty list meaning hit dice) or a person
 * (`count` unused), and `{group, stack, count}` for a stack of the place's group or of a group
 * on its roster. A second press places only what is not already out, so no body stands twice.
 * Calls for one place run one at a time.
 *
 * @param {Actor} place a world place
 * @param {object} options
 * @param {Scene} options.scene
 * @param {object[]} options.picks
 * @param {string} options.anchor an `anchorsOf` key
 * @param {boolean} [options.hidden] tokens are made hidden
 * @param {string|number} [options.side] `SIDE_OWN` keeps each prototype token's own; else a `CONST.TOKEN_DISPOSITIONS` value
 * @returns {Promise<{ok: boolean, reason?: string, placed?: number, shared?: number, group?: Actor|null, skipped?: {pick: object, reason: string}[]}>}
 *   `reason` is `shelved`, `noScene`, `notOwner`, `noTokenCreate`, `noActorCreate`, `stale`, `anchor` or `nothing`;
 *   `shared` counts bodies that found no free square and share one. A `skipped` reason is `missing`, `group`,
 *   `notOwned`, `notOwner`, `noActorCreate`, `failed` or `onScene` (a person is one body, and has a token on the scene)
 */
export function placeOccupants(place, options) {
  return queued(place, () => placeOnce(place, options));
}

async function placeOnce(place, { scene, picks, anchor, hidden = true, side = SIDE_OWN }) {
  const gate = placeRefusal({ shelved: isShelved(place), scene: Boolean(scene), owner: Boolean(place?.isOwner), tokenCreate: Boolean(game.user.can("TOKEN_CREATE")) });
  if (gate) return refuse(gate);
  const stored = storedRoster(place);
  const checked = checkPicks(stored, picks);
  if (!checked.ok) return { ok: false, reason: checked.reason };
  const read = readAnchor(place, scene, anchor);
  if (!read) return { ok: false, reason: "anchor" };

  const skipped = [];
  const canCreate = Actor.canUserCreate(game.user);
  const taken = new Set();
  const repoint = new Map();
  const people = new Set(); // ids of the world actors put out in this press
  const bodies = []; // {group, key, n, size} stacks and {person, size}
  const replaced = [];
  let group = occupantsGroup(place);
  let made = null;

  for (const pick of checked.picks) {
    if (pick.stored) {
      const row = pick.stored;
      const actor = await fromUuid(row.uuid).catch(() => null);
      const kind = rowKind({ missing: !actor, isGroup: isGroupActor(actor), person: isPerson(actor) });
      if (kind === "missing" || kind === "group") {
        skipped.push({ pick, reason: kind });
      } else if (kind === "person") {
        if (!(actor.pack ? canCreate : actor.isOwner)) skipped.push({ pick, reason: "notOwned" });
        else {
          // A person is one body: a token of it already on this scene, or put out earlier in this press, is not made again.
          const held = worldPersonOf(actor);
          if (held && (people.has(held.id) || [...scene.tokens].some((t) => t.actorId === held.id))) {
            skipped.push({ pick, reason: "onScene" });
            continue;
          }
          const world = await importPerson(place, actor);
          if (!world) skipped.push({ pick, reason: "failed" });
          else {
            people.add(world.id);
            repoint.set(pick.row, { uuid: world.uuid, name: world.name, img: world.img });
            bodies.push({ person: world, size: sizeOf(world) });
          }
        }
      } else {
        if (!canCreate) {
          skipped.push({ pick, reason: "noActorCreate" });
          continue;
        }
        if (!(actor.pack ? canCreate : actor.isOwner)) {
          skipped.push({ pick, reason: "notOwned" });
          continue;
        }
        const plan = planCreature(row, pick);
        if (!group) {
          group = made = await createEncounterGroup({ name: place.name, img: place.img ?? "", flags: { [MODULE_ID]: { [OCCUPANTS_FLAG]: place.uuid } } });
          if (!group) return { ok: false, reason: "failed" };
        }
        const key = await addStack(group, actor, stackTerms(row, plan));
        if (!key) {
          skipped.push({ pick, reason: "failed" });
          continue;
        }
        if (plan.individuate) await materializeMembers(group, key, plan.individuate, { names: plan.names, hp: plan.figures });
        taken.add(pick.row);
        replaced.push(row);
        if (plan.placed) bodies.push({ group, key, n: plan.placed });
      }
    } else {
      const holder = await fromUuid(pick.group).catch(() => null);
      const stack = holder && isGroupActor(holder) ? holder.system.stackOf(pick.stack) : null;
      if (!stack) skipped.push({ pick, reason: "missing" });
      else if (!canDeploy(holder)) skipped.push({ pick, reason: "notOwner" });
      else {
        const n = Math.min(Math.max(0, Math.floor(Number(pick.count) || 0)), stackFigures(stack).available);
        if (n) bodies.push({ group: holder, key: stack.key, n });
      }
    }
  }
  if (!bodies.length && !taken.size) {
    const barred = skipped.some((s) => s.reason === "noActorCreate");
    return { ...(barred ? refuse("noActorCreate") : { ok: false, reason: "nothing" }), skipped };
  }

  // The roster first: the stacks exist, so a later failure leaves the rows and the group agreeing.
  if (taken.size || repoint.size) {
    const terms = groupRowTerms(storedRoster(place).find((r) => r.uuid === group?.uuid) ?? null, replaced);
    await place.update({
      "system.roster": rosterAfter(storedRoster(place), {
        taken,
        repoint,
        groupUuid: group?.uuid ?? "",
        groupRow: group && taken.size ? occupantRow(group, terms) : null,
      }),
    });
  }

  // One layout for everything going out, so no two bodies take a square.
  for (const body of bodies) if (body.group) body.size = sizeOf(await ensureBaseActor(body.group, body.key));
  const sizes = bodies.flatMap((b) => Array.from({ length: b.group ? b.n : 1 }, () => b.size));
  const { positions, shared } = layOut(scene, read, sizes);
  const disposition = side === SIDE_OWN || side == null ? {} : { disposition: Number(side) };
  const at = (i) => ({ ...positions[i], hidden: Boolean(hidden), ...disposition });

  let placed = 0;
  let offset = 0;
  for (const body of bodies) {
    if (body.group) {
      const start = offset;
      const tokens = await deploy(body.group, scene, { stackKey: body.key, count: body.n, place: (i) => at(start + i) });
      placed += tokens.length;
      offset += body.n;
    } else {
      const doc = await body.person.getTokenDocument(at(offset), { parent: scene });
      const data = doc.toObject();
      delete data._id;
      data.actorLink = true;
      foundry.utils.setProperty(data, `flags.${MODULE_ID}.${PERSON_FLAG}`, place.uuid);
      placed += (await scene.createEmbeddedDocuments("Token", [data])).length;
      offset += 1;
    }
  }
  if (placed) ui.notifications.info(say("placed", { n: placed, place: place.name }));
  return { ok: true, placed, shared, group, skipped };
}

/* -------------------------------------------- */
/*  Recalling                                    */
/* -------------------------------------------- */

/**
 * Take a place's occupants off a scene: every group on its roster that this seat owns is recalled
 * from it through the group's own Recall (each body folds into its stack with its wounds, and a body
 * at zero hit points or below is counted fallen and leaves the headcount), and the place's person
 * tokens are deleted (their actors are linked, so nothing is lost). Bodies that are down come off too
 * and their goods with them: a Judge searches first.
 *
 * @param {Actor} place
 * @param {object} options
 * @param {Scene} options.scene
 * @returns {Promise<{ok: boolean, reason?: string, recalled?: number, fallen?: number, persons?: number}>}
 *   `reason` is `noScene`; `recalled` counts bodies and persons, and a seat that may not delete a token is told so by the group's own Recall
 */
export function recallOccupants(place, { scene } = {}) {
  return queued(place, () => recallOnce(place, { scene }));
}

async function recallOnce(place, { scene }) {
  if (!scene) return refuse("noScene");
  const holders = new Map();
  for (const row of storedRoster(place)) {
    const actor = await fromUuid(row.uuid).catch(() => null);
    if (isGroupActor(actor) && actor.isOwner) holders.set(actor.uuid, actor);
  }
  let recalled = 0;
  let fallen = 0;
  for (const group of holders.values()) {
    if (!deployedBodies(group, [scene]).length) continue;
    const done = await recall(group, { scene });
    recalled += done.recalled;
    fallen += done.casualties;
  }
  const persons = [...scene.tokens].filter((t) => t.getFlag(MODULE_ID, PERSON_FLAG) === place.uuid);
  if (persons.length) {
    if (game.user.can("TOKEN_DELETE")) {
      await scene.deleteEmbeddedDocuments("Token", persons.map((t) => t.id));
      recalled += persons.length;
    } else notifyGuidance("warn", game.i18n.localize("ACKS-LIB.group.warn.noTokenDelete"));
  }
  if (recalled) ui.notifications.info(say("recalled", { n: recalled, fallen }));
  return { ok: true, recalled, fallen, persons: persons.length };
}

/* -------------------------------------------- */
/*  The token HUD                                */
/* -------------------------------------------- */

/**
 * Draw the occupants button into a place token's HUD: the right column's control, drawn to a seat
 * that owns the place and where the place is one in a world with something on its roster, and never
 * twice. The handler of core's `renderTokenHUD`; the caller registers it and passes what opens the window.
 *
 * @param {object} hud the rendered HUD
 * @param {HTMLElement|object} html its root
 * @param {object} options
 * @param {(place: Actor, scene: Scene|null) => void} options.open opens the occupants window for the place and the token's scene
 * @returns {HTMLButtonElement|null} the button drawn, or null where none is
 */
export function occupantsHudButton(hud, html, { open }) {
  const token = hud?.object?.document;
  const place = token?.actor;
  const root = elementOf(html);
  if (!root || !isLocation(place) || place.pack || !place.isOwner || root.querySelector(".acks-extras-occupants-hud")) return null;
  if (!visibleOccupants(storedRoster(place), { isGM: game.user.isGM, ownedUuids: [] }).length) return null;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "control-icon acks-extras-occupants-hud";
  button.dataset.tooltip = say("hudOpen");
  button.setAttribute("aria-label", say("hudOpen"));
  button.innerHTML = '<i class="fa-solid fa-people-group" inert></i>';
  button.addEventListener("click", (event) => {
    event.preventDefault();
    open(place, token.parent ?? null);
  });
  (root.querySelector(".col.right") ?? root).appendChild(button);
  return button;
}

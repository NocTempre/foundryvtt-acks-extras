// @ts-check
/* global game, Hooks, ChatMessage, Roll, fromUuidSync */
/**
 * What crossing strewn caltrops costs (RR p. 157). The primary Judge's client
 * reads each move against the caltrops on the scene and posts one card with the
 * throws it owes; the move is never stopped. The card's record is a message flag
 * and each seat keeps the buttons it may press. A press of its button sends what the
 * board changed to that client, which throws, deals the damage and marks a
 * fallen mount, so a figure of the card is never the presser's word.
 */
import { automated, unswitched } from "../lib/automations.mjs";
import { LANG, MODULE_ID } from "./constants.mjs";
import { attackerToken } from "./attack-row.mjs";
import { areasEntered, cellsEntered, isCaltrops, speedOver, throwsOwed } from "./caltrops-logic.mjs";
import { askSeatSave, withoutHurtSave } from "./mounted-seat.mjs";
import { RULEDATA_DOC } from "./overlays/scavenged.mjs";
import { fightOf } from "../lib/actor-read.mjs";
import { speedsOf } from "../lib/capacity.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { STATUS_RUNNING } from "../lib/constants.mjs";
import { throwsAsDamage } from "../lib/dice-parts.mjs";
import { SQUARE_FEET, feetPerUnit } from "../lib/distance-units.mjs";
import { nameSeen } from "../lib/engagement.mjs";
import { statusEffectData } from "../lib/held-condition.mjs";
import { hpEligibility } from "../lib/hp-logic.mjs";
import { stackCountOf } from "../lib/item-model.mjs";
import { managedDelete } from "../lib/managed-effects.mjs";
import { riderWaivers, seatOf, seatedOn } from "../lib/mount.mjs";
import { isScattered } from "../lib/place.mjs";
import { deleteRecords } from "../lib/record-delete.mjs";
import { postToJudges, showDice } from "../lib/roll-audience.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { traceLine } from "../lib/roll-dialog.mjs";
import { executeAsGM, registerHandler, requesterOf, senderOwns } from "../lib/sockets.mjs";
import { citeOf, ensure, optTable } from "../lib/tables.mjs";
import { askThrowsWith, asksBoard, editedThrow, readEdits } from "../lib/throw-dialog.mjs";
import { autoVerdict, naturalDecidedLine, rollThrow, throwsSet } from "../lib/throws.mjs";
import { tokenCentre, tokenSize } from "../lib/token-centre.mjs";
import { isPrimaryGM, makeLoc, numOrNull } from "../lib/util.mjs";

/** @typedef {import("./caltrops-logic.mjs").CaltropsSpeed} CaltropsSpeed */

/** @typedef {import("./caltrops-logic.mjs").CaltropsThrow} CaltropsThrow */

/** @typedef {import("../lib/throw-dialog.mjs").ThrowEdits} ThrowEdits */

/** @typedef {{safeShare: number | null, target: number | null, mountThrows: number | null, extraBag: number | null, combat: string, running: string, fall: string, cite: string}} CaltropsFigures */

/** @typedef {{trace: string, total: number, target: number, clear: boolean, decided: string, changed: string}} Thrown */

/** @typedef {{uuid: string, name: string, keeps: boolean, asked: boolean}} CardRider */

/** @typedef {{recordIds: string[], hp: {uuid: string, amount: number}[]}} Written  What an Undo takes back. */

/**
 * @typedef {object} CaltropsCard
 * @property {string} subject  the creature's token, or its actor where it has none on the scene
 * @property {string} name
 * @property {CaltropsSpeed | ""} speed  "" where none could be read
 * @property {boolean} isMount
 * @property {CaltropsThrow[]} rows
 * @property {ThrowEdits} edits  what "Save changes" kept
 * @property {string | null} damage  the damage it kept, null for the speed's own
 * @property {{combat: string, running: string, fall: string, cite: string}} figures
 * @property {"asked" | "thrown" | "undone"} state
 * @property {Thrown[]} thrown
 * @property {string[]} lines
 * @property {CardRider[]} riders
 * @property {Written} written
 */

/** @typedef {Pick<TokenDocument.MovementOperation, "origin" | "passed" | "history" | "method">} Movement */

/** @typedef {Movement["origin"] & {action?: string}} Waypoint */

/** The `equipment` table of the figures. */
const CALTROPS_TABLE = "caltrops";
/** The message flag that holds a card. */
const CARD_FLAG = "caltropsCard";
/** The mark on the condition of a fallen mount: the hit points it had before the fall. */
const FELL_FLAG = "caltropsFell";
const DAMAGE_TYPES = Object.freeze(["piercing"]);
const CHARGES = Object.freeze(["charging", "countercharging", STATUS_RUNNING]);
/** The movement actions that pass over the ground, or do not cross it. */
const OFF_THE_GROUND = new Set(["blink", "burrow", "displace", "fly", "jump"]);
const HANDLER = Object.freeze({ keep: "caltropsKeep", seat: "caltropsSeat", throw: "caltropsThrow", undo: "caltropsUndo" });
const ACTION = Object.freeze({ throw: "caltropsThrow", undo: "caltropsUndo", seat: "caltropsSeat" });
const CALTROPS_PREFIX = `${LANG}.caltrops`;
const loc = makeLoc(CALTROPS_PREFIX);

/**
 * How many squares of each token's turn have had their card, so a later move of
 * the same turn asks only for the rest, and a faster one for those passed safely.
 * @type {WeakMap<object, number>}
 */
const answered = new WeakMap();

/** @type {(row: Record<string, unknown> | null, key: string) => string} */
const textOf = (row, key) => (typeof row?.[key] === "string" || typeof row?.[key] === "number" ? String(row[key]) : "");

/**
 * The imported figures, each blank where it was not read.
 * @returns {CaltropsFigures}
 */
function figuresOf() {
  const row = /** @type {Record<string, unknown> | null} */ (optTable(RULEDATA_DOC, CALTROPS_TABLE) ?? null);
  return {
    safeShare: numOrNull(row?.["safeShare"]),
    target: numOrNull(row?.["target"]),
    mountThrows: numOrNull(row?.["mountThrows"]),
    extraBag: numOrNull(row?.["extraBag"]),
    combat: textOf(row, "combat"),
    running: textOf(row, "running"),
    fall: textOf(row, "fall"),
    cite: citeOf(RULEDATA_DOC, CALTROPS_TABLE) ?? loc("cite"),
  };
}

/* -------------------------------------------- */
/*  The crossing                                 */
/* -------------------------------------------- */

/**
 * The strewn piles of a scene that hold caltrops, with the bags in each.
 * @param {Scene.Implementation} scene
 * @returns {{token: TokenDocument.Implementation, bags: number}[]}
 */
function strewnOn(scene) {
  const tokens = /** @type {TokenDocument.Implementation[]} */ (/** @type {unknown} */ (scene.tokens.contents));
  return tokens.filter(({ actor }) => isScattered(actor)).flatMap((token) => {
    const items = /** @type {Item.Implementation[]} */ (/** @type {unknown} */ (token.actor?.items.contents ?? []));
    const bags = items.filter(({ name }) => isCaltrops(name)).reduce((sum, item) => sum + (stackCountOf(item) ?? 1), 0);
    return bags > 0 ? [{ token, bags }] : [];
  });
}

/** @type {(offset: {i: number, j: number}) => string} */
const cellKey = ({ i, j }) => `${i}.${j}`;

/**
 * The bags on each strewn square a way of waypoints enters.
 * @param {TokenDocument.Implementation} token
 * @param {Waypoint[]} way
 * @returns {number[]}
 */
function squaresEntered(token, way) {
  const { parent: scene } = token;
  const strewn = scene ? strewnOn(scene).filter((pile) => pile.token !== token) : [];
  if (!scene || strewn.length === 0) return [];
  const steps = way.map((at) => ({ ...tokenCentre(token, scene, at), elevation: at.elevation, cells: token.getOccupiedGridSpaceOffsets(at).map(cellKey), onGround: !OFF_THE_GROUND.has(at.action ?? "") }));
  const { grid } = scene;
  if (!grid.isGridless) {
    return cellsEntered(steps, strewn.map(({ token: pile, bags }) => ({ key: cellKey(grid.getOffset(tokenCentre(pile))), bags, elevation: pile.elevation })));
  }
  const side = (SQUARE_FEET / feetPerUnit(grid.units) / grid.distance) * grid.size;
  return areasEntered(steps, strewn.map(({ token: pile, bags }) => {
    const { x, y } = tokenCentre(pile);
    return { area: { minX: x - side / 2, minY: y - side / 2, maxX: x + side / 2, maxY: y + side / 2 }, bags, elevation: pile.elevation };
  }), tokenSize(token));
}

/**
 * Who crosses with a moving token, or null where nobody owes a throw: the
 * creature itself, or its mount where that has no token of its own to move.
 * @param {TokenDocument.Implementation} token
 * @returns {{actor: Actor.Implementation, subject: string, name: string, seated: Actor.Implementation[]} | null}
 */
function crosserOf(token) {
  const { actor } = token;
  if (!actor) return null;
  const mount = seatOf(actor);
  const mountToken = mount && attackerToken(mount);
  if (mountToken?.parent && mountToken.parent === token.parent) return null;
  const crosser = mount ?? actor;
  const subject = (mount ? mount.uuid : token.uuid) ?? "";
  if (!subject || hpEligibility(crosser) !== null) return null;
  return { actor: crosser, subject, name: mount ? mount.name : nameSeen(token) ?? loc("creature"), seated: seatedOn(crosser) };
}

/**
 * Read a move against the caltrops it crossed and post what it owes.
 * @param {TokenDocument.Implementation} token
 * @param {{entered: number[], total: number, isFresh: boolean}} move  `total` the turn's movement in feet, `isFresh` its first
 */
async function askCrossing(token, { entered, total, isFresh }) {
  await ensure(RULEDATA_DOC, [CALTROPS_TABLE]);
  if (isFresh) answered.delete(token);
  const before = answered.get(token) ?? 0;
  const owed = entered.slice(before);
  const crosser = owed.length > 0 ? crosserOf(token) : null;
  if (!crosser) return;
  const { actor, subject, name, seated } = crosser;
  const figures = figuresOf();
  const inFight = fightOf(token)?.combat.started === true;
  const isRunning = [actor, ...seated].some(({ statuses }) => CHARGES.some((id) => statuses.has(id)));
  const speed = inFight || isRunning ? speedOver({ total, combat: speedsOf(actor).combat, safeShare: figures.safeShare, isRunning }) : null;
  if (speed === "safe") return;
  answered.set(token, inFight ? entered.length : 0);
  const isMount = seated.length > 0;
  /** @type {CaltropsCard} */
  const card = {
    subject,
    name,
    speed: speed ?? "",
    isMount,
    rows: throwsOwed(owed, { target: figures.target, extraBag: figures.extraBag, times: isMount ? figures.mountThrows ?? 1 : 1 }),
    edits: {},
    damage: null,
    figures: { combat: figures.combat, running: figures.running, fall: figures.fall, cite: figures.cite },
    state: "asked",
    thrown: [],
    lines: [],
    riders: [],
    written: { recordIds: [], hp: [] },
  };
  const data = { speaker: { alias: name }, content: renderRollCard(cardView(card)), flags: { [MODULE_ID]: { [CARD_FLAG]: card } } };
  if (token.hidden) await postToJudges(/** @type {Parameters<typeof postToJudges>[0]} */ (data));
  else await ChatMessage.create(/** @type {ChatMessage.CreateData} */ (/** @type {unknown} */ (data)));
}

/**
 * A token moved: what it crossed is read at once, before the scene changes under it.
 * @param {TokenDocument.Implementation} token
 * @param {Movement} movement
 */
function onMoveToken(token, movement) {
  if (!isPrimaryGM() || movement.method === "undo") return;
  const earlier = /** @type {Waypoint[]} */ (movement.history.recorded.waypoints);
  const way = [...(earlier.length > 0 ? earlier : [movement.origin]), .../** @type {Waypoint[]} */ (movement.passed.waypoints)];
  const entered = squaresEntered(token, way);
  if (entered.length === 0) return;
  const total = (movement.history.distance + movement.passed.distance) * feetPerUnit(token.parent?.grid.units);
  askCrossing(token, { entered, total, isFresh: earlier.length === 0 }).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the caltrops ${token.name} crossed could not be asked`, error);
  });
}

/* -------------------------------------------- */
/*  The card                                     */
/* -------------------------------------------- */

/**
 * The card a message holds, or null.
 * @param {ChatMessage.Implementation | null | undefined} message
 * @returns {CaltropsCard | null}
 */
const cardIn = (message) => /** @type {Record<string, Record<string, CaltropsCard | undefined> | undefined> | undefined} */ (/** @type {unknown} */ (message?.flags))?.[MODULE_ID]?.[CARD_FLAG] ?? null;

/**
 * The creature a card is about.
 * @param {CaltropsCard} card
 * @returns {Actor.Implementation | null}
 */
function crosserIn(card) {
  const doc = /** @type {{actor?: Actor.Implementation | null} | Actor.Implementation | null} */ (/** @type {unknown} */ (fromUuidSync(card.subject)));
  return doc && "actor" in doc ? doc.actor ?? null : /** @type {Actor.Implementation | null} */ (doc);
}

/** How many squares have a word of their own. */
const ORDINALS = 3;

/** @type {(i: number) => string} */
const rowKey = (i) => `square${i}`;

/**
 * What a card's row is called, and the bags it met.
 * @param {CaltropsThrow} row
 * @returns {{name: string, detail: string}}
 */
function rowWords({ square, bags, again, modifier }) {
  const name = square <= ORDINALS ? loc(`ordinal.${square}`) : loc("square", { n: square });
  const counted = loc(bags === 1 ? "bag" : "bags", { n: bags });
  return { name: again ? loc("again", { name }) : name, detail: modifier === 0 ? counted : `${counted}: ${modifier}` };
}

/**
 * The damage a card deals at a speed: the kept figure, else the speed's own.
 * @param {CaltropsCard} card
 * @param {CaltropsSpeed | ""} speed
 * @returns {string}
 */
const damageAt = (card, speed) => (speed === "safe" ? "" : card.damage ?? card.figures[speed || "combat"]);

/**
 * The buttons a card offers; `onRender` takes off the ones a seat may not press.
 * @param {CaltropsCard} card
 * @returns {import("../lib/roll-card.mjs").RollCardAction[]}
 */
function buttonsFor(card) {
  if (card.state !== "thrown") return [{ action: ACTION.throw, label: loc(card.rows.length === 1 ? "rollOne" : "roll", { n: card.rows.length }), icon: "fa-solid fa-dice-d20", rolls: true, tooltip: loc("rollTip") }];
  const riders = card.riders.filter(({ keeps, asked }) => !keeps && !asked);
  return [
    ...riders.map(({ uuid, name }) => ({ action: ACTION.seat, label: loc("rollSeat", { name }), icon: "fa-solid fa-dice-d20", rolls: true, data: { rider: uuid }, tooltip: loc("rollSeatTip") })),
    ...(card.written.hp.length + card.written.recordIds.length > 0 ? [{ action: ACTION.undo, label: loc("undo"), icon: "fa-solid fa-rotate-left", tooltip: loc("undoTip") }] : []),
  ];
}

/**
 * Whether this seat may press a card's button: the creature's owner, a rider's
 * for the rider's own, and the Judge alone to throw a card again once undone.
 * @param {CaltropsCard} card
 * @param {HTMLElement} button
 * @returns {boolean}
 */
function mayPress(card, { dataset }) {
  if (game.user.isGM) return true;
  if (dataset["action"] === ACTION.seat) return riderAt(dataset["rider"] ?? "")?.isOwner === true;
  return card.state !== "undone" && crosserIn(card)?.isOwner === true;
}

/**
 * The card as it is drawn.
 * @param {CaltropsCard} card
 * @returns {Parameters<typeof renderRollCard>[0]}
 */
function cardView(card) {
  const rows = card.rows.map((row, i) => {
    const said = card.thrown[i];
    const kept = card.edits[rowKey(i)];
    const target = said?.target ?? kept?.target ?? row.target;
    return {
      ...rowWords({ ...row, modifier: said ? row.modifier : kept?.modifier ?? row.modifier }),
      total: said?.total ?? "",
      ...(target === null ? { targetText: "—" } : { target }),
      ...(said ? { trace: said.trace, decided: said.decided, changed: said.changed, outcome: loc(said.clear ? "clear" : "stepped"), emphasis: /** @type {"success" | "failure"} */ (said.clear ? "success" : "failure") } : {}),
    };
  });
  const speed = loc(card.speed ? `speed.${card.speed}` : "speed.unknown");
  return {
    title: loc("title"),
    subtitle: loc("subtitle", { name: card.name, speed }),
    note: card.state === "undone" ? loc("undone") : "",
    sections: [{ rows }],
    lines: card.state === "undone" ? [] : card.lines,
    buttons: buttonsFor(card),
    footnote: card.figures.cite,
  };
}

/**
 * Write a card's next state, its stored body with it.
 * @param {ChatMessage.Implementation} message
 * @param {CaltropsCard} card
 */
async function writeCard(message, card) {
  await message.update(/** @type {ChatMessage.UpdateData} */ (/** @type {unknown} */ ({ [`flags.${MODULE_ID}.${CARD_FLAG}`]: card, content: renderRollCard(cardView(card)) })));
}

/* -------------------------------------------- */
/*  The throw (the primary Judge's client)       */
/* -------------------------------------------- */

/** @typedef {{messageId: string, requestUserId?: string | null}} CardRequest */

/** @typedef {{speed: string, damage: string, edits: unknown}} CardSaid  What the board holds, a relayed seat's word and read again. */

/**
 * Work on a card in turn with every other press of it; nothing for a sender who
 * does not own the creature, and no one's press is read against an old state.
 * @param {CardRequest} request
 * @param {(message: ChatMessage.Implementation, card: CaltropsCard, actor: Actor.Implementation) => Promise<unknown>} run
 * @param {(card: CaltropsCard) => Actor.Implementation | null} [who]  whose owner may ask it
 */
async function onCard({ messageId, requestUserId = null }, run, who = crosserIn) {
  const { serialized } = await import("../lib/item-run.mjs");
  return /** @type {Promise<unknown>} */ (serialized(messageId, async () => {
    const message = /** @type {ChatMessage.Implementation | undefined} */ (/** @type {unknown} */ (game.messages.get(messageId)));
    const card = cardIn(message);
    const actor = card && crosserIn(card);
    const asker = card && who(card);
    if (!message || !card || !actor || !asker || !senderOwns(requestUserId, asker)) return null;
    return run(message, card, actor);
  }));
}

/**
 * What a relayed board said, over what the card kept.
 * @param {CaltropsCard} card
 * @param {CardSaid} said
 * @returns {CaltropsCard}
 */
function saidOver(card, { speed, damage, edits }) {
  const next = speed === "safe" || speed === "combat" || speed === "running" ? speed : card.speed;
  /** @type {ThrowEdits} */
  const merged = { ...card.edits };
  for (const [key, edit] of Object.entries(readEdits(edits, (name) => card.rows.some((_row, i) => rowKey(i) === name)))) merged[key] = { ...merged[key], ...edit };
  const typed = damage.trim();
  const ownDamage = next === "safe" ? "" : card.figures[next || "combat"];
  return { ...card, speed: next, edits: merged, damage: typed === "" || typed === ownDamage || !throwsAsDamage(typed) ? null : typed };
}

/**
 * Throw a card's rows; null where one has no figure to throw against.
 * @param {CaltropsCard} card
 * @returns {Promise<Thrown[] | null>}
 */
async function throwRows(card) {
  await throwsSet.load();
  /** @type {Thrown[]} */
  const thrown = [];
  for (const [i, row] of card.rows.entries()) {
    const { asked, target, changed } = editedThrow({ modifier: row.modifier, target: row.target }, card.edits[rowKey(i)] ?? null);
    if (target === null) return null;
    const { roll, natural, total } = await rollThrow({ parts: [{ value: row.modifier, label: loc("bagsTerm") }], asked });
    await showDice(roll);
    const clear = autoVerdict(natural) ?? total >= target;
    thrown.push({ trace: traceLine(roll), total, target, clear, decided: naturalDecidedLine({ natural, total, target, success: clear }) ?? "", changed });
  }
  return thrown;
}

/**
 * Bring a mount that stepped on one at a run to the ground, until it has back
 * the hit points it lost.
 * @param {Actor.Implementation} actor
 * @param {number} hitPoints  what it had before
 * @returns {Promise<string[]>} the records made
 */
async function fell(actor, hitPoints) {
  const prone = actor.statuses.has("prone") ? [] : [await statusEffectData("prone")];
  const down = { ...(await statusEffectData("incapacitated")), flags: { [MODULE_ID]: { [FELL_FLAG]: hitPoints } } };
  const made = await actor.createEmbeddedDocuments("ActiveEffect", /** @type {ActiveEffect.CreateData[]} */ (/** @type {unknown} */ ([...prone, down])));
  return made.map(({ id }) => id);
}

/** @type {(actor: Actor.Implementation) => number | null} */
const hitPointsOf = (actor) => numOrNull(/** @type {{hp?: {value?: unknown}}} */ (actor.system).hp?.value);

/**
 * Deal what the failed throws cost, and answer the card's next state.
 * @param {CaltropsCard} card
 * @param {Actor.Implementation} actor
 * @returns {Promise<Pick<CaltropsCard, "lines" | "riders" | "written">>}
 */
async function dealSteps(card, actor) {
  /** @type {Pick<CaltropsCard, "lines" | "riders" | "written">} */
  const out = { lines: [], riders: [], written: { recordIds: [], hp: [] } };
  const steps = card.thrown.filter(({ clear }) => !clear).length;
  if (steps === 0) return out;
  const falls = card.isMount && card.speed === "running";
  const formula = damageAt(card, card.speed);
  const before = hitPointsOf(actor);
  if (formula) {
    const rolls = await Promise.all(Array.from({ length: steps }, () => new Roll(formula).evaluate()));
    for (const roll of rolls) if (roll.dice.length > 0) await showDice(roll);
    const rolled = rolls.reduce((sum, { total }) => sum + total, 0);
    const { dealToSubject } = await import("../lib/item-run.mjs");
    const token = /** @type {{documentName?: string} | null} */ (/** @type {unknown} */ (fromUuidSync(card.subject)));
    const deal = () => dealToSubject({ rolled, types: [...DAMAGE_TYPES], saved: false, reduction: null, actor, subjectToken: token?.documentName === "Token" ? token : null });
    const dealt = await (falls ? withoutHurtSave(actor, deal) : deal());
    if ("judge" in dealt) out.lines.push(loc("damageByHand", { amount: rolled, name: card.name }));
    else {
      out.written.hp = /** @type {Written["hp"]} */ (dealt.hp);
      out.lines.push(loc(/^\d+$/u.test(formula) ? "damage" : "damageRolled", { amount: Number(dealt.amount), formula, name: card.name }));
    }
  } else out.lines.push(loc("damageBlank"));
  if (!falls) return out;
  const after = hitPointsOf(actor);
  if (after !== null && after <= 0) return out;
  if (before !== null && (out.written.hp.length > 0 || !formula)) {
    out.written.recordIds = await fell(actor, before);
    out.lines.push(loc("fell", { name: card.name }));
  }
  out.riders = seatedOn(actor).map((rider) => ({ uuid: rider.uuid ?? "", name: rider.name, keeps: riderWaivers(rider).both, asked: false }));
  for (const { name, keeps } of out.riders) out.lines.push(loc(keeps ? "keepsSeat" : "seatSave", { name, damage: card.figures.fall || "—" }));
  return out;
}

/**
 * Throw a card and write what follows.
 * @param {CardRequest & CardSaid} request
 */
const throwCard = (request) => onCard(request, async (message, card, actor) => {
  const asker = requesterOf(request.requestUserId ?? null);
  if (card.state === "thrown" || (card.state === "undone" && asker?.isGM !== true)) return;
  const said = saidOver(card, request);
  if (said.speed === "safe") {
    await writeCard(message, { ...said, state: "thrown", thrown: [], lines: [loc("safe")], riders: [], written: { recordIds: [], hp: [] } });
    return;
  }
  const thrown = await throwRows(said);
  if (!thrown) return;
  const next = { ...said, state: /** @type {const} */ ("thrown"), thrown };
  await writeCard(message, { ...next, ...(await dealSteps(next, actor)) });
});

/**
 * Keep on the card what its board changed, with nothing thrown.
 * @param {CardRequest & CardSaid} request
 */
const keepOnCard = (request) => onCard(request, async (message, card) => {
  if (card.state !== "thrown") await writeCard(message, saidOver(card, request));
});

/**
 * Take back what a card wrote.
 * @param {CardRequest} request
 */
const undoCard = (request) => onCard(request, async (message, card) => {
  if (card.state !== "thrown") return;
  const { undoEntry } = await import("../lib/item-run.mjs");
  await undoEntry({ subject: card.subject, entry: card.written });
  await writeCard(message, { ...card, state: "undone", thrown: [], lines: [], riders: [], written: { recordIds: [], hp: [] } });
});

/** @type {(uuid: string) => Actor.Implementation | null} */
const riderAt = (uuid) => /** @type {Actor.Implementation | null} */ (/** @type {unknown} */ (fromUuidSync(uuid)));

/**
 * Post a rider's save to stay mounted, once.
 * @param {CardRequest & {rider: string}} request
 * @returns {Promise<unknown>} the posted card's activation, null where none was
 */
const askRider = (request) => onCard(request, async (message, card, actor) => {
  const rider = riderAt(request.rider);
  if (!rider || card.riders.every(({ uuid, asked, keeps }) => uuid !== request.rider || asked || keeps)) return null;
  await writeCard(message, { ...card, riders: card.riders.map((one) => (one.uuid === request.rider ? { ...one, asked: true } : one)) });
  const posted = await askSeatSave({ speaker: actor, mount: actor, seated: [rider], reason: "caltrops", fall: { formula: card.figures.fall, cite: card.figures.cite } });
  return posted?.activationId ?? null;
}, () => riderAt(request.rider));

/**
 * Lift a fallen mount's condition once it has back the hit points it lost.
 * @param {Actor.Implementation} actor
 */
async function liftHealed(actor) {
  const now = hitPointsOf(actor);
  const effects = /** @type {ActiveEffect.Implementation[]} */ (/** @type {unknown} */ (actor.effects.contents));
  const healed = effects.flatMap((effect) => {
    const had = /** @type {Record<string, Record<string, unknown> | undefined>} */ (/** @type {unknown} */ (effect.flags))[MODULE_ID]?.[FELL_FLAG];
    return now !== null && typeof had === "number" && now >= had && effect.id ? [effect.id] : [];
  });
  if (healed.length > 0) await deleteRecords(actor, healed, managedDelete());
}

/* -------------------------------------------- */
/*  The press (any seat)                         */
/* -------------------------------------------- */

/**
 * The board over a card's throws. "Save changes" keeps them on the card.
 * @param {string} messageId
 * @param {CaltropsCard} card
 * @returns {Promise<CardSaid | null>}
 */
async function askCard(messageId, card) {
  const speeds = /** @type {CaltropsSpeed[]} */ (["combat", "safe", "running"]);
  /** @type {(answer: {edits: ThrowEdits, said: Record<string, string>}) => CardSaid} */
  const read = ({ edits, said }) => ({ speed: said["speed"] ?? "", damage: said["damage"] ?? "", edits });
  const opened = card.speed || "combat";
  const answer = await askThrowsWith({
    title: loc("boardTitle", { name: card.name }),
    hint: loc("boardHint"),
    fields: [
      { name: "speed", label: loc("speedLabel"), kind: "select", value: opened, options: speeds.map((value) => ({ value, label: loc(`speedOption.${value}`) })) },
      { name: "damage", label: loc("damageLabel"), kind: "text", value: damageAt(card, opened) },
    ],
    rows: card.rows.map((row, i) => {
      const kept = card.edits[rowKey(i)];
      const { name, detail } = rowWords(row);
      return { key: rowKey(i), name, source: detail, modifier: kept?.modifier ?? row.modifier, target: kept?.target ?? row.target, blank: true };
    }),
    save: async (kept) => {
      await executeAsGM(HANDLER.keep, { messageId, ...read(kept) });
    },
    render: (_event, { element }) => {
      const speed = /** @type {HTMLSelectElement | null} */ (element.querySelector("[name='speed']"));
      const damage = /** @type {HTMLInputElement | null} */ (element.querySelector("[name='damage']"));
      speed?.addEventListener("change", () => {
        if (damage) damage.value = damageAt(card, /** @type {CaltropsSpeed} */ (speed.value));
      });
    },
  });
  return answer && read(answer);
}

/**
 * The roll button: a click throws at once where every figure is in hand, and
 * opens the board where one is not, as a right click does.
 * @param {ChatMessage.Implementation} message
 * @param {Event} event
 */
async function pressThrow(message, event) {
  const card = cardIn(message);
  if (!card || !message.id) return;
  const isBlank = card.speed === "" || card.rows.some((row, i) => (card.edits[rowKey(i)]?.target ?? row.target) === null);
  const said = isBlank || asksBoard(event) ? await askCard(message.id, card) : { speed: card.speed, damage: damageAt(card, card.speed), edits: {} };
  if (said) await executeAsGM(HANDLER.throw, { messageId: message.id, ...said });
}

/**
 * A rider's button: post the save to stay mounted and throw it.
 * @param {ChatMessage.Implementation} message
 * @param {string} rider
 * @param {Event} event
 */
async function pressSeat(message, rider, event) {
  const activationId = await executeAsGM(HANDLER.seat, { messageId: message.id, rider });
  const actor = riderAt(rider);
  const subject = actor && attackerToken(actor)?.uuid;
  if (typeof activationId !== "string" || !subject) return;
  const { cardOfActivation, pressRoll } = await import("../lib/item-run.mjs");
  const { message: posted, card } = /** @type {{message: {id: string} | null, card: {rowKey: string, itemUuid: string} | null}} */ (/** @type {unknown} */ (cardOfActivation(activationId)));
  if (posted && card) await pressRoll({ itemUuid: card.itemUuid, rowKey: card.rowKey, activationId, subject, messageId: posted.id }, { ask: asksBoard(event), event });
}

/**
 * Take a caltrops card's buttons off the seats that may not press them, and bind the rest.
 * @param {ChatMessage.Implementation} message
 * @param {HTMLElement} html
 */
function onRender(message, html) {
  const card = cardIn(message);
  if (!card) return;
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (html.querySelectorAll("button[data-action^='caltrops']"))) if (!mayPress(card, button)) button.remove();
  bindCardButtons(html, {
    [`[data-action='${ACTION.throw}']`]: (_button, event) => pressThrow(message, event),
    [`[data-action='${ACTION.seat}']`]: (button, event) => pressSeat(message, button.dataset["rider"] ?? "", event),
    [`[data-action='${ACTION.undo}']`]: { run: () => executeAsGM(HANDLER.undo, { messageId: message.id }), board: false },
  }, { board: true, failed: "a caltrops card's button failed" });
}

/** Listen for moves over caltrops, draw their cards and answer their presses. */
export function registerCaltrops() {
  Hooks.on(/** @type {Hooks.HookName} */ (/** @type {string} */ ("moveToken")), /** @type {(...args: never[]) => void} */ (automated("automateCaltrops", onMoveToken)));
  Hooks.on("renderChatMessageHTML", (message, html) => {
    onRender(message, html);
  });
  Hooks.on("updateActor", unswitched((actor) => {
    if (!isPrimaryGM()) return;
    liftHealed(actor).catch((/** @type {unknown} */ error) => {
      console.error(`${MODULE_ID} | a mount's fall on caltrops could not be lifted`, error);
    });
  }));
  registerHandler(HANDLER.throw, /** @type {Parameters<typeof registerHandler>[1]} */ (/** @type {unknown} */ (throwCard)));
  registerHandler(HANDLER.keep, /** @type {Parameters<typeof registerHandler>[1]} */ (/** @type {unknown} */ (keepOnCard)));
  registerHandler(HANDLER.undo, /** @type {Parameters<typeof registerHandler>[1]} */ (/** @type {unknown} */ (undoCard)));
  registerHandler(HANDLER.seat, /** @type {Parameters<typeof registerHandler>[1]} */ (/** @type {unknown} */ (askRider)));
}

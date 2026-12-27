// @ts-check
/* global game, foundry, CONFIG */
/**
 * The buttons of a vagary's card (`vagary-acts.mjs`): each does the one thing a
 * hand could not easily undo. A click does it as the card says; a right click
 * opens its figures first. Bound on the Judges' seats alone.
 */
import { VAGARY_PREFIX, writeRecord } from "./vagary-throw.mjs";
import { PRESS, armies } from "./vagary-acts.mjs";
import { followFight, strikeAll, throwTrap } from "./foray-vagaries.mjs";
import { pressVagary } from "./vagaries.mjs";
import { changeDomain, pressPeace, throwFollowing } from "./peace.mjs";
import { bindCardButtons } from "../lib/card-buttons.mjs";
import { adjustTargets } from "../lib/hp.mjs";
import { officerUnitFields } from "../lib/group-logic.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { creatureNamed } from "../formation/creature-member.mjs";
import { inTurn } from "../lib/record-delete.mjs";
import * as services from "../lib/services.mjs";
import { askBoard, asksBoard } from "../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, wholeDoc } from "../lib/util.mjs";

/** @typedef {import("./month.mjs").DomainActor} DomainActor */
/** @typedef {Record<string, string>} Data What a button carries, its figures as a hand left them. */
/** @typedef {{fields?: ReadonlyArray<string>, held?: ReadonlyArray<string>, run: (data: Data) => Promise<boolean>}} Press `fields` are the figures its board asks, `held` those it asks only where the button carries them; `run` answers whether it was done. */

const loc = makeLoc(VAGARY_PREFIX);

/** @type {(uuid: string | undefined) => Actor.Stored | null} */
const actorOf = (uuid) => /** @type {Actor.Stored | null} */ (wholeDoc(uuid ?? ""));

/** @type {(uuid: string | undefined) => DomainActor | null} */
const domainAt = (uuid) => /** @type {DomainActor | null} */ (/** @type {unknown} */ (actorOf(uuid)));

/** The figures a button may change a domain by, in the order its board asks them. */
const CHANGES = Object.freeze(/** @type {const} */ (["families", "gp", "damage", "nextMorale", "baseMorale", "hijinks", "months", "pause"]));

/** @type {(value: string | undefined) => number} */
const whole = (value) => Math.max(0, Math.trunc(Number(value) || 0));

/** @type {(key: string) => false} Say why nothing was done. */
function refuse(key) {
  notifyGuidance("warn", loc(`refused.${key}`));
  return false;
}

/** @type {(data: Data) => import("./vagary-acts.mjs").Unit | null} The unit a button names, on the army that holds it. */
function unitOf({ group: uuid, stack }) {
  const group = actorOf(uuid);
  return (group && armies()?.armyOf(group)?.units.find((unit) => unit.group.uuid === uuid && unit.stack === stack)) ?? null;
}

/**
 * Take bodies from one army and set the same down in another.
 * @param {import("./vagary-acts.mjs").Unit} unit
 * @param {Actor.Stored} to
 * @param {number} count
 */
async function move({ group, stack, type, veteran, source, name }, to, count) {
  const service = armies();
  const gone = (await service?.dropTroops(group, stack, count)) ?? 0;
  if (gone > 0) await service?.addTroops(to, { type, veteran, count: gone, source, name });
  return gone > 0;
}

/**
 * Set hired troops down: in an army as it is, or as a company of their own where their loyalty differs (JJ 112).
 * @param {Actor.Stored} to
 * @param {{type: string, count: number, veteran: boolean, loyalty: number}} unit
 */
async function takeOn(to, { loyalty, ...troops }) {
  const service = armies();
  const leader = loyalty === 0 ? null : service?.armyOf(to)?.leader;
  const company = leader ? await service?.newCompany(leader, { name: troops.type, loyalty }) : to;
  return company ? Boolean(await service?.addTroops(company, { ...troops, source: "mercenary" })) : false;
}

/** @type {Readonly<Record<string, Press>>} */
const PRESSES = Object.freeze({
  drop: {
    fields: ["count"],
    async run({ group, stack = "", count }) {
      const from = actorOf(group);
      if (!from || !armies()) return refuse("noArmy");
      return ((await armies()?.dropTroops(from, stack, whole(count))) ?? 0) > 0 || refuse("gone");
    },
  },
  join: {
    fields: ["count"],
    async run(data) {
      const [unit, to] = [unitOf(data), actorOf(data["to"])];
      return unit && to ? move(unit, to, whole(data["count"])) : refuse("gone");
    },
  },
  defect: {
    async run({ group: uuid, to: other }) {
      const [group, to] = [actorOf(uuid), actorOf(other)];
      if (!group || !to || wouldLoop(to, group)) return refuse("gone");
      await group.update(/** @type {never} */ ({ "system.unit.parentGroupUuid": to.uuid }));
      return true;
    },
  },
  hire: {
    fields: ["type", "count", "loyalty"],
    async run({ group, type, count, veteran, loyalty }) {
      const to = actorOf(group);
      if (!to || !armies()) return refuse("noArmy");
      if (!type || whole(count) === 0) return refuse("noType");
      return takeOn(to, { type, count: whole(count), veteran: veteran === "true", loyalty: Number(loyalty) || 0 });
    },
  },
  vacate: {
    async run({ group: uuid }) {
      const group = actorOf(uuid);
      if (!group) return refuse("gone");
      await group.update(/** @type {never} */ ({ "system.unit.officerUuid": "", ...officerUnitFields(null) }));
      return true;
    },
  },
  slain: {
    async run({ actor: uuid }) {
      const actor = actorOf(uuid);
      if (!actor) return refuse("gone");
      await actor.toggleStatusEffect(CONFIG.specialStatusEffects.DEFEATED, { active: true, overlay: true });
      return true;
    },
  },
  make: {
    fields: ["level", "classKey", "loyalty"],
    async run({ level, classKey = "", loyalty, employer }) {
      const maker = /** @type {{make: (ask: object) => Promise<{actor: Actor.Stored} | null>, serve: (employer: Actor.Stored, actor: Actor.Stored, how: object) => Promise<unknown>} | null} */ (/** @type {unknown} */ (services.get("npc-maker")));
      const made = await maker?.make({ level: whole(level), classKey, alignment: "Neutral", folder: null });
      if (!made) return refuse("noMaker");
      const master = actorOf(employer);
      if (master) await maker?.serve(master, made.actor, { loyalty: Number(loyalty) || 0 });
      await /** @type {{render: (options: object) => Promise<unknown>} | null} */ (/** @type {unknown} */ (made.actor.sheet))?.render({ force: true });
      return true;
    },
  },
  tribute: {
    fields: ["gp"],
    async run({ domain: uuid, gp }) {
      const domain = /** @type {DomainActor | null} */ (/** @type {unknown} */ (actorOf(uuid)));
      const coin = whole(gp);
      if (!domain || coin === 0) return refuse("gone");
      await inTurn(domain, async () => {
        await domain.update(/** @type {never} */ ({ "system.treasuryGp": (domain.system.treasuryGp ?? 0) + coin }));
      });
      await writeRecord(/** @type {never} */ (domain), ({ tributes }) => ({ tributes: [...tributes, { at: game.time.worldTime, gp: coin }] }));
      return true;
    },
  },
  encounter: {
    fields: ["count"],
    async run({ domain: uuid, name = "", count }) {
      const domain = /** @type {(DomainActor & {system: {encounters: object[]}}) | null} */ (/** @type {unknown} */ (actorOf(uuid)));
      if (!domain) return refuse("gone");
      const creature = (await creatureNamed(name))?.uuid ?? "";
      await inTurn(domain, async () => {
        const { encounters } = /** @type {{encounters: object[]}} */ (/** @type {unknown} */ (domain.system.toObject()));
        await domain.update(/** @type {never} */ ({ "system.encounters": [...encounters, { id: foundry.utils.randomID(), at: game.time.worldTime, uuid: creature, name, count: whole(count), attitude: "hostile" }] }));
      });
      return true;
    },
  },
  wreck: {
    async run({ actor: uuid }) {
      const engine = actorOf(uuid);
      if (!engine) return refuse("gone");
      await engine.update(/** @type {never} */ ({ "system.shp.value": 0 }));
      return true;
    },
  },
  follow: {
    fields: ["side"],
    async run({ rows = "[]", side = "" }) {
      const why = await followFight(rows, side);
      return why === null || refuse(why);
    },
  },
  strike: {
    fields: ["saves"],
    async run({ strike, name = "", saves }) {
      if (!game.combat) return refuse("noCombat");
      await strikeAll(/** @type {Combat.Implementation} */ (/** @type {unknown} */ (game.combat)), { strike: /** @type {import("./foray-logic.mjs").Strike} */ (strike), name, saves: Number(saves) || 0 });
      return false;
    },
  },
  harm: {
    fields: ["amount"],
    async run({ actor: uuid, amount }) {
      const actor = actorOf(uuid);
      if (!actor) return refuse("gone");
      await adjustTargets({ actors: [/** @type {never} */ (actor)] }, { amount: whole(amount) });
      return true;
    },
  },
  trap: {
    fields: ["walk"],
    async run({ walk, speaker: uuid }) {
      const speaker = actorOf(uuid);
      if (!speaker) return refuse("gone");
      if (!(await throwTrap(speaker, whole(walk)))) return refuse("noFigures");
      return false;
    },
  },
  again: {
    async run({ domain: uuid, kind }) {
      const domain = domainAt(uuid);
      if (!domain) return refuse("gone");
      await (kind === "peace" ? pressPeace : pressVagary)(domain, null);
      return true;
    },
  },
  change: {
    held: CHANGES,
    async run({ domain: uuid, tract = "", ends = "", every = "", entry = "", name = "", does = "", ...figures }) {
      const domain = domainAt(uuid);
      if (!domain) return refuse("gone");
      const moves = Object.fromEntries([...CHANGES, "worse"].map((key) => [key, Math.trunc(Number(figures[key]) || 0)]));
      if (!ends && !every && Object.values(moves).every((by) => by === 0)) return refuse("blank");
      await changeDomain(domain, { tract, ends, every, entry, name, does, ...moves });
      return true;
    },
  },
  following: {
    async run({ domain: uuid, entry = "", every = "" }) {
      const domain = domainAt(uuid);
      return domain !== null && (await throwFollowing(domain, entry, every)) ? true : refuse("gone");
    },
  },
  loyalty: {
    fields: ["by"],
    run: ({ actor, by, name = "" }) => moveLoyalty([[actor, by]], name),
  },
  favor: {
    fields: ["by", "less"],
    run: ({ actor, by, other, less, name = "" }) => moveLoyalty([[actor, by], [other, less]], name),
  },
});

/**
 * Write each a lasting change of loyalty.
 * @param {[string | undefined, string | undefined][]} changes whose, and by how much
 * @param {string} note what it was for
 * @returns {Promise<boolean>}
 */
async function moveLoyalty(changes, note) {
  const keeper = /** @type {{add: (actor: Actor.Stored, delta: number, reason: string, note: string) => Promise<boolean>} | null} */ (/** @type {unknown} */ (services.get("hireling-loyalty")));
  const all = changes.map(([uuid, by]) => ({ actor: actorOf(uuid), by: Number(by) || 0 }));
  if (!keeper || all.some(({ actor }) => actor === null)) return refuse("gone");
  for (const { actor, by } of all) if (actor && by !== 0) await keeper.add(actor, by, "other", note);
  return true;
}

/** @type {(to: Actor.Stored, group: Actor.Stored) => boolean} Whether an army would stand inside itself. */
function wouldLoop(to, group) {
  for (let at = /** @type {Actor.Stored | null} */ (to), steps = 0; at && steps < game.actors.size; steps += 1) {
    if (at.uuid === group.uuid) return true;
    at = actorOf(/** @type {{unit?: {parentGroupUuid?: string}}} */ (/** @type {unknown} */ (at.system)).unit?.parentGroupUuid);
  }
  return false;
}

/** @type {(held: string) => string} Whom the high ground helps, as a choice. */
const sideControl = (held) => `<div class="form-group"><label for="vagary-press-side">${esc(loc("field.side"))}</label><select id="vagary-press-side" name="side">${["", "friends", "foes"].map((side) => `<option value="${side}"${side === held ? " selected" : ""}>${side ? esc(loc(`side.${side}`)) : "—"}</option>`).join("")}</select></div>`;

/**
 * The figures of a button, asked of the Judge.
 * @param {readonly string[]} fields
 * @param {Data} data
 * @returns {Promise<Data | null>}
 */
function askPress(fields, data) {
  const words = new Set(["type", "classKey"]);
  const control = (/** @type {string} */ name) => (name === "side" ? sideControl(data["side"] ?? "") : `<div class="form-group"><label for="vagary-press-${name}">${esc(loc(`field.${name}`))}</label><input id="vagary-press-${name}" name="${name}" type="${words.has(name) ? "text" : "number"}" value="${esc(data[name] ?? "")}"></div>`);
  return askBoard({
    title: loc(`pressTitle.${data["act"]}`),
    content: fields.length > 0 ? fields.map(control).join("") : `<p class="hint">${esc(loc("press.nothing"))}</p>`,
    read: (valueOf) => ({ ...data, ...Object.fromEntries(fields.map((name) => [name, valueOf(name) ?? ""])) }),
    once: { icon: "fas fa-check", label: loc("press.write") },
  });
}

/**
 * Press a card's button.
 * @param {HTMLElement} element
 * @param {Event} event
 * @returns {Promise<boolean>} whether the button is used up
 */
async function pressCard(element, event) {
  const data = /** @type {Data} */ (Object.fromEntries(Object.entries(element.dataset)));
  const press = PRESSES[data["act"] ?? ""];
  if (!press) return false;
  const said = asksBoard(event) ? await askPress([...(press.fields ?? []), ...(press.held ?? []).filter((key) => key in data)], data) : data;
  return said ? press.run(said) : false;
}

/** @type {(html: HTMLElement) => void} Bind the card's buttons. */
export function bindVagaryCard(html) {
  if (game.user.isGM) bindCardButtons(html, { [`[data-action="${PRESS}"]`]: pressCard }, { board: true, spent: Boolean, failed: "a vagary's result could not be carried out" });
}

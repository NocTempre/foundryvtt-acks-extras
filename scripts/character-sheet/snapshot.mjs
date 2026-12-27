/* global game, canvas */
/**
 * Reading a character into the plain snapshot the frame's view-model consumes.
 *
 * This is the only file on the sheet that reads the actor's fields and flags
 * for the BAND AND RAILS. Every read goes through the feature that owns the
 * fact — the loadout for the hands, the light model for what is burning, the
 * senses model for what sees in the dark, the class registry for the XP
 * threshold — so the rails show what the rest of the module computes and never
 * a second reading of the same flag. The tab panels read through their own
 * builders under `tabs/`.
 */
import { MODULE_ID, CONDITION_SAVES, RAIL_CONDITIONS, SAVE_KEYS, CLOCK_MARKS } from "./constants.mjs";
import { summonRecordOf } from "../lib/summons-logic.mjs";
import { sheetFlag } from "../lib/frame-model.mjs";
import { earnsExperience, hirelingRoster, inService } from "../lib/actor-read.mjs";
import { netNumericChange } from "../lib/effect-scan.mjs";
import { countsOnce } from "../lib/roll-mods.mjs";
import { ATTACK_KINDS, acMath, rollMath, subjectOf } from "../lib/conditions.mjs";
import { FLAG_RECORD } from "../henchmen/constants.mjs";
import { getFormation, realMembers } from "../formation/formation-model.mjs";
import { deployedTokens } from "../formation/deployment.mjs";
import { heldSummonsOf, summonsOf } from "../lib/summons.mjs";
import { getLoadout, shieldACInForce, unarmouredACInForce } from "../equipment/loadout.mjs";
import { bearerLights, entryRadii, LIGHT_SOURCES, lightCite, lightLevelOf, lightTableFigures, skyIsDaylight } from "../lib/light.mjs";
import { senseCite, senseProfile, VISION_MODES } from "../lib/senses.mjs";
import { itemCite } from "../lib/item-run-logic.mjs";
import { classForActor } from "../classes/registry.mjs";
import { pendingChoices } from "../classes/pending-choices.mjs";
import { unansweredGroups, actorPaths } from "../classes/paths.mjs";
import { poolState } from "../classes/casting.mjs";
import { isLanguageSlots, freeSlots } from "../classes/languages.mjs";
import { BOOK_TO_RELEASED_SAVES } from "../lib/actor-compat.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { listNames } from "../magic/held-lists.mjs";
import { listsWaiting } from "../magic/lists-waiting.mjs";
import { isSummonSpell } from "../magic/summon-spell.mjs";
import { spellEffectOf } from "../magic/spell-effect.mjs";
import { GNOSIS_KIND } from "../magic/cast-gnosis.mjs";
import { docOf, toNum as num } from "../lib/util.mjs";
import { referredName } from "../lib/item-model.mjs";

/** The sheet's own actor flag, always an object. */
export { sheetFlag };

/**
 * The key the RELEASED system stores a save under, from the sheet's book
 * vocabulary (`blast` is stored as `breath`): the lib's one mapping, whose
 * book key for Spells is the plural.
 */
export const saveSystemKey = (bookKey) => BOOK_TO_RELEASED_SAVES[bookKey === "spell" ? "spells" : bookKey] ?? bookKey;

/** A save's printed name: the system's own label under either key, else the sheet's. */
export function saveLabel(bookKey) {
  for (const key of [`ACKS.saves.${saveSystemKey(bookKey)}.long`, `ACKS.saves.${bookKey}.long`]) {
    if (game.i18n.has(key)) return game.i18n.localize(key);
  }
  return game.i18n.localize(`ACKS-CHARACTER.save.${bookKey}`);
}

/** The save key a free-text `save` field names, or null. */
export function saveKeyOf(text) {
  const t = String(text ?? "").toLowerCase().replaceAll(/[^a-z]/g, "");
  if (!t) return null;
  if (t.startsWith("paraly")) return "paralysis";
  if (t.startsWith("death") || t.startsWith("poison")) return "death";
  if (t.startsWith("blast") || t.startsWith("breath")) return "blast";
  if (t.startsWith("implement") || t.startsWith("wand") || t.startsWith("staff")) return "implements";
  if (t.startsWith("spell") || t.startsWith("magic")) return "spell";
  return null;
}

/**
 * Seconds climbed to the largest clock unit the world calendar makes of
 * them: `45s`, `3m`, `2h`, `1d`. The minute, hour and day are the calendar's
 * own lengths, Earth's where no calendar answers.
 */
function secondsClock(seconds) {
  const days = globalThis.game?.time?.calendar?.days ?? {};
  const minute = num(days.secondsPerMinute) || 60;
  const hour = minute * (num(days.minutesPerHour) || 60);
  const day = hour * (num(days.hoursPerDay) || 24);
  if (seconds >= day) return `${Math.ceil(seconds / day)}d`;
  if (seconds >= hour) return `${Math.ceil(seconds / hour)}h`;
  if (seconds >= minute) return `${Math.ceil(seconds / minute)}m`;
  return `${Math.ceil(seconds)}s`;
}

/**
 * A compact clock for an effect's duration, in the unit the effect was
 * given: rounds `3r`, turns `2t`, minutes `10m`, hours `2h`, days `3d`,
 * months `2mo`, years `1y`; an effect given in seconds climbs to minutes,
 * hours or days by the world calendar's lengths. An effect with no duration
 * reads as `—`.
 *
 * The unit and the total are the SOURCE duration's `units` and `value`. What
 * is left is Foundry's prepared `remaining`, which the calendar has already
 * counted in that unit for a time unit and combat counts in rounds or turns.
 * Outside combat Foundry restates a rounds-or-turns effect in seconds, and
 * that is converted back through the world's round or turn length; a world
 * whose turns take no time leaves such an effect standing at its total.
 * @returns {{clock: string, remaining: number|null, total: number, units: string|null}}
 */
export function effectClock(effect) {
  const src = effect?._source?.duration ?? {};
  const units = CLOCK_MARKS[src.units] ? src.units : null;
  const total = num(src.value);
  if (!units || !(total > 0)) return { clock: "—", remaining: null, total: 0, units: null };
  const d = effect?.duration ?? {};
  let left = null;
  if (Number.isFinite(d.remaining)) {
    if (d.units === units) left = d.remaining;
    else if (d.units === "seconds") {
      const per = num(globalThis.CONFIG?.time?.[`${units.replace(/s$/, "")}Time`]);
      left = per > 0 ? d.remaining / per : null;
    }
  }
  // Foundry counts a month's remainder up on both ends, so a fresh two-month
  // effect answers three; what is left never exceeds what was given.
  if (left != null) left = Math.min(total, Math.max(0, left));
  const shown = left ?? total;
  const clock = units === "seconds" ? secondsClock(shown) : `${Math.ceil(shown)}${CLOCK_MARKS[units]}`;
  return { clock, remaining: left, total, units };
}

/** Is this effect a timer — something with a duration that runs down? */
export const isTimer = (effect) => !effect?.disabled && effectClock(effect).total > 0;

/**
 * The conditions riding on a save: every enabled effect whose status ids map
 * to a save, or whose origin item names one.
 */
export function saveRiders(actor) {
  const riders = [];
  for (const effect of actor.appliedEffects ?? []) {
    if (effect.disabled) continue;
    const statuses = [...(effect.statuses ?? [])];
    let save = statuses.map((s) => CONDITION_SAVES[s]).find(Boolean) ?? null;
    if (!save && effect.origin) {
      const origin = docOf(effect.origin);
      // Only a condition rides: an origin item names a save, but the effect
      // must also be a status or a timer, or every buff a spell grants would
      // sit on the rail as a harm.
      if (statuses.length || isTimer(effect)) save = saveKeyOf(origin?.system?.save);
    }
    if (!save) continue;
    const { clock, remaining, total } = effectClock(effect);
    riders.push({ id: effect.id, save, statuses, name: effect.name, img: effect.img, clock, remaining, total });
  }
  return riders;
}

/** A field's value before any effect touched it, read off the actor's source. */
const sourceValue = (actor, path) => num(path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), actor?._source));

/**
 * The signed modifier in force on each save: the shift every enabled effect
 * makes to the all-save modifier, plus the shift made to that save's own
 * target, each replayed from the field's source value the way Foundry
 * applies the changes (the lib's effect-scan), so a subtraction reads
 * negative and an override reads as the difference it makes. A change Foundry
 * did not apply (`countsOnce`: a condition two effects carry) is not replayed. The character's
 * conditions join each save's figure, a condition that reaches only some
 * saves joining only those: they reach the throw at the roll and are stored
 * on no field an effect-scan would find.
 */
export function saveModifiers(actor) {
  const all = netNumericChange(actor, "system.save.mod", sourceValue(actor, "system.save.mod"), { admit: countsOnce });
  const subject = subjectOf(actor);
  return Object.fromEntries(
    SAVE_KEYS.map((k) => {
      const key = `system.saves.${saveSystemKey(k)}.value`;
      // A change that LOWERS the target helps the throw; the cell states the
      // help as a positive number, the way a player reads it.
      return [k, all + rollMath("save", subject, undefined, { save: k }).total - netNumericChange(actor, key, sourceValue(actor, key))];
    }),
  );
}

/** The condition whose Armor Class rows the rail's tower mark reads. */
const DEFENDING = "defending";

/**
 * What the Defend action does to this character's Armor Class (RR 294): the
 * `defending` rows that apply now, read through `acMath` for each attack kind
 * and through `rollMath` for the Blast save. A row waiting on a shield the
 * character does not hold is not among them, and another condition's Armor
 * Class rows are left out. `value` is null where the row's figure is not
 * imported. Null when no row applies.
 *
 * @returns {{kinds: Array<{kind: string, value: number|null}>, save: {value: number|null}|null}|null}
 */
export function defendReading(actor) {
  const subject = subjectOf(actor);
  if (!subject) return null;
  const read = ({ parts, unpriced }) => {
    const mine = parts.filter((p) => p.condition === DEFENDING);
    if (mine.length) return { value: mine.reduce((n, p) => n + p.value, 0) };
    return unpriced.includes(DEFENDING) ? { value: null } : null;
  };
  const kinds = [];
  for (const kind of ATTACK_KINDS) {
    const row = read(acMath(subject, undefined, { kind }));
    if (row) kinds.push({ kind, ...row });
  }
  const save = read(rollMath("save", subject, undefined, { save: "blast" }));
  return kinds.length || save ? { kinds, save } : null;
}

/** Statuses on the actor that ride on a right-rail cell instead of a save. */
export function railConditions(actor) {
  const out = { move: [], hp: [], light: [] };
  for (const status of actor.statuses ?? []) {
    const cell = RAIL_CONDITIONS[status];
    if (cell) out[cell].push(status);
  }
  return out;
}

/**
 * Where this character stands, by light: "day" when the place it stands at is
 * daylit (`lightLevelOf`, the reading the party sheet's Light here line takes),
 * "dark" when it is not, null when it is on no scene at all. A character with no
 * token of its own reads the scene's sky (`skyIsDaylight`).
 */
function ambientLight(actor) {
  let token = null;
  let scene = null;
  try {
    token = actor.getActiveTokens?.(true, true)?.[0] ?? (actor.isToken ? actor.token : null) ?? null;
    scene = token?.parent ?? canvas?.scene ?? null;
  } catch {
    token = null;
    scene = null;
  }
  if (!scene) return null;
  const reading = token ? lightLevelOf(token) : null;
  if (reading) return reading.level === "daylight" ? "day" : "dark";
  return skyIsDaylight(scene) ? "day" : "dark";
}

/**
 * The brightest light this character is carrying lit and unshuttered, with its
 * burn-down. `reach` is the radius the entry stores and `turns` the imported
 * burn time (RR p. 265), each null when not imported; a lit source with no reach still answers, so the cell can
 * name the light that burns with a blank reach. `cite` is the page
 * the figures were read from.
 */
function litSource(actor) {
  let best = null;
  for (const light of bearerLights(actor)) {
    if (!light?.lit || light.shielded || !LIGHT_SOURCES[light.type]) continue;
    // The reach is what the entry stores; the burn total is the table's, loaded with the sheet's `frame` set.
    const { dim } = entryRadii(light);
    const { turns } = lightTableFigures(light.type);
    if (!best || (dim ?? -1) > (best.reach ?? -1)) {
      best = { id: light.id, type: light.type, reach: dim, turns, remaining: Number.isFinite(light.remaining) ? light.remaining : null };
    }
  }
  if (best) best.cite = lightCite();
  return best;
}

/**
 * The dark-sense this character sees by, if any: its kind and its reach. A
 * sense whose radius is not imported answers a null `range`, so the cell shows
 * no figure. `cite` is the page the senses table was read from; a lightless
 * reach read off the creature's own stat line is `stat`, with `statCite` the
 * page that line records ("" when none).
 */
function darkSense(actor) {
  const profile = senseProfile(actor);
  if (!profile.seesInDark) return null;
  // A blinded creature viewing by touch alone has no dark sense to show.
  if (profile.blinded && profile.visionMode === VISION_MODES.BLINDED) return null;
  if (profile.sightRange != null && !(profile.sightRange > 0)) return null;
  const kind = profile.visionMode === VISION_MODES.SHADOWY ? "shadowy" : "lightless";
  if (kind === "lightless" && profile.rangeSource === "stat") return { kind, range: profile.sightRange, cite: null, stat: true, statCite: itemCite(actor) };
  return { kind, range: profile.sightRange, cite: senseCite(kind) };
}

/**
 * Whether the bound class casts by gnosis. Such a tradition sets neither the
 * system's spell switch nor a pool the sheet can count, yet its invocations are
 * cast from the Magic tab.
 */
export const castsByGnosis = (classItem) => (classItem?.system?.casting ?? []).some((row) => row?.kind === GNOSIS_KIND);

/**
 * Read the actor into the frame snapshot (shape documented in view-model.mjs).
 * @param {Actor} actor
 * @param {object} [opts]
 * @param {object} [opts.loadout] the actor's loadout, when the caller holds one for this read
 */
export function snapshotFrame(actor, { loadout = getLoadout(actor) } = {}) {
  const sys = actor.system ?? {};
  const classItem = classForActor(actor);
  const level = Math.max(1, num(sys.details?.level, 1));
  const threshold = classItem ? classItem.system.nextXp?.(level) : null;

  const conditions = railConditions(actor);

  const hirelings = hirelingRoster(actor).length;

  const timers = (actor.appliedEffects ?? []).filter(isTimer).length + bearerLights(actor).filter((l) => l?.lit).length;
  const openLanguageSlots = actor.items.filter(isLanguageSlots).reduce((n, i) => n + num(freeSlots(i)), 0);

  return {
    id: actor.id,
    name: actor.name,
    img: actor.img,
    cls: {
      bound: Boolean(classItem),
      name: String(sys.details?.class ?? "") || (classItem?.name ?? ""),
      img: classItem?.img ?? null,
      level,
      title: String(sys.details?.title ?? ""),
    },
    tracked: earnsExperience(actor),
    xp: { value: num(sys.details?.xp?.value), next: threshold ?? num(sys.details?.xp?.next), bonus: num(sys.details?.xp?.bonus) },
    hp: { value: num(sys.hp?.value), max: num(sys.hp?.max) },
    ac: { value: num(sys.ac?.value), shield: shieldACInForce(actor, loadout), naked: unarmouredACInForce(actor, loadout), shielded: (loadout.shields?.length ?? 0) > 0, conditions: { defending: defendReading(actor) } },
    acMode: sheetFlag(actor).acMode ?? "shield",
    move: {
      modes: Object.fromEntries(Object.entries(sys.movementacks ?? {}).map(([k, v]) => [k, num(v)])),
      pct: num(sys.encumbrance?.pct),
      breakpoints: sys.encumbrance?.breakpoints ?? { low: 0, mid: 0, high: 100 },
      conditions: conditions.move,
    },
    grip: {
      weapons: loadout.weapons.map((w) => ({ id: w.item.id, name: referredName(w.item), twoHanded: Boolean(w.wieldTwoHanded), canTwoHand: Boolean(w.canTwoHand), grip: w.grip, blocked: Boolean(w.gripBlocked) })),
      shieldInHand: (loadout.handShields?.length ?? 0) > 0,
      cleaves: num(sys.fight?.cleaves),
      handsUsed: loadout.handsUsed,
      handBudget: loadout.handBudget,
    },
    light: {
      lit: litSource(actor),
      ambient: ambientLight(actor),
      sense: darkSense(actor),
      blinded: conditions.light.length > 0,
    },
    saves: Object.fromEntries(SAVE_KEYS.map((k) => [k, num(sys.saves?.[saveSystemKey(k)]?.value)])),
    riders: saveRiders(actor),
    saveMods: saveModifiers(actor),
    hpConditions: conditions.hp,
    formation: formationOf(actor),
    party: partyOf(actor),
    caster: Boolean(sys.spells?.enabled) || poolState(actor).length > 0 || castsByGnosis(classItem),
    spellLists: listNames(classItem?.system?.casting),
    listsWaiting: listsWaiting(actor),
    cast: castOf(actor),
    pending: pendingChoices(actor).length + openLanguageSlots,
    followers: hirelings,
    timers,
    hasClass: Boolean(classItem),
    unansweredPaths: classItem ? unansweredGroups(classItem.system, actorPaths(actor)).length : 0,
    pins: Array.isArray(sheetFlag(actor).pins) ? sheetFlag(actor).pins : [],
    retainer: inService(actor),
    pendingCalamity: inService(actor) && actor.getFlag(MODULE_ID, FLAG_RECORD)?.special?.pendingCalamity ? 1 : 0,
  };
}

/**
 * What the cast column reads off the actor: each spell item (id, name, level,
 * whether it summons) and each caster-side cast record, with the clock the
 * Effects tab shows for it (`effectClock`) and when it was made, which orders
 * the newest first. A record the module has announced as ended stays on the
 * actor and carries `ended`.
 * @param {Actor} actor
 * @returns {{owner: boolean, spells: {id: string, name: string, level: number, summon: boolean}[],
 *   records: {id: string, name: string, img: string|null, clock: string, remaining: number|null, total: number,
 *   created: number, ended: boolean}[]}}
 */
export function castOf(actor) {
  const spells = [...(actor.items ?? [])]
    .filter((i) => i.type === ITEM_TYPE.spell)
    .map((i) => ({ id: i.id, name: i.name, level: Math.max(0, num(i.system?.lvl)), summon: isSummonSpell(i) }));
  const records = [...(actor.effects ?? [])]
    .filter((e) => spellEffectOf(e)?.role === "caster")
    .map((e) => {
      const { clock, remaining, total } = effectClock(e);
      return { id: e.id, name: e.name, img: e.img ?? null, clock, remaining, total, created: num(e._stats?.createdTime), ended: spellEffectOf(e).ended != null };
    });
  return { owner: Boolean(actor.isOwner), spells, records };
}

/** The party this character marches in, through the formation feature's own read. */
export function formationOf(actor) {
  const f = globalThis.acksExtras?.formation?.getFormationForActor?.(actor.id) ?? null;
  return f ? { id: f.id, name: f.name ?? f.label ?? "" } : null;
}

/** The scene the party cell counts on: the one on the canvas, else the world's active one. */
export const currentScene = () => canvas?.scene ?? game.scenes?.active ?? null;

/**
 * The character's summons on a scene: each token whose actor names this
 * character as summoner, with the record the module's own summoning stamped,
 * or null for one bound by hand, then each summon riding in a party token that
 * stands on the scene (`held`: its party and member id, `tokenId` null). A
 * deployed party member is a scene token and is listed once, as a token. An
 * entry's `party` names the party a held summon rides in (its id and name as
 * the roster lists it), null for a scene token.
 * @param {Actor} actor
 * @param {Scene|null} [scene]  omitted, the one the party cell counts on
 * @returns {{tokenId: string|null, held: {partyId: string, actorId: string}|null, party: {id: string, name: string}|null, name: string, img: string|null, record: object|null}[]}
 */
export function summonsOnScene(actor, scene = currentScene()) {
  const out = summonsOf(actor, { scene })
    .map((t) => ({ tokenId: t.id, held: null, party: null, name: t.name, img: t.texture?.src ?? t.actor?.img ?? null, record: summonRecordOf(t.actor) }));
  if (!scene) return out;
  for (const h of heldSummonsOf(actor)) {
    if (getFormation(h.partyId)?.sceneId !== scene.id) continue;
    out.push({ tokenId: null, held: { partyId: h.partyId, actorId: h.actorId }, party: { id: h.partyId, name: h.partyName }, name: h.name, img: h.img, record: h.record });
  }
  return out;
}

/**
 * The character's own party, and who of it is on the scene: the henchmen
 * (with a pending calamity read off the henchmen record), the summons
 * (`summonsOnScene`), and the formation with
 * whether its party token is on this scene and how many of its members are.
 */
export function partyOf(actor) {
  const scene = currentScene();
  const tokens = scene ? [...scene.tokens] : [];
  const tokensOf = (id) => tokens.filter((t) => t.actorId === id);
  const henchmen = hirelingRoster(actor)
    .map((h) => {
      const mine = tokensOf(h.id);
      return {
        id: h.id,
        name: h.name,
        img: h.img,
        type: h.type,
        onScene: mine.length > 0,
        tokenIds: mine.map((t) => t.id),
        calamity: Boolean(h.getFlag(MODULE_ID, FLAG_RECORD)?.special?.pendingCalamity),
      };
    });
  const summons = summonsOnScene(actor, scene);

  let formation = null;
  const record = globalThis.acksExtras?.formation?.getFormationForActor?.(actor.id) ?? null;
  if (record) {
    // A member is out on the scene when the record's own bodies stand on it
    // (`deployedTokens`); a rider in the party token, or a token left behind
    // by an earlier deployment, is not.
    formation = {
      id: record.id,
      name: record.name ?? "",
      onScene: Boolean(scene) && record.sceneId === scene.id,
      membersOnScene: realMembers(record).filter((m) => deployedTokens(m, scene).length > 0).length,
    };
  }
  return {
    scene: scene?.name ?? null,
    henchmen,
    summons,
    formation,
    calamity: henchmen.filter((h) => h.calamity).length,
  };
}

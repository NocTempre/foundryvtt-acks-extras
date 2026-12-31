/* global game, ChatMessage */
/**
 * The Rolls tab: every throw the character can make, gathered into groups,
 * and the one function that makes one of them.
 *
 * Nothing here invents a throw. A row is pressed on the one click rule, a right
 * click opening its board (`lib/sheet-throws.mjs`): saves, the healing rate and
 * surprise roll there; adventuring throws, loyalty, morale and the two attack
 * boxes go through the system's own actor methods, each with its one wrapper; a weapon's modes go through the item
 * sheet's roll rows (core's targeting pipeline with the mode forced); an
 * ability's throws go through the abilities feature's roller. Initiative
 * rolls through the combat tracker when the character is a combatant and
 * through core's initiative formula otherwise; surprise rolls the die with
 * the character's modifier and states no threshold (DECISIONS 2026-09-03).
 *
 * Row ids are stable strings because the pinned rolls are stored by id:
 * `save:death`, `esc:<effectId>:<condition>:<option>` (a way out of a held condition, never pinned), `adv:climb`, `init`, `surprise:avoid`, `atk:melee`, `bhr`,
 * `unarmed`, `morale`, `loyalty`, `wpn:<itemId>:atk:<mode>` (the item sheet's
 * own row id after the item id), `abl:<itemId>:<key>`, `grant:<ref>:<key>` (a
 * throw a spell grants: the proficiency's reference and the throw's key, so a
 * record cast by another character and one cast on oneself are one row; held by
 * no item, so its row has none). A grant a record holds is a gold row that rolls
 * for as long as the record lasts; one the character could cast on itself and
 * has not is a pale row that shows and does not roll (`latent`), and `post:<itemId>` —
 * an ability with no throw, which posts its card instead of rolling. Its own
 * kind, so a throw added later can never take its id.
 */
import { LANG, SAVE_KEYS, ADVENTURING_KEYS } from "./constants.mjs";
import { makeLoc, numOrNull, toNum as num } from "../lib/util.mjs";
import { inService } from "../lib/actor-read.mjs";
import { healRate } from "../lib/heal-rate.mjs";
import { FRAME_LANG_PREFIX } from "../lib/frame.mjs";
import { carriesMorale, signed } from "./view-model.mjs";
import { rollGroups as itemRollGroups, rollById as itemRollById } from "../equipment/item-sheet/rolls.mjs";
import { rollUnarmed, rollNatural, naturalAttackRows, naturalAttackType, unarmedStrike, naturalStrike } from "../equipment/actions.mjs";
import { unarmedDieOf, unarmedDieSource, unarmedDieCite, attackTypeOfRow, heldGrip } from "../equipment/attack-mods.mjs";
import { getLoadout } from "../equipment/loadout.mjs";
import { attackBonusOf } from "../lib/patches/attack-throw.mjs";
import { partsText } from "../equipment/attack-tip-text.mjs";
import { containedIn } from "../equipment/containers.mjs";
import { rollsOf, keyOf, rollAbility, throwText, throwProvenance, noteProvenance, autoText, grantedThrows, availableThrows, rollGrantedThrow, warmBorrowedClasses, scoreTerm, scoreText, rollLabels } from "../abilities/ability-rolls.mjs";
import { renderRollCard } from "../lib/roll-card.mjs";
import { PARTY_CHECKS, autoCardRow, conditionBonus, savedIdOf } from "../formation/party-rolls.mjs";
import { adventuringThrow } from "../abilities/adventuring-throw.mjs";
import { damageTypeOf, damageTypeLabel } from "../lib/damage-type.mjs";
import { ITEM_TYPE } from "../lib/vocab.mjs";
import { saveSystemKey, saveLabel } from "./snapshot.mjs";
import { isAdventuring } from "../classes/grants.mjs";
import { boardOptions } from "../lib/attack-board.mjs";
import { pressFormula, pressInitiative, pressSave, pressSurprise } from "../lib/sheet-throws.mjs";
import { blankLoyaltyCite } from "../lib/score-bounds.mjs";
import { escapeEntries, escapePresses, rollEscapeId, targetRefs } from "../equipment/escape.mjs";
import { notifyGuidance } from "../lib/notify.mjs";
import { referredName } from "../lib/item-model.mjs";

const UNARMED_PREFIX = "ACKS-EQUIPMENT.unarmedDie";

const loc = makeLoc(LANG);
const frameLoc = makeLoc(FRAME_LANG_PREFIX);

/**
 * Where an Adventuring row's figure came from: the source that won, with the
 * other figure when there is one, and the page the skill's import names. Text
 * for `data-tooltip-text`; no figure is written here, only the actor's own.
 */
function adventuringTip(found) {
  if (found.auto) return autoText({ record: found.record });
  // A figure left blank for want of an import carries its page alone.
  if (found.missing) return game.i18n.localize("ACKS-FORMATION.doors.page.bash");
  return [adventuringBase(found), noteProvenance(found.record)].filter(Boolean).join(" · ");
}

/** The figure's own sentence: where it was read from, its parts and the other figure. A figure a spell set has none but the spell's. */
function adventuringBase(found) {
  if (found.source === "stored" && found.record?.set) return "";
  const cite = found.cite ? ` (${found.cite})` : "";
  const fill = { target: num(found.target), other: num(found.other), skill: found.skillName ?? "", cite };
  const included = (found.parts ?? []).length
    ? ` ${loc("rolls.adv.parts", { parts: found.parts.map((p) => `${p.label} ${signed(p.value)}${p.cite ? ` (${p.cite})` : ""}`).join(", ") })}`
    : "";
  if (found.source === "skill") return loc(found.other == null ? "rolls.adv.fromSkillOnly" : "rolls.adv.fromSkill", fill) + included;
  if (found.source === "standIn") {
    const stand = { ...fill, skill: found.standIn.name, cite: found.standIn.cite ? ` (${found.standIn.cite})` : "" };
    return loc(found.other == null ? "rolls.adv.fromStandInOnly" : "rolls.adv.fromStandIn", stand) + included;
  }
  if (found.target == null) return "";
  return loc(found.skillName ? "rolls.adv.fromStoredBetter" : "rolls.adv.fromStored", fill) + included;
}

/**
 * The Unarmed Strike row's line and what rides beside it: the die the strike
 * rolls, then where the character stands. A die kept on the character carries
 * the "set by hand" mark, and its owner a control that clears it. The tooltip
 * says where the figure came from and names the page, never the figure's rule.
 */
function unarmedRowParts(actor) {
  const eq = makeLoc(UNARMED_PREFIX);
  const die = unarmedDieOf(actor);
  const source = unarmedDieSource(actor);
  const canClear = source === "character" && Boolean(actor.canUserModify?.(game.user, "update"));
  const tips = {
    character: () => eq("markTip", { name: actor.name }) + (canClear ? eq("clearTip") : ""),
    import: () => eq("world", { page: unarmedDieCite(actor) ?? "" }),
    override: () => eq("override"),
  };
  return {
    line: [die, loc("rolls.state.unarmed")].filter(Boolean).join(" · "),
    lineTip: source ? tips[source]() : eq("none"),
    mark: source === "character" ? eq("mark") : "",
    clear: canClear ? { text: eq("clear"), label: eq("clearLabel", { name: actor.name }), tip: eq("clearButtonTip", { name: actor.name }) } : null,
  };
}

/** Where a weapon is, as the line under its row. */
function weaponState(actor, item, loadout) {
  if (containedIn(item)) {
    const box = actor.items.get(containedIn(item));
    return loc("rolls.state.stowed", { name: box?.name ?? "" });
  }
  if (loadout.weapons.some((w) => w.item.id === item.id)) return loc("rolls.state.wielded");
  return loc("rolls.state.carried");
}

/**
 * Build the roll groups for an actor.
 * @param {Actor} actor
 * @param {object} [opts]
 * @param {object} [opts.loadout] the actor's loadout, when the caller holds one for this read
 * @returns {{groups: object[], ids: string[]}}
 */
export function rollInventory(actor, { loadout: held } = {}) {
  const sys = actor.system ?? {};
  const groups = [];
  const pins = new Set(Array.isArray(actor.getFlag("acks-extras", "sheet")?.pins) ? actor.getFlag("acks-extras", "sheet").pins : []);
  const row = (id, label, value, extra = {}) => ({ id, label, value, line: "", big: false, eq: false, rollable: true, pinned: pins.has(id), item: null, ...extra });

  groups.push({
    key: "saves",
    name: loc("rolls.group.saves"),
    rows: SAVE_KEYS.map((k) => row(`save:${k}`, saveLabel(k), `${num(sys.saves?.[saveSystemKey(k)]?.value)}+`)),
  });

  // One line per way out of each held condition; a cause's effect id is no id a pin can keep, so its rows take none.
  const refs = targetRefs();
  const escapeRows = escapeEntries(actor).flatMap((entry) => escapePresses(actor, entry, refs).map((p) => row(p.id, p.name, p.figure, { tip: p.tip, noPin: true })));
  if (escapeRows.length) groups.push({ key: "escape", name: loc("rolls.group.escape"), rows: escapeRows });

  const surprise = sys.surprise ?? {};
  groups.push({
    key: "initiative",
    name: loc("rolls.group.initiative"),
    rows: [
      row("init", game.i18n.localize("ACKS.Initiative"), signed(num(sys.initiative?.value))),
      row("surprise:others", game.i18n.localize("ACKS.SurpriseOthers"), signed(num(surprise.surpriseothers))),
      row("surprise:avoid", game.i18n.localize("ACKS.AvoidSurprise"), signed(num(surprise.avoidsurprise))),
    ],
  });

  // The throw leads each attack's figure; an actor with no number for it shows the bonus alone.
  const T = numOrNull(sys.attack?.throw);
  const lead = T == null ? "" : `${T}+ · `;
  // Every attack row states the figure its own press rolls (`attackBonusOf`) and lists its parts.
  const figure = (f) => (f ? `${lead}${signed(f.total)}` : lead.replace(/ · $/, ""));
  const parts = (f) => (f?.parts.length ? { tip: partsText(f.parts) } : {});
  const melee = attackBonusOf(actor, "melee");
  const missile = attackBonusOf(actor, "missile");
  const loadout = held ?? getLoadout(actor);
  const attackRows = [
    row("atk:melee", game.i18n.localize("ACKS.Melee"), figure(melee), { big: true, ...parts(melee) }),
    row("atk:missile", game.i18n.localize("ACKS.Missile"), figure(missile), { big: true, ...parts(missile) }),
  ];
  const wielded = new Set(loadout.weapons.map((w) => w.item.id));
  const weapons = actor.items.filter((i) => i.type === ITEM_TYPE.weapon);
  weapons.sort((a, b) => Number(wielded.has(b.id)) - Number(wielded.has(a.id)) || a.name.localeCompare(b.name));
  for (const item of weapons) {
    const modes = itemRollGroups(item, actor, { maneuvers: false }).find((g) => g.key === "attackModes")?.rows ?? [];
    const typeLabel = damageTypeOf(item) ? damageTypeLabel(damageTypeOf(item)) : "";
    const state = weaponState(actor, item, loadout);
    for (const mode of modes) {
      const missileMode = mode.id === "atk:missile";
      const key = missileMode ? "missile" : "melee";
      const rolled = attackBonusOf(actor, attackTypeOfRow(item, key), { item, damageMode: missileMode ? null : heldGrip(actor, item).mode });
      const suffix = mode.twoHanded ? loc("rolls.mode.twoHanded") : missileMode && item.system?.melee ? loc("rolls.mode.thrown") : "";
      attackRows.push(
        row(`wpn:${item.id}:${mode.id}`, suffix ? `${referredName(item)}, ${suffix}` : referredName(item), figure(rolled), {
          ...parts(rolled),
          line: [`${mode.v} ${typeLabel}`.trim(), state].filter(Boolean).join(" · "),
          lineTip: mode.tip ?? "",
          eq: wielded.has(item.id),
          pinned: Boolean(item.system?.favorite),
          item: item.id,
          mods: mode.mods,
        }),
      );
    }
  }
  if (!loadout.weapons.length) {
    const strike = attackBonusOf(actor, "melee", { item: unarmedStrike(actor) });
    attackRows.push(row("unarmed", game.i18n.localize("ACKS-EQUIPMENT.action.unarmed"), figure(strike), { ...parts(strike), ...unarmedRowParts(actor) }));
  }
  // A natural attack a power's row grants: its own row, never a weapon of the character's, so it stands whatever is in hand.
  for (const entry of naturalAttackRows(actor)) {
    const typeKey = naturalAttackType(entry.row);
    const line = [String(entry.row.roll ?? "").trim(), typeKey ? damageTypeLabel(typeKey) : "", loc("rolls.state.natural")].filter(Boolean).join(" · ");
    // A row with no die rolls nothing; its figure is the character's own melee throw.
    const strike = naturalStrike(actor, entry);
    const natural = strike ? attackBonusOf(actor, "melee", { item: strike }) : melee;
    attackRows.push(row(`nat:${entry.item.id}:${entry.key}`, entry.item.name, figure(natural), { line, item: entry.item.id, ...parts(natural) }));
  }
  groups.push({ key: "attack", name: loc("rolls.group.attack"), note: loc("rolls.note.throwBonus"), rows: attackRows });

  groups.push({
    key: "recovery",
    name: loc("rolls.group.recovery"),
    rows: [row("bhr", game.i18n.localize("ACKS.HealingRate"), healRate(actor)?.die ?? "")],
  });

  // Each row is the better of the stored figure and the held skill's throw
  // (`adventuringThrow`). The skill throw a row stands for is left out of the
  // proficiencies below, so it is listed once.
  const backed = new Set();
  groups.push({
    key: "adventuring",
    name: loc("rolls.group.adventuring"),
    rows: ADVENTURING_KEYS.map((k) => {
      const found = adventuringThrow(actor, k);
      if (found.backs) backed.add(`${found.backs.itemId}:${found.backs.rollKey}`);
      const shown = found.auto ? game.i18n.localize("ACKS-ABILITIES.roll.autoShort") : found.target == null ? "—" : `${found.target}+`;
      return row(`adv:${k}`, game.i18n.localize(`ACKS.adventuring.${k}`), shown, {
        line: found.source === "skill" ? found.skillName : (found.standIn?.name ?? ""),
        tip: adventuringTip(found),
      });
    }),
  });

  // The Adventuring proficiency's own throws are the five the group above
  // already lists from the system's fields, which Stats edits; listing the
  // item's copy too doubles every one of them.
  const profRows = [];
  for (const item of actor.items.filter((i) => i.type === ITEM_TYPE.ability && !isAdventuring(i))) {
    const rolls = rollsOf(item);
    const names = rolls.length > 1 ? rollLabels(rolls, (r) => throwText(r, actor, item)) : [];
    rolls.forEach((r, i) => {
      const key = keyOf(r, i);
      if (backed.has(`${item.id}:${key}`)) return;
      const term = scoreTerm(r, actor);
      const label = names[i] ? `${item.name} · ${names[i]}` : item.name;
      profRows.push(
        row(`abl:${item.id}:${key}`, label, throwText(r, actor, item), {
          line: term ? scoreText(term, r) : "",
          pinned: Boolean(item.system?.favorite),
          item: item.id,
          // Where a spell record moved the figure the value says so; blank keeps the row as it was.
          tip: throwProvenance(r, actor, item),
        }),
      );
    });
  }
  // A throw a spell record grants stands in the same group, in the same row, for as long as its record lasts (gold, whoever cast it).
  const grantLabel = (g) => (g.label ? `${g.name} · ${g.label}` : g.name);
  for (const g of grantedThrows(actor)) {
    profRows.push(row(g.id, grantLabel(g), g.text, { line: g.spell, tip: g.tip, granted: true }));
  }
  // A throw the character could cast on itself and has not stands beside them, pale and display only: it rolls nothing and cannot be pinned.
  for (const g of availableThrows(actor, { viewer: game.user })) {
    profRows.push(row(g.id, grantLabel(g), g.text, { line: g.spell, tip: g.tip, latent: true, rollable: false, pinned: false }));
  }
  if (profRows.length) groups.push({ key: "proficiencies", name: loc("rolls.group.proficiencies"), rows: profRows });

  // Every ability with no throw, as a row that posts its card: a starred one
  // reaches the folded card like any pinned roll, and an unstarred one stays
  // here rather than vanishing when its star is cleared.
  const postRows = actor.items
    .filter((i) => i.type === ITEM_TYPE.ability && !isAdventuring(i) && !rollsOf(i).length)
    .map((item) => row(`post:${item.id}`, item.name, "", { post: true, pinned: Boolean(item.system?.favorite), item: item.id }));
  if (postRows.length) groups.push({ key: "post", name: loc("rolls.group.post"), rows: postRows });

  const morale = () => row("morale", game.i18n.localize("ACKS.details.morale"), signed(num(sys.details?.morale)));
  // An empty Loyalty field is a blank figure that names the page printing it; the row still rolls, and the roll refuses with the reason.
  const loyalty = () => {
    const score = numOrNull(sys.retainer?.loyalty);
    return row("loyalty", game.i18n.localize("ACKS.Loyalty"), score === null ? "" : signed(score), score === null ? { tip: blankLoyaltyCite() } : {});
  };
  if (inService(actor)) {
    groups.push({
      key: "retainer",
      name: loc("rolls.group.retainer"),
      rows: [morale(), loyalty()],
    });
  } else if (carriesMorale(actor)) {
    groups.push({ key: "morale", name: game.i18n.localize("ACKS.details.morale"), rows: [morale()] });
  }

  // A pale row is no roll, so its id is no id a pin can name.
  return { groups, ids: groups.flatMap((g) => g.rows.filter((r) => !r.latent && !r.noPin).map((r) => r.id)) };
}

/**
 * The id an adventuring throw's saved change is kept under: the party check's own where one is made on the same figure.
 * @param {string} key
 * @returns {string}
 */
function adventuringId(key) {
  const cfg = Object.values(PARTY_CHECKS).find((check) => check.advKey === key);
  return cfg ? savedIdOf(cfg) : `check-${key}`;
}

/**
 * What an adventuring figure is made of, as the board and the card name it: its source, each bonus, and the conditions.
 * @param {Actor.Stored} actor
 * @param {{source: string, standIn: {name: string} | null, skillName: string | undefined, parts: {kind?: string, label: string, value: number}[]}} found
 * @returns {string}
 */
function adventuringSource(actor, found) {
  /** @type {Record<string, string | undefined>} */
  const names = { standIn: found.standIn?.name, skill: found.skillName };
  const by = names[found.source];
  const conditions = conditionBonus(actor);
  const parts = found.parts.filter((part) => part.kind !== "conditions");
  if (conditions) parts.push({ label: game.i18n.localize("ACKS-FORMATION.audit.part.conditions"), value: conditions });
  return [by, ...parts.map(({ label, value }) => `${label} ${signed(value)}`)].filter(Boolean).join(", ");
}

/**
 * Make one roll by id; `asFilled` throws an attack with the worked-out values and no window. Returns false when the id names nothing rollable.
 */
export async function rollById(actor, id, /** @type {{event?: unknown, asFilled?: boolean}} */ { event, asFilled = false } = {}) {
  const [kind, a] = String(id).split(":", 2);
  // What follows an item id is the item's own roll key, and a weapon's is the
  // item sheet's row id, which carries a colon of its own (`atk:missile`): it
  // is the whole remainder, never one segment. Cut to one, every weapon mode
  // reads as `atk` and rolls as melee.
  const rest = String(id).split(":").slice(2).join(":");
  const sys = actor.system ?? {};
  // Core builds an attack's target from the actor's own throw, so an attack
  // with none to build it from is refused rather than rolled against nothing.
  if ((kind === "atk" || kind === "unarmed" || kind === "nat" || (kind === "wpn" && rest.startsWith("atk:"))) && numOrNull(sys.attack?.throw) == null) {
    notifyGuidance("warn", loc("rolls.noAttackThrow"));
    return false;
  }
  switch (kind) {
    case "save":
      return pressSave(actor, saveSystemKey(a), event);
    case "esc":
      return rollEscapeId(actor, String(id).split(":").slice(1).join(":"), { event });
    case "adv": {
      // The derived figure is thrown against in place of the stored one
      // wherever it differs; the throw's wrapper applies the conditions to it.
      await warmBorrowedClasses(actor);
      const found = adventuringThrow(actor, a);
      // A spell made it automatic: nothing is rolled. A held skill's throw posts its own card; the stored figure has none, so a line says so.
      if (found.auto) {
        const via = found.via ? actor.items.get(found.via.itemId) : null;
        if (via) await rollAbility(via, found.via.rollKey, { event });
        else {
          // One line on the party card's own format.
          const tip = autoText({ record: found.record });
          const content = renderRollCard({ title: game.i18n.localize(`ACKS.adventuring.${a}`), subtitle: actor.name, sections: [{ rows: [autoCardRow({ name: actor.name, source: tip, sourceTip: tip })] }] });
          await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content });
        }
        return true;
      }
      // A figure the throw needs is not imported: nothing is rolled against a wrong one.
      if (found.missing) {
        notifyGuidance("warn", game.i18n.localize("ACKS-FORMATION.doors.refuse.missing"));
        return false;
      }
      const stored = Number(sys.adventuring?.[a]);
      const press = event ? { press: { id: adventuringId(a), source: adventuringSource(actor, found) } } : {};
      await actor.rollAdventuring(a, { event, ...press, ...(found.source === "skill" ? { proficient: true } : {}), ...(found.target != null && found.target !== stored ? { target: found.target } : {}) });
      return true;
    }
    case "bhr": {
      const rate = healRate(actor);
      if (rate) await pressFormula(actor, { id: "healing", title: game.i18n.localize("ACKS.roll.bhr"), formula: rate.die, data: actor.getRollData?.() ?? sys, event });
      return true;
    }
    case "morale":
      await actor.rollMorale({ event });
      return true;
    case "loyalty":
      await actor.rollLoyalty({ event, press: true });
      return true;
    case "unarmed":
      await rollUnarmed(actor, { event, asFilled });
      return true;
    case "nat": {
      // The id names the power and the row; a row since rewritten names nothing.
      const entry = naturalAttackRows(actor).find((e) => e.item.id === a && e.key === rest);
      if (!entry) return false;
      await rollNatural(actor, entry, { event });
      return true;
    }
    case "atk":
      // Core's own attack boxes: the character's throw with no weapon named.
      await actor.makeAttackThrow({ attackType: a, ...boardOptions(event, asFilled) });
      return true;
    case "init":
      return pressInitiative(actor, "1d6 + @initiative.value", event);
    case "surprise":
      return pressSurprise(actor, a, event);
    case "wpn": {
      const item = actor.items.get(a);
      if (!item) return false;
      return itemRollById(item, rest, { event, asFilled });
    }
    case "abl": {
      const item = actor.items.get(a);
      if (!item) return false;
      await rollAbility(item, rest, { event });
      return true;
    }
    case "grant": {
      // The whole id names the grant: the proficiency's reference and the throw's key, both already inside it.
      const rolled = await rollGrantedThrow(actor, { id: String(id) }, { event });
      return rolled != null;
    }
    case "post": {
      const item = actor.items.get(a);
      if (!item) return false;
      await item.showChatCard();
      return true;
    }
    default:
      notifyGuidance("warn", frameLoc("rollUnknown"));
      return false;
  }
}

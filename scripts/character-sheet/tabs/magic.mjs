/* global game */
/**
 * The Magic group's data. Where the bound class casts from a list, each list has
 * a tab of its own with that list's slot row per level (`spellStanding`), and a
 * spell on none of them stands on the Spell book tab; otherwise one tab holds the system's
 * spells by level with the slot pair core stores
 * (`system.spells.<n>`). One row builder serves both. Under a list whose caster
 * chooses its repertoire, each level with a slot also counts the spells in the
 * repertoire against its places, and each row carries the toggle that keeps the
 * spell in the spell book only (`FLAG_BOOK_ONLY`). The pools are the
 * classes feature's, derived from the class document; the
 * power section stays on the strip the Casting tab mounts. Present only for a caster. A summoning spell's row also carries how
 * many of its creatures stand on the scene the party cell counts on, and how
 * many of those ride in a party (`summonRowOf`), and any
 * spell's row carries a cast declared in a fight and still waiting for the
 * caster's turn (`declaredRowOf`).
 */
import { LANG } from "../constants.mjs";
import { countKey, makeLoc } from "../../lib/util.mjs";
import { formsRepeated } from "../../magic/spell-forms-live.mjs";
import { deityView, knownMarks } from "../../magic/spell-known-live.mjs";
import { automationOn } from "../../lib/automations.mjs";
import { sourcePageOf } from "../../lib/source-stamp.mjs";
import { poolState } from "../../classes/casting.mjs";
import { repertoireParts } from "../../magic/repertoire-parts.mjs";
import { classForActor } from "../../classes/registry.mjs";
import { MODULE_ID, FLAG_SPELL, LANG_PREFIX as MAGIC_LANG } from "../../magic/constants.mjs";
import { repertoireMods, spellStanding, spellCapacity, spellRead } from "../../magic/cast-capacity.mjs";
import { signatureKept } from "../../magic/signature.mjs";
import { listGate } from "../../magic/cast-plan.mjs";
import { ITEM_TYPE } from "../../lib/vocab.mjs";
import { formulaList } from "../../magic/formula-list.mjs";
import { isSummonSpell } from "../../magic/summon-spell.mjs";
import { spellEffectOf } from "../../magic/spell-effect.mjs";
import { declarationShown, fightPhrase } from "../../magic/declared-fight.mjs";
import { storedSystem, standingBySpell } from "../view-model.mjs";
import { summonsOnScene, currentScene } from "../snapshot.mjs";
import { magicPages } from "./magic-pages.mjs";
import { listsWaiting } from "../../magic/lists-waiting.mjs";

const loc = makeLoc(LANG);

/**
 * What a spell's row shows of a cast declared in a fight and waiting for the
 * caster's turn: the tag, the line under the name and the tag's tooltip. The
 * fight is named where one answers (its scene, and the round declared in where
 * the record holds one) and left out where none does; a summoning is placed at
 * the turn and any other spell is cast. There is no control to withdraw it: the
 * row only reads. Null where the spell has no declaration standing.
 *
 * @param {object[]} records  the caster's spell records, as `spellEffectOf` reads them
 * @param {{uuid: string, name: string}} spell
 * @param {{name: string, combatOf: (id: string) => object|null}} from  the caster's name and the fight lookup
 * @returns {{tag: string, line: string, tip: string}|null}
 */
export function declaredRowOf(records, spell, { name, combatOf }) {
  const shown = declarationShown(records, spell.uuid, { combatOf });
  if (!shown) return null;
  const fight = fightPhrase(shown.fight, (key, data) => game.i18n.format(`ACKS-MAGIC.cast.dialog.${key}`, data));
  const tipKey = `${isSummonSpell(spell) ? "declaredTip" : "declaredTipCast"}${fight ? "" : "NoFight"}`;
  return {
    tag: loc("magic.declared"),
    line: loc(fight ? "magic.declaredLine" : "magic.declaredLineNoFight", { fight, name }),
    tip: loc(`magic.${tipKey}`, { spell: spell.name, fight, name }),
  };
}

/**
 * What a summoning spell's row shows of the creatures it left standing: the
 * count, its label, the count's tooltip and, where some ride in a party, a
 * second figure for them. The tooltip names the scene the creatures stand on,
 * or the party where every one of them is held in one; the joined figure names
 * the parties (an entry's `party`, `summonsOnScene`). Where none is held,
 * `joined` is null.
 *
 * @param {{party?: {name?: string}|null}[]} entries  the spell's `summonsOnScene` entries
 * @param {{scene: {name?: string}|null}} from  the scene the row is read on
 * @returns {{standing: number, label: string, tip: string, joined: {n: number, label: string, tip: string}|null}}
 */
export function summonRowOf(entries, { scene }) {
  const n = entries.length;
  const held = entries.filter((e) => e.party);
  const party = [...new Set(held.map((e) => e.party.name).filter(Boolean))].join(", ");
  const tip = held.length === n && n > 0 ? game.i18n.format(countKey(`${LANG}.magic.standingTipParty`, n), { n: String(n), party }) : game.i18n.format(countKey(`${LANG}.magic.standingTip`, n), { n: String(n), scene: scene?.name ?? "—" });
  return {
    standing: n,
    label: loc("magic.standing", { n }),
    tip,
    joined: held.length ? { n: held.length, label: loc("magic.joined", { n: held.length, party }), tip: game.i18n.format(countKey(`${LANG}.magic.standingTipParty`, held.length), { n: String(held.length), party }) } : null,
  };
}

/** One list as the Magic tab names it: its label, then the level the spell stands at under it where one is known. */
const listShown = (l) => (l.level == null ? l.label : `${l.label} ${l.level}`);

/**
 * The words of a spell row's lists line and its tooltip, from one appearance
 * `spellStanding` gave: under a heading, its own list then "also" the others;
 * under "Other spells", every list it names. Null where the spell names none.
 * The tooltip says where the lists were read from: the spell flag's own
 * citation, the flag with none, or core's class field where the flag lists none.
 *
 * @param {{lists: {label: string, level: number|null, fromClass: boolean}[], own: object|null, also: object[]}} entry
 * @param {string} cite  the spell flag's `cite`
 * @returns {{text: string, tip: string}|null}
 */
export function listsLineOf(entry, cite = "") {
  if (!entry.lists.length) return null;
  const text = entry.own
    ? [listShown(entry.own), entry.also.length ? loc("magic.listsAlso", { lists: entry.also.map(listShown).join(", ") }) : ""].filter(Boolean).join(" · ")
    : entry.lists.map(listShown).join(" · ");
  const tip = entry.lists.every((l) => l.fromClass) ? loc("magic.listsTipClass") : cite ? loc("magic.listsTipCite", { cite }) : loc("magic.listsTip");
  return { text, tip };
}

/**
 * What the Magic tab reads of a caster before it draws a row, shared with every
 * surface that offers a spell by the tab's own words: the class the caster is
 * bound to, its pools, where each spell stands (`spellStanding`), and the
 * builders that read them: `gateOf` is the verdict a list raises against a cast
 * (`listGate`, blocking a seat that is not a GM and warning one that is),
 * `gateFor` applies it to a row (none in levels mode, none where a declared cast
 * already spent the slot), `declaredOf` finds that declaration, `provenance`
 * picks a tooltip's plain or cited form from the class document's own citation,
 * and `slotTip` is a slot row's tooltip.
 *
 * @param {Actor} actor
 * @param {{isGM?: boolean}} [seat]  whether the viewing seat is a GM
 */
export function magicStanding(actor, { isGM = false } = {}) {
  const sys = actor.system ?? {};
  // The slot maximum is an input: it renders the stored value, which a submit writes back.
  const stored = storedSystem(actor);
  const spells = actor.items.filter((i) => i.type === ITEM_TYPE.spell);
  const records = [...(actor.effects ?? [])].map((effect) => spellEffectOf(effect)).filter((record) => record?.pending);
  const combatOf = (id) => (id ? (game.combats?.get(id) ?? null) : null);
  const classItem = classForActor(actor);
  const classLevel = Math.max(1, Number(sys.details?.level) || 1);
  const cite = classItem ? sourcePageOf(classItem) : "";
  const pools = poolState(actor);
  const places = repertoireParts(actor);
  const repeatedOf = automationOn("automateReversedForms") ? formsRepeated(actor) : null;
  const stands = spellStanding({
    casting: classItem?.system?.casting ?? [],
    pools,
    spells: spells.map((spell) => ({
      ref: spell,
      name: spell.name,
      cast: spell.system?.cast,
      ...spellRead(spell),
      ...(repeatedOf ? { repeated: repeatedOf(spell) } : { forms: {} }),
    })),
    coreSpells: stored.spells,
    ...repertoireMods(sys.scores),
    extraPlaces: places.reduce((sum, part) => sum + part.value, 0),
  });
  const casting = classItem?.system?.casting ?? [];
  const castsAt = (level) => spells.filter((s) => Number(s.system?.lvl) === level).reduce((sum, s) => sum + (Number(s.system?.cast) || 0), 0);
  /**
   * What a list raises against this row's cast before the press: the spell is
   * on no list the class casts from, it is kept in the spell book outside the
   * repertoire, or the list the row stands under has no slot left at the row's
   * level. The reading is the cast's own
   * (`spellCapacity`) and the verdict is `listGate`'s, which the gate claimant
   * judges with too. A seat that is not a GM is blocked and a GM warned. Null
   * where nothing stands in the way, and where no list's slot row answers.
   */
  const gateOf = (entry, tradition) => {
    const spell = entry.ref;
    const { offList, bookOnly, capacity } = spellCapacity({
      casting,
      pools,
      coreSpells: sys.spells,
      castsAt,
      spell: spellRead(spell),
      prefer: tradition,
    });
    const found = listGate({ capacity, offList, bookOnly, isGM });
    if (!found) return null;
    const blocked = found.severity === "block";
    return { key: found.key, blocked, text: game.i18n.format(`${MAGIC_LANG}.cast.notice.${blocked ? "blocked" : "verdict"}.${found.key}`, {}) };
  };
  /** The cast a spell has declared and waiting for the caster's turn (`declaredRowOf`), or null. */
  const declaredOf = (spell) => declaredRowOf(records, spell, { name: actor.name, combatOf });
  /**
   * A row's gate, for either mode: `entry` is what `spellStanding` gave for its
   * appearance and `tradition` the key of the list it stands under (none under
   * "Other spells"). A row carries a gate only where the class casts from lists,
   * and a spell with a cast declared and waiting is exempt: its slot was spent
   * at the declaring.
   */
  const gateFor = (entry, tradition = null, declared = declaredOf(entry.ref)) => (entry.lists && !declared ? gateOf(entry, tradition) : null);
  const provenance = (stem, data) => (cite ? loc(`magic.${stem}Cite`, { ...data, cite }) : loc(`magic.${stem}`, data));
  const className = classItem?.name ?? "";
  return {
    sys,
    spells,
    casting,
    records,
    combatOf,
    classItem,
    classLevel,
    className,
    pools,
    waiting: listsWaiting(actor),
    places,
    stands,
    gateOf,
    gateFor,
    declaredOf,
    provenance,
    slotTip: (slot) => provenance("slotsTip", { used: slot.used, max: slot.max, class: className, level: classLevel }),
  };
}

/**
 * The line a spell's offer reads under the Magic tab's own words, from one
 * appearance `spellStanding` gave: the list it stands under and its level, with
 * the tab's lists tooltip, and that level's slots, with the tab's slot tooltip.
 * In levels mode (no list) the line names the spell's level and the slots are
 * core's own grid, which has no tooltip of its own here. `slots` is null where
 * the list keeps no slot row at that level (a points pool, a ladder).
 *
 * @param {ReturnType<typeof magicStanding>} standing
 * @param {object} entry  one `spellStanding` appearance
 * @param {{level: number, slot: {used: number, max: number}|null}} at  the level it stands at and its slot row there
 * @returns {{list: {text: string, tip: string}, slots: {used: number, max: number, text: string, tip: string}|null}}
 */
export function standingLineOf(standing, entry, { level, slot }) {
  const lists = entry.lists ? listsLineOf(entry, entry.ref.flags?.[MODULE_ID]?.[FLAG_SPELL]?.cite ?? "") : null;
  const list = lists ? { text: entry.own ? listShown(entry.own) : lists.text, tip: lists.tip } : { text: `${game.i18n.localize("ACKS.spells.Level")} ${level}`, tip: "" };
  const slots = slot ? { used: slot.used, max: slot.max, text: `${game.i18n.localize("ACKS.spells.Slots")} ${slot.used} / ${slot.max}`, tip: entry.lists ? standing.slotTip(slot) : "" } : null;
  return { list, slots };
}

/**
 * A spell's look: its own, else the caster's, and the pen's name for whichever it is.
 * @param {unknown} doc  the spell item
 * @param {string} inherited  the caster's look
 * @returns {{look: string, shown: string, own: boolean, label: string}}
 */
function signatureRow(doc, inherited) {
  const spell = /** @type {{name: string}} */ (doc);
  const { look } = signatureKept(spell);
  return { look, shown: look || inherited, own: look !== "", label: loc(look ? "magic.signatureOwn" : "magic.signatureInherited", { spell: spell.name }) };
}

/**
 * Build the data of the Magic group's tabs: a page for each list tab, by the tab's key, and the Casting and Spell book tabs.
 */
export function buildMagicTab(actor, { editable = actor.isOwner, editing = false, levels = new Map() } = {}) {
  const scene = currentScene();
  const standing = standingBySpell(summonsOnScene(actor, scene));
  const signature = signatureKept(actor);
  return magicPages(actor, magicStanding(actor, { isGM: game.user?.isGM === true }), { editable, editing, levels }, {
    summonOf: (spell) => (isSummonSpell(spell) ? summonRowOf(standing.get(spell.id) ?? [], { scene }) : null),
    signature,
    signatureOf: (spell) => signatureRow(spell, signature.look),
    listsLineOf,
    formulas: formulaList(actor),
    knownAs: knownMarks(actor, { editing }),
    deityOf: (key) => deityView(actor, key, { editing }),
  });
}

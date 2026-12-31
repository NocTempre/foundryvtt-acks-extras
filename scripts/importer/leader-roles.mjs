/**
 * A family template's ROLE axis: the leaders, casters and dependants a
 * member's own prose describes, made into the variant×role cells
 * the template engine applies (`lib/template-logic.mjs`). Pure: an entry states
 * where each figure stands (`leaderCells`), the executor reads it, and the
 * figures a sentence does not print are carried over from the member's own
 * stat block by the procedure that relates them (one throw row per Hit Dice
 * row, saves at the creature's Hit Dice), never from a shipped number.
 *
 * Also the family's shared readings of a Hit Dice rating: which row of the
 * attack-throw ladder it stands on and the throw the Judge's imported ladder
 * gives it, the level it saves at, and the "by weapon" modifier a stat line
 * prints beside its damage.
 *
 * Rulings: docs/importer/DECISIONS.md, 2026-11-04 entries.
 */
import { MODULE_ID } from "./constants.mjs";
import { ROLE_LABELS, ROLE_ORDER, STANDARD_ROLE, YOUNG_ROLES } from "../monsters/roles.mjs";
import { memberBase, damageTotal, leaderCell } from "../monsters/leader-cell.mjs";
import { hdOf, ratingText } from "../monsters/hit-dice.mjs";
import { throwStep, importedThrowLadder, ladderThrowAt } from "../monsters/attack-ladder.mjs";
import { roleNamed } from "../lib/placed-values.mjs";
import { combatOfRun } from "../lib/movement-scales.mjs";

/**
 * A monster's attack throw by Hit Dice where nothing printed anchors it: the
 * row of the imported ladder its rating stands on (`throwStep`). Null when no
 * ladder is imported, so the throw is left to the actor's default rather than
 * guessed.
 */
export function monsterThrowForHd(hd, rows = null) {
  return ladderThrowAt(rows, throwStep(hd));
}

/**
 * The system patch of the throw the imported ladder gives a rating, empty where it gives none.
 * @param {unknown} hd
 * @returns {{attack?: {throw: number}}}
 */
export function ladderAttack(hd) {
  const target = /** @type {number|null} */ (monsterThrowForHd(hd, importedThrowLadder().rows));
  return target === null ? {} : { attack: { throw: target } };
}

/**
 * An XP cell that prints one figure per role, "N (role)" or "(role) N" in
 * either order, as `{roleKey: N}`. Roles it does not know are left out.
 */
export function roleXp(text) {
  const out = {};
  const t = String(text ?? "");
  const int = (s) => parseInt(String(s).replace(/,/g, ""), 10);
  for (const m of t.matchAll(/(\d[\d,]*)\s*\(([^)]+)\)|([A-Za-z][A-Za-z -]*?)\s*\((\d[\d,]*)\)/g)) {
    const key = roleNamed(m[2] ?? m[3]);
    const n = int(m[1] ?? m[4]);
    if (key && Number.isFinite(n) && out[key] == null) out[key] = n;
  }
  return out;
}

/* ---------------- cells ---------------- */

const capitalize = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** @typedef {import("../monsters/leader-cell.mjs").MemberOption} MemberOption */

/**
 * A dependant that does not fight: its printed speed, AC, hit points and morale, and none of the member's weapons.
 * @param {unknown} printed its figures
 */
function dependantCell(printed) {
  const fig = /** @type {{speed: number, ac: number, hp: number, morale: number}} */ (printed);
  return {
    dropItemTypes: ["weapon"],
    merge: {
      movement: { base: fig.speed },
      ac: { value: fig.ac },
      hp: { hd: String(fig.hp), value: fig.hp, max: fig.hp },
      // The page prints no award: 0 is the sheet's blank, never the warrior's.
      details: { morale: fig.morale, xp: 0 },
      damage: damageTotal(0),
      attacks: "",
    },
    flags: { [MODULE_ID]: { extras: { noncombatant: true, hd: { ...hdOf(`${fig.hp} hp`) }, speeds: [{ type: "land", combat: combatOfRun(fig.speed), run: fig.speed, hover: false }] } } },
  };
}

/**
 * A dependant that fights as another member: that member's combat block whole.
 * @param {unknown} other
 */
export function fightsAsCell(other) {
  const target = /** @type {{merge?: {[key: string]: object}, flags?: {[scope: string]: {extras?: {hd?: object, saveAs?: object, speeds?: object[]}}}}} */ (other);
  const m = target.merge ?? {};
  const merge = {};
  for (const key of ["ac", "hp", "attack", "attacks", "saves", "movement"]) if (m[key] != null) merge[key] = structuredClone(m[key]);
  merge.damage = damageTotal(Number(m.damage?.mod?.melee) || 0);
  const details = {};
  if (m.details?.morale != null) details.morale = m.details.morale;
  if (m.details?.xp != null) details.xp = m.details.xp;
  if (Object.keys(details).length) merge.details = details;
  const ex = target.flags?.[MODULE_ID]?.extras ?? {};
  const extras = {};
  if (ex.hd) extras.hd = structuredClone(ex.hd);
  if (ex.saveAs) extras.saveAs = structuredClone(ex.saveAs);
  if (ex.speeds) extras.speeds = structuredClone(ex.speeds);
  return { merge, flags: Object.keys(extras).length ? { [MODULE_ID]: { extras } } : {} };
}

/**
 * Build the Role axis and its cells for a family: one cell per variant×role
 * the variant's prose states (`memberRoles`, by variant key: the entry's
 * `leaderCells` as the executor read them), keyed `variant|role`, and a role on the axis
 * only where some variant has its cell. `memberXp` maps a variant key to its
 * XP cell's text, read whole. The axis's default is the standard rank and
 * file, so an unpinned generation never invents a leader (`chooseAxes`).
 * `ladder` and `ladderCite` are the imported attack-throw ladder
 * (`importedThrowLadder`). Pushes onto `axes` and `cells`, and sets
 * `out.nameFormat`; adds nothing where no variant prints a role.
 * @param {{options: ({key: string, flags?: {[scope: string]: {cookbook?: {cite?: string}}}} & MemberOption)[], memberRoles: Map<string, import("./transforms/leader-figures.mjs").Leaders>, memberXp?: Map<string, string>, axes: unknown[], cells: unknown[], out: object, ladder?: object|null, ladderCite?: string|null}} args
 */
export function statedLeaderRoles({ options, memberRoles, memberXp = new Map(), axes, cells, out, ladder = null, ladderCite = null }) {
  const found = new Set();
  for (const option of options) {
    const said = memberRoles.get(option.key) ?? {};
    const xp = roleXp(memberXp.get(option.key) ?? "");
    const built = {};
    for (const role of ["champion", "subChieftain", "chieftain"]) {
      if (said[role]) {
        const leader = { source: "printed", cite: option.flags?.[MODULE_ID]?.cookbook?.cite ?? "", ac: said[role].ac };
        built[role] = leaderCell(option, said[role], { xp: xp[role] ?? null, ladder, ladderCite, leader });
      }
    }
    for (const role of ["drudge", "whelp"]) {
      const fig = said[role];
      if (!fig) continue;
      if (fig.as) {
        const target = options.find((o) => o.key === fig.as);
        if (target && target !== option) built[role] = fightsAsCell(target);
      } else {
        built[role] = dependantCell(fig);
      }
    }
    // A caster is another role's block with the class it casts as and the
    // die its level is rolled on at generation.
    for (const role of ["shaman", "witchDoctor"]) {
      const fig = said[role];
      const as = fig ? built[fig.as] : null;
      if (!as) continue;
      const cell = structuredClone(as);
      const flags = (cell.flags[MODULE_ID] ??= {});
      flags.extras = { ...(flags.extras ?? {}), spellcasting: { class: capitalize(fig.cls), level: null, levelDie: fig.levelDie } };
      built[role] = cell;
    }
    for (const [role, cell] of Object.entries(built)) {
      found.add(role);
      cells.push({ by: ["variant", "role"], key: `${option.key}|${role}`, merge: cell.merge, items: [], flags: cell.flags, ...(cell.dropItemTypes ? { dropItemTypes: cell.dropItemTypes } : {}) });
    }
  }
  if (!found.size) return;
  roleAxis(axes, found, out);
}

/**
 * Whether a template's axes offer a leader or a dependant of the beastmen's list.
 * @param {{key: string, options: {key: string}[]}[]} axes
 * @returns {boolean}
 */
export const hasLeaderRole = (axes) => axes.some((axis) => axis.key === "role" && axis.options.some((option) => ROLE_ORDER.includes(option.key)));

/**
 * The Role axis holding `found` roles, Standard first and the default: added
 * where the template has none, and widened in the sheet's order where it lacks one.
 * On every write the Standard option is listed, and an axis with no default
 * takes it as one; a default already set (a Judge's) is never replaced.
 */
export function roleAxis(axes, found, out) {
  let axis = axes.find((a) => a.key === "role");
  if (!axis) {
    axis = {
      key: "role",
      label: "Role",
      roll: "",
      default: STANDARD_ROLE,
      derive: { from: "", max: null },
      options: [{ key: STANDARD_ROLE, label: "Standard", nameLabel: "" }],
    };
    axes.push(axis);
  }
  const have = new Set(axis.options.map((o) => o.key));
  const keys = [...ROLE_ORDER, ...YOUNG_ROLES].filter((k) => found.has(k) || have.has(k));
  axis.options = [
    axis.options.find((o) => o.key === STANDARD_ROLE) ?? { key: STANDARD_ROLE, label: "Standard", nameLabel: "" },
    ...keys.map((k) => axis.options.find((o) => o.key === k) ?? { key: k, label: ROLE_LABELS[k], nameLabel: ROLE_LABELS[k] }),
  ];
  if (!axis.default) axis.default = STANDARD_ROLE;
  out.nameFormat = "{variant} {role}";
  return axis;
}

/**
 * Keep a Role default a Judge set across a repair: the built axis takes the
 * held axis's default where the held one names an option the built axis still
 * lists. A held axis with no default, or one the build no longer lists, leaves
 * the build's own (`roleAxis`'s Standard). Mutates `axes`.
 * @param {object[]} axes the built template's axes
 * @param {object[]} heldAxes the held template's axes
 */
export function keepHeldRoleDefault(axes, heldAxes) {
  const built = (axes ?? []).find((a) => a.key === "role");
  const held = (heldAxes ?? []).find((a) => a.key === "role");
  if (built && held?.default && (built.options ?? []).some((o) => o.key === held.default)) built.default = held.default;
}

/** The leader-source axis's key. */
export const SOURCE_AXIS = "leaderSource";

/** The leader-source axis's option keys: the book's printed leaders, or the procedure's. */
export const SOURCE =Object.freeze({ printed: "printed", procedure: "axioms" });

/**
 * The leaders the AXIOMS procedure builds (`monsters/leader-derive.mjs`), as
 * a second source beside the printed ones. A printed leader always stands: a
 * variant whose page prints any leader gets the procedure's cells under the
 * leader-source axis's procedure option only, so its default, the printed
 * book, is what generates unless the Judge picks otherwise; a variant whose
 * page prints none gets them as plain role cells, the only leaders it has.
 * Each cell takes its throw and saves as a printed leader's do, its role's XP
 * where the member's XP cell prints one, records its parts on
 * `extras.derived.leader`, and asks for its hit points rolled from its rating
 * (`rollHp`), which the procedure does not give. `proc` is
 * `importedLeaderProcedure()`; nothing is added without it.
 */
export function derivedLeaderRoles({ options, axes, cells, out, proc, deriveLeader, memberXp = new Map(), ladder = null, ladderCite = null }) {
  if (!proc) return;
  const found = new Set();
  let underSource = false;
  for (const option of options) {
    const base = memberBase(option);
    if (!base.hd) continue;
    const printed = new Set(
      cells.filter((c) => (c.by ?? []).length === 2 && String(c.key).startsWith(`${option.key}|`)).map((c) => String(c.key).split("|")[1]),
    );
    const anyPrinted = ["champion", "subChieftain", "chieftain"].some((r) => printed.has(r));
    const xp = roleXp(memberXp.get(option.key) ?? "");
    const ac = Number(option.merge?.ac?.value);
    const damage = Number(option.merge?.damage?.mod?.melee) || 0;
    for (const role of ["champion", "subChieftain", "chieftain"]) {
      const d = deriveLeader(proc, { hd: base.hd, ac: Number.isFinite(ac) ? ac : 0, damage }, role);
      if (!d) continue;
      const leader = {
        source: SOURCE.procedure,
        cite: proc.cite ?? "",
        rows: d.rows,
        baseHd: ratingText(base.hd),
        baseAc: Number.isFinite(ac) ? ac : 0,
        acAdd: d.acAdd,
        baseDamage: damage,
        damageAdd: d.damageAdd,
        carried: d.carried,
        bonusFactor: d.bonusFactor,
        hd: ratingText(d.hd),
        ac: d.ac,
        damage: d.damage,
      };
      const cell = leaderCell(option, { ac: d.ac, hd: d.hd, hp: null, dmg: d.damage }, { xp: xp[role] ?? null, ladder, ladderCite, leader });
      const by = anyPrinted ? ["variant", "role", SOURCE_AXIS] : ["variant", "role"];
      const key = anyPrinted ? `${option.key}|${role}|${SOURCE.procedure}` : `${option.key}|${role}`;
      cells.push({ by, key, merge: cell.merge, items: [], flags: cell.flags, rollHp: true });
      found.add(role);
      if (anyPrinted) underSource = true;
    }
  }
  if (!found.size) return;
  const role = roleAxis(axes, found, out);
  if (!underSource || axes.some((a) => a.key === SOURCE_AXIS)) return;
  // The source is chosen before the role, so a role the default source does
  // not print for the chosen variant is unavailable rather than generated
  // under a leader's name with the warrior's figures.
  axes.splice(axes.indexOf(role), 0, {
    key: SOURCE_AXIS,
    label: "Leader figures",
    roll: "",
    default: SOURCE.printed,
    derive: { from: "", max: null },
    options: [
      { key: SOURCE.printed, label: "As printed", nameLabel: "" },
      { key: SOURCE.procedure, label: "AXIOMS procedure", nameLabel: "" },
    ],
  });
}

/**
 * The cookbook id a single entry's leader template answers for: the entry's
 * own id with a suffix no entry id carries, so the template stands on the
 * entry's shelf without claiming the creature's id.
 */
export const leaderTemplateId = (id) => `${id}.leaders`;

/** Does a monster's type list make it one the leader procedure builds for? */
export const procedureBuildsFor = (types) => (types ?? []).some((t) => String(t).toLowerCase() === "beastman");

/**
 * The Role axis for ONE entry outside a family: a template whose variant axis
 * holds the entry's own creature alone, its default, and whose role cells are
 * what its prose prints (`statedLeaderRoles`) and, where `procedure` holds, what
 * the leader procedure builds beside them (`derivedLeaderRoles`). `{axes,
 * cells, out}`, or null when neither adds a role, so an entry whose page
 * names no leader mints nothing. `option` is the creature as a variant option
 * (the shape `importFamily` builds); `roles` what its page states of each (`fields.leaders`) and `xp` its whole
 * XP cell, read as text. `young` adds the stat blocks of its young (`statedYoungRoles`).
 */
export function entryLeaderTemplate({ option, roles = {}, xp = "", proc = null, deriveLeader = null, procedure = false, ladder = null, ladderCite = null, young = null }) {
  const options = [option];
  const axes = [{ key: "variant", label: "Variant", roll: "", default: option.key, derive: { from: "", max: null }, options }];
  const cells = [];
  const out = { nameFormat: "{variant}" };
  const memberRoles = new Map([[option.key, roles]]);
  const memberXp = new Map([[option.key, xp]]);
  statedLeaderRoles({ options, memberRoles, memberXp, axes, cells, out, ladder, ladderCite });
  young?.({ options, memberRoles, axes, cells, out });
  if (procedure && proc && deriveLeader) derivedLeaderRoles({ options, axes, cells, out, proc, deriveLeader, memberXp, ladder, ladderCite });
  return cells.length ? { axes, cells, out } : null;
}

/**
 * Is a family's overview member lore rather than a variant? An overview (the
 * member named as the family is) whose every stat field is read from the
 * same page and box as another member's carries that member's figures under
 * the family's name, so it is not offered as a variant of its own.
 * `entryOf(id)` returns a member's cookbook entry.
 */
export function overviewIsLore(member, members, famName, entryOf) {
  if (String(member.variant ?? "").toLowerCase() !== String(famName ?? "").toLowerCase()) return false;
  const statBoxes = (entry) =>
    new Map(
      Object.entries(entry?.fields ?? {})
        .filter(([k]) => k.startsWith("stats."))
        .map(([k, f]) => [k, JSON.stringify([f?.page ?? null, f?.box ?? null])]),
    );
  const own = statBoxes(entryOf(member.id));
  if (!own.size) return false;
  return members.some((other) => {
    if (other.id === member.id) return false;
    const theirs = statBoxes(entryOf(other.id));
    return [...own].every(([k, at]) => theirs.get(k) === at);
  });
}

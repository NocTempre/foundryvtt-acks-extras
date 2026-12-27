/**
 * The Foundry-free half of a place's occupants on the map: which picks of its roster
 * are stale, what a roster row turns into when it is placed (a stack of the place's
 * group, or a person's own token), how the roster reads after, what a stack has out
 * and fallen. Where the bodies stand is `lib/body-placement.mjs`. `occupants.mjs`
 * reads the documents, hands these functions plain facts and writes what they answer.
 */
import { FLAG_OCCUPANTS_OF } from "../lib/constants.mjs";

/** The flag on a place's occupants group naming the place it holds the bodies of. */
export const OCCUPANTS_FLAG = FLAG_OCCUPANTS_OF;

/** The flag on a person's token naming the place it was placed for. */
export const PERSON_FLAG = "occupantOf";

/** The side a placement takes when the Judge leaves the prototype tokens' own. */
export const SIDE_OWN = "own";

/** The anchor kinds `anchorKey` names. */
export const ANCHOR = Object.freeze({ pin: "pin", region: "region", map: "map", view: "view" });

/** An anchor's key: `pin:<token id>`, `region`, `map` or `view`. */
export const anchorKey = (kind, id = "") => (kind === ANCHOR.pin ? `${kind}:${id}` : kind);

/** An anchor key read back: `{kind, id}`; an unknown key reads as the view's. */
export function parseAnchor(key) {
  const [kind, ...rest] = String(key ?? "").split(":");
  return Object.hasOwn(ANCHOR, kind) ? { kind, id: rest.join(":") } : { kind: ANCHOR.view, id: "" };
}

/**
 * The hit points a text field holds: every whole figure of one or above, in order
 * ("5, 6, 7"). A blank field holds none, which means hit dice.
 * @param {string} text
 * @returns {number[]}
 */
export const hpFigures = (text) => String(text ?? "").split(/\D+/).map(Number).filter((n) => Number.isInteger(n) && n >= 1);

/**
 * Check a window's picks against the roster as it stands now. A pick naming a stored
 * row carries the row's index and the uuid it read there; the roster may have moved
 * since the window drew it, and a pick whose index no longer holds that uuid, or one
 * index picked twice, stales the whole press.
 * @param {object[]} stored the roster's rows
 * @param {object[]} picks `{row, uuid, ...}` for a roster row, `{group, stack, ...}` for a stack
 * @returns {{ok: true, picks: object[]}|{ok: false, reason: "stale"}} each pick gains `stored`, its row or null
 */
export function checkPicks(stored, picks) {
  const seen = new Set();
  const out = [];
  for (const pick of picks ?? []) {
    if (pick?.row == null) {
      out.push({ ...pick, stored: null });
      continue;
    }
    const row = stored[pick.row];
    if (!row || row.uuid !== pick.uuid || seen.has(pick.row)) return { ok: false, reason: "stale" };
    seen.add(pick.row);
    out.push({ ...pick, stored: row });
  }
  return { ok: true, picks: out };
}

/**
 * What a roster row is for placing: a row whose actor is gone, a group (placed per
 * stack), a person (a character, or a creature whose prototype token is linked: its
 * own token), or a creature (a stack of the place's group).
 * @param {{missing?: boolean, isGroup?: boolean, person?: boolean}} facts
 * @returns {"missing"|"group"|"person"|"creature"}
 */
export function rowKind({ missing = false, isGroup = false, person = false } = {}) {
  if (missing) return "missing";
  if (isGroup) return "group";
  return person ? "person" : "creature";
}

/**
 * What placing a creature row makes of it: the stack it becomes in the place's group,
 * and how many bodies are given a record at once. The stack holds the row's quantity,
 * or the count placed where that is more. One printed hit-point figure is every body's
 * (`fixedHp`); a list gives the k-th body the k-th figure (a longer list's surplus is
 * dropped, a shorter one's bodies roll hit dice when they go out). A stack of one body
 * is given a record at once, under the row's own name. Hit points are written only here, at the
 * conversion.
 * @param {{name?: string, quantity?: number, hp?: number[]}} row
 * @param {{count?: number, hp?: number[]|null}} [pick] `hp` replaces the row's figures; an empty list means hit dice
 * @returns {{placed: number, stack: number, fixedHp: number|null, figures: number[], names: string[], individuate: number}}
 */
export function planCreature(row, { count = 0, hp = null } = {}) {
  const placed = Math.max(0, Math.floor(Number(count) || 0));
  const stack = Math.max(1, Math.floor(Number(row?.quantity) || 1), placed);
  const printed = (Array.isArray(hp) ? hp : (row?.hp ?? [])).map(Number).filter((n) => Number.isInteger(n) && n >= 1);
  const single = printed.length === 1;
  const figures = single ? [] : printed.slice(0, stack);
  const solo = stack === 1;
  return { placed, stack, fixedHp: single ? printed[0] : null, figures, names: solo ? [String(row?.name ?? "")] : [], individuate: figures.length || (solo ? 1 : 0) };
}

/**
 * What the stack a creature's row becomes is made with.
 * @param {unknown} row
 * @param {{stack: number, fixedHp: number | null}} plan as `planCreature` answers
 */
export const stackTerms = (row, { stack, fixedHp }) => ({ count: stack, fixedHp, lair: /** @type {{lair?: boolean | null}} */ (row).lair ?? null });

/**
 * Whether a group row is hidden and what its notes say. A stack has no note field, so the
 * rows it replaced hand theirs over, one "Label: note" line each; a row with no note adds
 * none. The row is hidden unless every row it replaced was visible, and a group row that
 * already stands keeps what it hid and said. It is the lair's where any of them was,
 * and as the map says where none was marked either way.
 * @param {{hidden?: boolean, notes?: string, lair?: boolean|null}|null} existing the group's row on the roster, if any
 * @param {{name?: string, hidden?: boolean, notes?: string, lair?: boolean|null}[]} replaced the rows that became stacks
 * @returns {{hidden: boolean, notes: string, lair: boolean|null}}
 */
export function groupRowTerms(existing, replaced) {
  const rows = replaced ?? [];
  const marks = [existing, ...rows].map((r) => r?.lair ?? null).filter((lair) => lair !== null);
  const lines = rows.filter((r) => String(r?.notes ?? "").trim()).map((r) => `${r.name ?? ""}: ${String(r.notes).trim()}`);
  return {
    hidden: Boolean(existing?.hidden) || rows.some((r) => r?.hidden),
    notes: [String(existing?.notes ?? "").trim(), ...lines].filter(Boolean).join("\n"),
    lair: marks.length > 0 ? marks.includes(true) : null,
  };
}

/**
 * The roster after a placement: the rows that became stacks leave, the group's row stands in
 * the place of the first of them (or where it already stands), and a person's row is re-pointed
 * at the world actor its token stands on, so the scene's own occupants do not list it twice.
 * @param {object[]} stored
 * @param {object} o
 * @param {Set<number>} o.taken indices of the rows that became stacks
 * @param {Map<number, object>} o.repoint index → fields a person's row takes
 * @param {string} o.groupUuid the occupants group's uuid
 * @param {object|null} o.groupRow the group's row as it now reads, null where no stack was made
 * @returns {object[]}
 */
export function rosterAfter(stored, { taken, repoint, groupUuid, groupRow }) {
  const standing = stored.findIndex((r) => r.uuid === groupUuid);
  const first = [...taken].sort((a, b) => a - b)[0];
  const out = [];
  stored.forEach((row, i) => {
    if (i === standing) out.push(groupRow ?? row);
    else if (taken.has(i)) {
      if (i === first && standing === -1 && groupRow) out.push(groupRow);
    } else out.push(repoint.has(i) ? { ...row, ...repoint.get(i) } : row);
  });
  if (standing === -1 && groupRow && !taken.size) out.push(groupRow);
  return out;
}

/**
 * What a stack holds against the map: the bodies it counts living (those down on a map count
 * until they are recalled or deleted), how many are out and where, how many of those are down,
 * the fallen, and how many are still to be placed.
 * @param {object} stack a plain stack
 * @param {{here?: (record: object) => boolean, down?: (record: object) => boolean}} [read] whether a deployed record's token is on the viewed map, and at zero hit points or below
 * @returns {{living: number, out: number, here: number, elsewhere: number, down: number, fallen: number, available: number}}
 */
export function stackFigures(stack, { here = () => false, down = () => false } = {}) {
  const roster = stack?.roster ?? [];
  const out = roster.filter((m) => m.state === "deployed");
  const onHere = out.filter(here);
  const living = Math.max(0, stack?.size?.current ?? 0);
  return {
    living,
    out: out.length,
    here: onHere.length,
    elsewhere: out.length - onHere.length,
    down: onHere.filter(down).length,
    fallen: roster.filter((m) => m.state === "dead").length,
    available: Math.max(0, living - out.length),
  };
}

/**
 * Why a placement is refused before anything is made, as the key of its words, or null.
 * Foundry's own gates and nothing of this module's: the place's ownership, the right to
 * create a token, a place in a compendium, a scene to place on.
 * @param {{shelved: boolean, scene: boolean, owner: boolean, tokenCreate: boolean}} facts
 * @returns {"shelved"|"noScene"|"notOwner"|"noTokenCreate"|null}
 */
export function placeRefusal({ shelved, scene, owner, tokenCreate }) {
  if (shelved) return "shelved";
  if (!scene) return "noScene";
  if (!owner) return "notOwner";
  return tokenCreate ? null : "noTokenCreate";
}

/**
 * A roster row as the window reads it. `ticked` is the default of its tick: a creature or a
 * person with no token of its own out elsewhere; a row whose actor is gone cannot be ticked,
 * and a group row's ticks are its stacks'.
 * @param {object} row the stored row
 * @param {number} index its index in the roster
 * @param {{kind: string, onScene?: string, stacks?: object[]}} facts `kind` from `rowKind`; `onScene` the name of the scene a person's token already stands on
 */
export function rowView(row, index, { kind, onScene = "", stacks = [] }) {
  return {
    index,
    uuid: row.uuid,
    name: row.name ?? "",
    img: row.img ?? "",
    kind,
    quantity: Math.max(1, Math.floor(Number(row.quantity) || 1)),
    formula: row.formula ?? "",
    hp: [...(row.hp ?? [])],
    notes: row.notes ?? "",
    hidden: Boolean(row.hidden),
    onScene,
    stacks,
    ticked: (kind === "creature" || kind === "person") && !onScene,
    disabled: kind === "missing",
  };
}

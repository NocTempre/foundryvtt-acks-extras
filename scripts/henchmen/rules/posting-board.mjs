/**
 * The posting board's decisions on plain data: which tiles a market's imported
 * tables make, which posting a tile stands for, what a tile says, and the
 * options a press posts with. Pure module, no Foundry globals; the sheet's
 * context builder and the press handlers (`apps/posting-board.mjs`) feed it.
 */

/** The user flag (under the module's scope) that remembers the options last used for each tile. */
export const POST_OPTIONS_FLAG = "postOptions";

/**
 * The tile a posting specification belongs to, as a stable key
 * (`henchman:general`, `henchman:2`, `mercenary:<type>`, `specialist:<type>`),
 * or null for a directed kind (by class, by proficiency) that has no tile.
 * @param {object} spec  a posting's `spec`, or the one a press would post
 * @returns {string|null}
 */
export function tileKey(spec) {
  if (!spec) return null;
  if (spec.kind === "henchman") {
    if (spec.general) return "henchman:general";
    return spec.level == null ? null : `henchman:${spec.level}`;
  }
  if (spec.kind === "mercenary") return spec.troopType ? `mercenary:${spec.troopType}` : null;
  if (spec.kind === "specialist") return spec.specialistType ? `specialist:${spec.specialistType}` : null;
  return null;
}

/**
 * Whether a posting's specification is the one a tile posts: the same kind
 * and, for that kind, the same `general` flag, level, troop type or
 * specialist type. A directed kind never matches a tile.
 * @param {object} postingSpec
 * @param {object} tileSpec
 * @returns {boolean}
 */
export function postingMatchesSpec(postingSpec, tileSpec) {
  if (!postingSpec || !tileSpec || postingSpec.kind !== tileSpec.kind) return false;
  if (tileSpec.kind === "henchman") {
    if (Boolean(postingSpec.general) !== Boolean(tileSpec.general)) return false;
    return Boolean(tileSpec.general) || (tileSpec.level != null && (postingSpec.level ?? null) === tileSpec.level);
  }
  if (tileSpec.kind === "mercenary") return Boolean(tileSpec.troopType) && postingSpec.troopType === tileSpec.troopType;
  if (tileSpec.kind === "specialist") return Boolean(tileSpec.specialistType) && postingSpec.specialistType === tileSpec.specialistType;
  return false;
}

/**
 * The active postings of one tile's specification, split into the chosen
 * employer's own and the others'.
 * @param {object[]} postings  posting records (`status`, `employerUuid`, `spec`)
 * @param {object} tileSpec
 * @param {string} employerUuid  the chosen employer's uuid, "" for none
 * @returns {{own: object|null, others: object[]}}
 */
export function activePostingsFor(postings, tileSpec, employerUuid) {
  const live = (postings ?? []).filter((p) => p.status === "active" && postingMatchesSpec(p.spec, tileSpec));
  return {
    own: live.find((p) => p.employerUuid === (employerUuid ?? "")) ?? null,
    others: live.filter((p) => p.employerUuid !== (employerUuid ?? "")),
  };
}

/**
 * The weeks a posting has been paid for: its fees paid, and at least 1, the
 * week it was posted.
 * @param {object} posting
 * @returns {number}
 */
export function postingWeek(posting) {
  return Math.max(1, (posting?.feesPaid ?? []).length);
}

/**
 * The tiles of the three groups, from the lists the imported tables give.
 * A group with no list has no tiles.
 * @param {object} lists
 * @param {number[]} lists.levels  `henchmanLevels()`
 * @param {string[]} lists.troopTypes  the mercenary table's row types
 * @param {string[]} lists.specialistTypes  the specialist table's row types
 * @returns {{id: string, tiles: {key: string, spec: object, type?: string, level?: number}[]}[]}
 */
export function boardGroups({ levels = [], troopTypes = [], specialistTypes = [] } = {}) {
  const henchmen = [{ spec: { kind: "henchman", general: true } }, ...levels.map((level) => ({ level, spec: { kind: "henchman", level } }))];
  return [
    { id: "henchmen", tiles: henchmen },
    { id: "mercenaries", tiles: troopTypes.map((type) => ({ type, spec: { kind: "mercenary", troopType: type } })) },
    { id: "specialists", tiles: specialistTypes.map((type) => ({ type, spec: { kind: "specialist", specialistType: type } })) },
  ].map((group) => ({ ...group, tiles: group.tiles.map((tile) => ({ ...tile, key: tileKey(tile.spec) })) }));
}

/**
 * The options a tile press posts with: those last used for that tile where
 * the user flag holds them, else the defaults. The network is offered only
 * where it counts for the employer, and ticked unless the last use unticked it.
 * @param {object|undefined} remembered  the flag's entry for the tile
 * @param {boolean} networkCounted  whether the employer's network state here is "counted"
 * @returns {{playersSeeDetails: boolean, network: boolean, presentedLevel: number|null, domainRuler: boolean}}
 */
export function postOptions(remembered, networkCounted) {
  const level = remembered?.presentedLevel;
  return {
    playersSeeDetails: remembered?.playersSeeDetails !== false,
    network: Boolean(networkCounted) && remembered?.network !== false,
    presentedLevel: level === "" || level == null || Number.isNaN(Number(level)) ? null : Number(level),
    domainRuler: remembered?.domainRuler === true,
  };
}

/**
 * The specification a tile key stands for, the inverse of `tileKey`; null for
 * a key that names no tile.
 * @param {string} key
 * @returns {object|null}
 */
export function specOfTileKey(key) {
  const cut = String(key ?? "").indexOf(":");
  if (cut < 1) return null;
  const kind = key.slice(0, cut);
  const rest = key.slice(cut + 1);
  if (kind === "henchman" && rest === "general") return { kind, general: true };
  if (kind === "henchman" && /^\d+$/.test(rest)) return { kind, level: Number(rest) };
  if (kind === "mercenary" && rest) return { kind, troopType: rest };
  if (kind === "specialist" && rest) return { kind, specialistType: rest };
  return null;
}

/**
 * A tile's specification as the posting form states it: the form's kind value
 * (`henchmanGeneral` for the whole henchman market) and the one field that
 * kind reads. `submitPosting` and `PostingDialog`'s `initial` both take it.
 * @param {object} spec
 * @returns {{kind: string, level?: number, troopType?: string, specialistType?: string}}
 */
export function formOfSpec(spec) {
  if (spec.kind === "henchman" && spec.general) return { kind: "henchmanGeneral" };
  if (spec.kind === "henchman") return { kind: "henchman", level: spec.level };
  if (spec.kind === "mercenary") return { kind: "mercenary", troopType: spec.troopType };
  return { kind: "specialist", specialistType: spec.specialistType };
}

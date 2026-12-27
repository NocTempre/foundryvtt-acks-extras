/**
 * Compendium document content for acks-extras — the aggregator
 * tools/build-packs.mjs consumes.
 *
 * Each merged feature keeps its own generator in tools/pack-data/<feature>.mjs;
 * this file only unions them. Contract (build-packs.mjs):
 *
 *   export const packs = { "<pack-name>": () => [documents...] };
 *
 * MACROS ARE CONCATENATED, NOT OVERWRITTEN. Several features each ship a pack
 * literally named `macros`, so a plain object spread would silently keep only
 * the last one. They union into a single `macros` pack — no filename and no
 * `_id` collisions across them, so nothing has to be renamed. See
 * docs/DECISIONS.md, "9. Macros — RESOLVED".
 */
import crypto from "node:crypto";

import { packs as abilities } from "./pack-data/abilities.mjs";
import { packs as equipment } from "./pack-data/equipment.mjs";
import { packs as formation } from "./pack-data/formation.mjs";
import { packs as henchmen } from "./pack-data/henchmen.mjs";
import { packs as influence } from "./pack-data/influence.mjs";
import { packs as lib } from "./pack-data/lib.mjs";
import { packs as location } from "./pack-data/location.mjs";
import { packs as monsters } from "./pack-data/monsters.mjs";
import { packs as importer } from "./pack-data/importer.mjs";
import { packs as magic } from "./pack-data/magic.mjs";
import { packs as magicItems } from "./pack-data/magic-items.mjs";
import { packs as characterSheet } from "./pack-data/character-sheet.mjs";
import { packs as treasure } from "./pack-data/treasure.mjs";
import { FOLDERS, packs as openers } from "./pack-data/openers.mjs";

const FEATURES = { lib, abilities, equipment, formation, henchmen, influence, location, monsters, magic, magicItems, characterSheet, treasure, openers, importer };

/** Deterministic 16-char id under the module's declared idPrefix ("acks"). */
const did = (seed) => `acks${crypto.createHash("sha1").update(seed).digest("hex").slice(0, 12)}`;

/** Fixed, so a rebuild never churns packs/_source or the compiled packs. */
const STATS = { coreVersion: "13", createdTime: 1_785_551_134_915, modifiedTime: 1_785_551_134_915 };

const MACRO_FOLDER_ID = did("folder:macros");

/** A folder of the macro pack: the one every other is filed under where nothing is said. */
function macroFolder({ id = MACRO_FOLDER_ID, name = "ACKS Extras", sorting = "m", folder = null, sort = 0 } = {}) {
  return {
    _id: id,
    _key: `!folders!${id}`,
    name,
    type: "Macro",
    sorting,
    folder,
    color: null,
    sort,
    flags: {},
    _stats: STATS,
  };
}

/** Where the folders of `pack-data/openers.mjs` stand: after the importer's two. */
const AFTER_IMPORTER = 3;
const SORT_STEP = 100;

const resolve = (v) => (typeof v === "function" ? v() : (v ?? []));

/** Union every feature's packs; same-named packs concatenate. */
function collect() {
  const out = {};
  for (const map of Object.values(FEATURES)) {
    for (const [name, value] of Object.entries(map ?? {})) {
      (out[name] ??= []).push(...resolve(value));
    }
  }
  if (out.macros?.length) {
    // A macro that names a folder (the importer's own, under its two) keeps
    // it; another goes in the one that lists it (pack-data/openers.mjs), and
    // one no folder lists stands in the shared folder itself.
    const listed = new Map(FOLDERS.flatMap(({ id, holds }) => holds.map((held) => [held, id])));
    out.macros = [
      macroFolder(),
      ...FOLDERS.map(({ id, name }, at) => macroFolder({ id, name, sorting: "a", folder: MACRO_FOLDER_ID, sort: (AFTER_IMPORTER + at) * SORT_STEP })),
      ...out.macros.map((/** @type {{_id: string, folder?: string | null}} */ m) => ({ ...m, folder: m.folder ?? listed.get(m._id) ?? MACRO_FOLDER_ID })),
    ];
  }
  return out;
}

const collected = collect();

export const packs = Object.fromEntries(
  Object.entries(collected).map(([name, docs]) => [name, () => docs]),
);

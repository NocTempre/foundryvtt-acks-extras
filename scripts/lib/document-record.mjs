// @ts-check
/**
 * A window that shows what is recorded about a document beside its game data: Foundry's own record and the marks this
 * module's tools keep. It is read-only, and the client setting that offers it is off by default.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { escape as esc, makeLoc } from "./util.mjs";

const RECORD_PREFIX = `${LANG_PREFIX}.documentRecord`;
const loc = makeLoc(RECORD_PREFIX);

/**
 * The game's settings; this module's own keys are not in Foundry's setting types.
 * @returns {{get: (scope: string, key: string) => unknown, register: (scope: string, key: string, data: object) => void}}
 */
const settings = () => /** @type {ReturnType<typeof settings>} */ (/** @type {unknown} */ (game.settings));

/** The client setting that puts the entry in a sheet's header menu. */
const DOCUMENT_RECORD_SETTING = "documentRecord";

/** The fields of a stored document that are Foundry's record of it. */
const RECORD_FIELDS = ["_id", "folder", "sort", "ownership", "_stats"];

/**
 * @param {Record<string, unknown>} source a document's stored data
 * @returns {{heading: string, value: unknown}[]}
 */
function recordOf(source) {
  const flags = /** @type {Record<string, unknown> | undefined} */ (source["flags"]);
  return [
    { heading: loc("tools"), value: flags?.[MODULE_ID] ?? {} },
    { heading: loc("foundry"), value: Object.fromEntries(RECORD_FIELDS.map((key) => [key, source[key] ?? null])) },
  ];
}

/**
 * @param {{name?: string | null | undefined, toObject: () => object}} doc
 * @returns {Promise<unknown>}
 */
function openDocumentRecord(doc) {
  const sections = recordOf({ ...doc.toObject() }).map(({ heading, value }) =>
    `<details open><summary>${esc(heading)}</summary><pre class="acks-extras-importer-debug-pre">${esc(JSON.stringify(value, null, 2))}</pre></details>`);
  return foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll", "acks-extras-win--form", "acks-extras-win--low"],
    window: { title: loc("title", { name: doc.name ?? "" }), icon: "fa-solid fa-tags", resizable: true },
    content: sections.join(""),
    ok: { label: loc("close") },
    rejectClose: false,
  });
}

/** Register the setting and the header menu's entry. Called once, at `init`. */
export function installDocumentRecord() {
  settings().register(MODULE_ID, DOCUMENT_RECORD_SETTING, {
    name: `${LANG_PREFIX}.settings.documentRecord.name`,
    hint: `${LANG_PREFIX}.settings.documentRecord.hint`,
    scope: "client",
    config: true,
    type: Boolean,
    default: false,
  });
  Hooks.on("getHeaderControlsDocumentSheetV2", (app, entries) => {
    if (settings().get(MODULE_ID, DOCUMENT_RECORD_SETTING) !== true) return;
    const controls = /** @type {unknown[]} */ (/** @type {unknown} */ (entries));
    controls.push({
      action: "acksExtrasDocumentRecord",
      icon: "fa-solid fa-tags",
      label: `${LANG_PREFIX}.documentRecord.control`,
      onClick: () => openDocumentRecord(app.document),
    });
  });
}

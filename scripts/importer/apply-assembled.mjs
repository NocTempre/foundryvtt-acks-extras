/**
 * The write half every table binding shares. A binding reads raw tables into
 * its own document, assembles the engine tables from them and writes the
 * document back through the lib `ruledata-import` service at world priority,
 * each engine table citing the pages of the raw tables its `PRODUCES` entry
 * names. The bindings differ only in the document id, the assembler and the
 * `PRODUCES` map they pass.
 */
import { MODULE_ID } from "./constants.mjs";
import * as services from "../lib/services.mjs";
import { ensure, getLayer, PRIORITY } from "../lib/tables.mjs";
import { assembledDoc } from "./produces.mjs";

/**
 * Assemble the world-layer document `docId` and register it; `{assembled: []}`
 * where the import service or the document is absent or the assembler read
 * nothing.
 *
 * @param {string} docId the document the binding answers for
 * @param {(raw: object) => object} assemble the binding's assembler, over the document's raw tables
 * @param {Record<string, Record<string, string|string[]>>} produces the binding's `PRODUCES`
 * @param {Record<string, Record<string, Record<string, string|string[]>>>} [subProduces] the binding's `SUB_PRODUCES`, the raw tables each list of a table is cited from (`assembledDoc`)
 * @returns {Promise<{assembled: string[]}>} the engine table keys written
 */
export async function applyAssembled(docId, assemble, produces, subProduces = {}) {
  const svc = services.get("ruledata-import");
  await ensure(docId);
  const doc = getLayer(docId, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assemble(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(assembledDoc(doc, engine, produces[docId], subProduces[docId]), { priority: PRIORITY.WORLD, source: MODULE_ID });
  return { assembled: Object.keys(engine) };
}

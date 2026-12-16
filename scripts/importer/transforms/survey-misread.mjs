/**
 * The Land Surveying misread edge: the highest unmodified die that makes the
 * surveyor read the hex wrong (RR ch. 6, "Land Surveying").
 *
 * A transform over the staging record the `searching` extraction keeps
 * (`surveyProse.misread`, the window after the page's own anchor). It reads no
 * source: it takes the figure the window opens on, a single face or a run of
 * faces whose last is the edge, and registers it as the engine table
 * `surveyMisread` of the `searching` document, beside the tables
 * `searching-binding.mjs` assembles. Where the window carries no such figure
 * the table is left out, and a survey then never misreads.
 */
import { MODULE_ID } from "../constants.mjs";
import * as services from "../../lib/services.mjs";
import { getLayer, PRIORITY } from "../../lib/tables.mjs";
import { assembledDoc } from "../produces.mjs";

/** The document the edge joins; the same id the searching binding writes. */
export const SURVEY_MISREAD_DOC_ID = "searching";

/**
 * The engine table and the raw table it is read from (`tools/validate-producers.mjs`, `assembledDoc`).
 * @public
 */
export const PRODUCES = Object.freeze({
  [SURVEY_MISREAD_DOC_ID]: { surveyMisread: "surveyProse" },
});

/**
 * The edge a window opens on: the figure before its first comma or full stop,
 * or the last of a run of faces ("a-b"). Null for a window with no such figure
 * and for a run that descends.
 */
export function readMisreadEdge(text) {
  const m = /^[^\d,.]*(\d+)(?:\s*[-–]\s*(\d+))?/.exec(String(text ?? ""));
  if (!m) return null;
  const low = Number(m[1]);
  const high = m[2] == null ? low : Number(m[2]);
  return high >= low && high > 0 ? high : null;
}

/** The engine table from the raw ones, or nothing. Pure. */
export function assembleSurveyMisread(raw = {}) {
  const edge = readMisreadEdge(raw.surveyProse?.misread);
  return edge == null ? {} : { surveyMisread: edge };
}

/** Assemble and register, or report nothing assembled. */
export async function applySurveyMisreadImport() {
  const svc = services.get("ruledata-import");
  const doc = getLayer(SURVEY_MISREAD_DOC_ID, PRIORITY.WORLD);
  if (!svc || !doc) return { assembled: [] };
  const engine = assembleSurveyMisread(doc.tables ?? {});
  if (!Object.keys(engine).length) return { assembled: [] };
  await svc.importDoc(
    assembledDoc(doc, engine, PRODUCES[SURVEY_MISREAD_DOC_ID]),
    { priority: PRIORITY.WORLD, source: MODULE_ID },
  );
  return { assembled: Object.keys(engine) };
}

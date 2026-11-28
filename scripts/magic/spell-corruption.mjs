/**
 * The spell Overview's Corruption control, as pure functions over a spell's
 * flag and the imported gnosis prose: when the control is drawn, what kind it
 * reads, and the tooltip that says where the multiplier behind the kind came
 * from (BTA pp. 122-123). Foundry-free; the sheet supplies `say`, a
 * `(langKey, data) => string` over the magic sheet's lang root.
 *
 * The multiplier is the importer's: `prose` is `readCeremonyTables("gnosis")
 * ?.prose`, read defensively, and a figure that is not there leaves the page
 * reference alone in the tooltip.
 */
import { CORRUPTION_KINDS } from "../lib/magic-vocab.mjs";

/** The list sources (a magic-type key, folded) under which a spell is an invocation. */
const INVOCATION_SOURCES = Object.freeze(["gnostic", "gnosis"]);

/** The kind a stored `corruption` reads as: a known member, else `none` (a blank included). */
export function corruptionKindOf(value) {
  return typeof value === "string" && Object.hasOwn(CORRUPTION_KINDS, value) && value ? value : "none";
}

/**
 * Whether the Overview draws the Corruption control for a spell: one of its
 * lists is a gnostic one, or a kind other than `none` is already stored (so a
 * value the sheet would otherwise hide stays reachable).
 */
export function corruptionShown(spell) {
  if (corruptionKindOf(spell?.corruption) !== "none") return true;
  return (Array.isArray(spell?.lists) ? spell.lists : []).some((row) => INVOCATION_SOURCES.includes(String(row?.source ?? "").trim().toLowerCase()));
}

/**
 * The control's tooltip for `kind`, parts joined by " · ": the multiplier the
 * kind uses when the world holds one (never for `none`), "set by hand" where
 * a Judge overrode the table, and the page that prints it, the table's own
 * where imported, else the shipped reference.
 */
export function corruptionTip(kind, prose, say) {
  const parts = [];
  const byHand = prose?.byHand?.[kind] === true;
  const figure = kind === "none" ? null : prose?.corruption?.[kind];
  if (typeof figure === "number" && Number.isFinite(figure)) parts.push(say("overview.corruptionTip.multiplier", { value: String(figure) }));
  if (byHand && kind !== "none") parts.push(say("overview.corruptionTip.byHand"));
  const cited = prose?.cites?.[kind];
  const cite = !byHand && typeof cited === "string" && cited.trim() ? cited.trim() : say("overview.corruptionCite");
  parts.push(say("overview.corruptionTip.cite", { cite }));
  return parts.join(" · ");
}

/**
 * DEV-ONLY: find the page an extraction names, the way the import finds it.
 *
 * The import locates a page with `locatePageNumber`, which honours `locateBare`,
 * `locateKey` and `locateHeadingKey` and the outward search radius; the dev
 * tools call this so a page they report MISS for is one the import misses too,
 * and a page the import finds is found here. Output carries page numbers and
 * items only; a caller must not paste the items into a repo.
 */
import { pageItems } from "../../scripts/importer/extract.mjs";
import { locatePageNumber } from "../../scripts/importer/tables-binding.mjs";

/**
 * @param {object} pdf the opened book's document
 * @param {object} search an extraction, or the locate arguments `extractionLocates` yields
 * @returns {Promise<{page: number, items: object[]}|null>} the located page and its items; null when no page holds it
 */
export async function findExtractionPage(pdf, search) {
  const page = await locatePageNumber(pdf, search, pageItems);
  if (page == null) return null;
  const { items } = await pageItems(pdf, page);
  return { page, items };
}

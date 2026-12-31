/**
 * Where the LOCAL reference PDFs live, and whether this machine has them.
 *
 * Dev-harness only. The library is licensed material: it is never committed,
 * never shipped, and never present in CI — so every tool that reads it must be
 * able to say "not here" and stand aside rather than fail (`booksMissing`). Kept in one place
 * so the compiler, the acceptance gate and the drift check cannot disagree
 * about which printing they are reading.
 */
import fs from "node:fs";
import path from "node:path";
import { localPath } from "../local-paths.mjs";
import { notRun } from "./book-checks.mjs";
import { REGISTRY } from "../../scripts/lib/books.mjs";

export const LIB = localPath("reference", "ACKSII");
export const LIB_AX = localPath("reference", "AX");

/** The ACKS I supplements, on the ACKS shelf. */
export const LIB_ACKSI = localPath("reference", "ACKSI");

/** Community titles written for ACKS, on the ACKS shelf beside the core books. */
export const LIB_COMMUNITY = localPath("reference", "Community");

/** The AXIOMS zine issues and compendia, on the ACKS shelf. */
export const LIB_AXIOMS = localPath("reference", "AXIOMS");

/** LOCAL-ONLY, outside every repo: an author's OCR read of a book's pictures, `<book>\p<page>.json` (`ocr-author-read.mjs`). */
export const OCR_READS = localPath("rules", "importer", "ocr-reads");

/** Book id -> the exact printing the register's page numbers were read from. */
export const FILES = {
  rr: path.join(LIB, "ACKSII_Revised_Rulebook_DIGITAL_FINAL_r10_2nd_Printing.pdf"),
  jj: path.join(LIB, "ACKSII_Judges_Journal_DIGITAL_FINAL_r9_2nd_Printing.pdf"),
  mm: path.join(LIB, "ACKSII_Monstrous_Manual_DIGITAL_FINAL_r7_2nd_Printing.pdf"),
  tt: path.join(LIB, "ACKSII_Treasure_Tome_DIGITAL_r2.pdf"),
  bta: path.join(LIB, "ByThisAxe_digital.pdf"),
  ax1: path.join(LIB_AX, "AX1Sinister_Stone_of_Sakkara_(hirez).pdf"),
  ax2: path.join(LIB_AX, "AX2_Secrets_of_the_Nethercity_-_Bookmarked.pdf"),
  ax3: path.join(LIB_AX, "AX3_Capital_of_the_Borderlands.pdf"),
  ax4: path.join(LIB_AX, "AX4_Ruined_City_of_Cyfandir.pdf"),
  ax5: path.join(LIB_AX, "Autarch_EyrireDreadEye_ACKS_March2019_digital.pdf"),
  ax6: path.join(LIB_AX, "AX6_Sepulcher_of_the_Sorceress-Queen.pdf"),
  le: path.join(LIB_ACKSI, "AUT_1013_Lairs_and_Encounters_-_Bookmarked.pdf"),
  scg: path.join(LIB, "ACKSII_System_Compatibility_Guide_FINAL_r4_2nd_Printing.pdf"),
  jsi: path.join(LIB, "ACKSII_Judges_Screen_Inserts_DIGITAL_FINAL_r3_2nd_Printing.pdf"),
  axc: path.join(LIB_AXIOMS, "AXIOMS_1-8_ACKS_AxiomsCompendium_Bookmarked.pdf"),
  axc2: path.join(LIB_AXIOMS, "ACKS_AxiomsCompendium_Vol2_Jan2023_digital.pdf"),
  pc: path.join(LIB_ACKSI, "AUT_1002_ACKS_Players_Companion.pdf"),
  hfh: path.join(LIB_ACKSI, "AUT_1014_Heroic_Fantasy_Handbook_-_Bookmarked.pdf"),
};

/**
 * An article's file, by the title its name opens with.
 * @param {string} title
 */
const articleFile = (title) => path.join(localPath("reference"), fs.globSync(`*/*/${title}*.pdf`, { cwd: localPath("reference") })[0] ?? `${title}.pdf`);

/**
 * The community titles, by book id.
 *
 * Separate from FILES so `referenceComplete` keeps meaning "the ACKS library is
 * whole" — a community title missing from a machine stops that book's compile,
 * not the family's.
 */
export const COMMUNITY_FILES = {
  cat: path.join(LIB_COMMUNITY, "The OSR Catgirl_ Nine Lives of Adventure", "The_OSR_Catgirl.pdf"),
  dtc: path.join(LIB_COMMUNITY, "ACKS Custom Class_ Dwarven Trader", "Dwarven_Trader_Class.pdf"),
  oys: path.join(LIB_COMMUNITY, "The Shucked Oyster", "The-Shucked-Oyster-Single-Page-Layout.pdf"),
  // The articles, which have no fixed file name, found by title.
  vop: articleFile("Vagaries of Peace"),
  sks: articleFile("Skirmish Scale"),
};

/**
 * True only when EVERY book is readable. A partial library still lets the
 * compiler do useful per-book work, but it cannot reproduce the whole cookbook
 * — so the drift check needs the stricter question, not "some book is here".
 */
export const referenceComplete = () => Object.values(FILES).every((f) => fs.existsSync(f));

/**
 * Whether a book is switched off (`off`, `scripts/lib/books.mjs`).
 * @type {(id: string) => boolean}
 */
const isOff = (id) => /** @type {Record<string, {off?: boolean}|undefined>} */ (REGISTRY)[id]?.off === true;

/**
 * The books a check goes over: those of `books` that are not switched off. It
 * says which it leaves out, on a line that is no gap in the gate's record.
 *
 * @param {string} check the check's name
 * @param {string[]} books
 * @returns {string[]}
 */
export function booksOn(check, books) {
  const off = books.filter((id) => isOff(id));
  if (off.length > 0) console.log(`${check}: switched off, not checked: ${off.join(", ")}`);
  return books.filter((id) => !isOff(id));
}

/**
 * Whether a check has to stand aside because a book it reads is not here,
 * which this then says (`book-checks.mjs`).
 *
 * @param {string} check the check's name, or the part of it that reads the books
 * @param {string[]} [books] the ids it reads; by default the ACKS library without the books switched off
 * @returns {boolean}
 */
export function booksMissing(check, books = Object.keys(FILES).filter((id) => !isOff(id))) {
  const files = new Map(Object.entries({ ...FILES, ...COMMUNITY_FILES }));
  const missing = books.filter((id) => !fs.existsSync(files.get(id) ?? ""));
  if (!missing.length) return false;
  notRun(check, missing.length > 1 && missing.length === books.length ? `none of its ${books.length} books is on this machine` : `not on this machine: ${missing.join(", ")}`);
  return true;
}

/** Whether a row is one room of an entry that describes several (`meta.room`). */
export const isRoomRow = (/** @type {unknown} */ row) => /** @type {{meta?: {room?: string}}} */ (row).meta?.room !== undefined;

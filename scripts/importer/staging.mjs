/* global foundry, game */
/**
 * The staging records of the posts the importer reads from the web: what each
 * post's mapped rows read, kept in the world so every seat reads one copy.
 *
 * One JSON file per post, `{source, post, records}` and nothing of the post's
 * text, is uploaded beside the saved books' text (`STAGING_DIR`, the folder
 * `parsed-book.mjs` uploads to). A pointer per post, `{file, digest, map,
 * refused, count}`, is kept in the `staging` flag of one journal in the Your
 * Books folder: `digest` is the file's SHA-256 (a seat checks it before it
 * trusts the file), `map` the digest of the map rows the records were read
 * with (a build whose rows differ marks the post to fetch again), `refused` the
 * rows whose section did not read, `count` the records. The journal has
 * Foundry's default ownership, as a book's saved text has, so a seat reads the
 * pointers where it may observe the journal; only a GM seat writes.
 *
 * Foundry's file upload overwrites no non-media file, so every put names its
 * file with an attempt token, and an earlier file stays on disk unreferenced.
 * The store makes no use of the saved-books modules (`parsed-book.mjs`,
 * `book-save.mjs`), which are the PDF text's; the folder and the journal lookup
 * are repeated here.
 *
 * Everything Foundry-shaped is injected into `StagingStore`, and
 * `worldStagingStore` is the one place the globals are used.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { stableDocId } from "./adventure-binding.mjs";
import { sha256Hex } from "./arb/body.mjs";
import { ARB_SOURCE } from "./arb/posts.mjs";

/** The journal flag the pointers are kept in. */
const STAGING_FLAG = "staging";

/** The folder under the Foundry data directory that saved books' text and the staging files go to. */
export const STAGING_DIR = "acks-extras-books/parsed";

/** The flag the Your Books folder is found by (the shelf's own stamp). */
const SHELF_FLAG = "shelf";

/** The staging records of the world: which posts are held, and what they hold. */
export class StagingStore {
  #isGM;
  #pointers;
  #writeEntry;
  #upload;
  #readFile;
  #attempt;

  /**
   * @param {object} o
   * @param {() => boolean} o.isGM whether this seat is a GM's
   * @param {() => Record<string, object>} o.pointers the pointers this seat may read, by slug; none where it may not observe the journal
   * @param {(slug: string, entry: object) => Promise<void>} o.writeEntry store one post's pointer
   * @param {(name: string, text: string) => Promise<string>} o.upload put a file under `STAGING_DIR`; resolves its path
   * @param {(path: string) => Promise<string>} o.readFile the text of an uploaded file
   * @param {() => string} o.attempt a token no other attempt shares
   */
  constructor({ isGM, pointers, writeEntry, upload, readFile, attempt }) {
    this.#isGM = isGM;
    this.#pointers = pointers;
    this.#writeEntry = writeEntry;
    this.#upload = upload;
    this.#readFile = readFile;
    this.#attempt = attempt;
  }

  /** Whether this seat may write: a GM seat. */
  get canWrite() {
    return !!this.#isGM();
  }

  /**
   * The pointer held for a post, or null when none is held or this seat may not read it.
   * @param {string} slug
   * @returns {{file: string, digest: string, map: string, refused: string[], count: number}|null}
   */
  entry(slug) {
    const all = this.#pointers() ?? {};
    return Object.hasOwn(all, slug) && all[slug] && typeof all[slug].file === "string" ? all[slug] : null;
  }

  /**
   * Store a post's records: the file goes up first and the pointer is written
   * once it is up, so a pointer never names a file that is not there.
   *
   * @param {string} slug
   * @param {{records: object[], refused: {id: string}[], map: string}} put
   * @returns {Promise<object>} the pointer written
   */
  async put(slug, { records, refused, map }) {
    if (!this.canWrite) throw new Error(`staging: ${slug}: only a GM seat stores records`);
    const text = JSON.stringify({ source: ARB_SOURCE, post: slug, records });
    const file = await this.#upload(`${ARB_SOURCE}-${slug}-${this.#attempt()}.json`, text);
    const entry = { file, digest: sha256Hex(text), map, refused: refused.map((r) => r.id), count: records.length };
    await this.#writeEntry(slug, entry);
    return entry;
  }

  /**
   * The records held for a post. Rejects when none is held, the file cannot be
   * read, or the file is not the one the pointer's digest names.
   *
   * @param {string} slug
   * @returns {Promise<object[]>}
   */
  async records(slug) {
    const entry = this.entry(slug);
    if (!entry) throw new Error(`staging: ${slug}: no records are held`);
    const text = await this.#readFile(entry.file);
    if (sha256Hex(text) !== entry.digest) throw new Error(`staging: ${slug}: the file is not the one the pointer names`);
    const file = JSON.parse(text);
    if (file?.source !== ARB_SOURCE || file?.post !== slug || !Array.isArray(file.records)) throw new Error(`staging: ${slug}: not a staging file`);
    return file.records;
  }
}

const filePicker = () => foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;

/** The pointers journal's id: one per world, the same on every seat. */
const journalId = () => stableDocId(`staging.${ARB_SOURCE}`);

/** The pointers journal, when this seat may observe it. */
function readableJournal() {
  const journal = game.journal?.get(journalId());
  return journal?.testUserPermission(game.user, "OBSERVER") ? journal : null;
}

/** The Your Books folder: found by the shelf's stamp, then by name, and made when neither is there. */
async function stagingFolder() {
  const name = game.i18n.localize(`${LANG_PREFIX}.ui.shelfFolder`);
  const journals = (f) => f.type === "JournalEntry";
  const found =
    game.folders.find((f) => journals(f) && f.getFlag(MODULE_ID, SHELF_FLAG) === true) ??
    game.folders.find((f) => journals(f) && !f.folder && f.name === name);
  if (found) return found;
  return game.folders.documentClass.create({ name, type: "JournalEntry", sorting: "a", flags: { [MODULE_ID]: { [SHELF_FLAG]: true } } });
}

/** Write one post's pointer on the journal, making the journal (in the Your Books folder) when it is not there. A peer's create that wins is updated instead. */
async function writeEntry(slug, entry) {
  const flag = `flags.${MODULE_ID}.${STAGING_FLAG}.${slug}`;
  const held = game.journal.get(journalId());
  if (held) return held.update({ [flag]: entry });
  const folder = await stagingFolder();
  try {
    await game.journal.documentClass.create(
      {
        _id: journalId(),
        name: game.i18n.localize(`${LANG_PREFIX}.posts.label`),
        folder: folder?.id ?? null,
        pages: [],
        flags: { [MODULE_ID]: { [STAGING_FLAG]: { [slug]: entry } } },
      },
      { keepId: true },
    );
  } catch (error) {
    for (let tries = 0; tries < 10 && !game.journal.get(journalId()); tries++) await new Promise((resolve) => setTimeout(resolve, 200));
    const peer = game.journal.get(journalId());
    if (!peer) throw error;
    await peer.update({ [flag]: entry });
  }
}

/** Put a file under the staging folder, making the folders when they are not there. */
async function upload(name, text) {
  const FP = filePicker();
  for (const dir of ["acks-extras-books", STAGING_DIR]) {
    await FP.createDirectory("data", dir).catch((err) => console.debug(`${MODULE_ID} | directory "${dir}" not created (it usually already exists)`, err));
  }
  const res = await FP.upload("data", STAGING_DIR, new File([text], name, { type: "application/json" }), {}, { notify: false });
  if (!res?.path) throw new Error(`staging: ${name} was not uploaded`);
  return res.path;
}

/**
 * The staging store of this world, over Foundry's journal and file upload.
 * @returns {StagingStore}
 */
export function worldStagingStore() {
  return new StagingStore({
    isGM: () => !!game.user?.isGM,
    pointers: () => readableJournal()?.getFlag(MODULE_ID, STAGING_FLAG) ?? {},
    writeEntry,
    upload,
    readFile: async (path) => {
      const resp = await fetch(path);
      if (!resp?.ok) throw new Error(`staging: could not read ${path} (${resp?.status})`);
      return resp.text();
    },
    attempt: () => foundry.utils.randomID(10),
  });
}

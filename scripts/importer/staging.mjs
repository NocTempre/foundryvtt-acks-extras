/* global foundry, game */
/**
 * The staging records of the posts the importer reads from the web: what each
 * post's mapped rows read, kept in the world so every seat reads one copy.
 *
 * One JSON file per post, `{source, post, records}` (its source the one
 * `post-sources.mjs` places its slug in) and nothing of the post's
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
 * `book-save.mjs`), which are the PDF text's; the Your Books folder, the directory and
 * the write of a pointer onto a journal are `world-write.mjs`'s.
 *
 * Everything Foundry-shaped is injected into `StagingStore`, and
 * `worldStagingStore` is the one place the globals are used.
 */
import { MODULE_ID, LANG_PREFIX } from "./constants.mjs";
import { stableDocId } from "./adventure-binding.mjs";
import { sha256Hex } from "./arb/body.mjs";
import { ARB_SOURCE } from "./arb/posts.mjs";
import { sourceOfPost } from "./post-sources.mjs";
import { filePicker, makeDirectory, putRecord, shelfFolder } from "./world-write.mjs";

/** The journal flag the pointers are kept in. */
const STAGING_FLAG = "staging";

/** The folder under the Foundry data directory that saved books' text and the staging files go to. */
export const STAGING_DIR = "acks-extras-books/parsed";

/** The staging records of the world: which posts are held, and what they hold. */
export class StagingStore {
  #isGM;
  #pointers;
  #unseen;
  #writeEntry;
  #upload;
  #readFile;
  #attempt;

  /**
   * @param {object} o
   * @param {() => boolean} o.isGM whether this seat is a GM's
   * @param {() => Record<string, object>} o.pointers the pointers this seat may read, by slug; none where it may not observe the journal
   * @param {() => boolean} [o.unseen] whether the journal exists and this seat may not observe it
   * @param {(slug: string, entry: object) => Promise<void>} o.writeEntry store one post's pointer
   * @param {(name: string, text: string) => Promise<string>} o.upload put a file under `STAGING_DIR`; resolves its path
   * @param {(path: string) => Promise<string>} o.readFile the text of an uploaded file
   * @param {() => string} o.attempt a token no other attempt shares
   */
  constructor({ isGM, pointers, unseen = () => false, writeEntry, upload, readFile, attempt }) {
    this.#isGM = isGM;
    this.#pointers = pointers;
    this.#unseen = unseen;
    this.#writeEntry = writeEntry;
    this.#upload = upload;
    this.#readFile = readFile;
    this.#attempt = attempt;
  }

  /** Whether this seat may write: a GM seat. */
  get canWrite() {
    return !!this.#isGM();
  }

  /** Whether the pointers' journal exists and this seat may not read it, so a post missing from `entry` says nothing of whether it is held. */
  get unseen() {
    return !!this.#unseen();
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
    const source = sourceOfPost(slug) ?? ARB_SOURCE;
    const text = JSON.stringify({ source, post: slug, records });
    const file = await this.#upload(`${source}-${slug}-${this.#attempt()}.json`, text);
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
    if (file?.source !== (sourceOfPost(slug) ?? ARB_SOURCE) || file?.post !== slug || !Array.isArray(file.records)) throw new Error(`staging: ${slug}: not a staging file`);
    return file.records;
  }
}

/** The pointers journal's id: one per world, the same on every seat, holding every source's pointers under the id it was first made with. */
const journalId = () => stableDocId(`staging.${ARB_SOURCE}`);

/** The pointers journal, when this seat may observe it. */
function readableJournal() {
  const journal = game.journal?.get(journalId());
  return journal?.testUserPermission(game.user, "OBSERVER") ? journal : null;
}

/** Whether the pointers journal is in this world and this seat may not observe it. */
const journalUnseen = () => !!game.journal?.get(journalId()) && !readableJournal();

/** Write one post's pointer on the journal, making the journal (in the Your Books folder) when it is not there. A peer's create that wins is updated instead. */
async function writeEntry(slug, entry) {
  const flag = `flags.${MODULE_ID}.${STAGING_FLAG}.${slug}`;
  const update = (journal) => journal.update({ [flag]: entry });
  const find = () => game.journal.get(journalId());
  const held = find();
  if (held) return update(held);
  const folder = await shelfFolder();
  await putRecord({
    find,
    create: () =>
      game.journal.documentClass.create(
        {
          _id: journalId(),
          name: game.i18n.localize(`${LANG_PREFIX}.posts.head`),
          folder: folder?.id ?? null,
          pages: [],
          flags: { [MODULE_ID]: { [STAGING_FLAG]: { [slug]: entry } } },
        },
        { keepId: true },
      ),
    update,
  });
}

/** Put a file under the staging folder, making the folders when they are not there. */
async function upload(name, text) {
  const FP = filePicker();
  for (const dir of ["acks-extras-books", STAGING_DIR]) await makeDirectory(FP, dir);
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
    unseen: journalUnseen,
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

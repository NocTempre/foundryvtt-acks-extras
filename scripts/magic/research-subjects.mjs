// @ts-check
/* global foundry, fromUuid */
/** The socket of what a research project is about: what fits its kind, from the people at work, the world and the library. */
import { bindSockets } from "../lib/document-socket.mjs";
import { libraryChoices } from "../lib/library-choices.mjs";
import { docOf, escape as esc, numOrNull } from "../lib/util.mjs";
import { isCreatureKind } from "./research-creature.mjs";
import { typeAsSubject } from "./research-formulas.mjs";
import { PROJECT_KINDS } from "./research-project.mjs";
import { needsSubject, subjectFits } from "./research-kinds.mjs";
import { announce, liveDeps, loc, recordOf, researchApi } from "./research-project-live.mjs";
import { subjectPatch } from "./research-tab-parts.mjs";
import { SUBJECT_KEY, subjectDrop } from "./research-view.mjs";

/** @typedef {import("../lib/document-socket.mjs").Choice} Choice */
/** @typedef {import("../lib/document-socket.mjs").Linked} Linked */
/** @typedef {{uuid: string, name: string, img?: string | null}} Subject */
/** @typedef {{id: string, kind: string, researcher: string, assistants?: string[], subject: Subject}} Project */
/** @typedef {{ok: boolean}} Written */
/** @typedef {{uuid: string, name: string}} Person */

/** The words a refused drop is told, and the empty socket shows. */
const dropWords = (/** @type {string} */ kind) => loc(subjectDrop(kind));

/** Whether a document or a library row suits the kind of project. */
const fits = (/** @type {string} */ kind, /** @type {{documentName?: string}} */ doc) => doc.documentName === (isCreatureKind(kind) ? "Actor" : "Item") && subjectFits(kind, typeAsSubject(doc));

/**
 * What a kind of project may be about: what the people at work carry, then the world's and the library's.
 * @param {string} kind
 * @param {string[]} people
 * @returns {Promise<Choice[]>}
 */
export async function subjectChoices(kind, people) {
  const documentName = isCreatureKind(kind) ? "Actor" : "Item";
  const carried = documentName === "Actor" ? [] : people.flatMap((uuid) => {
    const actor = /** @type {{name: string, items: Iterable<{uuid: string, name: string, img: string | null, documentName: string}>} | null} */ (/** @type {unknown} */ (docOf(uuid)));
    return [...actor?.items ?? []].filter((item) => fits(kind, item)).map((item) => ({ uuid: item.uuid, name: item.name, img: item.img ?? "", caption: actor?.name ?? "" }));
  });
  return [...carried, ...await libraryChoices(documentName, (row) => fits(kind, { ...row, documentName }))];
}

/**
 * Wire the socket of each project's subject.
 * @param {unknown} root
 * @param {unknown} location
 * @param {(writing: Promise<Written>) => Promise<unknown>} write
 */
export function bindSubjects(root, location, write) {
  const { owns } = /** @type {{owns: (uuid: string) => boolean}} */ (liveDeps());
  const update = (/** @type {string} */ id, /** @type {object} */ patch) => /** @type {Promise<Written>} */ (researchApi.update(location, id, patch));
  for (const { id, kind, researcher, assistants = [] } of /** @type {{projects: Project[]}} */ (recordOf(location)).projects) {
    bindSockets(/** @type {HTMLElement} */ (root), {
      [`${SUBJECT_KEY}${id}`]: {
        takes: (doc) => fits(kind, doc),
        refusal: dropWords(kind),
        choices: () => subjectChoices(kind, [researcher, ...assistants]),
        write: async (uuid) => write(update(id, uuid ? subjectPatch(await fromUuid(/** @type {never} */ (uuid))) : { subject: { uuid: "", name: "", img: "" } })),
      },
    }, { editable: owns(researcher) });
  }
}

/** Whether a drop zone is a subject's socket, which takes its own drops. */
export const isSubject = (/** @type {unknown} */ zone) => /** @type {HTMLElement} */ (zone).dataset["bucketDrop"]?.startsWith(SUBJECT_KEY) === true;

/**
 * Keep a new project's fields to its kind: its socket offers what fits, and the name of a new thing is asked only where the kind makes one.
 * @param {HTMLElement} root
 * @param {string[]} people
 */
function dressProject(root, people) {
  const kind = /** @type {HTMLSelectElement} */ (root.querySelector('select[name="kind"]'));
  const subject = /** @type {HTMLSelectElement} */ (root.querySelector('select[name="subject"]'));
  const words = /** @type {HTMLElement} */ (root.querySelector("[data-new-name]"));
  const naming = () => {
    words.hidden = subject.value !== "" || needsSubject(kind.value);
  };
  const offer = async () => {
    const wanted = kind.value;
    const choices = await subjectChoices(wanted, people);
    if (kind.value !== wanted) return;
    subject.replaceChildren(new Option(dropWords(wanted), ""), ...choices.map(({ uuid, name }) => new Option(name, uuid)));
    naming();
  };
  subject.addEventListener("change", naming);
  kind.addEventListener("change", () => {
    offer().catch(console.error);
  });
  offer().catch(console.error);
}

/**
 * The prompt that starts a project: its kind, its subject, its level and its researcher.
 * @param {Person[]} people who may lead it
 * @returns {Promise<{kind: string, subject: Partial<Subject>, level: number | null, researcher: string} | null>} null when dismissed
 */
export async function promptProject(people) {
  const options = (/** @type {string[][]} */ rows) => rows.map(([value = "", label = ""]) => `<option value="${esc(value)}">${esc(label)}</option>`).join("");
  const said = /** @type {Record<string, string> | null} */ (/** @type {unknown} */ (await foundry.applications.api.DialogV2.prompt({
    classes: ["acks-ui", "acks-extras", "acks-extras-scroll"],
    window: { title: loc("newProject") },
    content: `
    <label>${esc(loc("promptKind"))} <select name="kind">${options(/** @type {string[]} */ (PROJECT_KINDS).map((kind) => [kind, loc(`kind.${kind}`)]))}</select></label>
    <label>${esc(loc("promptSubject"))} <select name="subject" data-socket-pick><option value=""></option></select></label>
    <label data-new-name>${esc(loc("newName"))} <input type="text" name="label"></label>
    <label>${esc(loc("levelLabel"))} <input type="number" name="level" min="1" step="1"></label>
    <label>${esc(loc("promptResearcher"))} <select name="researcher">${options(people.map(({ uuid, name }) => [uuid, name]))}</select></label>`,
    render: (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ dialog) => {
      dressProject(dialog.element, people.map(({ uuid }) => uuid));
    },
    ok: {
      label: loc("start"),
      callback: (/** @type {Event} */ _event, /** @type {HTMLButtonElement} */ button) => Object.fromEntries(new FormData(button.form ?? undefined)),
    },
  })));
  if (said === null) return null;
  const { kind = "", subject = "", label = "", level = "", researcher = "" } = said;
  const doc = /** @type {Linked | null} */ (/** @type {unknown} */ (subject ? await fromUuid(/** @type {`Item.${string}`} */ (subject)) : null));
  const typed = numOrNull(level);
  const about = doc ? /** @type {{subject: Subject, level?: number}} */ (subjectPatch(doc)) : { subject: { name: needsSubject(kind) ? "" : label.trim() } };
  return { kind, researcher, subject: about.subject, level: typed ?? ("level" in about ? about.level ?? null : null) };
}

/**
 * Ask for a project and start it.
 * @param {unknown} location
 * @param {Person[]} people
 * @returns {Promise<boolean>} whether one was asked for
 */
export async function startProject(location, people) {
  const spec = await promptProject(people);
  if (!spec) return false;
  announce(await /** @type {Promise<Written>} */ (researchApi.create(location, spec)));
  return true;
}

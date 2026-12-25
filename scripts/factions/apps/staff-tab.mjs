// @ts-check
/* global game, foundry */
/**
 * The Staff page of a faction: its posts, each a socket of the members who hold
 * it with how many it has and needs. A post is a mark on the member's own row,
 * so nobody is listed twice, and a drop on a post enrolls whoever is new.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { personAt } from "./members-tab.mjs";
import { nowTime } from "../money.mjs";
import { plain } from "../hijinks.mjs";
import { actorSocket } from "../../lib/actor-socket.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { occupantRow } from "../../lib/place.mjs";
import { pictureOf } from "../../lib/portrait-board.mjs";
import { inTurn } from "../../lib/record-delete.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { postView } from "../../lib/staff-posts.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { makeLoc, numOrNull } from "../../lib/util.mjs";
import { bindSockets } from "../../lib/document-socket.mjs";

/** @typedef {import("./members-tab.mjs").Person} Person */
/** @typedef {import("../people-logic.mjs").Post} Post */
/** @typedef {{uuid: string, name: string, title: string, post: string, quantity: number, hidden: boolean}} MemberRow */
/** @typedef {Actor.Stored & {system: {members: MemberRow[], posts: Post[], paidTo: number | null}}} Employer */
/** @typedef {{actor: Employer, element: HTMLElement, isEditable: boolean}} Sheet */

const STAFF_PREFIX = `${LANG_PREFIX}.staff`;
const loc = makeLoc(STAFF_PREFIX);

/**
 * What the page draws for this seat: only the holders it may know of count.
 * @param {Sheet} sheet
 * @param {Person[]} members
 */
export function staffView({ actor: { system }, isEditable: editable }, members) {
  return {
    any: system.posts.length > 0,
    posts: plain(system.posts).map((post) => {
      const holders = members.filter((row) => row.post === post.id && !row.derived).map(({ uuid, name, img, title, quantity, hidden }) => ({
        uuid, name: personAt(uuid)?.name ?? name, img: pictureOf(personAt(uuid)?.img ?? img), caption: [title, hidden ? loc("hidden") : ""].filter(Boolean).join(", "), quantity,
      }));
      const headText = (/** @type {number} */ have, /** @type {number | null} */ need) => (need === null ? loc("haveAny", { have: String(have) }) : loc("have", { have: String(have), need: String(need) }));
      return { id: post.id, name: post.name, wage: post.wage === null ? loc("noWage") : loc("wage", { gp: gpText(post.wage) }), bucket: postView(post, holders, { editable, hint: loc("drop"), icon: "fa-user-tie", headText }) };
    }),
  };
}

/**
 * Write the members anew in their turn.
 * @param {Employer} faction
 * @param {(rows: MemberRow[]) => MemberRow[]} change
 */
const storeMembers = (faction, change) => inTurn(faction, async () => faction.update(/** @type {never} */ ({ "system.members": change(plain(faction.system.members)) })));

/**
 * Put somebody in a post, enrolled where they were not. The first one starts the clock the wages run by.
 * @param {Employer} faction
 * @param {string} post
 * @param {Actor.Stored} actor
 */
async function appoint(faction, post, actor) {
  await inTurn(faction, async () => {
    const rows = plain(faction.system.members);
    const row = rows.find(({ uuid }) => uuid === actor.uuid);
    // A name a player has not been told of is not theirs to move; the drop changes nothing.
    if (row?.hidden && !game.user.isGM) return;
    const members = row ? rows.map((one) => (one === row ? { ...one, post } : one)) : [...rows, { ...occupantRow(actor), title: "", post }];
    await faction.update(/** @type {never} */ ({ "system.members": members, ...(faction.system.paidTo === null ? { "system.paidTo": nowTime() } : {}) }));
  });
}

/**
 * Wire each post's socket.
 * @param {Sheet} sheet
 */
export function bindStaff({ actor: faction, element, isEditable: editable }) {
  const page = /** @type {HTMLElement | null} */ (element.querySelector('.tab[data-tab="staff"]'));
  if (!page) return;
  bindSockets(page, Object.fromEntries(faction.system.posts.map(({ id }) => [id, {
    ...actorSocket({
      write: async (uuid) => {
        const actor = personAt(uuid);
        if (actor) await appoint(faction, id, actor);
      },
    }),
    remove: (/** @type {number} */ at) => {
      const held = faction.system.members.filter((row) => row.post === id && (game.user.isGM || !row.hidden))[at]?.uuid;
      return storeMembers(faction, (rows) => rows.map((row) => (row.uuid === held ? { ...row, post: "" } : row)));
    },
  }])), { editable });
}

/**
 * Ask what a post is called, how many it needs and what it pays.
 * @param {string} title
 * @param {Partial<Post>} given
 * @returns {Promise<Omit<Post, "id"> | null>}
 */
const askPost = (title, given) => askBoard({
  title, once: { icon: "fa-solid fa-check", label: loc("keep") },
  content: [
    fieldHtml({ name: "name", label: loc("name"), kind: "text", value: given.name ?? "" }),
    fieldHtml({ name: "need", label: loc("need"), kind: "number", value: given.need ?? "", hint: loc("needHint") }),
    fieldHtml({ name: "wage", label: loc("wageField"), kind: "number", value: given.wage ?? "", hint: loc("wageHint") }),
  ].join(""),
  read: (valueOf) => {
    const atLeast = (/** @type {string} */ name) => {
      const n = numOrNull(valueOf(name));
      return n === null ? null : Math.max(0, n);
    };
    const need = atLeast("need");
    return { name: (valueOf("name") ?? "").trim() || loc("post"), need: need === null ? null : Math.trunc(need), wage: atLeast("wage") };
  },
});

const storePosts = (/** @type {Employer} */ faction, /** @type {(rows: Post[]) => Post[]} */ change) => inTurn(faction, async () => faction.update(/** @type {never} */ ({ "system.posts": change(plain(faction.system.posts)) })));

/** @type {(press: (faction: Employer, post: Post | undefined) => unknown) => (this: Sheet, event: Event, target: HTMLElement) => Promise<void>} */
const owned = (press) => async function pressed(_event, target) {
  const id = /** @type {HTMLElement | null} */ (target.closest("[data-post]"))?.dataset["post"];
  if (this.isEditable) await press(this.actor, plain(this.actor.system.posts).find((post) => post.id === id));
};

/** The page's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const STAFF_ACTIONS = {
  addPost: owned(async (faction) => {
    const said = await askPost(loc("add"), {});
    if (said) await storePosts(faction, (rows) => [...rows, { id: foundry.utils.randomID(), ...said }]);
  }),
  editPost: owned(async (faction, post) => {
    const said = post && (await askPost(loc("edit"), post));
    if (said) await storePosts(faction, (rows) => rows.map((row) => (row.id === post.id ? { ...row, ...said } : row)));
  }),
  dropPost: owned(async (faction, post) => {
    if (!post || !(await confirmDelete({ text: loc("dropAsk", { name: post.name }) }))) return;
    await storePosts(faction, (rows) => rows.filter((row) => row.id !== post.id));
    await storeMembers(faction, (rows) => rows.map((row) => (row.post === post.id ? { ...row, post: "" } : row)));
  }),
};

// @ts-check
/**
 * A trading venture's month as its sheet and a character's Trade tab both draw
 * it: the account by kind, who shares in it, and the Judge's press that closes
 * it. Every write is `engine/venture-records.mjs`'s, and the Judge's alone.
 */
import { LANG } from "../constants.mjs";
import { gpLabel } from "../../lib/figure-text.mjs";
import { citeOf } from "../../lib/tables.mjs";
import { makeLoc } from "../../lib/util.mjs";
import { ACTOR_TYPE } from "../../lib/vocab.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { dateLabel, monthStart, nextMonthStart } from "../../lib/world-time.mjs";
import { beginVenture, changeMembers, changeMonth, closeMonth, logFailure, monthAccount, ventureMonth, ventureRecordOf } from "../engine/venture-records.mjs";
import { signedGp } from "../rules/ledger.mjs";
import { askFigures } from "./figures-form.mjs";

const VENTURE_PREFIX = `${LANG}.venture`;
const loc = makeLoc(VENTURE_PREFIX);

/**
 * @typedef {import("../engine/venture-records.mjs").Venture} Venture
 * @typedef {import("../engine/venture-records.mjs").Typed} Typed
 * @typedef {{element: HTMLElement, render: () => unknown, _ventureMonth?: number | undefined}} Shower a window that draws a venture's month
 * @typedef {{uuid: string, name: string}} Named
 */

/** @type {(start: number) => {label: string, last: boolean}} */
export const monthOn = (start) => ({ label: dateLabel(start), last: start >= ventureMonth() });

/**
 * What the month's part draws.
 * @param {Venture} venture
 * @param {number} start
 * @returns {object}
 */
export function ventureMonthContext(venture, start) {
  const { month, lines, typed, earnedGp, rows, split } = monthAccount(venture, start);
  const judge = game.user.isGM;
  const mayType = judge && !month.closed;
  const sharesTip = [split ? loc("splitTip", { owners: split.ownersPct, operators: split.operatorsPct }) : "", citeOf("mercantile", "ventureProfitProse")].filter(Boolean).join(" · ");
  return {
    judge, mayType, closed: month.closed, name: venture.name, sharesTip,
    month: monthOn(start),
    thresholdTip: citeOf("mercantile", "monthlyXpThreshold") ?? "",
    lines: lines.map(({ key, gp, count, markets, unknown }) => ({
      label: loc(`line.${key}`), tip: loc(`lineTip.${key}`), gp: signedGp(gp),
      from: `${markets.join(", ")} (${count})`,
      unknown: unknown ? loc("noCost", { n: unknown }) : "",
    })),
    typed: (typed.length ? typed : [{ label: loc("wages"), gp: 0 }]).map((line, index) => ({ ...line, index, shown: signedGp(line.gp) })),
    earned: signedGp(earnedGp),
    rows: rows.map((row) => ({
      ...row,
      shareText: row.shareGp === undefined ? "" : gpLabel(row.shareGp),
      thresholdText: row.thresholdGp === null ? "" : gpLabel(row.thresholdGp),
      xp: row.typed ?? row.worked,
      byHand: row.typed !== null,
    })),
  };
}

/** @type {(root: HTMLElement) => Typed[]} the typed lines as the table's fields hold them */
const typedLines = (root) => [.../** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-venture-line]"))].map((row) => ({
  label: /** @type {HTMLInputElement | null} */ (row.querySelector("[data-line-label]"))?.value.trim() ?? "",
  gp: Number(/** @type {HTMLInputElement | null} */ (row.querySelector("[data-line-gp]"))?.value) || 0,
}));

/**
 * Ask which character joins, of those in no venture.
 * @param {Venture} venture
 */
async function addMember(venture) {
  const free = freeCharacters();
  const answers = free.length ? await askFigures({ title: loc("add"), hint: loc("addHint"), label: loc("add"), icon: "fas fa-user-plus", fields: [{ name: "who", label: loc("who"), options: free.map(({ uuid, name }) => ({ value: uuid, label: name })) }] }) : null;
  if (answers?.["who"]) await changeMembers(venture, (members) => [...members, { uuid: String(answers["who"]), ownsPct: 0, runs: true }]);
}

/** @returns {Named[]} the characters in no venture, those a player owns first */
function freeCharacters() {
  return [...game.actors].filter((actor) => String(actor.type) === ACTOR_TYPE.character && !ventureRecordOf(actor.uuid))
    .toSorted((a, b) => Number(b.hasPlayerOwner) - Number(a.hasPlayerOwner) || a.name.localeCompare(b.name))
    .map(({ uuid, name }) => ({ uuid, name }));
}

/**
 * Begin a venture for a trader, with the party's characters who are in none.
 * @param {Named} trader
 * @param {Named[]} party
 */
export async function askNewVenture(trader, party) {
  const answers = await askFigures({ title: loc("begin"), hint: loc("beginHint"), label: loc("begin"), icon: "fas fa-plus", fields: [{ name: "ventureName", label: loc("name"), type: "text", value: loc("defaultName", { name: trader.name }) }] });
  if (answers) await beginVenture(String(answers["ventureName"] ?? "").trim(), [trader.uuid, ...party.map(({ uuid }) => uuid).filter((uuid) => uuid !== trader.uuid)]);
}

/**
 * Wire the month's controls after a render.
 * @param {Shower} shower
 * @param {Venture | null} venture
 */
export function bindVentureMonth(shower, venture) {
  const root = /** @type {HTMLElement | null} */ (shower.element.querySelector("[data-venture-month]"));
  if (!root) return;
  const start = shower._ventureMonth ?? ventureMonth();
  const step = (/** @type {number} */ to) => {
    shower._ventureMonth = to;
    shower.render();
  };
  /** @type {Record<string, (button: HTMLElement) => unknown>} */
  const acts = {
    before: () => { step(monthStart(start - 1) ?? 0); },
    after: () => { step(nextMonthStart(start) ?? start); },
    ...(venture ? recordActs(root, venture, start) : {}),
  };
  for (const button of /** @type {NodeListOf<HTMLElement>} */ (root.querySelectorAll("[data-venture-act]"))) {
    button.addEventListener("click", () => {
      Promise.resolve(acts[button.dataset["ventureAct"] ?? ""]?.(button)).then(() => shower.render()).catch(logFailure);
    });
  }
  if (venture) bindFields(shower, root, venture, start);
}

/**
 * The presses that write the record.
 * @param {HTMLElement} root
 * @param {Venture} venture
 * @param {number} start
 * @returns {Record<string, (button: HTMLElement) => unknown>}
 */
const recordActs = (root, venture, start) => ({
  line: () => changeMonth(venture, start, () => ({ lines: [...typedLines(root), { label: loc("otherLine"), gp: 0 }] })),
  lineOff: ({ dataset }) => changeMonth(venture, start, () => ({ lines: typedLines(root).filter((_, index) => index !== Number(dataset["index"])) })),
  add: () => addMember(venture),
  off: ({ dataset }) => changeMembers(venture, (members) => members.filter(({ uuid }) => uuid !== dataset["uuid"])),
  open: () => venture.sheet?.render(true),
  close: () => closeMonth(venture, start),
  end: async () => {
    if (await confirmDelete({ title: loc("end"), text: loc("endBody", { name: venture.name }) })) await venture.delete();
  },
});

/**
 * The fields, kept from the form the window itself saves.
 * @param {Shower} shower
 * @param {HTMLElement} root
 * @param {Venture} venture
 * @param {number} start
 */
function bindFields(shower, root, venture, start) {
  for (const field of /** @type {NodeListOf<HTMLInputElement>} */ (root.querySelectorAll("[data-venture-field]"))) {
    field.addEventListener("change", (event) => {
      event.stopPropagation();
      const uuid = field.dataset["uuid"] ?? "";
      const set = (/** @type {object} */ change) => changeMembers(venture, (members) => members.map((member) => (member.uuid === uuid ? { ...member, ...change } : member)));
      /** @type {Record<string, () => Promise<unknown>>} */
      const writes = {
        line: () => changeMonth(venture, start, () => ({ lines: typedLines(root) })),
        owns: () => set({ ownsPct: Math.min(100, Math.max(0, Number(field.value) || 0)) }),
        runs: () => set({ runs: field.checked }),
        xp: () => changeMonth(venture, start, ({ gains }) => ({ gains: [...gains.filter((gain) => gain.uuid !== uuid), ...(field.value.trim() ? [{ uuid, xp: Math.max(0, Math.round(Number(field.value) || 0)) }] : [])] })),
      };
      writes[field.dataset["ventureField"] ?? ""]?.().then(() => shower.render()).catch(logFailure);
    });
  }
}

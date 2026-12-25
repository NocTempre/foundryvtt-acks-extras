// @ts-check
/**
 * The two boards behind the crowd's verdict: how a beaten fighter did and what
 * that makes of the throw, and the nickname a fighter earned.
 */
import { LANG_PREFIX } from "../constants.mjs";
import { VERDICTS } from "../games/crowd-logic.mjs";
import { crowdSum } from "../games/crowd.mjs";
import { storedGames, writeGames } from "../games/acts.mjs";
import { fighterAt, recordOf, writeRecord } from "../games/record.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";

/** @typedef {import("../games/fields.mjs").GamesPlace} GamesPlace */
/** @typedef {import("../games/fields.mjs").Bout} Bout */
/** @typedef {import("../games/fields.mjs").Loser} Loser */
/** @typedef {import("../games/crowd.mjs").CrowdRuling} CrowdRuling */
/** @typedef {(name: string) => string | null} ValueOf */

const GAMES_PREFIX = `${LANG_PREFIX}.games`;
const loc = makeLoc(GAMES_PREFIX);

/**
 * The value of a drawn board's field, a tick as "1" or "".
 * @param {HTMLElement} root
 * @returns {ValueOf}
 */
const fieldOf = (root) => (name) => {
  const field = /** @type {HTMLInputElement | null} */ (root.querySelector(`[name="${name}"]`));
  if (field?.type === "checkbox") return field.checked ? "1" : "";
  return field?.value ?? null;
};

/**
 * The board of one beaten fighter's fate. The modifier follows what is said of the fighter until a hand types another.
 * @param {GamesPlace} place
 * @param {Bout} bout
 * @param {Loser} loser
 * @param {boolean} auto whether the crowd may be thrown for
 * @returns {Promise<CrowdRuling | null>}
 */
export function askCrowd(place, bout, loser, auto) {
  const games = storedGames(place);
  const showing = (/** @type {ValueOf} */ valueOf) => ({ maneuvers: Math.max(0, Math.round(numOrNull(valueOf("maneuvers")) ?? 0)), broke: Boolean(valueOf("broke")), cheated: Boolean(valueOf("cheated")) });
  const plain = (/** @type {ValueOf} */ valueOf) => crowdSum(games, { ...loser, ...showing(valueOf), other: 0 });
  const opened = crowdSum(games, loser);
  const read = (/** @type {ValueOf} */ valueOf) => {
    const typed = Math.round(numOrNull(valueOf("modifier")) ?? plain(valueOf).sum);
    // What a hand changed beyond the worked-out sum is kept as the fighter's own, so the throw counts it once.
    return { verdict: valueOf("verdict") ?? "", showing: { ...showing(valueOf), other: typed - plain(valueOf).sum } };
  };
  const verdicts = [...(auto ? [{ value: "", label: loc("crowdByDice") }] : []), ...VERDICTS.filter((one) => one !== "open").map((one) => ({ value: one, label: loc(`verdict.${one}`) }))];
  const shown = [
    fieldHtml({ name: "maneuvers", label: loc("crowdManeuvers"), value: loser.maneuvers }),
    fieldHtml({ name: "broke", kind: "checkbox", label: loc("crowdBroke"), value: loser.broke }),
    fieldHtml({ name: "cheated", kind: "checkbox", label: loc("crowdCheated"), value: loser.cheated }),
  ];
  return askBoard({
    title: loc("crowdBoard", { name: loser.name }),
    content: [
      `<p data-parts aria-live="polite">${esc(opened.words || loc("crowdNothing"))}</p>`,
      ...(opened.maybe ? [`<p class="hint">${esc(loc("crowdMaybe", { parts: opened.maybe }))}</p>`] : []),
      ...(opened.veteran ? shown : []),
      fieldHtml({ name: "modifier", label: loc("crowdModifier"), value: opened.sum }),
      fieldHtml({ name: "verdict", kind: "select", label: loc("crowdVerdict"), value: verdicts[0]?.value ?? "", options: verdicts, hint: loc("crowdVerdictHint") }),
    ].join(""),
    read,
    ...(auto ? {} : { once: { icon: "fa-solid fa-check", label: loc("decide") } }),
    save: async ({ showing: kept }) => {
      await writeGames(place, { card: storedGames(place).card.map((one) => (one.id === bout.id ? { ...one, losers: one.losers.map((row) => (row.id === loser.id ? { ...row, ...kept } : row)) } : one)) });
    },
    render: (_event, { element }) => {
      element.addEventListener("change", (event) => {
        const { name = "" } = /** @type {HTMLInputElement} */ (event.target);
        if (!["maneuvers", "broke", "cheated"].includes(name)) return;
        const { sum, words } = plain(fieldOf(element));
        const line = element.querySelector("[data-parts]");
        const box = /** @type {HTMLInputElement | null} */ (element.querySelector('[name="modifier"]'));
        if (line) line.textContent = words || loc("crowdNothing");
        if (box) box.value = String(sum);
      });
    },
  });
}

/**
 * Ask what the crowd calls a fighter from now on; closing the board leaves the old name.
 * @param {import("../games/acts.mjs").Renown | null | undefined} renown
 */
export async function askNickname(renown) {
  const actor = renown ? fighterAt(renown.uuid) : null;
  if (!actor || !renown) return;
  const held = recordOf(actor);
  const said = /** @type {{nickname: string, repute: string} | null} */ (await askBoard({
    title: loc("renownTitle", { name: actor.name }),
    content: [
      fieldHtml({ name: "nickname", kind: "text", label: loc("nickname"), value: "", hint: held.nickname ? loc("renownHeld", { nickname: held.nickname }) : "" }),
      fieldHtml({ name: "repute", kind: "select", label: loc("repute"), value: renown.repute, options: reputeOptions() }),
    ].join(""),
    read: (valueOf) => ({ nickname: (valueOf("nickname") ?? "").trim(), repute: valueOf("repute") ?? "" }),
    once: { icon: "fa-solid fa-check", label: loc("keep") },
    cancel: true,
  }));
  if (said?.nickname) await writeRecord(actor, said);
}

/** How a nickname may be meant. */
export const reputeOptions = () => ["", "good", "bad"].map((value) => ({ value, label: loc(`reputeIs.${value || "plain"}`) }));

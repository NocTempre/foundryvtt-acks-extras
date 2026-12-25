// @ts-check
/* global foundry */
/**
 * The boards of a place's unrest: a right click on a throw opens its figures,
 * to roll once or to keep, and a pen opens what a row holds.
 */
import { drawSocket, socketView } from "../../lib/document-socket.mjs";
import { fieldHtml } from "../../lib/roll-dialog.mjs";
import { askBoard, askThrowsWith, asksBoard } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull } from "../../lib/util.mjs";
import { LAIR, UNITS } from "../unrest/fields.mjs";
import { encounterNow, makeNoise, meetWoken, rollDawn, timeText } from "../unrest/acts.mjs";
import { mindsUp } from "../unrest/groups.mjs";
import { chanceAtDawn, reasonsWorth } from "../unrest/logic.mjs";
import { UNREST_PREFIX, keptTable, storedUnrest, whoIn, writeUnrest } from "../unrest/store.mjs";

/** @typedef {import("../unrest/fields.mjs").UnrestPlace} UnrestPlace */
/** @typedef {import("../unrest/fields.mjs").Riser} Riser */
/** @typedef {import("../unrest/fields.mjs").Lair} Lair */
/** @typedef {import("../unrest/logic.mjs").Heard} Heard */
/** @typedef {(name: string) => string | null} ValueOf */

const loc = makeLoc(UNREST_PREFIX);
const keep = () => ({ icon: "fa-solid fa-check", label: loc("keep") });

/** The number a field holds, never under zero; null where it is blank. */
const least = (/** @type {string | null} */ value) => {
  const n = numOrNull(value);
  return n === null ? null : Math.max(0, n);
};
const words = (/** @type {string | null} */ value) => (value ?? "").trim();

/**
 * Throw for the lairs a noise may wake; a right click opens each number first.
 * @param {UnrestPlace} place
 * @param {Heard[]} heard
 * @param {unknown} event
 */
export async function pressNoise(place, heard, event) {
  if (!asksBoard(event)) {
    await makeNoise(place, heard);
    return true;
  }
  const { level } = storedUnrest(place).noise;
  const made = await askThrowsWith({
    title: loc("noiseBoard"), hint: loc("noiseBoardHint"), fields: [],
    rows: heard.map(({ lair, needs }) => ({ key: lair.id, name: lair.name, source: whoIn(lair), modifier: 0, target: needs })),
    save: async ({ edits }) => {
      await writeUnrest(place, { noise: { lairs: storedUnrest(place).noise.lairs.map((lair) => {
        const { target, modifier = 0 } = edits[lair.id] ?? {};
        const now = target ?? heard.find((one) => one.lair.id === lair.id)?.needs ?? null;
        return edits[lair.id] && now !== null ? { ...lair, needs: now - modifier, needsFor: level } : lair;
      }) } });
    },
  });
  if (made) await makeNoise(place, heard, made);
  return made !== null;
}

/**
 * The encounter throw; a right click opens its dice first.
 * @param {UnrestPlace} place
 * @param {unknown} event
 * @param {string} [why]
 */
export async function pressEncounter(place, event, why = "") {
  const { kept } = storedUnrest(place);
  const said = asksBoard(event) ? await askBoard({
    title: loc("encounterTitle"),
    content: [
      fieldHtml({ name: "die", kind: "text", label: loc("die12"), value: keptTable(place)?.formula ?? "" }),
      fieldHtml({ name: "arrive", kind: "text", label: loc("arriveIn"), value: kept.arrive, hint: loc("roundsHint") }),
    ].join(""),
    read: (/** @type {ValueOf} */ valueOf) => ({ die: words(valueOf("die")), arrive: words(valueOf("arrive")) }),
    save: async (typed) => {
      await writeUnrest(place, { kept: { arrive: typed.arrive } });
      if (typed.die) await keptTable(place)?.update({ formula: typed.die });
    },
  }) : {};
  if (said) await encounterNow(place, { ...said, why });
}

/**
 * The throw at dawn; a right click opens the chance first.
 * @param {UnrestPlace} place
 * @param {unknown} event
 */
export async function pressDawn(place, event) {
  const { sleeper } = storedUnrest(place);
  const chance = chanceAtDawn(sleeper, mindsUp(place));
  const said = asksBoard(event) || chance === null ? await askBoard({
    title: loc("rollDawn"),
    content: fieldHtml({ name: "chance", label: loc("chanceLabel"), value: chance ?? "", hint: loc("chanceHint") }),
    read: (/** @type {ValueOf} */ valueOf) => ({ chance: least(valueOf("chance")) }),
    save: ({ chance: typed }) => writeUnrest(place, { sleeper: { chance: typed } }).then(() => undefined),
  }) : {};
  if (said) await rollDawn(place, said);
}

/**
 * The throw for a woken group; a right click opens what is added to it first.
 * @param {UnrestPlace} place
 * @param {import("../unrest/acts.mjs").Meeting} meeting
 * @param {unknown} event
 */
export async function pressMeeting(place, meeting, event) {
  const { waking } = storedUnrest(place);
  /** @type {{by?: number, passAt?: number | null} | null} */
  const said = asksBoard(event) ? await askBoard({
    title: loc("wokenTitle"),
    content: [
      `<p class="hint">${loc("partyWorth", { n: reasonsWorth(waking, meeting) })}</p>`,
      fieldHtml({ name: "by", label: loc("other"), value: 0 }),
      ...(meeting.thinks ? [] : [fieldHtml({ name: "passAt", label: loc("passAt"), value: waking.passAt ?? "" })]),
    ].join(""),
    read: (/** @type {ValueOf} */ valueOf) => ({ by: Math.round(numOrNull(valueOf("by")) ?? 0), passAt: numOrNull(valueOf("passAt")) }),
    save: meeting.thinks ? null : async ({ passAt }) => {
      await writeUnrest(place, { waking: { passAt } });
    },
  }) : {};
  if (said) await meetWoken(place, meeting, said);
}

/**
 * Who walks on a row, where they came from and how many of them can think.
 * @param {{text: string, from: string, minds: number}} group
 */
export const askGroup = ({ text, from, minds }) => askBoard({
  title: loc("groupTitle"), once: keep(), cancel: true,
  content: [
    fieldHtml({ name: "text", kind: "text", label: loc("group"), value: text, hint: loc("groupHint") }),
    fieldHtml({ name: "from", kind: "text", label: loc("cameFrom"), value: from }),
    fieldHtml({ name: "minds", label: loc("minds"), value: minds, hint: loc("mindsHint") }),
  ].join(""),
  read: (/** @type {ValueOf} */ valueOf) => ({ text: words(valueOf("text")), from: words(valueOf("from")), minds: Math.round(least(valueOf("minds")) ?? 0) }),
});

/**
 * What a lair holds and what its sleepers are doing.
 * @param {Lair} lair
 */
export const askLair = (lair) => askBoard({
  title: loc("lairTitle"), once: keep(), cancel: true,
  content: [
    fieldHtml({ name: "name", kind: "text", label: loc("name"), value: lair.name }),
    fieldHtml({ name: "who", kind: "text", label: loc("whoSleeps"), value: lair.who, hint: loc(lair.uuid ? "whoHint" : "groupHint") }),
    fieldHtml({ name: "minds", label: loc("minds"), value: lair.minds ?? "", hint: loc("mindsLairHint") }),
    fieldHtml({ name: "state", kind: "select", label: loc("doing"), value: lair.state, options: Object.values(LAIR).map((value) => ({ value, label: loc(`state.${value || "asleep"}`) })) }),
  ].join(""),
  read: (/** @type {ValueOf} */ valueOf) => ({ name: words(valueOf("name")) || lair.name, who: words(valueOf("who")), minds: least(valueOf("minds")), state: valueOf("state") ?? "" }),
});

/**
 * One who stirs with the sleeper: a name, a word about it, and when.
 * @param {Partial<Riser>} riser
 */
export const askRiser = ({ name = "", note = "", roll = "", unit = "round", after = false }) => askBoard({
  title: loc("riserTitle"), once: keep(), cancel: true,
  content: [
    fieldHtml({ name: "name", kind: "text", label: loc("name"), value: name }),
    fieldHtml({ name: "roll", kind: "text", label: loc("when"), value: roll, hint: loc("whenHint") }),
    fieldHtml({ name: "unit", kind: "select", label: loc("unit"), value: unit || "round", options: UNITS.map((value) => ({ value, label: loc(`unitName.${value}`) })) }),
    fieldHtml({ name: "after", kind: "checkbox", label: loc("after"), value: after, hint: loc("afterHint") }),
    fieldHtml({ name: "note", kind: "text", label: loc("note"), value: note }),
  ].join(""),
  read: (/** @type {ValueOf} */ valueOf) => ({ name: words(valueOf("name")), note: words(valueOf("note")), roll: words(valueOf("roll")), unit: valueOf("unit") ?? "round", after: valueOf("after") === "1" }),
});

/**
 * One reason that speaks for the party.
 * @param {Partial<import("../unrest/fields.mjs").Reason>} [reason]
 */
export const askReason = ({ id = foundry.utils.randomID(), name = "", bonus = 0, talk = false } = {}) => askBoard({
  title: loc("reasonTitle"), once: keep(), cancel: true,
  content: [
    fieldHtml({ name: "name", kind: "text", label: loc("reason"), value: name, hint: loc("reasonHint") }),
    fieldHtml({ name: "bonus", label: loc("bonus"), value: bonus || "" }),
    fieldHtml({ name: "talk", kind: "checkbox", label: loc("talk"), value: talk }),
  ].join(""),
  read: (/** @type {ValueOf} */ valueOf) => ({ id, name: words(valueOf("name")), bonus: Math.round(numOrNull(valueOf("bonus")) ?? 0), talk: valueOf("talk") === "1" }),
});

/**
 * One way out: its name, how long it takes, and the type of door it stands for.
 * @param {Omit<import("../unrest/fields.mjs").Way, "id">} way
 * @param {() => {uuid: string, name: string, img: string}[]} doors the door types the socket's list offers
 */
export function askWay(way, doors) {
  let { door } = way;
  const draw = async (/** @type {HTMLElement} */ root) => {
    const box = /** @type {HTMLElement | null} */ (root.querySelector("[data-door]"));
    if (box) {
      await drawSocket(box, socketView({ key: "door", legend: loc("doorType"), icon: "fa-door-closed", hint: loc("dropDoor"), uuid: door, listed: true }), {
        takes: (/** @type {{documentName?: string}} */ doc) => doc.documentName === "Item", refusal: loc("dropDoor"), choices: doors,
        write: async (/** @type {string} */ uuid) => {
          door = uuid;
          await draw(root);
        },
      });
    }
  };
  return askBoard({
    title: loc("wayTitle"), once: keep(), cancel: true,
    content: [
      fieldHtml({ name: "name", kind: "text", label: loc("name"), value: way.name }),
      fieldHtml({ name: "time", kind: "text", label: loc("takes"), value: way.time, hint: loc("takesHint") }),
      fieldHtml({ name: "unit", kind: "select", label: loc("unit"), value: way.unit || "round", options: UNITS.map((value) => ({ value, label: loc(`unitName.${value}`) })) }),
      "<div data-door></div>",
    ].join(""),
    read: (/** @type {ValueOf} */ valueOf) => ({ name: words(valueOf("name")), time: words(valueOf("time")), unit: valueOf("unit") ?? "round", door }),
    render: (_event, { element }) => {
      draw(element).catch(console.error);
    },
  });
}

/**
 * A window's picture and the pages it stands on.
 * @param {{img: string, pages: string}} held
 */
const askArt = ({ img, pages }) => askBoard({
  title: loc("artTitle"), once: keep(), cancel: true,
  content: `<div class="form-group"><label>${esc(loc("picture"))}</label><div class="form-fields"><file-picker name="img" type="image" value="${esc(img)}"></file-picker></div></div>${fieldHtml({ name: "pages", kind: "text", label: loc("pages"), value: pages, hint: loc("pagesHint") })}`,
  read: (/** @type {ValueOf} */ valueOf) => ({ img: words(valueOf("img")), pages: words(valueOf("pages")) }),
});

/** @param {Pick<Riser, "roll" | "unit" | "after">} riser */
function whenOf({ roll, unit, after }) {
  if (roll && roll !== "0") return loc(after ? "later" : "inTime", { time: timeText(roll, unit) });
  return after ? loc("withAbove") : loc("atOnce");
}

/**
 * A riser's line: when it stirs, then the word about it.
 * @param {Riser} riser
 */
export const riserLine = ({ roll, unit, after, note }) => [whenOf({ roll, unit, after }), note].filter(Boolean).join("; ");

/**
 * Change a window's picture and the pages under it.
 * @param {UnrestPlace} place
 * @param {string} key
 */
export async function editArt(place, key) {
  const { pictures, cites } = storedUnrest(place);
  const said = await askArt({ img: pictures[/** @type {"meeting"} */ (key)], pages: key in cites ? cites[/** @type {"meeting"} */ (key)] : "" });
  if (said) await writeUnrest(place, { pictures: { [key]: said.img }, ...(key in cites ? { cites: { [key]: said.pages } } : {}) });
}

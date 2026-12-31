// @ts-check
/**
 * The one way to write to a market. Every change is an act in one table
 * (`defineActs`), asked for by name: `perform` from any seat, `performHere`
 * from a caller already on the writer's seat.
 *
 * A market's lists are replaced whole on every write, so two seats that each
 * compute the new list from their own copy lose the earlier write. While a GM
 * is connected every act therefore runs on that GM's client, and there one
 * market's acts run one at a time (`inTurn`), each reading the
 * market only once the one before it has landed. An act never waits on another
 * act from inside its own turn.
 *
 * Before the first coin or good moves, a row under the press's key goes into
 * the market's ledger (`BEGUN`), and the market's own write takes it out again.
 * One found later is a press its computer never finished: it is not done again.
 */
import { MODULE_ID } from "./constants.mjs";
import { keyedLanes } from "./lanes.mjs";
import { ledgerRows } from "./ledger.mjs";
import { byHandAt, MARKET_LEDGER, pressKeyAt, pressTurn, unlessPassed } from "./market-queue.mjs";
import { postToJudges } from "./roll-audience.mjs";
import { executeAsGM, gmReachable, judgeDeclares, registerHandler, senderOwns, writerElsewhere } from "./sockets.mjs";
import { isNotInHand } from "./tables.mjs";
import { actorAt, makeLoc } from "./util.mjs";

/**
 * @typedef {{time: number, type: string, note: string, id?: string, ref?: string, actorUuid?: string, gp?: number}} LogRow
 * @typedef {{uuid: string, name: string, isOwner: boolean, system: {market: {marketLog: LogRow[]} | null}, update: (changes: object) => Promise<unknown>}} MarketPlace
 * @typedef {{error: string, [detail: string]: unknown} | {ok: true, [detail: string]: unknown}} Answer
 * @typedef {{requestUserId?: string | null, resolutionId?: string, passes?: boolean}} Request `resolutionId` is the press's own key: an act done under it is not done again; `passes` is a right click, which goes past a rule where it is the Judge's (`unlessPassed`)
 * @typedef {{name: string, isOwner: boolean}} Written a document an act writes
 */

/**
 * What an act's `run` works with. All that can refuse comes before the first `step`.
 * @typedef {object} Turn
 * @property {MarketPlace} location
 * @property {Request & Record<string, unknown>} request what the press sent, a player's own words
 * @property {Record<string, unknown>} given what a caller on the writer's seat passed beside it; empty for a relayed press, so a player's payload never fills it
 * @property {boolean} judge whether no player asked: the Judge's own press, or a sweep
 * @property {<R>(slot: string, roll: () => Promise<R>) => Promise<R>} dice throw once: a refused press leaves the result for the next press of this act that names the same slot
 * @property {(changes: Record<string, unknown>) => void} keep changes the next `save` takes with it, saved alone where the act is refused
 * @property {<R>(part: string, write: () => Promise<R>, detail?: string) => Promise<R>} step write one of the act's `steps`; null says nothing was due, and false, `{ok: false}` and `{error}` that nothing was written; `detail` tells the Judge what it was, should the act stop
 * @property {(changes: Record<string, unknown>, rows?: Omit<LogRow, "time" | "ref">[]) => Promise<unknown>} save the market's own write, the step "market", with its ledger rows under the press's key; an act that moves coin saves a row
 */

/** @typedef {{act(turn: Turn): Promise<Answer>}} Run a method, so a run may state its own request and its market's own fields */

/**
 * @typedef {object} Act
 * @property {import("./rules/rule-set.mjs").RuleSet} [rules] the rules set it reads, loaded before its turn
 * @property {(location: MarketPlace, request: never) => Promise<(Written | null)[]>} [writes] the documents it writes besides the market, which a seat with no GM must own to run it; `run` refuses a missing one
 * @property {(location: MarketPlace, request: never) => Promise<(Written | null)[]>} [yours] the documents its asker must own, where they are not those it writes; the market is one only where it is named
 * @property {string[]} [creates] the kinds of world document it creates
 * @property {string[]} [steps] its parts in order, each named in the language file under the `part` of `LANG_PREFIX`; "market" is the last where it is not named; one with nothing due this time is still stepped through, writing nothing
 * @property {(location: MarketPlace, request: never) => Answer | null} [refuses] the rule against it, or null: pure, so a control greys by the same answer (`refusalOf`)
 * @property {boolean} [unasked] a window's draw asks for it and no user does: it runs for nobody, and a seat that can neither run it nor ask is told nothing
 * @property {string[]} [thrown] the fields of its request that hold dice the asking seat threw: a second press that differs in these alone is the same press
 * @property {Run["act"]} run
 */

/** @typedef {Act & {command: (location: MarketPlace, request: object, given: object) => Promise<Answer>}} TableAct */

const HANDLER = "marketsAct";
const LANG_PREFIX = "ACKS-LIB.marketActs";
const loc = makeLoc(LANG_PREFIX);
/** How long a relayed press waits for the writer's answer: its key is kept, so an answer that comes later costs nothing. */
const ANSWER_MS = 60_000;
/** The refusals of a press that ran, whose key is spent. */
const SPENT = new Set(["cutShort", "duplicate", "halfDone", "receiptFailed", "writeFailed"]);

/** Each market's acts, keyed by the location's uuid. One act never waits on another at the same market from inside its own turn: the inner one would wait on the outer. */
const inTurn = keyedLanes();
/** @type {Map<string, TableAct>} the table */
const acts = new Map();
/** @type {Map<string, Promise<Answer | undefined>>} this seat's presses still running, so a double press is one */
const running = new Map();
/** @type {Map<string, string[]>} the keys of this seat's presses that got no answer, by what was asked */
const unanswered = new Map();
/** @type {Map<string, Answer>} what a repeat is told of a press that wrote something here, by its key */
const ended = new Map();
/** @type {Map<string, unknown>} dice thrown for acts not yet done, by act, market and slot */
const thrown = new Map();
/** @type {Set<string>} the players a cut-short press was for, by market, until their next press there is told of it */
const untold = new Set();
/** How many finished presses this seat remembers. */
const ENDED_KEPT = 200;
/** The ledger row of a press under way, and what it becomes once the Judges are told it stopped. */
export const BEGUN = "begun";
const CUT_SHORT = "cutShort";

/**
 * @param {string} error
 * @param {Record<string, unknown>} [data]
 * @returns {{error: string, [detail: string]: unknown}}
 */
export const err = (error, data = {}) => ({ error, ...data });

/**
 * The update that adds rows to the market's ledger. A row with no key of its own takes that of the press whose turn it is.
 * @param {MarketPlace} location
 * @param {LogRow[]} rows
 * @returns {Record<string, unknown>}
 */
export function logged(location, rows) {
  const key = pressKeyAt(location.uuid);
  const said = byHandAt(location.uuid) ? markedByHand(location, key, rows) : rows;
  return said.length ? { "system.market.marketLog": [...rowsBut(location, key), ...said.map((row) => (row.ref ? row : { ...row, ref: key }))] } : {};
}

/**
 * The rows of a press that went past a rule, each saying so. A press that writes none gets one, once.
 * @param {MarketPlace} location
 * @param {string} key
 * @param {LogRow[]} rows
 * @returns {LogRow[]}
 */
function markedByHand(location, key, rows) {
  const note = loc("byHand");
  if (rows.length) return rows.map((row) => ({ ...row, note: [row.note, note].filter(Boolean).join(" · ") }));
  return rowsBut(location, key).some((row) => row.ref === key) ? [] : [{ time: Math.floor(game.time.worldTime), type: "byHand", note }];
}

/**
 * Write a market's lists from a part of an act that has no `save` of its own, as those of the due-work sweep are. It is
 * no step: one that fails with nothing moved is told to nobody. Outside an act's turn it writes nothing and throws.
 * @param {{uuid: string}} place
 * @param {Record<string, unknown>} changes
 * @param {LogRow[]} [rows]
 * @returns {Promise<unknown>}
 */
export async function writeInTurn(place, changes, rows = []) {
  const location = /** @type {MarketPlace} */ (place);
  if (!pressKeyAt(location.uuid)) throw new Error(`${MODULE_ID} | a market's lists are written in an act's turn alone`);
  return location.update({ ...changes, ...logged(location, rows) });
}

/** @type {(location: MarketPlace) => LogRow[]} the rows still on the market */
const rowsOf = (location) => location.system.market?.marketLog ?? [];

/** @type {(row: LogRow, key: string) => boolean} whether a row says that the press is under way, or was cut short */
const marks = ({ type, ref }, key) => (type === BEGUN || type === CUT_SHORT) && ref === key;

/** @type {(location: MarketPlace, key: string) => LogRow[]} the rows still on the market, without what marks this press */
const rowsBut = (location, key) => (key ? rowsOf(location).filter((row) => !marks(row, key)) : [...rowsOf(location)]);

/**
 * Put acts in the table. A name is given once.
 * @param {Record<string, Act>} table
 */
export function defineActs(table) {
  for (const [name, act] of Object.entries(table)) {
    if (acts.has(name)) throw new Error(`${MODULE_ID} | the market act "${name}" is defined twice`);
    /** @type {TableAct["command"]} */
    const turn = (location, request, given) => inTurn(location.uuid, () => takeTurn(name, act, location, request, /** @type {never} */ (given)));
    const command = act.rules ? /** @type {TableAct["command"]} */ (act.rules.command(turn, { refuse: () => err("tablesUnloaded") })) : turn;
    acts.set(name, { ...act, command });
  }
}

/**
 * The documents that are there, of those an act names.
 * @param {Promise<(Written | null)[]> | undefined} named
 * @returns {Promise<Written[]>}
 */
const present = async (named) => ((await named) ?? []).filter((doc) => doc !== null);

/**
 * The rule against an act as it stands, or null: what greys its control, and what the writer refuses a press with.
 * @param {string} name
 * @param {unknown} place
 * @param {object} [request]
 * @returns {Answer | null}
 */
export const refusalOf = (name, place, request = {}) => acts.get(name)?.refuses?.(/** @type {MarketPlace} */ (place), /** @type {never} */ (request)) ?? null;

/**
 * Whether this seat writes the act itself: the GM the writes go to does, and
 * with none connected a seat that owns all the act writes and may create what it creates.
 * @param {string} name
 * @param {MarketPlace} location
 * @param {object} request
 * @returns {Promise<boolean>}
 */
async function writesHere(name, location, request) {
  if (writerElsewhere()) return false;
  if (game.user.isGM) return true;
  const act = acts.get(name);
  if (!act || !location.isOwner) return false;
  const mayCreate = (/** @type {string} */ kind) => getDocumentClass(/** @type {"Actor"} */ (kind)).canUserCreate(/** @type {never} */ (game.user));
  return (act.creates ?? []).every(mayCreate) && (await present(act.writes?.(location, /** @type {never} */ (request)))).every((doc) => doc.isOwner);
}

/**
 * Ask for an act from any seat. Two presses alike at once are one. Undefined
 * where no GM can be asked, which the seat has been told. A press whose answer
 * is lost is told `answerLost`, and the next press here that asks the same goes
 * under its key: `wentThrough` where the lost one was done after all. A click and a right click ask the same.
 * @param {string} name
 * @param {unknown} place
 * @param {object} [request]
 * @returns {Promise<Answer | undefined>}
 */
export function perform(name, place, request = {}) {
  const location = /** @type {MarketPlace} */ (place);
  const dice = Object.fromEntries((acts.get(name)?.thrown ?? []).map((field) => [field, null]));
  const press = JSON.stringify([name, location.uuid, { ...request, ...dice, passes: null, resolutionId: "" }]);
  const same = running.get(press);
  if (same) return same;
  const answer = ask(press, name, location, request).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the market act ${name} failed`, error);
    return err("writeFailed");
  }).finally(() => running.delete(press));
  running.set(press, answer);
  return answer;
}

/**
 * @param {string} slot what is asked, whatever the key
 * @param {string} name
 * @param {MarketPlace} location
 * @param {Request} request
 * @returns {Promise<Answer | undefined>}
 */
async function ask(slot, name, location, request) {
  const [lost, ...others] = unanswered.get(slot) ?? [];
  if (others.length) unanswered.set(slot, others);
  else unanswered.delete(slot);
  const resolutionId = lost ?? request.resolutionId ?? foundry.utils.randomID();
  const keyed = { ...request, resolutionId };
  const keep = () => unanswered.set(slot, [...unanswered.get(slot) ?? [], resolutionId]);
  const here = await writesHere(name, location, keyed).catch((/** @type {unknown} */ error) => {
    if (lost) keep();
    throw error;
  });
  if (!here && !(acts.get(name)?.unasked ? game.users.activeGM && game.user.hasPermission("QUERY_USER") : gmReachable())) {
    if (lost) keep();
    return undefined;
  }
  const answer = here ? await performHere(name, location, { ...keyed, requestUserId: game.user.isGM ? null : game.user.id }) : await relay(name, location, keyed);
  if (!answer) {
    keep();
    return err("answerLost");
  }
  if (!lost || !("error" in answer)) return answer;
  // Refused, the lost press may still be under way: its key stands for the next one alike.
  if (!SPENT.has(String(answer.error))) keep();
  return answer.error === "duplicate" ? err("wentThrough") : answer;
}

/**
 * The answer of the GM's client, undefined where it gave none.
 * @param {string} act
 * @param {MarketPlace} location
 * @param {Request} request
 * @returns {Promise<Answer | undefined>}
 */
async function relay(act, location, request) {
  try {
    return /** @type {Answer | undefined} */ (await executeAsGM(HANDLER, { act, locationUuid: location.uuid, request }, { timeout: ANSWER_MS }));
  } catch (error) {
    console.error(`${MODULE_ID} | the market act ${act} got no answer`, error);
    return undefined;
  }
}

registerHandler(HANDLER, async (/** @type {{act: string, locationUuid: string, request?: object, requestUserId?: string | null}} */ { act, locationUuid, request, requestUserId = null }) =>
  performHere(act, await actorAt(locationUuid), { ...request, requestUserId }));

/**
 * Run an act on this seat, which is the writer's, for the user the request names.
 * @param {string} name
 * @param {unknown} place
 * @param {Request & Record<string, unknown>} [request]
 * @param {Record<string, unknown>} [given] what only this seat may say
 * @returns {Promise<Answer>}
 */
export async function performHere(name, place, request = {}, given = {}) {
  const location = /** @type {MarketPlace | null} */ (place);
  const act = acts.get(name);
  const { resolutionId: key = "" } = request;
  const keyed = { ...request, resolutionId: key === "" ? foundry.utils.randomID() : key, ...(act?.unasked ? { requestUserId: null } : {}) };
  if (!act || !location?.system.market) return err("noMarket");
  const answer = await act.command(location, keyed, given);
  // A key made here is known to no seat, so nothing can repeat it.
  if (key === "") ended.delete(keyed.resolutionId);
  return answer;
}

/**
 * Run an act at another market from inside an act's turn, which never waits on it: two markets writing to each other
 * would wait on each other for good. One that does not write is told to the Judges, once.
 * @param {string} name
 * @param {unknown} place
 * @param {Record<string, unknown>} given
 * @param {string} what what is not done if it fails, in the Judge's words
 */
export function performAside(name, place, given, what) {
  performHere(name, place, {}, { ...given, aside: what }).catch((/** @type {unknown} */ error) => {
    console.error(`${MODULE_ID} | the market act ${name} failed`, error);
    return err("writeFailed");
  }).then((answer) => ("error" in answer && !["halfDone", "noMarket"].includes(String(answer.error)) ? tellJudges(/** @type {MarketPlace} */ (place), [loc("left", { parts: what })]) : undefined)).catch(console.error);
}

/**
 * What a run leaves behind: `begun` once a step was tried, `moved` the coin or goods said to move (`pressMoves`),
 * `done` the steps written, `idle` those with nothing due, `failed` those that threw, `kept` the changes a refusal still saves, `used` the dice it read.
 * @typedef {{begun: boolean, moved: string, done: {part: string, detail: string}[], idle: string[], failed: {part: string, detail: string}[], kept: Record<string, unknown>, used: Set<string>}} Trail
 */

/**
 * Whether a step's result says it wrote.
 * @param {unknown} result
 * @returns {boolean}
 */
const didWrite = (result) => typeof result === "undefined" || (Boolean(result) && !(result !== null && typeof result === "object" && ("error" in result || ("ok" in result && result.ok === false))));

/**
 * The hand an act's run writes with, and the trail it leaves.
 * @param {string} name
 * @param {string[]} steps the act's own
 * @param {MarketPlace} location
 * @param {Request & Record<string, unknown>} request
 * @param {Record<string, unknown>} given
 * @returns {{turn: Turn, trail: Trail, press: import("./market-queue.mjs").Press}}
 */
function handFor(name, steps, location, request, given) {
  /** @type {Trail} */
  const trail = { begun: false, moved: "", done: [], idle: [], failed: [], kept: {}, used: new Set() };
  const { resolutionId: key = "" } = request;
  /** @type {(note: string) => Promise<void>} */
  const mark = async (note) => {
    const rows = rowsOf(location);
    if (rows.some((row) => marks(row, key))) return;
    const id = `${game.user.id}|${request.requestUserId ?? ""}`;
    await location.update({ ...trail.kept, "system.market.marketLog": [...rows, { time: Math.floor(game.time.worldTime), type: BEGUN, note, ref: key, id }] });
    trail.kept = {};
  };
  /** @type {import("./market-queue.mjs").Press} */
  const press = {
    key,
    judge: judgeDeclares(request.requestUserId),
    passes: judgeDeclares(request.requestUserId) && (request.passes === true || given["passes"] === true),
    open: async (part, detail) => {
      // An act with steps marks each itself; what moves outside them is somebody else's.
      if (steps.length) return;
      const note = partText({ part, detail });
      await mark(note);
      trail.moved ||= note;
    },
  };
  /** @type {Turn["step"]} */
  const step = async (part, write, detail = "") => {
    if (part !== "market") await mark([partText({ part, detail }), ...steps.slice(steps.indexOf(part) + 1).map((next) => partText({ part: next, detail: "" }))].join("; "));
    trail.begun = true;
    try {
      const result = await write();
      if (didWrite(result)) trail.done.push({ part, detail });
      else if (Object.is(result, null)) trail.idle.push(part);
      return result;
    } catch (error) {
      trail.failed.push({ part, detail });
      throw error;
    }
  };
  /** @type {Turn["dice"]} */
  const dice = async (slot, roll) => {
    const id = JSON.stringify([name, location.uuid, slot]);
    if (!thrown.has(id)) thrown.set(id, await roll());
    trail.used.add(id);
    return /** @type {never} */ (thrown.get(id));
  };
  /** @type {Turn["keep"]} */
  const keep = (changes) => {
    Object.assign(trail.kept, changes);
  };
  /** @type {Turn["save"]} */
  const save = (changes, rows = []) =>
    step("market", async () => {
      const all = { ...trail.kept, ...changes, ...logged(location, rows.map((row) => ({ time: Math.floor(game.time.worldTime), ...row }))) };
      const saved = await location.update(all);
      trail.kept = {};
      return saved;
    });
  return { turn: { location, request, given, judge: judgeDeclares(request.requestUserId), dice, keep, step, save }, trail, press };
}

/**
 * Why a press does not run at all, or null: it was done before, its user does not own what is asked of them, or a rule refuses it and nobody passes it.
 * @param {string} name
 * @param {Act} act
 * @param {MarketPlace} location
 * @param {Request} request
 * @returns {Promise<Answer | null>}
 */
async function turnedAway(name, act, location, request) {
  const { resolutionId: key = "", requestUserId = null } = request;
  const before = ended.get(key);
  if (before) return before;
  const written = key ? ledgerRows(MARKET_LEDGER, location.uuid, /** @type {never} */ (rowsOf(location))).filter(({ ref }) => ref === key) : [];
  if (written.length) return err(written.some(({ type }) => type === CUT_SHORT || type === BEGUN) ? "cutShort" : "duplicate");
  const owned = requestUserId ? await present((act.yours ?? act.writes)?.(location, /** @type {never} */ (request))) : [];
  return senderOwns(requestUserId, .../** @type {never[]} */ (owned)) ? unlessPassed(location, refusalOf(name, location, request)) : err("notYours");
}

/**
 * Run an act; one that throws answers `writeFailed`. A rules table not in hand is left to the rules set's own refusal while nothing is begun.
 * @param {string} name
 * @param {Act} act
 * @param {{turn: Turn, trail: Trail}} hand
 * @returns {Promise<Answer>}
 */
async function runAct(name, act, { turn, trail }) {
  try {
    const refusal = await turnedAway(name, act, turn.location, turn.request);
    if (refusal) return refusal;
    return await act.run(turn);
  } catch (error) {
    if (act.rules && !trail.begun && !trail.moved && isNotInHand(error)) throw error;
    console.error(`${MODULE_ID} | the market act ${name} failed`, error);
    return err("writeFailed");
  }
}

/**
 * The parts an act did not finish: each that threw, and those after the last one written.
 * @param {Act} act
 * @param {Trail} trail
 * @returns {{part: string, detail: string}[]}
 */
function partsLeft(act, { done, idle, failed }) {
  const steps = act.steps ?? [];
  const parts = steps.includes("market") ? steps : [...steps, "market"];
  const last = Math.max(-1, ...done.map(({ part }) => parts.indexOf(part)));
  const unreached = parts.slice(last + 1).filter((part) => !idle.includes(part) && failed.every((one) => one.part !== part));
  return [...failed, ...unreached.map((part) => ({ part, detail: "" }))];
}

/** @type {(part: {part: string, detail: string}) => string} */
const partText = ({ part, detail }) => `${loc(`part.${part}`)}${detail ? ` (${detail})` : ""}`;

/**
 * An act's turn on its market: run it, and settle what it left.
 * @param {string} name
 * @param {Act} act
 * @param {MarketPlace} location
 * @param {Request} request
 * @param {Record<string, unknown>} given
 * @returns {Promise<Answer>}
 */
async function takeTurn(name, act, location, request, given) {
  await settleCutShort(location);
  if (request.requestUserId && untold.delete(`${location.uuid}|${request.requestUserId}`)) return err("cutShort");
  const hand = handFor(name, act.steps ?? [], location, request, given);
  return pressTurn(location.uuid, hand.press, async () => settled(act, location, hand, await runAct(name, act, hand)));
}

/** @type {(act: Act, trail: Trail, error: unknown) => boolean} whether a run threw where it may have written unseen: inside a step, or in an act that names none */
const doubtful = ({ steps }, { begun }, error) => error === "writeFailed" && (begun || !steps);

/** @type {(trail: Trail, left: object[], open: boolean) => boolean} whether a refused run had parts to go: by its steps, or by its mark on the ledger where a payment alone was seen */
const unfinished = ({ begun, moved }, left, open) => (begun ? left.length > 0 : moved !== "" && open);

/**
 * Settle what a run left: a clean refusal keeps its dice and its key, one that stopped part-way is told and marked on the ledger.
 * @param {Act} act
 * @param {MarketPlace} location
 * @param {{turn: Turn, trail: Trail, press: {key: string}}} hand
 * @param {Answer} answer
 * @returns {Promise<Answer>}
 */
async function settled(act, location, { turn: { given }, trail, press: { key } }, answer) {
  const refused = "error" in answer;
  const wrote = trail.done.length > 0 || trail.moved !== "";
  const mark = rowsOf(location).find((row) => row.type === BEGUN && row.ref === key);
  const open = Boolean(mark);
  if (refused && !wrote && !doubtful(act, trail, answer.error)) {
    await closed(location, trail.kept, open ? rowsBut(location, key) : null);
    return answer;
  }
  for (const id of trail.used) thrown.delete(id);
  const left = partsLeft(act, trail);
  const begun = trail.begun || trail.moved !== "";
  const stopped = trail.failed.length > 0 || (refused && unfinished(trail, left, open));
  const lines = stopped ? stopLines({ ...trail, moved: lastMoved(act, trail, mark) }, typeof given["aside"] === "string" ? [{ part: "market", detail: given["aside"] }] : left) : [];
  if (stopped) await tellJudges(location, lines);
  if (stopped) await closed(location, {}, [...rowsBut(location, key), { time: Math.floor(game.time.worldTime), type: CUT_SHORT, note: lines.join(". "), ref: key }]);
  else if (open) await closed(location, {}, rowsBut(location, key));
  const told = refused && begun ? err(stopped ? "halfDone" : "receiptFailed") : answer;
  if (key) remember(key, told);
  return told;
}

/** @type {(act: Act, trail: Trail, mark?: LogRow) => string} what moved last: an act that names no steps has saved the payments before the one its mark names */
const lastMoved = ({ steps }, { moved }, mark) => (steps?.length ? moved : mark?.note ?? moved);

/** @type {(key: string, told: Answer) => void} keep what a repeat of a finished press is told, the oldest gone first */
function remember(key, told) {
  ended.set(key, "error" in told && told.error !== "receiptFailed" ? told : err("duplicate"));
  if (ended.size > ENDED_KEPT) ended.delete(ended.keys().next().value ?? "");
}

/**
 * A turn's last write, where it has one. One that fails leaves the ledger's mark for the next turn to find.
 * @param {MarketPlace} location
 * @param {Record<string, unknown>} kept
 * @param {LogRow[] | null} rows the rows to leave on the market, null for those there
 */
async function closed(location, kept, rows) {
  const changes = { ...kept, ...(rows ? { "system.market.marketLog": rows } : {}) };
  if (!Object.keys(changes).length) return;
  try {
    await location.update(changes);
  } catch (error) {
    console.error(`${MODULE_ID} | what a market act left could not be saved`, error);
  }
}

/** @type {(id?: string) => [writer: string, asker: string]} the users a mark names: whose computer writes, and the player who asked */
const usersOf = (id = "") => {
  const [writer = "", asker = ""] = id.split("|", 2);
  return [writer, asker];
};

/** @type {(row: LogRow) => boolean} whether a press its computer never finished left the row: not one under way on another computer that is still connected */
const leftOpen = ({ type, id }) => {
  const [writer] = usersOf(id);
  return type === BEGUN && (writer === game.user.id || !game.users.get(writer)?.active);
};

/**
 * Tell the Judges of each press at a market whose computer never finished it, once. Runs inside the market's queue, where no press of this seat's is under way.
 * @param {MarketPlace} location
 */
async function settleCutShort(location) {
  const found = rowsOf(location).filter(leftOpen);
  if (!found.length) return;
  for (const { id } of found) untold.add(`${location.uuid}|${usersOf(id)[1]}`);
  for (const { note } of found) await tellJudges(location, [loc("begun", { parts: note }), loc("cutShort")]);
  await closed(location, {}, rowsOf(location).map((row) => (leftOpen(row) ? { ...row, id: "", type: CUT_SHORT } : row)));
}

/**
 * How far an act got that stopped part-way.
 * @param {Trail} trail
 * @param {{part: string, detail: string}[]} left
 * @returns {string[]}
 */
const stopLines = ({ done, moved }, left) => [
  ...(done.length ? [loc("done", { parts: done.map(partText).join("; ") })] : []),
  ...(!done.length && moved ? [loc("begun", { parts: moved })] : []),
  loc("left", { parts: left.map(partText).join("; ") }),
];

/**
 * Tell the Judges alone of a press that stopped part-way.
 * @param {MarketPlace} location
 * @param {string[]} lines
 */
async function tellJudges(location, lines) {
  const esc = foundry.utils.escapeHTML;
  const head = `<strong>${loc("stopped", { market: `@UUID[${location.uuid}]{${esc(location.name)}}` })}</strong>`;
  try {
    await postToJudges({ content: [head, ...lines.map((line) => esc(line))].join("<br>"), blind: !game.user.isGM, speaker: { alias: location.name } });
  } catch (error) {
    console.error(`${MODULE_ID} | the Judge's note on a market act could not be posted`, error);
  }
}

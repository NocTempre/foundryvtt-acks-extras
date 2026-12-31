// @ts-check
/**
 * The answer to an offer of service, written in one turn of the market, and the
 * hires that wait for a Judge: accepted where no seat could create the actor, held
 * on the place (`pendingHires`), and made when a Judge's seat sweeps them.
 */
import { MODULE_ID, HOOKS } from "../constants.mjs";
import { defineActs, performHere } from "../../lib/market-acts.mjs";
import { noticeCard } from "../../lib/roll-card.mjs";
import { postToJudges } from "../../lib/roll-audience.mjs";
import { senderOwns, writerElsewhere } from "../../lib/sockets.mjs";
import { actorAt } from "../../lib/util.mjs";
import { henchmenSets } from "../rules.mjs";
import { isHired } from "../rules/bulk-offer.mjs";
import { now } from "../time.mjs";
import { answered, HIRE_STEPS, hireInTurn, hireSpecialInTurn, mayCreate, rowHeld, specialTarget, tellLimit } from "./hire.mjs";
import { pressInTurn, queuedRows, reasonText } from "./hire-group.mjs";
import { limitHeld } from "./hire-limits.mjs";
import { inHiringWords } from "./hiring-press.mjs";
import { listOf, marketChanges, queued, queueSettled, reserved, rowChanged, slandered, tookAnswer } from "./market-lists.mjs";
import { afterAnswers, answerRows, slanderEntry } from "./offer-rows.mjs";

/**
 * @typedef {import("../../lib/market-acts.mjs").Turn} Turn
 * @typedef {import("./market-lists.mjs").Row} Row
 * @typedef {import("./hire.mjs").Hired & {queued?: boolean}} Outcome what an answer came to
 * @typedef {{outcome: string | null, natural?: number, total?: number}} Thrown
 * @typedef {{employerUuid: string, candidateId?: string | null, specialHireId?: string | null, result: Thrown, signingGp?: number, answers?: (Thrown | string | null)[] | null}} Offer the roll an answer reads: `answers` one a head for a bulk row, `signingGp` a head's bonus
 * @typedef {{id: string, employerUuid: string, candidateId: string, specialHireId: string, signingGp: number, userId: string, result: Thrown, press: {target?: object} | null}} Pending
 */

/** @type {(turn: Turn) => Offer} */
const offerOf = (turn) => /** @type {Offer} */ (/** @type {unknown} */ (turn.request));
/** @type {(uuid: string) => Promise<Actor | null>} */
const employerAt = async (uuid) => /** @type {Actor | null} */ (await actorAt(uuid));
const recruit = /** @type {import("../../lib/rules/rule-set.mjs").RuleSet} */ (henchmenSets["recruit"]);
/** The answers one hireling refuses with. */
const REFUSED = new Set(["tryAgain", "refuse", "refuseSlander"]);

/**
 * Hire everybody an offer won, and queue those whose actor this seat may not or could not create. The henchman limit was asked before.
 * @param {Turn} turn
 * @param {Actor} employer
 * @param {import("./offer-rows.mjs").Won[]} hires
 * @param {Row[]} rows the market's rows as the answers leave them
 * @param {Record<string, unknown>} changes what else the answers change
 * @returns {Promise<Outcome>}
 */
async function hireOrQueue(turn, employer, hires, rows, changes) {
  const { signingGp, result } = offerOf(turn);
  const bonus = (/** @type {number} */ quantity) => (Number(signingGp) || 0) * quantity;
  let waiting = hires;
  let unsaved = changes;
  if (mayCreate()) {
    if (Object.keys(changes).length) await turn.save(changes);
    unsaved = {};
    waiting = [];
    for (const won of hires) {
      const { id, elan, quantity } = won;
      const { error } = await hireInTurn(turn, id, employer, { elan, signingBonusGp: bonus(quantity), origin: "market", judge: turn.judge, skipLimit: true });
      if (error === "actor-create-denied") waiting.push(won);
      else if (error) return { error };
    }
    if (!waiting.length) return {};
  }
  const market = unsaved === changes ? rows : listOf(turn.location, "candidates");
  const { changes: queue, row } = queued(turn.location, employer, waiting.map(({ id, elan, quantity }) => ({
    id: foundry.utils.randomID(),
    candidateId: id,
    specialHireId: "",
    employerUuid: employer.uuid,
    signingGp: bonus(quantity),
    time: now(),
    result: { outcome: elan ? "acceptElan" : "accept", natural: result.natural ?? 0, total: result.total ?? 0 },
  })));
  await turn.save({ ...unsaved, ...marketChanges({ candidates: reserved(market, waiting.map(({ id }) => id)) }), ...queue }, [row]);
  void ChatMessage.create({
    content: noticeCard("reserved", `<p>${game.i18n.format("ACKS-HENCHMEN.hire.queuedChat", { employer: employer.name })}</p>`),
    speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (employer) }),
  });
  return { queued: true };
}

/**
 * An offer to some heads of a bulk row: the row splits by their answers, and those who accepted are hired together, those with élan apart.
 * @param {Turn} turn
 * @param {Actor} employer
 * @param {string} id
 * @param {(string | null)[]} answers
 * @returns {Promise<Outcome>}
 */
async function answerBulk(turn, employer, id, answers) {
  const { location, request } = turn;
  const read = answerRows(listOf(location, "candidates"), employer, new Map([[id, answers]]), request.resolutionId);
  const changes = { ...marketChanges({ candidates: read.rows }), ...slandered(location, read.lines) };
  /** @type {Outcome} */
  let outcome = {};
  if (read.hires.length) outcome = await hireOrQueue(turn, employer, read.hires, read.rows, changes);
  else await turn.save(changes);
  afterAnswers(location, employer, read);
  return outcome;
}

/**
 * One hireling's refusal: counted on their row, and spoken against the employer where they slander.
 * @param {Turn} turn
 * @param {Actor} employer
 * @param {{list: string, entry: Row}} asked
 * @param {string} outcome
 */
async function answerRefused(turn, employer, { list, entry }, outcome) {
  const { location, request } = turn;
  const spoken = outcome === "refuseSlander";
  const lines = spoken ? [slanderEntry(employer, entry)] : [];
  await turn.save({
    ...rowChanged(location, list, entry.id, (row) => ({
      refusals: [.../** @type {object[] | undefined} */ (row["refusals"]) ?? [], { employerUuid: employer.uuid, time: now(), result: outcome }],
      lastResolutionId: request.resolutionId ?? "",
      ...(spoken && list === "candidates" ? { status: "slandered" } : {}),
    })),
    ...slandered(location, lines),
  });
  afterAnswers(location, employer, { lines, tally: { [outcome]: 1 } });
}

/**
 * What an offer answers, read before anything is written: one outcome a head for a bulk row, else none, and what it won.
 * @param {Offer} offer
 * @param {Row} entry
 * @returns {{heads: (string | null)[] | null, won: number}} `won` counts the actors a yes makes: one, and one more where some heads of a row say it with élan
 */
function readOffer({ answers, candidateId, result }, entry) {
  const bulk = Boolean(candidateId) && Number(entry["quantity"]) > 1 && Array.isArray(answers) && answers.length > 0;
  const heads = bulk ? answers.map((one) => (one !== null && typeof one === "object" ? one.outcome : one)) : null;
  return { heads, won: heads ? new Set(heads.filter(isHired)).size : Number(isHired(result.outcome)) };
}

/** @type {(offer: Offer, entry: Row) => boolean} Whether a yes here takes a henchman's slot; a special hire asks after its own limit, by the actor it stands for. */
const takesSlot = ({ candidateId }, entry) => Boolean(candidateId) && !["mercenary", "specialist"].includes(String(entry["kind"]));

/**
 * Write what an offer's answer comes to.
 * @param {Turn} turn
 * @param {Actor} employer
 * @param {{list: string, entry: Row}} asked
 * @param {ReturnType<typeof readOffer>} read
 * @returns {Promise<Outcome>}
 */
async function settleOffer(turn, employer, asked, { heads, won }) {
  const { result, specialHireId, signingGp = 0 } = offerOf(turn);
  const { list, entry } = asked;
  const elan = result.outcome === "acceptElan";
  if (heads) return answerBulk(turn, employer, entry.id, heads);
  if (won && specialHireId) return hireSpecialInTurn(turn, specialHireId, employer, { elan, signingBonusGp: signingGp, origin: "market", judge: turn.judge });
  if (won) return hireOrQueue(turn, employer, [{ id: entry.id, elan, quantity: 1 }], listOf(turn.location, list), {});
  if (result.outcome && REFUSED.has(result.outcome)) await answerRefused(turn, employer, asked, result.outcome);
  return {};
}

/**
 * The offer's own work: every refusal first, then what the answer comes to.
 * @param {Turn} turn
 * @returns {Promise<Outcome>}
 */
async function answerOffer(turn) {
  const { location } = turn;
  const offer = offerOf(turn);
  const { result, candidateId = null, specialHireId = null, answers = null } = offer;
  const employer = await employerAt(offer.employerUuid);
  if (!employer) return { error: "no-employer" };
  if (tookAnswer(location, turn.request.resolutionId)) return { error: "duplicate" };
  const list = candidateId ? "candidates" : "specialHires";
  const entry = listOf(location, list).find(({ id }) => id === (candidateId ?? specialHireId));
  const refusal = rowHeld(location, entry, employer);
  if (refusal || !entry) return refusal ?? { error: "no-candidate" };
  const read = readOffer(offer, entry);
  const { over, refusal: full } = read.won && takesSlot(offer, entry) ? limitHeld(location, employer, read.won) : { over: null, refusal: null };
  if (full) return full;

  const outcome = await settleOffer(turn, employer, { list, entry }, read);
  if (!outcome.error) Hooks.callAll(/** @type {"acksExtras.hiringOutcome"} */ (HOOKS.HIRING_OUTCOME), { location, candidateId, specialHireId, employer, result, answers });
  return over ? { over, ...outcome } : outcome;
}

/**
 * Make one queued hire. A press is settled again as the user who queued it; one naming no known user is refused,
 * since a blank requester is the Judge's seat, which no queued press speaks for.
 * @param {Turn} turn
 * @returns {Promise<import("../../lib/market-acts.mjs").Answer>}
 */
async function hireQueued(turn) {
  const entry = /** @type {Pending | undefined} */ (/** @type {unknown} */ (listOf(turn.location, "pendingHires").find(({ id }) => id === turn.request["entryId"])));
  if (!entry) return { error: "duplicate" };
  const employer = await employerAt(entry.employerUuid);
  if (!employer) return { error: "no-employer" };
  if (entry.press?.target) {
    if (!game.users.get(entry.userId)) return { error: "no-requester" };
    return senderOwns(entry.userId, employer) ? pressInTurn(turn, employer, entry.press, entry.userId, true) : { error: "not-yours" };
  }
  const opts = { elan: entry.result.outcome === "acceptElan", signingBonusGp: entry.signingGp, origin: "market", fromQueue: true };
  return answered(await (entry.specialHireId ? hireSpecialInTurn(turn, entry.specialHireId, employer, opts) : hireInTurn(turn, entry.candidateId, employer, opts)));
}

defineActs({
  // An offer asks that its sender own the employer, whose coin and name it is made in, and not the place.
  "hiring.answer": {
    rules: recruit,
    steps: [...HIRE_STEPS],
    writes: async (location, /** @type {Offer} */ { employerUuid, specialHireId, result }) => [await employerAt(employerUuid), ...(specialHireId && isHired(result.outcome) ? await specialTarget(location, specialHireId) : [])],
    yours: async (_location, /** @type {Offer} */ { employerUuid }) => [await employerAt(employerUuid)],
    run: async (turn) => answered(await answerOffer(turn)),
  },
  // Made on a Judge's seat under the entry's own id, so a second sweep makes nobody twice.
  "hiring.queued": { rules: recruit, steps: [...HIRE_STEPS], run: async (turn) => (turn.judge ? hireQueued(turn) : { error: "not-yours" }) },
  "hiring.unqueue": {
    run: async ({ location, request, judge, save }) => {
      if (!judge) return { error: "not-yours" };
      await save(queueSettled(location, /** @type {string[]} */ (request["settled"]), /** @type {string[]} */ (request["released"])));
      return { ok: true };
    },
  },
});

/** The answers after which a queued press is tried again on the next sweep: nothing was written, and what stopped it can change. */
const PRESS_WAITS = new Set(["no-lib-groups", "tables-unloaded"]);
/** The answers that end a queued single hire; any other leaves it queued. */
const HIRE_ENDS = new Set(["no-employer", "not-available", "slandered", "duplicate", "cutShort", "halfDone", "receiptFailed"]);

/** @type {(location: unknown) => Promise<void>} */
async function sweep(location) {
  /** @type {string[]} */
  const settled = [];
  /** @type {string[]} */
  const released = [];
  for (const entry of /** @type {Pending[]} */ (/** @type {unknown} */ (listOf(location, "pendingHires")))) {
    const { error = "", over } = /** @type {Outcome} */ (inHiringWords(await performHere("hiring.queued", location, { entryId: entry.id, resolutionId: entry.id })));
    const employer = await employerAt(entry.employerUuid);
    if (employer) tellLimit(employer, over);
    const press = entry.press?.target ? entry.press : null;
    if (error && (press ? PRESS_WAITS.has(error) : !HIRE_ENDS.has(error))) {
      console.warn(`${MODULE_ID} | queued hire failed (${error}) — keeping in queue`, entry);
      continue;
    }
    settled.push(entry.id);
    if (error === "no-employer") released.push(entry.candidateId);
    if (!press || !error || error === "duplicate") continue;
    released.push(...queuedRows(press));
    if (employer) {
      void postToJudges({
        content: game.i18n.format("ACKS-HENCHMEN.group.queuedRefused", { employer: employer.name, reason: reasonText(error) }),
        speaker: ChatMessage.getSpeaker({ actor: /** @type {never} */ (employer) }),
      });
    }
  }
  if (settled.length) await performHere("hiring.unqueue", location, { settled, released });
}

/** @type {Map<unknown, Promise<void>>} the sweeps under way, by place: a second one started meanwhile is the same one, so a refusal is told once */
const sweeps = new Map();

/**
 * Make the hires queued on a place while no seat could create actors. Runs on the
 * Judge's seat that writes, at ready and after due processing. A single hire that
 * is refused stays queued and is tried again. A Hire as Group press that is refused
 * leaves the queue, the rows it still holds reserved go back on offer, and the
 * Judges are told in private.
 * @param {unknown} location
 * @returns {Promise<void>}
 */
export function materializePendingHires(location) {
  if (!game.user.isGM || writerElsewhere()) return Promise.resolve();
  const under = sweeps.get(location) ?? sweep(location).finally(() => sweeps.delete(location));
  sweeps.set(location, under);
  return under;
}

// @ts-check
/* global DOMParser, ChatMessage, Hooks, game */
/**
 * Core patch: a throw the system rolls high against a target is judged by its
 * natural die as well as its total (RR p. 10, "Automatic Success and Failure").
 *
 * The system's roller reads the total alone and is private to it, so the seam
 * is its card, as it is for surprise (`surprise-card.mjs`): a
 * `preCreateChatMessage` hook, standing from the throw to its card, reads the die
 * off the card and corrects the verdict before the message is stored. A card that arrives before the
 * `throws` document is in hand is held and posted once it is.
 *
 * The two methods this reaches keep their one wrapper each: the saving throw
 * (`status-effects.mjs`) and the adventuring throw (`adventuring-roll.mjs`).
 */
import { autoVerdict, throwsSet } from "../throws.mjs";

/** @typedef {{title: string, proficient?: boolean | undefined}} ThrowRead `title` is the card's heading; `proficient` is `autoVerdict`'s */

/**
 * The system's throw card headed `title` with lines of the module's under its verdict, or at the foot of a card that has none.
 * @param {string} html
 * @param {string} title
 * @param {string[]} lines
 * @returns {string}
 */
export function linedCard(html, title, lines) {
  const body = cardOf(html, title);
  if (!body || lines.length === 0) return html;
  const under = body.querySelector(".roll-result");
  for (const text of lines.toReversed()) {
    const line = body.ownerDocument.createElement("div");
    line.className = "acks-extras-roll-detail";
    line.textContent = text;
    if (under) under.after(line);
    else (body.querySelector(".blindable") ?? body).append(line);
  }
  return body.innerHTML;
}

/** @typedef {ChatMessage.CreateData & {content?: string}} CardData a message's source, as it is posted */

/**
 * The system's throw card headed `title`, parsed, or null for any other card.
 * @param {string} html
 * @param {string} title
 * @returns {HTMLElement | null}
 */
function cardOf(html, title) {
  if (typeof DOMParser === "undefined" || !html.includes("roll-result")) return null;
  const { body } = new DOMParser().parseFromString(html, "text/html");
  return body.querySelector(".chat-title")?.textContent.trim() === title.trim() ? body : null;
}

/**
 * The system's throw card with its verdict corrected by the natural die, and the
 * line that says so. Null where the total's verdict stands, or `html` is not the
 * card headed `title`.
 * @param {string} html
 * @param {ThrowRead} read
 * @returns {string | null}
 */
export function settledCard(html, { title, proficient }) {
  const body = cardOf(html, title);
  const banner = body?.querySelector(".roll-result");
  const word = banner?.querySelector("b");
  const face = body?.querySelector(".dice-rolls .roll.d20")?.textContent.trim();
  if (!body || !banner || !word || !face) return null;
  const success = autoVerdict(Number(face), { proficient });
  if (success === null || success === banner.classList.contains("roll-success")) return null;
  banner.classList.toggle("roll-success", success);
  banner.classList.toggle("roll-fail", !success);
  word.textContent = game.i18n.localize(success ? "ACKS.Success" : "ACKS.Failure");
  const line = body.ownerDocument.createElement("div");
  line.className = "acks-extras-roll-detail";
  line.textContent = game.i18n.format("ACKS-LIB.throw.naturalDecided", { natural: face });
  banner.after(line);
  return body.innerHTML;
}

/**
 * How long the hook waits for a card once its throw is made, in milliseconds: a
 * card that another module withheld never comes.
 */
const CARD_WAIT = 5000;

/**
 * Run one of the system's throws for `actor` and rewrite its card, headed `title`, before it is stored.
 * `run` is called at once, so a figure held across the call is still the one
 * thrown against. The hook stands until the card comes, which may be after the
 * throw has answered: the system does not wait for its card to be stored. A card that comes before
 * `set` is in hand is withheld and posted once it is, and the answer settles with it loaded.
 * @template T
 * @param {unknown} actor the actor throwing
 * @param {{title: string, amend: (html: string) => string | null}} card `amend` answers null to leave the card as it is
 * @param {() => T | Promise<T>} run answers nothing where its window was closed
 * @param {{load: () => Promise<unknown>, inHand: () => boolean} | null} [set] the tables `amend` reads
 * @returns {Promise<T>}
 */
export async function withCard(actor, { title, amend }, run, set = null) {
  const { id } = /** @type {{id: string | null}} */ (actor);
  const loaded = set?.load();
  /**
   * @param {ChatMessage} message
   * @param {unknown} _data
   * @param {unknown} _options
   * @param {string} userId
   * @returns {boolean}
   */
  const settle = (message, _data, _options, userId) => {
    if (userId !== game.user.id || message.speaker.actor !== id || !cardOf(message.content, title)) return true;
    Hooks.off("preCreateChatMessage", settle);
    if (set && !set.inHand()) {
      const data = /** @type {CardData} */ (message.toObject());
      void loaded?.then(() => ChatMessage.create({ ...data, content: amend(data.content ?? "") ?? data.content ?? "" }));
      return false;
    }
    const content = amend(message.content);
    if (content !== null) message.updateSource({ content });
    return true;
  };
  const stop = () => {
    Hooks.off("preCreateChatMessage", settle);
  };
  Hooks.on("preCreateChatMessage", settle);
  let rolled = false;
  try {
    const answer = await run();
    rolled = Boolean(answer);
    await loaded;
    return answer;
  } finally {
    if (rolled) setTimeout(stop, CARD_WAIT);
    else stop();
  }
}

/**
 * `withCard` with the verdict judged by the natural die, so a caller that reads `autoVerdict` on the roll agrees with the card.
 * @template T
 * @param {unknown} actor the actor throwing
 * @param {ThrowRead} read
 * @param {() => T | Promise<T>} run
 * @returns {Promise<T>}
 */
export const withNaturalDie = (actor, read, run) => withCard(actor, { title: read.title, amend: (html) => settledCard(html, read) }, run, throwsSet);

// @ts-check
/**
 * The one form an instruction in a guide takes, and the reader of it: a
 * numbered step holds sentences of `FORMS` and nothing else, `**bold**` is what
 * the control shows (`A → B` is a tab in a sheet's group), `code` is typed, and a picture indented under a step is
 * what that step leaves: the card its last sentence says the chat shows, the
 * map it says is shown, else the window in front. `walkGuide` (guide.mjs) does
 * what they say, and is the one thing that takes a guide's pictures.
 */
/** @typedef {{ does: string, what: string, where: string, on: string }} Act `what` the sentence names or types, the field it is `where` one is named, and the row it is `on` */
/** @typedef {{ n: number, text: string, shots: string[], acts: Act[], unread: string[] }} Step `unread` its sentences in no form */

/** @type {Record<string, RegExp>} Each sentence a step may hold, by what it does. */
const FORMS = {
  sidebar: /^Open the \*\*(?<what>[^*]+)\*\* sidebar tab\.$/u,
  tab: /^Open the \*\*(?<what>[^*]+)\*\* tab\.$/u,
  press: /^Press \*\*(?<what>[^*]+)\*\*(?: on \*\*(?<on>[^*]+)\*\*)?\.$/u,
  pick: /^Pick \*\*(?<what>[^*]+)\*\* under \*\*(?<where>[^*]+)\*\*\.$/u,
  type: /^Type `(?<what>[^`]+)` under \*\*(?<where>[^*]+)\*\*\.$/u,
  enter: /^Type `(?<what>[^`]+)`\.$/u,
  tick: /^Tick \*\*(?<what>[^*]+)\*\*(?: on \*\*(?<on>[^*]+)\*\*)?\.$/u,
  untick: /^Untick \*\*(?<what>[^*]+)\*\*(?: on \*\*(?<on>[^*]+)\*\*)?\.$/u,
  drag: /^Drag \*\*(?<what>[^*]+)\*\*(?: from the (?<where>sidebar))? onto (?:the window|\*\*(?<on>[^*]+)\*\*)\.$/u,
  menu: /^Right-click \*\*(?<what>[^*]+)\*\*(?: in the (?<where>sidebar))?\.$/u,
  point: /^Point at \*\*(?<what>[^*]+)\*\*(?: on \*\*(?<on>[^*]+)\*\*)?\.$/u,
  see: /^You see \*\*(?<what>[^*]+)\*\*\.$/u,
  chat: /^The chat shows \*\*(?<what>[^*]+)\*\*\.$/u,
  map: /^The map shows \*\*(?<what>[^*]+)\*\*\.$/u,
};

/** @type {(heading: string) => string} The anchor GitHub and the site give a heading. */
const anchorOf = (heading) => heading.toLowerCase().replaceAll(/[^\p{L}\p{N}\s-]/gu, "").trim().replaceAll(/\s/gu, "-");

/** @param {Step} step Read its text into its acts. */
function readStep(step) {
  for (const said of step.text.split(/(?<=\.) (?=[A-Z])/u)) {
    const form = Object.entries(FORMS).find(([, re]) => re.test(said));
    const { what = "", where = "", on = "" } = form?.[1].exec(said)?.groups ?? {};
    if (form) step.acts.push({ does: form[0], what, where, on });
    else step.unread.push(said);
  }
}

/** @type {(markdown: string) => Map<string, Step[]>} A guide's numbered steps by the anchor of the heading they stand under. */
export function stepsOf(markdown) {
  /** @type {Map<string, Step[]>} */
  const out = new Map();
  let anchor = "";
  /** @type {Step | null} */
  let step = null;
  for (const line of markdown.replaceAll("\r\n", "\n").split("\n")) {
    const heading = /^#{1,6} (?<title>.+)$/u.exec(line)?.groups?.["title"];
    const opens = /^(?<n>\d+)\. (?<text>.+)$/u.exec(line)?.groups;
    const picture = /^ {3}!\[[^\]]*\]\((?<file>[^)]+)\)/u.exec(line)?.groups?.["file"];
    if (heading) anchor = anchorOf(heading);
    if (opens) {
      step = { n: Number(opens["n"]), text: opens["text"] ?? "", shots: [], acts: [], unread: [] };
      out.set(anchor, [...(out.get(anchor) ?? []), step]);
    } else if (line.trim() && !line.startsWith("   ")) step = null;
    else if (picture) step?.shots.push(picture);
    else if (step && line.trim() && !step.shots.length) step.text += ` ${line.trim()}`;
  }
  for (const each of [...out.values()].flat()) readStep(each);
  return out;
}

/** @type {(markdown: string) => string[]} The pictures a guide shows outside its steps, so that no walk takes them. */
export function picturesInProse(markdown) {
  const taken = new Set([...stepsOf(markdown).values()].flat().flatMap((step) => step.shots));
  return [...markdown.matchAll(/!\[[^\]]*\]\((?<file>[^)]+)\)/gu)].map((m) => m.groups?.["file"] ?? "").filter((file) => !taken.has(file));
}

const DO = "open|press|click|double-click|right-click|drag|drop|pick|type|tick|untick|choose|select|enter|run|set|switch|go to|give|put|add|check|start|turn|hold|use";
/** A sentence or clause that opens with an order, and an order for a named control later in one. */
const ORDER = new RegExp(`^(?:[-*] )?(?:\\*\\*[^*]+[,.]\\*\\* )?(?:then |now |first,? )?(?:${DO})(?= )(?! (?:shows|is|asks|says)\\b)|[,;] (?:then |or |and )?(?:open|press|click|right-click|drag|tick|untick|type) (?:the |a |its )?\\*\\*`, "iu");

/** @type {(markdown: string) => string[]} The sentences outside a guide's numbered steps that tell the reader to do something, so that no walk does them. */
export function ordersInProse(markdown) {
  const text = markdown.replaceAll("\r\n", "\n").replaceAll(/```[\s\S]*?```|<!--[\s\S]*?-->/gu, "");
  const blocks = text.split(/\n\s*\n|\n(?=\s*(?:[-*>]|\d+\.) )/u).map((b) => b.replaceAll(/\s*\n\s*/gu, " ").trim());
  return blocks.filter((b) => !/^(?:#|\||!\[|\*[^*\s]|\d+\. )/u.test(b)).flatMap((b) => b.split(/(?<=[.:;!?]) (?!\*\*[a-z])/u)).filter((said) => ORDER.test(said));
}

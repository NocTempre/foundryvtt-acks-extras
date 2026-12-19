// @ts-check
/**
 * The one form an instruction in a guide takes, and the reader of it: a
 * numbered step holds sentences of `FORMS` and nothing else, `**bold**` is what
 * the control shows, `code` is typed, and a picture indented under a step is
 * the window as that step leaves it. `walkGuide` (guide.mjs) does what they say.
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
  drag: /^Drag \*\*(?<what>[^*]+)\*\* from the sidebar onto (?:the window|\*\*(?<on>[^*]+)\*\*)\.$/u,
  menu: /^Right-click \*\*(?<what>[^*]+)\*\*(?: in the (?<where>sidebar))?\.$/u,
  see: /^You see \*\*(?<what>[^*]+)\*\*\.$/u,
  chat: /^The chat shows \*\*(?<what>[^*]+)\*\*\.$/u,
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

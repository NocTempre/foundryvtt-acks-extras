// @ts-check
/**
 * Experimenting with a research project (RR pp. 408-420): the method and the
 * advantages picked, what they do to the work and the throw, and what the throw
 * comes to past success or failure. Pure: every figure and sentence is a row of
 * the imported `experiments` document, handed in with the other tables.
 */

/** The advantages, in the order the page names them. */
const ADVANTAGES = Object.freeze(/** @type {const} */ (["haste", "efficiency", "insight", "lore"]));

/** The columns of a breakthrough or a mishap by their degree, mildest first. */
const DEGREE_COLUMNS = Object.freeze(/** @type {const} */ (["first", "second", "third"]));

/** The kinds of project that read another kind's mishaps: a cast ritual reads the magic item's, and learning one a spell's. */
const MISHAP_KIND = Object.freeze(/** @type {Record<string, string>} */ ({ ritual: "item", learn: "spell" }));

/**
 * @typedef {{method: string, picks: string[]}} Experiment a pick not made is ""
 * @typedef {{id: string, degree: number, name: string, advantages: number | null, mishap: string, assistant?: string, level: number | null}} Method `assistant` names the mishap those who assist share, absent where they share none
 * @typedef {{id: string, degree: number, name: string, over: number | null, level: number | null}} Degree
 * @typedef {{id: string, name: string, first?: string, second?: string, third?: string} & Record<string, string | number | null | undefined>} ResultRow
 * @typedef {{id: string, kind: string, roll: number} & Record<string, string | number | null | undefined>} Mishap a degree's sentence, and the dice it sends to another table with
 * @typedef {{id: string, roll: number, text: string}} Effect
 * @typedef {{ability: {id: string, levels: number | null, failMax: number | null}[], advantages: {id: string, value: number | null}[], methods: Method[], degrees: Degree[], results: ResultRow[], mishaps: Mishap[], mutations: Effect[], signatures: Effect[], abilities: Effect[]}} ExperimentTables
 * @typedef {{kind: string, experiment: Experiment}} Experimented
 * @typedef {(key: string, data?: Record<string, unknown>) => string} Localize
 */

/**
 * A stored experiment cleaned; picks are held at their own places, "" for one not made.
 * @param {unknown} stored
 * @returns {Experiment}
 */
export function cleanExperiment(stored) {
  const raw = /** @type {{method?: unknown, picks?: unknown}} */ (stored && typeof stored === "object" ? stored : {});
  const method = typeof raw.method === "string" ? raw.method : "";
  const picks = Array.isArray(raw.picks) ? raw.picks.map((pick) => (ADVANTAGES.some((id) => id === pick) ? String(pick) : "")) : [];
  return { method, picks: method ? picks : [] };
}

/**
 * An experiment with a change laid on it, where a pick is named by its place.
 * @param {unknown} held
 * @param {unknown} change
 * @returns {Experiment}
 */
export function patchedExperiment(held, change) {
  const experiment = cleanExperiment(held);
  const patch = /** @type {{method?: unknown, picks?: Record<string, unknown>}} */ (change);
  /** @type {unknown[]} */
  const picks = [...experiment.picks];
  for (const [at, pick] of Object.entries(patch.picks ?? {})) picks[Number(at)] = pick;
  return cleanExperiment({ method: patch.method ?? experiment.method, picks: Array.from(picks, (pick) => pick ?? "") });
}

/**
 * The imported experiment tables, null where none are read.
 * @param {unknown} tables
 * @returns {ExperimentTables | null}
 */
function read(tables) {
  const { experiments = null } = /** @type {{experiments?: ExperimentTables}} */ (tables ?? {});
  return experiments;
}

/**
 * The method a project experiments by, null for one worked the ordinary way.
 * @param {unknown} project
 * @param {unknown} tables
 * @returns {Method | null}
 */
export function methodOf(project, tables) {
  const { experiment } = /** @type {{experiment?: Experiment}} */ (project);
  return read(tables)?.methods.find((method) => method.id === experiment?.method) ?? null;
}

/**
 * How many times an advantage is picked, among the picks the method grants.
 * @param {unknown} project
 * @param {unknown} tables
 * @param {string} id
 * @returns {number}
 */
function timesPicked(project, tables, id) {
  const method = methodOf(project, tables);
  if (!method) return 0;
  const { experiment } = /** @type {Experimented} */ (project);
  return experiment.picks.slice(0, method.advantages ?? experiment.picks.length).filter((pick) => pick === id).length;
}

/**
 * @param {unknown} tables
 * @param {string} id
 */
const worthOf = (tables, id) => read(tables)?.advantages.find((row) => row.id === id)?.value ?? null;

/**
 * What an advantage multiplies by: each time it is picked adds as much again as the first.
 * @param {unknown} project
 * @param {unknown} tables
 * @param {"haste" | "efficiency"} id
 * @returns {number}
 */
export function timesOf(project, tables, id) {
  const value = worthOf(tables, id);
  return value === null ? 1 : 1 + timesPicked(project, tables, id) * (value - 1);
}

/**
 * What insight adds to the throw.
 * @param {unknown} project
 * @param {unknown} tables
 * @returns {number}
 */
export const insightOf = (project, tables) => timesPicked(project, tables, "insight") * (worthOf(tables, "insight") ?? 0);

/**
 * Component rows at the value efficiency gives them; power and miscellaneous rows are no special component and keep theirs.
 * @template {{kind?: string, fit?: string, value?: {gp?: number | null, each?: number | null} | null}} E
 * @param {E[]} entries
 * @param {number} times
 * @returns {E[]}
 */
export function efficientEntries(entries, times) {
  if (times === 1) return entries;
  const scaled = (/** @type {number | null | undefined} */ n) => (typeof n === "number" ? n * times : n);
  return entries.map((entry) => (entry.kind === "power" || entry.fit === "miscellaneous" || !entry.value ? entry : { ...entry, value: { ...entry.value, gp: scaled(entry.value.gp), ...(entry.value.each === undefined ? {} : { each: scaled(entry.value.each) }) } }));
}

/**
 * The level an experimenter's own is read as: the Experimenting ability raises it.
 * @param {number | null} level
 * @param {boolean} gifted whether the experimenter holds the ability
 * @param {unknown} tables
 * @returns {number | null}
 */
export const experimentLevel = (level, gifted, tables) => (level === null ? null : level + (gifted ? read(tables)?.ability[0]?.levels ?? 0 : 0));

/**
 * The failing band of a throw: the researcher's own where an ability narrows it, or the one
 * the Experimenting ability leaves an experimenting throw where that is narrower. Null where neither does.
 * @param {unknown} project
 * @param {{own?: unknown, gifted: unknown, tables: unknown}} at
 * @returns {{naturalMax: number} | null}
 */
export function failingBand(project, { own, gifted, tables }) {
  const held = /** @type {{naturalMax: number} | null} */ (own ?? null);
  const top = gifted === true && methodOf(project, tables) ? read(tables)?.ability[0]?.failMax ?? null : null;
  return top === null || (held !== null && held.naturalMax <= top) ? held : { naturalMax: top };
}

/**
 * The degree of breakthrough a success comes to, null for none: the furthest its excess
 * reaches, held to the method's own degree and to those the experimenter's level opens.
 * @param {unknown} project
 * @param {unknown} tables
 * @param {{over: number, level: number | null}} got
 * @returns {Degree | null}
 */
function breakthroughOf(project, tables, { over, level }) {
  const method = methodOf(project, tables);
  if (!method) return null;
  const open = (read(tables)?.degrees ?? []).filter((row) => row.over !== null && over >= row.over && row.degree <= method.degree && (row.level === null || (level !== null && level >= row.level)));
  return open.toSorted((a, b) => b.degree - a.degree)[0] ?? null;
}

/**
 * What a breakthrough gives this kind of project: the page's words, how many, and the dice the unexpected abilities are thrown on.
 * @param {string} kind
 * @param {Degree} degree
 * @param {unknown} tables
 * @returns {{text: string, count: number, dice: string} | null}
 */
function breakthroughResult(kind, degree, tables) {
  const row = read(tables)?.results.find((result) => result.id === kind);
  const column = DEGREE_COLUMNS[degree.degree - 1];
  if (!row || !column) return null;
  return { text: row[column] ?? "", count: Number(row[`${column}Count`]) || 0, dice: String(row[`${column}Dice`] ?? "") };
}

/**
 * The mishaps a failed experiment of this kind is thrown on, in the die's order.
 * @param {string} kind
 * @param {unknown} tables
 * @returns {Mishap[]}
 */
const mishapsOf = (kind, tables) => (read(tables)?.mishaps ?? []).filter((row) => row.kind === (MISHAP_KIND[kind] ?? kind)).toSorted((a, b) => a.roll - b.roll);

/**
 * What one mishap does to the experimenter, and to an assistant, "" where the method's row names no mishap for one.
 * @param {Mishap} row
 * @param {Method} method
 * @param {unknown} tables
 * @returns {{own: string, assistant: string, shared: number | null}} `shared` the degree of the mishap the assistants share
 */
function mishapText(row, { degree, assistant = "" }, tables) {
  const named = assistant.trim().toLowerCase();
  const shared = named ? read(tables)?.methods.find(({ mishap: name }) => name.toLowerCase().startsWith(named)) : undefined;
  const textAt = (/** @type {number} */ at) => row[DEGREE_COLUMNS[at - 1] ?? "first"] ?? "";
  return { own: String(textAt(degree)), assistant: shared ? String(textAt(shared.degree)) : "", shared: shared?.degree ?? null };
}

/** The tables a mishap sends the experimenter to, by the name a card's button carries. */
export const AFTERMATHS = Object.freeze(/** @type {const} */ (["mutations", "signatures"]));

/** The end of the columns that hold the dice each of those tables is thrown on. */
const SENT_BY = Object.freeze({ mutations: "Mutation", signatures: "Signature" });

/**
 * The tables one mishap sends to, each on the dice its own degree names. Where no
 * dice were read for the whole table, both are offered on the die that covers them.
 * @param {Mishap} row
 * @param {number} degree
 * @param {number | null} shared the assistants' degree, null where none are hurt
 * @param {Mishap[]} rows
 * @returns {FollowUp[]}
 */
function followUpsOf(row, degree, shared, rows) {
  const diceAt = (/** @type {Mishap} */ held, /** @type {number} */ at, /** @type {typeof AFTERMATHS[number]} */ table) => String(held[`${DEGREE_COLUMNS[at - 1] ?? ""}${SENT_BY[table]}`] ?? "");
  const known = rows.some((held) => DEGREE_COLUMNS.some((_, i) => AFTERMATHS.some((table) => diceAt(held, i + 1, table) !== "")));
  if (!known) return AFTERMATHS.map((table) => ({ table, dice: "", shared: false }));
  return AFTERMATHS.flatMap((table) => [
    { table, dice: diceAt(row, degree, table), shared: false },
    { table, dice: shared === null ? "" : diceAt(row, shared, table), shared: true },
  ]).filter(({ dice }) => dice !== "");
}

/**
 * The rows of a table thrown on one die, and the die that covers them.
 * @param {"mutations" | "signatures" | "abilities"} id
 * @param {unknown} tables
 * @returns {{rows: Effect[], die: string}}
 */
export function effectsOf(id, tables) {
  const rows = (read(tables)?.[id] ?? []).toSorted((a, b) => a.roll - b.roll);
  return { rows, die: dieOver(rows) };
}

/**
 * The die a table's rows run over, "" for no rows.
 * @param {{roll: number}[]} rows
 */
const dieOver = (rows) => (rows.length > 0 ? `1d${rows.at(-1)?.roll}` : "");

/**
 * The row a total falls on, held to the table's ends.
 * @template {{roll: number}} R
 * @param {R[]} rows
 * @param {number} total
 * @returns {R | null}
 */
export const rowOn = (rows, total) => rows.findLast((row) => row.roll <= total) ?? rows[0] ?? null;

/**
 * The experiment's part of a project as the tab draws it.
 * @param {Experimented} project
 * @param {{tables: unknown, loc: Localize, can: boolean, level: number | null}} at `level` the experimenter's, as the ability reads it
 */
export function experimentView(project, { tables, loc, can, level }) {
  const cite = loc("cite.experiment");
  const { experiment } = project;
  const method = methodOf(project, tables);
  const words = (/** @type {string} */ id) => loc(`experiment.${id}`);
  const gains = [
    timesOf(project, tables, "haste") > 1 ? loc("experiment.gain.haste", { n: timesOf(project, tables, "haste") }) : "",
    timesOf(project, tables, "efficiency") > 1 ? loc("experiment.gain.efficiency", { n: timesOf(project, tables, "efficiency") }) : "",
    insightOf(project, tables) ? loc("experiment.gain.insight", { n: insightOf(project, tables) }) : "",
  ].filter(Boolean);
  const early = method !== null && method.level !== null && level !== null && level < method.level;
  return {
    show: can || method !== null,
    editable: can,
    label: words("label"),
    tip: loc("experiment.tip", { cite }),
    text: method?.name ?? "",
    methods: [{ value: "", label: words("none"), selected: !experiment.method }, ...(read(tables)?.methods ?? []).map(({ id, name }) => ({ value: id, label: name, selected: id === experiment.method }))],
    picks: Array.from({ length: method?.advantages ?? 0 }, (_, i) => ({
      at: i,
      label: loc("experiment.pick", { n: i + 1 }),
      text: experiment.picks[i] ? words(experiment.picks[i]) : "",
      options: [{ value: "", label: words("noPick"), selected: !experiment.picks[i] }, ...ADVANTAGES.map((id) => ({ value: id, label: words(id), selected: id === experiment.picks[i] }))],
    })),
    risk: method ? loc("experiment.risk", { mishap: method.mishap }) : "",
    gains: gains.join(" · "),
    warning: early ? { text: words("early"), tip: loc("experiment.earlyTip", { n: method.level, cite }) } : null,
  };
}

/**
 * @typedef {{total: number, roll: unknown}} Thrown
 * @typedef {{table: string, dice: string, shared: boolean}} FollowUp a table a mishap sends to and on what dice, "" for the whole table's; `shared` where it is the assistants' own
 * @typedef {{name: string, count: number, text: string, abilities: string[], assistant: string, assistants: string[], followUps: FollowUp[], dice: unknown[], degree: number}} Aftermath what the card tells; `degree` is a breakthrough's, 0 for a mishap, `count` is what a breakthrough grants, `abilities` the unexpected ones thrown for
 */

/**
 * What an experiment comes to once its throw is made: a breakthrough on a success far
 * enough past the target, a mishap on a failure. Null for a project worked the ordinary
 * way, for a plain success, and where the table it is read from is not imported.
 * @param {unknown} project
 * @param {{success: boolean, total: number | null, target: number | null}} result
 * @param {{tables: unknown, level: number | null, assistants: string[], roll: (formula: string) => Promise<Thrown>}} at `level` as the ability reads it, `assistants` the uuids of those who count
 * @returns {Promise<Aftermath | null>}
 */
export async function aftermathOf(project, { success, total, target }, { tables, level, assistants, roll }) {
  const method = methodOf(project, tables);
  if (!method || total === null || target === null) return null;
  const { kind } = /** @type {Experimented} */ (project);
  return success ? breakthrough(kind, { tables, roll, degree: breakthroughOf(project, tables, { over: total - target, level }) }) : mishap(kind, method, { tables, roll, assistants });
}

/**
 * @param {string} kind
 * @param {{tables: unknown, roll: (formula: string) => Promise<Thrown>, degree: Degree | null}} at
 * @returns {Promise<Aftermath | null>}
 */
async function breakthrough(kind, { tables, roll, degree }) {
  const got = degree ? breakthroughResult(kind, degree, tables) : null;
  if (!degree || !got) return null;
  const { rows } = effectsOf("abilities", tables);
  /** @type {unknown[]} */
  const dice = [];
  /** @type {string[]} */
  const abilities = [];
  for (let i = 0; got.dice && rows.length > 0 && i < got.count; i++) {
    const thrown = await roll(got.dice);
    dice.push(thrown.roll);
    abilities.push(`${thrown.total}: ${rowOn(rows, thrown.total)?.text ?? ""}`);
  }
  return { name: degree.name, count: got.count, text: got.text, abilities, assistant: "", assistants: [], followUps: [], dice, degree: degree.degree };
}

/**
 * @param {string} kind
 * @param {Method} method
 * @param {{tables: unknown, roll: (formula: string) => Promise<Thrown>, assistants: string[]}} at
 * @returns {Promise<Aftermath | null>}
 */
async function mishap(kind, method, { tables, roll, assistants }) {
  const rows = mishapsOf(kind, tables);
  if (rows.length === 0) return null;
  const thrown = await roll(dieOver(rows));
  const row = rowOn(rows, thrown.total);
  if (!row) return null;
  const { own, assistant, shared } = mishapText(row, method, tables);
  return { name: method.mishap, count: 0, text: `${thrown.total}: ${own}`, abilities: [], assistant, assistants: assistant ? assistants : [], followUps: followUpsOf(row, method.degree, assistant && assistants.length > 0 ? shared : null, rows), dice: [thrown.roll], degree: 0 };
}

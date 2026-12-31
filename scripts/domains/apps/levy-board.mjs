// @ts-check
/**
 * The domain sheet's Troops tab: what the domain's own
 * people can still give, who is on the way, and the troops the ruler leads. A
 * click calls up as many as the box says and tells it on a card; a right click
 * opens the figures first (`levies.mjs`).
 */
import { kindsOf, supplyOf } from "../levies-logic.mjs";
import { prevailingIn } from "../month.mjs";
import { LEVY_PREFIX, callUp, comesAs, cropOf, joinLevies, levySet, moodOf, musterTroops, release, seekMercenaries, sendHome, troopName } from "../levies.mjs";
import { FLAG_GARRISON, army, garrisonWages, isGarrison, poolsOf, summed, troopsOf } from "../levy-troops.mjs";
import { confirmDelete } from "../../lib/confirm-delete.mjs";
import { MODULE_ID } from "../../lib/constants.mjs";
import { gpText } from "../../lib/figure-text.mjs";
import { signed } from "../../lib/frame-model.mjs";
import { notifyGuidance } from "../../lib/notify.mjs";
import { HUMAN, PEOPLES, isBeastman, isDemiHuman, peopleIn, peopleOfLand } from "../../lib/peoples.mjs";
import { optTable } from "../../lib/tables.mjs";
import { askBoard, asksBoard, rollAction } from "../../lib/throw-dialog.mjs";
import { escape as esc, makeLoc, numOrNull, wholeDoc } from "../../lib/util.mjs";
import { dateLabel } from "../../lib/world-time.mjs";

/** @typedef {import("../month.mjs").DomainActor} DomainActor */
/** @typedef {import("../levies-logic.mjs").LevyKind} LevyKind */
/** @typedef {import("../../henchmen/engine/army.mjs").Group} Group */
/** @typedef {{actor: DomainActor, submit: () => Promise<unknown>}} Sheet */

const loc = makeLoc(LEVY_PREFIX);
const UNTRAINED = "conscript";

/** @typedef {{value: string, label: string, selected?: boolean}} Option */

const typeText = (/** @type {string} */ type) => game.i18n.localize(`ACKS-HENCHMEN.troop.${type}`);

/** What a troop type's select offers for a people: those it fights as. */
const typeOptions = (/** @type {string} */ chosen, people = HUMAN) => (army()?.types(people) ?? []).map((value) => ({ value, label: typeText(value), selected: value === chosen }));

/** @type {(people: string) => string} */
const peopleText = (people) => game.i18n.localize(`ACKS-LIB.people.${people}`);

/** @type {(quality: string) => string} How good a body is, a dash where it says no type. */
const qualityText = (quality) => (quality ? game.i18n.localize(`ACKS-HENCHMEN.group.kind.${quality}`) : "—");

const whereabouts = (/** @type {{home: boolean, out: boolean}} */ { home, out }) => {
  if (home) return loc("atHome");
  return out ? loc("resting") : "";
};

/**
 * What the sheet draws of the domain's troops.
 * @param {DomainActor} domain
 */
export async function levyView(domain) {
  await levySet.load();
  await army()?.ready();
  const pools = poolsOf(domain);
  const answering = kindsOf(domain.system.land.kind);
  const shown = /** @type {LevyKind[]} */ (Object.keys(pools)).filter((kind) => answering.includes(kind) || pools[kind].serving + pools[kind].coming + pools[kind].home + pools[kind].dead > 0);
  const units = troopsOf(domain, /** @type {Actor.Stored | null} */ (wholeDoc(domain.system.rulerUuid)));
  const out = units.filter(({ home }) => !home);
  const wages = summed(out.map(({ wage }) => wage));
  const garrison = garrisonWages(domain);
  const supply = supplyOf(out, /** @type {import("../levies-logic.mjs").PrintedRows | null} */ (optTable("armyTables", "supplyCost")), /** @type {{unitMen?: number, unitLarge?: number}} */ (optTable("battles", "figures") ?? {}));
  const over = shown.flatMap((kind) => {
    const { most, serving, coming, home } = pools[kind];
    return most !== null && serving + coming + home > most ? [loc("over", { kind: loc(`kind.${kind}`), n: String(serving + coming + home - most) })] : [];
  });
  return {
    over,
    pools: shown.map((kind) => ({ ...pools[kind], kind, label: loc(`kind.${kind}`), tip: loc(`tip.${kind}`), most: pools[kind].most ?? "—", ask: pools[kind].left ?? 0, name: loc("callOf", { kind: loc(`kind.${kind}`) }) })),
    coming: domain.system.levies.map((row, index) => ({ ...row, index, label: loc(`kind.${row.kind}`), typeName: typeText(row.type), peopleName: peopleText(peopleIn(row.people)), quality: qualityText(army()?.quality(row) ?? ""), when: row.dueAt === null ? loc("waiting") : dateLabel(row.dueAt) })),
    units: units.map((unit) => ({
      ...unit,
      name: unit.name === troopName(unit.type, unit.people) ? typeText(unit.type) : unit.name,
      uuid: unit.group.uuid,
      groupName: unit.group.name,
      peopleName: peopleText(unit.people),
      quality: qualityText(unit.quality),
      from: loc(`source.${unit.source}`),
      morale: signed(unit.morale),
      wage: unit.wage === null ? "—" : gpText(unit.wage),
      kept: isGarrison(domain, unit.group),
      where: whereabouts(unit),
      ours: unit.domain === domain.uuid,
      canHome: unit.source === "militia" && !unit.home,
    })),
    rows: domain.system.levies.length + units.length > 0,
    totals: units.length === 0 ? "" : loc("totals", { wages: wages === null ? "—" : gpText(wages), garrison: garrison === null ? "—" : gpText(garrison), supply: supply === null ? "—" : gpText(supply) }),
  };
}

/* ------------------------- its boards ------------------------- */

const numberRow = (/** @type {string} */ name, /** @type {number | ""} */ value) => `<div class="form-group"><label for="levy-${name}">${esc(loc(`board.${name}`))}</label><input type="number" id="levy-${name}" name="${name}" step="1" value="${value}"></div>`;
const optionsHtml = (/** @type {Option[]} */ options) => options.map(({ value, label, selected }) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`).join("");
const pickRow = (/** @type {string} */ name, /** @type {Option[]} */ options) => `<div class="form-group"><label for="levy-${name}">${esc(loc(`board.${name}`))}</label><select id="levy-${name}" name="${name}">${optionsHtml(options)}</select></div>`;
/** Whose troops: the domain's people first picked, and a word where the book finds none of them (RR 427). */
const peopleRow = (/** @type {DomainActor} */ domain, /** @type {string} */ people) => `${pickRow("people", PEOPLES.map((value) => ({ value, label: peopleText(value), selected: value === people })))}<div class="acks-callout acks-callout--warning" role="note" data-chaotic${chaoticHint(domain, people) ? "" : " hidden"}><i class="fa-solid fa-triangle-exclamation" inert></i> ${esc(loc("board.chaotic"))}</div>`;

/** @type {(domain: DomainActor, people: string) => boolean} */
function chaoticHint(domain, people) {
  const { alignment } = prevailingIn(domain);
  return isBeastman(people) && alignment !== "" && alignment !== "chaotic";
}

/** The veteran box asks of humans alone: greyed for the rest, and ticked for a dwarf or an elf, who is one (RR 430). */
function markVeteran(/** @type {HTMLInputElement | null} */ veteran, /** @type {string} */ people) {
  if (!veteran) return;
  if (veteran.disabled || people !== HUMAN) veteran.checked = isDemiHuman(people);
  veteran.disabled = people !== HUMAN;
  const why = /** @type {HTMLElement | null} */ (veteran.form?.querySelector("[data-veteran-hint]") ?? null);
  if (why) why.hidden = people === HUMAN;
}

/**
 * A board whose types follow the people picked on it, keeping the type where that people has it too.
 * @param {DomainActor} domain
 * @param {(chosen: string, people: string) => Option[]} typesFor
 */
const followPeople = (domain, typesFor) => (/** @type {Event} */ _event, /** @type {{element: HTMLElement}} */ { element }) => {
  const people = /** @type {HTMLSelectElement | null} */ (element.querySelector("[name=people]"));
  const type = /** @type {HTMLSelectElement | null} */ (element.querySelector("[name=type]"));
  const veteran = /** @type {HTMLInputElement | null} */ (element.querySelector("[name=veteran]"));
  const hintLine = /** @type {HTMLElement | null} */ (element.querySelector("[data-chaotic]"));
  if (!people || !type) return;
  const follow = () => {
    type.replaceChildren(...typesFor(type.value, people.value).map(({ value, label, selected = false }) => {
      const option = type.ownerDocument.createElement("option");
      Object.assign(option, { value, textContent: label, selected });
      return option;
    }));
    markVeteran(veteran, people.value);
    if (hintLine) hintLine.hidden = !chaoticHint(domain, people.value);
  };
  people.addEventListener("change", follow);
  markVeteran(veteran, people.value);
};

const checkRow = (/** @type {string} */ name) => `<div class="form-group"><label for="levy-${name}">${esc(loc(`board.${name}`))}</label><input type="checkbox" id="levy-${name}" name="${name}"></div>`;
const hint = (/** @type {string} */ key) => `<p class="hint">${esc(loc(`board.${key}`))}</p>`;
const count = (/** @type {string | null} */ said) => Math.max(0, Math.trunc(numOrNull(said) ?? 0));

/** @typedef {{kind: LevyKind, troops: number, type: string, people: string, shift: number}} Call */

/** @type {(domain: DomainActor, opened: Call) => Promise<Call | null>} */
const askCall = (domain, { kind, troops, type, people, shift }) => askBoard({
  title: loc("callOf", { kind: loc(`kind.${kind}`) }),
  content: `${hint("callHint")}${numberRow("troops", troops)}${peopleRow(domain, people)}${pickRow("type", typeOptions(type, people))}${numberRow("shift", shift)}`,
  render: followPeople(domain, typeOptions),
  read: (said) => ({ kind, troops: count(said("troops")), type: said("type") ?? type, people: peopleIn(said("people")), shift: numOrNull(said("shift")) ?? 0 }),
  once: { icon: "fa-solid fa-flag", label: loc("call") },
});

/** @returns {Promise<{type: string, people: string, troops: number, gp: number | null} | null>} */
const askSeek = (/** @type {DomainActor} */ domain) => {
  const people = peopleOfLand(domain.system.land);
  const found = (/** @type {string} */ chosen, /** @type {string} */ of) => typeOptions(chosen, of).flatMap((option) => {
    const crop = cropOf(domain, option.value, of);
    return crop && crop.troops > 0 ? [{ ...option, label: loc("board.crop", { type: option.label, n: String(crop.troops) }) }] : [];
  });
  const typesFor = (/** @type {string} */ chosen, /** @type {string} */ of) => {
    const counted = found(chosen, of);
    return counted.length > 0 ? counted : typeOptions(chosen, of);
  };
  const options = found("lightInfantry", people);
  return askBoard({
    title: loc("seek"),
    content: `${hint(options.length > 0 ? "seekHint" : "seekBlank")}${peopleRow(domain, people)}${pickRow("type", typesFor("lightInfantry", people))}${numberRow("troops", "")}${numberRow("gp", "")}`,
    render: followPeople(domain, typesFor),
    read: (said) => {
      const type = said("type") ?? "";
      const of = peopleIn(said("people"));
      return { type, people: of, troops: numOrNull(said("troops")) === null ? cropOf(domain, type, of)?.troops ?? 0 : count(said("troops")), gp: numOrNull(said("gp")) };
    },
    once: { icon: "fa-solid fa-magnifying-glass", label: loc("seek") },
  });
};

/** The sources a hand stands troops up from. */
const MUSTERED = /** @type {const} */ (["vassal", "follower", "mercenary"]);

/**
 * Ask what troops came and stand them up.
 * @param {DomainActor} domain
 * @param {{gp?: number | null, from?: string, people?: string}} [sent] what a vassal's monthly wages come to, which says how many they are
 */
export async function askMuster(domain, { gp = null, from = "", people = peopleOfLand(domain.system.land) } = {}) {
  await levySet.load();
  await army()?.ready();
  const opened = typeOptions("lightInfantry", people);
  const first = opened.find(({ selected }) => selected) ?? opened[0];
  const wage = first ? army()?.wage(first.value, people) ?? null : null;
  const said = await /** @type {Promise<Parameters<typeof musterTroops>[1] | null>} */ (askBoard({
    title: loc("muster"),
    content: `${hint(gp === null ? "musterHint" : "sentHint")}${pickRow("source", MUSTERED.map((value) => ({ value, label: loc(`source.${value}`) })))}<div class="form-group"><label for="levy-from">${esc(loc("board.from"))}</label><input type="text" id="levy-from" name="from" value="${esc(from)}"></div>${peopleRow(domain, people)}${pickRow("type", opened)}${numberRow("troops", gp !== null && wage ? Math.floor(gp / wage) : "")}${checkRow("veteran")}<p class="hint" data-veteran-hint hidden>${esc(loc("board.veteranHint"))}</p>${checkRow("fanatic")}`,
    render: followPeople(domain, typeOptions),
    read: (valueOf) => ({
      people: peopleIn(valueOf("people")),
      source: MUSTERED.find((each) => each === valueOf("source")) ?? "vassal", type: valueOf("type") ?? "", troops: count(valueOf("troops")),
      veteran: valueOf("veteran") === "1", fanatic: valueOf("fanatic") === "1", from: (valueOf("from") ?? "").trim(),
    }),
    once: { icon: "fa-solid fa-plus", label: loc("muster") },
  }));
  if (said) await musterTroops(domain, said);
}

/* ------------------------- its presses ------------------------- */

/** @typedef {(domain: DomainActor, how: {event: Event, target: HTMLElement}) => unknown} Press */

/**
 * A press on the tab, its tables read and what is being typed kept first.
 * @param {Press} press
 * @returns {(this: Sheet, event: Event, target: HTMLElement) => Promise<void>}
 */
const onDomain = (press) => {
  const ready = levySet.command(press);
  return async function pressed(event, target) {
    if (!this.actor.isOwner) return;
    await this.submit();
    await ready(this.actor, { event, target });
  };
};

/** A press on one body of troops. */
const onUnit = (/** @type {(group: Group, stackKey: string, domain: DomainActor) => unknown} */ press) => onDomain(async (domain, { target }) => {
  const group = /** @type {Group | null} */ (wholeDoc(target.dataset["uuid"] ?? ""));
  if (group?.isOwner) await press(group, target.dataset["stack"] ?? "", domain);
  else notifyGuidance("warn", loc("notYours"));
});

/** The tab's presses, by their `data-action`; AppV2 calls each with the sheet as `this`. */
export const LEVY_ACTIONS = {
  levyCall: rollAction(onDomain(async (domain, { event, target }) => {
    const kind = /** @type {LevyKind} */ (target.dataset["kind"]);
    const box = /** @type {HTMLInputElement | null | undefined} */ (target.closest("tr")?.querySelector("[data-levy-count]"));
    const opened = { kind, troops: count(box?.value ?? null), type: comesAs(domain, kind), people: peopleOfLand(domain.system.land), shift: moodOf(domain) };
    const said = asksBoard(event) ? await askCall(domain, opened) : opened;
    if (said) await callUp(domain, said);
  })),
  levyJoin: onDomain((domain, { target }) => joinLevies(domain, { ids: [target.dataset["id"] ?? ""] })),
  levySeek: onDomain(async (domain) => {
    const said = await askSeek(domain);
    if (said) await seekMercenaries(domain, said);
  }),
  levyMuster: onDomain((domain) => askMuster(domain)),
  levyKeep: onUnit((group, _stackKey, domain) => (isGarrison(domain, group) ? group.unsetFlag(MODULE_ID, FLAG_GARRISON) : group.setFlag(MODULE_ID, FLAG_GARRISON, domain.uuid))),
  levyHome: onUnit((group, stackKey) => sendHome(group, stackKey)),
  levyBack: onUnit((group, stackKey, domain) => {
    const { size: { current: troops } = { current: 0 }, service = /** @type {import("../../henchmen/engine/army.mjs").Service} */ ({}) } = group.system.stackOf(stackKey) ?? {};
    return callUp(domain, { kind: "militia", troops, type: service.type ?? UNTRAINED, people: peopleIn(service.people), groupUuid: group.uuid, stackKey });
  }),
  levyRelease: onUnit(async (group, stackKey) => {
    const { name = "" } = { name: group.system.stackOf(stackKey)?.template.label };
    if (await confirmDelete({ text: loc("releaseAsk", { name }) })) await release(group, stackKey);
  }),
};

/** How many to call is a hand's to type and never the domain's own figure, so its box keeps its change to itself. */
export function bindLevies(/** @type {HTMLElement} */ root) {
  for (const box of root.querySelectorAll("[data-levy-count]")) {
    box.addEventListener("change", (event) => {
      event.stopPropagation();
    });
  }
}

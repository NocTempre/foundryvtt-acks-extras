// @ts-check
/* global foundry */
/**
 * What a place stores of its fires: whether it stands, burns or is being
 * rebuilt, the throw made when a party comes back, the tables that say what
 * caused a fire and who is blamed, and the two encounter tables of its town,
 * one for while it stands and one for while it does not. Every figure is blank
 * until a Judge or an import fills it.
 */
import { int, num, str } from "../../lib/fields.mjs";

/** @typedef {{subject: string, name: string, stage: string, act: string, time: number}} FireChoice what one side did about a fire; `subject` is a party's or a character's uuid */
/** @typedef {{id: string, at: number | null, how: string, cause: string, causeRow?: number | null, whatUuid?: string, blame: string, whoUuid?: string, row?: number | null, view?: string, choices?: FireChoice[]}} FireRow one fire; `how` is what set it off, `causeRow` the row of the table of causes met, `whatUuid` a document that shows its cause, `whoUuid` the actor blamed, `row` the row of the blame table met and `view` what the town takes them for */
/** @typedef {{state: string, due: boolean, dueFor: string, until: number | null, weeks: number | null, roll: string, on: number | null, causeUuid: string, blameUuid: string, beforeUuid: string, afterUuid: string, cost?: number | null, buildingUuid?: string, img?: string, workId?: string, fires: FireRow[]}} Fire `due` is a fire thrown and not yet met, which waits for the party `dueFor` to go there, `until` is when it opens again, `weeks` how long rebuilding takes, a `roll` of `on` or more burns it, `cost` is what rebuilding takes in gold, and `workId` the construction project that rebuilds it */
/** @typedef {Actor.Stored & {system: {fire: Fire}}} FirePlace */

/** Where a place stands between two fires. */
export const FIRE = Object.freeze({ standing: "", burning: "burning", rebuilding: "rebuilding" });
/** What the town takes the one it blames for. */
export const VIEWS = Object.freeze(/** @type {const} */ (["hero", "villain", "stocks"]));
/** What set a fire off. */
export const HOW = Object.freeze({ return: "return", carouse: "carouse", hand: "hand" });

/** The fires of a place. */
export const fireField = () => {
  const { ArrayField, BooleanField, SchemaField } = foundry.data.fields;
  return new SchemaField({
    state: str(),
    due: new BooleanField({ initial: false }),
    dueFor: str(),
    until: num(),
    weeks: num({ min: 0 }),
    roll: str(),
    on: num({ integer: true }),
    causeUuid: str(),
    blameUuid: str(),
    beforeUuid: str(),
    afterUuid: str(),
    cost: num({ min: 0 }),
    buildingUuid: str(),
    img: str(),
    workId: str(),
    fires: new ArrayField(new SchemaField({
      id: str(), at: num(), how: str(), cause: str(), causeRow: num({ integer: true }), whatUuid: str(), blame: str(), whoUuid: str(), row: num({ integer: true }), view: str(),
      choices: new ArrayField(new SchemaField({ subject: str(), name: str(), stage: str(), act: str(), time: int(0) })),
    })),
  });
};

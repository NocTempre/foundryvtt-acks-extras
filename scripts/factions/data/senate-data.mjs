// @ts-check
/* global foundry */
/** The fields a senate keeps on its organisation: what it is to its realm, its leading senators, and what has been put to them. */
import { int, num, str } from "../../lib/fields.mjs";
import { BRIBE_TERMS, PETITION_KINDS, SENATE_STATES } from "../senate-logic.mjs";

const { ArrayField, BooleanField, SchemaField, StringField } = foundry.data.fields;

const SIDES = ["", "ruler", "rivals"];
/** The steps a rival's bribe comes in, none first. */
const RIVAL_BRIBES = 3;

const choice = (/** @type {readonly string[]} */ choices, initial = "") => new StringField({ required: true, blank: choices.includes(""), initial, choices: [...choices] });
const strings = () => new ArrayField(new StringField({ blank: false }));

/** What the senate is to its realm. `loyalUntil` and `againAt` are world time: until when it votes as its founder asks, and from when another may be founded. */
const senateField = () => new SchemaField({
  realmUuid: str(),
  seats: num({ integer: true, min: 1 }),
  minimumLevel: num({ integer: true, min: 0 }),
  state: choice(SENATE_STATES, "sitting"),
  party: str(),
  troops: choice(["", "some", "all"]),
  untainted: new BooleanField({ initial: true }),
  modifier: int(0),
  loyalUntil: num({ integer: true }),
  againAt: num({ integer: true }),
});

const senatorField = () => new SchemaField({
  id: str(),
  uuid: str(),
  name: str(),
  level: num({ integer: true, min: 0 }),
  votes: num({ integer: true, min: 0 }),
  party: str(),
  aims: strings(),
  bribe: choice(BRIBE_TERMS),
  rivalBribe: int(0, { min: 0, max: RIVAL_BRIBES }),
  pressed: choice(SIDES),
  escaped: choice(SIDES),
  favors: int(0, { min: 0 }),
  directed: choice(["", "for", "against"]),
  henchman: choice(["", "yes", "no"]),
  modifier: int(0),
  // Whether a seat that is not the Judge's is shown the votes and the aims.
  revealed: new BooleanField({ initial: false }),
});

const petitionField = () => new SchemaField({
  id: str(),
  kind: choice(PETITION_KINDS, "other"),
  title: str(),
  byParty: new BooleanField({ initial: false }),
  helps: strings(),
  hinders: strings(),
  minorFor: int(0, { min: 0 }),
  minorAgainst: int(0, { min: 0 }),
  modifier: int(0),
  outcome: choice(["", "passed", "failed", "undecided"]),
  at: num({ integer: true }),
  ballots: new ArrayField(new SchemaField({ id: str(), name: str(), votes: int(0, { min: 0 }), vote: choice(["for", "against", "abstain"], "abstain") })),
});

/** The three fields of a senate, for the faction's own schema. */
export const senateFields = () => ({ senate: senateField(), senators: new ArrayField(senatorField()), petitions: new ArrayField(petitionField()) });

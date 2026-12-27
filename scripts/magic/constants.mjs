import { MODULE_ID } from "../lib/constants.mjs";

export { FLAG_SPELL_EFFECT, MODULE_ID } from "../lib/constants.mjs";

/** Lang root for this feature's own keys. */
export const LANG_PREFIX = "ACKS-MAGIC";

/** The core `spell` item type this feature extends. */
export const SPELL_TYPE = "spell";
/** The Item sub-type of one priced piece a custom spell is built from (`piece-library.mjs`). */
export const SPELL_PIECE_TYPE = `${MODULE_ID}.spellPiece`;
/** Flag key under flags["acks-extras"] holding the spell primitive. */
export const FLAG_SPELL = "spell";
/**
 * Flag key under flags["acks-extras"] on a character's spell item: true where the
 * spell is kept in the spell book and stands outside the repertoire, or the keys of
 * the lists it stands outside of. Absent reads as in the repertoire, so a spell nobody
 * marked casts as it always has (`cast-capacity.mjs` `isBookOnly`). A rest and Reset slots never touch it.
 */
export const FLAG_BOOK_ONLY = "bookOnly";
/**
 * Flag key under flags["acks-extras"] on a character's spell item: the keys of the
 * class's lists it was learned or granted for, where it stands on several
 * (`cast-capacity.mjs` `listsHeldUnder`). Absent reads as every list it stands on.
 */
export const FLAG_HELD_FOR = "heldFor";
/**
 * Flag key under flags["acks-extras"] on a character's spell: `{set, last, forms}`, how a hand set it to be known, the
 * book its formula was last lost from (`spell-known.mjs`), and by list the forms known of a reversible one (`spell-forms.mjs`).
 */
export const FLAG_KNOWN = "known";
/**
 * Flag key under flags["acks-extras"] holding how a caster's magic looks (`signature.mjs`):
 * `{look, order}` on a caster, `{look}` on a spell item whose look is its own.
 */
export const FLAG_SIGNATURE = "signature";
/** Flag key under flags["acks-extras"] on a scene holding the arcane spells cast there, which Sensing Power reads (`signature.mjs`). */
export const FLAG_TRACES = "spellTraces";
/** Flag key under flags["acks-extras"] on a Sensing Power item holding the hours back typed in place of its own figure. */
export const FLAG_SENSED_HOURS = "sensedHours";
/** The chat-message flag a card with signatures to recognise carries (`signature-live.mjs`). */
export const SIGNATURE_CARD_FLAG = "signatureCard";
/** The handler on lib's sockets through which a seat has the GM's client note a cast on its scene. */
export const TRACE_HANDLER = "magicSpellTrace";
/** Flag key under flags["acks-extras"] on a spell copy holding the damage dice kept for its rows that state none, by row key (`spell-die.mjs`). */
export const FLAG_SPELL_DIE = "spellDie";
/** The chat-message flag a spell damage die offer card carries (`spell-die-prompt.mjs`). */
export const SPELL_DIE_OFFER_FLAG = "spellDieOffer";
/** The capability every spell record's roll-mod part provides, so two spell records never add (`lib/roll-mods.mjs`). */
export const SPELL_RECORD_CAP = "kw:spellrecord";
/** The chat-message flag a concentration-ended card carries (`cast-held.mjs`). */
export const CAST_HELD_END_FLAG = "castHeldEnd";
/** The handler on lib's sockets through which a seat hands the records it cannot write to the GM's client when a held cast ends. */
export const HELD_END_HANDLER = "magicHeldEnd";
/** The handler on lib's sockets through which a seat has the GM's client set or clear a combatant's declared-spell flag. */
export const DECLARE_FLAG_HANDLER = "magicDeclareFlag";
/** The handler on lib's sockets through which a seat has the GM's client strip a lost item from the declared answers it could not write. */
export const LOST_ITEM_HANDLER = "magicLostItem";
/** Flag key under flags["acks-extras"] on an actor holding its power ledger (`power-ledger.mjs`). */
export const FLAG_POWER = "power";
/** The handler on lib's sockets through which a seat has the GM's client write a power ledger it cannot. */
export const POWER_HANDLER = "magicPower";
/** Flag key under flags["acks-extras"] on a location actor holding its research record (`research-project.mjs`). */
export const FLAG_MAGIC = "magic";
/** The handler on lib's sockets through which a seat has the GM's client write a research record it cannot. */
export const PROJECT_HANDLER = "magicProject";
/** Key under flags["acks-extras"].magic on a caster holding the open blood sacrifice's shared record (`sacrifice-record.mjs`). */
export const FLAG_SACRIFICE = "sacrifice";
/** Flag key under flags["acks-extras"] on a divine caster holding their congregation and prayers (`devotion.mjs`). */
export const FLAG_FLOCK = "flock";
/** The handler on lib's sockets through which a seat has the GM's client mark a blood sacrifice's victims dead, a write a Player's seat lacks, and write the open sacrifice's shared record (a request carrying an `op`). */
export const SACRIFICE_HANDLER = "magicSacrifice";

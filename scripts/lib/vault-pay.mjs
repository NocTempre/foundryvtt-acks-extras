// @ts-check
/**
 * Coin paid into a character's vault, the vault made where there is none.
 */
import { makeLoc, ownerGrant, libStorage as storage } from "./util.mjs";
import { LOCATION_TYPE } from "./place-kind.mjs";
import { mintCoin } from "./money.mjs";

export const loc = makeLoc("ACKS-LOCATION");

/**
 * Owner entries for a vault: the character's own players, and nobody else.
 * @param {*} character
 */
function vaultOwnership(character) {
  return { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE, ...ownerGrant(character.ownership) };
}

/**
 * This character's vault, made if they do not have one yet.
 *
 * The one definition of a vault — name, art, ownership and the `vaultOf` flag
 * that binds it to its character; the storage manager's "give a character a
 * vault" builds on it too. Idempotent: a character who already has one gets
 * that one back.
 * @param {*} character
 */
export async function vaultFor(character) {
  const existing = /** @type {*} */ (storage)().findVaultOf(character.uuid);
  if (existing) return existing;
  return Actor.create({
    name: loc("vault.name", { name: character.name }),
    type: /** @type {*} */ (LOCATION_TYPE),
    img: "icons/svg/coins.svg",
    // Explicit ownership overrides the OWNER-for-everyone default for new locations.
    ownership: vaultOwnership(character),
    flags: { "acks-extras": { storage: { provider: true, vaultOf: character.uuid } } },
    system: /** @type {*} */ ({ region: loc("vault.region") }),
  });
}

/**
 * Coin from nowhere, put in a character's vault as theirs — a bequest, a
 * banker's payment. The vault is made if they keep none.
 * @param {*} character
 * @param {*} gp
 * @returns {Promise<Actor|null>} the vault, or null when none could be made
 */
export async function payIntoVault(character, gp) {
  const vault = await vaultFor(character);
  if (!vault) return null;
  await mintCoin(/** @type {*} */ (vault), gp, { ownerUuid: character.uuid, ownerName: character.name });
  return /** @type {*} */ (vault);
}

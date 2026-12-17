// @ts-check
/**
 * The training roles a monster can be taught (MM pp. 355-356), read from the
 * Judge's own Monstrous Manual into the `monsters` registry document's
 * `trainingRoles` table: one `{label}` row per role, keyed `role1`, `role2`...
 * in print order. Nothing in source names a role. Foundry-free.
 */
import { expectTables } from "./tables.mjs";

/** The registered document the roles arrive in. */
export const TRAINING_DOC = "monsters";

/** Its table of roles (MM p. 355), rows `{label}`. */
export const TRAINING_TABLE = "trainingRoles";

// Declared where it is named, so an import lists the table as outstanding. The ids are
// literals because the producers gate reads this call from source.
expectTables("monsters", ["trainingRoles"]);

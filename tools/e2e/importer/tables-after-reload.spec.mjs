// @ts-check
/**
 * A reload loads no importer, and every rules table the world holds is still one the module can read, for the Judge
 * and for a player.
 */
import { test, expect, live, rejoin, storedTables } from "../fixtures.mjs";

live(import.meta.url);

/** How long one seat may take to join again and read the list of tables. */
const JOIN_MS = 120_000;

for (const seat of /** @type {const} */ (["judge", "player"])) {
  test(`after a reload every imported table is read with no importer loaded, on the ${seat}'s seat @corpus`, { annotation: { type: "replaces", description: "a count of unread tables by hand in the console" } }, async ({ judge, player }) => {
    test.setTimeout(2 * JOIN_MS);
    const page = { judge, player }[seat];
    await rejoin(page);
    const { held, unread, asleep } = await storedTables(page);
    expect(asleep, "a join loads no importer").toBe(true);
    expect(held, "the world holds imported tables").toBeGreaterThan(0);
    expect(unread).toEqual([]);
  });
}

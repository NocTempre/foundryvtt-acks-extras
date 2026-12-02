/**
 * A Judge's unrevealed Secret block shows in the Notes of a domain, a faction
 * and a place, and a player who observes the document never reads it. The notes
 * text is the test's own. Every document is the test's and is swept at its end.
 */
import { test, expect, live, openSheet, tab, stored, shut } from "../fixtures.mjs";

live(import.meta.url);

const OBSERVER = 2;

for (const [kind, type] of [["domain", "acks-extras.domain"], ["faction", "acks-extras.faction"], ["place", "acks-extras.location"]]) {
  test(`a ${kind}'s notes show the Judge its unrevealed Secret and a player never`, { annotation: { type: "replaces", description: "T-1112" } }, async ({ judge, player, ledger }) => {
    const open = `Notes line ${Math.random().toString(36).slice(2, 8)} for everyone`;
    const hidden = `Secret line ${Math.random().toString(36).slice(2, 8)} for the Judge`;
    const notes = `<p>${open}</p><section class="secret" id="secret-${Math.random().toString(36).slice(2, 12)}"><p>${hidden}</p></section>`;
    const actor = await ledger.create("Actor", { name: `Secrets ${kind}`, type, system: { notes }, ownership: { default: OBSERVER } });
    await stored(judge, actor.uuid, "system.notes").toBe(notes);

    // The Judge reads both the open line and the Secret.
    const sheet = await openSheet(judge, actor.uuid);
    await tab(sheet, "notes");
    await expect(sheet.getByText(open)).toBeVisible();
    await expect(sheet.getByText(hidden)).toBeVisible();
    await shut(sheet);

    // An observing player reads the open line only; the stored text still holds the Secret.
    const seen = await openSheet(player, actor.uuid);
    await tab(seen, "notes");
    await expect(seen.getByText(open)).toBeVisible();
    await expect(seen.getByText(hidden)).toHaveCount(0);
    await shut(seen);
    await stored(judge, actor.uuid, "system.notes").toBe(notes);
  });
}

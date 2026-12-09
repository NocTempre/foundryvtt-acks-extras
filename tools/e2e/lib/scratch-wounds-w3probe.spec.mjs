/**
 * Throwaway probe for the wounds W3 slice: a record's reaction part narrowed
 * to the intimidation tone reaches influence's record rows on an intimidation
 * page only, and a record with a second part on the reaction roll for every
 * other tone reads apart. Deleted after it is read.
 */
import { test, expect, live } from "../fixtures.mjs";

live(import.meta.url);

test("W3 probe: reaction part narrowed to intimidation", async ({ judge, ledger }) => {
  const tag = Math.random().toString(36).slice(2, 7);
  const actor = await ledger.create("Actor", { name: `Scarred ${tag}`, type: "character" });
  const out = await judge.evaluate(async (uuid) => {
    const { getRecordReactionMods } = await import(`${location.origin}/modules/acks-extras/scripts/influence/record-effects.mjs`);
    const a = await fromUuid(uuid);
    await a.createEmbeddedDocuments("ActiveEffect", [{
      name: "probe scar",
      flags: { "acks-extras": { rollMods: { id: "probe-scar", label: "probe scar", parts: [
        { key: "intim", on: "reaction", value: 3, tones: ["intimidation"] },
        { key: "other", on: "reaction", value: -2, tones: ["diplomacy", "seduction"] },
      ] } } },
    }]);
    const read = (tone) => getRecordReactionMods(a, { tone }).map((r) => `${r.id}:${r.value}${r.tones?.length ? `[${r.tones.join("/")}]` : ""}`);
    return { intimidation: read("intimidation"), diplomacy: read("diplomacy"), seduction: read("seduction"), none: read(null) };
  }, actor.uuid);
  console.log("probe", JSON.stringify(out));
  expect(out.intimidation.join()).toMatch(/intim:3/);
  expect(out.intimidation.join()).not.toMatch(/other/);
  expect(out.diplomacy.join()).toMatch(/other:-2/);
  expect(out.diplomacy.join()).not.toMatch(/intim/);
});

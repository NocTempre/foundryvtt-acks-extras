/**
 * The fixture ledger: what a live run builds in a world, and the only list a
 * delete keys on. It is bound to an `evaluate(expression)` that runs page-side
 * code, so any page evaluator drives it.
 *
 * Every document a run creates is recorded by uuid the moment it exists:
 * `create()` records what it makes; `track()` records one made any other way,
 * including one the feature wrote itself once its id has been read back. A
 * fixture stays in the world for the next check
 * (`.claude/rules/live-testing.md`, step 4), so the ledger is first the
 * run's record of what it built: every `track` prints its uuid. A check whose
 * subject is setup tracks the kept fixture it retires and calls
 * `sweepTracked()`, which deletes exactly that list, newest first,
 * re-resolving each uuid to prove it is gone, and returns what it removed,
 * what it could not find and what refused to go; the report quotes that
 * object. The world is shared, so a delete keyed on a name, a name prefix,
 * a folder, a type or a time window takes other sessions' documents with
 * yours. A setup check that dies before its sweep has its ids in its log;
 * the next run re-tracks those ids and sweeps — it never goes looking by
 * name. A session driving a browser pane keeps the same list and runs
 * `pageSweep(entries)` there.
 *
 * A KEPT FIXTURE IS FOUND BY ITS MARKER. `fixture(marker, kind, data)`
 * returns the one document whose `flags.world.fixture` is the marker, or
 * builds one from `data` carrying it and tracks that; what it finds it does
 * not track, so a second run's ledger holds only what that run built.
 * `retire(marker, kind)` is a setup check's delete of a kept fixture: the
 * lookup's one document, tracked and swept alone. `mark(uuid, marker)` puts
 * the marker on what a setup check's feature produced. A marker is
 * `<feature>/<name>` as the recipe gives it. A session that builds its own
 * beside a peer's (step 4, a fixture you drive) passes `own: <tag>`,
 * and every marker it looks up or builds is `<feature>/<name>@<tag>`; the
 * lookup is exact, so the recipe's marker and a peer's never meet. Two
 * documents carrying one marker is a fault and the lookup throws, naming
 * both, rather than pick: a run handed either would build on a fixture the
 * next run may not be handed, and the twin is the trace of two runs that
 * both missed and both built.
 */

/**
 * Page-side expression that deletes exactly `entries` (`[{uuid, kind}]`, in
 * the order given) and returns `{removed, missing, failed}` as JSON, each
 * entry carrying its uuid, kind and name. A uuid whose container does not
 * resolve at all (unknown document type, absent pack) lands in `failed` with
 * the reason, so `missing` means precisely "resolved, and found nothing".
 * Every removal is re-resolved after the delete; a document still present is
 * `failed`, never `removed`. Exported so a session driving a browser pane can
 * sweep its own ledger with the same code the driver runs.
 */
export function pageSweep(entries) {
  return `(async () => {
    const out = { removed: [], missing: [], failed: [] };
    for (const entry of ${JSON.stringify(entries)}) {
      if (!foundry.utils.parseUuid(entry.uuid)?.collection) {
        out.failed.push({ ...entry, error: "unresolvable uuid: unknown document type or absent pack" });
        continue;
      }
      const doc = await fromUuid(entry.uuid);
      if (!doc) { out.missing.push(entry); continue; }
      const found = { ...entry, name: doc.name ?? null };
      try { await doc.delete(); }
      catch (err) { out.failed.push({ ...found, error: String(err?.message ?? err) }); continue; }
      if (await fromUuid(entry.uuid)) out.failed.push({ ...found, error: "still present after delete()" });
      else out.removed.push(found);
    }
    return JSON.stringify(out);
  })()`;
}

/**
 * The payload `create()` sends: an Actor that states `system` and no `items`
 * goes with `items: []`. The acks system's `AcksActor.create` treats a payload
 * without items as a blank new actor — it replaces `system` with `{isNew:
 * true}` and seeds a character's coins — so every figure a fixture set would
 * be dropped without a word. A payload that states no `system` keeps that path.
 *
 * A Scene goes with `active: false` unless the payload states it: in a world
 * with no active scene Foundry activates a new one that leaves it out, and
 * every seat then draws it.
 */
function createPayload(kind, data) {
  const blankActor = kind === "Actor" && data?.system != null && data.items == null;
  return { ...(kind === "Scene" ? { active: false } : {}), ...data, ...(blankActor ? { items: [] } : {}) };
}

/**
 * Page-side expression creating one document of `kind` from `data` — embedded
 * in the document at `parentUuid` when given — and returning JSON: `{doc:
 * {uuid, id, name}}`, `{doc: null}` when Foundry's create resolved to nothing,
 * or `{error}` when the type or the parent does not resolve.
 */
function pageCreate(kind, data, parentUuid = null) {
  return `(async () => {
    const kind = ${JSON.stringify(kind)}, parentUuid = ${JSON.stringify(parentUuid)};
    const cls = foundry.utils.getDocumentClass(kind);
    if (!cls) return JSON.stringify({ error: "unknown document type: " + kind });
    const parent = parentUuid ? await fromUuid(parentUuid) : null;
    if (parentUuid && !parent) return JSON.stringify({ error: "parent not found: " + parentUuid });
    const doc = await cls.create(${JSON.stringify(data)}, parent ? { parent } : {});
    return JSON.stringify({ doc: doc ? { uuid: doc.uuid, id: doc.id, name: doc.name ?? null } : null });
  })()`;
}

/**
 * Page-side expression listing every document that carries `marker` as its
 * `flags.world.fixture`: in every world collection, or, with `parentUuid`, in
 * that document's embedded `kind` collection. Returns JSON `{hits: [{uuid, id,
 * name, kind}]}`, or `{error}` when the parent or its collection does not
 * resolve.
 */
function pageMarked(marker, kind, parentUuid = null) {
  return `(async () => {
    const marker = ${JSON.stringify(marker)}, kind = ${JSON.stringify(kind)}, parentUuid = ${JSON.stringify(parentUuid)};
    let collections;
    if (parentUuid) {
      const parent = await fromUuid(parentUuid);
      if (!parent) return JSON.stringify({ error: "parent not found: " + parentUuid });
      try { collections = [parent.getEmbeddedCollection(kind)]; }
      catch (err) { return JSON.stringify({ error: "no embedded " + kind + " collection in " + parentUuid }); }
    } else collections = [...game.collections.values()];
    const hits = [];
    for (const collection of collections) {
      for (const doc of collection.values()) {
        if (doc.flags?.world?.fixture === marker) hits.push({ uuid: doc.uuid, id: doc.id, name: doc.name ?? null, kind: doc.documentName });
      }
    }
    return JSON.stringify({ hits });
  })()`;
}

/**
 * Page-side expression writing `marker` to the document at `uuid` as its
 * `flags.world.fixture` and reading it back. Returns JSON `{marked: true}`, or
 * `{error}` when the document does not resolve or the write did not land.
 */
function pageMark(uuid, marker) {
  return `(async () => {
    const doc = await fromUuid(${JSON.stringify(uuid)});
    if (!doc) return JSON.stringify({ error: "not found" });
    await doc.update({ "flags.world.fixture": ${JSON.stringify(marker)} });
    const back = (await fromUuid(${JSON.stringify(uuid)}))?.flags?.world?.fixture;
    return JSON.stringify(back === ${JSON.stringify(marker)} ? { marked: true } : { error: "the marker did not land (reads " + JSON.stringify(back ?? null) + ")" });
  })()`;
}

/**
 * The fixture ledger behind `api.create` / `api.track` / `api.tracked` /
 * `api.sweepTracked` and the marker helpers `api.fixture` / `api.retire` /
 * `api.mark`: uuid → `{uuid, kind, marker?}` in creation order, bound to an
 * `evaluate(expression)` that runs page-side code and returns its value.
 * `own` is the tag a session builds its own fixtures under (`<marker>@<own>`).
 */
export function fixtureLedger(evaluate, { own = null } = {}) {
  const ledger = new Map();
  // Kept fixtures this run found by marker and did not build: reported, never deleted.
  const reused = new Map();
  const isTypeName = (kind) => /^[A-Z][A-Za-z]+$/.test(kind ?? "");
  const PART = /^[a-z0-9][a-z0-9-]*$/;
  if (own !== null && !PART.test(own)) throw new Error(`foundry-capture: own tag "${own}" is not lowercase letters, digits and dashes`);
  // A recipe's `<feature>/<name>`, suffixed with the session's tag when it builds its own.
  const markerOf = (marker) => {
    const parts = typeof marker === "string" ? marker.split("/") : [];
    if (parts.length !== 2 || parts.some((p) => !PART.test(p))) throw new Error(`foundry-capture: marker "${marker}" is not <feature>/<name> in lowercase letters, digits and dashes`);
    return own ? `${marker}@${own}` : marker;
  };
  // A fixture is a world document or one embedded in a world document; a compendium's is neither.
  const parentOf = (uuid) => {
    if (uuid.startsWith("Compendium.")) throw new Error(`foundry-capture: "${uuid}" is in a compendium — a fixture is a world document`);
    const parts = uuid.split(".");
    return parts.length > 2 ? parts.slice(0, -2).join(".") : null;
  };
  // The one document carrying `full` in its collection; throws on a twin, or on a hit of another kind.
  const lookup = async (full, kind, parent) => {
    const result = JSON.parse(await evaluate(pageMarked(full, kind, parent)));
    if (result.error) throw new Error(`foundry-capture: looking up "${full}" — ${result.error}`);
    const { hits } = result;
    if (hits.length > 1) throw new Error(`foundry-capture: ${hits.length} documents carry the marker "${full}" (${hits.map((h) => h.uuid).join(", ")}) — a marker names one fixture; the run whose log tracked a twin retires it by that uuid`);
    const [hit] = hits;
    if (hit && hit.kind !== kind) throw new Error(`foundry-capture: the marker "${full}" is on a ${hit.kind} (${hit.uuid}), not a ${kind}`);
    return hit ?? null;
  };
  // A bare id needs its document type to become a uuid; a uuid carries its
  // type two segments from the end (`Actor.a`, `Actor.a.Item.b`,
  // `Compendium.scope.pack.Actor.a`), and a `kind` given beside one must agree.
  const normalize = (ref, kind) => {
    if (typeof ref !== "string" || !ref) throw new Error("foundry-capture: track() needs a uuid or id string");
    if (kind !== undefined && !isTypeName(kind)) throw new Error(`foundry-capture: "${kind}" is not a document type name (Actor, Item, Scene, JournalEntry, …)`);
    if (ref.startsWith(".")) throw new Error(`foundry-capture: "${ref}" is a relative uuid — track the absolute one`);
    if (!ref.includes(".")) {
      if (!kind) throw new Error(`foundry-capture: track("${ref}") — a bare id needs its document type as the second argument`);
      return { uuid: `${kind}.${ref}`, kind };
    }
    const parts = ref.split(".");
    const type = parts.at(-2);
    if (!isTypeName(type)) throw new Error(`foundry-capture: "${ref}" is not a document uuid`);
    if (kind && kind !== type) throw new Error(`foundry-capture: uuid "${ref}" is a ${type}, not a ${kind}`);
    return { uuid: ref, kind: type };
  };

  const api = {
    /**
     * Record a document this run created — by uuid, or by id plus its document
     * type — so `sweepTracked()` deletes it. Idempotent per uuid; returns the
     * uuid; prints it, so the run's log holds every id even if the run dies
     * before its sweep.
     */
    track(uuidOrId, kind, marker = null) {
      const entry = normalize(uuidOrId, kind);
      if (!ledger.has(entry.uuid)) {
        ledger.set(entry.uuid, marker ? { ...entry, marker } : entry);
        console.log(`  track: ${entry.uuid}${marker ? ` [${marker}]` : ""}`);
      }
      return entry.uuid;
    },

    /** The ledger as it stands: `[{uuid, kind, marker?}]` in creation order. */
    tracked() {
      return [...ledger.values()];
    },

    /** The kept fixtures this run found by marker and did not build: `[{uuid, kind, marker}]`. */
    reused() {
      return [...reused.values()];
    },

    /**
     * The run's record, as the lines `close()` prints: what it built and the
     * world keeps (the ledger, with each marker), then what it found and reused.
     */
    report() {
      const label = (e) => `${e.uuid}${e.marker ? ` [${e.marker}]` : ""}`;
      return [
        `  kept: ${ledger.size} fixture(s) built this run${ledger.size ? `: ${[...ledger.values()].map(label).join(", ")}` : ""}`,
        `  reused: ${reused.size} kept fixture(s)${reused.size ? `: ${[...reused.values()].map(label).join(", ")}` : ""}`,
      ];
    },

    /**
     * The kept fixture marked `marker`, or one built now. Looks the marker up
     * in the world's `kind` collection, or in `parent`'s embedded one, and
     * returns `{uuid, id, name, marker, built: false}` for the one document
     * carrying it, untracked. With none, creates `data` carrying the marker
     * (`create`, so it is tracked) and returns it with `built: true`. Throws on
     * two documents carrying the marker, on a hit of another kind, and on
     * `data` that carries a marker of its own.
     */
    async fixture(marker, kind, data, { parent = null } = {}) {
      if (!isTypeName(kind)) throw new Error(`foundry-capture: fixture() needs a document type name, got "${kind}"`);
      const full = markerOf(marker);
      const stated = data?.flags?.world?.fixture;
      if (stated !== undefined && stated !== full) throw new Error(`foundry-capture: fixture("${full}") was handed data marked "${stated}"`);
      const hit = await lookup(full, kind, parent);
      if (hit) {
        if (!ledger.has(hit.uuid)) reused.set(hit.uuid, { uuid: hit.uuid, kind, marker: full });
        console.log(`  found: ${full} = ${hit.uuid}`);
        return { uuid: hit.uuid, id: hit.id, name: hit.name, marker: full, built: false };
      }
      const flags = { ...data?.flags, world: { ...data?.flags?.world, fixture: full } };
      const doc = await api.create(kind, { ...data, flags }, { parent });
      return { ...doc, marker: full, built: true };
    },

    /**
     * A setup check's delete of the kept fixture marked `marker`: the one
     * document the lookup returns is tracked and swept alone, so nothing else
     * on the ledger goes with it. Resolves to the sweep's `{removed, missing,
     * failed}`, all empty when nothing carries the marker.
     */
    async retire(marker, kind, { parent = null } = {}) {
      const full = markerOf(marker);
      const hit = await lookup(full, kind, parent);
      if (!hit) {
        console.log(`  retire: ${full} — none standing`);
        return { removed: [], missing: [], failed: [] };
      }
      reused.delete(hit.uuid);
      api.track(hit.uuid, kind, full);
      return api.sweepTracked({ only: [hit.uuid] });
    },

    /**
     * Put `marker` on the document at `uuid` — what a setup check's feature
     * produced, which is the fixture from then on — and track it. Throws when
     * another document carries the marker already, or the write does not land.
     */
    async mark(uuid, marker) {
      const entry = normalize(uuid);
      const full = markerOf(marker);
      const hit = await lookup(full, entry.kind, parentOf(entry.uuid));
      if (hit && hit.uuid !== entry.uuid) throw new Error(`foundry-capture: mark(${entry.uuid}) — the marker "${full}" is on ${hit.uuid} already`);
      if (!hit) {
        const result = JSON.parse(await evaluate(pageMark(entry.uuid, full)));
        if (result.error) throw new Error(`foundry-capture: mark(${entry.uuid}, "${full}") — ${result.error}`);
      }
      reused.delete(entry.uuid);
      if (ledger.has(entry.uuid)) ledger.set(entry.uuid, { ...ledger.get(entry.uuid), marker: full });
      api.track(entry.uuid, entry.kind, full);
      console.log(`  marked: ${full} = ${entry.uuid}`);
      return entry.uuid;
    },

    /**
     * Create one document in page context and track it. `data` is the plain
     * create payload (JSON; `type` selects a sub-type); `parent` is the uuid of
     * the document an embedded one is created inside. Resolves to `{uuid, id,
     * name}`. An Actor that states `system` and no `items` is sent with
     * `items: []`, and a Scene with `active: false` (`createPayload`). A create that resolves to nothing throws,
     * naming the likeliest cause — a sub-type the server has not loaded, which
     * needs a world relaunch — rather than handing back a fixture that does not
     * exist.
     */
    async create(kind, data, { parent = null } = {}) {
      if (!isTypeName(kind)) throw new Error(`foundry-capture: create() needs a document type name, got "${kind}"`);
      const result = JSON.parse(await evaluate(pageCreate(kind, createPayload(kind, data), parent)));
      if (result.error) throw new Error(`foundry-capture: create(${kind}) — ${result.error}`);
      if (!result.doc) throw new Error(`foundry-capture: ${kind}.create resolved to nothing — a sub-type the server has not loaded (relaunch the world), or a type this seat may not create`);
      api.track(result.doc.uuid, kind, data?.flags?.world?.fixture ?? null);
      return result.doc;
    },

    /**
     * Delete every tracked document, newest first, proving each is gone; with
     * `only`, just the tracked uuids it lists, so a setup section deletes what
     * it set up and leaves the run's kept fixtures standing. Resolves to
     * `{removed, missing, failed}`: `missing` resolved to nothing (already
     * deleted, or never the id you thought); `failed` refused or is still
     * present, and stays in the ledger so a retry re-runs exactly it. Deletes
     * nothing the ledger does not name, and throws on an `only` uuid it does
     * not.
     */
    async sweepTracked({ only = null } = {}) {
      if (only) {
        const strays = only.filter((uuid) => !ledger.has(uuid));
        if (strays.length) throw new Error(`foundry-capture: sweepTracked({only}) names ${strays.join(", ")}, which this run has not tracked`);
      }
      const entries = [...ledger.values()].filter((e) => !only || only.includes(e.uuid)).reverse();
      if (!entries.length) return { removed: [], missing: [], failed: [] };
      const out = JSON.parse(await evaluate(pageSweep(entries)));
      for (const e of [...out.removed, ...out.missing]) ledger.delete(e.uuid);
      for (const e of out.failed) console.warn(`  warn: could not remove ${e.uuid}${e.name ? ` (${e.name})` : ""}: ${e.error}`);
      return out;
    },
  };
  return api;
}

/**
 * Filter, select and count wiring for a picker dialog's list of entries: the
 * actor import, the ability import and the entry repair each draw rows and
 * hand them here. Rows carry their own searchable text (`data-name`), present
 * mark (`data-have`) and, where the dialog has a category select, category
 * (`data-cat`); this only reads them. A control the dialog does not draw is
 * not wired: the text filter, the category select and the hide-present box
 * narrow the list, `data-act="all"` clears them and ticks every row,
 * `data-act="shown"` ticks the rows in view, and `data-act="none"` clears the
 * ticks. A row the filters hide is unticked, so the list in view is what the
 * dialog's button acts on.
 */
import { LANG_PREFIX } from "../constants.mjs";

export function wireEntryPicker(root, listEl) {
  const count = root.querySelector(".acks-extras-importer-abil-count");
  const filter = root.querySelector('[name="filter"]');
  const cat = root.querySelector('[name="cat"]');
  const hide = root.querySelector('[name="hideHave"]');
  const all = () => [...listEl.querySelectorAll(".acks-extras-importer-browse-row")];
  const shown = () => all().filter((r) => r.style.display !== "none");
  const tally = () => {
    const n = listEl.querySelectorAll('input[name="sel"]:checked').length;
    count.textContent = game.i18n.format(`${LANG_PREFIX}.ui.abilCount`, { n, shown: shown().length });
  };
  const refresh = () => {
    const q = filter?.value.toLowerCase() ?? "";
    const pick = cat?.value ?? "";
    for (const r of all()) {
      const ok = r.dataset.name.includes(q) && (!pick || r.dataset.cat === pick) && (!hide?.checked || r.dataset.have === "0");
      r.style.display = ok ? "" : "none";
      if (!ok) r.querySelector('input[name="sel"]').checked = false;
    }
    tally();
  };
  const check = (rows) => {
    for (const r of rows) r.querySelector('input[name="sel"]').checked = true;
    tally();
  };
  for (const control of [filter, cat, hide]) control?.addEventListener("input", refresh);
  listEl.addEventListener("change", tally);
  root.querySelector('[data-act="all"]')?.addEventListener("click", () => {
    if (filter) filter.value = "";
    if (cat) cat.value = "";
    if (hide) hide.checked = false;
    refresh();
    check(all());
  });
  root.querySelector('[data-act="shown"]')?.addEventListener("click", () => check(shown()));
  root.querySelector('[data-act="none"]')?.addEventListener("click", () => {
    for (const el of listEl.querySelectorAll('input[name="sel"]')) el.checked = false;
    tally();
  });
  tally();
}

/**
 * An unstyled class: a template writes a class no stylesheet mentions, nothing
 * errors, and the intended layout never existed. stylelint (`analysis/`) holds
 * the stylesheets themselves. Comments are stripped before the scan.
 *
 * Usage: node tools/audit-styles.mjs. It exits 1 on any problem and lists them.
 * `tools/validate-extra.mjs` runs it as part of `npm run validate` but only
 * reports the problem count: its exit status does not fail validation.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const STYLE_DIRS = ["styles", "vendor/acks-design"];
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Every stylesheet that ships, as stripped source. */
function sheets() {
  const out = [];
  for (const dir of STYLE_DIRS) {
    const abs = path.join(ROOT, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs)) {
      if (f.endsWith(".css")) out.push({ file: `${dir}/${f}`, css: strip(fs.readFileSync(path.join(abs, f), "utf8")) });
    }
  }
  return out;
}

/** Every `acks-*` class a template actually puts on an element. */
function templateClasses() {
  const used = new Map();
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".hbs")) {
        const src = fs.readFileSync(p, "utf8");
        // Only static class lists. A `class="{{cls}}"` is computed elsewhere
        // and cannot be checked from here without guessing.
        for (const m of src.matchAll(/class="([^"{}]*)"/g)) {
          for (const c of m[1].split(/\s+/)) {
            if (!c.startsWith("acks-")) continue;
            if (!used.has(c)) used.set(c, new Set());
            used.get(c).add(path.relative(ROOT, p));
          }
        }
      }
    }
  };
  const templates = path.join(ROOT, "templates");
  if (fs.existsSync(templates)) walk(templates);
  return used;
}

const all = sheets();
const styled = new Set();
for (const { css } of all) {
  for (const m of css.matchAll(/\.(acks-[A-Za-z0-9_-]+)/g)) styled.add(m[1]);
}

const problems = [];

const used = templateClasses();
for (const [cls, files] of [...used].sort()) {
  if (!styled.has(cls)) problems.push(`unstyled class .${cls} — used in ${[...files].join(", ")}`);
}

if (problems.length) {
  console.error(`audit-styles: ${problems.length} problem(s):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(`audit-styles OK (${used.size} template class(es)).`);

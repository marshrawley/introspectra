// One-off: mark bibliography entries as kind:"citation".
// A citation's value IS the paper's own title, so the title is the quote; an
// extraction pulls a claim OUT of a paper and must carry a quote from it.
// Only entries whose value is a study title get the flag. Nothing else is touched.
import { readFileSync, writeFileSync } from "node:fs";
const F = "data/atlas-data.json";
const d = JSON.parse(readFileSync(F, "utf8"));
const STUDY_TYPE_LABELS = new Set([
  "randomized controlled", "meta analysis", "systematic review", "narrative review",
  "open-label phase 2a", "healthy volunteers", "other",
]);
let marked = 0, left = [];
const visit = (where, it) => {
  const hasValue = it.value !== null && it.value !== undefined && it.value !== "";
  if (!hasValue || it.tier !== "sourced" || it.source_quote) return;
  if (STUDY_TYPE_LABELS.has(it.label) && it.source && it.source.url) {
    it.kind = "citation";
    marked++;
  } else {
    left.push(where + " — " + String(it.value).slice(0, 72));
  }
};
for (const m of d.molecules) for (const [sec, items] of Object.entries(m.sections))
  items.forEach((it, i) => visit(`${m.id}/${sec}[${i}] ${it.label}`, it));
for (const s of d.frameworks.sections) s.items.forEach((it, i) => visit(`frameworks/${s.name}[${i}] ${it.label}`, it));

// Two errors of my own, found by the check:
for (const m of d.molecules) for (const items of Object.values(m.sections)) for (const it of items) {
  if (it.source_quote === "For TMA and mescaline ... we must consider these two truncated receptor profiles to be truly incomplete")
    it.source_quote = "truncated receptor profiles to be truly incomplete";
}
for (const s of d.frameworks.sections) for (const it of s.items) {
  if (it.label === "Spiritual emergency")
    it.value = it.value.replace("a difficult stages of a transformative process", "a difficult stage of a larger process")
                       .replace("difficult stages of a transformative process", "difficult stages of a larger process");
}
writeFileSync(F, JSON.stringify(d, null, 1) + "\n");
console.log(`marked as citation: ${marked}`);
console.log(`\nextraction entries still missing a quote (${left.length}) — these are real gaps:`);
left.forEach((l) => console.log("  " + l));

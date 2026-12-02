// Rule Zero validator. Run in CI on every push and pull request.
// Exits non-zero with a list of violations. A violation is a blocked merge, not a warning.
import { readFileSync } from "node:fs";

const DATA = "data/atlas-data.json";
const TIERS = new Set(["sourced", "practice"]);
const STATUSES = new Set(["pending", "unreviewed", "draft", "reviewed"]);
const MAX_QUOTE_WORDS = 15;

// CLAUDE.md, editorial register. These are the interface's words to avoid, not the user's.
const BANNED = [
  /\bjourney(s|ed)?\b/i, /\bsacrament(al)?\b/i, /\bsacred\b/i, /\bprofound(ly)?\b/i,
  /\bpowerful\b/i, /\btransformative\b/i, /\bthe medicine\b/i, /\bplant medicine\b/i,
];
// Values the practice tier may never state. CLAUDE.md: practice states no dose,
// interaction, contraindication or legal claim.
const CLINICAL_IN_PRACTICE = [
  /\b\d+(\.\d+)?\s?(mg|µg|mcg|ug|g)\b/i, /\bmg\s?\/\s?(kg|70\s?kg)\b/i,
  /\bhalf-life\b/i, /\bcontraindicat/i, /\binteract(s|ion|ions)\b/i,
  /\bschedule\s+[IV]+\b/, /\bEC50\b/i, /\bKi\b/,
];

const problems = [];
const add = (where, msg) => problems.push(`${where}: ${msg}`);

let raw;
try {
  raw = JSON.parse(readFileSync(DATA, "utf8"));
} catch (e) {
  console.error(`${DATA} does not parse: ${e.message}`);
  process.exit(1);
}

if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.updated || "")) add(DATA, '"updated" is not a YYYY-MM-DD date');

function checkItem(where, it) {
  if (!it.label) add(where, "no label");
  if (!TIERS.has(it.tier)) add(where, `tier is ${JSON.stringify(it.tier)}`);
  if (!STATUSES.has(it.status)) add(where, `status is ${JSON.stringify(it.status)}`);

  const hasValue = it.value !== null && it.value !== undefined && it.value !== "";

  // Rule Zero. A sourced claim without a source and a quote from the source cannot exist.
  // kind:"citation" is the one exemption from the quote rule: the value IS the paper's
  // own title, so there is nothing extracted to quote. It still needs a resolvable source,
  // and it may not carry a figure — a figure means something was extracted.
  if (hasValue && it.tier === "sourced") {
    if (!it.source || !it.source.url) add(where, "sourced entry has a value but no source url");
    if (!it.source_quote && it.kind !== "citation") add(where, "sourced entry has a value but no source_quote");
    if (it.kind === "citation" && /\b\d+(\.\d+)?\s?(mg|µg|%|mg\/g)\b/i.test(String(it.value)))
      add(where, "entry marked citation but its value states a figure; it needs a source_quote");
  }
  if (it.source_quote) {
    const n = it.source_quote.trim().split(/\s+/).length;
    if (n > MAX_QUOTE_WORDS) add(where, `source_quote is ${n} words (limit ${MAX_QUOTE_WORDS})`);
  }
  // A null is a correct result, but it must say what was tried.
  if (!hasValue && !it.note) add(where, "empty entry with no note saying where the value will come from");

  // Review gate. Only a named human sets reviewed, and the name is stored with the record.
  if (it.status === "reviewed" && !(it.reviewed_by && it.reviewed_at)) {
    add(where, "status is reviewed without reviewed_by and reviewed_at");
  }

  const text = [it.value, it.heading].filter(Boolean).join(" ");
  if (it.tier === "practice") {
    for (const re of CLINICAL_IN_PRACTICE) {
      if (re.test(text)) add(where, `practice entry states a clinical value (${re})`);
    }
  }
  // Words inside double quotation marks are the source's own, attributed by the quote marks,
  // and are exempt from the register check (Marshall, 2026-12-01). System copy outside quotes
  // is still checked. Single quotes are not exempt: they double as apostrophes.
  const unquoted = text.replace(/"[^"]*"|\u201c[^\u201d]*\u201d/g, " ");
  for (const re of BANNED) {
    if (re.test(unquoted)) add(where, `banned register (${re})`);
  }
}

for (const m of raw.molecules || []) {
  for (const [sec, items] of Object.entries(m.sections || {})) {
    items.forEach((it, i) => checkItem(`${m.id}/${sec}[${i}] ${it.label || ""}`.trim(), it));
  }
}
for (const s of raw.frameworks?.sections || []) {
  s.items.forEach((it, i) => checkItem(`frameworks/${s.name}[${i}] ${it.label || ""}`.trim(), it));
}
// Decision D13: path and scope pages. Same rules as every other entry. They live in
// data/paths.json (so the scheduled copy of the Atlas data cannot overwrite them).
let pathsFile = { sections: [] };
try { pathsFile = JSON.parse(readFileSync("data/paths.json", "utf8")); } catch (e) {
  if (e.code !== "ENOENT") { console.error(`data/paths.json does not parse: ${e.message}`); process.exit(1); }
}
const allPathSections = [...(raw.paths?.sections || []), ...(pathsFile.sections || [])];
for (const s of allPathSections) {
  if (!/^[a-z0-9-]+$/.test(s.name || "")) add(`paths/${s.name}`, "section name must be a lowercase slug");
  (s.items || []).forEach((it, i) => checkItem(`paths/${s.name}[${i}] ${it.label || ""}`.trim(), it));
}
for (const g of raw.taxonomy?.genera || []) {
  for (const sp of g.species || []) {
    if (!sp.source || !sp.source.url) add(`taxonomy/${sp.name}`, "species with no nomenclature source");
  }
}

const counts = { reviewed: 0, unreviewed: 0, draft: 0, pending: 0 };
const walk = (it) => { if (counts[it.status] !== undefined) counts[it.status]++; };
(raw.molecules || []).forEach((m) => Object.values(m.sections).forEach((s) => s.forEach(walk)));
(raw.frameworks?.sections || []).forEach((s) => s.items.forEach(walk));
allPathSections.forEach((s) => (s.items || []).forEach(walk));

console.log(`${DATA}: ${JSON.stringify(counts)}`);

// Known gaps pre-date this validator. They are debt, listed in data/known-gaps.json,
// and they do not fail the build. Anything NOT on that list does. The list may shrink
// and may never grow: a stale entry fails too, so fixing a gap forces it out of the file.
let known = { gaps: [] };
try { known = JSON.parse(readFileSync("data/known-gaps.json", "utf8")); } catch {}
const knownSet = new Set(known.gaps || []);
const fresh = problems.filter((p) => !knownSet.has(p));
const stale = (known.gaps || []).filter((g) => !problems.includes(g));

if (knownSet.size) console.log(`known gaps carried: ${knownSet.size - stale.length} of ${knownSet.size}`);
if (stale.length) {
  console.log(`\n${stale.length} known gap(s) now fixed — remove them from data/known-gaps.json:`);
  stale.forEach((g) => console.log("  " + g));
}
if (fresh.length) {
  console.error(`\n${fresh.length} NEW violation(s):\n` + fresh.map((p) => "  " + p).join("\n"));
  process.exit(1);
}
if (stale.length) process.exit(1);
console.log("Rule Zero checks passed. No new violations.");

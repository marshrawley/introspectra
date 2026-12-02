// Marks Atlas entries as reviewed. Run ONLY by the "Mark reviewed" GitHub Action, which only
// Marshall's account can start. A scheduled Claude run never calls this (CLAUDE.md, Review gates).
//
//   node scripts/mark-reviewed.mjs --date 2026-12-01 [--label "..."] [--hold "loc;loc"] [--only "loc;loc"]
//
// Locations use the validator's form: "psilocybin/safety[3]", "frameworks/Grof's cartography of the psyche[8]",
// "paths/before[0]". Entries that cannot be published are always skipped: no value, status
// pending, or a sourced value with no source_quote (unless kind is "citation").
// Reviewer names stay off the public repo and site: reviewed_by holds a role label, and who
// reviewed is recorded privately by Marshall.
import { readFileSync, writeFileSync, appendFileSync, existsSync } from "node:fs";

const DATA = "data/atlas-data.json";
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] ?? ""]] : acc), [])
);
const date = args.date || "";
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { console.error("--date must be YYYY-MM-DD"); process.exit(1); }
const label = (args.label || "Introspectra pharmacology review").trim();
const split = (s) => (s || "").split(";").map((x) => x.trim()).filter(Boolean);
const hold = new Set(split(args.hold));
const only = split(args.only);
const onlySet = new Set(only);

const raw = readFileSync(DATA, "utf8");
const d = JSON.parse(raw);

const all = [];
for (const m of d.molecules || []) for (const [sec, items] of Object.entries(m.sections || {}))
  items.forEach((it, i) => all.push([`${m.id}/${sec}[${i}]`, it]));
for (const s of d.frameworks?.sections || []) s.items.forEach((it, i) => all.push([`frameworks/${s.name}[${i}]`, it]));
for (const s of d.paths?.sections || []) (s.items || []).forEach((it, i) => all.push([`paths/${s.name}[${i}]`, it]));
const PATHS = "data/paths.json";
let pathsRaw = null, pathsDoc = null;
if (existsSync(PATHS)) { pathsRaw = readFileSync(PATHS, "utf8"); pathsDoc = JSON.parse(pathsRaw);
  for (const s of pathsDoc.sections || []) (s.items || []).forEach((it, i) => all.push([`paths/${s.name}[${i}]`, it])); }

const known = new Set(all.map(([loc]) => loc));
for (const loc of [...hold, ...only]) if (!known.has(loc)) { console.error(`unknown location: ${loc}`); process.exit(1); }

const tally = { marked: 0, already: 0, held: 0, notSelected: 0, noValue: 0, noQuote: 0 };
const skipped = [];
for (const [loc, it] of all) {
  if (only.length && !onlySet.has(loc)) { tally.notSelected++; continue; }
  if (it.status === "reviewed") { tally.already++; continue; }
  if (hold.has(loc)) { tally.held++; skipped.push(`${loc} (held)`); continue; }
  const hasValue = it.value !== null && it.value !== undefined && it.value !== "";
  if (!hasValue || it.status === "pending") { tally.noValue++; continue; }
  if (it.tier === "sourced" && !it.source_quote && it.kind !== "citation") { tally.noQuote++; skipped.push(`${loc} (no source_quote)`); continue; }
  it.status = "reviewed";
  it.reviewed_by = label;
  it.reviewed_at = date;
  tally.marked++;
}

const indent = raw.startsWith("{\n") ? 1 : undefined;
writeFileSync(DATA, JSON.stringify(d, null, indent) + (raw.endsWith("\n") ? "\n" : ""));
if (pathsDoc) writeFileSync(PATHS, JSON.stringify(pathsDoc, null, 1) + "\n");

const summary = [
  `Marked reviewed: ${tally.marked} (date ${date}, label "${label}")`,
  `Already reviewed: ${tally.already}`,
  `Held back on request: ${tally.held}`,
  `Skipped, no value or pending: ${tally.noValue}`,
  `Skipped, sourced value with no source_quote: ${tally.noQuote}`,
  only.length ? `Not in the selected list: ${tally.notSelected}` : null,
  skipped.length ? `\nSkipped entries:\n${skipped.map((s) => "- " + s).join("\n")}` : null,
].filter(Boolean).join("\n");
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, "```\n" + summary + "\n```\n");
if (process.env.SUMMARY_FILE) writeFileSync(process.env.SUMMARY_FILE, summary + "\n");

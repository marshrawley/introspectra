// Rule Zero validator. Run in CI on every push and pull request.
// Exits non-zero with a list of violations. A violation is a blocked merge, not a warning.
import { readFileSync, existsSync, statSync } from "node:fs";
import { load, molecules as allMolecules, resolveRef, knownNodeIds } from "./lib/model.mjs";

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

// ---------------------------------------------------------------- the rework files (D18)
// Staged molecule records (data/staging/<id>.json) obey the same entry rules as the Atlas.
const model = load();
const MOLS = allMolecules(model);
for (const m of model.staging) {
  if (m.status === "reviewed") add(`staging/${m.id}`, "a staged record may not be marked reviewed");
  for (const [sec, items] of Object.entries(m.sections || {})) (items || []).forEach((it, i) => checkItem(`staging/${m.id}/${sec}[${i}] ${it.label || ""}`.trim(), it));
}

const unquote = (t) => String(t || "").replace(/"[^"]*"|\u201c[^\u201d]*\u201d/g, " ");
const register = (where, text) => { for (const re of [...BANNED, /\bmedicines?\b/i]) if (re.test(unquote(text))) add(where, `banned register (${re})`); };
// Every number in plain text must be found in the value of an entry the block refs.
const NUM = /\d+(?:[.,]\d+)*/g;
const normNum = (x) => x.replace(/,(?=\d{3}\b)/g, "");
function numbersBacked(where, text, refs, { counts = false } = {}) {
  const items = refs.map((r) => resolveRef(model, r, MOLS)).filter(Boolean).map((r) => r.item);
  const pool = items.map((it) => normNum(String(it.value ?? ""))).join(" \u2016 ");
  for (const raw of String(text || "").match(NUM) || []) {
    const n = normNum(raw);
    if (counts && +n <= refs.length) continue; // a count of the referenced entries
    const re = new RegExp(`(^|[^\\d.])${n.replace(/\./g, "\\.")}(?![\\d]|\\.\\d)`);
    if (!re.test(pool)) add(where, `number ${raw} does not appear in any referenced entry's value`);
  }
}
const STRENGTHS = new Set(["strong", "moderate", "early", "none"]);
for (const [id, P] of Object.entries(model.plain.molecules || {})) {
  const w = `plain/${id}`;
  if (!MOLS.some((m) => m.id === id)) add(w, "no such molecule");
  if (P.status === "reviewed" && !(P.reviewed_by && P.reviewed_at)) add(w, "status is reviewed without reviewed_by and reviewed_at");
  if (P.one_line) {
    register(`${w} one_line`, P.one_line);
    if (P.one_line.split(/\s+/).length > 25) add(`${w} one_line`, "longer than 25 words");
    const all = Object.entries(MOLS.find((m) => m.id === id)?.sections || {}).flatMap(([sec, its]) => its.map((_, i) => `${id}/${sec}[${i}]`));
    numbersBacked(`${w} one_line`, P.one_line, all);
  }
  const blocks = [...(P.layers || []).map((l, i) => [`${w}/layers[${i}] ${l.key || ""}`.trim(), [l.text], l.refs]),
    ...(P.evidence || []).map((e, i) => [`${w}/evidence[${i}]`, [e.question, e.answer, e.basis], e.refs, e])];
  for (const [where, texts, refs, ev] of blocks) {
    if (!Array.isArray(refs) || !refs.length) { add(where, "no refs: a block with nothing to restate is omitted, not written"); continue; }
    for (const r of refs) if (!resolveRef(model, r, MOLS)) add(where, `ref ${r} does not resolve`);
    texts.forEach((t, k) => { register(where, t); numbersBacked(where, t, refs, { counts: ev && k === 2 }); });
    if (ev && !STRENGTHS.has(ev.strength)) add(where, `strength is ${JSON.stringify(ev.strength)}`);
  }
}

// The guided flow: practice tier, no dead ends, and every exit a real page.
const PAGES = new Set(["index.html", "explore.html", "codex.html", "flow.html", "before.html", "during.html", "after.html", "supporters.html",
  "vetting-a-facilitator.html", "outcome-tracking.html", "frameworks.html", "taxonomy.html", "help.html", "alliance.html", ...MOLS.map((m) => `${m.id}.html`)]);
const F = model.flow;
if (F) {
  const steps = F.steps || {};
  if (F.tier !== "practice") add("flow", 'tier must be "practice"');
  if (F.status === "reviewed" && !(F.reviewed_by && F.reviewed_at)) add("flow", "status is reviewed without reviewed_by and reviewed_at");
  if (!(F.doors || []).some((d) => d.id === "now")) add("flow", 'no "now" door');
  const practice = (where, t) => { for (const re of CLINICAL_IN_PRACTICE) if (re.test(String(t || ""))) add(where, `practice text states a clinical value (${re})`); register(where, t); };
  for (const d of F.doors || []) { if (!steps[d.start]) add(`flow/door ${d.id}`, `start ${d.start} is not a step`); practice(`flow/door ${d.id}`, `${d.title} ${d.blurb}`); }
  const exits = new Map();
  const canExit = (id, seen = new Set()) => {
    if (exits.has(id)) return exits.get(id);
    if (seen.has(id) || !steps[id]) return false;
    seen.add(id);
    const ok = (steps[id].options || []).some((o) => o.href || (o.next && canExit(o.next, seen)));
    exits.set(id, ok); return ok;
  };
  const reached = new Set();
  const walk = (id) => { if (reached.has(id) || !steps[id]) return; reached.add(id); for (const o of steps[id].options || []) if (o.next) walk(o.next); };
  (F.doors || []).forEach((d) => walk(d.start));
  for (const [id, st] of Object.entries(steps)) {
    const w = `flow/${id}`;
    if (!/^[a-z][\w-]*$/.test(id)) add(w, "step id must be a lowercase anchor");
    practice(w, [st.question, st.help, ...(st.options || []).map((o) => o.label)].join(" "));
    if (!(st.options || []).length) add(w, "dead end: no options");
    for (const o of st.options || []) {
      if (!!o.next === !!o.href) add(w, `option "${o.label}" needs exactly one of next or href`);
      if (o.next && !steps[o.next]) add(w, `option "${o.label}" goes to missing step ${o.next}`);
      if (o.href && !/^https:\/\//.test(o.href) && !PAGES.has(o.href.split("#")[0])) add(w, `option "${o.label}" links to ${o.href}, which the site does not build`);
    }
    if (!canExit(id)) add(w, "dead end: no route from here reaches a page");
    if (!reached.has(id)) add(w, "no door leads here");
    for (const r of st.refs || []) if (!resolveRef(model, r, MOLS)) add(w, `ref ${r} does not resolve`);
  }
}

// Map threads: every curated node and thread names a real endpoint and a basis that resolves.
const KNOWN = knownNodeIds(model);
const BASES = new Set(["group", "family"]);
for (const n of model.links.nodes || []) {
  if (!n.id || !n.kind || !n.label) add(`links/node ${n.id}`, "needs id, kind and label");
  if (!BASES.has(n.basis) && !resolveRef(model, n.basis, MOLS)) add(`links/node ${n.id}`, `basis ${n.basis} does not resolve`);
}
(model.links.links || []).forEach((l, i) => {
  const w = `links/links[${i}] ${l.a}-${l.b}`;
  for (const end of [l.a, l.b]) if (!KNOWN.has(end)) add(w, `no node ${end}`);
  if (!BASES.has(l.basis) && !resolveRef(model, l.basis, MOLS)) add(w, `basis ${l.basis} does not resolve`);
  if (l.note) register(w, l.note);
});

// D18: the one enhancement script stays small, and loads nothing from anywhere else.
const JS = "static/site.js";
if (existsSync(JS)) {
  const kb = statSync(JS).size / 1024;
  if (kb > 40) add(JS, `${kb.toFixed(1)}kb, over the 40kb budget`);
  const code = readFileSync(JS, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
  if (/\bhttps?:\/\/|\bfetch\(|XMLHttpRequest|localStorage|sessionStorage|document\.cookie|\bimport\(/.test(code)) add(JS, "makes or enables a request, or stores data");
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

// Builds the PUBLIC site: static HTML, reviewed entries only, every page complete without
// JavaScript. The review gate is enforced here, in the build, not in a template or a CSS class.
// An entry that has not been signed off by a human cannot reach dist/. Reviewer names are kept
// off the public site (Marshall, 2026-12-01); only the review date is shown.
//
// Structure (D13, D14, D16, D18): the home page opens on four doors and an invitation into the
// map (explore.html). The Codex (one page per compound), the paths, Frameworks, Taxonomy, Help
// and Alliance are their own sections. Plain language comes first; sources sit behind it.
//
// Progressive enhancement (D18, Marshall 2026-12-28): one deferred, dependency-free script,
// static/site.js, may enhance a page. Every page works with it switched off, and help.html never
// loads it. The build fails on any other script, on an inline script, and on a page over 100kb.
//
// Deploy previews (Netlify CONTEXT=deploy-preview or branch-deploy, or INCLUDE_DRAFTS=1) also
// show DRAFTS, clearly labelled, so they can be read before review. Production never does.
import { writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import initRDKit from "@rdkit/rdkit";
import { load, molecules as allMolecules, graph as buildGraph, gate, resolveRef, entryId, slug, PATH_NODES } from "./lib/model.mjs";

// Structure diagrams (D17): drawn here, at build time, from the compound's REVIEWED SMILES.
// The drawing is a picture of a reviewed value, not a new claim, and it is checked: RDKit must
// derive the reviewed InChIKey from that SMILES, or the build fails rather than draw it.
const RDKit = await initRDKit();

const OUT = "dist";
const PREVIEW = ["deploy-preview", "branch-deploy"].includes(process.env.CONTEXT) || process.env.INCLUDE_DRAFTS === "1";
const model = load();
const d = model.atlas;
const pathsDoc = model.paths;
const G = gate(PREVIEW);
const { published, visible } = G;
const MOLS = allMolecules(model, { preview: PREVIEW });
const GRAPH = buildGraph(model, { preview: PREVIEW });
// Plain language and the guided flow are drafts (practice and plain tiers): previews only.
const PLAIN = PREVIEW ? model.plain.molecules : {};
const FLOW = PREVIEW && model.flow?.doors?.length ? model.flow : null;
const JS_BUDGET = 40 * 1024;

const SECTIONS = [
  ["overview", "Overview", "What it is and how it acts in the body."],
  ["nature", "In nature", "Where it occurs, and how much was measured."],
  ["research", "Research", "What studies in people have reported."],
  ["safety", "Risk", "What can go wrong, as the research reports it."],
  ["dose", "Doses used in clinical trials", "What trials gave. Not a recommendation."],
  ["legal", "Legal", "Status on the date shown. Laws change."],
  ["practice", "Preparation and integration", "What is specific to this compound."],
];
const SECTION_NAME = Object.fromEntries([...SECTIONS.map(([k, h]) => [k, h]), ["lineage", "Lineage"]]);
// Harm-reduction pages kept current by others. Checked 2026-12-01 (see runs/2026-12-01.md).
// Compounds added since point at each service's front page and search until their own pages are
// checked by hand: an unchecked deep link could be wrong, a search cannot.
const DOSE_LINKS = {
  psilocybin: { tripsit: "https://tripsit.me/factsheets/mushrooms", pw: "https://psychonautwiki.org/wiki/Psilocybin_mushrooms" },
  dmt: { tripsit: "https://tripsit.me/factsheets/dmt", pw: "https://psychonautwiki.org/wiki/DMT" },
  mescaline: { tripsit: "https://tripsit.me/factsheets/mescaline", pw: "https://psychonautwiki.org/wiki/Mescaline" },
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DRAFT = `<span class="draft">Draft, not yet reviewed</span>`;

// ---------------------------------------------------------------- shared chrome
const MARK = `<svg viewBox="0 0 22 22" aria-hidden="true"><circle cx="8.3" cy="11" r="6.6" fill="none" stroke="#FF6B57" stroke-width="1.6"/><circle cx="13.7" cy="11" r="6.6" fill="none" stroke="#3CC4B4" stroke-width="1.6"/></svg>`;
const NAV = [["explore.html", "Map"], ["codex.html", "Codex"], ["before.html", "Before"], ["during.html", "During"], ["after.html", "After"],
  ["frameworks.html", "Frameworks"], ["taxonomy.html", "Taxonomy"], ["alliance.html", "Alliance"]];

const page = (file, title, body, { description = "", script = true, full = false } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Introspectra</title>
${description ? `<meta name="description" content="${esc(description)}">` : ""}
${PREVIEW ? '<meta name="robots" content="noindex">' : ""}
<meta name="color-scheme" content="dark light"><meta name="theme-color" content="#0B0E13">
<link rel="preload" href="fonts/spectral-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="site.css">
${script ? '<script src="site.js" defer></script>' : ""}
</head><body>
<a class="skip" href="#main">Skip to content</a>
${PREVIEW ? '<div class="banner">Preview build: drafts are shown and marked. They are not on the live site.</div>' : ""}
<header class="top"><div class="wrap top-in">
<a class="mark" href="index.html">${MARK}Introspectra</a>
<nav class="main" aria-label="Main">${NAV.map(([f, l]) => `<a href="${f}"${f === file ? ' aria-current="page"' : ""}>${l}</a>`).join("")}</nav>
<a class="helpnow" href="help.html"${file === "help.html" ? ' aria-current="page"' : ""}>Help now</a>
</div></header>
<main id="main">${full ? body : `<div class="wrap">${body}</div>`}</main>
<footer><div class="wrap">
<p>Introspectra Foundation is a nonprofit that provides education on preparation, integration and risk. It does not provide, supply or administer any substance. Educational information only, not medical or legal advice.</p>
<p>Every entry has passed review and has a named source: tap Source on any entry to see it. Data updated ${esc(d.updated)}.</p>
<p>In an emergency call 911. <a href="help.html">More help</a>.</p>
</div></footer></body></html>\n`;

const pages = [];
const write = (file, html) => { writeFileSync(join(OUT, file), html); pages.push({ file, bytes: Buffer.byteLength(html) }); };

const sourceBlock = (it) => {
  const bits = [];
  if (it.source?.url) bits.push(`<a href="${esc(it.source.url)}">${esc(it.source.label || it.source.url)}</a>`);
  else if (it.source?.label) bits.push(esc(it.source.label));
  if (it.source_quote) bits.push(`<q>${esc(it.source_quote)}</q>`);
  if (it.retrieved) bits.push(`Checked on the service's own page ${esc(it.retrieved)}`);
  if (published(it)) bits.push(`Reviewed ${esc(it.reviewed_at)}`);
  return bits.length ? `<details class="src"><summary>Source</summary><p>${bits.join("<br>")}</p></details>` : "";
};
const LADDER = /^(randomi[sz]ed controlled|meta analysis|systematic review|narrative review|healthy volunteers|observational.*|instrument validation|guideline review|other)$/i;
const entryHtml = (it, id) => {
  const ladder = LADDER.test(it.label || "") ? `<span class="ladder">${esc(it.label)}</span>` : "";
  const heading = ladder ? (it.heading || "") : (it.heading || it.label);
  const draft = published(it) ? "" : DRAFT;
  return `<div class="entry"${id ? ` id="${id}"` : ""}>${draft}${ladder}${heading ? `<h3>${esc(heading)}</h3>` : ""}<p>${esc(it.value)}</p>${sourceBlock(it)}</div>`;
};
const sec = (id, title, n, why, inner, open) => `<details class="sec" id="${id}"${open ? " open" : ""}><summary><span class="h">${esc(title)}</span>${n !== "" ? `<span class="n">${n}</span>` : ""}${why ? `<span class="why">${esc(why)}</span>` : ""}</summary><div class="body">${inner}</div></details>`;
// Items of a section with their ORIGINAL index (refs use it), filtered by the gate.
const indexed = (its, keep = visible) => (its || []).map((it, i) => [it, i]).filter(([it]) => keep(it));

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
if (existsSync("static")) cpSync("static", OUT, { recursive: true });
for (const f of ["site.css", "site.js"]) if (!existsSync(join(OUT, f))) { console.error(`static/${f} is missing`); process.exit(1); }

let total = 0;

// ---------------------------------------------------------------- marks and structures
// A compound without a reviewed structure gets an abstract mark: two rings, offset by a hash of
// its id. It is a sign for "this compound", deliberately not a chemical drawing.
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
function markRings(id, r = 18, cx = 0, cy = 0) {
  const h = hash(id), dx = 4 + (h % 7), dy = ((h >> 3) % 9) - 4, r2 = r * (0.62 + ((h >> 6) % 5) * 0.05);
  return `<circle class="mark-a" cx="${cx - dx / 2}" cy="${cy - dy / 2}" r="${r}"/><circle class="mark-b" cx="${cx + dx / 2}" cy="${cy + dy / 2}" r="${r}"/><circle class="mark-a" cx="${cx + dx / 2}" cy="${cy - dy / 2}" r="${r2.toFixed(1)}"/>`;
}
const waitingMark = (id) => `<svg class="waiting-mark" viewBox="-60 -60 120 120" aria-hidden="true">${markRings(id, 38).replace(/stroke-width="[^"]*"/g, "")}<circle cx="0" cy="0" r="56" fill="none" stroke="#848C99" stroke-dasharray="2 6"/></svg>`
  .replace(/class="mark-a"/g, 'class="mark-a" stroke="#3CC4B4"').replace(/class="mark-b"/g, 'class="mark-b" stroke="#FF6B57"');

const ident = (m, label) => (m.sections.overview || []).find((it) => it.label === label && published(it));
const structCache = new Map();
function structureSvg(m) {
  if (structCache.has(m.id)) return structCache.get(m.id);
  const smi = ident(m, "SMILES"), key = ident(m, "InChIKey");
  let out = null;
  if (smi) {
    const mol = RDKit.get_mol(smi.value);
    if (!mol || !mol.is_valid()) throw new Error(`${m.id}: reviewed SMILES does not parse`);
    const got = RDKit.get_inchikey_for_inchi(mol.get_inchi());
    if (key && got !== key.value) throw new Error(`${m.id}: SMILES gives InChIKey ${got}, reviewed InChIKey is ${key.value}; not drawing`);
    const svg = mol.get_svg_with_highlights(JSON.stringify({
      width: 360, height: 260, backgroundColour: [0, 0, 0, 0], bondLineWidth: 1.6, fixedBondLength: 30,
      symbolColour: [0.93, 0.9, 0.85], annotationColour: [0.93, 0.9, 0.85], legendColour: [0.93, 0.9, 0.85],
      atomColourPalette: { 6: [0.93, 0.9, 0.85], 7: [0.24, 0.77, 0.71], 8: [1, 0.42, 0.34], 15: [0.9, 0.94, 0.35], 1: [0.93, 0.9, 0.85] },
      clearBackground: false, addStereoAnnotation: false,
    }));
    mol.delete();
    out = svg.replace(/<\?xml[^>]*>\s*/, "").replace(/<!-- [^>]*-->\s*/g, "")
      .replace(/<rect[^>]*style='opacity:1\.0;fill:#FFFFFF[^>]*>\s*<\/rect>/, "")
      .replace(/(\d+\.\d)\d+/g, "$1").replace(/ class='(bond|atom)-\d+[^']*'/g, "")
      .replace(/style='fill:none;fill-rule:evenodd;stroke:(#[0-9A-F]{6});stroke-width:[\d.]+px;stroke-linecap:butt;stroke-linejoin:miter;stroke-opacity:1'/g, "stroke='$1'")
      .replace(/style='fill:(#[0-9A-F]{6});fill-rule:evenodd;stroke:#[0-9A-F]{6};stroke-width:[\d.]+px;stroke-linecap:butt;stroke-linejoin:miter;stroke-opacity:1'/g, "fill='$1'")
      .replace(/ xmlns:(rdkit|xlink)='[^']*'| baseProfile='full'| xml:space='preserve'| version='1.1'/g, "")
      .replace(/\s+/g, " ");
  }
  structCache.set(m.id, out ? { svg: out, smi, formula: ident(m, "Molecular formula") } : null);
  return structCache.get(m.id);
}
// Each drawing is written once to struct/<id>.svg and referenced by the compound page and the map.
function structureFile(m) {
  const s = structureSvg(m);
  if (!s) return null;
  const file = `struct/${m.id}.svg`;
  if (!existsSync(join(OUT, file))) {
    mkdirSync(join(OUT, "struct"), { recursive: true });
    writeFileSync(join(OUT, file), s.svg.replace(/<svg /, `<svg fill='none' stroke-width='1.6' `));
  }
  return file;
}
function structureFigure(m) {
  const s = structureSvg(m), file = structureFile(m);
  if (!s) return "";
  return `<figure class="struct"><img src="${file}" width="360" height="260" alt="Skeletal structure of ${esc(m.name)}"><figcaption>${s.formula ? `<strong>${esc(s.formula.value)}</strong><br>` : ""}Drawn from the SMILES in <a href="${esc(s.smi.source.url)}">${esc(s.smi.source.label.replace(/\s*\(accessed.*\)/, ""))}</a>, checked against its InChIKey. Reviewed ${esc(s.smi.reviewed_at)}.</figcaption></figure>`;
}

// ---------------------------------------------------------------- Codex: one page per compound
// The dose panel never states an amount. Production shows the links; the plain-language habits
// below them are practice copy and show only in previews until reviewed (D16).
const dosePanel = (m) => {
  const L = DOSE_LINKS[m.id] || { tripsit: "https://tripsit.me", pw: `https://psychonautwiki.org/w/index.php?search=${encodeURIComponent(m.name.replace(/\s*\(.*\)/, ""))}` };
  const habits = PREVIEW ? `${DRAFT}
<ul><li><strong>Threshold</strong> is the least that is noticeable; <strong>light</strong>, <strong>common</strong> and <strong>strong</strong> go up from there. The first time, start at the low end.</li>
<li>Weigh it on a milligram scale. Do not guess by eye.</li>
<li>Effects can take a while to arrive. Taking more because nothing seems to be happening is a common way to end up overwhelmed.</li>
<li>Test what you have: <a href="https://dancesafe.org">DanceSafe</a> explains reagent kits and fentanyl strips.</li>
${m.id === "psilocybin" ? `<li>Mushrooms vary widely in strength, even within one species: see <a href="taxonomy.html">Taxonomy</a>.</li>` : ""}</ul>` : "";
  return `<div class="panel dose" id="dose-links"><h2>How much is a dose?</h2>
<p>Introspectra does not publish dose amounts of its own. These harm-reduction pages are kept up to date and list amounts from threshold to strong, with their warnings.</p>
<div class="btns"><a class="btn" href="${L.tripsit}">TripSit${DOSE_LINKS[m.id] ? `: ${esc(m.name)}` : ""}</a><a class="btn" href="${L.pw}">PsychonautWiki</a><a class="btn" href="https://combo.tripsit.me">Combination chart</a></div>${habits}</div>`;
};
const helpPanel = `<div class="panel"><h2>If something goes wrong</h2>
<p><strong>Call 911</strong> if anyone is unconscious, not breathing normally, having a seizure or chest pain, very hot, or in danger.</p>
<p>For a hard time that is not an emergency, the Fireside Project takes calls and texts on <a href="tel:16234737433">62-FIRESIDE (623-473-7433)</a>, 11 a.m. to 11 p.m. every day.</p>
<p><a href="help.html">All help options</a> · <a href="before.html">Preparations for departure</a></p></div>`;

// The plain layer (data/plain.json, draft): every sentence restates the entries it refs.
const refLinks = (refs) => {
  const shown = (refs || []).map((r) => resolveRef(model, r, MOLS)).filter((r) => r && visible(r.item));
  if (!shown.length) return "";
  return `<p class="from">From ${shown.map((r) => `<a href="${r.kind === "molecule" ? "#" + entryId(r.section, r.index) : r.href}">${esc(SECTION_NAME[r.section] || r.section)} ${r.index + 1}</a>`).join(", ")}</p>`;
};
const STRENGTH = { strong: [4, "Strong evidence"], moderate: [3, "Moderate evidence"], early: [2, "Early evidence"], none: [0, "No trial in people yet"] };
const meter = (s) => `<span class="meter" aria-hidden="true">${[1, 2, 3, 4].map((k) => `<i${k <= STRENGTH[s][0] ? ' class="on"' : ""}></i>`).join("")}</span>`;
function plainBlock(m, P) {
  if (!P) return "";
  const layers = (P.layers || []).filter((l) => l.text && (l.refs || []).length);
  const ev = (P.evidence || []).filter((e) => STRENGTH[e.strength]).sort((a, b) => STRENGTH[b.strength][0] - STRENGTH[a.strength][0]);
  if (!layers.length && !ev.length) return "";
  return `<div class="cols">
${layers.length ? `<section aria-labelledby="plain-h"><p class="kicker">In plain words</p><h2 id="plain-h">What to know about ${esc(m.name)}</h2>${DRAFT}
<div class="layers">${layers.map((l, i) => `<details class="layer"${i === 0 ? " open" : ""} id="plain-${esc(l.key || i)}"><summary>${esc(l.title)}</summary><div><p>${esc(l.text)}</p>${refLinks(l.refs)}</div></details>`).join("")}</div></section>` : "<div></div>"}
${ev.length ? `<section aria-labelledby="ev-h"><p class="kicker">Question by question</p><h2 id="ev-h">How strong is the evidence?</h2>${DRAFT}
<ol class="evidence">${ev.map((e) => `<li class="ev s-${e.strength}"><p class="q">${esc(e.question)}</p>
<p class="lvl">${meter(e.strength)}<b>${STRENGTH[e.strength][1]}</b></p><p>${esc(e.answer)}</p>${e.basis ? `<p class="basis">${esc(e.basis)}</p>` : ""}${refLinks(e.refs)}</li>`).join("")}</ol>
<p class="scale">Strong: several randomised trials agree, or a meta-analysis. Moderate: at least one randomised trial in patients. Early: open-label, small, or healthy volunteers only. None: no trial in people found yet.</p></section>` : ""}
</div>`;
}

const built = [];
for (const m of MOLS) {
  const secs = SECTIONS.map(([key, heading, why]) => [key, heading, why, indexed(m.sections[key])]).filter(([, , , its]) => its.length);
  const n = secs.reduce((a, [, , , its]) => a + its.length, 0);
  const nPub = SECTIONS.reduce((a, [key]) => a + (m.sections[key] || []).filter(published).length, 0);
  const lineage = indexed(m.sections.lineage || (Array.isArray(m.lineage) ? m.lineage : []));
  const researched = n + lineage.length > 0;
  const P = PLAIN[m.id];
  const gName = (d.groups || []).find((g) => g.id === m.group)?.name;
  const fig = structureFigure(m);
  const count = (k) => (secs.find(([key]) => key === k)?.[3].length || 0);
  const tiles = `<div class="tiles">${[["research", "research entries"], ["safety", "risk findings"], ["dose", "trial doses reported"], ["nature", "natural sources"], ["legal", "legal records"]]
    .filter(([k]) => count(k)).map(([k, label]) => `<a class="tile" href="#${k}"><strong>${count(k)}</strong><span>${label}</span></a>`).join("")}</div>`;
  const hero = `<div class="mol-hero"><div class="moire" aria-hidden="true"></div><div class="wrap"><div>
<p class="kicker"><a href="codex.html">Codex</a>${gName ? ` · ${esc(gName)}` : ""}</p><h1>${esc(m.name)}</h1>
${m.aka ? `<p class="lede">${esc(m.aka)}</p>` : ""}
<ul class="tags">${m.family && !/not yet recorded/i.test(m.family) ? `<li>${esc(m.family)}</li>` : ""}<li><a href="explore.html#n-${m.id}">On the map</a></li></ul>
${P?.one_line ? `<p class="oneline">${esc(P.one_line)}</p>` : ""}
${researched ? "" : `<p class="status">Being researched. Entries for ${esc(m.name)} are gathered from published sources and appear here after review by a pharmacologist.</p>`}
</div>${fig || waitingMark(m.id)}</div></div>`;
  const studies = secs.map(([key, heading, why, its], i) => sec(key, heading, its.length, why,
    (key === "dose" ? `<p class="dim">Each figure is the dose one trial gave its own volunteers, in a clinic with staff present. None of them is a recommendation for anyone else.</p>` : "")
    + its.map(([it, idx]) => entryHtml(it, entryId(key, idx))).join("\n"), i === 0 && !P)).join("\n");
  const plain = plainBlock(m, P);
  const body = `${hero}<div class="sheet page"><div class="wrap">
${plain}
<div class="grid2"${plain ? ' style="margin-top:44px"' : ""}>${dosePanel(m)}${helpPanel}</div>
${lineage.length ? `<section class="lineage" id="lineage"><p class="kicker">Lineage</p><h2>Traditional and ceremonial use</h2><p class="dim">As recorded by the people who studied it, in their words where quoted. Kept apart from research and risk.</p>${lineage.map(([it, idx]) => entryHtml(it, entryId("lineage", idx))).join("")}</section>` : ""}
${n ? `<section class="studies" aria-labelledby="studies-h"><h2 id="studies-h">${plain ? "Show me the studies" : "What the sources say"} <span class="mono">${n} entries</span></h2>${tiles}${studies}</section>`
    : `<section class="studies"><h2>Nothing published yet</h2><p>No entry for ${esc(m.name)} has passed review, so none is shown. The dose links above are kept by harm-reduction services and are current now. To see how ${esc(m.name)} connects to the rest of the Atlas, <a href="explore.html#n-${m.id}">find it on the map</a>.</p></section>`}
</div></div>`;
  write(`${m.id}.html`, page(`${m.id}.html`, m.name, body, { full: true, description: `${m.name}: what it is, risks, research, and where to find dose information.` }));
  built.push({ id: m.id, name: m.name, entries: n, published: nPub, researched: nPub > 0 || (PREVIEW && researched), group: m.group });
  total += nPub;
}

// Codex index: a family graph, then the list.
const groups = (d.groups || []).map((g) => ({ g, kids: built.filter((b) => b.group === g.id) })).filter((x) => x.kids.length);
function familyGraph() {
  let y = 30, out = "";
  for (const { g, kids } of groups) {
    const bottom = y + (kids.length - 1) * 34, gy = (y + bottom) / 2;
    kids.forEach((k, i) => {
      const ky = y + i * 34;
      out += `<path class="edge" d="M330 ${gy} C 450 ${gy}, 440 ${ky}, 560 ${ky}"/>`;
      out += `<a href="${k.id}.html"><g class="node${k.researched ? "" : " off"}"><circle cx="560" cy="${ky}" r="7"/><text x="580" y="${ky + 5}">${esc(k.name)}${k.researched ? "" : `<tspan class="sub"> · being researched</tspan>`}</text></g></a>`;
    });
    out += `<g class="node fam"><circle cx="320" cy="${gy}" r="10"/><text x="300" y="${gy + 6}" text-anchor="end">${esc(g.name)}</text></g>`;
    y = bottom + 52;
  }
  return `<svg class="graph wide" viewBox="0 0 1000 ${y - 10}" role="img" aria-label="Compounds by chemical family">${out}</svg>`;
}
const codexList = `<ul class="stations list-alt">${groups.map(({ g, kids }) => `<li><span class="t">${esc(g.name)}</span>${kids.map((b) => `<a href="${b.id}.html">${esc(b.name)}</a>${b.researched ? "" : ` <span class="dim">(being researched)</span>`}`).join(", ")}</li>`).join("")}</ul>`;
write("codex.html", page("codex.html", "Codex", `<div class="intro"><p class="kicker">Reference</p><h1>Codex</h1>
<p class="lede">One compound at a time: what it is, where it comes from, what the research reports, the risks, and where to find dose information. Tap a section to open it, and tap Source to see where an entry comes from.</p>
<p><a href="explore.html">See them all on the map</a>, with the threads between them.</p></div>
<section class="band">${familyGraph()}${codexList}</section>`));
write("atlas.html", page("codex.html", "Codex", `<div class="intro"><h1>This page has moved</h1><p><a href="codex.html">Go to the Codex</a>.</p></div>`));

// ---------------------------------------------------------------- the Atlas: Before / During / After
const STATIONS = [
  { t: "T−30d", phase: "before", id: "whether", title: "Whether at all", text: "Why prepare, whether at all, your intention, your health and medications, and what you actually have." },
  { t: "T−7d", phase: "before", id: "arrangements", title: "Arrangements", text: "How much is a dose, who knows your plan, a sitter or facilitator, your space, the day after." },
  { t: "T−24h", phase: "before", id: "last-checks", title: "Last checks", text: "Sleep, food, and a last look at the plan." },
  { t: "The day", phase: "during", id: "the-day", title: "On the day", text: "Staying safe on your own, when it gets hard, when to call, and what a sitter does.", day: true },
  { t: "T+24h", phase: "after", id: "after", title: "After", text: "Rest, write it down, hold off on big decisions." },
  { t: "T+30d", phase: "after", id: "settling", title: "Settling", text: "What held, six areas of life one at a time, keeping track, and when to get support." },
];
const PHASES = [["before", "Before", "Preparations for departure"], ["during", "During", "On the day"], ["after", "After", "Integration"]];
const pathSec = Object.fromEntries([...(d.paths?.sections || []), ...(pathsDoc.sections || [])].map((s) => [s.name, s]));

function atlasGraph() {
  const X = [90, 250, 410, 570, 740, 900], Y = 140;
  let out = `<text class="phase" x="70" y="40">Before</text><text class="phase" x="570" y="40" text-anchor="middle">During</text><text class="phase" x="720" y="40">After</text>`;
  out += `<line class="edge" x1="${X[0]}" y1="${Y}" x2="${X[5]}" y2="${Y}"/>`;
  for (const [i, href, label] of [[1, "codex.html", "Look up your compound"], [3, "help.html", "Help now"], [5, "frameworks.html", "Frameworks"]]) {
    out += `<path class="edge" d="M${X[i]} ${Y} L${X[i]} ${Y + 96}"/>`;
    out += `<a href="${href}"><g class="node fam"><circle cx="${X[i]}" cy="${Y + 104}" r="8"/><text x="${X[i] + (i === 5 ? -16 : 16)}" y="${Y + 109}"${i === 5 ? ' text-anchor="end"' : ""}>${label}</text></g></a>`;
  }
  STATIONS.forEach((s, i) => {
    out += `<a href="${s.phase}.html#${s.id}"><g class="node${s.day ? " day" : ""}"><circle cx="${X[i]}" cy="${Y}" r="${s.day ? 12 : 9}"/>
<text class="t" x="${X[i]}" y="${Y - 26}" text-anchor="middle">${s.t}</text><text x="${X[i]}" y="${Y + 36}" text-anchor="middle">${esc(s.title)}</text></g></a>`;
  });
  return `<svg class="graph wide" viewBox="0 0 1000 270" role="img" aria-label="The Atlas: six steps from Before through During to After">${out}</svg>
<ol class="stations list-alt">${STATIONS.map((s) => `<li><a href="${s.phase}.html#${s.id}"><span class="t">${s.t}</span><strong>${esc(s.title)}</strong></a><br><span class="dim">${esc(s.text)}</span></li>`).join("")}</ol>`;
}

for (const [file, label, title] of PHASES) {
  const items = indexed(pathSec[file]?.items);
  total += items.filter(([it]) => published(it)).length;
  const stations = STATIONS.filter((s) => s.phase === file);
  const body = `<div class="intro"><p class="kicker"><a href="index.html">Atlas</a> · ${label}</p><h1>${esc(title)}</h1>
<p class="lede">Written for someone doing this on their own, with notes for when someone is with you. Open each step in turn.</p></div>
<div class="sheet" style="padding:8px clamp(16px,3vw,32px) 12px">${stations.map((s, i) => { const its = items.filter(([it]) => it.station === s.id);
    return sec(s.id, `${s.t}  ${s.title}`, its.length || "", s.text, its.length ? its.map(([it, idx]) => entryHtml(it, entryId("", idx))).join("") : `<p class="empty">The guidance for this step is being written and has not passed review yet.</p>`, i === 0); }).join("")}</div>
<section class="band" style="margin-top:36px"><p>Compound-specific notes are on each <a href="codex.html">Codex</a> page. For the people around you, see <a href="supporters.html">For family and supporters</a>. If you are considering a facilitator, see <a href="vetting-a-facilitator.html">Choosing a facilitator</a>. To notice change over time, see <a href="outcome-tracking.html">Keeping track of integration</a>. If something is going wrong, see <a href="help.html">Help now</a>.</p></section>`;
  write(`${file}.html`, page(`${file}.html`, title, body));
}

// ---------------------------------------------------------------- scope pages (D7, D13)
// Pages beside the three paths. Each has its own steps; an item renders only under a step
// listed here, exactly as path items render only under STATIONS.
const SCOPE_PAGES = [
  { file: "supporters", title: "For family and supporters",
    lede: "For partners, family and friends of someone who is preparing, in the middle of it, or afterwards. Open each part in turn.",
    stations: [
      { id: "planning", title: "If they tell you beforehand", text: "Listening, being the person who knows the plan, and whether to sit for them." },
      { id: "if-it-goes-wrong", title: "If they contact you during it", text: "What to do first, and where to send them." },
      { id: "afterwards", title: "Afterwards", text: "Listening, patience, practical help, and when it needs more than you." },
      { id: "yourself", title: "Looking after yourself", text: "Your own limits, and what this page does not cover." },
    ] },
  { file: "vetting-a-facilitator", title: "Choosing a facilitator",
    lede: "For anyone considering a therapist, guide, retreat or ceremony. Introspectra does not recommend or refer to providers; this page gives questions to ask and signs to watch for. Open each part in turn.",
    band: `Your own preparation is in <a href="before.html">Before</a>. If something is going wrong, see <a href="help.html">Help now</a>.`,
    stations: [
      { id: "before-you-agree", title: "Before you agree", text: "Why the choice matters, and taking your time over it." },
      { id: "questions", title: "Questions to ask", text: "Their background, your health, the day itself, touch, and afterwards." },
      { id: "warning-signs", title: "Warning signs", text: "Pressure, secrecy, special status, and sexual contact." },
      { id: "if-something-went-wrong", title: "If something went wrong", text: "What to do first, and where to go from here." },
      { id: "limits", title: "What this page does not cover", text: "Referrals, licensing, the law and amounts." },
    ] },
  { file: "outcome-tracking", title: "Keeping track of integration",
    lede: "Two short questionnaires from published research, for noticing over weeks and months what you are doing to integrate an experience and how integrated you feel. Nothing on this page collects or stores your answers. Open each part in turn.",
    band: `The six areas of integration are on the <a href="after.html">After</a> path. If something is going wrong, see <a href="help.html">Help now</a>.`,
    stations: [
      { id: "what-these-are", title: "What these are", text: "Two questionnaires, what their authors mean by integration, and reuse terms." },
      { id: "doing", title: "What you have been doing", text: "The Integration Engagement Scale: Reflection and Application." },
      { id: "feeling", title: "How it feels now", text: "The Experienced Integration Scale: Settled, Harmonized and Improved." },
      { id: "answering", title: "Answering", text: "The instructions, and how answers are given." },
      { id: "reading", title: "Reading the result", text: "What a score means, what it does not, and how the scales were tested." },
      { id: "limits", title: "What this page does not do", text: "Pass marks, diagnosis, and where to turn instead." },
    ] },
];
for (const sp of SCOPE_PAGES) {
  const items = indexed(pathSec[sp.file]?.items);
  total += items.filter(([it]) => published(it)).length;
  const body = `<div class="intro"><p class="kicker"><a href="index.html">Atlas</a> · ${esc(sp.title)}</p><h1>${esc(sp.title)}</h1>
<p class="lede">${esc(sp.lede)}</p></div>
<div class="sheet" style="padding:8px clamp(16px,3vw,32px) 12px">${sp.stations.map((s, i) => { const its = items.filter(([it]) => it.station === s.id);
    return sec(s.id, s.title, its.length || "", s.text, its.length ? its.map(([it, idx]) => entryHtml(it, entryId("", idx))).join("") : `<p class="empty">The guidance for this part is being written and has not passed review yet.</p>`, i === 0); }).join("")}</div>
<section class="band" style="margin-top:36px"><p>${sp.band || `The person's own steps are in <a href="before.html">Before</a>, <a href="during.html">During</a> and <a href="after.html">After</a>. If something is going wrong, see <a href="help.html">Help now</a>.`}</p></section>`;
  write(`${sp.file}.html`, page(`${sp.file}.html`, sp.title, body));
}

// ---------------------------------------------------------------- Frameworks
const fwSecs = (d.frameworks?.sections || []).filter((s) => s.name !== "Queued")
  .map((s) => ({ ...s, rows: indexed(s.items, published) })).filter((s) => s.rows.length);
total += fwSecs.reduce((a, s) => a + s.rows.length, 0);
write("frameworks.html", page("frameworks.html", "Frameworks", `<div class="intro"><p class="kicker">Ideas</p><h1>Frameworks</h1>
<p class="lede">The ideas people use to prepare for and make sense of these experiences: where each came from, and what its authors claim for it. Tap a framework to open it.</p></div>
<div class="sheet" style="padding:8px clamp(16px,3vw,32px) 12px">${fwSecs.length ? fwSecs.map((s, i) => sec(slug(s.name), s.name, s.rows.length, "", s.rows.map(([it, idx]) => entryHtml(it, entryId(slug(s.name), idx))).join("\n"), i === 0)).join("\n")
  : `<p class="empty">Nothing in Frameworks has passed review yet.</p>`}</div>`));

// ---------------------------------------------------------------- Taxonomy
const measured = [];
for (const m of MOLS) for (const it of (m.sections.nature || []).filter(published)) {
  const r = /([\d.]+)\s*[–-]\s*([\d.]+)\s*mg\/g/.exec(it.value || "");
  if (r && it.kind === "fungus") measured.push({ name: it.label, lo: +r[1], hi: +r[2], it });
}
measured.sort((a, b) => b.hi - a.hi);
const maxHi = measured.length ? Math.max(...measured.map((x) => x.hi)) : 1;
// The bars draw ranges already published, as stated in each reviewed entry; nothing is computed.
const bars = measured.length ? `<svg class="graph" viewBox="0 0 1000 ${measured.length * 40 + 20}" role="img" aria-label="Measured psilocybin ranges by species, highest first">
${measured.map((x, i) => { const y = 22 + i * 40, x0 = 340 + (x.lo / maxHi) * 560, x1 = 340 + (x.hi / maxHi) * 560;
    return `<text x="320" y="${y + 6}" text-anchor="end" font-style="italic">${esc(x.name)}</text><line class="edge" x1="340" y1="${y}" x2="900" y2="${y}"/><line x1="${x0}" y1="${y}" x2="${Math.max(x1, x0 + 2)}" y2="${y}" stroke="#FF6B57" stroke-width="8" stroke-linecap="round"/><text class="sub" x="${x1 + 12}" y="${y + 5}">${x.lo}–${x.hi}</text>`; }).join("")}</svg>` : "";
const genera = d.taxonomy?.genera || [];
write("taxonomy.html", page("taxonomy.html", "Taxonomy", `<div class="intro"><p class="kicker">Organisms</p><h1>Taxonomy</h1>
<p class="lede">The organisms, by accepted name. Being in a genus is not evidence that a species contains anything; only a measurement is.</p></div>
${measured.length ? `<section class="band"><h2>Measured psilocybin content</h2>
<p class="dim">Milligrams per gram of dried mushroom, as each source reports it, highest first. Each bar runs from the lowest to the highest value found. Strength varies widely inside a species: a name does not predict it.</p>
${bars}${sec("measured-sources", "Sources for these ranges", measured.length, "", measured.map((x) => entryHtml(x.it)).join(""), false)}</section>` : ""}
<section class="band"><h2>Species by genus</h2><p class="dim">${esc(d.taxonomy?.note || "")}</p>
${genera.map((g, i) => sec(slug(g.name), g.name, (g.species || []).length, "", (g.species || []).map((s) => `<div class="entry"><p><i>${esc(s.accepted_name || s.name)}</i> ${esc(s.authority || "")}</p>
${s.synonyms?.length ? `<p class="dim">Also published as ${s.synonyms.map((x) => `<i>${esc(x)}</i>`).join(", ")}</p>` : ""}
${s.source?.url ? `<details class="src"><summary>Source</summary><p><a href="${esc(s.source.url)}">${esc(s.source.label)}</a></p></details>` : ""}</div>`).join(""), i === 0)).join("")}</section>`));

// ---------------------------------------------------------------- Help (fixed text, never generated, never scripted)
const HELP_CHECKED = "2026-12-01";
write("help.html", page("help.html", "Help now", `<div class="intro"><h1>Help now</h1>
<p class="lede">Answer the first question that fits. These are fixed answers, checked against each service's own site.</p></div>
<div class="urgent"><h2>Is anyone unconscious, not breathing, having a seizure or chest pain, very hot, or in danger?</h2>
<p class="big">Call 911.</p><p>Stay with them. Tell the dispatcher what was taken, if you know.</p></div>
<details class="q"><summary>Worried about a substance, a reaction or a combination, and it is not an emergency</summary><div>
<p class="big">Poison Help: <a href="tel:18002221222">1-800-222-1222</a></p>
<p>Free and confidential, and it connects you to your local poison center. If the person is unconscious or has trouble breathing, call 911 instead.</p>
<p class="mono dim"><a href="https://poisonhelp.hrsa.gov/">poisonhelp.hrsa.gov</a> · checked ${HELP_CHECKED}</p></div></details>
<details class="q"><summary>Having a hard time during or after a psychedelic experience</summary><div>
<p class="big">Fireside Project: call or text <a href="tel:16234737433">62-FIRESIDE (623-473-7433)</a></p>
<p>Free, confidential peer support during or after a psychedelic experience, any day from 11 a.m. to 11 p.m. Pacific time. It is peer support, not medical help: for an emergency, call 911.</p>
<p class="mono dim"><a href="https://firesideproject.org/support-line">firesideproject.org/support-line</a> · checked ${HELP_CHECKED}</p></div></details>
<details class="q"><summary>Thinking about suicide, or in emotional crisis</summary><div>
<p class="big">Call or text <a href="tel:988">988</a></p>
<p>The 988 Suicide &amp; Crisis Lifeline, 24 hours a day, or chat at <a href="https://988lifeline.org">988lifeline.org</a>. For Spanish, press 2.</p>
<p class="mono dim"><a href="https://www.samhsa.gov/mental-health/988">samhsa.gov/mental-health/988</a> · checked ${HELP_CHECKED}</p></div></details>
${PREVIEW ? `<details class="q"><summary>I am on my own and it is getting hard</summary><div>${DRAFT}
<p>Stay where you are. Lie down somewhere comfortable, change or turn off the music, open a window, and breathe slowly. Remind yourself what you took and when: it will wear off. Call or text the Fireside Project on <a href="tel:16234737433">62-FIRESIDE</a>, or call the person who knows your plan. If anything in the first question applies, call 911.</p></div></details>` : ""}
<details class="q"><summary>It has been days or weeks, and something still is not right</summary><div>
<p>Unusual fear, memories that are new and distressing, or feeling detached from yourself or the world can need more than time. Talk to a doctor or a licensed therapist, and say what you took and when. If it becomes a crisis, call or text 988.</p></div></details>
${(() => {
  // Unit 5f: the sourced directory in data/paths.json (section "help"). Each card was read on the
  // service's own page on its "retrieved" date. Production shows reviewed cards only.
  const items = indexed(pathSec.help?.items);
  total += items.filter(([it]) => published(it)).length;
  if (!items.length) return "";
  const groups = [["emergency", "Emergency"], ["poisoning", "Poisoning"], ["psychedelic-support", "During or after a psychedelic experience"],
    ["suicide-crisis", "Suicide and emotional crisis"], ["treatment-referral", "Finding treatment"]];
  return `<section style="margin-top:28px"><h2>Directory</h2><p class="dim">Each entry was checked on the service's own site on the date shown under Source.</p>
${groups.map(([id, t]) => { const its = items.filter(([it]) => it.station === id); return its.length ? sec("dir-" + id, t, its.length, "", its.map(([it, idx]) => entryHtml(it, entryId("", idx))).join(""), false) : ""; }).join("")}</section>`;
})()}
<p class="dim" style="margin-top:28px">These services are in the United States. Introspectra is not a crisis service and does not monitor this page.</p>`, { script: false }));

// ---------------------------------------------------------------- Alliance
write("alliance.html", page("alliance.html", "Alliance", `<div class="intro"><p class="kicker">Community</p><h1>Alliance</h1>
<p class="lede">A community for preparation and integration, and a register of coaches who work to a published standard.</p></div>
<div class="tiles"><div class="tile"><strong>Not open yet</strong><span>The forum opens once trained moderators and a written crisis plan are in place.</span></div>
<div class="tile"><strong>Monthly</strong><span>Drop-ins are the community until then.</span></div>
<div class="tile"><strong>Pseudonyms</strong><span>Welcome. No real name is required.</span></div></div>
<section class="band" style="margin-top:28px"><h2>How it will work</h2>
<p>A moderated forum with channels and live chat, open by approval. Three rules hold everywhere: no sourcing, no individual dosing advice, and no soliciting clients.</p>
<p>Credentialed coaches will be listed here with the date of their credential and what it covers.</p>
<p>If you need support now, see <a href="help.html">Help now</a>.</p></section>`));

// ---------------------------------------------------------------- the map (explore.html)
// Laid out here, at build time, so the picture and every link exist without JavaScript. Rings,
// from the centre out: the three paths, the frameworks, the compounds by group, the organisms.
const R = { path: 122, fw: 262, mol: 492, prep: 600, org: [690, 738] };
const polar = (r, deg) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
const f1 = (x) => Math.round(x * 10) / 10;
const GROUP_ORDER = ["lysergamides", "tryptamines", "other", "dissociatives", "empathogens", "phenethylamines"];
const WITHIN = { tryptamines: ["psilocybin", "5-meo-dmt", "dmt"], other: ["harmaline", "ibogaine", "muscimol"], phenethylamines: ["2c-b", "mescaline"] };
const FW_ANGLE = { "f-set-and-setting": -90, "f-mystical-type-experience": 12, "f-integration": 128, "f-grofs-cartography-of-the-psyche": 205 };
const PATH_ANGLE = { "p-before": -150, "p-during": -30, "p-after": 90 };

function layout(gr) {
  const N = gr.nodes, pos = new Map(), ang = new Map();
  const nb = new Map([...N.keys()].map((k) => [k, new Set()]));
  for (const e of gr.edges) { nb.get(e.a)?.add(e.b); nb.get(e.b)?.add(e.a); }
  for (const [id, a] of Object.entries(PATH_ANGLE)) if (N.has(id)) { pos.set(id, polar(R.path, a)); ang.set(id, a); }
  const fws = [...N.values()].filter((n) => n.kind === "framework");
  fws.forEach((n, i) => { const a = FW_ANGLE[n.id] ?? (-90 + (i * 360) / fws.length); pos.set(n.id, polar(R.fw, a)); ang.set(n.id, a); });

  // Satellites: organisms hang from the compound they were measured for, or from a preparation.
  const mols = [...N.values()].filter((n) => n.kind === "molecule");
  const preps = [...N.values()].filter((n) => n.kind === "preparation");
  const anchorOf = new Map();
  for (const p of preps) { const m = [...nb.get(p.id)].find((x) => N.get(x)?.kind === "molecule"); if (m) anchorOf.set(p.id, m); }
  for (const o of [...N.values()].filter((n) => n.kind === "organism")) {
    const ms = [...nb.get(o.id)].filter((x) => N.get(x)?.kind === "molecule");
    const ps = [...nb.get(o.id)].filter((x) => N.get(x)?.kind === "preparation");
    anchorOf.set(o.id, ms[0] || (ps[0] && anchorOf.get(ps[0])) || null);
  }
  const sats = (mid) => [...anchorOf.entries()].filter(([, a]) => a === mid).map(([k]) => k);
  const ordered = [];
  for (const g of [...GROUP_ORDER, ...new Set(mols.map((m) => m.group))].filter((g, i, a) => a.indexOf(g) === i)) {
    const inG = mols.filter((m) => m.group === g);
    const w = WITHIN[g] || [];
    inG.sort((a, b) => ((w.indexOf(a.id) + 1 || 99) - (w.indexOf(b.id) + 1 || 99)));
    if (inG.length) ordered.push({ g, ms: inG });
  }
  const weight = (m) => Math.max(1, 0.38 * sats(m.id).filter((s) => N.get(s).kind === "organism").length);
  const GAP = 0.75;
  const units = ordered.reduce((a, { ms }) => a + ms.reduce((b, m) => b + weight(m), 0) + GAP, 0);
  const per = 360 / units;
  let a = 0;
  const arcs = [];
  for (const { g, ms } of ordered) {
    const start = a;
    for (const m of ms) { const w = weight(m) * per; ang.set(m.id, a + w / 2); a += w; }
    arcs.push({ g, from: start, to: a });
    a += GAP * per;
  }
  // Rotate so the tryptamines sit at the top of the ring.
  const t = arcs.find((x) => x.g === "tryptamines");
  const rot = t ? -90 - (t.from + t.to) / 2 : -90;
  for (const m of mols) { ang.set(m.id, ang.get(m.id) + rot); pos.set(m.id, polar(R.mol, ang.get(m.id))); }
  for (const x of arcs) { x.from += rot; x.to += rot; }
  for (const p of preps) {
    const m = anchorOf.get(p.id), base = m ? ang.get(m) : 0;
    ang.set(p.id, base + 3); pos.set(p.id, polar(R.prep, base + 3));
  }
  const STEP = 5.4;
  for (const m of mols) {
    const os = sats(m.id).filter((s) => N.get(s).kind === "organism").sort();
    os.forEach((o, i) => {
      const deg = ang.get(m.id) + (i - (os.length - 1) / 2) * STEP;
      ang.set(o, deg); pos.set(o, polar(R.org[os.length > 4 ? i % 2 : 0], deg));
    });
  }
  // Anything left (an organism with no compound on the map) goes on the outer ring at the end.
  let spare = 0;
  for (const n of N.values()) if (!pos.has(n.id)) { const deg = 180 + spare++ * STEP; ang.set(n.id, deg); pos.set(n.id, polar(R.org[0], deg)); }
  return { pos, ang, arcs, nb };
}

// Genus is abbreviated on the map only where another organism of the same genus is shown.
function mapLabel(n, all) {
  if (n.kind !== "organism") return n.label;
  const genus = n.label.split(" ")[0];
  const same = [...all.values()].filter((x) => x.kind === "organism" && x.label.split(" ")[0] === genus).length;
  return same > 1 ? n.label.replace(/^(\w)\w+ /, "$1. ") : n.label;
}
const KIND_NAME = { molecule: "Compound", organism: "Organism", framework: "Framework", path: "Path", preparation: "Preparation" };
const EDGE_ORDER = ["combination", "compared", "organism", "family", "group", "framework", "path", "practice", "related"];
const firstSentences = (s, max = 240) => {
  const parts = String(s || "").match(/[^.!?]+[.!?]+(\s|$)/g) || [String(s || "")];
  let out = "";
  for (const p of parts) { if ((out + p).length > max && out) break; out += p; }
  return out.trim();
};

function nodeCard(n, gr, L) {
  const kicker = n.kind === "molecule" ? `Compound${n.groupName ? ` · ${n.groupName}` : ""}`
    : n.kind === "organism" ? `Organism${n.kingdom ? ` · ${n.kingdom}` : ""}` : KIND_NAME[n.kind] || n.kind;
  let one = "";
  if (n.kind === "molecule") {
    const P = PLAIN[n.id];
    if (P?.one_line) one = `<p class="one">${esc(P.one_line)}</p>${DRAFT}`;
    else if (n.researched) one = n.mol.aka ? `<p class="one">${esc(n.mol.aka)}</p>` : "";
    else one = `<p class="one waiting">Being researched. Its entries appear after review.</p>`;
  } else if (n.kind === "path") {
    one = `<p class="one">${esc(STATIONS.filter((s) => "p-" + s.phase === n.id).map((s) => s.text).join(" "))}</p>`;
  } else if (n.kind === "organism") {
    one = n.cards.slice(0, 2).map((c) => `<p class="said">${published(c.item) ? "" : DRAFT + "<br>"}${esc(c.item.value)}</p>`).join("");
  } else if (n.cards[0]) {
    const c = n.cards[0].item;
    one = `<p class="said">${published(c) ? "" : DRAFT + "<br>"}${esc(firstSentences(c.value))}</p>`;
  }
  const es = gr.edges.filter((e) => e.a === n.id || e.b === n.id)
    .sort((x, y) => EDGE_ORDER.indexOf(x.type) - EDGE_ORDER.indexOf(y.type));
  const lis = es.map((e) => {
    const other = gr.nodes.get(e.a === n.id ? e.b : e.a);
    const b = e.bases[0] || {};
    const r = b.ref ? resolveRef(model, b.ref, MOLS) : null;
    const more = e.bases.length > 1 ? ` (and ${e.bases.length - 1} more)` : "";
    return `<li><a class="to" href="#n-${other.id}" data-to="${other.id}">${esc(other.full || other.label)}</a><span class="why${e.negative ? " neg" : ""}">${esc(b.text || "")}${more}${r ? ` · <a href="${r.href}">the entry</a>` : ""}</span></li>`;
  }).join("");
  const deeper = { molecule: `Open the ${esc(n.label)} page`, organism: "Read the measurement", framework: "Read the framework", path: `Open ${esc(n.label)}`, preparation: "Read the entry" }[n.kind] || "Open";
  return `<article class="ncard sheet" id="n-${n.id}" data-node="${n.id}"><p class="kicker">${esc(kicker)}</p><h3>${n.kind === "organism" ? `<i>${esc(n.label)}</i>` : esc(n.full || n.label)}</h3>
${one}${lis ? `<h4>Connected to</h4><ul>${lis}</ul>` : ""}<p class="deeper"><a href="${n.href}">${deeper}</a></p></article>`;
}

function mapSvg(gr, L, { id = "map", interactive = true } = {}) {
  const { pos, arcs } = L;
  const N = gr.nodes;
  const p = (k) => pos.get(k);
  let defs = "", edges = "", nodes = "", deco = "";
  // Glyphs: the reviewed structure drawings, by reference.
  const glyphs = new Map();
  for (const n of N.values()) if (n.kind === "molecule") { const f = structureFile(n.mol); if (f) glyphs.set(n.id, f); }
  // Rings and group arcs.
  deco += `<circle class="ring" r="${R.path}"/><circle class="ring" r="${R.fw}"/><circle class="ring" r="${R.mol}"/><circle class="ring r2" r="${R.org[0]}"/>`;
  const AR = R.mol - 84;
  for (const a of arcs) {
    const g = (d.groups || []).find((x) => x.id === a.g);
    if (!g) continue;
    const mid = (a.from + a.to) / 2, norm = ((mid % 360) + 360) % 360, bottom = norm > 0 && norm < 180;
    const [x1, y1] = polar(AR, bottom ? a.to : a.from), [x2, y2] = polar(AR, bottom ? a.from : a.to);
    const large = Math.abs(a.to - a.from) > 180 ? 1 : 0;
    defs += `<path id="arc-${a.g}" d="M${f1(x1)} ${f1(y1)}A${AR} ${AR} 0 ${large} ${bottom ? 0 : 1} ${f1(x2)} ${f1(y2)}"/>`;
    deco += `<text class="arc"><textPath href="#arc-${a.g}" startOffset="50%" text-anchor="middle">${esc(g.name)}</textPath></text>`;
  }
  for (const e of gr.edges) {
    const [ax, ay] = p(e.a), [bx, by] = p(e.b);
    const ka = N.get(e.a).kind, kb = N.get(e.b).kind;
    const k = ka === "molecule" && kb === "molecule" ? 0.42 : (ka === "organism" || kb === "organism") ? 0.96 : 0.7;
    const cx = ((ax + bx) / 2) * k, cy = ((ay + by) / 2) * k;
    edges += `<path class="edge e-${e.type}${e.negative ? " neg" : ""}" data-a="${e.a}" data-b="${e.b}" d="M${f1(ax)} ${f1(ay)}Q${f1(cx)} ${f1(cy)} ${f1(bx)} ${f1(by)}"/>`;
  }
  for (const n of N.values()) {
    const [x, y] = p(n.id);
    const deg = L.ang.get(n.id) ?? 0;
    const deg360 = ((deg % 360) + 360) % 360;
    const conn = L.nb.get(n.id)?.size || 0;
    const label = mapLabel(n, N);
    let g = "";
    if (n.kind === "molecule") {
      g = `<circle class="halo" r="60" style="animation-delay:-${(hash(n.id) % 70) / 10}s"/><circle class="lens" r="50"/>`
        + (glyphs.has(n.id) ? `<image href="${glyphs.get(n.id)}" x="-46" y="-33" width="92" height="66"/>` : markRings(n.id, 16))
        + `<text class="lbl" y="88" text-anchor="middle" font-size="30">${esc(label)}</text>`
        + (n.researched ? "" : `<text class="sub" y="110" text-anchor="middle" font-size="14">being researched</text>`)
        + `<circle class="hit" r="62"/>`;
    } else if (n.kind === "organism") {
      const left = deg360 > 90 && deg360 < 270;
      const rot = left ? deg + 180 : deg;
      const shape = n.kingdom === "fungus" ? `<circle class="dot" r="7"/>` : n.kingdom === "animal" ? `<path class="dot" d="M0 -8L7 5H-7Z"/>` : `<rect class="dot" x="-5.5" y="-5.5" width="11" height="11" transform="rotate(45)"/>`;
      g = `${shape}<text class="lbl" transform="rotate(${f1(rot)})" x="${left ? -16 : 16}" y="7" text-anchor="${left ? "end" : "start"}" font-size="22">${esc(label)}</text><circle class="hit" r="16"/>`;
    } else if (n.kind === "framework") {
      g = `<circle class="dot" r="17"/><circle class="core" r="5"/><text class="lbl" y="44" text-anchor="middle" font-size="25">${esc(label)}</text><circle class="hit" r="26"/>`;
    } else if (n.kind === "path") {
      g = `<circle class="dot" r="15"/><text class="lbl" y="${n.id === "p-after" ? 48 : -26}" text-anchor="middle" font-size="27">${esc(label)}</text><circle class="hit" r="24"/>`;
    } else {
      g = `<circle class="dot" cx="-7" r="14"/><circle class="dot" cx="7" r="14"/><text class="lbl" y="42" text-anchor="middle" font-size="25">${esc(label)}</text><circle class="hit" r="24"/>`;
    }
    const aria = `${n.full || n.label}, ${KIND_NAME[n.kind].toLowerCase()}${n.kind === "molecule" && !n.researched ? ", being researched" : ""}. ${conn} connection${conn === 1 ? "" : "s"}.`;
    nodes += `<a href="#n-${n.id}" class="node n-${n.kind}${n.kind === "molecule" && !n.researched ? " waiting" : ""}" data-id="${n.id}" aria-label="${esc(aria)}" transform="translate(${f1(x)} ${f1(y)})">${g}</a>`;
  }
  const vb = 1010;
  return `<svg class="map" id="${id}" viewBox="${-vb} ${-vb} ${vb * 2} ${vb * 2}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Map of the Atlas: compounds, the organisms they were measured in, frameworks and paths, with the threads between them">
<defs>${defs}</defs><g class="deco" aria-hidden="true">${deco}</g><g class="edges" aria-hidden="true">${edges}</g><g class="nodes">${nodes}</g></svg>`;
}

const L = layout(GRAPH);
// A teaser of the map for the home page: dots and threads only, no labels.
function teaserSvg() {
  let s = "";
  for (const e of GRAPH.edges) { const [ax, ay] = L.pos.get(e.a), [bx, by] = L.pos.get(e.b); s += `<line x1="${Math.round(ax)}" y1="${Math.round(ay)}" x2="${Math.round(bx)}" y2="${Math.round(by)}"/>`; }
  for (const n of GRAPH.nodes.values()) { const [x, y] = L.pos.get(n.id); const c = { molecule: "m", framework: "f", path: "p" }[n.kind] || ""; s += `<circle${c ? ` class="${c}"` : ""} cx="${Math.round(x)}" cy="${Math.round(y)}" r="${n.kind === "molecule" ? 16 : n.kind === "organism" ? 6 : 11}"/>`; }
  return `<svg class="teaser" viewBox="-840 -840 1680 1680" aria-hidden="true">${s}</svg>`;
}

{
  const N = GRAPH.nodes;
  const KIND_ORDER = ["molecule", "preparation", "framework", "path", "organism"];
  const cards = [...N.values()].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (b.researched === true) - (a.researched === true))
    .map((n) => nodeCard(n, GRAPH, L)).join("\n");
  const legend = [["e-family", "same chemical family"], ["e-group", "same group"], ["e-compared", "compared in one study"], ["e-combination", "combined in a preparation"],
    ["e-organism", "measured in"], ["e-organism neg", "tested, not detected"], ["e-framework", "framework or path"]];
  const counts = KIND_ORDER.map((k) => [k, [...N.values()].filter((n) => n.kind === k).length]).filter(([, c]) => c);
  const body = `<div class="wrap explore-head"><div><p class="kicker">The map</p><h1>Everything, connected</h1></div>
<p>${counts.map(([k, c]) => `${c} ${KIND_NAME[k].toLowerCase()}${c === 1 ? "" : k === "molecule" ? "s" : "s"}`).join(" · ")}, and ${GRAPH.edges.length} threads. Every thread is there because an entry or the Atlas's own grouping says so. Choose a point and follow where it leads.</p></div>
<div class="stage" id="stage"><div class="moire" aria-hidden="true"></div>
${mapSvg(GRAPH, L)}
<ul class="legend" aria-label="What the threads mean">${legend.map(([c, t]) => `<li><svg viewBox="0 0 30 8" aria-hidden="true"><path class="edge ${c.replace(/(\S+)/g, (x) => x)}" d="M1 4H29" style="stroke-dasharray:${c === "e-group" ? "1 5" : c.includes("neg") ? "5 5" : "none"};stroke:${/compared|combination/.test(c) ? "#FF6B57" : /family|group/.test(c) ? "#3CC4B4" : /framework/.test(c) ? "#E6F05A" : "#F1EADB"};stroke-width:${c === "e-combination" ? 3 : 1.6};opacity:.9"/></svg>${t}</li>`).join("")}</ul>
</div>
<div class="wrap index" id="index"><h2>Every point on the map</h2><p class="dim">The same map as a list. Each card says what it is, what it connects to and why, and where to read more.</p>
<div class="cards">${cards}</div></div>`;
  write("explore.html", page("explore.html", "The map", body, { full: true, description: "A map of the Atlas: compounds, the organisms they were measured in, frameworks and the paths, with the threads between them." }));
}

// ---------------------------------------------------------------- the guided flow (flow.html)
// Practice tier, draft: previews only. Production gets the four doors, each straight to its page.
const DOORS = [
  { id: "considering", title: "I'm thinking about it", blurb: "Whether at all, how to prepare, and what to have in place first.", href: "before.html" },
  { id: "now", title: "It's happening now", blurb: "Who to call, in order. Fixed answers, checked against each service.", href: "help.html" },
  { id: "after", title: "It happened and I'm still processing it", blurb: "Rest, writing it down, and making sense of it over the weeks after.", href: "after.html" },
  { id: "someone", title: "Someone I care about", blurb: "For partners, family and friends: before, during and after.", href: "supporters.html" },
];
const SOS = `<div class="sos"><p class="big">If anyone is unconscious, not breathing normally, having a seizure or chest pain, very hot, or in danger: call 911.</p>
<p>For everything else, the fixed list of who to call, in order:</p><a class="helpnow" href="help.html">Help now</a></div>`;
const doorsFor = () => DOORS.map((x) => {
  const f = FLOW?.doors.find((y) => y.id === x.id);
  return { ...x, title: f?.title || x.title, blurb: f?.blurb || x.blurb, flow: f ? `flow.html#${f.start}` : null };
});
{
  let body = `<div class="intro"><p class="kicker">Start here</p><h1>Where are you right now?</h1>
<p class="lede">Pick the one that fits. ${FLOW ? "Each question leads to the page that answers it." : "Each leads straight to the page that answers it."}</p>
<ul class="flow-doors">${doorsFor().map((x) => `<li><a href="${x.flow ? x.flow.replace("flow.html", "") : x.href}"${x.id === "now" ? ' class="now"' : ""}><strong>${esc(x.title)}</strong><span>${esc(x.blurb)}</span></a></li>`).join("")}</ul></div>`;
  if (FLOW) {
    const steps = FLOW.steps || {};
    const owner = new Map();
    const blocks = FLOW.doors.map((door) => {
      const order = [];
      const q = [door.start];
      while (q.length) {
        const s = q.shift();
        if (!steps[s] || owner.has(s)) continue;
        owner.set(s, door.id); order.push(s);
        for (const o of steps[s].options || []) if (o.next) q.push(o.next);
      }
      return { door, order };
    });
    const stepHtml = (sid, door, k) => {
      const s = steps[sid];
      const first = door.id === "now" && sid === door.start;
      return `<section class="step sheet" id="${esc(sid)}" data-door="${esc(door.id)}"${first ? ' data-sos="1"' : ""}>
${first ? SOS : ""}<p class="num">${esc(door.title)} · ${k + 1}</p>${DRAFT}<h3>${esc(s.question)}</h3>${s.help ? `<p class="help">${esc(s.help)}</p>` : ""}
<ul class="opts">${(s.options || []).map((o) => o.next ? `<li><a href="#${esc(o.next)}" data-next="${esc(o.next)}">${esc(o.label)}</a></li>` : `<li><a class="out" href="${esc(o.href)}">${esc(o.label)}</a></li>`).join("")}</ul></section>`;
    };
    body += `<div class="flow flowwrap" id="flow">${blocks.map(({ door, order }) => `<div class="door-block" id="door-${esc(door.id)}"><h2>${esc(door.title)}</h2>${order.map((sid, k) => stepHtml(sid, door, k)).join("")}</div>`).join("")}</div>`;
  }
  write("flow.html", page("flow.html", "Where are you right now?", body, { description: "Four questions to start from, each leading to the page that answers it." }));
}

// ---------------------------------------------------------------- home
let ftTile = "";
try {
  const mf = JSON.parse(readFileSync("fulltext/manifest.json", "utf8"));
  const ps = Object.values(mf.papers || {});
  const have = ps.filter((p) => p.status === "full_text" || p.file).length;
  if (ps.length && have) ftTile = `<div class="tile"><strong>${have} / ${ps.length}</strong><span>cited papers with open full text on file</span></div>`;
} catch {}
const nResearched = built.filter((b) => b.researched).length;
const home = `<div class="home-hero"><div class="moire" aria-hidden="true"></div><div class="wrap">
<p class="kicker">Introspectra · a harm-reduction atlas</p>
<h1>Start from where you are.</h1>
<p class="lede">Preparation, support and integration, with a sourced reference library behind every page. Pick the door that fits, or wander the map.</p>
<ul class="doors">${doorsFor().map((x) => `<li><a class="door${x.id === "now" ? " now" : ""}" href="${x.id === "now" ? "help.html" : x.flow || x.href}"><strong>${esc(x.title)}</strong><span>${esc(x.blurb)}</span></a>${x.id === "now" && x.flow ? `<a class="alt" href="${x.flow}">Or take it one question at a time</a>` : ""}</li>`).join("")}</ul>
</div></div>
<div class="wrap">
<section class="invite"><div><p class="kicker">The map</p><h2>Every compound, organism and idea in the Atlas, and the threads between them.</h2>
<p class="dim">Each thread is there because an entry says so: a shared chemical family, a plant a compound was measured in, two compounds compared in one study, a framework and the path it shapes. Start anywhere and follow one.</p>
<p><a class="btn" href="explore.html">Open the map</a></p></div>
<a class="orb" href="explore.html" aria-label="Open the map"><span class="moire" aria-hidden="true"></span>${teaserSvg()}<span class="go">Open the map</span></a></section>
<section class="band"><p class="kicker">Before, during, after</p><h2>Six steps, from deciding to settling</h2>${atlasGraph()}
<div class="tiles" style="margin-top:22px">
<a class="tile" href="before.html"><strong>Before</strong><span>Preparations for departure</span></a>
<a class="tile" href="during.html"><strong>During</strong><span>On the day</span></a>
<a class="tile" href="after.html"><strong>After</strong><span>Integration</span></a>
<a class="tile" href="help.html"><strong>Help now</strong><span>Who to call, in order</span></a>
<a class="tile" href="supporters.html"><strong>Supporters</strong><span>For family and friends</span></a>
<a class="tile" href="vetting-a-facilitator.html"><strong>Facilitators</strong><span>Questions to ask, signs to watch for</span></a>
<a class="tile" href="outcome-tracking.html"><strong>Keeping track</strong><span>Two integration questionnaires</span></a></div></section>
<section class="band"><p class="kicker">Look up a compound</p><h2>The Codex</h2>${familyGraph()}${codexList}</section>
<section class="band"><p class="kicker">The library behind it</p><div class="tiles">
<a class="tile" href="codex.html"><strong>${nResearched}</strong><span>compounds with published entries, ${built.length - nResearched} more being researched</span></a>
<div class="tile"><strong>${total}</strong><span>reviewed entries, each with its source</span></div>${ftTile}
<a class="tile" href="frameworks.html"><strong>Frameworks</strong><span>Set and setting, Grof, integration</span></a>
<a class="tile" href="taxonomy.html"><strong>Taxonomy</strong><span>Organisms and measured content</span></a>
<a class="tile" href="alliance.html"><strong>Alliance</strong><span>Community and coach register</span></a></div></section></div>`;
write("index.html", page("index.html", "Atlas", home, { full: true, description: "Preparation, support and integration, with a sourced reference library behind it." }));

// ---------------------------------------------------------------- report and budgets
console.log(`reviewed entries published: ${total}${PREVIEW ? " (preview: drafts shown)" : ""}`);
for (const p of pages) console.log(`  ${p.file.padEnd(28)} ${(p.bytes / 1024).toFixed(1)}kb`);
const fail = [];
const over = pages.filter((p) => p.bytes > 100 * 1024);
if (over.length) fail.push(`over the 100kb page budget: ${over.map((p) => p.file).join(", ")}`);
// D18: the only script any page may load is the one deferred enhancement file; help.html loads none.
const ALLOWED = '<script src="site.js" defer></script>';
for (const f of readdirSync(OUT).filter((x) => x.endsWith(".html"))) {
  const html = readFileSync(join(OUT, f), "utf8");
  const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) || [];
  if (scripts.some((s) => s !== ALLOWED) || (html.match(/<script/gi) || []).length !== scripts.length) fail.push(`${f}: a script other than site.js`);
  if (f === "help.html" && scripts.length) fail.push("help.html loads a script; the safety page must never depend on JavaScript");
  if (/\son[a-z]+\s*=\s*["']/i.test(html.replace(/<svg[\s\S]*?<\/svg>/gi, ""))) fail.push(`${f}: inline event handler`);
}
const jsBytes = statSync(join(OUT, "site.js")).size;
if (jsBytes > JS_BUDGET) fail.push(`site.js is ${(jsBytes / 1024).toFixed(1)}kb, over the ${JS_BUDGET / 1024}kb budget`);
if (/\bhttps?:\/\//.test(readFileSync(join(OUT, "site.js"), "utf8").replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""))) fail.push("site.js names an external URL; it may make no external request");
if (fail.length) { console.error("\n" + fail.join("\n")); process.exit(1); }
console.log(`site.js ${(jsBytes / 1024).toFixed(1)}kb (budget ${JS_BUDGET / 1024}kb); every page under 100kb; no other script; help.html has none.`);

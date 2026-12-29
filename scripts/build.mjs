// Builds the PUBLIC site: static HTML, no client JavaScript, reviewed entries only.
// The review gate is enforced here, in the build, not in a template or a CSS class.
// An entry that has not been signed off by a human cannot reach dist/. Reviewer names are
// kept off the public site (Marshall, 2026-12-01); only the review date is shown.
//
// Structure (decisions D13, D14, D16): the home page is the Atlas, a map of Before / During /
// After. The Codex (one page per compound), Frameworks, Taxonomy, Help and Alliance are their
// own sections. Plain language comes first; sources sit one tap behind each entry.
//
// Deploy previews (Netlify CONTEXT=deploy-preview or branch-deploy) also show DRAFTS, clearly
// labelled, so they can be read before review. Production never shows them.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import initRDKit from "@rdkit/rdkit";

// Structure diagrams (D17): drawn here, at build time, from the compound's REVIEWED SMILES.
// The drawing is a picture of a reviewed value, not a new claim, and it is checked: RDKit must
// derive the reviewed InChIKey from that SMILES, or the build fails rather than draw it.
const RDKit = await initRDKit();

const OUT = "dist";
const d = JSON.parse(readFileSync("data/atlas-data.json", "utf8"));
const pathsDoc = existsSync("data/paths.json") ? JSON.parse(readFileSync("data/paths.json", "utf8")) : { sections: [] };
const PREVIEW = ["deploy-preview", "branch-deploy"].includes(process.env.CONTEXT) || process.env.INCLUDE_DRAFTS === "1";

const SECTIONS = [
  ["overview", "Overview", "What it is and how it acts in the body."],
  ["nature", "In nature", "Where it occurs, and how much was measured."],
  ["research", "Research", "What studies in people have reported."],
  ["safety", "Risk", "What can go wrong, as the research reports it."],
  ["dose", "Doses used in clinical trials", "What trials gave. Not a recommendation."],
  ["legal", "Legal", "Status on the date shown. Laws change."],
  ["practice", "Preparation and integration", "What is specific to this compound."],
];
// Harm-reduction pages kept current by others. Checked 2026-12-01 (see runs/2026-12-01.md).
const DOSE_LINKS = {
  psilocybin: { tripsit: "https://tripsit.me/factsheets/mushrooms", pw: "https://psychonautwiki.org/wiki/Psilocybin_mushrooms" },
  dmt: { tripsit: "https://tripsit.me/factsheets/dmt", pw: "https://psychonautwiki.org/wiki/DMT" },
  mescaline: { tripsit: "https://tripsit.me/factsheets/mescaline", pw: "https://psychonautwiki.org/wiki/Mescaline" },
};

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const published = (it) => it.status === "reviewed" && it.reviewed_by && it.reviewed_at;
const visibleDraft = (it) => PREVIEW && ["draft", "unreviewed"].includes(it.status) && it.value;
const visible = (it) => published(it) || visibleDraft(it);
const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

// ---------------------------------------------------------------- shared chrome
const FONTS = `@font-face{font-family:Spectral;src:url(fonts/spectral-latin-400-normal.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Spectral;src:url(fonts/spectral-latin-400-italic.woff2) format("woff2");font-weight:400;font-style:italic;font-display:swap}
@font-face{font-family:Spectral;src:url(fonts/spectral-latin-600-normal.woff2) format("woff2");font-weight:600;font-display:swap}
@font-face{font-family:"IBM Plex Mono";src:url(fonts/ibm-plex-mono-latin-400-normal.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"IBM Plex Mono";src:url(fonts/ibm-plex-mono-latin-500-normal.woff2) format("woff2");font-weight:500;font-display:swap}`;

const CSS = `${FONTS}
:root{--ground:#000F22;--raised:#07203C;--panel:#04172C;--rule:#17324F;--rule-soft:#0E2740;--type:#DCE3EA;--dim:#8DA2B8;--faint:#5E7893;--amber:#C8A54B;--amber-dim:#8A7334;--mono:"IBM Plex Mono",ui-monospace,Menlo,monospace;--serif:Spectral,Georgia,serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ground);color:var(--type);font:400 17px/1.65 var(--serif);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration-color:var(--amber-dim);text-underline-offset:3px}a:hover{text-decoration-color:var(--amber)}
:focus-visible{outline:2px solid var(--amber);outline-offset:3px}
.wrap{max-width:1160px;margin:0 auto;padding:0 24px}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:var(--amber);color:var(--ground);padding:8px 12px;z-index:99}
header.top{border-bottom:1px solid var(--rule)}
.top-in{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 26px;padding-top:16px;padding-bottom:16px}
.mark{font-size:20px;font-weight:600;text-decoration:none;margin-right:auto}
nav.main{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:16px}
nav.main a{text-decoration:none;color:var(--dim);padding:2px 0;border-bottom:1px solid transparent}
nav.main a:hover,nav.main a[aria-current]{color:var(--type);border-bottom-color:var(--amber-dim)}
nav.main a.help{color:var(--amber)}
main{padding:0 0 80px}
h1{font-size:clamp(36px,6vw,60px);line-height:1.05;font-weight:400;letter-spacing:-.02em;margin:0 0 16px}
h2{font-size:clamp(24px,3vw,30px);line-height:1.2;font-weight:400;letter-spacing:-.01em;margin:0 0 12px}
h3{font-size:19px;line-height:1.35;font-weight:600;margin:0 0 6px}
p{margin:0 0 14px;max-width:68ch}.lede{font-size:20px;line-height:1.5;color:var(--dim);max-width:60ch}
.dim{color:var(--dim)}.mono{font-family:var(--mono);font-size:12.5px}
.intro{padding:48px 0 28px}
section.band{padding:40px 0;border-top:1px solid var(--rule)}
.draft{display:inline-block;font-family:var(--mono);font-size:11px;color:var(--ground);background:var(--amber);padding:1px 7px;margin:0 0 6px}
.banner{background:var(--amber);color:var(--ground);font-family:var(--mono);font-size:12.5px;padding:6px 24px;text-align:center}
svg.graph{width:100%;height:auto;display:block;margin:8px 0}
svg.graph .edge{stroke:var(--rule);stroke-width:1.5;fill:none}
svg.graph .node circle{fill:var(--panel);stroke:var(--amber);stroke-width:1.5}
svg.graph .node.day circle,svg.graph a:hover circle,svg.graph a:focus circle{fill:var(--amber)}
svg.graph .node.off circle{stroke:var(--faint);stroke-dasharray:3 3}
svg.graph .node.fam circle{fill:var(--raised);stroke:var(--dim)}
svg.graph text{font-family:var(--serif);fill:var(--type);font-size:17px}
svg.graph .t{font-family:var(--mono);font-size:12px;fill:var(--amber)}
svg.graph .sub{fill:var(--dim);font-size:13.5px}
svg.graph .off text{fill:var(--faint)}
svg.graph .phase{font-size:21px;fill:var(--dim)}
svg.graph a:hover text{fill:var(--amber)}
.list-alt{display:none}
@media(max-width:760px){svg.graph.wide{display:none}.list-alt{display:block}}
.stations{list-style:none;margin:0;padding:0;border-left:1px solid var(--rule)}
.stations li{padding:0 0 18px 20px;position:relative}.stations li::before{content:"";position:absolute;left:-6px;top:8px;width:11px;height:11px;border-radius:50%;background:var(--ground);border:1px solid var(--amber)}
.stations a{text-decoration:none}.stations .t{font-family:var(--mono);font-size:12.5px;color:var(--amber);display:block}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px}
.tile{background:var(--panel);border:1px solid var(--rule);padding:16px 18px;text-decoration:none;display:block}
a.tile:hover{border-color:var(--amber-dim)}
.tile strong{display:block;font-size:32px;font-weight:400;line-height:1.15}
.tile span{color:var(--dim);font-size:15px}
.panel{background:var(--panel);border:1px solid var(--rule);padding:20px 22px}
.panel.dose{border-color:var(--amber-dim)}
.panel h2{font-size:24px;margin-bottom:8px}
.panel ul{margin:8px 0 0;padding-left:20px}.panel li{margin:5px 0}
.btns{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}
.btn{display:inline-block;border:1px solid var(--amber);text-decoration:none;padding:8px 15px;font-size:16px}
.btn:hover{background:var(--amber);color:var(--ground)}
.grid2{display:grid;grid-template-columns:3fr 2fr;gap:16px;margin:0 0 26px}@media(max-width:860px){.grid2{grid-template-columns:1fr}}
details.sec{border-top:1px solid var(--rule)}
details.sec>summary{cursor:pointer;list-style:none;padding:16px 0;display:flex;align-items:baseline;gap:14px}
details.sec>summary::-webkit-details-marker{display:none}
details.sec>summary::before{content:"+";font-family:var(--mono);color:var(--amber);width:1em;flex:none}
details.sec[open]>summary::before{content:"\\2212"}
details.sec>summary .h{font-size:23px}
details.sec>summary .n{font-family:var(--mono);font-size:12px;color:var(--faint)}
details.sec>summary .why{color:var(--dim);font-size:15.5px;margin-left:auto;text-align:right;max-width:42ch}
@media(max-width:700px){details.sec>summary{flex-wrap:wrap}details.sec>summary .why{margin-left:1.9em;text-align:left}}
details.sec>.body{padding:0 0 18px 1.9em}
.tree{margin:4px 0 18px}.tree .root{font-family:var(--mono);font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);margin:0}
.tree ul{list-style:none;margin:0;padding:0 0 0 .9em;border-left:1px solid var(--rule)}
.tree li{position:relative;padding:5px 0 5px 1.3em}
.tree li::before{content:"";position:absolute;left:0;top:1.2em;width:1em;border-top:1px solid var(--rule)}
.tree .br{font-family:var(--mono);font-size:12px;letter-spacing:.1em;text-transform:uppercase;color:var(--amber)}
details.leaf>summary{cursor:pointer;list-style:none;font-size:19px}
details.leaf>summary::-webkit-details-marker{display:none}
details.leaf>summary::before{content:"+";display:inline-block;width:1.1em;color:var(--amber);font-family:var(--mono)}
details.leaf[open]>summary::before{content:"\\2212"}
details.leaf>div{padding:4px 0 6px 1.1em}details.leaf p{margin:0 0 4px}
.entry{padding:14px 0;border-bottom:1px solid var(--rule-soft)}.entry:last-child{border-bottom:0}
.entry p{margin:0 0 6px}
.ladder{display:inline-block;font-family:var(--mono);font-size:11.5px;color:var(--amber);border:1px solid var(--amber-dim);padding:1px 7px;margin:0 6px 7px 0}
details.src{font-family:var(--mono);font-size:12px;color:var(--faint);margin-top:4px}
details.src>summary{cursor:pointer;list-style:none;display:inline}
details.src>summary::-webkit-details-marker{display:none}
details.src>summary::after{content:" +";color:var(--amber-dim)}details.src[open]>summary::after{content:" \\2212"}
details.src p{margin:6px 0 0;line-height:1.6}details.src a{color:var(--dim)}
.empty{color:var(--faint);font-style:italic}
.intro.hero{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:24px;align-items:center}
@media(max-width:860px){.intro.hero{grid-template-columns:1fr}}
figure.struct{margin:0;padding:12px 14px;max-width:400px}figure.struct svg{width:100%;height:auto;display:block}
figure.struct figcaption{font-family:var(--mono);font-size:12px;color:var(--faint);line-height:1.6}
figure.struct figcaption strong{font-family:var(--serif);font-size:18px;color:var(--type);font-weight:400}
figure.struct figcaption a{color:var(--dim)}
.urgent{border:2px solid var(--amber);padding:20px 22px;margin:20px 0}
.urgent h2{margin-bottom:8px}.urgent p{margin:0}
.big{font-size:30px;line-height:1.2;font-weight:600}
details.q{border-top:1px solid var(--rule)}
details.q>summary{cursor:pointer;padding:14px 0;font-size:21px;list-style:none}
details.q>summary::-webkit-details-marker{display:none}
details.q>summary::before{content:"+";display:inline-block;width:1.2em;color:var(--amber);font-family:var(--mono)}
details.q[open]>summary::before{content:"\\2212"}
details.q>div{padding:0 0 14px 1.2em}
footer{border-top:1px solid var(--rule);padding:28px 0 48px;color:var(--faint);font-size:14.5px}
footer p{max-width:80ch;margin:0 0 8px}
@media print{header.top,nav,svg.graph{display:none}body{background:#fff;color:#000}}`;

const NAV = [["index.html", "Atlas"], ["codex.html", "Codex"], ["frameworks.html", "Frameworks"],
  ["taxonomy.html", "Taxonomy"], ["alliance.html", "Alliance"], ["help.html", "Help now"]];

const page = (file, title, body, { description = "" } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Introspectra</title>
${description ? `<meta name="description" content="${esc(description)}">` : ""}
${PREVIEW ? '<meta name="robots" content="noindex">' : ""}
<style>${CSS}</style></head><body>
<a class="skip" href="#main">Skip to content</a>
${PREVIEW ? '<div class="banner">Preview build: drafts are shown and marked. They are not on the live site.</div>' : ""}
<header class="top"><div class="wrap top-in">
<a class="mark" href="index.html">Introspectra</a>
<nav class="main" aria-label="Main">${NAV.map(([f, l]) =>
  `<a href="${f}"${f === file ? ' aria-current="page"' : ""}${f === "help.html" ? ' class="help"' : ""}>${l}</a>`).join("")}</nav>
</div></header>
<main id="main"><div class="wrap">${body}</div></main>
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
  if (it.source_quote) bits.push(`From the source: “${esc(it.source_quote)}”`);
  if (it.retrieved) bits.push(`Checked on the service's own page ${esc(it.retrieved)}`);
  if (published(it)) bits.push(`Reviewed ${esc(it.reviewed_at)}`);
  return bits.length ? `<details class="src"><summary>Source</summary><p>${bits.join("<br>")}</p></details>` : "";
};
const LADDER = /^(randomi[sz]ed controlled|meta analysis|systematic review|narrative review|healthy volunteers|observational.*|instrument validation|guideline review|other)$/i;
const entryHtml = (it) => {
  const ladder = LADDER.test(it.label || "") ? `<span class="ladder">${esc(it.label)}</span>` : "";
  const heading = ladder ? (it.heading || "") : (it.heading || it.label);
  const draft = published(it) ? "" : `<span class="draft">Draft, not yet reviewed</span><br>`;
  return `<div class="entry">${draft}${ladder}${heading ? `<h3>${esc(heading)}</h3>` : ""}<p>${esc(it.value)}</p>${sourceBlock(it)}</div>`;
};
const sec = (id, title, n, why, inner, open) => `<details class="sec" id="${id}"${open ? " open" : ""}><summary><span class="h">${esc(title)}</span>${n !== "" ? `<span class="n">${n}</span>` : ""}${why ? `<span class="why">${esc(why)}</span>` : ""}</summary><div class="body">${inner}</div></details>`;

// Practice items that carry a "phase" render as a tree: Before, During, After, then what the
// tab does not cover. Each leaf is a one-line title that opens on tap (<details>, no JavaScript).
// Drafts appear only in preview builds, labelled, as on the path pages (D16).
const TREE_PHASES = [["before", "Before"], ["during", "During"], ["after", "After"], ["scope", "Not covered here"]];
const treeVisible = (it) => it.phase && it.value && (published(it) || (PREVIEW && it.status !== "pending"));
const practiceTree = (m, its) => {
  const branches = TREE_PHASES.map(([k, label]) => [label, its.filter((it) => it.phase === k)]).filter(([, l]) => l.length);
  if (!branches.length) return "";
  return `<div class="tree"><p class="root">${esc(m.name)}: what is specific to it</p><ul>${branches.map(([label, l]) =>
    `<li><span class="br">${esc(label)}</span><ul>${l.map((it) => `<li><details class="leaf"><summary>${esc(it.label)}</summary><div>${published(it) ? "" : `<span class="draft">Draft, not yet reviewed</span>`}<p>${esc(it.value)}</p>${sourceBlock(it)}</div></details></li>`).join("")}</ul></li>`).join("")}</ul></div>`;
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
if (existsSync("static")) cpSync("static", OUT, { recursive: true });

let total = 0;

// ---------------------------------------------------------------- Codex: one page per compound
// The dose panel never states an amount. Production shows the links; the plain-language habits
// below them are practice copy and show only in previews until reviewed (D16).
const dosePanel = (m) => {
  const L = DOSE_LINKS[m.id] || { tripsit: "https://tripsit.me", pw: "https://psychonautwiki.org" };
  const habits = PREVIEW ? `<span class="draft">Draft, not yet reviewed</span>
<ul><li><strong>Threshold</strong> is the least that is noticeable; <strong>light</strong>, <strong>common</strong> and <strong>strong</strong> go up from there. The first time, start at the low end.</li>
<li>Weigh it on a milligram scale. Do not guess by eye.</li>
<li>Effects can take a while to arrive. Taking more because nothing seems to be happening is a common way to end up overwhelmed.</li>
<li>Test what you have: <a href="https://dancesafe.org">DanceSafe</a> explains reagent kits and fentanyl strips.</li>
${m.id === "psilocybin" ? `<li>Mushrooms vary widely in strength, even within one species: see <a href="taxonomy.html">Taxonomy</a>.</li>` : ""}</ul>` : "";
  return `<div class="panel dose"><h2>How much is a dose?</h2>
<p>Introspectra does not publish dose amounts of its own. These harm-reduction pages are kept up to date and list amounts from threshold to strong, with their warnings.</p>
<div class="btns"><a class="btn" href="${L.tripsit}">TripSit: ${esc(m.name)}</a><a class="btn" href="${L.pw}">PsychonautWiki</a><a class="btn" href="https://combo.tripsit.me">Combination chart</a></div>${habits}</div>`;
};

const ident = (m, label) => (m.sections.overview || []).find((it) => it.label === label && published(it));
function structure(m) {
  const smi = ident(m, "SMILES"), key = ident(m, "InChIKey"), formula = ident(m, "Molecular formula");
  if (!smi) return "";
  const mol = RDKit.get_mol(smi.value);
  if (!mol || !mol.is_valid()) throw new Error(`${m.id}: reviewed SMILES does not parse`);
  const got = RDKit.get_inchikey_for_inchi(mol.get_inchi());
  if (key && got !== key.value) throw new Error(`${m.id}: SMILES gives InChIKey ${got}, reviewed InChIKey is ${key.value}; not drawing`);
  const svg = mol.get_svg_with_highlights(JSON.stringify({
    width: 360, height: 260, backgroundColour: [0, 0, 0, 0], bondLineWidth: 1.6, fixedBondLength: 30,
    symbolColour: [0.86, 0.89, 0.92], annotationColour: [0.86, 0.89, 0.92], legendColour: [0.86, 0.89, 0.92],
    atomColourPalette: { 6: [0.86, 0.89, 0.92], 7: [0.55, 0.72, 0.95], 8: [0.95, 0.55, 0.5], 15: [0.78, 0.65, 0.29], 1: [0.86, 0.89, 0.92] },
    clearBackground: false, addStereoAnnotation: false,
  }));
  mol.delete();
  const clean = svg.replace(/<\?xml[^>]*>\s*/, "").replace(/<!-- [^>]*-->\s*/g, "")
    .replace(/<svg /, `<svg role="img" aria-label="Structure of ${esc(m.name)}" class="mol" `)
    .replace(/<rect[^>]*style='opacity:1\.0;fill:#FFFFFF[^>]*>\s*<\/rect>/, "")
    .replace(/(\d+\.\d)\d+/g, "$1").replace(/ class='(bond|atom)-\d+[^']*'/g, "")
    .replace(/style='fill:none;fill-rule:evenodd;stroke:(#[0-9A-F]{6});stroke-width:[\d.]+px;stroke-linecap:butt;stroke-linejoin:miter;stroke-opacity:1'/g, "stroke='$1'")
    .replace(/style='fill:(#[0-9A-F]{6});fill-rule:evenodd;stroke:#[0-9A-F]{6};stroke-width:[\d.]+px;stroke-linecap:butt;stroke-linejoin:miter;stroke-opacity:1'/g, "fill='$1'")
    .replace(/ xmlns:(rdkit|xlink)='[^']*'| baseProfile='full'| xml:space='preserve'| version='1.1'/g, "")
    .replace(/<svg /, "<svg fill='none' stroke-width='1.6' ").replace(/\s+/g, " ");
  return `<figure class="panel struct">${clean}<figcaption>${formula ? `<strong>${esc(formula.value)}</strong><br>` : ""}Drawn from the SMILES in <a href="${esc(smi.source.url)}">${esc(smi.source.label.replace(/\s*\(accessed.*\)/, ""))}</a>, checked against its InChIKey. Reviewed ${esc(smi.reviewed_at)}.</figcaption></figure>`;
}

const built = [];
for (const m of d.molecules) {
  const secs = SECTIONS.map(([key, heading, why]) => [key, heading, why, (m.sections[key] || []).filter((it) => key === "practice" ? (it.phase ? treeVisible(it) : published(it)) : published(it))]).filter(([, , , its]) => its.length);
  const n = secs.reduce((a, [, , , its]) => a + its.length, 0);
  if (!n) continue;
  const count = (k) => (secs.find(([key]) => key === k)?.[3].length || 0);
  const tiles = `<div class="tiles">${[["research", "research entries"], ["safety", "risk findings"], ["dose", "trial doses reported"], ["nature", "natural sources"], ["legal", "legal records"]]
    .filter(([k]) => count(k)).map(([k, label]) => `<a class="tile" href="#${k}"><strong>${count(k)}</strong><span>${label}</span></a>`).join("")}</div>`;
  const fig = structure(m);
  const body = `<div class="intro${fig ? " hero" : ""}"><div><p class="mono dim"><a href="codex.html">Codex</a></p><h1>${esc(m.name)}</h1><p class="lede">${esc(m.aka || "")}</p></div>${fig}</div>
<div class="grid2">${dosePanel(m)}<div class="panel"><h2>If something goes wrong</h2>
<p><strong>Call 911</strong> if anyone is unconscious, not breathing normally, having a seizure or chest pain, very hot, or in danger.</p>
<p>For a hard time that is not an emergency, the Fireside Project takes calls and texts on <a href="tel:16234737433">62-FIRESIDE (623-473-7433)</a>, 11 a.m. to 11 p.m. every day.</p>
<p><a href="help.html">All help options</a> · <a href="before.html">Preparations for departure</a></p></div></div>
${tiles}
<div style="margin-top:22px">${secs.map(([key, heading, why, its], i) => sec(key, heading, its.length, why, (key === "dose" ? `<p class="dim">Each figure is the dose one trial gave its own volunteers, in a clinic with staff present. None of them is a recommendation for anyone else.</p>` : "") + (key === "practice" ? practiceTree(m, its) : "") + its.filter((it) => !(key === "practice" && it.phase)).map(entryHtml).join("\n"), i === 0)).join("\n")}</div>`;
  write(`${m.id}.html`, page(`${m.id}.html`, m.name, body, { description: `${m.name}: what it is, risks, research, and where to find dose information.` }));
  built.push({ id: m.id, name: m.name, entries: n });
  total += n;
}

// Codex index: a family graph, then the list.
const MOL_GROUP = { psilocybin: "tryptamines", dmt: "tryptamines", mescaline: "phenethylamines" };
const familyOf = (name) => (d.queue || []).find((q) => q.name.toLowerCase() === name.toLowerCase())?.group;
const groups = (d.groups || []).map((g) => ({
  g,
  live: built.filter((b) => (MOL_GROUP[b.id] || familyOf(b.name)) === g.id),
  soon: (d.queue || []).filter((q) => q.group === g.id && !built.some((b) => b.name.toLowerCase() === q.name.toLowerCase())),
})).filter((x) => x.live.length || x.soon.length);

function familyGraph(liveOnly = false) {
  let y = 30, out = "";
  for (const { g, live, soon } of groups) {
    const kids = [...live.map((b) => ({ name: b.name, href: `${b.id}.html` })), ...(liveOnly ? [] : soon.map((q) => ({ name: q.name })))];
    if (!kids.length) continue;
    const bottom = y + (kids.length - 1) * 34, gy = (y + bottom) / 2;
    kids.forEach((k, i) => {
      const ky = y + i * 34;
      out += `<path class="edge" d="M330 ${gy} C 450 ${gy}, 440 ${ky}, 560 ${ky}"/>`;
      const node = `<g class="node${k.href ? "" : " off"}"><circle cx="560" cy="${ky}" r="7"/><text x="580" y="${ky + 5}">${esc(k.name)}${k.href ? "" : `<tspan class="sub"> · in preparation</tspan>`}</text></g>`;
      out += k.href ? `<a href="${k.href}">${node}</a>` : node;
    });
    out += `<g class="node fam"><circle cx="320" cy="${gy}" r="10"/><text x="300" y="${gy + 6}" text-anchor="end">${esc(g.name)}</text></g>`;
    y = bottom + 52;
  }
  return `<svg class="graph" viewBox="0 0 1000 ${y - 10}" role="img" aria-label="Compounds by chemical family">${out}</svg>`;
}
const codexList = `<ul class="stations list-alt">${groups.map(({ g, live, soon }) => `<li><span class="t">${esc(g.name)}</span>${live.map((b) => `<a href="${b.id}.html">${esc(b.name)}</a>`).join(", ")}${soon.length ? `<br><span class="dim">In preparation: ${soon.map((q) => esc(q.name)).join(", ")}</span>` : ""}</li>`).join("")}</ul>`;
write("codex.html", page("codex.html", "Codex", `<div class="intro"><h1>Codex</h1>
<p class="lede">One compound at a time: what it is, where it comes from, what the research reports, the risks, and where to find dose information. Tap a section to open it, and tap Source to see where an entry comes from.</p></div>
<section class="band">${built.length ? `<div class="wide-wrap">${familyGraph().replace('class="graph"', 'class="graph wide"')}</div>${codexList}` : `<p class="empty">Nothing has passed review yet, so nothing is published here.</p>`}</section>`));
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
  const items = (pathSec[file]?.items || []).filter(visible);
  total += items.filter(published).length;
  const stations = STATIONS.filter((s) => s.phase === file);
  const body = `<div class="intro"><p class="mono dim"><a href="index.html">Atlas</a> · ${label}</p><h1>${esc(title)}</h1>
<p class="lede">Written for someone doing this on their own, with notes for when someone is with you. Open each step in turn.</p></div>
${stations.map((s, i) => { const its = items.filter((it) => it.station === s.id);
    return sec(s.id, `${s.t}  ${s.title}`, its.length || "", s.text, its.length ? its.map(entryHtml).join("") : `<p class="empty">The guidance for this step is being written and has not passed review yet.</p>`, i === 0); }).join("")}
<section class="band"><p>Compound-specific notes are on each <a href="codex.html">Codex</a> page. For the people around you, see <a href="supporters.html">For family and supporters</a>. If you are considering a facilitator, see <a href="vetting-a-facilitator.html">Choosing a facilitator</a>. To notice change over time, see <a href="outcome-tracking.html">Keeping track of integration</a>. If something is going wrong, see <a href="help.html">Help now</a>.</p></section>`;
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
  const items = (pathSec[sp.file]?.items || []).filter(visible);
  total += items.filter(published).length;
  const body = `<div class="intro"><p class="mono dim"><a href="index.html">Atlas</a> · ${esc(sp.title)}</p><h1>${esc(sp.title)}</h1>
<p class="lede">${esc(sp.lede)}</p></div>
${sp.stations.map((s, i) => { const its = items.filter((it) => it.station === s.id);
    return sec(s.id, s.title, its.length || "", s.text, its.length ? its.map(entryHtml).join("") : `<p class="empty">The guidance for this part is being written and has not passed review yet.</p>`, i === 0); }).join("")}
<section class="band"><p>${sp.band || `The person's own steps are in <a href="before.html">Before</a>, <a href="during.html">During</a> and <a href="after.html">After</a>. If something is going wrong, see <a href="help.html">Help now</a>.`}</p></section>`;
  write(`${sp.file}.html`, page(`${sp.file}.html`, sp.title, body));
}

// ---------------------------------------------------------------- Frameworks
const fwSecs = (d.frameworks?.sections || []).filter((s) => s.name !== "Queued")
  .map((s) => ({ ...s, items: s.items.filter(published) })).filter((s) => s.items.length);
total += fwSecs.reduce((a, s) => a + s.items.length, 0);
write("frameworks.html", page("frameworks.html", "Frameworks", `<div class="intro"><h1>Frameworks</h1>
<p class="lede">The ideas people use to prepare for and make sense of these experiences: where each came from, and what its authors claim for it. Tap a framework to open it.</p></div>
${fwSecs.length ? fwSecs.map((s, i) => sec(slug(s.name), s.name, s.items.length, "", s.items.map(entryHtml).join("\n"), i === 0)).join("\n")
  : `<section class="band"><p class="empty">Nothing in Frameworks has passed review yet.</p></section>`}`));

// ---------------------------------------------------------------- Taxonomy
const measured = [];
for (const m of d.molecules) for (const it of (m.sections.nature || []).filter(published)) {
  const r = /([\d.]+)\s*[–-]\s*([\d.]+)\s*mg\/g/.exec(it.value || "");
  if (r && it.kind === "fungus") measured.push({ name: it.label, lo: +r[1], hi: +r[2], it });
}
measured.sort((a, b) => b.hi - a.hi);
const maxHi = measured.length ? Math.max(...measured.map((x) => x.hi)) : 1;
// The bars draw ranges already published, as stated in each reviewed entry; nothing is computed.
const bars = measured.length ? `<svg class="graph" viewBox="0 0 1000 ${measured.length * 40 + 20}" role="img" aria-label="Measured psilocybin ranges by species, highest first">
${measured.map((x, i) => { const y = 22 + i * 40, x0 = 340 + (x.lo / maxHi) * 560, x1 = 340 + (x.hi / maxHi) * 560;
    return `<text x="320" y="${y + 6}" text-anchor="end" font-style="italic">${esc(x.name)}</text><line class="edge" x1="340" y1="${y}" x2="900" y2="${y}"/><line x1="${x0}" y1="${y}" x2="${Math.max(x1, x0 + 2)}" y2="${y}" stroke="#C8A54B" stroke-width="8" stroke-linecap="round"/><text class="sub" x="${x1 + 12}" y="${y + 5}">${x.lo}–${x.hi}</text>`; }).join("")}</svg>` : "";
const genera = d.taxonomy?.genera || [];
write("taxonomy.html", page("taxonomy.html", "Taxonomy", `<div class="intro"><h1>Taxonomy</h1>
<p class="lede">The organisms, by accepted name. Being in a genus is not evidence that a species contains anything; only a measurement is.</p></div>
${measured.length ? `<section class="band"><h2>Measured psilocybin content</h2>
<p class="dim">Milligrams per gram of dried mushroom, as each source reports it, highest first. Each bar runs from the lowest to the highest value found. Strength varies widely inside a species: a name does not predict it.</p>
${bars}${sec("measured-sources", "Sources for these ranges", measured.length, "", measured.map((x) => entryHtml(x.it)).join(""), false)}</section>` : ""}
<section class="band"><h2>Species by genus</h2><p class="dim">${esc(d.taxonomy?.note || "")}</p>
${genera.map((g, i) => sec(slug(g.name), g.name, (g.species || []).length, "", (g.species || []).map((s) => `<div class="entry"><p><i>${esc(s.accepted_name || s.name)}</i> ${esc(s.authority || "")}</p>
${s.synonyms?.length ? `<p class="dim">Also published as ${s.synonyms.map((x) => `<i>${esc(x)}</i>`).join(", ")}</p>` : ""}
${s.source?.url ? `<details class="src"><summary>Source</summary><p><a href="${esc(s.source.url)}">${esc(s.source.label)}</a></p></details>` : ""}</div>`).join(""), i === 0)).join("")}</section>`));

// ---------------------------------------------------------------- Help (fixed text, never generated)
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
${PREVIEW ? `<details class="q"><summary>I am on my own and it is getting hard</summary><div><span class="draft">Draft, not yet reviewed</span>
<p>Stay where you are. Lie down somewhere comfortable, change or turn off the music, open a window, and breathe slowly. Remind yourself what you took and when: it will wear off. Call or text the Fireside Project on <a href="tel:16234737433">62-FIRESIDE</a>, or call the person who knows your plan. If anything in the first question applies, call 911.</p></div></details>` : ""}
<details class="q"><summary>It has been days or weeks, and something still is not right</summary><div>
<p>Unusual fear, memories that are new and distressing, or feeling detached from yourself or the world can need more than time. Talk to a doctor or a licensed therapist, and say what you took and when. If it becomes a crisis, call or text 988.</p></div></details>
${(() => {
  // Unit 5f: the sourced directory in data/paths.json (section "help"). Each card was read on the
  // service's own page on its "retrieved" date. Production shows reviewed cards only.
  const items = (pathSec.help?.items || []).filter(visible);
  total += items.filter(published).length;
  if (!items.length) return "";
  const groups = [["emergency", "Emergency"], ["poisoning", "Poisoning"], ["psychedelic-support", "During or after a psychedelic experience"],
    ["suicide-crisis", "Suicide and emotional crisis"], ["treatment-referral", "Finding treatment"]];
  return `<section style="margin-top:28px"><h2>Directory</h2><p class="dim">Each entry was checked on the service's own site on the date shown under Source.</p>
${groups.map(([id, t], i) => { const its = items.filter((it) => it.station === id); return its.length ? sec("dir-" + id, t, its.length, "", its.map(entryHtml).join(""), false) : ""; }).join("")}</section>`;
})()}
<p class="dim" style="margin-top:28px">These services are in the United States. Introspectra is not a crisis service and does not monitor this page.</p>`));

// ---------------------------------------------------------------- Alliance
write("alliance.html", page("alliance.html", "Alliance", `<div class="intro"><h1>Alliance</h1>
<p class="lede">A community for preparation and integration, and a register of coaches who work to a published standard.</p></div>
<div class="tiles"><div class="tile"><strong>Not open yet</strong><span>The forum opens once trained moderators and a written crisis plan are in place.</span></div>
<div class="tile"><strong>Monthly</strong><span>Drop-ins are the community until then.</span></div>
<div class="tile"><strong>Pseudonyms</strong><span>Welcome. No real name is required.</span></div></div>
<section class="band" style="margin-top:28px"><h2>How it will work</h2>
<p>A moderated forum with channels and live chat, open by approval. Three rules hold everywhere: no sourcing, no individual dosing advice, and no soliciting clients.</p>
<p>Credentialed coaches will be listed here with the date of their credential and what it covers.</p>
<p>If you need support now, see <a href="help.html">Help now</a>.</p></section>`));

// ---------------------------------------------------------------- home: the Atlas
let ftTile = "";
try {
  const mf = JSON.parse(readFileSync("fulltext/manifest.json", "utf8"));
  const ps = Object.values(mf.papers || {});
  const have = ps.filter((p) => p.status === "full_text" || p.file).length;
  if (ps.length && have) ftTile = `<div class="tile"><strong>${have} / ${ps.length}</strong><span>cited papers with open full text on file</span></div>`;
} catch {}
const home = `<div class="intro"><h1>Atlas</h1>
<p class="lede">A map for before, during and after, written for people preparing on their own as much as with others. Pick a step, or look up a compound.</p>
${atlasGraph()}</div>
<section class="band"><div class="tiles">
<a class="tile" href="before.html"><strong>Before</strong><span>Preparations for departure</span></a>
<a class="tile" href="during.html"><strong>During</strong><span>On the day</span></a>
<a class="tile" href="after.html"><strong>After</strong><span>Integration</span></a>
<a class="tile" href="help.html"><strong>Help now</strong><span>Who to call, in order</span></a>
<a class="tile" href="supporters.html"><strong>Supporters</strong><span>For family and friends</span></a>
<a class="tile" href="vetting-a-facilitator.html"><strong>Facilitators</strong><span>Questions to ask, signs to watch for</span></a>
<a class="tile" href="outcome-tracking.html"><strong>Keeping track</strong><span>Two integration questionnaires</span></a></div></section>
<section class="band"><h2>Look up a compound</h2>${built.length ? familyGraph(true) : `<p class="empty">Nothing in the Codex has passed review yet.</p>`}</section>
<section class="band"><h2>The library behind it</h2><div class="tiles">
<a class="tile" href="codex.html"><strong>${built.length}</strong><span>compounds in the Codex, ${(d.queue || []).length} more in preparation</span></a>
<div class="tile"><strong>${total}</strong><span>reviewed entries, each with its source</span></div>${ftTile}
<a class="tile" href="frameworks.html"><strong>Frameworks</strong><span>Set and setting, Grof, integration</span></a>
<a class="tile" href="taxonomy.html"><strong>Taxonomy</strong><span>Organisms and measured content</span></a>
<a class="tile" href="alliance.html"><strong>Alliance</strong><span>Community and coach register</span></a></div></section>`;
write("index.html", page("index.html", "Atlas", home, { description: "Preparation, support and integration, with a sourced reference library behind it." }));

// ---------------------------------------------------------------- report and budgets
console.log(`reviewed entries published: ${total}${PREVIEW ? " (preview: drafts shown)" : ""}`);
for (const p of pages) console.log(`  ${p.file.padEnd(16)} ${(p.bytes / 1024).toFixed(1)}kb`);
const over = pages.filter((p) => p.bytes > 100 * 1024);
if (over.length) { console.error(`\nover the 100kb page budget: ${over.map((p) => p.file).join(", ")}`); process.exit(1); }
const scripted = readdirSync(OUT).filter((f) => f.endsWith(".html") && /<script/i.test(readFileSync(join(OUT, f), "utf8")));
if (scripted.length) { console.error(`client JavaScript found in: ${scripted.join(", ")}`); process.exit(1); }
console.log("no client JavaScript; every page under the 100kb budget.");

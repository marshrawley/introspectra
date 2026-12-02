// Builds the PUBLIC site: static HTML, no client JavaScript, reviewed entries only.
// The review gate is enforced here, in the build, not in a template or a CSS class.
// An entry that has not been signed off by a human cannot reach dist/. Reviewer names are
// kept off the public site (Marshall, 2026-12-01); only the review date is shown.
//
// Structure (decisions D13, D14): the home page is the map of Before / During / After. The Codex
// (one page per compound), Frameworks, Taxonomy, Help and Alliance are their own sections.
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const OUT = "dist";
const d = JSON.parse(readFileSync("data/atlas-data.json", "utf8"));
const SECTIONS = [
  ["overview", "Overview"], ["nature", "In nature"], ["research", "Research"], ["safety", "Risk"],
  ["dose", "Doses used in clinical trials"], ["legal", "Legal"], ["practice", "Preparation and integration"],
];

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const published = (it) => it.status === "reviewed" && it.reviewed_by && it.reviewed_at;
const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-");

// ---------------------------------------------------------------- shared chrome
const FONTS = `@font-face{font-family:Spectral;src:url(fonts/spectral-latin-400-normal.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:Spectral;src:url(fonts/spectral-latin-400-italic.woff2) format("woff2");font-weight:400;font-style:italic;font-display:swap}
@font-face{font-family:Spectral;src:url(fonts/spectral-latin-600-normal.woff2) format("woff2");font-weight:600;font-display:swap}
@font-face{font-family:"IBM Plex Mono";src:url(fonts/ibm-plex-mono-latin-400-normal.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"IBM Plex Mono";src:url(fonts/ibm-plex-mono-latin-500-normal.woff2) format("woff2");font-weight:500;font-display:swap}`;

const CSS = `${FONTS}
:root{--ground:#000F22;--raised:#07203C;--rule:#17324F;--rule-soft:#0E2740;--type:#DCE3EA;--dim:#8095AC;--faint:#5E7893;--amber:#C8A54B;--amber-dim:#8A7334;--mono:"IBM Plex Mono",ui-monospace,Menlo,monospace;--serif:Spectral,Georgia,serif}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ground);color:var(--type);font:400 17px/1.65 var(--serif);-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration-color:var(--amber-dim);text-underline-offset:3px}a:hover{text-decoration-color:var(--amber)}
:focus-visible{outline:2px solid var(--amber);outline-offset:3px}
.wrap{max-width:1120px;margin:0 auto;padding:0 24px}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:var(--amber);color:var(--ground);padding:8px 12px;z-index:99}
header.top{border-bottom:1px solid var(--rule);background:var(--ground)}
.top-in{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 26px;padding-top:16px;padding-bottom:16px}
.mark{font-size:20px;font-weight:600;text-decoration:none;letter-spacing:.01em;margin-right:auto}
nav.main{display:flex;flex-wrap:wrap;gap:4px 20px;font-size:16px}
nav.main a{text-decoration:none;color:var(--dim);padding:2px 0;border-bottom:1px solid transparent}
nav.main a:hover,nav.main a[aria-current]{color:var(--type);border-bottom-color:var(--amber-dim)}
nav.main a.help{color:var(--amber)}
main{padding:0 0 80px}
h1{font-size:clamp(38px,6.4vw,64px);line-height:1.04;font-weight:400;letter-spacing:-.02em;margin:0 0 18px}
h2{font-size:clamp(25px,3.2vw,32px);line-height:1.2;font-weight:400;letter-spacing:-.01em;margin:0 0 14px}
h3{font-size:19px;line-height:1.35;font-weight:600;margin:0 0 6px}
p{margin:0 0 16px;max-width:66ch}.lede{font-size:21px;line-height:1.5;color:var(--dim);max-width:58ch}
.dim{color:var(--dim)}.mono{font-family:var(--mono);font-size:12.5px;letter-spacing:.01em}
.intro{padding:64px 0 36px;border-bottom:1px solid var(--rule)}
section.band{padding:52px 0;border-bottom:1px solid var(--rule)}
/* the map */
.map{list-style:none;margin:44px 0 8px;padding:0;display:grid;grid-template-columns:repeat(6,1fr);position:relative}
.map::before{content:"";position:absolute;left:0;right:0;top:9px;height:1px;background:var(--rule)}
.map li{position:relative;padding:30px 14px 0 0}
.map li::before{content:"";position:absolute;top:4px;left:0;width:11px;height:11px;border-radius:50%;background:var(--ground);border:1px solid var(--amber)}
.map li.day::before{background:var(--amber)}
.map a{display:block;text-decoration:none}.map a:hover h3{color:var(--amber)}
.map .t{font-family:var(--mono);font-size:12.5px;color:var(--amber)}
.map h3{margin:6px 0 4px;font-size:18px}.map p{font-size:15px;line-height:1.5;color:var(--dim);margin:0}
.phases{display:grid;grid-template-columns:3fr 1fr 2fr;margin-top:26px;border-top:1px solid var(--rule)}
.phases a{padding:14px 14px 0 0;text-decoration:none;font-size:22px}.phases a span{display:block;font-size:15px;color:var(--dim)}
@media(max-width:820px){.map{grid-template-columns:1fr}.map::before{left:5px;right:auto;top:0;bottom:0;width:1px;height:auto}
.map li{padding:0 0 22px 30px}.map li::before{top:6px}.phases{grid-template-columns:1fr}}
/* grids and lists */
.cols{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:0 28px}
.cols>div{padding:16px 0;border-top:1px solid var(--rule)}
.group h3{font-weight:400;color:var(--dim);font-size:16px;margin:0 0 8px}
.compounds{list-style:none;margin:0;padding:0}.compounds li{padding:3px 0;font-size:19px}
.compounds li.soon{color:var(--faint);font-size:17px}.compounds small{font-family:var(--mono);font-size:11.5px;color:var(--faint);margin-left:6px}
.doors{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:0 28px}
.doors a{display:block;padding:18px 0;border-top:1px solid var(--rule);text-decoration:none}
.doors a strong{display:block;font-size:22px;font-weight:400}.doors a span{color:var(--dim);font-size:15.5px}
/* compound page */
.page{display:grid;grid-template-columns:200px minmax(0,1fr);gap:44px;padding-top:44px}
.index{position:sticky;top:20px;align-self:start;font-size:15.5px}
.index ol{list-style:none;margin:0;padding:0}.index li{padding:4px 0}
.index a{text-decoration:none;color:var(--dim)}.index a:hover{color:var(--type)}
.index .n{font-family:var(--mono);font-size:11.5px;color:var(--faint);margin-left:6px}
@media(max-width:820px){.page{grid-template-columns:1fr;gap:20px}.index{position:static}.index ol{display:flex;flex-wrap:wrap;gap:4px 16px}}
.sec{padding:8px 0 30px;scroll-margin-top:16px}.sec>h2{padding-top:18px;border-top:1px solid var(--rule)}
.entry{padding:16px 0;border-bottom:1px solid var(--rule-soft)}.entry:last-child{border-bottom:0}
.entry p{margin:0 0 8px}
.ladder{display:inline-block;font-family:var(--mono);font-size:11.5px;color:var(--amber);border:1px solid var(--amber-dim);padding:1px 7px;margin:0 0 7px}
.src{font-family:var(--mono);font-size:12px;line-height:1.6;color:var(--faint)}.src a{color:var(--dim)}
.empty{color:var(--faint);font-style:italic}
.note{border-left:2px solid var(--amber-dim);padding:10px 0 10px 16px;margin:0 0 22px;color:var(--dim);max-width:70ch}
.note strong{color:var(--type);font-weight:600}
/* help */
.urgent{border:1px solid var(--amber);padding:20px 22px;margin:28px 0}
.urgent h2{margin-bottom:8px}.urgent p{margin:0}
.big{font-size:30px;line-height:1.2;font-weight:600;letter-spacing:.01em}
details{border-top:1px solid var(--rule);padding:4px 0}
details[open]{padding-bottom:14px}
summary{cursor:pointer;padding:14px 0;font-size:21px;list-style:none}
summary::-webkit-details-marker{display:none}
summary::before{content:"+";display:inline-block;width:1.2em;color:var(--amber);font-family:var(--mono)}
details[open] summary::before{content:"\\2212"}
details>div{padding-left:1.2em}
footer{border-top:1px solid var(--rule);padding:28px 0 48px;color:var(--faint);font-size:14.5px}
footer p{max-width:80ch;margin:0 0 8px}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
@media print{header.top,nav,.index{display:none}body{background:#fff;color:#000}}`;

const NAV = [["index.html", "The map"], ["codex.html", "Codex"], ["frameworks.html", "Frameworks"],
  ["taxonomy.html", "Taxonomy"], ["alliance.html", "Alliance"], ["help.html", "Help now"]];

const page = (file, title, body, { description = "" } = {}) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Introspectra</title>
${description ? `<meta name="description" content="${esc(description)}">` : ""}
<style>${CSS}</style></head><body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap top-in">
<a class="mark" href="index.html">Introspectra</a>
<nav class="main" aria-label="Main">${NAV.map(([f, l]) =>
  `<a href="${f}"${f === file ? ' aria-current="page"' : ""}${f === "help.html" ? ' class="help"' : ""}>${l}</a>`).join("")}</nav>
</div></header>
<main id="main"><div class="wrap">${body}</div></main>
<footer><div class="wrap">
<p>Introspectra Foundation is a nonprofit that provides education on preparation, integration and risk. It does not provide, supply or administer any substance. Educational information only, not medical or legal advice.</p>
<p>No entry appears here until it has a named source and has passed review. Literature metadata retrieved from PubMed. Data updated ${esc(d.updated)}.</p>
<p>In an emergency call 911. <a href="help.html">More help</a>.</p>
</div></footer></body></html>\n`;

const pages = [];
const write = (file, html) => { writeFileSync(join(OUT, file), html); pages.push({ file, bytes: Buffer.byteLength(html) }); };

const sourceLine = (it) => {
  const parts = [];
  if (it.source?.url) parts.push(`<a href="${esc(it.source.url)}">${esc(it.source.label || it.source.url)}</a>`);
  else if (it.source?.label) parts.push(esc(it.source.label));
  parts.push(`reviewed ${esc(it.reviewed_at)}`);
  return `<p class="src">${parts.join(" · ")}</p>`;
};
const LADDER = /^(randomi[sz]ed controlled|meta analysis|systematic review|narrative review|healthy volunteers|observational.*|instrument validation|guideline review|other)$/i;
const entryHtml = (it) => {
  const ladder = LADDER.test(it.label || "") ? `<span class="ladder">${esc(it.label)}</span>` : "";
  const heading = ladder ? (it.heading || "") : (it.heading || it.label);
  return `<div class="entry">${ladder}${heading ? `<h3>${esc(heading)}</h3>` : ""}<p>${esc(it.value)}</p>${sourceLine(it)}</div>`;
};

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
if (existsSync("static")) cpSync("static", OUT, { recursive: true });

let total = 0;

// ---------------------------------------------------------------- Codex: one page per compound
const HARM = `<div class="note"><strong>Dosing and combinations.</strong> Introspectra reports doses only as clinical trials
published them, and keeps no dosing guide or combination chart of its own. For those, use
<a href="https://tripsit.me">TripSit</a> (including its <a href="https://combo.tripsit.me">combination chart</a>),
<a href="https://psychonautwiki.org">PsychonautWiki</a> and <a href="https://dancesafe.org">DanceSafe</a>.
If something is going wrong now, see <a href="help.html">Help now</a>.</div>`;

const built = [];
for (const m of d.molecules) {
  const secs = SECTIONS.map(([key, heading]) => [key, heading, (m.sections[key] || []).filter(published)]).filter(([, , its]) => its.length);
  const n = secs.reduce((a, [, , its]) => a + its.length, 0);
  if (!n) continue;
  const index = `<nav class="index" aria-label="On this page"><ol>${secs.map(([key, heading, its]) =>
    `<li><a href="#${key}">${esc(heading)}</a><span class="n">${its.length}</span></li>`).join("")}</ol></nav>`;
  const content = secs.map(([key, heading, its]) => `<section class="sec" id="${key}"><h2>${esc(heading)}</h2>
${key === "dose" ? `<p class="dim">Each figure is the dose a trial gave, as its authors report it, with its own population and setting. None is a recommendation.</p>` : ""}
${its.map(entryHtml).join("\n")}</section>`).join("\n");
  const body = `<div class="intro"><p class="mono dim">Codex</p><h1>${esc(m.name)}</h1><p class="lede">${esc(m.aka || "")}</p></div>
<div class="page">${index}<div>${HARM}${content}</div></div>`;
  write(`${m.id}.html`, page(`${m.id}.html`, m.name, body, { description: `${m.name}: sourced, reviewed reference entries.` }));
  built.push({ id: m.id, name: m.name, entries: n });
  total += n;
}

// Codex index, by chemical family; compounds in the queue show as in preparation.
const familyOf = (name) => (d.queue || []).find((q) => q.name.toLowerCase() === name.toLowerCase())?.group;
const MOL_GROUP = { psilocybin: "tryptamines", dmt: "tryptamines", mescaline: "phenethylamines" };
const codexGroups = (d.groups || []).map((g) => {
  const live = built.filter((b) => (MOL_GROUP[b.id] || familyOf(b.name)) === g.id);
  const soon = (d.queue || []).filter((q) => q.group === g.id && !built.some((b) => b.name.toLowerCase() === q.name.toLowerCase()));
  return { g, live, soon };
}).filter((x) => x.live.length || x.soon.length);
const codexHtml = `<div class="cols">${codexGroups.map(({ g, live, soon }) => `<div class="group"><h3>${esc(g.name)}</h3><ul class="compounds">
${live.map((b) => `<li><a href="${b.id}.html">${esc(b.name)}</a><small>${b.entries}</small></li>`).join("")}
${soon.map((q) => `<li class="soon">${esc(q.name)}<small>in preparation</small></li>`).join("")}</ul></div>`).join("")}</div>`;
write("codex.html", page("codex.html", "Codex", `<div class="intro"><h1>Codex</h1>
<p class="lede">One compound at a time: what it is, where it occurs, what the research reports, the risks, and what changes before and after. Every entry carries its source.</p></div>
<section class="band">${built.length ? codexHtml : `<p class="empty">Nothing has passed review yet, so nothing is published here.</p>`}</section>`));
// Keep the old address working.
write("atlas.html", page("codex.html", "Codex", `<div class="intro"><h1>The Codex has moved</h1><p><a href="codex.html">Go to the Codex</a>.</p></div>`));

// ---------------------------------------------------------------- the map: Before / During / After
const STATIONS = [
  { t: "T−30d", phase: "before", id: "whether", title: "Whether at all", text: "Medical screening, medication review, personal and family psychiatric history." },
  { t: "T−7d", phase: "before", id: "arrangements", title: "Arrangements", text: "Who will be there, testing, and what the day after looks like before you need it." },
  { t: "T−24h", phase: "before", id: "last-checks", title: "Last checks", text: "Medication and food interactions, sleep, and a final pass on contraindications." },
  { t: "The day", phase: "during", id: "the-day", title: "Support", text: "What a sitter does, what was agreed in advance, and when to stop and get help.", day: true },
  { t: "T+24h", phase: "after", id: "after", title: "After", text: "Rest, food, and writing it down before it thins out." },
  { t: "T+30d", phase: "after", id: "settling", title: "Settling", text: "What held, what did not, and what to watch for." },
];
const PHASES = [["before", "Before", "Preparation"], ["during", "During", "Support on the day"], ["after", "After", "Integration"]];
const pathSec = Object.fromEntries((d.paths?.sections || []).map((s) => [s.name, s]));

const mapHtml = `<ol class="map">${STATIONS.map((s) => `<li${s.day ? ' class="day"' : ""}><a href="${s.phase}.html#${s.id}">
<span class="t">${s.t}</span><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></a></li>`).join("")}</ol>
<div class="phases">${PHASES.map(([f, l, sub]) => `<a href="${f}.html">${l}<span>${sub}</span></a>`).join("")}</div>`;

for (const [file, label, sub] of PHASES) {
  const items = (pathSec[file]?.items || []).filter(published);
  total += items.length;
  const stations = STATIONS.filter((s) => s.phase === file);
  const body = `<div class="intro"><p class="mono dim">The map</p><h1>${label}</h1><p class="lede">${esc(sub)}.</p></div>
${stations.map((s) => `<section class="sec" id="${s.id}"><h2><span class="mono" style="color:var(--amber)">${s.t}</span> ${esc(s.title)}</h2><p class="dim">${esc(s.text)}</p></section>`).join("")}
<section class="sec"><h2>Guidance</h2>${items.length ? items.map(entryHtml).join("") : `<p class="empty">The guidance for this part of the map is being written and has not passed review yet.</p>`}
<p>Substance-specific notes are on each <a href="codex.html">Codex</a> page under Preparation and integration. If something is going wrong, see <a href="help.html">Help now</a>.</p></section>`;
  write(`${file}.html`, page(`${file}.html`, label, body));
}

// ---------------------------------------------------------------- Frameworks
const fwSecs = (d.frameworks?.sections || []).filter((s) => s.name !== "Queued")
  .map((s) => ({ ...s, items: s.items.filter(published) })).filter((s) => s.items.length);
total += fwSecs.reduce((a, s) => a + s.items.length, 0);
write("frameworks.html", page("frameworks.html", "Frameworks", `<div class="intro"><h1>Frameworks</h1>
<p class="lede">The ideas people use to prepare for and make sense of these experiences: where each came from, and what its authors claim for it.</p></div>
${fwSecs.length ? `<div class="page"><nav class="index" aria-label="On this page"><ol>${fwSecs.map((s) => `<li><a href="#${slug(s.name)}">${esc(s.name)}</a><span class="n">${s.items.length}</span></li>`).join("")}</ol></nav>
<div>${fwSecs.map((s) => `<section class="sec" id="${slug(s.name)}"><h2>${esc(s.name)}</h2>${s.items.map(entryHtml).join("\n")}</section>`).join("\n")}</div></div>`
  : `<section class="band"><p class="empty">Nothing in Frameworks has passed review yet.</p></section>`}`));

// ---------------------------------------------------------------- Taxonomy
const measured = [];
for (const m of d.molecules) for (const it of (m.sections.nature || []).filter(published)) {
  const r = /([\d.]+)\s*[–-]\s*([\d.]+)\s*mg\/g/.exec(it.value || "");
  if (r && it.kind === "fungus") measured.push({ name: it.label, lo: +r[1], hi: +r[2], it, compound: m.name });
}
measured.sort((a, b) => b.hi - a.hi);
const genera = d.taxonomy?.genera || [];
const taxBody = `<div class="intro"><h1>Taxonomy</h1>
<p class="lede">The organisms, by accepted name. Being in a genus is not evidence that a species contains anything; only a measurement is.</p></div>
${measured.length ? `<section class="band"><h2>Measured psilocybin content</h2>
<p class="dim">Ranked by the highest value reported. Each range comes from one laboratory's collections, and variation inside a species is large: a species name does not predict potency.</p>
${measured.map((x) => `<div class="entry"><h3><i>${esc(x.name)}</i></h3><p>${esc(x.it.value)}</p>${sourceLine(x.it)}</div>`).join("")}</section>` : ""}
<section class="band"><h2>Species by genus</h2><p class="dim">${esc(d.taxonomy?.note || "")}</p>
${genera.map((g) => `<h3 style="margin-top:22px"><i>${esc(g.name)}</i></h3>${(g.species || []).map((s) => `<div class="entry"><p><i>${esc(s.accepted_name || s.name)}</i> ${esc(s.authority || "")}</p>
${s.synonyms?.length ? `<p class="dim">Also published as ${s.synonyms.map((x) => `<i>${esc(x)}</i>`).join(", ")}</p>` : ""}
${s.source?.url ? `<p class="src"><a href="${esc(s.source.url)}">${esc(s.source.label)}</a></p>` : ""}</div>`).join("")}`).join("")}</section>`;
write("taxonomy.html", page("taxonomy.html", "Taxonomy", taxBody));

// ---------------------------------------------------------------- Help (fixed text, never generated)
// Each service was checked on its own official page on the date shown (decision D14).
const HELP_CHECKED = "2026-12-01";
const helpBody = `<div class="intro"><h1>Help now</h1>
<p class="lede">Answer the first question that fits. These are fixed answers, checked against each service's own site.</p></div>
<div class="urgent"><h2>Is anyone unconscious, not breathing, having a seizure or chest pain, very hot, or in danger?</h2>
<p class="big">Call 911.</p><p>Stay with them. Tell the dispatcher what was taken, if you know.</p></div>
<details><summary>Worried about a substance, a reaction or a combination, and it is not an emergency</summary><div>
<p class="big">Poison Help: <a href="tel:18002221222">1-800-222-1222</a></p>
<p>Free and confidential, and it connects you to your local poison center. If the person is unconscious or has trouble breathing, call 911 instead.</p>
<p class="src"><a href="https://poisonhelp.hrsa.gov/">poisonhelp.hrsa.gov</a> · checked ${HELP_CHECKED}</p></div></details>
<details><summary>Having a hard time during or after a psychedelic experience</summary><div>
<p class="big">Fireside Project: call or text <a href="tel:16234737433">62-FIRESIDE (623-473-7433)</a></p>
<p>Free, confidential peer support during or after a psychedelic experience, any day from 11 a.m. to 11 p.m. It is peer support, not medical help: for an emergency, call 911.</p>
<p class="src"><a href="https://firesideproject.org/support-line">firesideproject.org/support-line</a> · checked ${HELP_CHECKED}</p></div></details>
<details><summary>Thinking about suicide, or in emotional crisis</summary><div>
<p class="big">Call or text <a href="tel:988">988</a></p>
<p>The 988 Suicide &amp; Crisis Lifeline, 24 hours a day, or chat at <a href="https://988lifeline.org">988lifeline.org</a>. For Spanish, press 2.</p>
<p class="src"><a href="https://www.samhsa.gov/mental-health/988">samhsa.gov/mental-health/988</a> · checked ${HELP_CHECKED}</p></div></details>
<details><summary>It has been days or weeks, and something still is not right</summary><div>
<p>Unusual fear, memories that are new and distressing, or feeling detached from yourself or the world can need more than time. Talk to a doctor or a licensed therapist, and say what you took and when. If it becomes a crisis, call or text 988.</p></div></details>
<p class="dim" style="margin-top:28px">These services are in the United States. Introspectra is not a crisis service and does not monitor this page.</p>`;
write("help.html", page("help.html", "Help now", helpBody));

// ---------------------------------------------------------------- Alliance
write("alliance.html", page("alliance.html", "Alliance", `<div class="intro"><h1>Alliance</h1>
<p class="lede">A community for preparation and integration, and a register of coaches who work to a published standard.</p></div>
<section class="band"><h2>Not open yet</h2>
<p>The forum opens once trained moderators are in place and a written plan covers posts from people in crisis. Until then, the community meets at monthly drop-ins.</p>
<p>When it opens it will be a moderated forum with channels and live chat, open by approval. Pseudonyms are welcome and no real name is required. Three rules hold everywhere: no sourcing, no individual dosing advice, and no soliciting clients.</p>
<p>Credentialed coaches will be listed here with the date of their credential and what it covers.</p>
<p>If you need support now, see <a href="help.html">Help now</a>.</p></section>`));

// ---------------------------------------------------------------- home: the map
const home = `<div class="intro"><h1>A map for before, during and after</h1>
<p class="lede">Preparation, support and integration as one process, with a reference library behind it where nothing appears without a source.</p>
${mapHtml}</div>
<section class="band"><h2>Look up a compound</h2>${built.length ? codexHtml : `<p class="empty">Nothing in the Codex has passed review yet.</p>`}</section>
<section class="band"><div class="doors">
<a href="frameworks.html"><strong>Frameworks</strong><span>Set and setting, Grof's cartography, integration, and mystical-type experience.</span></a>
<a href="taxonomy.html"><strong>Taxonomy</strong><span>The organisms, by accepted name, with measured content where it exists.</span></a>
<a href="alliance.html"><strong>Alliance</strong><span>The community and the coach register.</span></a>
<a href="help.html"><strong>Help now</strong><span>Who to call, in the order to call them.</span></a></div></section>`;
write("index.html", page("index.html", "The map", home, { description: "Preparation, support and integration, with a sourced reference library behind it." }));

// ---------------------------------------------------------------- report and budgets
console.log(`reviewed entries published: ${total}`);
for (const p of pages) console.log(`  ${p.file.padEnd(16)} ${(p.bytes / 1024).toFixed(1)}kb`);
const over = pages.filter((p) => p.bytes > 100 * 1024);
if (over.length) { console.error(`\nover the 100kb page budget: ${over.map((p) => p.file).join(", ")}`); process.exit(1); }
const scripted = readdirSync(OUT).filter((f) => f.endsWith(".html") && /<script/i.test(readFileSync(join(OUT, f), "utf8")));
if (scripted.length) { console.error(`client JavaScript found in: ${scripted.join(", ")}`); process.exit(1); }
console.log("no client JavaScript; every page under the 100kb budget.");

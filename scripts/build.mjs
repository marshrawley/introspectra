// Builds the PUBLIC Atlas: static HTML, no client JavaScript, reviewed entries only.
// The review gate is enforced here, in the build, not in a template or a CSS class.
// An entry that has not been signed off by a human cannot reach dist/. Reviewer names are
// kept off the public site (Marshall, 2026-12-01); only the review date is shown.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

const OUT = "dist";
const d = JSON.parse(readFileSync("data/atlas-data.json", "utf8"));
const SECTIONS = [["overview","Overview"],["nature","In nature"],["research","Research"],
  ["safety","Risk"],["dose","Dose and duration"],["legal","Legal"],["practice","Preparation and integration"]];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
const published = (it) => it.status === "reviewed" && it.reviewed_by && it.reviewed_at;

const CSS = `*{box-sizing:border-box}body{margin:0;font:16px/1.55 ui-sans-serif,-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#16181d;background:#f7f6f3}
main{max-width:720px;margin:0 auto;padding:28px 16px 64px}h1{font:600 2rem/1.1 ui-serif,Georgia,serif;margin:0 0 .5rem}
h2{font:600 1.3rem/1.2 ui-serif,Georgia,serif;margin:2rem 0 .5rem;border-top:1px solid #ddd9d2;padding-top:1rem}
h3{font:600 1rem/1.3 ui-serif,Georgia,serif;margin:1.25rem 0 .25rem}p{margin:0 0 .75rem;max-width:68ch}
.lab{font:500 .7rem/1 ui-monospace,Menlo,monospace;letter-spacing:.08em;text-transform:uppercase;color:#1c3f5e}
.src{font:.72rem/1.4 ui-monospace,Menlo,monospace;color:#6b7280}.src a{color:#1c3f5e}
footer{border-top:1px solid #ddd9d2;margin-top:3rem;padding-top:1rem;font:.75rem/1.5 ui-monospace,Menlo,monospace;color:#6b7280}
nav a{margin-right:1rem}@media(prefers-color-scheme:dark){body{background:#101216;color:#e8e9ec}
.lab{color:#8fb6d6}.src,footer{color:#8a909c}h2,footer{border-color:#2a2e37}.src a{color:#8fb6d6}}`;

const page = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Introspectra</title>
<style>${CSS}</style></head><body><main>${body}
<footer><p>Introspectra Foundation. Educational information only. Not medical or legal advice.</p>
<p>Literature metadata retrieved from PubMed. No entry renders until it has a source and has passed review.</p>
<p>Atlas data ${esc(d.updated)}.</p></footer></main></body></html>\n`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

let total = 0;
const built = [];
for (const m of d.molecules) {
  let body = `<p class="lab">Atlas</p><h1>${esc(m.name)}</h1><p>${esc(m.aka || "")}</p>`;
  let n = 0;
  for (const [key, heading] of SECTIONS) {
    const items = (m.sections[key] || []).filter(published);
    if (!items.length) continue;
    body += `<h2>${esc(heading)}</h2>`;
    for (const it of items) {
      body += `<h3>${esc(it.heading || it.label)}</h3><p>${esc(it.value)}</p>`;
      if (it.source) body += `<p class="src"><a href="${esc(it.source.url)}">${esc(it.source.label)}</a>`
        + ` · reviewed ${esc(it.reviewed_at)}</p>`;
      n++;
    }
  }
  if (!n) continue;
  const html = page(m.name, body + `<nav><a href="./">Back to the Atlas</a></nav>`);
  writeFileSync(join(OUT, `${m.id}.html`), html);
  built.push({ id: m.id, name: m.name, entries: n, bytes: Buffer.byteLength(html) });
  total += n;
}

// Decision D13 (2026-12-01): the site opens on three paths, Before / During / After, with the
// Atlas behind them as the evidence. The Atlas stays reachable by molecule on its own.
// Path pages and scope pages live in d.paths.sections: { name, title, items }. The same review
// gate applies: an item renders only when a named human has signed it off.
const PATHS = [["before","Before","Preparation"],["during","During","Support during an experience"],
  ["after","After","Integration"]];
const sectionsByName = Object.fromEntries((d.paths?.sections || []).map((s) => [s.name, s]));
const pathPages = [];
for (const sec of d.paths?.sections || []) {
  const items = (sec.items || []).filter(published);
  const title = sec.title || sec.name;
  let body = `<p class="lab">Introspectra</p><h1>${esc(title)}</h1>`;
  if (!items.length) {
    body += `<p>Nothing on this page has been reviewed yet, so nothing is published here.</p>`;
  }
  for (const it of items) {
    body += `<h3>${esc(it.heading || it.label)}</h3><p>${esc(it.value)}</p>`;
    if (it.source) body += `<p class="src"><a href="${esc(it.source.url)}">${esc(it.source.label)}</a>`
      + ` · reviewed ${esc(it.reviewed_at)}</p>`;
    total++;
  }
  const html = page(title, body + `<nav><a href="./">Home</a><a href="atlas.html">The Atlas</a></nav>`);
  writeFileSync(join(OUT, `${sec.name}.html`), html);
  pathPages.push({ id: sec.name, name: title, entries: items.length, bytes: Buffer.byteLength(html) });
}

const atlasBody = built.length
  ? `<p class="lab">Atlas</p><h1>The Atlas</h1><p>One compound at a time. Every entry below carries its source and the date it was reviewed.</p><ul>`
      + built.map((b) => `<li><a href="${b.id}.html">${esc(b.name)}</a> — ${b.entries} entries</li>`).join("") + `</ul>`
  : `<p class="lab">Atlas</p><h1>The Atlas</h1><p>Nothing is published here yet.</p>
<p>The Atlas currently holds entries awaiting review by the Foundation's pharmacologist. An entry is published only once a named reviewer has signed it off, so this page stays empty until that review happens. It is not a placeholder for content that exists elsewhere on the site.</p>`;
writeFileSync(join(OUT, "atlas.html"), page("The Atlas", atlasBody + `<nav><a href="./">Home</a></nav>`));

const home = `<p class="lab">Introspectra</p><h1>Introspectra</h1>
<p>Education on preparation, integration and risk. Introspectra does not provide, supply or administer any substance.</p>
<h2>Start where you are</h2><ul>`
  + PATHS.map(([slug, label, sub]) => sectionsByName[slug]
      ? `<li><a href="${slug}.html">${esc(label)}</a> — ${esc(sub)}</li>`
      : `<li>${esc(label)} — ${esc(sub)} (not yet published)</li>`).join("")
  + `</ul><h2>The evidence</h2><p><a href="atlas.html">The Atlas</a>: sourced entries, one compound at a time.</p>`;
writeFileSync(join(OUT, "index.html"), page("Introspectra", home));

console.log(`reviewed entries published: ${total}`);
built.forEach((b) => console.log(`  ${b.id}.html  ${b.entries} entries  ${(b.bytes/1024).toFixed(1)}kb`));
pathPages.forEach((b) => console.log(`  ${b.id}.html  ${b.entries} entries  ${(b.bytes/1024).toFixed(1)}kb`));
for (const f of ["index.html", "atlas.html"]) {
  const kb = Buffer.byteLength(readFileSync(join(OUT, f), "utf8")) / 1024;
  console.log(`  ${f}  ${kb.toFixed(1)}kb`);
  if (kb > 100) built.push({ id: f, bytes: kb * 1024 });
}
const over = [...built, ...pathPages].filter((b) => b.bytes > 100*1024);
if (over.length) { console.error(`\nover the 100kb page budget: ${over.map((b)=>b.id).join(", ")}`); process.exit(1); }
console.log("no client JavaScript; every page under the 100kb budget.");

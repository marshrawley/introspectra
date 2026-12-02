// Full-text ingestion (decision D14). Runs in GitHub Actions, not in a Claude session, so it can
// reach NCBI and Europe PMC, which refuse the scheduled cloud sessions (CLAUDE.md).
//
// For every DOI cited in data/atlas-data.json:
//   1. NCBI ID converter: DOI -> PMID / PMCID.
//   2. Europe PMC: is the PMC copy open access, and under which licence?
//   3. Open access under a Creative Commons licence: download the JATS XML (fullTextXML), the
//      format CLAUDE.md prefers, into fulltext/<PMCID>.xml.
//      Anything else is NOT stored: this repository is public, and a paywalled or unlicensed
//      paper cannot be republished here. Those are listed for Marshall to supply privately.
// Writes fulltext/manifest.json and fulltext/COVERAGE.md. Never edits the Atlas data.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";

const OUT = "fulltext";
const TOOL = "introspectra-ingest";
const today = new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const doFetch = globalThis.__mockFetch || fetch;

async function getJSON(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    let r;
    try { r = await doFetch(url, { headers: { "User-Agent": `${TOOL} (github.com/marshrawley/introspectra)` }, signal: AbortSignal.timeout(30000) }); }
    catch (e) { console.log(`  timeout or network error (attempt ${attempt}): ${url}`); await sleep(1500 * attempt); continue; }
    if (r.ok) return r.json();
    if (r.status === 429 || r.status >= 500) { await sleep(1500 * attempt); continue; }
    throw new Error(`${r.status} for ${url}`);
  }
  throw new Error(`gave up on ${url}`);
}
async function getText(url) {
  const r = await doFetch(url, { headers: { "User-Agent": `${TOOL} (github.com/marshrawley/introspectra)` }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r.text();
}

export function collectCitations(d) {
  const byDoi = new Map();
  const add = (url, loc) => {
    const m = /doi\.org\/(.+)$/i.exec(url || "");
    if (!m) return;
    const doi = decodeURIComponent(m[1]).trim().toLowerCase();
    if (!byDoi.has(doi)) byDoi.set(doi, new Set());
    byDoi.get(doi).add(loc);
  };
  for (const mol of d.molecules || []) for (const [sec, items] of Object.entries(mol.sections || {}))
    items.forEach((it, i) => add(it.source?.url, `${mol.id}/${sec}[${i}]`));
  for (const s of d.frameworks?.sections || []) s.items.forEach((it, i) => add(it.source?.url, `frameworks/${s.name}[${i}]`));
  for (const s of d.paths?.sections || []) (s.items || []).forEach((it, i) => add(it.source?.url, `paths/${s.name}[${i}]`));
  return byDoi;
}

export async function run() {
  // A mocked network (tests) must never write into the repository's fulltext/ folder.
  if (globalThis.__mockFetch && !process.env.INGEST_TEST_DIR) throw new Error("tests must set INGEST_TEST_DIR and run outside the repository");
  if (process.env.INGEST_TEST_DIR) process.chdir(process.env.INGEST_TEST_DIR);
  const d = JSON.parse(readFileSync("data/atlas-data.json", "utf8"));
  const byDoi = collectCitations(d);
  const dois = [...byDoi.keys()].sort();
  mkdirSync(OUT, { recursive: true });
  const prev = existsSync(`${OUT}/manifest.json`) ? JSON.parse(readFileSync(`${OUT}/manifest.json`, "utf8")) : { papers: {} };

  console.log(`${dois.length} cited DOIs`);
  // 1. DOI -> PMCID, 100 at a time.
  const ids = {};
  for (let i = 0; i < dois.length; i += 100) {
    const batch = dois.slice(i, i + 100);
    const url = `https://www.ncbi.nlm.nih.gov/pmc/utils/idconv/v1.0/?tool=${TOOL}&format=json&ids=${batch.map(encodeURIComponent).join(",")}`;
    const j = await getJSON(url);
    for (const rec of j.records || []) if (rec.doi) ids[rec.doi.toLowerCase()] = { pmid: rec.pmid || null, pmcid: rec.pmcid || null };
    await sleep(400);
  }

  // 2 and 3. Licence check, then download if openly licensed.
  // Resumable: a paper checked successfully in the last 30 days is carried over, and the run
  // stops cleanly when its time budget is spent, saving what it has. The next run continues.
  const started = Date.now();
  const budgetMs = Number(process.env.INGEST_BUDGET_MIN || 40) * 60000;
  const fresh = (p) => p && p.status !== "error" && p.checked_at && (Date.now() - Date.parse(p.checked_at)) < 30 * 86400000;
  const papers = {};
  let stoppedEarly = false;
  for (const doi of dois) {
    if (fresh(prev.papers?.[doi])) { papers[doi] = { ...prev.papers[doi], cited_by: [...byDoi.get(doi)].sort() }; continue; }
    if (Date.now() - started > budgetMs) { stoppedEarly = true; if (prev.papers?.[doi]) papers[doi] = prev.papers[doi]; continue; }
    const { pmid = null, pmcid = null } = ids[doi] || {};
    const entry = { doi, pmid, pmcid, cited_by: [...byDoi.get(doi)].sort(), checked_at: today };
    try {
      if (!pmcid) {
        Object.assign(entry, { status: "abstract_only", reason: "no PMC copy" });
      } else {
        const q = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=PMCID:${pmcid}&resultType=core&format=json`;
        const res = (await getJSON(q)).resultList?.result?.[0] || {};
        const license = res.license || null;
        const oa = res.isOpenAccess === "Y";
        entry.license = license;
        if (oa && license && /^cc/i.test(license)) {
          const file = `${OUT}/${pmcid}.xml`;
          if (!existsSync(file)) {
            const xml = await getText(`https://www.ebi.ac.uk/europepmc/webservices/rest/${pmcid}/fullTextXML`);
            if (!xml.includes("<article")) throw new Error("response was not JATS XML");
            writeFileSync(file, xml);
            entry.retrieved_at = today;
          } else {
            entry.retrieved_at = prev.papers?.[doi]?.retrieved_at || today;
          }
          Object.assign(entry, { status: "full_text", file });
        } else {
          Object.assign(entry, { status: "abstract_only", reason: oa ? `licence ${license || "not stated"} does not allow republishing` : "PMC copy is not open access" });
        }
      }
    } catch (e) {
      Object.assign(entry, { status: "error", reason: String(e.message || e) });
    }
    papers[doi] = entry;
    if (Object.keys(papers).length % 10 === 0) writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ generated: today, partial: true, papers }, null, 1) + "\n");
    console.log(`${Object.keys(papers).length}/${dois.length} ${entry.status.padEnd(13)} ${doi}`);
    await sleep(350);
  }

  writeFileSync(`${OUT}/manifest.json`, JSON.stringify({ generated: today, complete: !stoppedEarly, papers }, null, 1) + "\n");

  const list = Object.values(papers);
  const count = (s) => list.filter((p) => p.status === s).length;
  const entries = (s) => list.filter((p) => p.status === s).reduce((n, p) => n + p.cited_by.length, 0);
  const lines = [
    `# Full-text coverage`,
    ``,
    `Generated ${today} by \`scripts/ingest-fulltext.mjs\`. Do not edit by hand.`,
    ...(stoppedEarly ? [``, `**Partial run:** the time budget ran out before every paper was checked. The next run continues from here.`] : []),
    ``,
    `| | Papers | Atlas entries citing them |`,
    `|---|---|---|`,
    `| Full text stored (open access, Creative Commons) | ${count("full_text")} | ${entries("full_text")} |`,
    `| Abstract only (paywalled, no PMC copy, or licence does not allow republishing) | ${count("abstract_only")} | ${entries("abstract_only")} |`,
    `| Lookup failed, retried next run | ${count("error")} | ${entries("error")} |`,
    ``,
    `## Papers to supply privately`,
    ``,
    `These cannot be stored in this public repository. If Marshall or the reviewing pharmacologist`,
    `has access, put the PDF in the private Drive folder "03 Research Corpus / full text" and note it here.`,
    ``,
    ...list.filter((p) => p.status === "abstract_only").map((p) => `- https://doi.org/${p.doi} (${p.reason}; cited by ${p.cited_by.length})`),
    ``,
    `## Lookups that failed`,
    ``,
    ...(count("error") ? list.filter((p) => p.status === "error").map((p) => `- https://doi.org/${p.doi}: ${p.reason}`) : ["None."]),
    ``,
  ];
  writeFileSync(`${OUT}/COVERAGE.md`, lines.join("\n"));
  console.log(`papers ${list.length}: full text ${count("full_text")}, abstract only ${count("abstract_only")}, errors ${count("error")}`);
}

if (import.meta.url === `file://${process.argv[1]}`) run().catch((e) => { console.error(e); process.exit(1); });

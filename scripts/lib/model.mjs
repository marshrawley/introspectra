// The Atlas data model, shared by the validator (check.mjs) and the site build (build.mjs).
// It loads every data file, resolves refs, and derives the map's graph. It never writes, and it
// never invents: every node and every thread it returns comes from an entry, a queue record, or
// a line of data/links.json that names its basis.
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

// Development fixtures. When a real file is missing (the writer and research agents may not have
// delivered yet), INTROSPECTRA_FIXTURES may point at a folder holding stand-ins with the same
// names. Real files always win. Never set this in CI or on Netlify.
const FIX = process.env.INTROSPECTRA_FIXTURES || "";
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const locate = (name) => {
  const real = join("data", name);
  if (existsSync(real)) return real;
  if (FIX && existsSync(join(FIX, name))) return join(FIX, name);
  return null;
};
const listDir = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort() : []);

export const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/\([^)]*\)/g, "").replace(/[^\w\s-]/g, "")
  .trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-");
export const molId = (name) => slug(String(name).replace(/\(.*?\)/g, ""));

export function load() {
  const files = {};
  const take = (name) => { const p = locate(name); if (p) files[name] = p; return p ? readJson(p) : null; };
  const atlas = take("atlas-data.json");
  const paths = take("paths.json") || { sections: [] };
  const plain = take("plain.json") || { molecules: {} };
  plain.molecules ||= {};
  const flow = take("flow.json");
  const links = take("links.json") || { nodes: [], links: [] };

  // Staged molecule records (data/staging/<id>.json) and their plain layers (<id>.plain.json).
  const staging = [];
  const seen = new Set();
  for (const dir of ["data/staging", FIX && join(FIX, "staging")].filter(Boolean)) {
    for (const f of listDir(dir)) {
      const p = join(dir, f);
      if (f.endsWith(".plain.json")) {
        const id = f.replace(/\.plain\.json$/, "");
        if (seen.has("plain:" + id)) continue;
        seen.add("plain:" + id);
        const doc = readJson(p);
        const obj = doc.molecules ? doc.molecules[id] || Object.values(doc.molecules)[0] : doc;
        if (obj && !plain.molecules[id]) plain.molecules[id] = { ...obj, _file: p };
        files[`staging/${f}`] = p;
        continue;
      }
      const doc = readJson(p);
      const m = doc.molecule || doc;
      if (!m.id) m.id = f.replace(/\.json$/, "");
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      m._file = p;
      staging.push(m);
      files[`staging/${f}`] = p;
    }
  }
  return { atlas, paths, plain, flow, links, staging, files };
}

// Every compound the Atlas knows: reviewed records first, then the queue in its own order, each
// filled from its staged record when one exists, else a stub that renders as "being researched".
// A staged record's own name, aka and family are unreviewed: production keeps the queue's
// organising labels and shows no aka until the record is in atlas-data.json.
export function molecules(model, { preview = true } = {}) {
  const { atlas, staging } = model;
  const out = [];
  const byId = new Map();
  const norm = (m, extra = {}) => {
    const raw = "aka" in extra ? extra.aka : m.aka;
    const aka = Array.isArray(raw) ? raw.join(" · ") : (raw || "");
    return { ...m, ...extra, aka, sections: m.sections || {} };
  };
  for (const m of atlas.molecules || []) { const x = norm(m); out.push(x); byId.set(x.id, x); }
  for (const q of atlas.queue || []) {
    const id = molId(q.name);
    if (byId.has(id)) continue;
    const st = staging.find((s) => s.id === id);
    const x = st ? (preview ? norm(st, { group: st.group || q.group, family: st.family || q.family, name: st.name || q.name })
      : norm(st, { group: q.group, family: q.family, name: q.name, aka: "" }))
      : { id, name: q.name, aka: "", group: q.group, family: q.family, sections: {}, stub: true };
    out.push(x); byId.set(id, x);
  }
  for (const st of staging) if (!byId.has(st.id)) { const x = norm(st, preview ? {} : { aka: "" }); out.push(x); byId.set(x.id, x); }
  return out;
}

// ---------------------------------------------------------------- review gate
export const isPublished = (it) => !!(it && it.status === "reviewed" && it.reviewed_by && it.reviewed_at);
export const gate = (preview) => {
  const published = isPublished;
  const draft = (it) => !!(preview && it && ["draft", "unreviewed"].includes(it.status) && it.value);
  return { published, draft, visible: (it) => published(it) || draft(it) };
};

// ---------------------------------------------------------------- refs
// "<molecule-id>/<section>[i]", "paths/<section>[i]", "frameworks/<section name>[i]".
const REF = /^([^/]+)\/(.+)\[(\d+)\]$/;
export function resolveRef(model, ref, mols = molecules(model)) {
  const r = REF.exec(String(ref || ""));
  if (!r) return null;
  const [, owner, section, idx] = r;
  const i = +idx;
  if (owner === "frameworks") {
    const s = (model.atlas.frameworks?.sections || []).find((x) => x.name === section);
    const item = s?.items?.[i];
    return item ? { item, kind: "framework", section, index: i, href: `frameworks.html#${entryId(slug(section), i)}` } : null;
  }
  if (owner === "paths") {
    const s = [...(model.atlas.paths?.sections || []), ...(model.paths.sections || [])].find((x) => x.name === section);
    const item = s?.items?.[i];
    return item ? { item, kind: "path", section, index: i, href: `${section}.html#${entryId("", i)}` } : null;
  }
  const m = mols.find((x) => x.id === owner);
  const item = m?.sections?.[section]?.[i];
  return item ? { item, kind: "molecule", molecule: m, section, index: i, href: `${m.id}.html#${entryId(section, i)}` } : null;
}
export const entryId = (section, i) => (section ? `e-${section}-${i}` : `e-${i}`);

// ---------------------------------------------------------------- names, for finding mentions
const ALIASES = {
  lsd: ["LSD", "lysergic acid diethylamide"], "4-mmc": ["4-MMC", "mephedrone"], "5-meo-dmt": ["5-MeO-DMT"],
  "2c-b": ["2C-B"], dmt: ["DMT", "dimethyltryptamine"], mdma: ["MDMA"], mda: ["MDA"],
};
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Longest names are matched first and blanked out, so 5-MeO-DMT is never also read as DMT.
export function mentions(text, mols) {
  let t = ` ${String(text || "")} `;
  const names = [];
  for (const m of mols) for (const n of [m.name.replace(/\s*\(.*\)/, ""), ...(ALIASES[m.id] || [])]) names.push([m.id, n]);
  names.sort((a, b) => b[1].length - a[1].length);
  const found = new Set();
  for (const [id, n] of names) {
    // Acronyms (DMT, LSD, MDA) match case-sensitively; ordinary names do not.
    const re = new RegExp(`(^|[^\\w-])${reEsc(n)}(?![\\w])`, /[a-z]/.test(n) ? "gi" : "g");
    if (re.test(t)) { found.add(id); t = t.replace(re, "$1 "); }
  }
  return found;
}

// ---------------------------------------------------------------- organisms
// A nature card names an organism when its label starts with a binomial. Cards that describe a
// genus, a set of cultivars or a status are not organisms and do not become nodes.
const BINOMIAL = /^([A-Z][a-z]+ [a-z]+(?: (?:var|subsp)\. [a-z]+)?)/;
const NEGATIVE = /not detected|negative result|below the method's detection|no (?:\w+ )?detected|contained no /i;
export const organismOf = (it) => {
  if (!it || !it.kind || ["note", "citation"].includes(it.kind)) return null;
  const b = BINOMIAL.exec(String(it.label || ""));
  // A sentence that happens to start "In the" or "The plant" is not a binomial.
  if (b && /^(section|sect|genus|spp|species|and|cultivars|samples|var)$/.test(b[1].split(" ")[1])) return null;
  if (!b || /^(In|The|A|An|On|Of|From|At|By|For|As|To|No|Not|Some|All|Most|This|These)$/.test(b[1].split(" ")[0])) return null;
  return b[1];
};
export const organismNodeId = (binomial) => "o-" + slug(binomial);
export const isNegative = (it) => NEGATIVE.test(String(it.value || ""));

// ---------------------------------------------------------------- frameworks and paths as nodes
const FW_SHORT = { "Grof's cartography of the psyche": "Grof's cartography" };
export const frameworkNodeId = (name) => "f-" + slug(name);
export const PATH_NODES = [
  { id: "p-before", label: "Before", sub: "Preparations for departure", href: "before.html" },
  { id: "p-during", label: "During", sub: "On the day", href: "during.html" },
  { id: "p-after", label: "After", sub: "Integration", href: "after.html" },
];

// ---------------------------------------------------------------- the graph
// Returns every node and thread the given build may show. A thread whose basis is an entry shows
// only when that entry shows; group and family threads come from the queue's own metadata.
export function graph(model, { preview = false } = {}) {
  const G = gate(preview);
  const mols = molecules(model, { preview });
  const groups = model.atlas.groups || [];
  const nodes = new Map();
  const edges = new Map();
  const addNode = (n) => { if (!nodes.has(n.id)) nodes.set(n.id, { ...n, cards: n.cards || [] }); return nodes.get(n.id); };
  const addEdge = (a, b, type, basis) => {
    if (a === b) return;
    const [x, y] = a < b ? [a, b] : [b, a];
    const k = `${x}|${y}|${type}`;
    if (!edges.has(k)) edges.set(k, { a: x, b: y, type, bases: [], negative: true });
    const e = edges.get(k);
    if (basis && !e.bases.some((z) => z.ref === basis.ref && z.text === basis.text)) e.bases.push(basis);
    if (!basis?.negative) e.negative = false;
    return e;
  };

  const visibleCount = (m) => Object.values(m.sections || {}).reduce((a, its) => a + its.filter(G.visible).length, 0);
  for (const m of mols) {
    const gName = groups.find((g) => g.id === m.group)?.name || "";
    addNode({ id: m.id, kind: "molecule", label: m.name.replace(/\s*\(.*\)/, ""), full: m.name, group: m.group, groupName: gName,
      family: m.family, href: `${m.id}.html`, researched: visibleCount(m) > 0, mol: m });
  }

  // Chemistry: same family is the stronger thread; same group (when families differ) the fainter.
  // "Other and atypical" is a catch-all, not a family resemblance, so it draws no group threads.
  for (let i = 0; i < mols.length; i++) for (let j = i + 1; j < mols.length; j++) {
    const a = mols[i], b = mols[j];
    const fa = String(a.family || ""), fb = String(b.family || "");
    if (fa && fb && fa === fb && !/not yet recorded/i.test(fa)) addEdge(a.id, b.id, "family", { basis: "family", text: `Same chemical family: ${fa}` });
    else if (a.group && a.group === b.group && a.group !== "other") addEdge(a.id, b.id, "group", { basis: "group", text: `Same group: ${groups.find((g) => g.id === a.group)?.name || a.group}` });
  }

  // Nature: organism nodes, and the molecules each card reports measuring (or not finding) in it.
  for (const m of mols) (m.sections.nature || []).forEach((it, i) => {
    if (!G.visible(it)) return;
    const bin = organismOf(it);
    if (!bin) return;
    const ref = `${m.id}/nature[${i}]`;
    const said = mentions(it.value, mols);
    if (!said.size && m.id === "psilocybin" && it.kind === "fungus") said.add("psilocybin");
    if (!said.size) return;
    const oid = organismNodeId(bin);
    const o = addNode({ id: oid, kind: "organism", label: bin, kingdom: it.kind || "", href: `${m.id}.html#${entryId("nature", i)}` });
    o.cards.push({ ref, item: it, molecule: m.id });
    for (const target of said) {
      const neg = isNegative(it);
      const name = nodes.get(target)?.label || target;
      addEdge(target, oid, "organism", { ref, negative: neg, text: neg ? `Tested for ${name} and not detected` : `${name} measured in ${bin}` });
    }
  });

  // Comparisons: an entry whose label or heading speaks of a comparison and names another compound.
  for (const m of mols) for (const [sec, its] of Object.entries(m.sections)) its.forEach((it, i) => {
    if (!G.visible(it) || sec === "nature") return;
    const head = [it.label, it.heading, it.kind === "citation" ? it.value : ""].join(" ");
    if (!/compar/i.test(head)) return;
    for (const other of mentions(head, mols)) if (other !== m.id)
      addEdge(m.id, other, "compared", { ref: `${m.id}/${sec}[${i}]`, text: /^compar/i.test(it.heading || it.label) ? (it.heading || it.label) : `Compared in one study: ${it.heading || it.label}` });
  });

  // Frameworks and the three paths.
  for (const s of model.atlas.frameworks?.sections || []) {
    if (s.name === "Queued") continue;
    const items = (s.items || []).map((it, i) => [it, i]).filter(([it]) => G.visible(it));
    if (!items.length) continue;
    addNode({ id: frameworkNodeId(s.name), kind: "framework", label: FW_SHORT[s.name] || s.name, full: s.name,
      href: `frameworks.html#${slug(s.name)}`, cards: items.map(([item, i]) => ({ ref: `frameworks/${s.name}[${i}]`, item })) });
  }
  for (const p of PATH_NODES) addNode({ ...p, kind: "path" });

  // Curated nodes and threads (data/links.json). Each names its basis; an entry basis must show.
  const basisOk = (basis) => {
    if (basis === "group" || basis === "family") return true;
    const r = resolveRef(model, basis, mols);
    return !!(r && G.visible(r.item));
  };
  for (const n of model.links.nodes || []) {
    if (!basisOk(n.basis)) continue;
    const r = resolveRef(model, n.basis, mols);
    const node = addNode({ id: n.id, kind: n.kind, label: n.label, href: n.href || r?.href || "#" });
    if (r && !node.cards.some((c) => c.ref === n.basis)) node.cards.push({ ref: n.basis, item: r.item });
  }
  for (const l of model.links.links || []) {
    if (!nodes.has(l.a) || !nodes.has(l.b) || !basisOk(l.basis)) continue;
    const r = resolveRef(model, l.basis, mols);
    addEdge(l.a, l.b, l.type || "related", { ref: r ? l.basis : undefined, basis: r ? undefined : l.basis,
      text: l.note || r?.item?.label || l.basis });
  }
  return { nodes, edges: [...edges.values()], molecules: mols, gate: G };
}

// Node ids any build could produce, whatever is reviewed: for the validator.
export function knownNodeIds(model) {
  const all = graph(model, { preview: true });
  const ids = new Set(all.nodes.keys());
  for (const m of all.molecules) (m.sections.nature || []).forEach((it) => { const b = organismOf(it); if (b) ids.add(organismNodeId(b)); });
  for (const n of model.links.nodes || []) ids.add(n.id);
  for (const s of model.atlas.frameworks?.sections || []) ids.add(frameworkNodeId(s.name));
  return ids;
}

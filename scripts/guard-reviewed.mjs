// CI guard: only a human sets "reviewed". For every commit in BASE..HEAD whose author looks like a
// bot or Claude, compare data/atlas-data.json before and after that commit. Fail if the commit made
// any entry reviewed that was not reviewed before, or changed reviewed_by / reviewed_at on one.
// The data file is one long line, so a text diff cannot answer this; the entries must be compared.
//   node scripts/guard-reviewed.mjs <base> <head>
import { execFileSync } from "node:child_process";

const [base, head] = process.argv.slice(2);
const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const BOT = /claude|bot|action/i;

function reviewedAt(rev) {
  const out = new Map();
  let raw;
  try { raw = git("show", `${rev}:data/paths.json`); for (const s of JSON.parse(raw).sections || []) (s.items || []).forEach((it) => {
    if (it.status === "reviewed") out.set(JSON.stringify([`pathsfile/${s.name}`, it.label ?? "", it.value ?? "", ""]), `${it.reviewed_by}|${it.reviewed_at}`); }); } catch {}
  try { raw = git("show", `${rev}:data/atlas-data.json`); } catch { return out; }
  const d = JSON.parse(raw);
  const add = (where, it) => {
    if (it.status !== "reviewed") return;
    const key = JSON.stringify([where, it.label ?? "", it.value ?? "", it.source?.url ?? ""]);
    out.set(key, `${it.reviewed_by}|${it.reviewed_at}`);
  };
  for (const m of d.molecules || []) for (const [sec, items] of Object.entries(m.sections || {})) items.forEach((it) => add(`${m.id}/${sec}`, it));
  for (const s of d.frameworks?.sections || []) s.items.forEach((it) => add(`frameworks/${s.name}`, it));
  for (const s of d.paths?.sections || []) (s.items || []).forEach((it) => add(`paths/${s.name}`, it));
  return out;
}

const commits = git("rev-list", `${base}..${head}`).split("\n").filter(Boolean);
let bad = 0;
for (const c of commits) {
  const author = git("log", "-1", "--pretty=%an", c).trim();
  if (!BOT.test(author)) continue;
  const files = git("show", "--name-only", "--format=", c).split("\n");
  const touched = files.includes("data/atlas-data.json") || files.includes("data/paths.json");
  if (!touched) continue;
  const before = reviewedAt(`${c}^`);
  const after = reviewedAt(c);
  for (const [key, val] of after) {
    if (before.get(key) !== val) {
      console.error(`Commit ${c.slice(0, 7)} by "${author}" makes or changes a reviewed entry: ${JSON.parse(key).slice(0, 2).join(" · ")}`);
      bad = 1;
    }
  }
}
if (bad) { console.error("Only a human sets reviewed (CLAUDE.md, Review gates). Refusing."); process.exit(1); }
console.log(`reviewed-status guard: ${commits.length} commit(s) checked, none by a bot sets reviewed.`);

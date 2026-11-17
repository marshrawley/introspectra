// Writes data/known-gaps.json from whatever the validator currently reports.
// Run this ONLY to record debt that pre-dates the check, never to silence a new violation.
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
let out = "";
try { execFileSync("node", ["scripts/check.mjs"], { encoding: "utf8" }); }
catch (e) { out = (e.stdout || "") + (e.stderr || ""); }
const keys = out.split("\n").filter((l) => l.startsWith("  ") && l.includes(": "))
  .map((l) => l.trim()).sort();
writeFileSync("data/known-gaps.json", JSON.stringify({
  recorded: new Date().toISOString().slice(0, 10),
  why: "Entries seeded before the validator existed. Each is a figure extracted from a paper with no source_quote recorded. Fixing one means re-reading its source, not editing this file. This list may shrink and may never grow.",
  gaps: keys,
}, null, 1) + "\n");
console.log(`recorded ${keys.length} known gaps`);

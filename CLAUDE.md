# CLAUDE.md — Introspectra

Loaded into every Claude Code session in this repo. It is the constitution. When a task
conflicts with this file, this file wins — say so and stop.

**Provenance:** derived from "CLAUDE.md (repo rules, Rule Zero)" in Google Drive, folder
02 Atlas and Website. That document governs. This file carries the sections that CI and
unattended runs depend on, plus the Atlas-specific rules below, which are new. If the two
disagree, paste the Drive version over this one and re-add the Atlas section.

## Rule Zero

Never generate, infer, paraphrase, or fill in any of the following from model knowledge:
citations, DOIs, PMIDs, authors, journals, years, sample sizes, findings; dose figures,
ranges, durations, onset times; drug interaction claims of any kind; receptor binding
affinities, Ki/EC50 values, pharmacokinetic parameters; contraindications; biographical
dates, events or attributions; legal status, statute text, or regulatory requirements.

Every such value arrives from a named external source and is stored with its source and the
date it was retrieved. A field without a source renders as an explicit not-yet-sourced
state, never as a plausible value.

The test: if you are about to write a number or a claim and you did not read it in a
document fetched during this session, stop.

This is not a style preference. A fabricated interaction warning on a harm reduction page
is a physical safety failure.

### The permitted pattern

Generation is forbidden. Extraction is required. Fetch the source, store the raw payload,
extract fields from the fetched text, store the extraction with a pointer to the exact
passage, flag for human review. Any claim that reaches a user has passed through review.

For papers, prefer JATS XML (Europe PMC fullTextXML) over rendered text: rendered
extraction silently drops species names and sub/superscripts.

## Review gates

Anything on a safety path — risk, contraindications, dose or interaction figures — requires
PhD pharmacologist sign-off, recorded in `reviewed_by` and `reviewed_at`. There is no
"pending review" publication of a dose or interaction figure.

Unattended sessions may stage review-gated content. They may never publish it. Write to a
branch, never to `main` on a safety path, and never set `status: "reviewed"`.

Every unattended run ends by writing `runs/<date>.md`: what ran, what it produced, what
needs review, what failed and why.

## Editorial register — clinical, not ritual

Calm, precise, attributive. The site never asserts; sources assert. Write "Griffiths et al.
reported", not "psilocybin produces".

Banned in system copy: medicine (as a noun for a substance), journey, sacrament, sacred,
profound, powerful, transformative, capitalised Work / Spirit / Medicine. Banned
constructions: compounds granted agency; hedge erosion ("may reduce" becoming "reduces");
unmarked reverence.

The reversal test: would you write this sentence the same way about a finding you are
sceptical of? Write psilocybin efficacy in the register you would use for ibogaine
cardiotoxicity. If they do not match, one is advocacy.

`scripts/check.mjs` enforces the vocabulary on entry text. A build that fails on vocabulary
is working correctly.

## Editorial standing decisions

- Ibogaine gets no preparation page. Its entry is why it requires cardiac screening and
  medical supervision, and how to evaluate a clinic.
- Ayahuasca's MAOI interaction list is the page, not a footnote.
- Traditional and ethnographic knowledge never files under reports. It lives in lineage.
- Legal status records always carry the date retrieved and are never presented as evergreen.
- Severity is communicated through typographic weight and structural order, never colour alone.
- Negative results are findings. A species tested and found negative is not the same as a
  species absent from the corpus.
- Taxonomic membership is never evidence of chemical content. Genus is metadata.

## The Atlas data file — rules specific to this repo

`data/atlas-data.json` is the source of truth for the Atlas. The private review page and
the public site are both built from it.

- **Two tiers.** `sourced` covers overview, in nature, research, risk, dose and legal:
  Rule Zero applies in full. `practice` covers preparation and integration only: editorial,
  attributed, and it states no dose, interaction, contraindication or legal claim. A sourced
  entry may never cite a practice entry as evidence.
- **Every sourced entry with a value carries `source.url` and a `source_quote` of at most
  15 words**, copied from the fetched text.
- **`kind: "citation"`** is the single exemption from the quote rule, for an entry whose
  value is a paper's own title. A citation entry may not state a figure; a figure means
  something was extracted, and an extraction needs a quote.
- **A null is a correct result.** An empty entry carries a note saying what was tried.
- **`status`** is one of `pending`, `unreviewed`, `draft`, `reviewed`. Only a human sets
  `reviewed`, and only with `reviewed_by` and `reviewed_at`. A run that sets it is a bug.
- **Quotes come from sources, not from other Atlas entries.** Never copy a figure from one
  card to another; re-read it from the source.
- **Record what could not be reached.** These hosts refuse automated fetch from the
  scheduled cloud session and must not be retried from it: PubChem (API and compound pages),
  ClinicalTrials.gov, Index Fungorum, MycoBank, publisher pages at pubs.acs.org, Europe PMC
  article pages, PMC article pages (CAPTCHA). A server-side ingestion job running in this
  repo is not subject to that restriction and is the right place to reach them. Do not route
  around a refused fetch with a shell command.

## Stack

Current: static HTML built by `scripts/build.mjs`, no client JavaScript, each page under
100kb, deployed from this repo. Those two budgets are the live site's own stated targets and
the build fails if a page exceeds them.

Planned, per the Drive document: Next.js App Router, TypeScript, Tailwind,
Supabase/Postgres, tsvector and GIN for keyword search, pgvector for semantic retrieval.
When that lands, the static Atlas becomes routes inside it and the citation-flow rules move
into the query layer as middleware, rejecting the insert rather than filtering in the UI.
Not yet decided: whether hosting is Netlify, as the decisions document says, or Vercel, as
the Drive stack section says.

## Unattended sessions

Permitted: ingestion, extraction into unreviewed entries, dedup, classification, code,
tests, infrastructure, non-clinical drafting within register.

Forbidden: publishing review-gated content, writing to `main` on a safety path, setting
`status: "reviewed"`, deploying, any irreversible action.

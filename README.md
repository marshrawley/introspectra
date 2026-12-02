# Introspectra

Public site, Atlas data, and the checks that keep unsourced material off the site.

## Layout

    CLAUDE.md               repo constitution, loaded into every Claude Code session
    data/atlas-data.json    the Atlas. Source of truth. Scheduled runs append to it.
    scripts/check.mjs       Rule Zero validator. Runs in CI. A violation blocks the merge.
    scripts/build.mjs       builds dist/ — static HTML, no client JS, reviewed entries only.
                            Home is the map of Before / During / After (D13). Codex (one page
                            per compound), Frameworks, Taxonomy, Help and Alliance (D14).
    static/                 copied into dist/ as is: self-hosted fonts (SIL OFL), no third-party requests
    data/known-gaps.json    violations that pre-date the validator. May shrink, never grow.
    fulltext/               openly licensed full text, manifest and coverage report (weekly Action)
    scripts/mark-reviewed.mjs   used only by the Mark reviewed Action
    runs/<date>.md          one file per unattended run: what ran, what needs review
    dist/                   build output, not committed

## The two surfaces

**The review page** is private and shows everything, including unreviewed entries, each
labelled. It is how Marshall and the reviewing pharmacologist read the corpus. It is published as a Claude
artifact and is not part of this repo's output.

**The public Atlas** is `dist/`, built by `npm run build`. It contains only entries whose
status is `reviewed` *and* which carry `reviewed_by` and `reviewed_at`. With no reviewed
entries, the build produces an index page that says so. That is the correct output, not a
failure: the gate is in the build, so no template change and no CSS mistake can leak an
unreviewed claim onto the site.

## Commands

    npm run check     # Rule Zero validator
    npm run build     # build dist/
    npm test          # check, then build

## How an entry becomes public

1. A scheduled run fetches a source, extracts a value, stores it with `source.url` and a
   `source_quote` under 15 words, sets `status: "unreviewed"`, and opens a pull request.
2. CI runs `check`. Missing source, missing quote, over-long quote, a dose figure in the
   practice tier, or a `reviewed` status with no named reviewer all fail the build.
3. A human reads the entry against its source. Marshall then runs the "Mark reviewed" Action
   (Actions tab), which sets `status`, a `reviewed_by` role label and `reviewed_at`, and opens a
   pull request. Reviewer names are not published.
4. The merge builds `dist/` and the entry appears on the site.

Step 3 is the only step a scheduled run may not perform. Branch protection on `main`
enforces that; the validator catches it if someone tries.

## Known gaps

`npm run check` reports 27 violations that pre-date it, all the same fault: a figure
extracted from a paper with no `source_quote` recorded. Nine are species concentrations in
mg/g, five are in the Risk tab and carry percentages. They are listed in
`data/known-gaps.json` and do not fail the build, so that CI stays meaningful rather than
permanently red.

The list may shrink and may never grow. A violation not on it fails the build. A gap on the
list that no longer violates also fails the build, so fixing one forces it out of the file
and the debt cannot quietly stay recorded after it is paid. Fixing a gap means re-reading
its source and recording the quote — never editing the gaps file.

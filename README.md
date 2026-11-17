# Introspectra

Public site, Atlas data, and the checks that keep unsourced material off the site.

## Layout

    CLAUDE.md               repo constitution, loaded into every Claude Code session
    data/atlas-data.json    the Atlas. Source of truth. Scheduled runs append to it.
    scripts/check.mjs       Rule Zero validator. Runs in CI. A violation blocks the merge.
    scripts/build.mjs       builds dist/ — static HTML, no client JS, reviewed entries only
    runs/<date>.md          one file per unattended run: what ran, what needs review
    dist/                   build output, not committed

## The two surfaces

**The review page** is private and shows everything, including unreviewed entries, each
labelled. It is how Marshall and Justin read the corpus. It is published as a Claude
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
3. A human reads the entry against its source. If it is right, they set `status: "reviewed"`
   and add `reviewed_by` and `reviewed_at` in that pull request, and merge.
4. The merge builds `dist/` and the entry appears on the site.

Step 3 is the only step a scheduled run may not perform. Branch protection on `main`
enforces that; the validator catches it if someone tries.

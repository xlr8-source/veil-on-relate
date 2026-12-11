# Pre-submit checklist

Run through this list before the entry is submitted. Each line is a change the code cannot make by itself.

- [ ] set REPO_URL to the public Relate repo: `web/src/pages/shared/config.ts`. It is the owner's GitHub account for now (owner ruling RV30).
      With a repository address the footer report link, the Landing clone point and the repo credit turn on by themselves (`PUBLIC_REPO`).
- [ ] Check the GitHub mark in the header against the official file (see the GitHub mark line in `web/THIRD-PARTY.md`).
- [ ] Build the site to deploy with `make web-public` (the Relate logo and Archie ship, unmodified, with the Apache-2.0 text and the notice beside them, and the gate allows exactly those five files) and deploy only `web/dist-public`, never `web/dist-site`.
- [ ] Build the public repo's tree with `make public-tree OUT=<new folder outside the repo>` and use it only if the last line says `publish-check: PASS`.
      The command takes `git archive HEAD`, strips `SOURCES.json` of `web/brand-neo4j/` and the standalone Neo4j logo file,
      and runs the publish gate (`web/scripts/publish-check.mjs`): only the three official brand files with the Apache-2.0 text and `NOTICE.md` beside them, no other mark by bytes, name, base64 or logo path data.
      `make publish-check DIR=<folder>`
      re-runs the gate on a tree. Run it from this private repo: the gate compares against the marks here.

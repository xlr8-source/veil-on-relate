# Notice: logos in the Landing's credits and stack wall

The Relate by Neo4j lockup is not in this folder: it is the one Relate logo of the whole site, kept in `web/brand-neo4j/` (see the notice there) and
shown as an image in every build (`web/src/brandSwitch.ts` is the one place that turns it off).

The Neo4j logo (`neo4j-logo.svg`) is a mark of Neo4j, Inc. (Neo4j Trademark Policy and Guidelines, https://legal.neo4j.com.) It is the file
neo4j.com uses in its own header (`https://dist.neo4j.com/wp-content/uploads/20230926084108/Logo_FullColor_RGB_TransBG.svg`), kept byte for byte.
The Neo4j box of Credits and stack on Home shows it unchanged in every build (owner #995); the bundle gate lets that one file through by name and bytes.
The organiser's permission covers the Relate logo and Archie.

The Python logo is a trademark of the Python Software Foundation. TypeScript and its logo are trademarks of Microsoft Corporation.
Both are shown unchanged, only to credit the tools VEIL is built with.

The tool logos are the projects' own files, kept byte for byte and scaled only, shown to credit the tools VEIL is built with:
`vite-logo.svg` (vite.dev), `vitest-logo.svg` (vitest.dev), `d3-logo.svg` (d3js.org), `pytest-logo.svg` (the pytest repository),
`preact-logo.svg` (the Preact repository) and `sigma-logo.svg` (the sigma.js repository). Their names and marks belong to the projects and their
owners; the project licence is recorded per file in `SOURCES.json` (no separate logo terms were found with the files). graphology has no logo
file we could fetch, so the wall shows its name in type (`SOURCES.json`, "wordmarks").

All of these files are not covered by this repository's licence.
No logo here suggests that its owner endorses VEIL. Sources, terms, fetch times and sha256: `SOURCES.json`.

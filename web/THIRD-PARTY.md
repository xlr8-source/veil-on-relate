# Third-party software

Every npm package the web app needs, with the licence its lockfile entry declares. The allowed licences are MIT, Apache-2.0,
BSD (2 and 3 clause) and ISC. `src/licences.test.ts` fails when a package of `package-lock.json` is missing here, has another
version or licence, or is not on the allowed list. Add a row in the same format when you add a package.

Runtime packages end up in the shipped bundle. Build and test tools never do.

## Runtime

| Package | Version | Licence |
|---|---|---|
| @relate/relate-wasm | 1.0.1 | Apache-2.0 |
| @tweenjs/tween.js | 25.0.0 | MIT |
| @types/trusted-types | 2.0.7 | MIT |
| accessor-fn | 1.5.3 | MIT |
| bezier-js | 6.1.4 | MIT |
| canvas-color-tracker | 1.3.2 | MIT |
| d3-array | 3.2.5 | ISC |
| d3-binarytree | 1.0.2 | MIT |
| d3-color | 3.1.1 | ISC |
| d3-dispatch | 3.0.2 | ISC |
| d3-drag | 3.0.1 | ISC |
| d3-ease | 3.0.2 | BSD-3-Clause |
| d3-force | 3.0.1 | ISC |
| d3-force-3d | 3.0.6 | MIT |
| d3-format | 3.1.3 | ISC |
| d3-interpolate | 3.0.2 | ISC |
| d3-octree | 1.1.0 | MIT |
| d3-quadtree | 3.0.2 | ISC |
| d3-scale | 4.0.3 | ISC |
| d3-scale-chromatic | 3.1.1 | ISC |
| d3-selection | 3.0.1 | ISC |
| d3-time | 3.1.1 | ISC |
| d3-time-format | 4.1.1 | ISC |
| d3-timer | 3.0.2 | ISC |
| d3-transition | 3.0.2 | ISC |
| d3-zoom | 3.0.1 | ISC |
| dompurify | 3.5.0 | (MPL-2.0 OR Apache-2.0) |
| events | 3.3.0 | MIT |
| float-tooltip | 1.8.1 | MIT |
| force-graph | 1.52.1 | MIT |
| graphology | 0.26.0 | MIT |
| graphology-types | 0.24.8 | MIT |
| graphology-utils | 2.5.2 | MIT |
| index-array-by | 1.4.2 | MIT |
| internmap | 2.0.3 | ISC |
| kapsule | 1.16.3 | MIT |
| lodash-es | 4.18.1 | MIT |
| preact | 11.2.0 | MIT |
| sigma | 4.0.6 | MIT |
| tinycolor2 | 1.6.0 | MIT |

## Build and test tools

| Package | Version | Licence |
|---|---|---|
| @esbuild/aix-ppc64 | 0.28.2 | MIT |
| @esbuild/android-arm | 0.28.2 | MIT |
| @esbuild/android-arm64 | 0.28.2 | MIT |
| @esbuild/android-x64 | 0.28.2 | MIT |
| @esbuild/darwin-arm64 | 0.28.2 | MIT |
| @esbuild/darwin-x64 | 0.28.2 | MIT |
| @esbuild/freebsd-arm64 | 0.28.2 | MIT |
| @esbuild/freebsd-x64 | 0.28.2 | MIT |
| @esbuild/linux-arm | 0.28.2 | MIT |
| @esbuild/linux-arm64 | 0.28.2 | MIT |
| @esbuild/linux-ia32 | 0.28.2 | MIT |
| @esbuild/linux-loong64 | 0.28.2 | MIT |
| @esbuild/linux-mips64el | 0.28.2 | MIT |
| @esbuild/linux-ppc64 | 0.28.2 | MIT |
| @esbuild/linux-riscv64 | 0.28.2 | MIT |
| @esbuild/linux-s390x | 0.28.2 | MIT |
| @esbuild/linux-x64 | 0.28.2 | MIT |
| @esbuild/netbsd-arm64 | 0.28.2 | MIT |
| @esbuild/netbsd-x64 | 0.28.2 | MIT |
| @esbuild/openbsd-arm64 | 0.28.2 | MIT |
| @esbuild/openbsd-x64 | 0.28.2 | MIT |
| @esbuild/openharmony-arm64 | 0.28.2 | MIT |
| @esbuild/sunos-x64 | 0.28.2 | MIT |
| @esbuild/win32-arm64 | 0.28.2 | MIT |
| @esbuild/win32-ia32 | 0.28.2 | MIT |
| @esbuild/win32-x64 | 0.28.2 | MIT |
| @jridgewell/resolve-uri | 3.1.3 | MIT |
| @jridgewell/sourcemap-codec | 1.6.0 | MIT |
| @jridgewell/trace-mapping | 0.3.31 | MIT |
| @rollup/rollup-android-arm-eabi | 4.68.3 | MIT |
| @rollup/rollup-android-arm64 | 4.68.3 | MIT |
| @rollup/rollup-android-x64 | 4.68.3 | MIT |
| @rollup/rollup-darwin-arm64 | 4.68.3 | MIT |
| @rollup/rollup-darwin-x64 | 4.68.3 | MIT |
| @rollup/rollup-freebsd-arm64 | 4.68.3 | MIT |
| @rollup/rollup-freebsd-x64 | 4.68.3 | MIT |
| @rollup/rollup-linux-arm-gnueabihf | 4.68.3 | MIT |
| @rollup/rollup-linux-arm-musleabihf | 4.68.3 | MIT |
| @rollup/rollup-linux-arm64-gnu | 4.68.3 | MIT |
| @rollup/rollup-linux-arm64-musl | 4.68.3 | MIT |
| @rollup/rollup-linux-loong64-gnu | 4.68.3 | MIT |
| @rollup/rollup-linux-loong64-musl | 4.68.3 | MIT |
| @rollup/rollup-linux-ppc64-gnu | 4.68.3 | MIT |
| @rollup/rollup-linux-ppc64-musl | 4.68.3 | MIT |
| @rollup/rollup-linux-riscv64-gnu | 4.68.3 | MIT |
| @rollup/rollup-linux-riscv64-musl | 4.68.3 | MIT |
| @rollup/rollup-linux-s390x-gnu | 4.68.3 | MIT |
| @rollup/rollup-linux-x64-gnu | 4.68.3 | MIT |
| @rollup/rollup-linux-x64-musl | 4.68.3 | MIT |
| @rollup/rollup-openbsd-x64 | 4.68.3 | MIT |
| @rollup/rollup-openharmony-arm64 | 4.68.3 | MIT |
| @rollup/rollup-win32-arm64-msvc | 4.68.3 | MIT |
| @rollup/rollup-win32-ia32-msvc | 4.68.3 | MIT |
| @rollup/rollup-win32-x64-gnu | 4.68.3 | MIT |
| @rollup/rollup-win32-x64-msvc | 4.68.3 | MIT |
| @types/chai | 5.2.3 | MIT |
| @types/deep-eql | 4.0.2 | MIT |
| @types/estree | 1.0.10 | MIT |
| @types/node | 26.6.6 | MIT |
| @typescript/typescript-aix-ppc64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-darwin-arm64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-darwin-x64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-freebsd-arm64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-freebsd-x64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-arm | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-arm64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-loong64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-mips64el | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-ppc64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-riscv64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-s390x | 7.0.2 | Apache-2.0 |
| @typescript/typescript-linux-x64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-netbsd-arm64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-netbsd-x64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-openbsd-arm64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-openbsd-x64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-sunos-x64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-win32-arm64 | 7.0.2 | Apache-2.0 |
| @typescript/typescript-win32-x64 | 7.0.2 | Apache-2.0 |
| @vitest/mocker | 5.1.0 | MIT |
| @vitest/spy | 5.1.0 | MIT |
| ajv | 8.20.0 | MIT |
| assertion-error | 2.0.1 | MIT |
| chai | 6.3.0 | MIT |
| es-module-lexer | 2.3.2 | MIT |
| esbuild | 0.28.2 | MIT |
| estree-walker | 3.0.3 | MIT |
| expect-type | 1.4.0 | Apache-2.0 |
| fast-deep-equal | 3.1.3 | MIT |
| fast-uri | 3.1.9 | BSD-3-Clause |
| fdir | 6.5.0 | MIT |
| fsevents | 2.3.3 | MIT |
| graphology-layout-forceatlas2 | 0.10.1 | MIT |
| json-schema-traverse | 1.0.0 | MIT |
| magic-string | 1.4.5 | MIT |
| nanoid | 3.3.20 | MIT |
| obug | 3.0.0 | MIT |
| picocolors | 1.1.1 | ISC |
| picomatch | 4.0.7 | MIT |
| playwright-core | 1.64.1 | Apache-2.0 |
| postcss | 8.5.33 | MIT |
| preact-render-to-string | 6.8.3 | MIT |
| require-from-string | 2.0.2 | MIT |
| rollup | 4.68.3 | MIT |
| source-map-js | 1.2.2 | BSD-3-Clause |
| std-env | 4.3.0 | MIT |
| tinybench | 6.2.3 | MIT |
| tinyexec | 1.3.1 | MIT |
| tinyglobby | 0.2.17 | MIT |
| typescript | 7.0.2 | Apache-2.0 |
| undici-types | 8.9.0 | MIT |
| vite | 7.3.8 | MIT |
| vitest | 5.1.0 | MIT |
| why-is-node-running | 3.2.1 | MIT |

## Rulings recorded here

- UI library is Preact, not React. JSX is compiled by
  esbuild (Vite's own transform) with `jsxImportSource: "preact"`. No `@preact/preset-vite` and no Babel: nothing extra to license.
  `preact-render-to-string` is a dev dependency used only by the shell test (server rendering, no jsdom). A test
  (`src/pins.test.ts`) fails if react, react-dom, scheduler or their types come back into the dependency tree.
- Build tool is Vite 7, not Vite 8. Vite 8 pulls lightningcss, which is MPL-2.0 and fails the licence rule above.
- Licence notices in the shipped bundles (a `THIRD-PARTY-LICENSES.txt` in both dist folders, built from each runtime package's LICENSE, with a
  test) are planned for the release check and are not done yet.

- S3b: `d3-force` (ISC, with its three ISC helpers), not graphology's ForceAtlas2, runs the live physics: ForceAtlas2 has no rest
  length or strength per link, no cooling that is guaranteed to stop, and no way to pin a dragged node while the rest keeps moving,
  so it cannot give the springy drag of the target feel (nodes repel, links are soft springs, drag, neighbours follow, rest).
  ForceAtlas2 stays for the offline layout that `scripts/build-data.mjs` precomputes and for the large size steps; it is a build tool
  (`devDependencies`), never in the shipped bundle. No d3 type package is added: `src/graph/d3-force.d.ts` declares the few calls used.
- S3b: `@sigma/edge-curve` 3.1.0 (MIT) was checked and not used. It imports `EdgeProgram` as a value from `sigma/rendering`, which sigma 4
  exports as a type only, and sigma 4 draws soft curved arcs and arrowheads itself (`pathCurved`, `extremityArrow`). It is not in the
  lockfile.

## Fonts and brand files (not npm packages)

These are copied files, not dependencies, so they are not in the lockfile and not in the tables above. Each font is self-hosted
as woff2 under `public/fonts/<family>/`, unchanged from its official upstream, with the upstream licence text beside it.
`src/theme/theme.test.ts` checks the files, the licence texts and these lines.

The UI font is Figtree and the display font is Bricolage Grotesque (the owner's pick); the other candidates were removed.

- Figtree, variable (wght 300 to 900): SIL Open Font Licence 1.1 (OFL-1.1). Source: github.com/erikdkennedy/figtree at commit 032dfa7,
  `fonts/webfonts/Figtree[wght].woff2`. Licence text: `public/fonts/figtree/OFL.txt`. UI and chat text.
- Bricolage Grotesque, variable (opsz, wdth, wght): OFL-1.1. Source: github.com/ateliertriay/bricolage at commit 84745e5,
  `fonts/webfonts/BricolageGrotesque[opsz,wdth,wght].woff2`. Licence text: `public/fonts/bricolage-grotesque/OFL.txt`. Headings.
- JetBrains Mono, Regular and SemiBold: OFL-1.1. Source: github.com/JetBrains/JetBrainsMono release v2.304, `fonts/webfonts/`.
  Licence text: `public/fonts/jetbrains-mono/OFL.txt`. Cypher and code only; ligatures are switched off.
- Each licence text was read on 15 Nov 2026 from the upstream file that ships beside the font: all three are SIL OFL 1.1, and none of the
  copyright lines declares a Reserved Font Name. The woff2 files are the upstream files unchanged (only the file names lost their
  brackets). Figtree and Bricolage Grotesque carry the `tnum` feature (tabular figures), read from their GSUB tables.
- `public/brand/lockup-light.svg` and `public/brand/lockup-dark.svg`: the split VEIL lockup. The VEIL name and its lockup and logo marks are the
  author's own brand, not third-party material. They are not MIT: the root `LICENSE` has an exception line for `web/public/brand/` (all rights reserved).
- Courier Prime, Regular and Bold: OFL-1.1. Upstream github.com/quoteunquoteapps/CourierPrime, the two upstream web font files unchanged (the
  `-latin` suffix dropped from the file names; sha256 `f8713cafde7a817d0caca8b1510786d62419da69880fe0ba8bf165cb3b75bfb6` regular,
  `2ed6f6622bb73e136b0c517fa8ef6231c84f737f9a0b5076423c5c46f0a64190` bold). Self-hosted at `public/fonts-hero/courier-prime/` with the licence
  text `public/fonts-hero/courier-prime/OFL.txt` (sha256 `9a755af092b494944c99f471be6fddd19b006a448fefdc4717e4ee0aa09a97b0`); no Reserved Font Name is declared.
  It is the font of the hero's tags only, declared in `src/home-hero/home-hero.css` so it loads with the hero chunk and nowhere else; the app text stays
  Figtree, and mono stays for Cypher. The folder is `fonts-hero`, not `fonts`: `src/theme/theme.test.ts` pins the list of folders in `public/fonts`.
  The hero's import graph holds one package, `preact` (MIT), checked by `src/home-hero/imports.test.ts`.
- The Relate by Neo4j lockup (`relate-lockup-light.svg`: the one Relate logo on the site, shown as an image; the dark file and the pixel logomark files
  are retired) and Archie in two poses (`archie-relate-laptop.webp`, `archie-mascot.png`): trademarks or works of Neo4j, Inc., NOT under this repository's MIT licence. Official files,
  unmodified, in `web/brand-neo4j/` (own notice in `NOTICE.md`, root `LICENSE` has the exception line). Sources: the official Relate site (relatedb.ai)
  and github.com/relatedb/relate-web at commit 19c5b1c (`public/brand/`, `public/img/`), fetched 15 Nov 2026, and the default pose from the brand kit of the same repository (`public/brand/04_Mascot/`, commit c60d8d8), fetched 27 Nov 2026; URL, time, sha256 and size per file are in
  `web/brand-neo4j/SOURCES.json`. The upstream Apache-2.0 text sits beside them (`LICENSE-relate-web-Apache-2.0.txt`); it is a copyright licence and grants no trademark right.
  The organiser of the hackathon has said the Relate logo and Archie may be used unmodified. All three files ship in every build, the deployable one
  (`make web-public`) included: `src/brandSwitch.ts` is the one place that turns them off, and `scripts/check-bundle.mjs` lets exactly these three files
  and the Apache-2.0 text and `NOTICE.md` beside them through by name and bytes (a build without either notice file fails) and fails every other file from that folder. They are not endorsed by Neo4j: the footer carries the trademark line.
  `make public-tree` keeps the five files (the three official ones, the Apache-2.0 text and `NOTICE.md`) in the public tree, strips `SOURCES.json` of the folder and `neo4j-logo.svg` (below), and
  `scripts/publish-check.mjs` gates that tree. `src/brandSwitch.test.ts` checks both states.
- The logos on the Landing's credits wall (`web/src/pages/landing/logos/`): official files, kept byte for byte, NOT under this repository's MIT
  licence (the root `LICENSE` has the exception line; own notice in `logos/NOTICE.md`; URL, fetch time, sha256, size and terms per file are
  in `logos/SOURCES.json`, held to the files by `src/pages/landing/logos.test.ts`). They credit the project and its tools and suggest no endorsement.
  - The Relate by Neo4j lockup (`relate-lockup-light.svg`) is in `web/brand-neo4j/`, not here. Source: the inline svg in the header of https://relatedb.ai/.
    Terms: Neo4j Trademark Policy and Guidelines (https://legal.neo4j.com); trademarks of Neo4j, Inc.; shown unchanged as an image, in every build.
  - `neo4j-logo.svg`, the Neo4j logo in full colour. Source: https://dist.neo4j.com/wp-content/uploads/20230926084108/Logo_FullColor_RGB_TransBG.svg (the file the
    neo4j.com header shows). Terms: Neo4j Trademark Policy and Guidelines (https://legal.neo4j.com); trademark of Neo4j, Inc. The standalone Neo4j logo ships in every build,
    scaled and unmodified, in step 3 of the ownership example on Home (owner #995); the bundle gate lets that one file through by name and bytes.
  - `python-logo-only.svg`, the Python logo (two snakes). Source: https://s3.dualstack.us-east-2.amazonaws.com/pythondotorg-assets/media/files/python-logo-only.svg, linked from
    https://www.python.org/community/logos/. Terms: PSF Trademark Usage Policy (https://www.python.org/psf/trademarks/); unaltered logo, to state that VEIL is written in Python.
  - `ts-logo-128.svg`, the TypeScript logo. Source: member of https://www.typescriptlang.org/branding/typescript-design-assets.zip. Terms: the TypeScript branding page
    (https://www.typescriptlang.org/branding/): used as the tool's mark, not as VEIL's logo, shape unmodified, not part of any logo of ours.
  - Tool logos of the stack wall, each the project's own file, byte for byte, scaled only; the licence given is the project's own (no separate logo terms were found with the files), the name and mark belong to their owners:
    - `vite-logo.svg`: https://vite.dev/logo.svg (MIT).
    - `vitest-logo.svg`: https://vitest.dev/logo.svg (MIT).
    - `d3-logo.svg`: https://d3js.org/logo.svg (ISC; stands for d3-force).
    - `pytest-logo.svg`: https://raw.githubusercontent.com/pytest-dev/pytest/main/doc/en/img/pytest_logo_curves.svg (MIT).
    - `preact-logo.svg`: https://raw.githubusercontent.com/preactjs/preact/8b0bcc927995c188eca83cba30fbc83491cc0b2f/logo.svg (MIT; the file the Preact README names).
    - `sigma-logo.svg`: https://raw.githubusercontent.com/jacomyal/sigma.js/main/packages/website/public/img/logo-sigma-text.svg (MIT; the file the sigma README names).
    - graphology has no logo file we could fetch (BLOCKED-graphology, see `logos/SOURCES.json` "wordmarks"): the wall shows its name as a wordmark.
- The GitHub mark in the header (`web/src/app/shell.tsx`, the `GITHUB_MARK` path; owner ruling RV30): the official mark as Primer Octicons `mark-github` (16 px),
  https://github.com/primer/octicons (MIT). Terms: GitHub Logos and Usage, https://github.com/logos: the mark unchanged, one colour (currentColor), only
  to link to GitHub. Retyped from the published path data, not fetched (the lane had no web access); check it against the official file before submission.

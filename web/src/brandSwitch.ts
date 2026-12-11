// THE brand switch. One constant for the three official files of web/brand-neo4j/ that ship: the Relate logo (the lockup, in three places only: the footer of every page and
// on the Landing the strip under the hero and the credits tile; D-62: not the header) and Archie (two poses: the chat avatar and the Landing's pair figure). This is the only place the flag is
// written; vite.config.ts reads it (brandFor) and defines it into every build.
//   true  (D-59, owner #631): the three files ship in EVERY build, the deployable one (make web-public) included, the credit carries the logo,
//         the chat persona is Archie, and the trademark line sits under the footer credit. All three files are used unmodified (scaling only).
//   false                    : no brand file and no reference to one reaches any build; the V mascot is the chat persona and the credit is text.
// The Neo4j logo (owner #995) is drawn only with this switch on (Landing.tsx, the Neo4j box of Credits and stack), one unmodified file that the bundle gate allows by name and bytes.
// The Landing credits still name Neo4j in words.
// The gates: scripts/check-bundle.mjs lets exactly the three files and, beside them, the Apache-2.0 text and the notice (NOTICE.md) through by name and bytes and fails anything else from the brand folder, any copy of the
// Neo4j logo beyond its one allowed file, and any symlink; scripts/publish-check.mjs does the same for the public tree (make public-tree), from the same list of five names.
// If Neo4j says no: set this to false (the one place), then delete web/brand-neo4j/ and the code behind the flag (brandAssets.ts, the
// `BRAND_ON` branches in brand.ts, mascot/registry.ts, the footer logo in app/shell.tsx and the
// brand parts of pages/landing). Tests: src/brandSwitch.test.ts.
export const BRAND_ASSETS = true;

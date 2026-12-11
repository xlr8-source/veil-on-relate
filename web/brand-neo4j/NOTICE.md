# Notice: Relate, Neo4j and Archie brand files

Relate, Neo4j and Archie are trademarks or works of Neo4j, Inc., used to credit the project's foundation; not covered by this repository's licence.

Neo4j is a trademark or registered trademark of Neo4j, Inc. or its subsidiaries in the United States and/or other countries.
(Wording from the Neo4j Trademark Policy and Guidelines, https://legal.neo4j.com.)

## What is in this folder

| File | What it is |
|---|---|
| `relate-lockup-light.svg` | The unmodified Relate by Neo4j lockup from the relatedb.ai header. It ships in every build and is drawn in the footer of every page and on the Landing in the strip under the hero, step 3 of the ownership example and the credits tile. |
| `archie-relate-laptop.webp` | Archie, the Relate mascot, official image: typing on a laptop. It ships in every build, shown in the Landing's pair figure beside the V. |
| `archie-mascot.png` | Archie, the Relate mascot, official brand-kit image: the flat 2D default pose, front view, smiling (512 by 411). It ships in every build, shown as the chat avatar, drawn 28 px high at its own ratio, beside the V. Source: https://github.com/relatedb/relate-web/blob/c60d8d852145b9b946b8a0db9a4f83fa94208533/public/brand/04_Mascot/PNG/archie-mascot%40512w.png (sha256 573e3b47d31946b36580c65ee2ca4a86c181a821d45b04a9cd335752524f0db3). |
| `LICENSE-relate-web-Apache-2.0.txt` | The Apache-2.0 text of the repository the files come from. It is a copyright licence only. It gives no right to the marks. It ships in every build, beside the official files. |
| `NOTICE.md` | This file. It ships in every build, beside the official files. |
| `SOURCES.json` | Where each file came from: URL, fetch time, sha256 and size. |

Only the first five files ship: the three official files, the Apache-2.0 text and this notice (Apache-2.0 asks for the text and the notice wherever the files are distributed). `SOURCES.json` stays in the repository and never goes into a build.

## Rules these files follow

- The official files are unchanged and are not redrawn, cropped, re-encoded or animated. The only change anywhere is scaling by size.
  The page around Archie moves; the image does not.
- Archie has one pose per spot, and the same pose is never drawn twice: the laptop in the Landing's pair figure, the default pose as the chat avatar.
  The brand kit's faceless arch (the logo shape) and its sparkle flair (the same smile) are not shipped.
- The Relate logo is used only to credit and identify the product this project runs on (Relate by Neo4j). Archie, unmodified, is shown
  as the chat avatar and in the Landing's pair figure. None of it is used to suggest that Neo4j sponsors, endorses or is affiliated with this project.
  This project is not endorsed by Neo4j, and the footer says so in the trademark line.
- The Relate logo is never larger than the VEIL mark it sits beside. Relate and Archie are used as names, never as the name of this product.
- The standalone Neo4j logo ships in every build as one unchanged image in the Neo4j box of Credits and stack on Home (owner #995). It is not one of these files:
  the bundle gate lets that one file through by name and bytes. The organiser's permission covers the Relate logo and Archie. For the separate Neo4j logo and terms, see `web/src/pages/landing/logos/NOTICE.md`.
- This folder is outside the MIT licence of the rest of the repository (see the exception line in the root `LICENSE`).
- Every build ships the five files (`BRAND_ASSETS` is true in `web/src/brandSwitch.ts`, the one place that turns the three official files off). The deployable build
  (`make web-public`) is gated by `scripts/check-bundle.mjs`: exactly these five files, by name and bytes, may be in `brand-neo4j/` of the output, and a build that
  holds one official file without the other two, the Apache text or this notice fails; any other file from this folder, any copy of a mark elsewhere, any copy of the Neo4j logo beyond its one allowed file and any symlink fail it. Delete this folder and the switch file
  together if Neo4j asks.
- `make public-tree` builds the public tree with these five files, without `SOURCES.json` and without the standalone Neo4j logo, and
  `scripts/publish-check.mjs` fails a public tree that holds any other file from this folder, lacks the Apache text or this notice while it holds the
  lockup or Archie, changed a byte of any of the five, or holds any mark outside its place, by bytes, name, base64 or logo path data.
- Official sources: https://relatedb.ai and https://github.com/relatedb/relate-web (public/img, public/brand).

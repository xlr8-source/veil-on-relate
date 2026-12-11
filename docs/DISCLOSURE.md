# Before and during the contest

This text is written to be pasted unchanged on the Devpost page. The demo counts below come from the files in `snapshots/demo/`.

## The short version

Built during the contest. The idea, the name VEIL and the ownership know-how come from the author's earlier VEIL project. No code or data from it is in this repository.

The earlier project, VEIL, was a UK company-ownership graph on another database.

How it was built: in a private repository from 14 Nov 2026, then published here as one snapshot. AI agents co-wrote most of the code, under review gates.

## What this entry takes from VEIL, and what it does not

| Item | State here |
| --- | --- |
| The idea and the name VEIL | From the earlier project. Only the idea and the name. |
| The two VEIL lockup files (`web/public/brand/lockup-light.svg`, `lockup-dark.svg`) | Drawn during the contest. They are the author's own brand, all rights reserved (see `LICENSE`). |
| The ownership know-how: how control, chains, loops, nominee officers and formation agents appear in public registers | Used to design the invented world and the query rules. The rules are written new for this project (see the header of `src/ubograph/vocab/natures.py`). |
| Code | Built during the contest. None of it comes from the earlier project. |
| Data | None from the earlier project. This entry ships invented data only and connects to no register. |
| The data pipeline that read public register files | Not in this repository. There is no fetch or ingest code here. |
| Fonts | Third-party, under the SIL Open Font Licence 1.1. They are listed with the other fonts in `web/THIRD-PARTY.md`. |
| The two Courier Prime font files (`web/public/fonts-hero/courier-prime/CourierPrime-Regular.woff2`, `CourierPrime-Bold.woff2`) | Third-party, under the SIL Open Font Licence 1.1, unchanged from the public release. They are not the author's work. |

## What was built during the contest

- Data contracts, the Relate 1.0.1 store build and feature probes, data and privacy rules, key handling and the secret scan.
- The invented demo world, the web app (Landing, Explore, chat panel), build-time analytics, and the pack and loader for Relate in the browser tab.
- The fresh-clone check, the agent loop and the Ask door Worker with its cost guard, and the gated public build.
- Relate in the tab on Explore, eight whole-graph tools, the answer checks and the invented-data-only pass.
- The live Relate graph and worked example, the demo database `relate-demo.rl`, the README and these documents.

## Data and licences

All company, person and ownership rows are invented. The demo world is in `snapshots/demo/` (488 companies, 69 entities, 243 people, 726 links) and was generated for this project. Country names are a public reference list, credited in the README. Fonts and packages are listed with their licences in `web/THIRD-PARTY.md`. The repo is MIT licensed, except the files named in the exception lines of `LICENSE`, among them the two VEIL lockup files, which are all rights reserved.

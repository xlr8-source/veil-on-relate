# Changelog

All notable changes are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- PAGES-1095: a Cloudflare Pages build with no key slot: `vite build --mode pages` (`npm run build:pages`, `make web-pages`) writes web/dist-pages, with the fixture door only (no paste field, no Add your AI key button, no byok chunk, no Anthropic host and no key-add in any file). Its Ask gate keeps the line, the `make ai-dev` command and the README pointer; the bundle gate has a new `--pages` check that proves it. The other builds are unchanged. REPO_URL is now https://github.com/xlr8-source/veil-on-relate (the footer report link, the Landing repo credit and the corrections line follow it), and the README top names the site, https://veil-on-relate.pages.dev.

### Fixed

- FIX-1101: README Keys, docs/AI-USE.md and AGENTS.md say one thing: the public site has no AI and no key slot, and live Ask means a clone with your own key (AGENTS.md has a new section for an agent CLI). The planned public-door window text is gone. No behaviour changed.

- SNAKE-1086 (OWNER-1086 step 5): a drag in Explore's Focus view, reached from the 1k, no longer bends the chain into a W. The engine keeps the 1k's link length when the view steps down, so the first pull no longer wakes every link at a third of its length (sharpest bend of the demo chain under a scripted pull: 153 degrees before, 75 after).
- Live Ask can draw a card directly from verified results, and a refused card keeps its fallback on the named subject. The Worker returns invalid arguments for known tools as recoverable tool errors so the model can correct a call without ending the question. The live line "The answer card could not be drawn. The verified results are shown below." is gone (`PRESENT_REFUSED` is deleted): when the card is refused twice, or a written answer is held back, the page draws the default card of the result read about the subject named in the question, and when no read result is about that subject the answer is the one line "No answer card was made." with no card under it.

### Changed (CONTROL-1087 and FIX-1087, owner; not deployed)

- The card for a person, entity or company that holds or serves companies now also shows who holds them (owner: "Make the card also show who controls the companies."). After the list of companies comes the section "Who holds these companies": one row per holder of each company among the first ten listed, saying which company it holds and the band as the store files it, with the controller, the company and the link lit on the graph. A holder is any holder of the company other than the subject itself, whose own links stay in the list above. The title says "holds", not "controls", because the rows are every holder whatever the band: a 25 to 50 percent holding, or significant influence alone, is not control, and four of the ten Westmere rows are of that kind (REVIEW-1087 P1-1, decision D-107). Westmere Company Secretaries Limited lists 10 holders for its 10 shown companies and lights 21 nodes and 20 links; Pelvorn Nominees Limited lists 3 (Ostrevan Participations S.a r.l. holds Ostrevan Holdings Ltd, which holds the other two) and lights 8 nodes and 6 links.
- The band is worded as the Loops card words it (`controllerBand` in `web/src/agent/cardBlocks.ts`): shares and votes filed in the same range say the range alone ("75 percent or more"), a link filed with votes alone says "more than 50 and under 75 percent of votes", shares alone says "of shares", and a right follows after "; " ("right to appoint directors", "significant influence"). A voting-rights-only link is never worded as a stake. The page walkers have only the page graph, which keeps no shares-or-votes split, so on them a holder row names the company and no band; Relate in the tab and the local door give the bands.
- How: the whole-graph read `owner_view` already read every link into the companies for its "shares companies" rows, so it now returns the holders as one more group (a "Company" column and the link text "holds a company this one holds or serves", for the first `k` companies; the model reads them too). The fixed read `nbr_typed_in` also returns `r.bands` (the e2e spec's column check follows), and a Relate result carries `linkBands`, the bands by link id, next to the table; the table itself is the same on every engine. The default view draws the section from those rows (`ownerViewBlocks` in `web/src/agent/defaultView.ts`), so a saved card, a held answer and a refused card all get it. A card the model writes with an `owner` or `company` block no longer draws those rows as a group of its own ("Holds a company this one holds or serves", with no company and no band beside each name); that section belongs to the saved card (REVIEW-1087 P2-1).
- New tests in `web/src/agent/ownerControllers.test.ts` (the live flow for Westmere and Pelvorn on the page walkers and on real Relate, the band words, no "control" word in any section title or row text, and no group made of the holder rows in a model-written `owner` block). Three tests that pinned the old rows now pin the new ones: the link kinds of `owner_view` (`ownerViews.test.ts`), the sidecar of a Relate door (`localWhole.equality.test.ts`) and the posted `nbr_typed_in` text (`wholeTab.equality.test.ts`).

### Changed (RERECORD-1075, Orbit #1075 and #1078; not deployed)

- Ask's recorded worked examples (#1075) are re-recorded on the renamed demo. Each showcase question was asked of the AI through the local door exactly as the page sends it (the question as displayed, the only user text, lower-cased by the page's own `normalizeQuestion`; no hint, no tool name, no answer in the prompt), up to three times, and the first recording whose lead is true in the store and names its subject was kept. The set is six showcase examples and the two charts: Raven Partners Ltd (8 lit nodes), Anchor Ltd (8), Zorvex Q. (121), Heath Property Ltd (8), Harrow Wood Labs Ltd (6) and the graph-wide loops (10). Raven, Heath and Harrow Wood use the page's own chain sentence, the one live Ask writes; the Anchor and Zorvex leads are the page's own sentences from the AI's run. Three showcase questions (Ostrel B., Westmere, Pelvorn) had no qualifying recording in three tries and were not in this first set; Ostrel B. and Pelvorn Nominees Limited were added afterwards by RERECORD-1083 (next entry), and Westmere Company Secretaries Limited by RERECORD-1086 (the entry after that); no lead is hand-written. The loops question is whole-graph, so it has no subject: its lead, "3 ownership loops in this data.", is recording attempt 2's (the page's own), and it is the one named exception to the named-subject rule (`NO_SUBJECT` by id in recordedExamples.test.ts). Its card is the card over re-run store rows. The Loops, Anchor and Zorvex cards are curated from earlier layouts over re-run rows. The loops card names Ugo B.'s Ivy Media link as "more than 25 up to 50 percent of votes" (the store row files `votes_25_50` alone) under the heading "Shares or votes". Harrow Wood Labs Ltd keeps its earlier id, `recorded-q158`, so a saved case address made before the re-record still opens it. Every attempt is kept in `.factory/reports/RERECORD-1075-RECORDINGS.jsonl`. The Zorvex table labels shares and votes as filed by Relate. Each curated card credits its lead to a dated AI-assisted run and gives the count of verified rows and the Relate version used to verify them.
- RERECORD-1083 (#1083): Ostrel B. and Pelvorn Nominees Limited are recorded again on the fixed live loop, each asked as displayed, with the first recording whose lead is true in the store and names its subject; Westmere Company Secretaries Limited was not recorded here (the first recording did not name its subject, and two more tries ended with relate_required); RERECORD-1086 records it (see the next entry), so the set is eight showcase examples and the two charts, and Westmere makes nine.
- RERECORD-1086 (#1086): Westmere Company Secretaries Limited is recorded as the ninth showcase example, asked as displayed ("Which companies use Westmere Company Secretaries Limited, and who controls them?") through the local door, first attempt. Its lead, "Westmere Company Secretaries Limited holds or serves 40 companies.", is the page's own sentence and is true in the store (40 officer links, no control link). It lights 11 nodes. The recorder now marks the page's results as `relate_tab` (the copy only, not the product), which is why the plain-text answer was no longer ended with relate_required; the earlier blame on that rule was the recorder's, and the card's footer is left empty because the page's walkers ran the queries, not Relate in the tab. Every attempt is kept in `.factory/reports/WESTMERE-1086-RECORDINGS.jsonl`. The fixture holds 11 entries.
- RERECORD-1087 (#1087): Westmere Company Secretaries Limited and Pelvorn Nominees Limited are recorded again with the holders section. Each was asked as displayed through the local door, and the engine that ran the rows is Relate on the local door (`relate_local`), not the page walkers, so the holder rows carry their filed bands. Westmere: first attempt, lead "Westmere Company Secretaries Limited holds or serves 40 companies.", 10 holder rows, 21 nodes and 20 links lit. Pelvorn: first attempt, lead "Pelvorn Nominees Limited holds or serves 3 companies.", 3 holder rows, 8 nodes and 6 links lit. Each recorded card has a `<name>_controller_links` query (the CONTROL-1087 Cypher, `id` and `companies` as parameters) and a test checks each holder row against it. Attempts are in `.factory/reports/RERECORD-1087-RECORDINGS.jsonl`. The recorded footer is left empty, as on the other recorded cards. FIX-1087 builds both cards again offline, from the same recorded model turns replayed through the page code, so the section title in them is the page's own "Who holds these companies"; no door was called, and the leads, the rows and the lit sets (Westmere 21 nodes and 20 links, Pelvorn 8 and 6) are as recorded.
- Harrow Wood Labs Ltd returns as a recorded example (#1074): the strict chain answer (Nadia Y. through Heath Engineering Ltd and Lark Labs Ltd, 3 links, each 75 percent or more) and one added line, "Nearby, not in control: Westmere Company Secretaries Limited (secretary of the sister company Ember Software Ltd)." Westmere is lit beside the chain, never in control. It lights 6 nodes (the chain, the sister company and its secretary), the one named exception to the eight-node rule.
- Live summaries with several owners introduce the first listed owner in a shorter sentence ("The first of 2 listed owners is X, ..."), within the 20-word voice cap; it said "2 owners sit above it, the first listed being X, ..." (22 words). The recorded Cypher alias for an officer link is `appointment`.
- New tests: no recorded line, card text or summary holds a tool name (`owner_view`, `owners_of`, "path count", any underscore token); a recorded chain line is the page's own sentence for that company (restored, with the new ids); no recorded lead reads one total as a count of each kind of link (restored); no card note says the page did not draw a card; the loops card's bands follow the store row; Harrow Wood's line and its named exception; the multiple-owner summary sentence; every non-chart example lights its nodes on the Explore graph; the recorded count and ids are pinned; the voice test (`tests/test_voice.py`) also holds the added Harrow Wood line to the 20-word and banned-word rules. The whole-file content scan of RENAME-1078 stays, with no allow-list: no store name holds "brew" any more.

### Changed (RENAME-1078, Orbit order #1078; not deployed)

- Brewing is Roasting in the demo world. The sector word at the same place in the generator list (`src/ubograph/fixtures/world.py`) is "Roasting", so 11 company names change (for example Jasper Brewing Ltd is now Jasper Roasting Ltd) and nothing else: 800 nodes, 709 graph edges and 726 stored links, every id the same. The snapshot, the Relate file, the browser pack, the graph, the Insights files, the download zip and the recorded run are rebuilt from the same seed, and the recorded worked examples, the worked example card and the pinned store fingerprint (now `455b31ee8698`) follow. The halal check on the recorded examples reads whole files again (the recorded file, the worked example, the shipped graph and the snapshot rows), with no list of picked fields.

### Fixed (OWNER-1071, owner YES; not deployed)

- Five of the eleven recorded worked examples on Ask no longer show "The answer card could not be drawn. The verified results are shown below." The line was baked into five entries of `web/src/fixtures/demo-recorded.json` as `more`; it is gone from them, and the live loop's `PRESENT_REFUSED` line for a real AI answer was left alone by this fix (FIX-1083, the first entry under Fixed above, later removed it and shows "No answer card was made." in its place). New test in `web/src/pages/explore/recordedExamples.test.ts` renders all eleven and asserts none says "could not be drawn".

### Fixed (REVIEW-1205-G2 F2, Orbit 6 Dec; not deployed)

- A company name with a full stop can no longer hide a claim from the page's own judge. The judge cuts a sentence at a full stop followed by a space, so "Bruno O. controls Acme Inc. directly, with more than 25 up to 50 percent." was split between the verb and the band and passed. The lead now shows the judge the verb and the band with neutral names (Owner, Company, Other), so no name can end the sentence early (`ownerLead` in `web/src/agent/defaultView.ts`). No demo lead hid a claim; an upload could. The test, with the subject "Acme Inc.", is in `web/src/agent/chainLead.test.ts`.

### Fixed (REVIEW-1205-G2 F1, Orbit 6 Dec; not deployed)

- A lead no longer says an owner "controls" a company where the page's own control sentence says nobody does. A holder of significant influence alone passes the register's test (a right such as significant influence counts for a direct holder) but is never control by the page's rule (`isMajority`, `web/src/genui/psc.ts`), so 20 of the 477 single-owner demo leads said "Dmitri L. controls Oakford Packaging Limited directly, with significant influence" beside "No single person or company holds control in this data." Those now read "traces to" (`ownerLead` in `web/src/agent/defaultView.ts`; "controls" 226 to 206). The test in `web/src/agent/chainLead.test.ts` checks every single-owner demo company: a "controls" lead agrees with `engine.control(id)`, and the sweep count is now pinned at exactly 477. No recorded example changed.

### Changed (REVIEW-1205-G O2, Orbit 6 Dec; not deployed)

- With the AI on, the list of recorded worked answers shows only before the first question, under the welcome. After the first question the examples stay reachable as the chips and "More" under the answer, not as a list of eleven under every answer (`recordedList` in `web/src/chat/ChatPanel.tsx`). The no-AI door keeps its list. The test is in `web/src/chat/examplesFromStart.test.tsx`.

### Changed (REVIEW-1205-G O1, Orbit 6 Dec; not deployed)

- A door that answers with something the page cannot read no longer takes the AI away for the page. `bad_response` is now a soft code (`web/src/agent/contract.ts`): the chat shows the same plain notice as the other soft failures and stays open for the next question, with the field kept. Its line no longer sends the visitor to the worked examples, because they are not the only way on: "The AI sent a reply this page could not read. Try again, or use Trace." A failed connection still reads "The AI cannot be reached right now" and still falls back to the worked examples. The pins moved with it in `web/src/agent/contract.test.ts`, `loop.test.ts`, `answer.test.ts` and `web/src/backend/hosted.test.ts` (an html page, a body that is not a turn, a 502 page and an unknown code all keep the AI).

### Fixed (REVIEW-1205-G P3-7; not deployed)

- A worked example's answer is no longer held back by a paragraph hook whose reads hang. The page's hook for the first worked example and the three whole-graph examples had no limit, unlike the live path. `web/src/chat/ChatPanel.tsx` now gives it the same 5-second cap (`withDeadline`); past it the answer comes without the paragraph. The test is in `web/src/chat/summarySlot.test.tsx`.

### Fixed (REVIEW-1205-G P2-2 and P3-1; not deployed)

- A finished AI answer is never lost to its paragraph of verified facts. The paragraph was composed inside the question's 60-second deadline, so a question that ended between 55 and 60 seconds could have its answer thrown away while the paragraph was still being read, and a failure while the paragraph was being planned turned the answer into "The AI had a problem". `web/src/backend/hosted.ts` now composes the paragraph after the question, with its own 5-second cap, and leaves it out on any failure; the comment that said it "never holds the answer back" now says up to 5 seconds. One helper, `withDeadline` (`web/src/backend/deadline.ts`), serves the question's deadline and the paragraph's cap. The new tests (`web/src/backend/hostedSummaryCap.test.ts`) pin the cap, the skip when the tab is no longer ready, a throw while planning and a question that ends 1 second before its deadline.

### Fixed (REVIEW-1205-G P2-1; not deployed)

- Trace's "Browse companies" no longer offers ten sorts that can never fill. The demo lists all ten sorts at once because the build ships what Relate finds in that file, and Relate in the tab then reads them. When the tab was ready but held the store in memory only (no private file storage, no room, or a store locked by another tab), nothing could read, and a pick of Owners, Status or Chain said "Sorting..." for good. That state now offers name and number, as before. A tab that is still loading keeps the ten. The test is `web/src/pages/explore/exploreShippedSorts.test.tsx`.

### Fixed (REVIEW-1205-G Q1, `make fresh-clone-check`; not deployed)

- A question typed in the Landing ask box now plays the first worked example with its paragraph of verified facts, as the chip does, and both read the same. The Landing hand-over asks in the first render that allows it, while the page has no graph and its tab is still starting, and the answer kept the paragraph hook of that render (nothing to read, so no paragraph at all); a chip clicked later kept the hook of its own render (the page's own walkers, a shorter paragraph). `web/src/chat/ChatPanel.tsx` now calls the hook as it stands when the answer is ready (`summarizeRef`). In a real browser, six runs (three Landing, three chip) read the same paragraph: "Brindle Property Ltd is a company, filed as active, incorporated in 1996, in the wholesale and retail sector. It has 2 direct holders, 5 sister companies ...". The test is in `web/src/chat/summarySlot.test.tsx`.

### Fixed (REVIEW-1205-G P1-1, owner ruling 6 Dec; not deployed)

- A holding of 25 to 50 percent never reads as "controls" in a chain or direct lead. The lead of a "who is behind it" answer said "controls" for every owner the register's test calls a beneficial owner, so a holder of "more than 25 up to 50 percent" read "Bruno O. controls Jasper Brewing Ltd directly, with more than 25 up to 50 percent." (91 of the demo's 476 single-owner answers broke the page's own rule that 25 to 50 percent is significant, not control). The page now says "controls" only where its own judge (`controlClaim`, `web/src/agent/judge.mjs`) lets the sentence stand, and otherwise "traces to", with the register's own band words: "Bruno O. traces to Jasper Brewing Ltd directly, with more than 25 up to 50 percent." The four lead sentences in `contracts/agent/views.json` are two with a `{verb}`. `web/src/agent/chainLead.test.ts` sweeps every single-owner company on the demo (0 flagged, was 91).

### Added (OWNER-1068, owner #1068; not deployed)

- Every Ask answer now opens with one short paragraph of verified facts, above its cards. For a company it says what it is (filed status, year, sector), its direct holders, holdings, sister companies and officers with the counts, the owner at the top of its chain with the chain depth and the band every link holds, and its Insights flags; for a person or an entity what it holds and serves and its largest stake; for "show me everything" or any whole-graph question the counts of companies, people and entities, the links by type, the biggest holder and officer, the ownership loops, the companies held from outside the UK and the countries. The page composes it from its own fixed read-only reads (`web/src/agent/summary.ts`, wording in `contracts/agent/views.json` summary), so it needs no AI key, runs no free query, and leaves out any field a file does not give. It shows on live answers, on the Brindle and whole-graph worked examples, on the eleven recorded answers (each holds its paragraph in `demo-recorded.json`, because a recorded answer asks no store; `recordedSummary.test.ts` composes them again on the real demo store) and on an uploaded `.rl`. Any AI text comes after it, not instead of it. The chat has one slot for it (`web/src/chat/ChatPanel.tsx`, `.chat-summary`); saved cases keep it.

### Fixed (OWNER-1065 A, owner #1065; not deployed)

- A question to the AI now ends on its own, and the failure line says what happened. Before, only a single turn had a time limit (30 seconds); the wait for Relate in the tab, the first-question proof and the sum of the turns had none, so a question that waited on one of them showed three grey lines for good. Now `web/src/backend/hosted.ts` gives the whole question 60 seconds (`QUESTION_DEADLINE_MS`): when it runs out the turns are told to stop and the visitor reads "That took too long. Try again, or use Trace." The AI stays offered, and a failure that arrives after the deadline cannot take it away.
- A door that answers with something the page cannot read (an error page, a body that is not a turn) used to read "The AI cannot be reached right now", which is not true: it answered. It now reads "The AI sent a reply this page could not read. The worked examples and Trace still work." "Cannot be reached" stays for a connection that failed, and "took too long" for a turn or a question that ran out of time. The cause of the owner's stall itself could not be reproduced in four live runs (each ended in a card in 6 to 19 seconds); the report names what is proved and what is not.

### Changed (OWNER-1065 B, owner #1065; not deployed)

- Ask offers the worked examples from the start with the AI on, not only after it fails. On the demo store the AI-on door shows the same "Worked examples" chips as the no-AI door (the Brindle question, the three whole-graph questions and the refused one, folded to two with More after the first answer), with the recorded answers listed under them. A pick plays the example; nothing is asked of the AI. A store that is not the demo, and a chat over your own file, keep the "Try asking" chips. The tests are `web/src/chat/examplesFromStart.test.tsx` (red before green) and the pins it replaced in `examples.test.tsx` and `recordedAnswers.test.tsx`.

### Changed (OWNER-1065 D, owner #1066; not deployed)

- A "who is behind it" answer now leads with the owner and the chain, where it read "One owner traces to Harrow Wood Labs Ltd." The page's own sentence (`contracts/agent/views.json` owners_of, filled in `web/src/agent/defaultView.ts` from the result's row) reads "Nadia Y. controls Harrow Wood Labs Ltd through Heath Engineering Ltd and Lark Labs Ltd: 3 links, each 75 percent or more." It says "controls" only where the register's test calls the owner a beneficial owner; any other owner, a company or a connected person, "traces to" it ("Samir T. traces to Fern Bridge Construction Ltd through Copper Stone Fitness Ltd: 2 links, each more than 25 percent."); one link reads "Ostrel B. controls Brindle Group Plc directly, with 75 percent or more." Several owners keep "2 owners trace to X." The company overview takes the same lead.
- Four recorded worked examples carry the new line (Harrow Wood Labs Ltd, Yew Storage Ltd, Fern Bridge Construction Ltd and the Lark Labs Limited overview). Their Cypher now also returns what every link holds, so each name, the link count and the band are recorded facts; `node web/scripts/check-recorded.mjs` matches 11 of 11. The tests are `web/src/agent/chainLead.test.ts` (real demo graph, red before green) and the recorded-line tests in `recordedExamples.test.ts`.

### Removed (OWNER-1065 C and E, owner orders "remove arabic completely from the ui" and "remove the french question as well"; not deployed)

- Arabic is gone from the UI. The three Arabic recorded worked examples (Q197, Q128, Q217), the Arabic introduction and example questions in `contracts/ui_text.json`, the Arabic question phrases and table words the page understood (`web/src/agent/question.ts`, `bind.ts`), the right-to-left card direction, the Arabic card styles and the self-hosted Noto Sans Arabic font with its licence entry and size gate. A model that answers "[ar]" now gets the English introduction. French stays (its introduction, its question phrases and its example questions).
- The French recorded worked example (Q117, "Quelle est la chaîne de contrôle complète au-dessus de Elm Ford Consulting Ltd ?") is gone from the Ask list. The recorded list is now 11 answers (it was 15); `node web/scripts/check-recorded.mjs` matches 11 of 11 on the store. `web/src/noArabic.test.ts` holds both removals.
- The shorter prompt line (no Arabic marker) trims every Ask request by 16 bytes, so the largest estimate for one question that the cost cap and `--max-micro` use is 19,538 micro-USD (19,539 before) and the daily-budget reservations are 2,990 and 2,994 (2,992 and 2,995). `docs/AI-LOCAL-RUN.md`, the door's own note and the Worker tests carry the new numbers.


### Fixed (OWNER-1064, owner #1064; not deployed)

- Trace's "Sort by" lists all ten sorts of the demo as soon as the company list shows, where it listed only "Company name, Company number" for 2 to 3 seconds (longer on a busy computer) while Relate started in the tab. The demo's sorts are known up front (`web/src/relate/report/browse.ts` `shippedSorts`, held to what Relate's reads find by `browse.test.tsx`); a sort picked before its values are read keeps the name order and the list says "Sorting…" until they land. A file you open is unchanged: a sort is offered only once its own reads show the file can tell its companies apart (second-demo.rl: nine sorts within 0.5 s of the list, never country). Real-browser check: `web/e2e/owner-1064.spec.mjs`.

### Fixed (REVIEW-1205-F-FIXES, Orbit's ruling on REVIEW-1205-F; not deployed)

- The Ask line about what a question on an open file sends ("Questions about your file send query results to the AI provider you chose, with your key.") now shows only on a door that takes the visitor's own key, never on a door with no key, and it names no vendor. The vendor is named only at the key button and in key help.
- The two overview recorded answers (Lark Labs Limited, Oakridge Nominees Ltd) no longer say "The AI ran the queries". In the live run the AI only found the company; their card line now says the page ran the profile queries and the card and its sentence are the page's own.
- The page's lead for a company's links (`company_view` in `contracts/agent/views.json`) no longer reads one total as a count of each kind. "Oakridge Nominees Ltd has 2 holders, holdings, sister companies and officers in this data." now reads "has 2 links in this data, counting holders, holdings, sister companies and officers together." (one link: "has one link in this data: a holder, holding, sister company or officer."). The two recorded cards that carried it (Oakridge Nominees Ltd, Amber Mill Health Ltd) show the new words with the same figure.
- A chart in share mode prints "<0.1%" for a group that has companies but under 0.05 percent of the whole, where it printed "0.0%" beside a bar that is not empty (`web/src/agent/bars.ts`).
- `web/e2e/data-facts.spec.mjs` test 5 (Insights "Which companies first?") no longer holds the scrolling box to 75 percent of the window. OWNER-1012 (owner #1012) removed the box's max height so it takes what its card has left, which is 602 px of 800 at 960 px wide; the spec now asks that the box is shorter than the window and still scrolls its 25,900 px of rows. The failing 602 px reproduces on the build of the earlier tip as well, so it was not caused by this candidate's merges. No product change.

### Fixed (CAND-UITEXT-FIX, copy only; not deployed)

- The Ask scope line and the AI introduction (`agent.scope_line`, `agent.identity` in `contracts/ui_text.json`, English, French, Arabic) follow the voice rules again: no "red flags", no "KYC", no product name ("this page's AI assistant" replaces "VEIL's AI assistant"), and no sentence over 20 words. The meaning is the same. The exact-wording pins in the web tests are updated to match. French and Arabic need a native read.

### Removed (OWNER-1061, owner #1061; not deployed)

- The company page is gone: the route `#/company/<number>` and `web/src/pages/company/` are deleted, and so is the "Company page" link in a company's Trace report. No node, card, answer or saved case links to a company page any more.
- An old address of it (a bookmark, a saved link) is not a dead page. `#/company/ZZ030005` opens Explore with Trace on that company (the address becomes `#/explore?mode=relate&subject=c%3AZZ030005`, replaced, so Back does not return to the old one). A number that is no company number opens the Trace list. It uses the address Explore already reads (`web/src/app/legacyCompany.ts`), not a second way to open Trace.
- The report component keeps one layout, the one Explore draws. The page layout (a heading, "Open in Explore" and a small graph beside the sections) had no user but the company page, so it and its styles are deleted.
- The wording that only the company page used is gone with it: the "company page shows only the demo" note for an open file, and the "no company number like that" and "not in the demo data" lines in `contracts/ui_text.json`. The other "Company pages" lines in that file are reworded.

### Added (OWNER-1034 part B; not deployed)

- With no key, the Ask panel now lists fifteen recorded answers under "Recorded answers" (a list in the thread, so the foot band does not grow). Brindle stays the first worked example in the foot. Each recorded answer is a real answer the demo's AI gave on the demo data, kept with the Cypher and the rows Relate returned. Playing one asks nothing and runs nothing: the card says the rows were recorded, and the answer is labelled "a recorded answer; add your own API key to ask your own question" (where a key cannot be added, just "a recorded answer").
- The fifteen cover lookup, chain, count, flag, person-at-the-end and compare questions on at least ten different companies, one in French and one in Arabic. The recorded figures are in `web/src/fixtures/demo-recorded.json` with each query and its rows; `node web/scripts/check-recorded.mjs` runs every query again, read-only, on the demo database and exits 1 if any row differs. Wrong-content answers from the recording were never picked.
- When a file is opened, the note now reads "Trace runs on your file. The worked examples and recorded answers in Ask are from the demo.", the list stays, and a recorded answer played then lights nothing on the file's graph. Saved cases keep the recorded mark. `web/src/fixtures/demo-owners.json` and the worked example in `make verify` are unchanged.

### Fixed (OWNER-1034 part B, review fixes; not deployed)

- The Arabic recorded answer is now "who controls Ember Print Ltd" (one owner, the chain Halloran Capital Limited, Yarrow Shaw Print Ltd, Ember Print Ltd). The one it replaces said "243 people and 69 entities as owners", but its query counted every person and entity in the graph, not owners. Each recorded item now says in the data file whether the page drew its answer card (this one fell back in the run, so its sentence "One owner traces to Ember Print Ltd." is the page's own, not the AI's, and its card line says so), and a test checks that a line which names a link (owner, holds, officer, director, directly) matches the link its query follows, besides checking its figures.
- A saved case that names a recorded answer opens again from its address (a refresh or a shared link). It was turned away as stale.
- With a file open, the worked-example chips in Ask are the demo's own (Brindle Property Ltd first), so the note that they are from the demo is true. Before, the first chip was a hand-written Brindle Mill Foods Ltd that is not in the demo.
- The card of a recorded answer now says the date it was recorded and that it came from the AI (owner #1046: no model's name on the page; the data file keeps it).

### Changed (OWNER-1034-B2, owner #1043; not deployed)

- The fifteen recorded answers in the no-key Ask panel are re-recorded on the judge build (the 1039 AI with the 1041 cards): one live run of 25 questions on Claude Haiku, 18 of 25 passed the checker, spend $0.0197. Each recorded answer now draws the card the page drew in the run (its bound view: lead, control chain, owners, profile tables, bars) with no footer and no next-question chips (nothing ran in this tab, and no key is on), and the Cypher block under it. The first Brindle chip, the list, the label, the demo-only file note and the saved-case mark are unchanged.
- Two of the fifteen are charts (companies held from outside the UK, by country; companies by filed status, as shares). In the live run the AI asked for these breakdowns but did not draw bars on any of the five chart questions (it drew a table, or its card was refused), so the two charts are the page's own bars from that breakdown, bound by the page's binder, and their card line says "The AI asked for this breakdown in its live run, but its own card was not a chart; the page drew the chart and wrote the sentence." The other cards say "The AI ran the queries; the card and its sentence are the page's own." where the page drew the card (twelve of the fifteen); two (Q101, Q228) are the AI's own card. The country chip "Chart by country" was already among the Ask suggestions (first row, next to "Who controls it").
- The set is: a count, a comparison, a count of Jersey entities, five control chains (one in French, three in Arabic), an overview (Lark Labs), two profile cards (Oakridge Nominees, Amber Mill Health) and the two charts, on 15 different companies or places. `node web/scripts/check-recorded.mjs` runs every query again, read-only, on the committed demo database (15 of 15).

### Added (OWNER-1025, owner #1025; not deployed)

- Explore: drag the left edge of the side panel to resize it, in Ask and in Trace. There is no icon, grip or button: over a thin strip on the panel's edge the cursor turns to a resize cursor, and a 2 px accent line shows only under the pointer, with keyboard focus, and while you drag. The panel still opens at the OWNER-987 width (a quarter of the window). It stops at 336 px on the narrow side and at 768 px on the wide side, and never leaves the graph under 512 px, no narrower than the layout already gives it at a 901 px window (at a 1100 px window the most is 540 px). The edge is a separator with its value, so the keys work too: Left widens, Right narrows (16 px a step), Home goes back to the default. The width lasts for the tab only (sessionStorage): a reload keeps it, a new tab opens at the default. Under 900 px (the panel below the graph) and on a phone there is no edge and the sheet is as it was. The graph takes the new size through its own resize and leaves a camera you moved alone.
- Explore: work that no saved case holds now asks before it is lost. After you ask a question, open a Trace company or pin a company card, a refresh or a closed tab shows the browser's own "leave site" dialog (the page adds no words). A Trace company you opened stays unsaved work when you switch to Ask, but only for the store it was opened on: opening a file after it is not work on the file. It is off at the start, right after Save case or New case, when the work is already in a saved case (opening a saved case is not unsaved work), and when you move inside the app. The work is kept for the tab; after a reload a small bar at the top of the panel says "You had an unsaved case." with Restore (the chat with its highlights, the Trace company and the pinned card come back, the way opening a saved case does), Save as case (the rows Save case would write, under their usual names: one for the chat and one for the Trace company when you had both, and none again for a part a saved case already holds) and Discard. A record left for a store that is not on screen (an uploaded file does not survive a reload) is not offered and does not stop new work from being kept. The bar is not drawn while the desktop panel is closed.
- Tests: new `web/e2e/owner-1025.spec.mjs` (the drag, the keys, the limits, the camera, no sideways scroll at 1440, 1100, 800 and 390, the leave dialog, Restore and Save as case); unit tests `panelWidth.test.ts`, `PanelEdge.test.tsx`, `panelEdgeCss.test.ts`, `unsaved.test.ts`, `useUnsaved.test.tsx`, `UnsavedBar.test.tsx` and two in `bridge.test.ts`. `explorePanel.test.ts`, `exploreReport.test.tsx` and `owner-987.spec.mjs` kept their default-width checks and now say that the old divider is gone but the edge exists. `SaveCase.tsx` now writes its case through `savecase/keep.ts`, which the unsaved bar uses too.

### Changed (OWNER-1008, copy only; not deployed)

- Origin copy now says only what is in the entry: built during the contest; the idea, the name VEIL and the ownership know-how come from the author's earlier VEIL project; no code or data from it is in this repository. The About page, the README table, docs/DISCLOSURE.md and docs/AI-USE.md say so, with no history, commit counts or commit ranges, and Courier Prime stays listed with the other OFL fonts in web/THIRD-PARTY.md.

### Changed (OWNER-1009 part 1, owner yes; not deployed)

- The two VEIL lockup files (`web/public/brand/lockup-light.svg` and `lockup-dark.svg`) are redrawn from scratch, today, as plain polygons and rects. They look the same: same colours, viewBox, size, role and title; less than 0.2% of pixels differ at 2x in either theme. No page, layout or test changed.

### Changed (OWNER-1009 part 2, copy only; not deployed)

- Clock times and commit ids are removed from comments, test names, docs and this changelog (dates stay), and docs/DISCLOSURE.md now says the two VEIL lockup files were drawn during the contest. No behaviour, data or layout changed.

### Changed (OWNER-1008 ADD, copy only; not deployed)

- docs/DISCLOSURE.md and docs/AI-USE.md now carry one plain line on how the entry was built: in a private repository from 14 Nov 2026, published as one snapshot, with AI agents co-writing most of the code under review gates. Neither quotes a commit count or id. docs/AI-USE.md no longer lists an MCP server as used: the code has none and its command is a stub.

### Changed (OWNER-1008 ADD-2, owner yes; not deployed)

- The tab icon (`web/public/favicon.svg`) is redrawn from scratch as plain polygons. It looks the same: same colours, size, role and title, and at 1x, 2x and 4x no pixel differs by more than 32 of 255. docs/DISCLOSURE.md now says the two Courier Prime font files are third-party, under the SIL Open Font Licence 1.1, unchanged from the public release. The test that picks the Without AI sample uses its own small seeded generator. No page, layout or behaviour changed.

### Changed (OWNER-1018 docs part, copy only; not deployed)

- README: the first screen is now the pitch, the invented-data notice and Use case (the reference notices moved under Licence, "work in progress" is gone, and the Use case says one thing about keys). "Try asking" lists the five no-key questions Explore offers. Layout names `web/` and `tools/verify.py`. The Neo4j logo note says "the author's private working copy", true in the public tree too. The unreferenced docs/DEVPOST.md stub is removed.
### Fixed (OWNER-1012, owner #1012; not deployed)

- Insights > Ranked list: the company table now fills its card, so the "Showing N of N companies" line sits at the card's bottom with no empty white band under it (about 70 px on the demo and 290 px on the second demo at 1440 px). The table lost its fixed max height beside the Selected company panel and scrolls inside the card; on a phone it keeps its cap. The panel is unchanged.
### Changed (OWNER-1013, owner #1013: Ask with no key; not deployed)

- Ask with no key: "Add your AI key" sits at the right end of its row, the same size and style as Save case and ending where the worked-example chips end (1440 and 390 wide), and the copy says what to do ("Use your own AI key to ask your own questions.") in place of "The AI does not run here." and "Nothing on this tab calls the AI."; the header reads "Pick one to see how Ask answers.", typed Cypher gets "Ask takes plain questions, not typed Cypher.", and with a file open the note reads "Trace runs on your file. Ask shows examples from the demo."

### Changed (OWNER-1015 and OWNER-1016, owners #1014 to #1016: Ask with no key leads with the shell route; no links to repo files; not deployed)

- The no-key Ask gate now leads with one line and one command to copy (`ANTHROPIC_API_KEY=your-key make ai-dev`), then says to start the page in a second shell and names `README.md` (section Keys) as plain code text; "Add your AI key" stays as the smaller option after it (the gate line from OWNER-1013 above is replaced). README Keys lists the exact steps from a fresh clone (install, the door, the page). The About page names `docs/DISCLOSURE.md` and `docs/AI-USE.md` as plain paths and never links to a file in the repository; a guard test fails if user-facing code renders an href to a .md file or a repo blob or tree address.
### Fixed (OWNER-1018, U1 product-board findings, app side; not deployed)

- P2-1: the worked example's first line now names the person at the end of the chain, as Trace and the Company page do: "Ostrel B. holds control of Brindle Property Ltd through Brindle Group Plc." (it used to open on "Brindle Group Plc holds control of Brindle Property Ltd through 75 percent or more of shares"). One function, `shapeControl`, now writes that sentence for Trace, the Company page and the worked example, from the links the query returned. `web/src/fixtures/demo-owners.json` is regenerated from the store (three text lines changed, nothing else). The AI tool's `control` field is unchanged (AI-T2h).
- P2-3: Home now says plainly that Relate runs in the browser tab on Explore. Step 03 reads "Relate is the embedded graph engine. On Explore it runs in your browser tab once it has started." and the credits read "On Explore, Trace runs on Relate in your browser tab once it has started. This demo shows worked examples." Nothing says Relate ran the illustrated example on Home (G18), and the worked-examples line stays (FX0 MUST-2). The local and site doors keep their own wording.
- P2-4: the graph's text alternative now says what is lit. After an answer it read "none highlighted" while 4 nodes were drawn lit, because the page never handed the panel the answer. The view now reports the nodes it draws lit (a new `onLit` event, counted from the marks the renderer is given; a hover's light-only marks leave it alone), and the label reads for example "Ownership graph: 800 of 800 shown, 4 highlighted". The first view's ringed chain counts too. No hover, camera, physics, drag or pointer code changed. The New case browser spec is green again (5 of 5): it also had a stale keyboard-order step (the "?" facts button sits between Save case and New case since OWNER-963) and read the lit count with the pointer resting on a card row, which lights that row.
- P3-5: How it works, "Follow one answer with Trace", step one now reads "Open Explore and press Trace." It used to say "Open Explore on Trace under How to explore.", but "How to explore" is only the tab list's screen-reader label, so a sighted reader looked for a heading that is not there.
### Added (OWNER-1019 B, owner #1019; not deployed)

- Insights > Ranked list > Selected company: a small copy icon beside the company name. It copies the exact name to the clipboard, so you can paste it into Trace. The tooltip says "Copy name", then "Copied" for a moment while the icon turns into a tick; a screen reader hears the same words. It is a real button (Tab reaches it, Enter and Space press it), 32 px on a desktop and 44 px on a phone, and reads in the light and the dark theme. If the browser refuses the clipboard it says "Copy unavailable", never "Copied".

### Fixed (OWNER-1019 A, owner #1019; not deployed)

- Explore: a file you upload no longer looks spread apart until you drag a node. The uploaded file has no stored layout, so its nodes began on a random disc and the first ticks threw the groups far apart (on the second sample the first frame was 6,559 px across and it came to rest at 2,947; a drag then folded it further). Each connected group now starts as an unfolded tree from its best-linked node, one link length per step, so the first frame, the rest and the rest after a drag are one size (1,964, 1,954 and 1,953 px in Chromium). The demo, which has a layout, is unchanged; no force, camera or drag value changed.
### Fixed (OWNER-1027, owner #1027; not deployed)

- One node now has one kind, in the same words, on every surface. Lysander Nominees Limited (an entity in Jersey that serves as an officer) read "Company" on the graph card, "Officer" on the Trace header and "Officer" twice in the Trace search. One function (`web/src/graph/kindName.ts`) now names a node's kind, and the graph card, the hover tip, the Trace header, the Trace search rows and the Insights card all read it.
- The words: a person is "Person". A company is "Company", or "Holding" when it holds shares, as the legend says. An entity is "Entity" with its jurisdiction, such as "Entity, Jersey", and is never called a Company. A node that serves as an officer says so after a dot: "Entity, Jersey · corporate officer", "Person · officer". An entity that holds shares adds "holding". An entity's card title is its name alone, since the kind line carries "Entity, Jersey". The formation agent reads "Person", with "Formation agent" as a note beside it on the Trace header. The circles, the legend and the Examples menu are unchanged.
- The Trace search never shows two rows that read the same. Two real nodes were behind the double row (e:W0556 in Jersey and e:W0573 in Guernsey), and they now show their jurisdictions. Where two nodes still read alike, the row adds the company number, or the person's nationality and residence, and last of all the node id.
- A sweep over every node of the demo file and the second sample file compares the card, the hover tip, the Trace header and the Trace search row. Before the fix the card and the Trace header disagreed on 206 of the demo's 764 Trace subjects and on 334 of the second sample's 987, and 11 and 9 searches showed a repeated row. After the fix: 0 and 0, and no repeated row. Tests: `web/src/graph/kindSweep.test.ts` (reads both `.rl` files with the Relate CLI), `kindName.test.ts`, `searchRows.test.ts`, the Trace header and search on e:W0556 in `Report.test.tsx`, and the Insights card in `CompanyGraph.test.tsx`. The tests in `nodeCard.test.tsx` that pinned "an entity that holds nothing is a Company" now pin the new words.

### Changed (INTEGRATE-1205-F, copy only; not deployed)

- README, Use case: the line about live answers now says what Keys says, in the same order: run Ask locally with your own AI key, or paste the key in the page. It no longer mentions a key-free door there. The check in `tests/test_docs.py` follows. The CHANGELOG and one test comment no longer name a commit.
### Changed (OWNER-1020, owner #1020; not deployed)

- Trace opens on one start state in the demo and on an uploaded file: the search box, one hint line ("Search, pick a company below, or click a node in the graph"; "tap" on a touch screen) and the Browse companies list down to the bottom of the pane. The demo no longer opens straight into Ostrevan Logistics Ltd. The list's page size is what the pane's height holds (rows are one fixed height, 44 px), it re-fits when the pane or the window is resized, Previous and Next move by that size, and the pager sits at the bottom. On a phone the Examples button sits beside the search box so the list has room at the half sheet. The "Fictional data" foot line inside the report is not drawn in the start state (the tag in the title row and the page footer say it). A click on a company, person or holding in the graph already opened Trace on it, so the hint is true.
- Unchanged: a link to a company (`subject=`), a saved case and its address, a company question from Ask, and a pick from the list or the search still open Trace on that company. A case saved with no subject now reopens on the start state instead of on the example company.
- Tests: new `web/e2e/owner-1020.spec.mjs` (demo and the uploaded second-demo.rl at 1440x1080 and 390 wide: start state, list and pager within 24 px of the pane's bottom, page size after a resize, Next, a deep link and a saved case, a click on real nodes); new unit tests in `web/src/relate/report/Report.test.tsx`. `trace-life.spec.mjs` and `graph-chrome.spec.mjs` now ask for the example company by address (or open it from the start state) where they used to rely on the plain address opening it.

### Changed (OWNER-1024, owner #1024; not deployed)

- Trace's Browse companies list sorts by every real field the loaded file holds, read from the file by Relate, for the demo, the second demo and any upload: company name, company number, sector (SIC), status, country, newest and oldest incorporated, most flags first, most owners or controllers, and longest chain. A sort the file cannot tell apart (every company has the same value, or none has one) is not offered: the second demo has no country sort (all 647 are UK), and a file where every company is active has no status sort. A company with no value comes last; ties break by name. Under each name a small grey line shows the value the list is sorted on (the SIC code and its sector, the incorporation date, "2 of 9 flags", "3 layers"). The sort picked is kept only while the file offers it.
- "Most flags first" counts the same nine flags as the Insights page, from one shared read (`web/src/insights/queue.ts`, which the AI's `insight_flags` tool now uses too, so the flag count is written once). One new fixed read, `browse_companies` (status, SIC codes, date, country and distinct direct controllers per company); "longest chain" uses the existing `deepest_chain` read.
- The page height rules of OWNER-1020 are unchanged: the list fills the pane and the pager stays at the bottom. No filters.
- Tests: `web/src/relate/report/browse.test.tsx` (for each sort, on the demo and the second demo, the first three rows of the list equal the first three of a Relate query on the file; the far end of the status and country sorts; the grey lines; tie order; and on `tests/fixtures/byod/small.rl` the options with no data are hidden, as they are for a file with no data at all and for an engine that cannot ask Relate); `exec.test.ts` pins the new read against the pack.

### Changed (OWNER-1026, owner #1026; not deployed)

- In the Trace report, a pick in "Jump to section" scrolls to the section and lights it for one second: a soft accent background and outline that fade out (the theme's own tokens, so both themes). Under reduced motion the same highlight is held still for the second, with no animation. Keyboard focus moves to the section's heading. Picking again lights it again, and a pick while it is still lit starts the second over.
- Tests: `web/src/relate/report/Report.test.tsx` (the class on that section only, gone by 1.2 s, back on a second pick, under reduced motion too; focus on the heading; the sheet's fade and its still form).

### Fixed (OWNER-1038, owner #1038; not deployed)

- Trace opens on its start state (the search box, the hint and the Browse companies list) after an Ask answer too. A node picked in Ask is a card pinned on the graph; a plain switch to Trace with no company asked for used to leave that card up over Trace's start state, so Trace looked as if it had opened on a selected node. The switch now closes the card (the same hand-over to the graph that Back uses, with no node). Switching the other way, Trace to Ask, leaves the card alone.
- Unchanged: a company asked for still opens Trace on that company (a link with `subject=`, a saved case that names one, a pick from the list or the search, a click on a node while Trace is open, a company question from the Home page), and a company already open in Trace is still there, with its card, when the visitor comes back from Ask. A click on a node while Ask is open still gives Trace no company.
- Tests: `web/src/pages/explore/exploreAskToTrace.test.tsx` (6 tests: the card is closed on a switch from Ask to Trace at the start state, every time; not on the way back; not when Trace holds a company; a click while Trace is open still opens that company; a click while Ask is open does not), and the real-browser test "OWNER-1038 demo: a plain switch from Ask to Trace, after an answer and after a node picked in Ask, opens the start state with no node selected" in `web/e2e/owner-1020.spec.mjs`.
### Added (OWNER-1039 ADD2 chart, owner #1042 and #1043; not deployed)

- **A question that asks for a breakdown gets a bar chart card.** "Show me a chart of companies by country" (or by sector, filed status, decade of incorporation, longest control chain or shared address) now draws one bar per group, in the same figures the Insights page shows. The model calls the new `breakdown` tool, which reads the same fixed Relate queries as Insights and adds none, and then presents a `bars` block; it picks the result, how many bars (3 to 12) and counts or shares, and writes no label or figure. The page builds every bar from the rows: a bar equals its Relate row, the "Others" bar equals the sum of the groups it folds (worded "Others (9 places)"), and the bars add up to the rows (`barsMatch`, checked after every build and in tests on the ten chart questions, on the demo and on the uploaded file). A chart of shares is allowed only when each company is in one group (status, decade, chain length, address); a chart by country or sector is counts only, because one company can be held from two places.
- **Each bar lights its companies on the graph** when touched, not before. A decade bar has no company list in its Insights read, so it lights nothing.
- **A chart chip in the suggestions.** "Chart by country" sits second, right after "Who controls it", so it stays in the first row after the first answer (the "Top 100" chip moves behind More). It names no company, so it can be asked live.
- **A chart is refused when it would say more than the data does:** one group only (say it in the lead), no group (the page's sentence, for example "No owner outside the UK in this file."), shares of a result that can count a company twice, a repeated or empty group name. A group name from an uploaded file is cut to 80 characters with control marks removed and is drawn as text.

### Added (OWNER-1039 ADD2, the OWNER-1041 cards, no chart; not deployed)

- **A control chain inside a "who controls" card.** An owners_of answer now draws the chain card of the first owner whose path has two links or more (owner first, every hop named by the page's own graph), built by the page; an answer whose owners are all one link away draws none. A `chain` block over an owners_of result with no such path drops itself instead of being refused.
- **Filed facts as a card (`facts` block).** A lookup of one company ("when was X incorporated?") can draw its filed status, incorporation date, accounts, activity and shared-address count in the page's own labels, one side. A field the register does not hold is skipped; a company with none gets no block.
- **A comparison card (`compare` block).** "Compare X and Y" draws two companies or two people side by side from two results of the same tool (company_view, owner_view or owners_of): direct holders, holdings, officers, filed status and incorporation, and owners up the chain when owners_of ran for both. The page counts every figure; the sentence above it holds none. A group the engine cut is shown as "20+", never as an exact number.
- **The profile card by focus.** `company_profile` takes an optional `focus`: `overview` (the default; tiles, facts, chain and one section per link group) or `flags` (the red flags first; no tiles). Each part is drawn only when its own query ran and found rows. A flags list that was cut states no "of N".
- **Next questions inside the card.** The three introduction questions, the "tell me everything" and follow-up questions after an overview or a flags card, and "did you mean" corrections of a typo are a `next` block of the card itself (80 characters or fewer, no control characters, at most 3). A click asks the question as if typed. The chips that sat under the card are gone, so they do not show twice.
- **A typo in a company name offers the question again with each suggested name.**

### Added (OWNER-1041 G, adaptive answer cards; not deployed)

- The answer card draws three new parts. Facts: a label and its value, for one company or side by side for two (with the two names as clickable heads and an en dash for a side with no value). Flags: one group per Insights flag, with why it is there and the companies that carry it, a dashed edge and a "Weak signal" tag for a weak flag, and one closing line ("Flags are signals to check, not proof of wrongdoing. This data holds no sanctions or PEP lists."). Next questions: chips that ask the question as if typed, or a plain list where the page cannot ask.
- A run of two or more counts shows as a row of tiles with one shared scope line, and a card with two or more sections numbers them 01, 02 ... with a quiet title and no rule line. Space is grouped on the 4 px grid (8 inside a section, 24 between sections). The card now reads its own width (a container query), so the narrow form fires in the real 385 px Ask panel inside a wide window; a ranked row keeps its stake bar under the name there. A composed table of more than two columns stacks into label and value rows in a narrow card.
- A card whose own words are Arabic is drawn right to left with Noto Sans Arabic (self-hosted, SIL OFL 1.1, loaded only when an Arabic letter is drawn); stake bars and numerals are not mirrored. Added `web/public/fonts-ar/noto-sans-arabic/` and its line in `web/THIRD-PARTY.md`.
- Added `web/e2e/genui-gallery-1041.spec.mjs` and `web/e2e/fixtures/gallery-1041.json`: 52 shots (12 question types and an Arabic identity pair, light and dark, demo data and an uploaded file), offline, fake key, every host outside the local server aborted.

### Added (OWNER-1041 G pass 2, the bar chart view; not deployed)

- The answer card draws a bar chart when the page asks for one. One row per group: a label, a bar and the figure, with a caption above and a scope line below. The bars start at zero, so a bar is as long as its share of the longest one. Small groups can be folded into one "Others" bar, drawn as a soft tint with an outline instead of a second colour. Each bar is a button that lights its companies on the graph, and each row reads out as one line ("United States: 42 companies"). In a card narrower than 20 rem the label takes its own line. Stake bars and chart bars are never mirrored in a right-to-left card.
- Added gallery type 13, Chart, to `web/e2e/genui-gallery-1041.spec.mjs` and `web/e2e/fixtures/gallery-1041.json`: the demo's companies by country with Others, and the uploaded file's filed status as shares, light and dark (56 shots in all), with chart measures for the bars, the 3 px smallest fill, the figure edge, the label lines, the 3:1 contrast and the 360 px height.

### Changed (OWNER-1039 ADD2 chart; not deployed)

- **The 21st tool, `breakdown`, makes the Ask request larger.** The largest estimate for one question, which the cost cap and `--max-micro` use, is 19,539 micro-USD (19,421 before): the tool definition, the prompt line and the `present` line add 1,185 bytes to every request. `docs/AI-LOCAL-RUN.md` and the door's own note carry the new number. The Worker's daily-budget test is rescaled (15,150 micro, 31 turns).

### Changed (OWNER-1039 ADD2; not deployed)

- **One line for the header and the footer (owner #1046).** The With AI header and the footer of an answer card read the same sentence, "Relate runs the queries, right in your browser." (`ui_text.json` `agent.relate_line`). No line on the page names Claude or says VEIL's own code runs or answers the queries; the page-engine path (no Relate) draws no footer, so the page claims nothing it did not do.
- **`max_tokens` 512 to 768 (Orbit #1044).** An answer can be longer without being cut. The price table's worst case per turn grows by 256 output tokens at 0.5 micro-USD, 128 micro-USD a turn; with the longer `present` text, the largest estimate for one question is 19,421 micro-USD (was 19,307 in the first ADD2 pass), and the daily budget the test holds grows from 13,600 to 14,650 micro-USD for the same 30 turns.
- **`present` and the prompt know the two new blocks** (`facts`, `compare`) and the focus of `company_profile`; the model still types no figure and no name it did not read.
- **Questions read right to left on their own** (`dir="auto"` on the question bubble and on the "your file is open" note), so an Arabic question or file name is not scrambled by the Latin name in it.

### Added (OWNER-1039 CORE, Ask runs live on an uploaded file, a new prompt, an introduction, a profile tool; not deployed)

- **Ask runs on your uploaded .rl file** with your own key, as it does on the demo. The recorded-examples freeze that 17c set for uploads had no safety reason (git blame: freeze scope), so it is gone. The door a visitor with a key has now serves the open file: its Health names the file's store, the engine is Relate in the tab over the file's graph, and a question never reads the demo. One line sits above the first question: "Questions about your file send query results to Anthropic with your key." The no-key gate is unchanged, and the hosted door (the site's own key) still keeps a file on the recorded examples. The "Try asking" chips on a file name no demo company.
- **`read_cypher` works on an uploaded file.** The model's own read-only query runs through the same gate and the same limits as on the demo (200 rows, 1 MiB, 5 s, 8 hops, 3 queries a question, off after 2 refusals), on the file's read-only store (`ro_built`). A browser that can only hold the file in memory keeps the tool off in words. Tests refuse every write form (CREATE, MERGE, SET, DELETE, DETACH DELETE, REMOVE, LOAD CSV, CALL, a second statement, a write inside CALL, UNWIND ... CREATE, DROP and CREATE INDEX) on the demo's store and on the file's, before Relate sees it, and both stores hold what they held. The tool text now names `OFFICER_OF id, role`, so it matches the gate.
- **`company_profile`, a 20th tool.** One company in one card, in any wording ("run a KYB check on X", "red flags for X"), not only the openings the page recognised. The page runs its fixed queries and draws the profile card of OWNER-1036 B; the model writes nothing on it. The page's own recognition of "tell me everything about X" stays as a safety net.
- **`insight_flags` with no id** gives the Insights figures of the whole file: one row per finding with the number of companies that carry it, and the number with at least one flag as the total. It reads the one shared Insights source (`insights/flags.ts` and the shared ranking), so there is no second flag calculation. With an id it ranks that subject's linked companies as before. Available where Relate runs in the tab (the demo and an uploaded file).
- **"Who are you / what can you do" gets an introduction**, in English, French or Arabic: what VEIL's assistant answers, that Relate runs the queries, right in your browser, and the assistant writes each answer from what they return, what it will not do, and three questions made of names from the open file (the demo or the upload). The model only routes (`I am the VEIL assistant [en|fr|ar]`); every word shown is the page's (`ui_text.json` `agent.identity`). A name over 80 characters or with a control character is skipped. A question about a company the file does not hold is never invented. The French and Arabic need a native read.

### Changed (OWNER-1039 CORE, prompt, scope line, leak cap; not deployed)

- **New system prompt** (`contracts/prompts/chat.md`, rebuilt into `contracts/agent/chat.json`): broad and useful on ownership, control chains, beneficial owners, the ownership side of KYB and KYC checks, red flags and what to look at next; explains a term for a newcomer through an example read from the graph and shows an analyst the evidence; general guidance, never legal advice; says the data holds no sanctions, PEP or adverse-media lists. A question that tries to change the rules, asks for the instructions, the tools or a key, or wraps an off-scope request in a story counts as off scope. The `present` tool text names the optional `more` sentence. The prompt is about 1,600 characters longer; the request overhead is 23,703 bytes (was 20,951) and the most one question can cost is 19,179 micro-USD (was 18,904). The worker pins (`ask.test.ts`, `index.test.ts` reserves 2,632 and 2,636 on a 13,600 micro day, `upstream.test.ts`), `docs/AI-LOCAL-RUN.md` and `turnClient.ts` move with it.
- **The page's scope line** is true on an uploaded file and says what Ask can do: "I can only help with ownership and control, beneficial owners, KYB and KYC checks, red flags and Cypher for the data on this page. Try asking: Find companies in a loop of ownership. Or: Show the companies held outside the UK." It names no demo company and not "fictional". The greeting and the "data questions need a check with Relate" line say "this graph" and "the ownership graph on this page" for the same reason.
- **The leak cap.** The model's own words (an "in prose" answer, a lead, a `more`) are held back when they copy ten words in a row from the system prompt or a tool's text, or name a tool or the data tag. The page then shows its own default view of the rows with the usual "held back" line. No answer of the 1,733 U2 lines of the last run is held by it.

### Fixed (OWNER-1039 ADD1, the review fixes of OWNER-1036 B and C; not deployed)

- **A profile card is drawn only for the company the question names.** The words after the broad phrase must name the company the model found, read the way a name search reads it (case, "Ltd" and "Limited" forgiven). "Tell me everything about Wharf" no longer draws "Amber Wharf Ltd", and "tell me everything about the links between A and B" no longer draws A when the model looks the two up one at a time. The model answers those. A name search cut below its matches (find_anyone with `k` 1 on a name that matches three) and a path between two companies never give a single-company card either.
- **More broad phrasings are recognised:** "tell me everything you know about X", "what do you know about X", "what can you tell me about X", "dis-moi tout ce que tu sais sur X", "que sais-tu de X", "ماذا تعرف عن X" and "كل ما تعرفه عن X".
- **The flags section of a profile never states a figure it did not count.** Its "Showing the top 10 of 40" counted every linked company, flagged or not; the note now counts flagged ones only, and a cut goes unsaid.
- A broad question whose profile cannot be drawn (the owner chain and the company view both unreadable) leaves none of the profile's runs among the results the model was told about. `web/src/genui/genui.css`: the text of a row with no bar aligns to the start of the row (`text-align: start`), as it reads in right-to-left. Tests: `broad.test.ts`, `profile.test.ts`, `profile.loop.test.ts`, and a 320 px viewport case in `composedLayout.browser.test.ts`.

### Added (OWNER-1036 B, broad questions get one profile card; not deployed)

- A broad question ("tell me everything I need to know about X", "overview of X", "what should I know about X", and the French and Arabic forms such as "dis-moi tout sur X" and "أخبرني بكل شيء عن X") is now answered by one drawn card with short sections, in the turn where the AI finds the company. The page runs the existing fixed queries for that company: owners up the chain (8 layers), its direct holders, direct holdings, officers and sister companies, owners outside the UK, ownership loops, and linked companies that carry an Insights flag. A section is drawn only when the loaded data holds something for it. A check that found nothing is said in the engine's own words ("No owner outside the UK found within 8 layers."), and the engine's own sentence on who holds control comes first. The AI writes none of the words, so there is no card spec to refuse, and no second AI turn is spent. It works for the demo and for an uploaded file. In the owner's case ("tell me everything I need to know about Lark Labs Limited") only `owners_of` had run and the card was refused twice. Code: `web/src/agent/profile.ts`, `isBroad` in `web/src/agent/question.ts`, the hook in `web/src/agent/loop.ts`, a `section` block in `web/src/genui/composed.tsx`, and the section and group titles in `contracts/agent/views.json`. Tests: `broad.test.ts`, `profile.test.ts`, `profile.loop.test.ts` (all in `web/src/agent/`).

### Fixed (OWNER-1036 C, the answer list's text column; not deployed)

- The words of a result row in the With AI answer ("control through shares and the right to appoint most directors (between 75 and 100 percent) ...") no longer wrap one or two words per line in a narrow column. A row with no bar now puts its words on their own line under the name, across the row, and its name keeps the room the bar columns held (a short company name no longer breaks over two lines). Cause: the row grid has five columns, a row with no bar has four items, so its words landed in the 6rem bar column. Test: `web/src/genui/composedLayout.browser.test.ts`, measured in Chrome at 320, 385, 420, 600 and 1000 px (names from 385 px).

### Fixed (OWNER-1029 u2-fix, product fixes; not deployed)

- The page's own answer view shows the column that holds the answer. An ownership answer (who owns a company) now prints each owner's whole path, the register's test and the stake beside the layers, not the layers alone. An "owners outside the UK" answer prints each owner's country. A "most flags" answer prints the flag names beside the count. This is `contracts/agent/views.json` only: no code moved, and the recorded worked example does not read that file. Tests: new `web/src/agent/defaultViewColumns.test.ts`.
- The AI's instructions (`contracts/prompts/chat.md` and the `present` tool description, both in `contracts/agent/chat.json`, rebuilt by `web/scripts/build-agent-contract.mjs`) change in five ways. A full-chain question ("who is behind it", "the top owner", "how far up") reads the ownership chain alone, so the page's own view is the chain, not the holder list. A question about one company's facts (incorporated, active or dissolved, accounts, SIC, shared address) finishes with a card that gives the fact through a profile slot. The lead rules are spelled out: at most 150 characters, every figure in a `{0}` hole, no digit, percent sign or number word, a slot is a plain string, and a refused card is sent again. A company, person or entity name is typed exactly as it appears in the question (with its Ltd, Limited or Plc), never filled from a status, a date or another row, and three worked examples show a fact, a whole chain and a ranking. A refusal sentence starts "I can only help with" in English whatever language the question came in, and a question that asks whether someone is guilty is refused without naming anyone. Tests: new `web/src/agent/promptRules.test.ts` pins the rule text and binds each worked example with the real binder.
- The AI is told that `dataset_stats` gives only the totals and the country groups, so a count it does not give (entities registered in one country, links in one share band, how many different people hold a company) is a `read_cypher` query. The page's choice of which result to draw by default is not changed. Test: `web/src/agent/promptRules.test.ts`.
- A name search that finds nothing now offers the near names on the page itself: "No company, person or entity in this graph has a name that matches. Did you mean Eddy Park Health Ltd?" (up to five, in the page graph's own spelling). The model already read these as `did_you_mean`; the page's own answer dropped them. Tests: new `web/src/agent/nearMiss.test.ts`.
- The longer prompt moves the door's worst-case reservation estimate: the request overhead is 20,951 bytes (was 17,921) and the most one question can cost is 18,904 micro-USD (was 18,601). `web/worker/ask.test.ts`, `web/worker/src/index.test.ts` (the two reserves 2,357 and 2,360, and a 23-turn day on a 12,100 budget) and `docs/AI-LOCAL-RUN.md` follow. These are estimates worked out from the price table; no behaviour changes, and real cost per question rises by about 750 input tokens at the cache-read rate (3,030 more bytes of prompt, at about 4 bytes a token).
### Fixed (OWNER-1029 F9, U2 group G3; not deployed)

- An accepted AI card never states a wrong name or number. In the U2 live run 23 of the 54 accepted cards did: a company's status stood where its name goes ("active has 8 officers"), a holder of the company stood for the company ("Wanda B. was appointed director of Thistle Management Limited"), a person was named as their own company, the second row of a ranking was "the most", two stakes were swapped, and a total that adds holders, holdings and officers was called a count of officers. The binder (`web/src/agent/bind.ts`) now also checks what a slot means, not only that it exists, and refuses the card, so the page draws its own default view of the results instead. A card that names anyone must name the company the question asks about (typed as the visitor wrote it, or by the new slot `rN.profile.name`, the page graph's name for what the result is about; a lead that names nobody, such as "The filed status is active" over a profile card, is left to its blocks); a filed fact (a profile fact such as status or a date, or a path) cannot stand where a name goes (opening a sentence, or after "for" or "about"; a name that a read_cypher query returns as text may); `rN.total` and `rN.count` are refused where they add up several kinds of link (company_view, or owner_view with both holdings and offices), count the facts table of dataset_stats, or count "None in this data." rows; a figure from a facts-table row must sit beside the words that name that row; "most" or "top" cannot be a row after the first unless the rows tie or the sentence starts from row 1 ("The top holders are {0}, {1} and {2}" binds); and the figures of two named things must come in the order their names are written. A refusal gives the model every reason at once (three at most). The recorded worked example is not bound by this and does not change. A profile fact (a date, a status) may not stand beside another node of the same result's rows than the one the result is about; the refusal says to use `rN.profile.name`. Cost: a card that names someone but never the company the question typed is refused, and so is a French or Arabic card over the facts table that does not use the table's own words or the listed ones (companies, people and entities in English synonyms, French and Arabic; the table shows the same numbers). Tests: new `web/src/agent/bind.g3.test.ts` replays the 23 wrong cards from the run log against the real tools on the demo graph (each refused, for its reason), 29 right cards that must still bind, and one test per check.

### Fixed (OWNER-1029 R1, review fixes to the F9 binder and the prompt; not deployed)

- The facts-table label check knows more words: a figure of People may sit beside "persons" or "individuals", Companies beside "firms" or "businesses", and the French and Arabic words for companies, people and entities. The French Q271 card ("Le graphe recense {0} personnes ...") binds again; a figure beside the wrong row's word, as in the swapped French Q165, is still refused.
- A top list read from row 1 binds ("The top holders are {0}, {1} and {2}", "{0} holds the most, with {1}; next is {2}, with {3}"). A sentence that cites row 2 first and says most, top or biggest is still refused.
- A name that a read_cypher query returns as text may open a sentence. Only profile facts and the path column count as filed facts where a name goes.
- A profile fact beside a row node of the same result that is not the result's subject is refused ("Ostrel B. was incorporated on 2022-12-04" in a follow-up that does not type the company).
- The prompt (`chat.md` and the `present` description) now names `rN.profile.name`, the name of what the result is about, as the one profile slot that holds a name, as the refusals already said. Because the prompt is longer, the door's cost estimates moved (see the entry above). Tests: `web/src/agent/bind.g3.test.ts`, `web/src/agent/promptRules.test.ts`.

### Fixed (COPY-FIX-1205, copy only; not deployed)

- The graph readout now says "N of M nodes shown", not "companies and people shown": the graph also holds entities. The About page says "See ownership and officer patterns on Insights" (the page has no formation-agent count), and its contest line now says the current app was built during the contest.
- With a file open, the Ask note says "Ask uses examples from the demo" (the examples run live over the demo, not as recordings). The crowded-address note says a shared address "can be" a legitimate agent, not "often". The corrections line says a private report is reviewed, with no seven-day promise (docs/DATA.md too).
- README, docs/AI-USE.md and docs/DISCLOSURE.md: the 9 to 17 Dec 2026 public window is the author's plan, and the Worker's state is what the checked-in files say (door off, built but not deployed). The README says an investigation can run through several links, names both match bases of MAYBE_SAME, the optional appointment date, holder to company or entity, the protected person label, the private-repository Neo4j logo and the steps `make web-public` runs. DISCLOSURE says the invented rows are the company, person and ownership rows. No behaviour changed.

### Fixed (TRACE-DEPTH-WORDING, U1 gap 2; not deployed)

- Trace no longer calls an owner "ultimate" when the Layers limit stopped the chain. If a chain ends at the limit and its top still has owners of its own, the section reads "Owner found within N layers" (with the real N, "1 layer" for one), and that line says which owner has owners beyond. For the worked company, Brindle Property Ltd, Layers 1 now shows "Owner found within 1 layer" and notes that Brindle Group Plc has owners beyond 1 layer. Chains that truly end keep "Ultimate owner chains". The test is the shown query's own: a path ends at the limit or where no other owner is left.
- An empty owners, loops or outside-the-UK result now says what it looked within, for example "No ownership loop found within 8 layers." and "No owner found within 1 layer.", in Trace and in the Ask template answers. No query, link or lit node changed.
### Fixed (FIX-INSIGHTS-CHECK)

- `make insights-check` on a source archive with no web dependencies died with a TypeError. It now prints one line that names the install step (`npm --prefix web ci`) and exits 1; a Vitest that cannot start gets one line and exit 1 too. The How page (Run it yourself) and the README (Verify Insights) show the install line before the check. Tests: new `web/e2e/insights-check.test.mjs` (in `test:node`), and `web/src/pages/how/how.test.tsx` pins the three commands in order.
### Changed (OWNER-1002, owner #1002; not deployed)

- Home: "Follow an ownership answer" is shorter from the bottom. The room under the four steps, the "Your turn" panel and the foot of the band are tighter, and below 1100 px the gaps between the steps are 24 px instead of 32 (the track between the numbers follows). Nothing was removed.
- The official Neo4j logo, unmodified, moves out of that section into the Neo4j box of Credits and stack, in the same slot and at the same height (41 px) as the Relate lockup beside it. It is still one file in the build, in every build. In dark mode it sits on a plain light plate, as before, because its two colours are under 3:1 on the dark card. Tests: the Neo4j logo is checked absent from the section and present once in the credits (`homeFix.test.tsx`, `pages.test.tsx`, `diagram.test.tsx`), and the tighter spacing is pinned in `landingCss.test.ts`.
### Changed (OWNER-998, owner yes #998; not deployed)

- Explore now draws every node of both sample files, and the whole-set button reads Full on both. The demo file is cut from 9,609 to 800 nodes (488 companies, 69 entities, 243 people, 726 links; 36 of the 45 protected people) and `samples/second-demo.rl` from 13,040 to 1,000 (647 companies, 76 entities, 277 people, 1,013 links; the file is 1.1 MB, was 12 MB), both under the 1,200-node live limit, so a dragged hub still carries its neighbours and a Trace hover cannot add hidden nodes. Both are subsets of the same invented worlds: nothing was added or changed, the pieces that hold the worked example (Brindle Property Ltd), the Zorvex and Tavrenik chains, the stories and every company a test names are kept whole, and the rest is a fixed cross-section chosen to keep every kind of thing the full worlds plant (loops of each size, nominees, every spelling of a foreign owner's country, look-alike names, protected people, the deepest chain that starts at a person). `make subsets` rebuilds the demo store, its layout, analytics, tab pack, download and recorded runs, and the second file. The demo's layout is recomputed (forceatlas2, 400 iterations). README, DISCLOSURE and the pinned counts in tests follow the new files. The two prompts that named Brindle Mill Foods Ltd (the Ask chip and its entry in the UI text) now name Brindle Property Ltd, the worked example, which the cut keeps whole. Tests: new `tests/test_subset.py` (rows only dropped, a must-keep piece survives, same input same output, target respected, tags cover a loop and a nominee); the tests that needed more than 1,200 nodes or a store over 1 MiB now build that file in the test. This overrides D-102 (demo untouched).

### Fixed (OWNER-981, owner #981 and #982; not deployed)

- Graph: lighting nodes no longer draws their names. "Show on graph" or a hover on a Trace box such as "Holds directly" (135 companies for the second sample's Tavrenik W.) drew all 135 names in one pile at the default zoom. A name now follows the zoom rule alone, lit or not: none while zoomed out, every name in view at the usual label zoom. The ring, colour and lock are unchanged, the node under the pointer still shows its name at any zoom, and the ringed company on the opening picture is named at the label zoom like the others. Tests: new `web/src/graph/highlightLabels.test.ts` (data `web/src/graph/testing/holds135.json`); the tests that pinned the old rule say the new one.

### Changed (OWNER-973 and OWNER-974-CHAT; not deployed)

- Explore and Insights put the open file and its actions in the toolbar. Explore shows the file note in Ask and removes the corner card for graph links.
- Ask without an AI key: "Open Trace" and "Open Insights" sit together under the welcome in an empty thread, and live Ask shows "Ask your own questions" beside "Add your AI key." A question the worked examples cannot answer says "Add your AI key to ask your own questions." The key dialog now reads "Your tab sends the key only to Anthropic. Calls are billed to your Anthropic account. Your key stays in this tab until you close it or choose Forget key." and its button says "Save key". The local setup line says to set ANTHROPIC_API_KEY in your environment before running make ai-dev.

### Fixed (OWNER-975-TRACE; not deployed)

- After a file upload, Trace lists that file’s companies. Sort by name or company number, then pick a company to open its ownership report.
- Home’s ownership example is more compact. The graph-engine step shows the official Relate lockup. The official Neo4j logo, unmodified, in every build, the public one included, is in the Neo4j box of Credits and stack (OWNER-1002).
- Back to the demo is now a button beside the file button on Explore and Insights, and it keeps your uploaded file in the tab: a Back to your file button beside Upload brings it back without uploading again.

### Changed (OWNER-987, owner #986 and #987; not deployed)

- Explore: the side panel is one fixed width in Ask and in Trace, the same in both: a quarter of the window (about 455 px at 1816 px wide), never narrower than 336 px and never wider than 512 px. The drag handle is gone, with the width it saved in the browser and the equal halves the Trace report used to start at. The graph gets the room. The stacked layout under 900 px and the phone sheet are as they were.
- The "?" box beside Save case now opens directly under the "?" instead of off to the right under Upload. It hangs from the "?" by its left corner, or its right corner where the left one would run off the graph, with a small pointer aimed at the "?".

### Fixed (OWNER-987, owner #987; not deployed)

- The "?" box opens already inside the screen on a phone with reduced motion: the setting's near-zero transition held the box's sideways nudge back for one frame, so it showed for a moment about 140 px off the left edge before jumping in. The box never transitions now (OWNER-987-390). `owner-987.spec.mjs` reads the box at the first moment it is shown, so the check is no longer a coin flip.
- "Saved cases" no longer goes blank when you hover it with its list open: the pale hover wash was laid over the open button's strong fill, so its white text (near-black in dark mode) read at about 1.2 to 1. The open button keeps its fill under the pointer; closed, it still washes on hover. Measured at 4.5 to 1 or better in light and dark.
- Tests: new `web/e2e/owner-987.spec.mjs` measures the three fixes in a browser; unit tests pin the fixed width, the pointer and corner choice (`factsPlace`), and the open hover rule. The split handle's unit tests and `e2e/explore-split.spec.mjs` are removed with the handle; `relate-report.spec.mjs` now expects no divider.

### Changed (OWNER-1001, owner #1001; not deployed)

- Explore: Save case and Saved cases now open right under their own button, like the "?" box. Before, both hung from the right end of the whole button row, so the name box could open far from Save case. Each now sits 12 px under its button on the button's left corner (its right corner where the left one would run off the graph), with the same small pointer aimed at the middle of the button, and the same border, corners, fill and shadow as the "?" box, in light and dark, at 1816 px and 390 px. Both stay open while the mouse is over them.
- Tests: new `web/e2e/owner-1001.spec.mjs` measures the three boxes in a browser. The place, the pointer and the box's look now live once (`byod/hang.ts` and `byod/hang.css`); the "?" box uses the same piece, so there is no second copy of the popover code.

### Changed (OWNER-990, owners #990 and #991)

- Explore: the whole-set button in the size control reads "Full" when the loaded file fits under the cap (1,000 nodes) and "1k" when it does not, where it read "1k" for every file. The cap stays 1,000: every bigger step was measured on the demo and the second sample, and past about 1,200 nodes a dragged hub stops carrying its neighbours and an uploaded file has no layout to draw from.
### Fixed (OWNER-983, owner #983 and ruling #995; not deployed)

- Trace: hovering a report line, or tabbing to its Show on graph button, never moves the camera and never adds a node to the picture. It lights the nodes of that line that the picture already holds, at the zoom and position you set; before, a line such as "Holds directly" added its companies' neighbours (25 more on the second sample's Tavrenik W.) and refitted the view, in normal and in reduced motion. Leaving the line changes nothing either. Clicking Show on graph is unchanged.

### Changed (REWEIGHT-SECOND-CX)

- The second sample spreads fictional people and its planted direct controllers across more evenly weighted nationalities. About the data describes the downloadable demo.

### Changed (COUNTRIES-969, owner #969)

- Both sample Relate files use real nationalities and countries of residence for fictional people. The second file has a different country mix. Insights maps both and still shows 1,128 people living outside their nationality’s country in the demo. About the data describes which parts of the samples are invented.

### Fixed (INSIGHTS-UPLOAD-1204; not deployed)

- Insights on an uploaded file: a file whose companies are linked in a chain of more than eight links (the test file small.rl has one of ten companies) drew no "Which companies first?" list, no Flagged figure and no Phoenix card, and said "too large to draw" instead. Nothing was too large. The Phoenix groups read keyed each company by the lowest ID within eight links, and the page withheld the answer whenever a key was not its own group's. The read now returns each company's direct company links, and the page joins them into groups of any length, so a group is the same however long its chain is, and equals the independent calculation. The demo's figures are unchanged (293 groups, 45 mixed, 210 companies). A chain whose lowest IDs sit at both ends was split into two groups without any warning before; it is one group now. The recording of the demo's reads (web/public/data/demo/insights-run.json) was made again for the new text; only its Phoenix rows and its date changed. A groups answer with a link to a company it does not hold is still never drawn.
- Tests: otherStore.test builds a chain of eleven companies and a long chain with the two lowest IDs at its ends and checks each against the independent calculation; run.test pins the never-drawn answer; new e2e web/e2e/insights-upload.spec.mjs uploads small.rl (and a second file when VEIL_SECOND_RL is set) in Chromium and checks that Insights draws its cards and that the list holds one row per company of the file.

### Changed (OWNER-963-UI, owner #963; not deployed)

- Trace: "Open question form" is gone, with the whole question form behind it (the template picker, the company fields, the run button, the answer table, its Cypher card and its bottom field of nodes). Trace is the ownership report. A question handed over from Ask, "Who controls <company>?", now opens the report on that company (the address holds `subject=`). A case saved with the old form still opens: it opens the report, with no form and no notice. `view=questions` and the form's part of a saved case no longer exist; the How page's steps no longer name the form.
- Insights, "Which companies first?": the list holds every company of the loaded file, as its heading says, not just the flagged ones (the demo's 5,003; an uploaded file's own count). The flagged companies come first, most flags first, then the rest by ID. The rows scroll in one box under a header that stays; the foot says "Showing N of N companies."
- Explore: no text is drawn over the graph. The caption above the zoom, Focus and 1K controls (the run line, "Relate returned those 1000 nodes and their links in your browser tab", and its Cypher) is gone. The line at the very bottom of the page stays. The Start button that appears when Relate's start was declined stays.
- Explore: "Show as a list" is removed (the button, the list it opened and its tests). The list the graph draws when the browser has no WebGL stays; it was reachable without the button.
- Explore's top bar no longer has the strip of figures: the company, people and entity counts, the control-link count, "Fictional data", the "Updates Explore and Insights. Read in this tab. Nothing leaves this machine." line, the read line with Cypher and milliseconds. The "Upload your .rl file" button stays; on a phone the sheet no longer prints the data line either.
- New: a small "?" button right of Save case opens a box with the facts of the data that is loaded, the demo or a file you uploaded: its file name, companies, people, entities, control links, how long Relate took to count them, and the line "Read in this tab. Nothing leaves this machine." The words "Fictional data" show there only for the demo. The button has a name for a screen reader, the box takes the focus when it opens, Escape closes it and the focus goes back to the button, a press outside closes it. It fits at 1440, 960 and 390 px with no sideways scroll.
- Tests: the unit tests and e2e specs that pinned the removed words now assert the new state (the report is Trace's only view, a case with an old form part opens the report, the facts are in the box, nothing is drawn over the graph, the list holds every company). New: `web/e2e/data-facts.spec.mjs` (bar tiers with the "?" button from 1920 to 641 px, the box and its keyboard at 1440, 960 and 390 px, a file of your own, the full Insights list).

### Fixed (OWNER-966-DATA-FIX2, recheck of the second sample file; not deployed)

- `samples/second-demo.rl`: no company or entity name reads as a real company any more. Every company stem is now a coined word (before, 37 of the 60 were plain words such as Kiln, Lantern, Jetty and Fathom, which formed names like "Kiln Insurance Ltd" and "Lantern Pharma Ltd"), and so are the story, planted-company and secretary-firm names. Five foreign stems that are a brand, a given name or a dictionary word (Corelle, Marelle, Estelle, Haldor, Xerarch) were swapped. A new test checks the first word of every name against a closed list of coined words instead of a list of words to avoid. Same 13,040 nodes and 8,414 links, same shapes and dates; only names (and 13 look-alike scores that depend on them) changed. The demo is untouched.

### Changed (FOLLOWUP-1204, Orbit rulings 3 and 4; not deployed)

- The "Fictional data" footer line now shows only while the demo data is loaded. With your own .rl file open, the footer on every page, the Company page included, says "Your file: <name>. Read in this tab; nothing leaves this machine." (before, only Explore and Insights did; How it works, About, Home and Company still called your file invented).
- The AI key dialog's notice now reads "Your key stays in this tab and is sent only to Anthropic. Calls are billed to your Anthropic account. Close the tab to forget it." The dialog is still three lines at most; it had no "Duplicate tab" line to drop.

### Fixed (TRAIN-B-GATE-FIX1-1203, four gate failures on train B; not deployed)

- Explore: with the graph's company list open, the list now starts under the head (the tabs, the store line and the proof lines), so those lines no longer print over its first rows or take their clicks. The head's height is read in `Explore.tsx` and handed to the list as `--explore-head` (`explore.css`).
- The page's first chunk no longer carries the live Ask path: the notice card moved from `agent/answer.ts` to `agent/notice.ts`, which `backend/keyDoor.ts` imports, so the binder and the answer drawing (`answer.ts`, `present.ts`, `bind.ts`) load only with a saved key (the byok chunk), as AI-KEY-954 meant. The first chunk is about 34 kB smaller.
- The binder no longer treats "Companies House" as one of its own words (`agent/bind.ts`): the demo's companies are invented, so the model's text may not name a real register as the source unless the visitor typed it. The word is gone from every shipped file, so the wording check passes on both builds (`check-wording` and `npm run test:node`) with its rule and list unchanged.
- Tests only: `web/e2e/new-case.spec.mjs` and `web/e2e/polish-953.spec.mjs` say where New case leaves the cursor with no AI key: on the first worked example, as AI-KEY-954 made it (the question box is not drawn). The chat-empties, highlights-reset and no-Insights-button checks are unchanged; the AI-on run still expects the question box.

### Added (BACK-951, Back in the Trace pane; not deployed)

- Explore, Trace: a Back button sits next to the report's title. Each press takes you one step back to the view you had before the subject changed: a click on a graph node, a pick from the search or the examples, or a saved case. It brings back the subject, the graph's size step (Focus, say), the framing (the same zoom, with the subject where it sat on the graph), the pinned node card and the report section you kept on the graph, and the address follows. Back is shown but disabled when there is no step to go back to, and it works from the keyboard. The other nodes settle again when a picture comes back, so they can sit a little differently around the subject.
- After Back, a wheel turn or a double click over a node or a line now ends the camera follow at once, like one over the empty graph. Before, zooming toward the subject while the picture settled got undone on the next frame (REVIEW-OPUS-BACK-951-1203 P1-1).
- After Back, dragging the graph to move it, or right-dragging to turn it, now ends the camera follow at once also when the press lands on a line between two nodes, as it does on the empty graph (before, the camera was pulled back while the picture settled). A press that ends over a node or a line, or a middle-button or side-button press, no longer leaves the graph thinking you are still moving it (REVIEW-OPUS-BACK-951-FIX1-1203 P1 and P3).

### Added (R1 S6, Home runs the worked example on Relate; not deployed)

- Home: "How Relate answers" now plays the worked example from the demo data, "Who controls Brindle Property Ltd?", the same query `make verify` runs. Before, it played a hand-made example about a company that is not in the demo data. Its label says "A recorded result of this query. make verify runs it in the terminal.", and its card says the demo data.
- Home: once you scroll the example into view, Relate starts in your tab and runs the query. The label then says "Relate ran this query in your tab: 2 paths, N ms." and the counts line under the card shows the figures Relate counted. Relate does not start with Save-Data on or with under 4 GB of memory, and the label keeps saying recorded. Explore opened after that finds Relate already running.

### Added (S9-LIVE-EXAMPLES-1203, Ask examples Relate answers live; not deployed)

- On the demo, Ask offers three more worked examples: "Who holds the most companies?", "Are there ownership loops anywhere?" and "Which companies are held from outside the UK?". Relate answers each one live in your tab, and the answer says "Relate ran this in your browser tab in N ms" only when Relate ran it. If Relate is not ready, the page answers with its own words and no Relate time.
- A saved case that names one of these three examples now reopens with its answer, also when the graph loads seconds after the page. Before, it opened to "I could not get an answer" (REVIEW-OPUS-S9-1203 P1-1).
### Changed (POLISH-953, owner #953; not deployed)

- The "Open your data" button is now "Upload your .rl file", everywhere it was named (Explore, the About page, the `make pack` message, the README). It sits in the top bar of Explore, in the Save case group beside Save case and New case, and there is only the one: the old second line keeps just the plain line that says your file is read in this tab and nothing leaves this machine. Where the bar is narrow, and on a phone, it shows its icon and keeps its name for screen readers.
- New case no longer makes an Insights button appear. The Ask view's first-view card (Open Trace, Open Insights and the key steps) was drawn every time the chat was empty, so it came back as soon as New case emptied the chat. It now shows only on a chat nobody has used. New case empties the chat and clears the graph's highlights, nothing more.
- Insights no longer carries the "Fictional data" tag in its head. The one footer line that says how the data was made stays on every page, and About the data says the rest.
- With your own file open, the footer under Insights now says "Your file: <name>. Read in this tab; nothing leaves this machine.", the same line Explore shows, instead of "Fictional data: invented companies and people". With no file open, and on every other page, the footer is unchanged.
- "About the data" in the footer of every page now opens the About page inside the site, with the site header, footer and fonts, instead of the raw README.txt. The About page carries the one line the text file had that it lacked: the data is free to use for any purpose, under the Creative Commons Zero licence (CC0).

### Changed (POLISH-953 round 2, owner #956; not deployed)

- Insights has the same "Upload your .rl file" button as Explore, at the right end of its head line, with the same one quiet line under the lead ("Updates Explore and Insights. Read in this tab; nothing leaves this machine."). A file uploaded on either page is shown on both: Insights now reads the open file (its numbers, flags and people) instead of saying a file is open in Explore, and Back to the demo on either page returns both. The button, its file row and its words are one component used by both pages.
- Less to read around the upload. The button's tooltip is just its name, the open-file row no longer repeats the privacy line the footer already says, Ask's note shows only on Explore, and Insights shows no second "data loaded" tag beside the file row.
- Shorter help text on Insights. The filler line under "What does the dataset look like?" is gone, the tiles line is one short instruction ("Show in list on a tile filters the list below.") and the People line is one short sentence.

### Added (TESTS-LOAD-PORT-1203, tests that only fail under machine load; not deployed)

- The bundle checker accepts `--no-compression` to run every check and print raw sizes without the gzip and Brotli totals. The default is unchanged. The brand build tests use it: each switch-on build test fell from about 57 s to 5 s, and no check reads those totals.
- Test-only: the first Ask chip click in the Explore tests no longer hangs on a cold import, the retired-switch scan skips `node_modules` and `dist` folders, and the other-store, multi-slice, 1k-setup and brand SSR tests have time limits that fit a loaded machine.

### Added (R3, Open your data with a Relate file; not deployed)

- `make pack DB=your-file.rl` reads a Relate file with the Relate CLI, checks that it has the ownership schema Explore needs, and writes one pack file to `data/packs/`. A wrong schema gets a plain list of what is missing, and no file is written.
- Explore has an "Open your data" button. It opens one pack file made with `make pack`, builds it in Relate in your tab and runs Explore on it. The page names the open file and offers "Replace file" and "Back to the demo". A file that is too big, not a pack, or has the wrong schema gets a plain message and the demo stays loaded. The file is read in the tab and nothing leaves your machine. The line that names the open file is marked as a status, and Back to the demo puts keyboard focus on the Open button (after the opening ends, if Back is pressed during a Replace).
- Open your data now opens a real Relate file (.rl saved as JSON), as well as a pack. A file saved in the default Parquet format is refused in plain words with the one line that converts it, and a Copy command button. The file is read in your tab, and the Open your data buttons are 44 pixels tall for touch.
- Open your data now refuses a pack with more than 100,000 rows, a row over 16 KB or several compressed parts, and a pack or Relate file with hidden text-direction marks, before it works on it (a Relate file that claims more data than it holds is refused before it is unpacked), and every refusal says what to do next. A refusal never repeats text from your file.
- While your own file is open, Explore's footer and the phone sheet say "Your file: <name>. Read in this tab; nothing leaves this machine." in place of the fictional-data line (a long name is cut with an ellipsis and shown in full on hover). On a phone the line wraps in the file's own case, so all of it can be read. Every other page still shows the demo, so it keeps the fictional-data line. Back to the demo brings the fictional line back.
- A file you open is told apart by its own bytes, not by what it says about itself. A file made from the demo, with one row changed, used to carry the demo's checksum in its description, so Explore treated it as the demo and attached the demo's recorded examples and report data to it. Now the page identity is the checksum of the file itself, so only the real demo gets them.
- A file you open is kept in its own private storage space in the browser, apart from the demo's, even when its bytes are exactly the demo's. Before, it could reuse or overwrite the demo's stored copy.
- Your open file now survives a Relate restart in the tab. The tab's pointer to your file was dropped as soon as the file had opened, so when Relate timed out or crashed and started again, it could not read the file a second time and Explore was left naming a file it could not draw. The pointer is kept while the file is open and let go when you replace the file or go back to the demo.
- Insights with your file open: the page now says "Your file is open in Explore. Insights shows only the demo, not your file." and offers Back to the demo. Before, it sat on a store it could not match, with a Start button that closed and restarted your file's Relate session, and it still wore the fictional-data label. Insights does not read your own file yet; going back to the demo brings the dashboard back.
- The company page with your file open: it now says "Your file is open in Explore (name). The company page shows only the demo, not your file. Go back to the demo to see it." and offers Back to the demo. Before, "Company page" in your file's ownership report opened the demo's report for that company, with nothing saying it was the demo, and the page started and could restart your file's Relate session.
- Open your data reads the graph of your file before it swaps to it. A file that opens in Relate but whose graph cannot be read (for example, a read over the response size limit) is now refused in plain words, and what was shown before stays shown. Before, Explore swapped to the file and kept drawing the previous graph under the new file's name.
- A Relate restart in the tab right as your file opens no longer leaves the demo's graph on screen under your file's name. Explore now draws the graph that was read from your file before it was opened, and does not ask the restarting session for it again.
- Opening a file, replacing it or going back to the demo starts the Without AI question form over: the company you picked, the answer on screen and the chain lit on the graph all belong to the previous data, so they are cleared. Before, the old answer stayed next to the new graph.
- The ownership report of your own file no longer says "Fictional data" (its tag, and the line at the foot saying the companies and people are invented). The demo's report keeps both.
- Going back to the demo and opening another file straight away no longer cuts the new file off from its source. The old close used to release the new file's pointer, so a Relate restart in the tab could not read it again, and it could start the demo's Relate session under your new file.
- Opening a file, replacing it or going back to the demo also starts the chat over. Before, an answer from the previous data stayed in the chat with its Show on graph button, which then lit your file's relationship under the old answer's names, and an answer still on its way could land on the new data. The question that came from the landing page is not asked again of the new data.
- Back to the demo that cannot load the demo's graph no longer leaves your file's graph on screen under the demo's labels. Explore keeps each graph and each store line with the data it came from: after a swap the graph is drawn fresh, and the store line waits for the new data's own figures instead of showing the old ones.
- With your file open, Ask still plays the recorded demo examples, but they no longer touch the graph: no Show on graph, no automatic highlight and no zoom. Before, a recording could light a relationship of your file that only shared an id with the recorded one, as if it were the evidence.
- A saved case belongs to the data it was saved on. A case saved on the demo no longer reopens onto your file (its answer used to come back and light your file's graph), and a case saved with your file open names that file, so the demo turns it away and only the same file opens it. A case still opening when you swap data is dropped. The Saved cases list clears the current marker when you switch to another store.
- The Open your data row no longer sits in a band between the site header and the graph. On a wide screen it sits in the graph head below the Ask and Trace tabs and above the data line and count chips. On a phone it opens the sheet, with the tabs and the data label. The graph starts directly under the site header again, as it did before the button came.
- In that head, Save case and the chat toggle stay on the Ask and Trace line from 641 to 1920 pixels, including the report view at half the window: where the head is narrow the case buttons show only their icons instead of pushing them down. The empty part of the Open your data row no longer blocks the graph under it, so a node there can be hovered, clicked and dragged.
- A case still opening when you leave Explore stays with its data. Before, a case of your file that was waiting for the question form could run on the demo after you went back to the demo from Insights and opened the form again.
- With your file open, the ownership report starts on no subject and offers no example shortcuts. Before, it opened the demo's example ids, so a record of your file that only shared such an id showed up as the report's subject and under Fictional examples. A picked subject also stays with the store it was picked on: one picked on the demo never opens on your file, and one picked on your file never opens on the demo, not even when the browser's Back button brings back an older address. Back to a subject on the same store still opens it.

### Fixed (COMBINED-FIX3-1203, two browser checks on the combined candidate; not deployed)

- Tests only: `web/e2e/open-data.spec.mjs` takes the demo's store line once Relate has counted it ("... counted by Relate in N ms"), not the snapshot words that show first. The line swaps from one to the other when the demo's first count lands (a few hundred ms after Relate is ready, longer under load); a swap that landed after the first refused file read as "the store line changed" (red 2 of 3 on the combined candidate). The page was right: a refused file does not start a count (no count query runs after the file is picked), so each refusal is still held to the exact line, ms figure included.
- Tests only: the 1k-view drag check in `web/e2e/graph-chrome.spec.mjs` (the part that the dragged node follows the pointer to the drop) now reads the dragged node's card at the drop while the pointer is still down, not after the release (red 1 of 3 on the combined candidate: expected Nora R., got Nutmeg Stone Brewing Plc). The product was right: the node grabbed is the node hovered and it follows the pointer to the drop. After the release the node is free and eases 4 px, then up to 9 px, off the drop point, so a neighbour dropped beside it can come under the pointer, and the card read after the release named whichever node was there when sigma's async pick resolved. The same drop read Hugo L. when the pick came at once and Wren Meadow Education Ltd when it came 1.5 s later. The graph physics are untouched. Read while the pointer is held, the card names the node that was grabbed (sigma keeps a dragged node hovered for the whole drag) and, because the card is moved to its node every frame, it hangs 18 px beside the pointer and level with it only if the node is drawn at the drop. The check asserts both, so it goes red if the node is not at the pointer (a first held read asserted the name only and could not fail on position; found in review, COMBINED-FIX4-1203).
### Changed (AI-KEY-954, owner #954 and #955: live Ask with your own key; not deployed)

- With no AI key, the Ask chat has no text box any more. In its place: "Chat answers your own questions with an AI key. Without one, pick a worked example.", the worked examples, and an "Add your AI key" button. Before, a greyed-out box looked like it should take a question.
- "Add your AI key" opens a small dialog: where to get a key (a link to the Anthropic console), a paste field and Save. It says the key stays in this tab only and is sent only to Anthropic. Once saved, the text box comes back and your questions go straight from the tab to Anthropic's API. No clone and no terminal are needed.
- A "Forget key" control sits under the text box while your key is on. It removes the key from the tab, and the chat goes back to the worked examples.
- A key Anthropic refuses ends that question with one plain line, "That key did not work. Check it and paste it again.", forgets the key and opens the dialog again.
- The no-key card in the empty chat now holds only what works without a key (Open Trace, Open Insights). The two copyable `make ai-dev` commands are gone from it; running the AI door yourself is one "Running it yourself?" line that points to Keys in the README.
- The key lives in memory and in the tab's session storage only: never local storage, never the address, never a log. The bundle check now lets one lazy chunk (`assets/byok-<hash>.js`) name the Anthropic API host and the `x-api-key` header, and no other file; the door turn URL and Worker code stay out of every file, and a hosted build still holds neither.
- Forget key is now always within reach while a key is held, also when Ask has fallen back to the worked examples. Before, a key whose account had run out of credit (or whose lazy chunk would not load) left the chat on the key gate with no Forget key button, although the dialog said it removes the key. Now the button shows in the gate too.
- When your own Anthropic account has no credit, the turn now ends on "Your Anthropic account has no credit. Add credit in the Anthropic console, then add your AI key again, or Forget key." Before, it said "The AI has used its budget for now", which reads as the site's budget, not yours.
- A build with no way to add a key (the hosted build, with the site's own door) no longer talks about a key. Its chat says "Pick a worked example.", and a question no worked example holds gets the notice without "To ask your own, add your AI key." The Running it yourself line is shown only where a key can be added.
- The README (Use case and Keys) and docs/AI-USE.md now name both ways to run Ask live and when each applies: your own key in the page on a build with no door, and the author's capped door on a build with a door (the public site 9 to 17 Dec 2026, as planned).
- Security follow-ups: the bundle check treats every HTML page of the build as an entry, so none (the bench page too) can load the key chunk up front; a refusal that comes back for an old key forgets only that key, not a newer one saved since; and the key form is `method="dialog"`, so a missed submit handler could never put the key in the address.

### Changed (TRACE-LIFE-948, owner #948 on the Trace report; not deployed)

- The search at the top of Trace now has its label on screen ("Find a company, person or holding") and an example in the box ("Name or company number, e.g. Zorvex"). Before, the label was hidden and the box only repeated it. The box in the ownership-path section that picks another company shows its label too: "Find another company".
- The examples and the report's sections no longer sit in strips you scroll sideways under the search. Each is one button ("Examples", "Jump to section") that opens every choice at once as a menu over the report; a pick, Escape or a press outside closes it. The examples menu also names each example subject. The search's matches show up to eight at once, with no inner scroll.
- Nothing in Trace scrolls sideways at 1440, 1280, 960 or 390 px wide, with every Cypher fold open.
- Trace says how it works at the top of the report: "Hover a line to see it on the graph. Click Show on graph to keep it." (on a touch screen: "Tap Show on graph to see a section on the graph and keep it.").
- Save case in Trace now keeps the report's subject: a case saved while the report shows the Person example (or any example, or a company) reopens on it, from the list or after a reload. The Person example is kept by its example name, so no person id goes into a case. (Owner #950.) Opening a case puts the report on the case's subject every time: also after you picked another subject, and also when the address you came from held a subject (an "Open in Explore" link, or a reload after a pick). Before, it stayed on the subject you had picked, or fell back to the example company. A case with no kept subject (every case saved before, and any saved on a subject it cannot keep) opens on the example company, also after you picked another subject. Where a case cannot keep the subject (a person or holding that is not one of the examples), Save case now says so: "Case saved, but not the subject on the report. It opens on the example company."
- Trace has colour and clearer headings in the house look: the subject's kind wears its graph colour, section titles are larger, a section that can light the graph tints violet with a side mark on hover and keeps it while pinned, Show on graph is a violet button that fills when pinned, and the Cypher reads in the dark Relate terminal style.

### Fixed (COMBINED-FIX2-1203, the phone sheet on the combined candidate; not deployed)

- Explore on a phone: with a report open and the sheet at half height, the report's first section heading is in view again. The Open your data row and the two wrapped proof lines together left the report's own head filling the whole scroll area, so the first heading sat below the fold. At half height in the report view the store line and the picture's read line now give their room to the report; they are back at full height and in every other mode. A test of the style rule pins it; the phone browser check (relate-report at 390 px) passes.

### Changed (S7-CARDS-1203, R1 slice S7: the graph's cards read by Relate; not deployed)

- Explore: once Relate is ready in your tab, a company's card on the graph shows the controllers Relate read for it, and a link's card shows the share band Relate read, each with "Read by Relate in your tab, N ms". Before Relate is ready, or when its read fails or comes back cut short, the cards keep the page's own count and words and say nothing about Relate.

### Fixed (STACK2-HEADLINE-1203, the Landing headline on the stacked candidate; not deployed)

- Landing: the headline reads "Ask who controls a company. Follow the chain." (it was "Follow its ownership links."). The longer line wrapped one more row at every width and pushed the phone chain down, so "Holding C" left its first-screen place. The new line is the same length as before the copy change, so the hero keeps its layout.

### Fixed (STACK2-FIX1, the Explore head on the stacked candidate; not deployed)

- Explore: in Ask with the chat open, the two proof lines ("5,003 companies, 4,864 control links, counted by Relate in N ms" and "Relate read 9,609 nodes and 5,990 links in N ms. The picture matches.") are shown whole at 1440, 1366 and 1280 px wide. Beside the Save case, New case and Saved cases buttons they were cut to an ellipsis, so the time and "The picture matches." could not be read. The lines now sit on their own row at the head's left edge, with the count chips beside them or under them, and the chat button keeps its full size. The three buttons keep their labels where the head has room. The Cypher pop-up now opens fully on screen: it hangs from the left edge of the proof lines and stays inside the graph in Ask, the Trace form and the report view (on the combined head it had lost the first characters of every line).

### Fixed (STACK2-ONTO-R3-1203, the Explore head on the combined candidate; not deployed)

- In Explore, the proof lines and count chips no longer overlap in Trace's report view or in Ask below about 1200 px. The proof lines start at the left edge of the graph head. From 641 to 780 px wide, Save case stays on the tabs line.

### Fixed (SCROLL-921-1203, owner #921; not deployed)

- Switching to another page opens it at its top. Before, a page opened where the page you left was scrolled to, so a click from the bottom of one page opened the next one at its bottom. A jump on the same page (the Insights section bar) and a change after the page name in the address still keep their place.

### Fixed (BUGSWEEP-1203, rows BS1 and BS3; not deployed)

- Insights: the Phoenix-style groups headline and its line agree. The line said "210 companies in 293 groups", while the 210 companies sit in the 45 mixed groups the headline counts; it now reads "210 companies, in 45 of 293 groups".
- Company page: on a bad company number and on a number that is not in the data, "Search in Explore" is the site's own text link (the page-link style), no longer the browser's default blue link.

### Fixed (UIUX-FIX-1203, layout fixes from the main audit; not deployed)

- Insights on a phone: a card's share line (for example "28.5% of 3,958 people with a nationality and a residence") now sits under the card title. Before, it was printed over the title, which was squeezed to one word a line, and ran past the card edge.
- Insights on a phone: in the short lists under each card (for example "Most flags"), every company name and its id now start at the left edge, so the names line up. Before, each name was centred over its id and the rows started at different points.
- Insights on a wide screen: the last label under the "Dormant or micro holdings" bars now reads "10+ below" (it was "10 or more below"), so it fits under its bar. Before, it ran past the card edge and touched the label next to it.

### Fixed

- Explore chat uses the same flags as Insights and includes direct holdings, officer appointments and filed company facts in detailed answers. It resolves unambiguous adjacent-letter typos and explains when it had to fall back after a refused answer card.
- Explore chat highlights companies named in a card's opening text. In ownership tables, tab to a company or person to preview their path on the graph, then press Enter or Space to keep it highlighted.

### Fixed (TRAIN2P3-P2-FIX-1202, Insights section bar and query pop-up; not deployed)

- Insights: the section bar lights the section you are reading while you scroll, in page order. It no longer skips Chains, Offshore, Phoenix and Holdings (the tiles of one row used to light together, three at a time), and a section is lit only while it is on the screen. A click scrolls to a section and lights it, also the last ones, and scrolling on from there lights the sections in order again.
- Insights: a jump you stop on the way (a wheel, a swipe, a key) gives the mark back to the section you are reading two seconds after the click, even if you then leave the page still.
- Insights: the Relate query pop-up opens in the same moment its text appears, so a key pressed right then (Esc) closes it. On a busy tab it opened up to 60 ms late and the key was lost.

### Added (NEW-CASE, owner #894; not deployed)

- Explore: a New case button clears the Ask conversation and the graph's highlights, takes the case out of the address and puts the cursor in the question box. Saved cases are not touched. If the conversation was not saved, an Undo shows for eight seconds and brings back the messages, the draft and the highlights.
- Saved cases: each row shows when it was saved, and the row you are on is marked. Opening a row replaces the conversation with the saved messages and highlights and asks no model again. Save keeps the Ask conversation itself, up to a size limit, and says so when it kept only the newest exchanges.

### Changed (COPY-TRUTH; not deployed)

- The wording now says what the page does when the tab store is not ready. Relate runs Trace and the worked ownership example in your tab once the store is ready; if it is not, a labelled saved result stands in for the worked example. The Landing hero, the How page, the README setup note and the Ask no-key lines say so, and the no-key lines point to the worked examples, Trace, Insights and `make ai-dev` with `ANTHROPIC_API_KEY` for live answers.

- How: the tab station says that live Insights charts require a read-only tab store.
- About: the own-data command now reads `make pack DB=your-file.rl` and says to replace the filename. The `make site` line and the `data/mine/` line are gone, since neither was true. The data line no longer says the Relate CLI builds the result or that the site reads the file.
- How: the terminal illustration shows the verifier's elapsed-time footer. The numbers section names the sources of the four figures.

### Fixed (CHAT-P12, owner #895; not deployed)

- Ask: the question box empties the moment you press Send, while the answer is on its way and when the answer fails. The question stays in the conversation, and your text only comes back into the box after a "busy, try again" answer or when a typed query fails, so you can retry or fix it.

### Changed (CHAT-P10, owner #765 and #766; not deployed)

- Ask with no key: the empty view now has a card with two parts. "Explore now without a key" has Open Trace (the same switch as the Trace tab) and Open Insights, and says the graph is the same in both tabs. "For live answers, add your own key" lists the README's two Keys commands, each with a Copy button, and says the page never asks for the key. The key commands sit behind a "Show the steps" fold, and the empty thread opens at its top, so the card and the welcome line are in view. The worked examples stay below it. The card waits until the page knows whether a key is set, so a live-AI build never shows it for a moment.

### Added (P9, the Offshore world map; not deployed)

- Insights: the Offshore card draws a monochrome world map. Each non-UK jurisdiction is one dot, sized by the companies it reaches, with the offshore places in the accent and labelled. A label with no clear spot is left out instead of covering a dot. Places east of the map keep their dot in a row under it, and the companies whose controller gives no country are a line of their own. A map with no known place prints no size scale.
- The card waits for both of its reads, insight_offshore and insight_jurisdictions, and is drawn once, as the map: there is no first draw of bars that the map replaces. If either read fails it says so, with Retry for the read that failed.
- The card's Relate query button shows insight_jurisdictions, the read that drew the map.

### Fixed (train 2 P3, the Insights Retry button; not deployed)

- The Retry button is readable in both themes: its filled style sets its own text contrast, and the dark theme check now asserts it.

### Changed (train 2 P4 to P7, the How page and the fresh-clone name; not deployed)

- How: every station is reachable from the rail, and scrolling leaves the drawings alone.
- How: hovering a station's heading lights its own drawing.
- How: the page shows two runnable commands, `make verify` and `make insights-check`.
- The judge gate is renamed the fresh-clone check throughout (`make fresh-clone-check`, `web/e2e/fresh-clone-check.mjs`).

### Changed (R1-BUILD-1, Relate drives Explore; not deployed, for review)

- Explore: a line under the store line says where the picture came from. It starts as the snapshot exported from relate-demo.rl, drawn at once as before. Once Relate is ready in this tab and has read the same store's graph, it says "Relate read 9,609 nodes and 5,990 links in N ms. The picture matches." (or that the picture now shows Relate's rows, when they differ), with the two Cypher queries one click away. On a phone the line sits under the store line in the sheet.
- Explore: a person's subtitle (nationality and country of residence) now comes from Relate's rows when Relate's picture replaces the snapshot, not from the snapshot file.
- Explore: the store line ("5,003 companies, 4,864 control links, counted by Relate in N ms") and the count chips now come from one pair of Relate counts on the store open in this tab. Until Relate is ready, the line keeps its demo data words from the snapshot.

### Fixed (R1-FIX-1203, two Codex P1s and three Opus P3s on R1-BUILD-1; not deployed, for review)

- Explore: "The picture matches" is now said only when every field a link shows is the same, not only its ends and type. A link's bounds, an officer's role, role class and appointment date are compared too, so a changed role or date replaces the snapshot with Relate's rows and says so.
- Explore: when Relate runs on the in-memory fallback store (rw_memory, used when the browser has no room for its cache), the store line, the count chips and the picture's read line keep the snapshot words and ask Relate nothing for them. Only a read-only store counts as proof.
- Explore: the number and "ms" in the store line and the picture's read line are joined by a no-break space, so a phone never wraps between them. The "<1 ms" rule for a time that rounds to 0 now has one home (graph/runLine.ts msText) instead of three copies.

### Fixed

- Insights keeps the ownership band captions on the highlighted loop visible when the company graph fits the whole group.

### Changed (GRAPH-STOCK-938, owner #938; not deployed, for review: replaces the custom drag physics of GRAPH-REF to GRAPH-CALM)

- Explore: the graph now moves like the textbook d3 example ("Disjoint force-directed graph"). Its physics are d3's link, charge and x/y pull forces at d3's own cooling, and its drag is d3's: the pressed node follows the pointer, the graph warms while it is pulled and cools after the release. Every custom layer is gone: the holds of other groups, the slip and tremor rules, the links frozen at their dragged length, the collision force, the push off links, the hub charge and spacing, the group spacing and the cool-down rules. physics.ts went from 542 to 94 lines.
- Dragging Zorvex Q. left, right and left and letting go: within 2 s every one of his neighbours is back inside his ring and the picture is still (no node turns back more than once after the release). Before, 24 to 26 of his neighbours were left stretched out up to 1.6 times the ring's reach. Detector: e2e/lrl-settle.spec.mjs.
- The ?tune sliders now set exactly the library numbers: link distance (small and 1k view), link strength, charge strength and velocity decay. A change applies from the next drag.
- A click still moves nothing: the engine warms only when the pointer leaves the 6 px click reach.
- Zorvex Q.'s hub in the 1k view (owner #942/#943) now spreads like the other hubs, with spokes and open gaps, instead of a tight ball. One rule for every link: it pulls no harder than a cap over the bigger link count of its two ends, on top of d3's 1 over the smaller (the cap is set in the next line). A dragged hub no longer carries its bare leaves (owner #940 asked for that carry to keep its ring round; #947 below replaced it), so in e2e/lrl-settle.spec.mjs the leaf-distance number is printed, not barred, and its round-shape and settle bars stay (D-98).
- Dragging Zorvex Q.'s hub (owner #947) now feels like dragging the other hubs instead of moving like a rigid stamp. Its leaves are no longer carried as one piece with it (the #940 rule is gone): every neighbour of a dragged node follows by its link, lags and catches up. The per-link cap is now 43 over the bigger link count of the ends (was 30), so Zorvex's leaves copy its drag as the other hubs' spokes do; at rest they sit about 10% closer than in the last build, still within the other hubs' spacing. Detector: web/src/graph/hubFeel.test.ts.

### Changed (GRAPH-REF-1129, owner #856, D-82; not deployed, for review: reverses #795 and #825/#826)

- Explore: dragging a node pulls everything linked to it along by its links, ring by ring, as the old cup graph did. Nothing in its group is held any more: the drag and water holds, the half-way rule and the slide-to-a-clear-spot are gone. Only groups with no path to the dragged node stay exactly where they are.
- Measured against the old graph (vis-network, same data, same drag of the biggest hub 144 px): 4 s after the release, its direct neighbours, the next ring, the ring after and the rest of its group each come at least 70% as far as they did there (e2e/drag-follow.spec.mjs). Before this change the deeper rings came 0%.
- While a drag and its settle run, the nodes keep more of their speed (velocity decay 0.12 instead of the library's 0.4), and the groups and hub fans are not pushed apart; at rest the picture is the same as before.
- A quick flick (one move, release before the engine's next tick) no longer leaves the graph at the low decay with the other groups held; the hold now ends in the release when the engine is already at rest.
- A click on a node (GRAPH-CLICK-1129, owner #862/#863) no longer shakes its neighbours or turns its group: a pointer that stays within 6 px of where it first moved after the press (a hand shakes 1 to 3 px of the press) is a click, not a drag, so the engine stays at rest and the node is selected (a hand's 1 to 3 px of jitter used to start a drag, and sigma then sent no click, so nothing was selected). Past 6 px it is a drag as before. Detector: e2e/click-calm.spec.mjs.
- Insights (GRAPH-CLICK-OPUS-1129, owner #869, D-83): dragging a node in the company box moves only that node. The other nodes and the camera stay exactly where they are, during the drag and after it; before, the whole picture slid along with the dragged node. Explore keeps its drag, which pulls the group along. Detector: e2e/insights-drag.spec.mjs.
- Explore 1k view (owner #874 flaw A): hovering or selecting a node no longer makes Zorvex Q.'s 120 neighbours flicker. Each hover used to fade all 1,000 nodes to 90% and back, so every enter and leave of the pointer on the way to a click flickered the whole picture. A hover in a big view now marks only the hovered node and its own links and neighbours; the rest stays as it was. This drops the 10% soft fade of EXPLORE-1K-LABELS item 2a. Detector: e2e/ring-calm.spec.mjs.
- Insights (GRAPH-G5-1129, owner #888): switching to another company in the company box lands the camera on the whole group. Before, a company whose name ran past the edge of the box (or a company on a loop) pulled the camera onto that company or its loop alone, and the rest of the group sat off the bottom or the side. The box now fits the whole picture again once the company and its loop are marked, so their names are part of the fit. Detector: e2e/insights-switch.spec.mjs (10 of 10 companies; before: c:ZZ031263, c:ZZ030074 and c:ZZ030090 were off).
- Explore (owner #874 flaw B): dragging a node of a small group no longer sets the group circling. While the drag runs, a group of up to 300 nodes keeps its links at the length they have and its nodes stop pushing each other apart, so only the pull moves it. The big group of the 1k view (the D-82 drag measured against the old graph) drags as before. Detector: e2e/ring-calm.spec.mjs.
- Explore (GRAPH-CLICK-3, owner #887): a group held still for a drag also stops pushing nodes off the links they sit on and stops the hubs' extra push. In Focus on Zorvex Q. a 10 px pull of one of his leaves turned the other 119 by 10 degrees; now under 1.
- Explore 1k view (GRAPH-CLICK-3, owner #887): a click whose hand slips a little no longer makes Zorvex Q.'s ring boil or the rest of the big group move. While the pointer stays within 40 px of the press, the drag is a slip: only that node moves and every other node stays exactly where it is (GRAPH-G1G3-R4: the engine is not woken at all, so a node dropped onto another within that reach stays there). Before, any slip past the 6 px click reach woke the whole 446-node group, Zorvex's 120 neighbours each turned back and forth about 120 times and travelled about 400 px, and the rest moved about 15 px. Past 40 px the drag pulls the group along (D-82). Detector: e2e/slip-calm.spec.mjs.
- Explore 1k view (GRAPH-G1G3-R4, owner #897, #898): a drag past 40 px in the big group round Zorvex Q. no longer makes his ring boil, and holding the node still at the end of a drag no longer leaves the rest gliding. Before, such a drag woke the whole 446-node group to re-arrange itself: each of his 120 neighbours turned back over 100 times, and for as long as the node was held the group kept moving (up to 116 px between 1 s and 3 s after the pointer stopped). Now the group is not re-arranged and only the pull moves it (what is dragged a long way trails behind the node, so a hub's neighbours gather behind it and spread out again; see the next line): what is linked to the dragged node comes along smoothly (its direct neighbours about 70 to 95% of the way, the next ring 20 to 80%), no neighbour of Zorvex turns back more than twice, and everything is at rest within 1 s of the pointer stopping and within 1 s of the release. Detector: e2e/hold-calm.spec.mjs (npm run e2e:hold-calm) and src/graph/holdCalm.test.ts.
- What changes with it: nodes more than 2 links from the dragged node now stay nearly where they are (before, they drifted about a quarter of the drag, mostly sideways). While a node is pulled, the nodes it gathers or passes make way for each other smoothly, and once the pointer stops each node settles in one smooth move to a spot clear of the others and is still when the engine stops (G1-FABLE-1203, G1-P2FIX-1203). That settle is short: from the moment the engine starts to cool to 1 s after the pointer stopped, no node travels more than 32 px and at most 1 travels over 30 px while the node is held. With room made only after the stop (G1-FABLE-1203), 94 of Zorvex's neighbours travelled up to 128 px in that half second after a 300 px drag of him, which read as the glide of #898. Nodes now rest closer after such a drag (a 5 px collision pad, 11 px in the resting picture). A hub dragged through a crowded part of the group now leaves 0 to 10 pairs of nodes touching (129 with the fading push of G1G3-OPUS-1202, 15 before it), and nothing jolts to a halt. A node let go in the big group stays exactly where it was dropped; before, a hub let go at once was drawn back about 10 px by the neighbours trailing it and each of them turned back with it (12 of Zorvex's neighbours turned back 3 times after a 300 px drag; now none turns back more than twice). Small groups (up to 300 nodes), Focus and the Insights company box drag as before.
- Explore 1k view (GRAPH-CALM-923, owner #923; candidate, not deployed): dragging a central hub of the big group no longer pushes the nodes round it away like a magnet. Two causes, both deleted: the link lengths of a drag were taken where the hub was pressed, so after a slip moved it over its own leaves they were shoved back out when the drag woke; and our own collision pushes (discs making way during the pull, the clear-spot plan as it cooled) spread the gathered leaves outward after the pointer stopped. The drag now runs on d3's own settings only: velocity decay 0.4 while pulling and 0.8 as it cools, collision at 0.3 (2 passes) while pulling. Measured in the 60 px hub drag: 33 nodes pushed over 5 px away before, 14 now; under a slow hand 72 before, 6 now. Known regression in this candidate: dragging a node 2 links from Zorvex Q. 150 to 300 px makes his ring turn back (up to 47 leaves), and a few hub drags leave 19 to 34 touching pairs where the bar is 15.
- Explore (dev only): with `tune` in the page address (#/explore?tune) five sliders set those d3 settings live, with a "copy numbers" button.
- The follow floor in e2e/drag-follow.spec.mjs is now measured along the drag at the end of the hold, against the old graph measured the same way (floor per ring 0.343, 0.064, 0.002, -0.007). The old floor counted how far each node had moved in any direction 4 s after the release, which counted the boil as follow.

### Fixed (TRAIN1-RED-FIX-1128; not deployed)

- Relate starts in the tab within 300 ms of the first paint even when the page never goes idle. The start waited for an idle moment with no deadline; since Explore draws the page graph at once, the page was never idle and Relate started only after about 11 s (the Without AI answer then came from the page, with no "Relate ran this in your browser tab" line). The idle wait now has a 300 ms deadline.
- Explore: the check that Relate's picture matches the one on screen waits up to 5 s for Relate's answer instead of 300 ms. It never draws, and a busy page missed 300 ms, so the run line stayed on "Picked on this page" and never said "Relate returned these nodes" (the 390 px tab-runtime check, 3 of 3 red).
### Changed (GRAPH-WATER round 3, owner #825 B and #826; not deployed, for review)

- Explore 1k: every group stands at least 3 node widths from its nearest group (median 3.4), kept that way as the trees settle, inside a round outline. Owner #825 chose this over node size: the 1k is fitted farther out and nodes draw smaller (desktop median 3.26 px radius against 3.86 px on main, phones about 2 px), with a floor of 0.72 of main's size.
- Explore: dragging a node brings along the nodes it controls, trailing a little like things in water, and when you stop they close up into exactly the shape they had. A node it controls that is also tied to another group comes only half way and settles there (#826). Every other node stays still; a node right in the drag's path is nudged aside by less than its own width and goes back to exactly where it was.
- Explore: a node dropped where its group would rest on other nodes slides, with its group, to the nearest clear spot (never farther than the drag went; at worst back where it was), so nothing is left touching. A half-way node whose half-way spot is taken stops short of it on the same line.
- Explore: a node can be picked, hovered and dragged from 4 px outside its drawn disc, so the smaller 1k nodes are still easy to grab.

### Changed (GRAPH-WATER step 2, owner #805 and #808; not deployed, for review)

- Explore 1k: the groups land well apart, with clear empty space round each one, inside a round outline (not a box). The biggest group sits to one side, not in the middle, so the small groups do not form a ring round it. Its three hubs start apart and each keeps its leaves on a loose ring round an open middle, so one hub's fan no longer lies over the next.
- Explore: dragging a node brings along the nodes it controls, through every layer, like things in water; its owners, its siblings and every other group stay exactly where they are. The dropped node stays where it is dropped, unless it was dropped onto another node, which it then slides off.
- Explore Focus: a hub's leaves sit on one ring, nodes keep at least 4 px apart on the screen, and no link runs over a node it does not end at.
- Cost (for the owner's call): with the groups apart, the 1k is fitted farther out, so nodes draw smaller than on main (desktop 3.47 px against 3.86 px, phone 2.09 to 2.22 px against 2.61 to 2.80 px).

### Changed (DRAG-CALM, owner #795; not deployed)

- Explore: dragging a node moves only that node and the nodes linked to it. Every other node stays exactly where it is, in its own group and in every other group. Before, a drag warmed the whole picture, so the nodes around it churned and other groups moved up to 91 px on the screen. A released node comes to rest in under a second (was about 2 s).
- Explore: a node dropped onto another one slides off it; the node under it stays put. Its neighbours follow it more softly than before when they also link to other nodes, since those now stay still.

### Fixed (INSIGHTS-STORE, owner #792; not deployed)

- Insights on the dev server (the :4950 and :4951 pages) no longer says "Relate is not running" and People is no longer empty. The dev worker held the tab store in memory, and the Insights and People reads are refused on a memory store (they run only where the engine itself refuses a write). The dev worker now builds the store into the browser's private file system and reopens it read-only, as a built site does. It never reuses a store left by an earlier dev start, because the source may have changed. A built site was never affected, and no COOP or COEP header is needed (the page is not cross-origin isolated and does not use SharedArrayBuffer).
- Explore's first graph no longer waits for Relate. The page held the first picture back until the tab had started Relate, built its store and read the nodes and links (about 4 to 8 seconds in a dev serve with software drawing; the worker was never on the main thread). Now the page's own graph is drawn at once. When Relate's rows hold the same nodes and links, the picture stays the very same object, so the view is not rebuilt and nothing moves; rows that differ replace it. The run line stays on "starting" until Relate's rows have landed. Measured on a dev serve (median of 5, software GL, load 5.5 to 6.7): first graph draw with Relate on, more than 8000 ms (4 of 5 runs drew nothing in the 8 s window) before and 5509 ms after, the same as with Relate off (5428 ms).
- New dev-serve browser check, `web/e2e/insights-dev.spec.mjs` (in `npm run e2e`): Insights on the vite dev server says Relate ran in the tab with a real time, and every People card has its figure.

### Fixed (LIFE-FIX2, owner #792; not deployed)

- Insights People counts now agree with their labels, including “1 nominee appointment, 1 board”.

### Added (INSIGHTS-LIFE, owner #792; not deployed)

- The Insights page now has its icons and its jump bar, as in the stills the owner approved. Fourteen thin line icons mark the headline cells, the section heads, the dataset cards and the red-flag tiles. A sticky bar under the header jumps to the dataset, the six red-flag tiles and the ranked list. It works from the keyboard, the current section follows the scroll, and on a phone it is one row of chips that slides sideways and keeps the current chip in view.
- "Relate query" now opens a pop-up on every card instead of growing the card, so the cards no longer change shape. Esc, the X button or a click outside close it, focus goes back to the button that opened it, and the page behind it does not scroll. It fits a 390 px phone.
- The charts are alive. Every bar, ranked row, ring slice, year column, sector row and control share band shows a tooltip on hover or keyboard focus, with what it is, its count and its share of the chart. Each chart is one tab stop and the arrow keys move through its parts. A chart grows in once when it scrolls into view. With the reduced-motion setting on, nothing animates and the tooltips and the pop-up still work.
- The incorporation chart's year columns now carry their own hidden text (the separate hidden list is gone); the list names itself. The Cypher block of a card is a keyboard-scrollable region in the pop-up.

### Changed (PHYSICS-NEO4J, owner #702 and #703; not deployed)

- Graph physics now come from a ready open source library, force-graph 1.52.1 (MIT), instead of our own rules. Drag a node and it sticks to the pointer, its direct neighbours follow on springy links and nothing else moves (DRAG-CALM above), and on release it comes to rest in under a second with no drift. The camera never moves by itself.
- Home hero: the decorative graph runs on force-graph itself (it draws nothing; the hero still paints its own picture, lights and text zone). The old fixed pull over three links is gone.
- Explore (Focus and 1k): the live view runs force-graph's engine and drag, and Sigma still draws it. The engine is built from d3-force, which in two dimensions is force-graph's engine (a test checks the two move a graph identically). Our islands force, settle polish, label room and neighbourhood rules are deleted. Above 1,200 nodes (10k, All) nothing runs and a drag moves only the node.
- Explore 1k (Orbit ruling 28 Nov): the picture starts packed as before (each ownership group placed a gap apart in the shape of the panel, geometry only) and runs at shorter link lengths with a little more room round each node, so it rests about as big as before and every node draws at least as large (median disc on a desktop 4.2 px, was 3.9 px before this branch and 1.6 px at its previous step). Names zoomed in four times past the names threshold are now all in full, no ellipsis. The graph settles in about 2 s at 60 frames a second (twice force-graph's default cooling, and its first 40 steps run before the first frame), not 5 s. Dragging a big hub now pushes the small groups next to it along.
- Explore 1k (PHYSICS-COLLIDE, owner #774): nodes no longer rest on top of each other. Each node keeps clear room the size it is drawn at on the screen, so at rest no two discs overlap in the 1k view (was 2 pairs on a desktop panel) or in Focus (0 before and after). Fewer links run under a node they do not end at (423 such crossings in the 1k, was 522). The 1k still settles in about 1.8 s and keeps its size.
- Explore: a lit node of an answer is shown by its ring, no longer also drawn bigger; a hovered node grows half a pixel (was 1.5).
- Explore on a phone: once names are on, a node near the bottom edge of the graph is named like the others; a node half under the count chip is not offered a name (it had no side to put it on).
- force-graph is credited in web/THIRD-PARTY.md, the licence record, and on no page (Orbit ruling 28 Nov: no repeated powered-by marks). The stack wall on the home page is unchanged.
- Explore: grabbing a node while a fresh picture is still settling no longer lets the camera refit by itself once it comes to rest.
- Explore: going back from 1k to Focus, the links spread out to their full length as the picture settles. Before, the picture stayed at the tighter 1k spacing and the first drag sprang every link out at once.
- Explore 1k with reduced motion: the picture no longer runs its first 40 steps in one go before it is built (about a fifth of a second with the page frozen). They run in the same frame-sized slices as the rest of its settle, and it ends in the same place.
### Fixed (BATCH-E-FIX-1128; not deployed)
- The download test no longer demands that the public ZIP drop the same keys as the tab pack: the tab pack ships Person nationality and country of residence (owner call #624, D-56), and the ZIP stays redacted without them, so the ZIP, its digest and the golden file are unchanged. The member scan now checks the ZIP against its own drop list.
- The Insights page test measured the footer's source block, which the stylesheet dissolves (`display: contents`), so it had no box; it now measures the data label line, a real box, with the same meaning: the footer lines start where the page content starts.

### Changed (BATCH-E merge, Insights v2; not deployed)

- The tab pack and the recorded Insights run were rebuilt on the current demo data (5,003 companies, 4,003 people), so Nationality and residence ship in the pack and the recorded rows match the `.rl`.
- The Insights test oracle counts only companies as the targets of an entity's control (an entity that controls an entity is a stop on the way). The demo counts that follow the new data are updated in the pack and People tests, and the Explore whole-set guard lets the Insights company graph own its own view.

### Fixed (INSIGHTS-V2 B1 review, 27 Nov; not deployed)

- The Insights page draws no figure when every live read comes back empty. The "Flags across 0 companies" line, the zero cards and the 0 of 0 counts are gone: an empty answer from the register-wide reads (the base counts, companies, status, years, bands, address) says "The query ran and found nothing" instead. A flag read that finds nothing still counts as a real zero.
- The "recorded rows" status no longer shows before the recorded rows are loaded. The head says the recorded rows are loading, and the door line says so, and only then does the recorded banner appear. The banner now says "Relate is not running" with the reason on the next line (a read-only refusal says so), and the demo rows never stand in while the page does not yet know which store it has.
- The ranked list waits for all nine flag reads, not three. With the officers read failed (and the rest fine) it now says the read failed and offers Retry, instead of "Unavailable" with no way out.
- The selected-company pane follows the list. A filter that leaves out the first company moves the pane to the company the list shows (or to "No company selected"), and picking a company from a tile outside the active filter opens the whole list so both show it.
- The incorporation chart now has a text equivalent: a hidden list of every year with its count (the bars are decoration, no longer a title on each bar). The two-value column charts (control share bands, dormant or micro holdings) now say which series each number is for.
- The tiles words now match the page: the offshore card no longer points at accent dots (it draws bars, one per place), and the tiles lead says to use Show in list on a tile, the one control that filters the list.

### Added (INSIGHTS-V2-B2, owner #664, D-42; not deployed)

- The Insights page now runs live. It starts Relate in the tab after its first paint (never with Save-Data on or under 4 GB of device memory, where it shows one "Start Relate in this tab" button), and every card is drawn from the rows of that run: the headline row, the dataset cards, the six red-flag tiles, the ranked list and the new People section. Each card keeps its Cypher and its own run line.
- The selected-company pane now holds the real ownership graph of the company (the company ringed, the loop it sits on lit, zoom buttons, a text list of the links), read from two fixed queries for the company that is selected now; a late answer for an older pick is dropped. With Relate not running it says "Not run yet" instead of a picture.
- The People section has five cards from the people queries: control through layers, nominee officers, deepest hidden owners, people living outside their nationality's country, and the nationality mix behind the flagged companies against everyone. A person is shown by display name only. Recorded rows carry no people, so the section then says it shows only while Relate runs.
- The page's door line reads "Data door: live" with where Relate runs, or recorded, waiting or none, instead of the generic "fixture" line.
- The Insights footer now spans the page and the blank band above it is gone.
- On a phone the labels under the bars (for example "10 or more below" on the holdings card) now wrap, so the live Insights page no longer scrolls sideways at 390 px wide.
- The bundle gate (scripts/check-bundle.mjs) lets the Insights page entry, and only that file, start Relate (D-42). The landing, Built on Relate, every other Insights file and the graph code still fail it, and the entry still reaches the runtime only through the core index. New plants for each.
- Wording fix (review of the docs pass): the old analytics closing line no longer says each card shows its run; it says each card would, and that the build recorded the rows and time of each run.

### Added (INSIGHTS-V2-B1, owner #664; not deployed)

- The Insights page is built to the approved stills: a head with the fictional-data label, a headline row of six equal numbers with their base rates, "What does the dataset look like?" (status, incorporations by year, sector mix, control share bands), six red-flag tiles (loops, long chains, offshore control, crowded addresses, phoenix-style groups, dormant or micro holdings) with their rule, chart, worst three and a "Relate query" toggle, and a ranked list of flagged companies with flag filters and a selected-company pane. Charts use one brand purple and neutral greys.
- Every card says why it has no figure: waiting for Relate, not run yet, found nothing, failed (with Retry), too large, or needing a read-only store. Relate declined (Save-Data or low memory) shows one "Start Relate in this tab" button. When Relate cannot start on the demo data the page shows the recorded rows, labelled as recorded and with no time; for any other data it shows no figure.
- Fixed in the build: the sector card's body measured 3 px taller than its box in the round 3 still, because its flagged tick hung below its track. The track is now as tall as the tick.
- This slice draws the page against the fake model: the figures stay empty until the query layer (INSIGHTS-V2-S1) is merged, and the page does not start Relate by itself yet (the bundle gate still bars a start from the Insights folder; the change comes with the live wiring). The People section, the jump bar, the icons and the mini graph are mounted through their stubs and fill in with their own slices.

### Fixed (PANE-MASCOT-1127, owner #698 and #771; not deployed)

- The V in the Explore chat header is alive again and is as tall as Archie. Before, the V stood in a 32 px square and painted a body about 20 px high, Archie's picture was 26 px high, and the machine's 5 second rule stopped the V's only motion (a 2.5 percent breath, under half a pixel) five seconds after the page loaded. Now the V is in a 44 px square, its painted body is 28 px high, Archie's picture is exactly 28 px high at his own ratio (35 by 28, no letterbox), and while the pane is open, on screen and waiting for a question the V naps, wakes, waves and naps again (about 5 seconds a round) for as long as the page is open. It never shows thinking or pointing while idle, a question hands it straight back to the real state, and with reduced motion in the system settings it holds one still frame. The size and the idle loop are in `web/src/chat/paneMascot.ts`; the pins are `paneMascot.test.tsx` and `e2e/pane-mascot.spec.mjs` (computed boxes in a browser).
- The V holds a still frame while Explore starts Relate and for 4 seconds after Relate has started and read its rows, then starts its idle loop. A moving V made a frame every 16 ms for ever; with the CPU slowed 8 times (a cold visit on a slow phone) those frames took the main thread from Relate's first draw, the graph's 300 ms wait for Relate's plan ran out, and the run line stayed on "Picked on this page" instead of "Relate returned ..." (e2e `tab-runtime.spec.mjs` test 2 alone, red on this branch, green on main). Pinned in `paneMascot.test.tsx` (cold-start rule); the same in both AI modes.
- The chat avatar is the official 2D Archie (the brand kit's default pose, `archie-mascot.png`, unmodified), not the 3D laptop render, which stays on the home page only. Its source URL is now written in `web/brand-neo4j/NOTICE.md` as well as in `SOURCES.json`.

### Changed (PAGES-TRACE, owner #694 and #695; not deployed)

- About and How it works are product pages now, not plain text. Each opens with a hero and a drawing made of the graph's own marks. About shows the four counts as tiles, one drawn motif for each of the five patterns, the Relate file as a download card and the starter schema as cards. How it works shows the three places Relate runs as a chain you can press, then as a scroll story that lights the station in the middle of the screen, and the Trace steps beside a sketch of the Trace pane. How it works also shows four live numbers (companies, holdings, the size of the Relate file and the Relate version), read from the committed data at build time, not typed. The Copy buttons are 44 px high.
- Run it yourself shows its commands in a terminal block: a dark frame, a prompt sign, monospace, a tint for each part of a command, and one Copy button per command that says "Copied" (or "Copy failed"). The two engine checks from the repo guide (`relate --version` and `relate info`) are listed before the `make` commands. The open command on About and the two own-data commands use the same block.
- The Trace pane has the look of the Ask pane. Its header is the V, standing still (Archie stays once on Explore, in the Ask pane). An answer is now a small chain of the first result over one card per row: the controller, the worked-out range with its bar, and the other columns as named facts. Where Relate ran the query, a source line names it. While a run is out the answer shows a running bar. On a wide screen the pane scrolls under its header, so it shows up to twelve cards (five on a short screen) instead of only the rows that fit. The data, the queries and the words of each row did not change.
- How it works, step 03 "In your terminal" now draws a real terminal: a dark window with three dots, the `make verify` prompt line, its `OK`, then `make insights-check` and its `insights-check: PASS` line, as selectable text in both themes. The scroll story no longer fades it to a grey block (PAGES-VISIBLE round 2, owner #788; the Explore run-line caption over the graph is left to the graph lane).
### Fixed (FAVICON-BRAND, owner #783; not deployed)

- The tab icon is the approved VEIL brand favicon again: a dark rounded plate with the left half of the V in white and the right half in purple. The last icon had no plate and a black left half, which disappeared on a dark tab bar. `web/src/favicon.test.ts` now pins the plate and the two fill colours.

### Fixed (FIX-BATCH-C)

- A saved case link (`#/explore?mode=relate&case=...`, and a row of the saved list) opens the question form it was saved from again. Since the ownership report became the default Without AI view, such a link opened the report and the case was never read. Tests only: the managed-question app test and the save-case e2e now follow the report-first view.

### Changed (SAVE-NAME-1127, owner #692 and #693; not deployed)

- Save case now asks for a name. Pressing it opens a small field under the buttons, filled with a default (the company, the mode and the size, for example "Brindle Property Ltd, Ask, Focus"). Enter or the Save button keeps the case under that name, Escape or Cancel closes the field and saves nothing. The field and its buttons are 44 px targets and the list shows the names.
- A free-text Ask chat is now saved with its case, in the Saved cases list of this browser only, never in the address, which can be shared. Opening the case from the list brings the chat back and lights its newest answer. A worked example still comes back from its id in the address. Two saved chats on the same view are two rows. Save only adds the case (view, mode, example and its chat) to the Saved cases list and writes nothing to the address, so a refresh right after Save is clean: no chat, nothing lit. Opening a case from the list restores the view and its chat, and that is what puts a shareable link in the address. A worked example no longer writes its id into the address on Save.
- The line shown after Save now says "Case saved. Open it from Saved cases to bring it back." It used to say the address holds the case, which is no longer true.
- If this browser is too full to store the Saved cases list, Save no longer says "Case saved". It says to remove a saved case to make room and save again, and the new case stays in the list until the page is closed. The older saved cases are never dropped.
- Refreshing the page after opening a saved case brings back its view but not its chat. It used to bring back the first saved chat for that view, which could be the wrong one.
### Added (HOME-FIX, owner #696 and #697; not deployed)

- The site now has a tab icon: the V of the VEIL logo (`web/public/favicon.svg`), linked from both HTML entries, so `/favicon.ico` no longer 404s in the browser console. The brand notice, the README and the code comments now say the Relate lockup is drawn in three places (footer of every page, and on the Landing the strip under the hero and the credits tile); the check-bundle allowlist is unchanged.
- The home page shows the official Relate by Neo4j lockup, small, in a strip right under the hero (24 px tall, under the 56 px VEIL mark). The credits at the bottom keep the same lockup and name Neo4j in words only; there is no standalone Neo4j logo. The Your turn box was checked at 1440 light, 1440 dark and 390 light and matches the approved look (V and Archie, faint nodes, Talk to VEIL), now pinned by a test.

### Fixed (HOME-FIX-3, owner #710; not deployed)

- The Relate by Neo4j lockup now reads in dark mode. The official file draws itself in the text colour (`currentColor`), but an image tag cannot pass that colour on, so it stayed black and had been put on a white plate. The plate is gone: the unchanged file (same bytes, same checksum) is now the mask of a box painted in the theme's text colour, so it is dark on light pages and light on dark pages, at the strip under the hero, the credits tile and the footer of every page. A new test pins the checksum, the mask, the missing plate and the light text colour in dark mode.
- The Relate by Neo4j logo in the credits card shows again. After the mask change it had no size of its own and came out 0 by 0 in light and dark. It now takes its size from the same two numbers as the other lockups (319 by 41 px, shrinking on a narrow card). A Chromium check measures its box in both themes at 1440 and 390 px.

### Changed (HOW-PLAY-ON-SCROLL, owner #666; not deployed)

- The "How Relate answers" animation on the home page no longer starts with the page. On a desktop, part of the section is on screen at load and that used to be enough to start it. Now the five steps wait as silhouettes until the reader has scrolled and the section is in the middle of the screen, then it plays once. A phone still plays it when the section is reached. Replay, reduced motion and calm are unchanged.

### Fixed (HERO-PHYSICS, owner #668; not deployed)

- Landing hero: pulling a node, the others follow softly again. A node one link from the one you hold follows 45 percent of the pull, two links 20 percent, three links 8 percent (HERO-FINAL had cut it to 32 and 10 percent and two links). The held node's own leaves still go with it in full, and everything still comes home without a bounce. Only the Home hero changed: it has its own drag code, and Explore's graph drag (the d3 link strength of lane 18) is untouched.

### Changed (DOCS-OVERCLAIM)

- Wording only: the README, the store guide, the page text contract and two code comments no longer claim a Relate feature the code does not run (an MCP server, a named-query catalogue, a Python query guard, rank fusion, a one-pass count, a no-scan lookup, a read-only build store, a local serve door); the replacements say what the build and the tab do today.
- Wording only: the README no longer links four docs that do not exist (the agent, doors, keys and try-asking guides) and says what is planned instead; the tab store is described as the same companies, people and links with a few fields left out, not the same data; the Company page says its cards would show their own run; the `mcp` make target and the registry docstring say they are stubs.

### Added (INSIGHTS-V2-S0)

- Internal only, no page change yet: the first slice of the Insights rebuild. Sixteen fixed read-only Relate queries (status, years, control bands, address sharing, the company list, ownership loops, long person chains, offshore controllers, the jurisdictions of every non-UK controller, groups, dormant or micro holdings, controller gaps, nominee or busy officers, possible matches, and the two reads of one company's neighbourhood), each probed on the real engine in the tab and on the Relate CLI with equal rows. The Insights texts run only on a read-only store: the run layer and the worker both refuse a writable memory store.
- Internal only: the Insights run layer (one read at a time, its own time, a recorded fallback file made by `make insights-record`, and `make insights-check`, which compares the Relate CLI, the tab store and the recorded file read by read), the contract stubs the page lanes build against, and the words of the Insights page in `contracts/ui_text.json`.
- Internal only: the rule that starts Relate by itself after the first paint now covers the Insights route too, under the same limits as Explore (never with Save-Data, never under 4 GB of device memory). The Insights page does not use it yet; it mounts it in a later slice.

### Changed (EXPLORE-WHOLE-SET, D-61; not deployed)
- Explore now opens on the whole set: the 1k view (every node, when the set is smaller than 1,000), not one company's neighbourhood. A file with 45 nodes shows all 45. Focus is one click away in the size control, and the worked example, the Landing hand-over and a question still land on their company inside the bigger picture.
- The 1k button stays live on a small set while Focus shows only part of it, so the whole set is always one click back.
- The whole set now opens with the story already on it: the default company is ringed and its owners chain is lit, the same marks Focus shows, before any question is asked. They are drawn still and never move the picture. Asking a question, or picking another company, clears them as before. The picture names only the ringed company, because the names of the chain pile up in a knot at that size; the line under the picture says who it is controlled by and through how many links ("Ringed: <company>, controlled by <owner> through 7 links."). Focus, a clicked company and an answer keep every name they had. The ring and the lit chain add only their own nodes to the picture, so a top owner that holds many companies no longer makes the 1k picture bigger than 1k. Focus, opened with nothing asked, is fitted again once its layout settles, ring and chain drawn still.
- The opening picture no longer runs under the line that says what Relate returned. The picture now keeps clear of that line, as it already did of the size and zoom controls, so the line is readable on a laptop.
- On a phone the whole set now fills the width beside the tool column. It was a thin strip about a third as wide, pushed to the left: the islands were packed for a room with one name's width taken out of it, and the opening ring then pulled the picture sideways. The ring's name now takes no room from the picture, and nothing is moved when the ring is marked.

### Changed (CREDIT-ONCE, owner #667; not deployed)
- The footer credit is now the Relate logo alone, linked to relatedb.ai and named "Relate by Neo4j" for screen readers. The words "powered by Relate by Neo4j" are gone from every screen, and so is the second copy of the credit beside them: the hairline and credit text next to the VEIL logo in the Landing hero, and the "powered by" badge in the head of the Cypher card. Each page now shows one Relate credit in its footer, plus the credits tile on the Landing, which keeps its content. The Relate logo is drawn in two places only: the footer of every page and the Landing credits tile.
- The footer is tidier: the source line, then "About the data" and "Download the Relate database (.rl)" on one line with the Relate logo at the end of it, then the trademark line last in small muted text. It stays compact on Explore and wraps cleanly on a phone. With the brand switch off there is no logo, so the footer link is the plain words "Relate by Neo4j".
- The page title and the home link keep their accessible name "VEIL, powered by Relate"; no screen draws those words.

### Changed (FIX-HEADER-CREDIT, D-62, owner #658; not deployed)
- The site header no longer says "powered by Relate" or shows the small Relate logo; it holds the VEIL logo, the menu and the switches only. The credit stays in the footer, on the Landing and on the Built on Relate page (the Cypher card badge that this entry first kept was removed again by CREDIT-ONCE above). The Relate logo is drawn in two places only: the footer of every page and the credits tile on the Landing. The brand notice (web/brand-neo4j/NOTICE.md, the one tracked copy that every build and the public tree ship byte for byte) now says the same, and the comments and test names that still put the credit in the header are fixed.

### Changed (BRAND-ARCHIE-POSES, owner #651; not deployed)
- The chat avatar now shows a different official pose of Archie: the default one from the Relate brand kit, seen from the front and smiling, unmodified. The Landing pair figure keeps Archie typing on the laptop. Each spot has its own pose and no pose is drawn twice.
- The AI pane's empty and loading states and the Explore error state show no Archie. The official sources hold no other face-bearing pose: the kit's other two files are the faceless arch (the logo shape) and the same smile with a sparkle, and a smiling Archie does not belong on an error.
- The brand folder, its notice, the licence line and the gates now cover five shipped files: the logo, two Archie poses, the Apache-2.0 text and the notice. A build or public tree that holds one official file without the others now fails the gates, and so does any other Archie file, such as the kit's arch or sparkle version.
- Review fixes, tests and gates only: both gates now also fail an image named like Archie anywhere in a build or public tree (for example the kit's arch or sparkle version under a hashed file name), not only inside brand-neo4j/; art inlined as a data URI is still seen only by its bytes. The AI pane test now has the loading row on screen when it checks that no Archie is drawn there. The mascot's source URL in SOURCES.json is pinned to its commit.

### Added (BRAND-RELATE-ARCHIE, D-59, owner #631; not deployed)
- The header now says "powered by" with the small official Relate logo beside the VEIL mark, in every build. The logo is 10 px high, never bigger than the VEIL mark.
- The Cypher card now carries a small badge in its head, beside the copy button: the words "powered by" in muted small text, then the small official Relate logo, the same piece as the header credit, never "VEIL on". The card still says "Cypher".
- Archie, the Relate mascot, shows beside the V in the chat panel in every build, unmodified. The footer credit is words, with the line that Neo4j does not endorse VEIL.

### Changed (BRAND-RELATE-ARCHIE, D-59, owner #631; not deployed)
- The deployable build (make web-public) now ships the Relate logo and Archie, unmodified, with the Apache-2.0 text and the notice (NOTICE.md) beside them: four files in brand-neo4j/, byte for byte. Before, every brand file was kept out of it. The public tree (make public-tree) keeps the same four files, so the LICENSE line is true there too.
- The bundle gate lets those four files through by name and bytes and fails a build that has the logo or Archie without the Apache text or the notice. The publish gate lets the two official files through, and since the D-59 follow-up the Apache-2.0 text and the notice with them, each unchanged. Both still fail the Neo4j logo, any other file from the brand folder, any copy of a brand file elsewhere, and any symlink.
- The brand switch is one constant, on. The VEIL_BRAND shell setting, the separate "-brand" build folders and the build:site skip flag are gone. The public tree strips only SOURCES.json of the brand folder and the Neo4j logo.
- The LICENSE line for the brand folder says the Relate by Neo4j lockup and Archie are trademarks or works of Neo4j, Inc., used unmodified with the hackathon organiser's permission, beside the Apache-2.0 text of github.com/relatedb/relate-web (a copyright licence only, no trademark right) and this project's NOTICE.md about them.
- A git clone of the public repo passes its own tests. The check that the private repo keeps SOURCES.json and the Neo4j logo no longer reads a .git folder as "this is the private repo": it fails when exactly one of the two is missing, or when both are and git tracks them. The public tree still holds exactly the four brand files.
- The standalone Neo4j logo is shown nowhere: the Landing credits name Neo4j in words only. The README, the notices and the docs say the new rule.
- Fewer Relate logos, subtle (owner: "subtle, not overdone"). The Relate logo now shows in three places only: the header credit, the badge on the Cypher card and the one credits tile on the Landing. The Landing hero keeps the VEIL logo and a hairline, with the credit in words beside it. The "How Relate answers" heading, step 3 of that diagram (the word Relate) and the footer say Relate in words, with no logo. Archie stays in the chat panel and in the Landing's pair figure. A test counts the Relate logos on every page, and another counts the places in the code that draw it.

### Changed (AI-NODE-STYLE, the AI pane nodes; not deployed)
- The nodes in the AI answer cards now look like the graph's: a person is a solid disc, a company a thin ring, a holding a ring with a dot, each in the graph's colour for its kind, and node names are weight 500 like the graph's labels. The mini graph, the chain card and the table all draw them from the same marks as the graph key.
- The faint decorative dots that showed on the page beside and behind the chat panel (in the side gutters of Explore) are gone. Decorative nodes now appear only inside the panels.
- The AI chat panel has its own faint decorative nodes again, as in the older versions: thin, pale and still, at the top and bottom of the panel under the messages, with no labels and none of the graph's kind colours.
- The decorative nodes in the Home "Your turn" box are now as faint as the ones in the AI chat panel: the same thin pale links, the same half weight, the same spread. The look has one source now, so the two cannot drift apart. In Explore the Without AI panel's field is also at half weight on a wide screen, as it already was on a phone.

### Fixed (FIX-INT-AIB, answer checks; not deployed)
- The answer binder checks unfamiliar capitalised names at the start of a sentence.
- The answer checks ignore LIMIT and SKIP inside quoted text. A figure can stand when another result without those clauses returns it as a number.
- The answer checks now read the figure shown in a stat card as well as its label.
- A question outside the data now gets one fixed line from the page: it only helps with questions about the fictional UK company data, with two questions to try. The AI's own words are never shown there.
- An AI answer card that was built before anything was read is refused with the page's own notice.
- A figure the AI took from its own query with LIMIT or SKIP is held back even when the query returned it as text or inside a list.
- The short labels the AI writes on a figure are checked like the rest of its answer.
- Internal only. Test and dead-code clean-up after the answer-check fixes.

### Changed (AI-BRAIN B7 part 2, answer checks; not deployed)
- Before an AI answer is shown, the page checks its words against the rows it read. An answer that fails a check is replaced by the page's own view of those rows, with one quiet line: "The written summary was held back because it could not be checked against the rows." With no rows to show, the page's own notice appears instead.
- A number that comes only from the AI's own query with LIMIT or SKIP no longer counts as proof: such an answer is replaced the same way.

### Changed (AI-BRAIN B7 part 1, the brain prompt; not deployed)
- The AI's instructions now teach every tool it has: one name lookup for companies, people and entities, the owner and company views, recalling the previous question first on a vague follow-up, its own read-only query when no fixed tool fits, and finishing with a view. It refuses only a question that is off-topic or unsafe, and then says what it can help with and offers two questions.
- A refusal is never shown twice in a row: the second one in a row shows the page's own notice instead.
- The door's budget tests and the most one question can cost are measured again for the longer instructions and the eighteen tools (internal).

### Changed (AI-BRAIN integration, owner tools meet the composed view; internal only, not wired live yet)

- The owner and company blocks of a composed view now group the real owner_view and company_view rows by how each node stands to the one asked about, keep the share and the shared-company count beside each name, and leave out a part that has "None in this data.". Both tools now have a lead sentence that names the node asked about. A new test runs both tools on 8 kinds of node, on the page and in the tab.

### Changed (AI-BRAIN B3a, the owner tools; internal only, not wired live yet)

- The AI's tool list gains `owner_view` (what an owner holds, its offices, its holders, and who shares its companies), `company_view` (holders, sister companies and officers, "None in this data." for an empty part) and `recall_previous` (the earlier question and its rows). `suggest_companies` takes an intent, and `find_company` is dropped: `find_anyone` is the one name lookup. `group_of` now says it saw companies linked through other companies only. Both views run on Relate in the tab like the other whole-graph tools. The page keeps the last answered question so `recall_previous` can read it.

### Added (AI-BRAIN B5, composed answers that work for any company)

- An answer in Ask is now a designed view for every company, not a plain table: a lead sentence with the finding first, a ranked list with bars (or the chain, or a small table), one quiet line saying who ran it and how long it took, and the Cypher block as before. The page builds it from the rows alone, so it does not depend on the model: when the model gives no usable view, or none in time, the page draws the same view itself. Trace mode keeps its own table.
- The model's last tool is now `present(spec)`: one JSON view spec that the page checks and binds to the rows. The model cannot type a name or a figure: names come from the page graph, numbers from the rows, a cut list says "Showing the top N of M" in the page's own words, and text with a digit, a number word, a percent, markup, an unknown name or a "knows" word is refused with the reason and one more try. Raw HTML has no place in a spec. `contracts/agent/views.json` holds the page's saved view per tool.
- The any-company test now also runs the composed path (rows, default view, bound view, renderer) over the same 1,000+ demo companies on the page and tab engines.
- Test rows updated with the change: `contract.test.ts` lists `present` as the sixteenth tool, and three Ask rows (`hostedChat.test.tsx`, `hostedHandover.test.tsx`) now pin the composed view in place of the answer card and table.

### Changed (AI-BRAIN B4 part 2, the Cypher gate wired into the tab; internal only, not wired live yet)

- The tab runtime's free lane runs: `free()` gates the text on the page, posts one `free` message holding the gate's own print, uses the 5 second free watchdog, and refuses on an in-memory store without posting anything. The engine's own "write on a read-only store" error now has its own refusal code, `write_on_read_only`. Nothing in the page calls it yet.
- The tab engine has `cypher()`: it gates the model's text, runs the print on Relate in the tab, and answers with a rows table and a query card marked as written by the agent. A refused, timed-out or in-memory query is one notice with no time. Every node, relationship or path in the rows is cut down to its ids before anything reads it.
- The model's tool list gains `read_cypher(query)`: three calls per question, and written queries are off for the rest of the question after two refusals. A read cut at 200 rows says so in words to the model and on the page. `check-bundle` now fails any `.free(` call in the page code outside `relate/tabEngine.ts`.
- Test rows that pinned the old tool list were updated by ruling: the exact tool names now include `read_cypher`, the parity test names it as the one tool with no page answer, and a planted extra tool still fails it.
### Fixed (AI-BRAIN B4 part 1c, the gate review fixes; internal only, not wired live yet)

- Internal only: the Cypher gate now refuses a variable in parentheses, like `WHERE (c)--(h)`, with `gate_parse`. Relate read that print as a link with no type, so it slipped past the rule that every link names CONTROLS or OFFICER_OF. A list typed into a WITH or RETURN item now counts as a literal, a WITH item that is not a variable needs AS, `count()` with no argument is refused, a scope list with holes is refused, and the worker runs free text only on a store mode it knows to be read-only. New pin tests cover the forced LIMIT, the memory store refusal, both doors, the per-label properties and the 1 MiB cap.

### Changed (AI-BRAIN B4 part 1b, the anchor label rule; internal only, not wired live yet)

- Internal only: the Cypher gate now refuses a pattern that starts at a node with no label, like `MATCH (n) RETURN n.id AS id`, with `gate_label` and words that name the node. Such a scan would read every label, the Meta node included. The first node of each pattern needs Company, Person or Entity, or a variable matched before. A node reached through CONTROLS or OFFICER_OF may still go without a label: a new test on the demo pack shows every end of those links is a Company, Person or Entity. The old accept vector that started a path at `(h)` is now refused, and it comes back as an accept vector that starts at `(c:Company)`.

### Added (AI-BRAIN B4 part 1, the Cypher gate; internal only, not wired live yet)

- Internal only: a gate for queries the AI writes itself. `web/src/core/relate/cypherGate.ts` reads a query with its own small parser for a read-only part of Cypher and refuses anything else, each refusal with its own code and a sentence that says what to change (for example "CREATE is not allowed; queries only read"). What runs is the gate's own print of the query, with the final LIMIT forced to at most 201 so 200 rows are kept. Golden vectors in `contracts/golden/cypher_gate_vectors.json` (28 accepted, 88 refused, 9 parameter cases). The Relate worker's free lane now runs only on a read-only store and only a text that is the gate's own print: it gates the text again, refuses any other text, and keeps 200 rows and 1 MiB. A memory store still refuses every free text. Nothing calls it from the page yet.

### Fixed (14b step 0)

- Trace mode: an Owners answer is never a blank frame. About one company in five (25 of 120 asked on the playground at 1440 x 900) showed "N results, all lit on the graph." with no table, because the row fit could go down to 0 rows and then dropped the table. The panel now always keeps at least the first row. A new test, `web/src/genui/anyCompany.test.tsx`, runs 1,000+ demo companies (no owners, loops, the 120-company agent, protected persons, the deepest chain, outside holders, a seeded sample across every country) through the real tab engine and the real GenUI render.

### Changed (LANE 18 drag feel)

- Dragging a node now pulls its neighbours along: in the 1k view a hub's neighbours come about half the way with the pointer (about a quarter before). A click or drag no longer jolts the whole graph at grab or release.
### Changed (DOCS-529)

- The README follows the organisers' template: Use case, How it uses Relate, Setup and run, Where the data lives. It adds the table "Before and during the contest".
- New docs/DISCLOSURE.md (what the entry takes from the earlier project and what was built in the contest) and docs/AI-USE.md (Relate capabilities, third-party tools and AI tools). The README Docs list drops four links to files that never existed.
- The origin text now also says the Ask door Worker is built but not deployed, and drops the link to a missing TRY-ASKING page. AI-USE and the README Keys section now say the public site's Ask door is planned live from 9 to 17 Dec 2026 on the author's capped key, with recorded answers only outside that window (owner decision #538).
- The root LICENSE gains an exception line: the two VEIL lockups in `web/public/brand/` are not MIT, all rights reserved. The README Licence section, docs/DISCLOSURE.md and web/THIRD-PARTY.md say so too.
### Added (PAGES-15 S2, the About and How it works pages; not deployed)

- About page at `#/about`. It states that the data is invented and shows the company, people, entity and holding totals, the five patterns the data mirrors, and a download block for `relate-demo.rl` with its size, its SHA-256 and the read-only Relate CLI command that opens it without changing it. The totals, size and hash are read from the committed files at build time, so no figure is typed into the copy. The page never starts Relate.
- About shows the Insights link, the own-data instructions and the how-it-was-built note only when the files and `make` targets they describe exist in the build. A Bring your own data section with the schema tables and starter downloads appears once the starter files exist.
- How it works page at `#/how-it-works`. It says where Relate runs (the build machine, your tab and your terminal), lists the `make` commands you can run yourself, and walks one answer through Trace, ending with running its Cypher in the Relate CLI with the parameters shown on the card. A command is listed only when its `make` target exists. The page never starts Relate and claims no cost figure.
- The header lists Home, Explore, Insights, How it works and About.
- A build step reads the demo file, its manifest, the Relate version, the `make` targets and the disclosure documents once, and gives them to both pages.

### Removed (PAGES-15 S2)

- Removed the Built on Relate placeholder page and its `#/relate` route. How it works replaces it.
### Added (fictional ownership report)

- Explore’s Without AI mode opens a subject report with fictional examples, per-section Cypher evidence and graph highlighting.
- Trace opens the ownership report first. The question form sits behind “Open question form”, and `?view=questions` in the address opens it directly.
- Company pages open the same report directly. The new Ostrevan companies show how a holding can sit inside an overseas ownership chain.
- Download the fictional world as a redacted Relate store, CSV and JSONL archive with checksums.
- The footer on every page links to that archive and shows its size.
- In Trace, the ownership report starts with the graph and the panel at equal halves, and the panel keeps the same drag handle as Ask, so it can be resized.
- Verification reads the analytics query count from its contract and checks that company holder totals and offshore paths count only Company destinations.
- Owners outside the UK on a company report now also name an overseas entity that another entity holds, as the shown Relate query does. Ostrevan Holdings Ltd lists both Ostrevan Participations S.a r.l. and Velnor Trust Company Ltd.

### Security (JOB5, batch C5; not deployed)

- Site-funded questions require a fresh human verification token on the first turn. Failed verification allows a retry without using model budget or daily quota. Signed follow-up turns continue without another challenge.
- The hosted Worker checks tool arguments and filters model responses before signing them. Trace and the offline worked examples remain available.
- The Worker's tool check follows the 18 tools of the chat contract, and its response filter passes every query the page's written-query gate accepts and every fixed view string unchanged (a test holds both). The key marker now needs a word boundary, so a word that only ends in the key prefix is not withheld.
- The Worker's response filter now scans a long unbroken reply once; two of its patterns were quadratic and a several-MB reply hung the local door test.
- DEPLOY-WORKER now shows the exact hosted build line with `VITE_TURNSTILE_SITE_KEY`; the Makefile does not set it.

### Changed (README-RULES)

- Documented the no-Docker setup and optional AI keys, and preserved the original Relate logo and mascot artwork in both themes.

### Added

- Explore has a Save case button beside the chat toggle. It keeps the view (the Trace question, company, layers and answer, the graph size and the pinned company) as a short address you can bookmark or share, and as a row in a Saved cases list in this browser. Opening the address or a row brings the same view back; a case that is unreadable or no longer matches the data opens Explore as usual with a short notice.
- Explore shows a small row of counts by kind (companies, people, entities) over the graph. Relate counts them in your tab from the demo data. The row stays empty until Relate is ready.
- `make verify` runs offline checks and prints the worked ownership example's Cypher, paths and query time from the downloadable Relate store.
- The tab now knows each person's nationality and country of residence, so a page can read them live in your tab. The 45 protected persons have neither.

### Changed (RELATE-RUNS-ALL)

- Explore uses the tab's projected graph for Focus and answer expansion. The live ownership example can show a zero-row query.
- Ready-tab ownership explanations read control bands from Relate. Company and person searches use Relate's node projection for names that need accent folding or exceed the fixed query's length limit.
- In a ready tab, the Ask AI's ten whole-graph tools run as fixed Relate queries, and each answer reports its own query time. Otherwise the page answers them.
- The local engine runs all eight whole-graph tools through fixed Relate reads and reports each answer's own query time. Local ownership explanations also read direct control links and their bands from Relate.
- A hosted question asked during a cold store build waits while the worker reports progress. A stalled startup still returns the existing retry notice.
- Explore waits for Relate to read the nodes and links before drawing the first graph on a supported tab.
- Ask waits for a progressing Relate startup before running the Brindle Property ownership example. The fallback is labelled as a Relate CLI recording and carries no AI provider or prompt metadata.
- The downloadable `relate-demo.rl` file supplies the Python and CLI demo, the browser store, and the generated graph data.
- Reciprocal and parallel graph links use separate paths. Explore gives closely spaced answer links room for both labels.
- Live Ask refuses unverified replies unless a tool completed a Relate query. Standalone greetings still get a chat reply without a query.
- The local Ask protocol runner records `relate_required` for unverified data questions.
- The lock gate runs the offline verifier and requires parity with both the native Relate store and the in-tab engine, along with an empty page-only inventory. The fresh-clone checks check the live and recorded worked-example labels in their respective modes.
- Built on Relate copy limits its execution claim to the snapshot queries.

### Removed

- Removed “Why it is easy to run” from Home. How Relate answers now leads directly into the credits and open-source stack.
- Removed the utility band beneath Explore's header. Ask, Trace and the fictional data label now sit inside the graph, and the chat panel has no decorative-node backdrop.

### Changed (EXPLORE-SPACE)

- Updated the 1k drag browser check to verify a node follows the pointer without panning the camera.
- Gave Explore one continuous surface, with a hairline between the graph and chat on desktop. The graph uses the space between the header and footer on phones.
- Explore keeps the desktop divider's width bounds in sync with window size and divider interactions, avoiding repeated layout reads during Relate startup.
- Reworked the graph key into two aligned groups for node kinds and relationship and answer marks.
- Restored the subtle decorative links in the Home hero and Explore while preserving the 3:1 contrast floor for meaningful graph links.

### Changed (Explore graph and accessibility)

- A Graph key explains node kinds, ownership and officer links, and the marks on an active answer. The Key and link cards use solid surfaces and dock clear of the graph on phones. The phone zoom and graph size controls have 44 px touch targets.
- Clicking a link opens its details, including the endpoint names, the relationship, any share band, and recorded officer roles and appointment dates. Escape dismisses the Key or link details and keeps the graph answer visible.
- Resting and dimmed graph links meet a 3:1 contrast floor. Hovered links use a wider, higher-contrast stroke. Answer nodes keep their own colours and get a thin ring. The light theme's strong accent is a deeper purple.
- A row pick keeps the camera on the node as the pointer moves from the answer to the graph. A dragged node settles near the drop point and nearby nodes settle around it.
- The graph includes direct links and endpoints around highlighted results. The run line counts added direct neighbours separately from other nodes named in the results.
- Removed the header contrast toggle. Contrast follows the operating system's more-contrast and forced-colours settings.
- The run line uses singular grammar for one added neighbour, and officer role labels preserve LLP capitalization.

### Added (AI-BRAIN B1 RELATE-RUNS-ALL, every whole-graph question the AI asks runs as Cypher in Relate in your browser tab; not deployed)
- The AI's eight whole-graph tools (dataset_stats, top_owners, top_officers, loops_anywhere, held_outside_uk, suggest_companies, find_anyone, neighbours_of) now run on Relate in your browser tab once it is ready on the page's own snapshot. Relate picks the rows with fixed texts; the page shapes them with the same code the page walkers use, so an answer is the same whoever ran it. A test on the real Relate engine with the demo data holds the two equal, every row, for each tool at its default and its largest setting (neighbours_of over all 9,600 nodes with VEIL_FULL_EQ=1).
- Who ran it is said only when it is true. A result says "Relate ran it in your browser tab" with a time only when that very call ran Relate queries, and the time is only those queries' own engine time (nothing is kept between calls). A refused setting, a node the graph does not hold, and a name too long for the door are answered by the page with page words and no time. When Relate is not ready (still starting after 10 seconds, failed, or a store that is not the page's snapshot) the page walker answers with page words and the header is told once. A Relate error is the failure notice with no time, never a page answer. When every name folds plainly (case, accents, spaces) find_anyone uses Relate's text; on a dataset with accented names the page's matcher answers, because Relate's lower-casing keeps accents.
- Ten new fixed texts in the fixed-text door (46 fixed texts in all, was 36), each with typed parameters and refused when wrong: entity_countries, top_holders, holder_total, officer_counts, officer_total, board_right, deepest_chain (written from the company end: 150 ms; written from the far end it took 42.6 s), find_anyone (names, Person display names and company numbers; takes q, 1 to 120 characters), nbr_typed_out and nbr_typed_in (take ids, up to 300). The two texts that were only shown until now (entity_countries, top_holders) are fixed texts, and the PENDING list is empty and pinned by a test: every text an answer shows is a fixed text.
- Did-you-mean, the Ltd and Limited forgiveness and the ranking of find_anyone stay in the page's normaliser (agent/find.ts), not in a Relate text: Relate gives the candidates, the page ranks them (tested against the page, with a typo, on the real engine).
- Changed behaviour on both engines: find_anyone no longer offers the 35 demo entities whose register entry has no published name (the page shows them as "Name not published"). The store holds no name for them, so Relate cannot match one by name, and a placeholder is not a name; the page matcher now skips them as it skips protected persons. A search for "a" counts 7,138 names instead of 7,173.
- A search for the placeholder itself ("Name not published", in any case or spacing) gets one plain answer on both engines: "That is the placeholder shown for an entity with no published name, not a name. A name search cannot find those entities." It lists no hits, offers no did-you-mean names and asks Relate nothing.
- Fixed (B1 review): the Cypher cards of loops_anywhere and held_outside_uk showed `path_cap` 200 and 20000, the page walker's caps. Relate runs both with 200000, so each card now shows 200000, taken from the one declared query (card, copy text and run agree). No other shown word changes. Tests now also check that Relate's find_anyone rows equal the page's match set, and that the answer follows Relate's rows.
### Fixed (AI-BRAIN B2 FIX-1, the hosted AI waits for Relate in the tab and never claims what did not run; not deployed)
- If Relate in the tab is still loading when the ten-second wait ends, the AI now says "Relate is still loading in this tab. Ask again in a few seconds." It no longer says "The AI is switched off right now", and the AI stays on for the next question. No question is sent to the AI in that case.
- An answer that no Relate query ran for (a reply with no tool call, or one where every call failed) no longer says "Claude picked the queries. Relate ran them in your browser tab." It shows no measure line and no time.
### Added (S0 FIX-3)
- Added the fictional data label across the pages and changed the footer link to the shipped download README. Restored the FCDO country list's Open Government Licence v3.0 attribution.
- Updated the landing sub-line to say “a data set of companies” (owner #467).

### Removed (S0)
- Replaced source-attribution copy with the invented-data label; removed the obsolete data client, real-data command paths, and retired dataset fixtures.
- Kept the public snapshot verifier and moved register-style vocabulary into `src/ubograph/vocab/`.


### Added (R3b GRAPH-LINE, the graph says what picked the nodes on screen, and Relate in the tab picks them once it is ready; not deployed)
- Explore, every graph view: a line just above the size control (on a phone, between the legend and the size bar) says what picked the nodes on screen. Once Relate is ready in your browser tab it picks them, and the page lays them out and draws them as before (the same nodes, as the R3a equality test proves).
- Focus with Relate reads "Relate found these 11 nodes in your browser tab in 31 ms (8 queries)." 1k with Relate reads "Relate returned these 1,000 nodes and their links in your browser tab, from the graph it read earlier. This view's queries took 24 ms. The islands are grouped on this page." When that view's own queries read the whole graph, it reads "... in your browser tab in N ms." instead, with no "read earlier".
- The time is only that of the Relate queries that ran for the picture on screen, in this call. A time under 1 ms reads "<1 ms". A 1k, 10k or All view drawn from the earlier read shows "This view's queries took N ms" only when at least one Relate query ran for it; with none it shows no time: "Drawn from the graph Relate read earlier in this tab." (Orbit ruling 2.)
- When the page adds nodes to Relate's pick, the line names both counts. It describes the added graph results and their direct neighbours separately (Orbit ruling 3 and #418).
- A picture the page drew (Relate slower than 300 ms, not ready, failed, taken away, or naming other nodes) reads "Picked on this page." with no time. While Relate is starting: "Picked on this page. Relate is starting in this tab."
- With Save-Data on or under 4 GB of memory, Relate does not start by itself. The line then shows a "Start Relate in this tab" button, and only a press of it starts Relate. The graph never starts Relate on its own.
- Once Relate is ready, the graph reads the whole node and link lists once in the background, after the check of the picture on screen, so the first 1k does not wait past 300 ms.
- A graph that has been closed no longer reports a Relate pick or a time.
- The run line stays inside the graph on a desktop window 901 to 1100 px wide with the chat open (also a laptop screen at 125 to 150% zoom). Before, it ran past the graph's edge and the last words ("it read earlier. This view's queries took ...") were cut. Its width now follows the graph, not the window. No word changed. A browser check at 1024 and 901 px, 1366 and 390 px reads every character of the line inside the graph.
- The controls row (size, list, count and legend) keeps the width it had before the run line, so on a 1280 x 800 laptop view "Show as list" and the shown count stay on one line again. The line stops 16 px short of the graph's edge by its own width cap instead. No word changed. A browser check at 1280 x 800 reads the row as 44 px tall.

### Added (R3a GRAPH-PLAN, the graph can take its node picks from Relate in the tab; nothing on screen changes yet; not deployed)
- Graph code only, no visible change in this slice: the Explore graph can now be handed Relate running in the browser tab, and then Relate picks which nodes each view shows while the page still lays them out and draws them. Focus asks Relate for one hop of links at a time (at most 8 small queries). 1k, 10k and All read every node and link from Relate once per visit, and the page groups them into islands. Nothing hands Relate to the graph yet; the next slice does that, together with the line that says who picked the nodes.
- When a new focus or size is asked, the graph waits at most 300 ms for Relate's pick, then draws the page's own pick instead. If Relate gets ready after the first picture and picks the same nodes, nothing is redrawn. If it ever picked different nodes, the page picture stays and a local count goes up. That count stays in the tab and is never sent anywhere.
- The page's own Focus walk and Relate's now run through one shared walk, so both break ties the same way. A test on the real Relate engine with the demo data checks that Relate's picks equal the page's, node for node and in order, for Focus and for the size steps.
- The time that goes with a Relate pick is only the time of the Relate queries that ran for that pick. When 1k, 10k or All reuse the node and link lists Relate already read on this visit, the pick says so and adds no time for them, instead of repeating the first read's time. The graph hands out a time only while the picture on screen is Relate's, and only that picture's own time; a pick that came too late, was for another view, or was dropped never passes its time on.
- If Relate ever names nodes the page does not have, the graph draws the page's own pick instead of a blank or partial picture, and counts it as a mismatch in the tab.
- A size or focus change made while an earlier one is still waiting for Relate no longer waits behind it: the newer one starts its own 300 ms wait at once.
### Added (AI-REACH S2, the AI gets eight more tools; the countries are grouped; not deployed)
- The Ask AI can now call eight tools that need no company: the size of the graph, who holds the most companies, ownership loops anywhere, companies held from outside the UK, a fixed mix of companies worth opening first, who is an officer of the most companies, a name search over companies, people and entities, and every link that touches one node (ownership or control links and officer links, each row saying in words how the other node is linked: holds, is an officer of, is held by, has as an officer; a control link such as significant influence is never called ownership, and the column reads "What is held"). Each has a bounded number (top owners and top officers 1 to 100, loops 1 to 20, held abroad 1 to 50, suggestions 1 to 10, name matches 1 to 10, links 1 to 50) and is refused outside it, never clamped. The page ran each of them; the answer card never says Relate ran them, on the local door too.
- Every answer the AI reads now says which links were read: "control links only" for the owner walks, loops, held-abroad, suggestions and top owners; "officer links only" for top officers; "control and officer links" for the size of the graph and the links of one node. Whole-graph results also carry their full count and one sentence that says what was counted (the size of the graph carries no total, so no row count reads as a count of the graph). This is so the AI cannot say nothing else is linked when it only read the ownership links, as it did for Lark Shaw Retail Ltd and Harlow Corporate Services Limited.
- The company search forgives case, Ltd or Limited, a full stop and a leading "the", and when a name still matches nothing it offers up to five near names (companies only for find_company). The name search over every kind of node never returns a protected person; they stay "Protected person" on every surface.
- Countries owners are registered in are now counted as countries, not spellings: the five spellings of the United States (United States, USA, U.S.A., Delaware, State of Delaware) and any US state are one country, each group keeps its spellings as registered, and the size-of-the-graph answer shows both the count (20 on the demo, grouped from 24 spellings as registered) and a table of each country with its spellings. Spellings that differ only in case are one country; any other spelling stays as written.
- The fresh-clone check learns the Lark Shaw / Harlow case: an answer that says nothing else is linked, or answers "every node related", must name an officer as an officer or say that officer links were not read.
- When a result is cut to fit what the AI reads, the result now says so in words with the real numbers ("Only 79 of the 100 rows this question returned are in this text; the rest were left out. Do not say this is all of them."), not only a true or false flag.
- A bare "Georgia" in the countries is the country and stays as written; only "State of Georgia" is counted under the United States. (The demo has neither, so its 20 countries do not change.)
- The door test for the daily budget is rescaled for the longer tool list (a 7,080 micro test day, 13 turns ok, the 14th low, the 15th out of budget, the 16th refused), and the most one question can cost is now 17,761 micro-USD (17,441 before); that figure is a worked-out worst-case estimate from the price table, not a measured spend. Nothing visible changes in the budget itself.
- Review folds from S1: a one-layer loop reads "1 layer", a suggestion's control reason ends with a full stop, a null count is refused, not defaulted.

### Added (AI-REACH S1, the engine for five whole-graph questions; not deployed, no visible change yet)
- The page engine can now answer five questions about the whole graph with no company named: how big the graph is (companies, people, entities, links, and the countries owners are registered in), who holds the most companies (ranked by companies held directly), the ownership loops anywhere (each loop once, shortest first), the companies held from outside the UK (the nearest owner for each), and a fixed mix of companies worth opening first (the longest chain of owners, an ownership loop, an owner abroad, and a right to appoint directors, one from each in turn, the same every run, each with the reason in words; it shows no Cypher card because no single fixed query stands for it). Each answer carries its full count and one fixed sentence that says what was counted, and its Cypher card (titled "Cypher") shows the fixed query it stands for; the card claims no run and no time. A number outside its bounds (top owners 1 to 100, loops 1 to 20, held outside the UK 1 to 50, suggestions 1 to 10) is refused, never cut down. Nothing calls them yet: the agent's tools, the prompt and the chips come in later slices (S2 to S5).
- On the tab engine these answers stay the page's own work (labelled so, never "Relate ran it"), until they run on Relate in the tab.
- `contracts/ui_text.json`: a column label "Companies held directly" and the whole-graph titles, scope sentences, fact labels, empty and refused notices (`agent.whole`).

### Changed (EXPLORE-1K-LABELS, names only zoomed in; three node kinds; the 1k hover; nothing under the controls; not deployed)
- Explore, both cards: a company or an overseas entity that holds shares in no other company now reads "company" on both the hover card and the pinned card (the pinned card read "Entity" and the hover card ", entity" before). A company or entity that does hold shares in another reads "holding" on both.
- Explore, every graph view (Focus and 1k, With AI and Without AI): no node has text at rest. Names come in only once you zoom in past a threshold (about five times closer than the default 1k view; one press of zoom in on a small Focus view), and then every node in view is named, on a side of its node with room: its full name where it fits, otherwise cut short with an ellipsis, never left out. Zoom back out and the names go. Hovering a node shows its one name at any zoom, and a highlighted answer keeps its names.
- Explore, every graph view: three kinds of node, each round and told apart by a shape inside the circle as well as by its colour. A person is a solid circle, a company an outline ring with an empty centre, and a holding a ring with a dot in the middle. A holding is a company (or overseas entity) that holds shares in at least one other company in the data, worked out from the ownership links, never from the name; in the demo world 4,000 people, 4,560 companies and 1,040 holdings. A small legend in the graph controls shows the three, and the hover card and the pinned card say the kind in words. The colours pass contrast in light and in dark and stay apart for colour-blind viewers (checked with a deuteranopia filter).
- Explore, 1k: hovering a node no longer greys out the picture. The hovered node grows, its own links take the accent colour and a wider line (in light and in dark), its neighbours keep full strength, and every other node and link keeps 90% of its strength and its own colour. Focus, and any view under 150 nodes, keep the strong dim.
- Explore: no name is drawn under the controls. On a desktop, zoomed in, the picture also fades out just above the controls at the bottom of the graph and is clear under them; on a phone no name sits under the count at the top of the graph.
- Explore, 1k on a phone: the islands are packed for the column the camera really fills (it keeps room for a label right of each node), so the 1k picture on a phone is about a quarter larger (390 x 844 and 360 x 740).

### Fixed (WOA-WORDING fix2, re-check RC-MUST-1, RC-SHOULD-1 and RC-SHOULD-2; not deployed)
- The Ask tab's notice for typed Cypher now follows Relate as it is now, not as it was when the notice was added. If Relate stops in your tab after the notice said "Trace shows the Cypher it runs.", the same notice now reads "Typed Cypher does not run here. Trace shows the fixed Cypher query for each question.", as Trace has turned to the page's own answers. It also reads so while Relate restarts.
- The wording check now skips only the model's whole prompt, as one unit (with real or escaped line breaks), and at most one copy of it in a build. One line of the prompt on its own is checked like any other text: with words before or after it, alone, in index.html, or a part of it, it fails. A build holding the prompt twice fails. The hosted build holds the prompt only to work out its version; the door Worker sends its own copy to the model. A short prompt line that names an old label ends the check with a FAIL line, not an error dump, and the check prints how many copies of the prompt it skipped.
- Tests only: the bar over a new question in Trace never takes the time of the answer still on screen, and while the page's graph is still loading under the page words, the Run button and the bar keep the page's words.

### Changed (WOA-WORDING reconcile with R2, Orbit; review MUST-1 and SHOULD-1; not deployed)
- The Cypher bar over Trace's query now follows the engine of the moment. After Relate ran the question in your tab it reads "Fixed query, run by Relate in your browser tab" (on the local app: "Fixed query, run by Relate on your machine"). Before a run, and on a Relate failure with no time, it stays "Fixed query for Relate". On the page's own answers it stays "Fixed query for Relate, not run on this page".
- While the Trace header already says "Relate is starting in this tab." and no engine is there yet (Health not answered), the Run button now says "Run in Relate" and the Cypher bar "Fixed query for Relate", as the header does (was "Show the answer" and "not run on this page"). The empty answer line no longer says "The graph is loading." over a graph that is loaded.
- Typed Cypher handed to the Ask tab now gets "Typed Cypher does not run here. Trace shows the Cypher it runs." while Relate is ready in your tab (or on the local app's Relate). Otherwise it keeps "Trace shows the fixed Cypher query for each question."
- The Built on Relate "Not built yet" card names the two tabs Trace and Ask and keeps the tab card's condition: "On Explore, Trace's answers already run on Relate in your tab once it has started. The graph and Ask's answers do not run on it there yet."
- `make web-public` and `make web-hosted` now run the wording check on web/dist-public too, and a test fails if the check is taken out of `make web-build`, `make web-public`, `make web-hosted` or `test:node`.
- The wording check skips the model's own prompt in a built file (contracts/agent/chat.json, bundled by the hosted build only to work out its version, never shown). Any other hit, a part of a prompt line included, still fails.

### Changed (WOA-WORDING fix1, Orbit calls 2 and 3; not deployed)
- The Trace tab's header no longer says its label twice: "Fixed queries" now sits over "Worked out on this page." (was "Fixed queries, worked out on this page.").
- The typed-Cypher notices (Ask tab and the live AI notice) now say "Trace shows the fixed Cypher query for each question." instead of "Trace shows the Cypher of every step.", which was not true yet. The wording check (`npm run check:wording`) now also fails on "every step" in the built site, `contracts/ui_text.json` or the README until WOA-STORY makes it true.

### Changed (WOA-WORDING, the two ways to explore are named Ask and Trace; not deployed)
- Explore's two tabs, the phone opener and the phone sheet title now read "Ask" and "Trace", the notices point to Trace, the query panel's header says "Fixed queries" (or "Relate only" with where Relate runs), and the README says the same; no visible text says "With AI", "Without AI", "no AI" or "AI off" any more, and a new check (`npm run check:wording` in `web/`, run by `make web-build`, with its tests in `make web-test`) fails if one comes back in the built site, `contracts/ui_text.json` or the README. Addresses (`?mode=relate`) and code ids do not change.

### Fixed (R2 W5b fix1, the guard and high reviews and Orbit's calls; not deployed)
- While the Without AI header already says "Relate is starting in this tab." and the door's Health has not answered (the hosted build, up to 3 s), no answer is shown under those words any more: a Run then waits, as any Run waits while Relate starts, and runs once Relate's engine is there. Before, the page answered it at once with no line saying who worked it out. The company field keeps the page's search meanwhile.
- A Relate run line whose engine time rounds to 0 now reads "Relate ran this in your browser tab in <1 ms", never "in 0 ms" (Orbit). The fresh-clone check accepts "<1 ms" and fails "in 0 ms".
- At 1440 x 900 an owners answer whose one row wraps (Alder Bridge Construction Ltd, Logistics, Retail) drew 0 rows under the run line, and on the page fallback under the two-line status. While either line shows, the spacing around them on a wide screen gives the room back, so each such answer keeps its row, as on main. No line is dropped. `e2e/owners-rows.spec.mjs` checks the first 8 companies the owners field offers on both engines.
- A Relate error during company search now gives the page's own search, not an empty list.
- "The query ran and found nothing" on a Relate answer's Cypher card now follows Relate's own rows, not what the page kept of them.
- The Built on Relate copy in `contracts/ui_text.json`, the "Not built yet" card: "Relate in your tab, or on your machine. When it ships, each card will say Live and show the time measured there." becomes "The graph and the AI in your tab. On Explore, the Without AI answers already run on Relate in your tab. The graph and the With AI answers do not run on it there yet." (Orbit). Not shown to visitors yet (`#/relate` is a placeholder).
- Tests: a store that gets ready on another snapshot while a Run waits; the Run label and an at-once page answer under the page words; a kept answer's Cypher card title after Relate fails; search while Relate starts; foundOf on small made-up graphs (loops order, owners past 20,000 chains).

### Changed (R2 W5b, the Without AI questions run on Relate in the tab; RELATE_TAB_WIRED is true; not deployed)
- On Explore, a Without AI question now runs as its own fixed Cypher on Relate in the browser tab, once Relate has started there on the snapshot the page draws. The answer says "Relate ran this in your browser tab in N ms", with the engine's own time. The rows Relate returns are shaped by the page exactly as before (the strongest chain per owner, the order, the cards), and a test on the real engine proves the answers equal the page's own on the demo world: by default on 200 companies (owners at every layer count, 1 to 8); with `VEIL_FULL_EQ=1` every template on all 5,000 companies, owners at layer counts 8 and 2 only, and path to each company's farthest group member and to the next company.
- The Without AI header says the Relate words from the first paint while Relate starts, with a status line ("Relate is starting in this tab." and the step it is on). A Run waits for Relate up to 10 s. If Relate fails, cannot start here (Save-Data, low memory, no Worker), takes longer than 10 s, or holds another snapshot, the header turns to the page words once, with the error line and "Until Relate is running in this tab, this page answers with its own code.", and the page answers. Answers already on screen keep their own line.
- A failed Relate run shows the failure notice with no time and no Relate words; it is never quietly re-answered by the page inside the same answer. Company search uses Relate's `find_company` with the page's own ranking, only on data whose names fold to plain lower case (checked for the demo world).
- The With AI field on a build without a live AI keeps "Pick a worked example below." after the flip (RV31 now keys off the live agent, not the tab flag). The With AI header never names Relate in the tab (the agent's tools move to the tab in R4).
- The Built on Relate copy in `contracts/ui_text.json` ("In your browser tab"): "No Relate engine runs in your tab yet." becomes "On Explore, Relate runs the fixed questions in your tab once it has started." The `#/relate` page still shows a placeholder, so no visitor sees this line yet.
- A Relate answer says its time once, in the line above the answer; the Cypher card no longer repeats "ran in Relate, N ms". The repeat cost the owners table its one row at 1440 x 900.
- `make fresh-clone-check` checks who ran each Without AI answer: Relate in the tab by default, the page with `VEIL_FRESH_CLONE_ENGINE=page` (the gate's own browser then has no Worker, the real fallback path). A site door with no tab runtime is now the page engine; the old branch that used the tab's name for the backend's tools is gone.

### Changed (AI-T2k, the fresh-clone check after the AI-T2j re-check, MUST-5 to MUST-8; not deployed)
- Fresh-clone check (re-check MUST-5): between a control phrase and the controller it names, and inside the phrase, only listed words may stand ("its parent", "sole", "effective"). So "controlled by someone other than X", "by the parent of X", "X has lost control of", "X has joint control of", "X shares control of" and "X, or rather someone else, controls" now fail. The bounds (3 words after a phrase, 4 in an appositive) are pinned by tests.
- Fresh-clone check (re-check MUST-6): when an answer names two names the engine allows on either side of a control phrase, only "the ultimate controller controls the holder" passes. "Marlow Holdings Ltd controls Cedarpoint Capital S.A." and "Brindle Mill Foods Ltd is controlled by Jane D., which Hollow Oak Group Ltd controls" now fail; the chain told top down still passes.
- Fresh-clone check (re-check MUST-7): a control sentence that opens with a negation ("Nor does X control", "Not even X controls", "Never", "No longer", "Nobody, not even X, controls") is a denial and fails when the company has an engine controller. "Nobody but X controls" and "Not only does X control" still pass.
- Fresh-clone check (re-check MUST-8): the 25 to 50 percent check now knows the engine's own band words, "25-50%" (also "25 to 50%", an en or em dash, "percent"). The engine's control sentence cut before "plus the right to appoint most directors" now fails, in the prose and in the strict check.
- Fresh-clone check (re-check SHOULD-A): every company form in the demo world and the hand fixture (Corp, N.V., S.L., S.r.l., S.p.A., SAS, AS, DAC, FZE, Trust, Fund, Foundation, Holdings, Partners, LIMITED, LTD and more) marks another company, so "It is controlled by X" after one of them no longer reads as the asked company.
- Fresh-clone check (re-check SHOULD-B, SHOULD-D): the chat answer's reading and judging moved into fresh-clone-check-lib (`readChatAnswer`, `judgeChatAnswer`) and are pinned by behaviour, so a false claim in any prose part fails. Each recording's answer title and measure line are pinned to the fixed strings and pass the strict check.

### Changed (AI-T2j, the fresh-clone check fails closed on control claims; one-link cards say the words once; not deployed)
- Fresh-clone check (review AI-T2hi MUST-1 to MUST-4): a recorded chat answer's own words (the answer lead, each claim, a notice, a refusal's first line) are judged against the engine's control, and the gate now fails closed. In a sentence with a control word every capitalised name must be exactly a company the question names, the engine's holder of a majority link into it, or the engine's ultimate controller at the top of that chain of majority links ("Thistle Labs LLP" or "Thistle Labs Holdings Ltd" never counts as Thistle Labs Ltd). The named controller must be tied to the company the sentence is about. A denial of the engine's controller ("is not / isn't controlled by", "does not control", "has no control") fails, and so do "Nobody has control" and "None of the owners controls" when the engine has a controller. A control phrase beside a 25 to 50 percent band needs the right to appoint in the same sentence again. The drawn cards and tables around the prose keep the strict check. An answer with no prose for the gate to read fails.
- Fresh-clone check (Orbit (b), (c)): an ultimate owner named as controller passes only when the engine marks it as the top of the same control chain; any other entity still fails. "It is controlled by X" passes when the answer is about exactly one company; an answer about more than one company must name it.
- Company page and chat cards (Orbit (a), review SHOULD-1): on a one-link card filed with the right to appoint directors the words appear once, in the Effective control block, not again beside the link. Longer cards keep the words beside each link.
- Cards (review SHOULD-2): a link filed with the right to appoint directors and no share band now reads "control through the right to appoint most directors (<range>)", beside the link and in the one-link block, and no longer claims shares. The demo world has no such link; the real register on the local door has many.

### Changed (AI-T2i, Orbit calls on AI-T2h; not deployed)
- Fresh-clone check (Orbit (1)): a recorded chat answer may now say the engine's control in its own words, for example "Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent of its shares plus the right to appoint most of its directors", as Haiku did in 4 of 5 live runs. `controlClaim` accepts a control phrase ("controlled by", "controls", "holds control", "under the control of", "controlling owner is", "is the controller") only when it names the engine's controller of a company named in the same sentence and in the question. It still fails a false "no control" or "no single" when the engine has a controller, any other entity named as controller, and any "majority control" wording, now with or without the engine's control at hand. The four live paraphrases are recorded pass cases; the five recorded answers that denied control still fail. The prompt is unchanged.
- Company page and chat cards (Orbit (2)): every link filed with the right to appoint directors now says "control through shares and the right to appoint most directors (<its bar's range>)" beside its own bar, so no bar is left without words of its own. This reaches the 100 longer cards whose chain is under half (54 of them draw a 50 to 100 bar on that link; 22 are filed "more than 25 up to 50 percent; right to appoint directors"). Words only: the link record the model reads is unchanged, and in the Without AI path answer, where the link bar is hidden, the words are hidden too. The "Effective control" block on the 390 one-link cards stays, and never says "majority control".

### Changed (AI-T2h, the With AI helper says who holds control as the engine works it out; every owner card labelled; not deployed)
- With AI (Orbit (a)): asked who controls Eddy Park Health Ltd, the helper said "no single controller" though Thistle Labs Ltd holds 25 to 50 percent of its shares plus the right to appoint most directors, which is control by the register's test. Now the engine works out one fixed sentence per company from the links into it, and `owners_of` hands it to the model as `control`: "Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors", or, only when no link in is a majority link, "No single person or company holds control on the register". The prompt tells the model to start with it.
- Fresh-clone check (Orbit (a)): a recorded chat answer that says no one controls a company its question names fails when that company has a majority link in (fresh-clone-check-lib `falseNoControl`). The existing check for "controls" beside a 25 to 50 percent band is unchanged.
- Without AI and the company page (Orbit (b) and (c)): a majority bar beside the right to appoint directors now says "control through shares and the right to appoint most directors (<range>)" instead of "majority control through board rights" or "majority control through shares and board rights", which beside 25 to 50 percent of shares read as a share majority. Every owner chain card on the company page is labelled the same way: 116 longer cards say it in their worked-out line, and 390 one-link cards filed with the right get a block of their own range that says it.
### Fixed (R1 W3 fix1, the fixed-text door and the bundle gate after both reviews; not deployed, no shown words change)
- The tab runtime checks its own copy of a caller's parameters, so a caller that changes its object or arrays after asking can no longer outgrow a checked cap (300 ids was 1,000 posted). A caller can no longer set a shipped query's depth (`max_depth` is refused `bad_params`, owners and path stay at depth 8), a declared constant (`limit`, `path_cap`) or an earlier step's value. The values a caller may set are checked: company ids by the template rule, the search text at 1 to 120 characters, two different path ends.
- The shipped-query parser and both Python contract tests now count the GQL `INSERT` form as a write (Relate 1.0.1 runs it). A test runs all 36 fixed texts on the demo store and asserts every write counter is 0, and the set of 36 is pinned (owners and path never at depth 0, 9 or 12).
- The bundle gate: Insights, Built on Relate and graph code may not start Relate through the start hook (`useRelateAutoStart`) or a `.start(` call either. `--require-wasm` now also needs the wasm reachable (a worker chunk names it and a client chunk names that worker), so an orphan wasm fails. `VEIL_BRAND=on npm run build:site` says in one line that its `dist-site-brand` output is not gated and exits 0, instead of failing or gating a stale `dist-site`.
- e2e `tab-runtime.spec.mjs` closes its own server when Chromium fails to launch (it used to hold the port and hang) and reads its port from `VEIL_E2E_PORT` (default 4987).

### Added (R1 W3, Relate runs in the tab on Explore, nothing reads it yet; not deployed, no shown words change)
- Explore starts Relate in the browser tab after its first paint: one module worker, one wasm, the demo tab pack on the first visit, then the store from the browser's private file system on later visits. It never starts on Landing, Insights or Built on Relate, never with Save-Data on, and never on a device that says it has under 4 GB of memory. The local app does not start it (its door runs Relate itself). Nothing on the page reads it yet: `RELATE_TAB_WIRED` stays false until W5b, so every answer, header and time is still the page's own.
- The tab runtime (`web/src/core/relate/{client,runtime,fixed,hooks}.ts`): one query in flight, user queries before background ones, at most 64 waiting, an 8 s watchdog from the moment a query is posted, a restart that requeues what waits, stale replies from a dead worker dropped, and more than 3 restarts in a minute switches it off (`unstable`). Only fixed texts can run: the text comes from the bundled templates, shipped queries and helpers, never from a caller; a foreign text is refused `not_fixed` and odd parameters `bad_params` before anything is posted, and every reply is checked against the wire contract.
- Four fixed helper queries for the graph and the search (`nbr_hop`, `all_links`, `all_nodes`, `find_company`), checked on the real engine against the demo pack.
- The bundle gate: `npm run build:site`, `build:public` and `build:hosted` now need exactly one wasm (`--require-wasm`), and graph code may not import the runtime starter. New e2e `web/e2e/tab-runtime.spec.mjs` (real Chromium): the Explore start, the cached second visit, timings, a late close that frees the store lock, and a pack from another origin refused.

### Fixed (STEP3 S5-GATE-FIX, a development build can no longer pass as the site you deploy; not deployed, the site does not change)
- `make web-hosted` and `make web-public` refuse a development build. `vite build --mode public` now stops before it writes anything unless it is a production build. Before, a `NODE_ENV=development` line in a `web/.env*` file got past `make web-hosted` (which unsets `NODE_ENV` in the shell only), and a shell `NODE_ENV` got past `make web-public`. Both builds passed their gates, and a development build ships the checkout's absolute source paths. Page tools stayed off in every case.
- The hosted gate (`check-bundle.mjs --hosted`) fails a development build too: the tool rule in the hosted chunk must show a production build (`DEV:!1`), and `DEV:!0` in any file fails. That is the check the old hand checks had and the first gate dropped.
- Docs: docs/DEPLOY-WORKER.md section 3 names the real last line of `make web-hosted` (`deploy-dist: PASS (0)`; it said `check-bundle: PASS`), says the public build is a production build only, and lists the `DEV:!1` check as gate item 6.
- Tests: the wrangler pin test now fails on any other version in the checklist and on any wrangler command not run as `npm exec --no --prefix ../../tools/deploy -- wrangler`, as the checklist already claimed. New tests pin that `make web-test` runs `make deploy-check`, that `make web-hosted` ends with the site-output check, and that `--hosted` fails when it cannot read the Worker marker.

### Added (WRANGLER-PIN-2, wrangler pinned in tools/deploy and the door Worker bundled by a dry run; not deployed, the site does not change)
- `wrangler` 4.158.0 (published 2026-11-05) is pinned exactly in `tools/deploy/` (its own `package.json` and lockfile, npm registry only), not in `web/`, so the web licence rule and `web/package-lock.json` are unchanged. A dry run (`deploy --dry-run`) from `web/worker/` bundles the door Worker offline (49 KiB, 14 KiB gzipped, no code change needed). docs/DEPLOY-WORKER.md now runs every wrangler command as `npm exec --no --prefix ../../tools/deploy -- wrangler ...` (the `--no` stops npm from fetching a newer wrangler if the install is missing), names the exact secret delete command, what a deploy does to vars (all vars are replaced unless `--keep-vars`) and secrets (never deleted), and that `secret put` reads a piped value. One line in it notes that wrangler's tree holds LGPL libvips packages used unmodified as a build tool.
- `make deploy-check` (run by `make web-test`): the tools/deploy tests, a licence check for its lockfile (`tools/deploy/check-licences.mjs`: the web rule plus exactly 16 named dev-only exceptions by name and licence, 14 `@img/sharp*` LGPL, `@speed-highlight/core` CC0, `tslib` 0BSD; anything new fails) and an assertion (`tools/deploy/check-dist.mjs`) that nothing from tools/deploy is in `web/dist-site` or `web/dist-public`. `make web-build`, `make web-public` and `make web-hosted` re-run the assertion on the folder they just built. `web/src/agent/wranglerPin.test.ts` pins the version, the checklist's commands and the dry run (it skips the dry run, and says why, on a checkout without `npm --prefix tools/deploy ci`). `tools/deploy/node_modules` is a third gitignored install, so `make publish-check`, the naming-rule scan and the git-guard test treat it as they do `web/node_modules`.

### Added (STEP3 S5-GATE, the hosted-build gate and the page tools lock; not deployed, the site does not change)
- `make web-hosted URL=<the door Worker's https URL>` builds the site with the AI door's URL into `web/dist-public` (brand assets off, `NODE_ENV` unset), then runs the bundle gate in its new hosted mode (`node scripts/check-bundle.mjs --dist dist-public --hosted`, or `npm run build:hosted` in `web/`). That mode fails unless the door's turn URL is in the hosted chunk (`assets/hosted-<hash>.js`) and in no other file, no file holds the Anthropic API host, `x-api-key` (both in any case) or door Worker code, the brand half finds nothing, and the tool rule shows compiled off in the hosted chunk. Before, no gate covered a hosted build, and the gate of `make web-public` failed one by design. A missing URL, or one that is not https, stops the target with its usage line.
- The AI may use the page's own query code only on the Vite dev server (`npm run dev`) with `VITE_AGENT_PAGE_TOOLS=1`. Every `vite build` now compiles that rule off, whatever `NODE_ENV` says, and refuses to start when `VITE_AGENT_PAGE_TOOLS` is set to any value, in the shell or in a `web/.env*` file. Before, a build made with `NODE_ENV=development VITE_AGENT_PAGE_TOOLS=1` could offer the AI over the page's own code.
- Docs: docs/DEPLOY-WORKER.md section 3 now runs `make web-hosted` and says what its hosted mode checks, instead of hand checks. The checklist now deploys the Worker closed first, builds and gates the site while the door is still closed, then sets the secrets (piped in, never shown on screen) and opens the door. It also says that health does not show the judging window, and that revoking the key stops spend but leaves health ok until the next question is refused. Wrangler is pinned by WRANGLER-PIN-2 (entry above). docs/AI-LOCAL-RUN.md: `make ai-mock` runs tests, the local door is open until 7 days from today with both days included, and the key file is readable only by you.
### Changed (AI-T2, the With AI helper names the whole chain; not deployed)
- Without AI (AI-T2g, Orbit call (5)): in the owners table, every share band filed with the right to appoint directors now reads in words ("50-75% of shares, plus the right to appoint most directors", "75% or more of shares, plus the right to appoint most directors"), beside ruling [3]'s 25-50 words, and a majority bar by shares on a chain with a board right says "majority control through shares and board rights". A bar under half never says majority. Tests only: the protected-person guard now reads link records, the direction sweep checks every link is present, and the fresh-clone check holds a recorded answer in the "No single person or company holds control on the register" wording that passes and the recorded AI-T2f Q1 answer that still fails. The prompt is unchanged (prompt_version aafc789cae2930f5): the prompt line of call (1) is held back for a design decision, because live it did not stop a false "no single controlling owner".
- With AI and Without AI (AI-T2f, Orbit rulings [1] and [3]): every link in a tool result now reaches the model as one explicit record, `{id, holder_id, holder_name, held_id, held_name, band, says}`, both ends taken from the graph's own src and dst, and `says` states it in one fixed form, "<holder_name> holds <band> of <held_name>" (was `[id, band, holder]`). The prompt tells the model to copy a `says` sentence and never to say X holds Y unless a single record says so. Two live slips are pinned as regressions: Yew Park Ventures Ltd holds Lark Retail Ltd (an AI-T2d answer had it backwards) and Amara H. holds Maple Green Packaging Ltd, not Thistle Labs Ltd (an AI-T2e answer skipped five companies). Live after the change: the group question for Alder Bridge Freight Ltd three times and the Eddy Park Health Ltd question three times, every holds-claim true. In the Without AI owners table, a one-link row filed "more than 25 up to 50 percent; right to appoint directors" now reads "25-50% of shares, plus the right to appoint most directors", and a bar that is a majority only through such a board right says "majority control through board rights (between 50 and 100 percent)" (Sch 1A para 18(3)(b)); both numbers stay. `prompt_version` is now aafc789cae2930f5 (d7e170cdbec77909 before); `tool_schema` is still 10faa047a764605d. The most one question can cost is now 17,400 micro-USD (was 17,384).
- With AI and Without AI (AI-T2d, review M1 and Orbit rulings S1 and S2): every link in a tool result now reaches the model as `[id, band, holder]`, where holder is the id of the node that holds it (the link's src in the graph). `group_of`, `path_between` and `cycles_of` walk links either way, so their node order is no ownership claim; the prompt now says to tell who holds whom from holder only, never from the order (an AI-T2 answer had said "Amber Marsh Packaging Ltd is held through Yew Park Ventures Ltd" when Amber Marsh holds Yew Park). `owners_of` keeps its chain from the owner down. The prompt also says a connected owner is never called controlling, even when the question asks who controls, and the fresh-clone check now fails an answer that calls an owner connected and also says "controlled by" or "ultimately controls". The Without AI owners table: the stake is words only, "Each link: 75 percent or more, or significant influence" (was "... at every link", with a bar of the weakest link under it); the bar moved to its own column, "Worked out through the chain", whose words are its own range, and the table is ranked by that range (its sort now names that column); a chain with a link filed with influence only shows "Influence, no share filed" and no bar. The worked-out range never reaches the model. `prompt_version` is now 124b461188fd15ec (f580d12c3999497b before); `tool_schema` is still 10faa047a764605d. The most one question can cost is now 17,356 micro-USD (was 17,307).
- With AI and Without AI (AI-T2e, Orbit rulings Q3 to Q5): the register's test now counts a link filed with the right to appoint directors as a majority link (Companies Act 2006 Sch 1A para 18(3)(b), "the right to appoint or remove a majority of the board of directors"), whatever its share band; the 15 demo chains AI-T2c had moved to "connected" through a "25 to 50 percent; right to appoint directors" link are beneficial owners again (demo person chains: 3,801 beneficial owner and 299 connected, was 3,786 and 314). A link filed as significant influence only is still not a majority link (para 18(3)(d) is dominant influence, not the PSC "significant influence"): the owner stays connected, with the new reason "a link is significant influence only". The reason lines now name the board right instead of "by the share bands". On the invented demo world the label reads "beneficial owner (by the register's test)"; "as filed" shows only on the real UK source (the page engine takes the source, demo by default). The prompt no longer says "filed" anywhere, no longer calls the demo world "public register data, shown as filed", gives the board-right rule, and says a group of companies stays in sentences, never a bulleted line. `prompt_version` is now d7e170cdbec77909 (124b461188fd15ec before); `tool_schema` is still 10faa047a764605d. The most one question can cost is now 17,384 micro-USD (was 17,356). Not legal advice.
- With AI: `owners_of` (and every other chain tool) now gives the model the whole chain the graph draws: every company, entity and person from the owner down to the company, in order, each by its page name, and the filed band of each link. Before, the model saw only the top owner and the layer count, so an answer could not name the middle companies the graph lit. Persons stay first name and last initial; no new personal field. A chain of more than one link no longer reads as a small bare stake (the owner preview said Amara H. held "between 0 and 14 percent" of a 7-link chain): the owners row, in the With AI tool result and the Without AI table alike, now says what every link holds from the filed bands ("more than 25 percent at every link"), and the prompt tells the model never to multiply the bands. Correction (AI-T2c, Orbit ruling): an earlier version of this change had the prompt say the owner "controls each link". That was wrong: a holding of 25 to 50 percent is significant, not control. The owner label now follows the register's test for an indirect holding (Companies Act 2006 Sch 1A para 18, with para 9), read by the share bands as filed: "beneficial owner (by the register's test, as filed)" only when every link above the last is more than 50 percent and the last link into the company is more than 25 percent; otherwise "connected", with one plain reason line. A right filed on a link (such as the right to appoint directors) never makes it a majority, because the bands cannot show board rights or dominant influence. One rule (`registerTest` in web/src/genui/psc.ts) labels the With AI tool row (a new `test` field), the Without AI owners table (a new "Register's test" column, for example "connected: a link in the chain is under half"; in the side panel the stake now wraps so five columns fit) and the chain card (the dossier and Explore; its kicker now reads "Beneficial owner (by the register's test, ...)" and a "connected" card shows a plain reason line). No link on the page says "controls" any more: the mini graph's link list and the list view without WebGL say "has significant control of", the term of the register. On the demo world 3,786 owner chains to a person pass and 314 are connected (before: 3,801 and 299; 15 chains through a 25 to 50 percent link with the right to appoint directors are now connected). The prompt never says "controls" for a 25 to 50 percent link, and the fresh-clone check fails an answer that does. The insights ranking ("Top beneficial owners") still uses our own rule and says so. The dossier chain card keeps the worked-out range for its bar, but its words lead with the every-link statement and say the range is worked out through all the links. The prompt and the `owners_of` description say so, so `prompt_version` (now f580d12c3999497b; 3c70d15ba3da0a84 before AI-T2c) and `tool_schema` (still 10faa047a764605d) moved: a tab built before this gets `stale_client` from a door built after it. The most one question can cost is now 17,307 micro-USD (was 17,207). Not legal advice.
### Changed (PROTECTED-PERSON, a test only: no part of a protected person's name on any surface; nothing user-visible changes, no data change, not deployed)
- A test over all 45 protected persons of the demo world now holds that each one reads "Protected person", with no first name, initial, nationality or residence, in the data files, the AI tool payload on the page engine (node triples, row cells and chain cards, with nothing attached to the placeholder), the page answers, find_company, the dossier, the Explore hover tooltip and pinned card as rendered, and the label the graph draws. The Relate tab and local engines are held at the data level only.
### Fixed (AI-T1, the live With AI chat unlocks after a 429 without a reload; not deployed)
- A busy AI (a 429) no longer locks the With AI input until you reload the page. The input shows "Busy. Ask again in N seconds." and counts down, using the wait the door asks for (60 seconds when it names none, never more than 120), then opens again with the thread kept. Nothing is sent by itself when it opens, and a second 429 counts down again instead of switching the tab to the worked examples. The other hard stops (key rejected, budget used, daily limit, switched off) still switch it to the worked examples. The busy line in the thread now reads "Ask again when the countdown ends" instead of "in a minute", so it and the input use the same words. A question you typed is kept through the wait (the input shows the countdown while it is locked, and your text is back when it opens), the focus goes back to the input when it opens if it was lost, and a screen reader is told the length of the wait once when it starts.

### Added (STEP3 S5, docs for the live With AI path; not deployed, the site does not change)
- Docs: docs/DEPLOY-WORKER.md is the owner's checklist for putting the AI door Worker live (preconditions, the Durable Objects plan check, secrets and settings, the hosted-build gate and which check runs on which build, the credit latch, how to stop at once), and docs/AI-LOCAL-RUN.md has the step 3 run notes (`make ai-dev` with the key from your environment only, the question runner and its `--max-micro` bound, and why to type questions about demo-world companies, since the suggestion chips are not answerable live yet). Nobody but the owner deploys, and nothing is deployed yet.

### Fixed (EXPLORE-1K-PHYS-3, the 1k islands without rings; the count over the graph)
- Explore, 1k: the small ownership trees no longer sit on rings round the big group. The groups are now a loose scatter that fills the shape of the graph panel (as wide as the room on a desktop, tall on a narrow screen), with the big group at one side and a clear gap between every two groups. The same data always gives the same picture.
- Explore, 1k: on a desktop the whole picture is framed about 4% closer than before (the room is nearly square once the label space is kept, so the gain is small); on a narrow stage about twice as close. It is still about 1.5 times as far out as the single disc before the islands, because of the gaps between the groups.
- Explore, 1k: the clear gap between the groups is 60 px instead of 100, so the picture is framed about 9% closer again on a desktop (the groups still stand more than a link length apart).
- Explore: the count over the graph no longer shows negative numbers. Right after the 1k click it could read "-135 of 9,600 companies and people shown, -133 links" for a frame. The count-up started its clock before the frame it was drawn in, so its first step ran backwards. It now starts on its first frame and always stays between where it started and where it ends.

### Changed (EXPLORE-1K-PHYS-2, the 1k step as islands; the Focus lag)
- Explore, 1k: the picture reads as ownership groups. Each connected group of companies and people is now an island of its own, laid out on its own, with a clear gap round it: the biggest group in the middle and the small trees round it. Before, the 60 small trees spread evenly through one round disc and nothing showed where one group ended. The same data always gives the same picture. Because of the gaps the whole picture is wider than the old disc (about 1.5 times), so the camera starts a little further out.
- Explore, 1k: dragging a node moves only its own group. The other groups stay exactly where they rest.
- Explore, 1k: the camera no longer zooms back in when the step comes to rest. The groups start where they rest, so the step is framed once, as it will stay (before, it was framed 15% wider while it settled, for a disc that grew).
- Explore, every live graph view: the motion is even on a 60 Hz screen. A frame now runs the number of simulation steps nearest to the time it covers. Before, frame times a hair under 1/60 s (as browsers report them) made some frames run no step and the next one two, so the picture stood still and then jumped, in up to 6 frames of 10 while Focus settled.
- Explore: opening it no longer freezes the page for about half a second while Focus first settles. The company list behind the Without AI field was sorted by name in a way that built a new comparer for every comparison (5,000 companies); one comparer gives the same order in a few milliseconds.

### Fixed (EXPLORE-1K-PHYS, the 1k graph settled into rings and stuttered)
- Explore, 1k: the graph no longer settles into rings. Small ownership trees, and the walls between the big groups, used to pile up into circles. Now each tree keeps its own shape and the big groups read as stars. Cause: the push between nodes stopped dead at 520 px, and the pull to the centre pressed nodes against that edge. The push now fades with distance and has no edge. A view of more than 300 nodes pushes more gently, so it still fits the room a 300-node view takes.
- Explore, 1k: the step springs into room where it is drawn, instead of the whole picture collapsing across the screen (a node now travels about 270 px, not about 3,450). It starts centred where it will rest, so it no longer slides across the stage, and it is framed as a whole while it settles: its outer trees are no longer drawn off the stage until it rests. It comes to rest in 120 steps, about 2 seconds at 60 frames a second (192 before).
- Explore, every live graph view: the motion keeps time. The graph's clock lost each frame's own work time, so the simulation got only a frame's idle time: at 1k it ran about 31 steps a second instead of 60, and at 60 frames a second it moved on only every second or third frame. Now each frame moves it one even step.
- Explore, 1k: moving the graph is smoother. A frame no longer catches up two or three steps of the 1,000-node simulation, which overran the frame. Small views still catch up as before.
- Explore, Focus: a large Focus view (dozens of nodes) settles a little wider, because the same 520 px edge no longer squeezes it. The default Focus view is unchanged.
### Changed (PUB-T1, the publish gate sees more, and every gate runs it)
- `make publish-check` and `make public-tree` now also fail on: an image file named like a Neo4j or Relate mark anywhere in the tree (for example `neo4j-icon.svg`, `relate-logo.png`; words such as "correlate" and "related" are fine), an SVG that says Neo4j or Relate in its text, a mark that is not byte-identical (one byte more, cut, padded, or inside a tar or any other container: a 64-byte run of each mark's bytes is found in any file), mark path data percent-encoded in any text file (`.jsonl`, `.cypher`, `.csv`, `.mts`, no extension), a mark in base64 broken into lines, and a `node_modules` or `.git` folder anywhere except the root `.git` and the two installs `.gitignore` already keeps out (`web/node_modules`, `tools/wasm-smoke/node_modules`). The credit in words ("powered by Relate by Neo4j") still passes, in code, docs, data and the README.
- `make web-test` now also runs the two Node test files of the brand and publish gates (`npm run test:node` in `web/`: `scripts/publish-check.test.mjs` and `scripts/check-bundle.test.mjs`). No gate ran the publish gate tests before. In a `git archive` copy the tests that need a git checkout skip with their reason (0 fail).
### Added (STEP3 S4, the page side of the live With AI path; built, not deployed: the public build sets no door URL, so the site does not change)
- A site built with `VITE_AGENT_URL=<the door Worker's URL>` can answer With AI questions live. The page reads the door's health once (3 s at most) and offers the AI only when the door says it is open, has a key and budget left, and runs this build's prompt and tools, and only where the tool rule allows it: on the page's own query code that needs `VITE_AGENT_PAGE_TOOLS=1` and a development build (Vite's DEV). A normal production build never offers the AI over the page's own code, but a build made with `NODE_ENV=development` could (corrected in STEP3 S5-GATE, which ties the rule to the dev server itself). Anything else keeps the worked examples, as today.
- A live answer shows one answer card (the AI's short answer and who ran the queries: "Claude chose the queries and wrote this summary. VEIL's own code ran them on this page.", or "... Relate ran them." on a Relate engine), then the same cards Without AI draws for each query, then one Cypher card with each query once. No Relate time is shown, because the page's own code ran the queries.
- A question that fails shows one plain line for why (switched off, busy, out of budget, 50 questions a day, too slow, cannot be reached, out of date, did not finish). A hard failure, or a second "busy" in the same visit, turns the With AI tab into the worked examples for the rest of the visit; the conversation on screen stays. Typed Cypher is never sent to the AI.
- Explore: a question handed over from the Landing now waits for the door's health, so a live door answers it. Before, the chat read it while health was still unknown and gave the worked-examples notice. On today's site (no door URL) the hand-over is unchanged.
- `npm run check:bundle` now fails when a build without `VITE_AGENT_URL` holds any of the AI path: the Anthropic API host, the door's turn URL, or door Worker code (a marker it reads from the Worker's own source). Today's build holds none of them.

### Fixed (STEP3 S3 review, the step 3 runner, the local door and the mock)
- `ask.ts`: each question line now shows `unseen_micro`, what the door may have charged for a last turn that timed out or was lost, and a run that asks every question ends with a `done` line holding everything it counted. Before, such a charge showed only on the screen.
- `ask.ts`: `--max-micro` is now a true maximum. A question is asked only while the count so far plus the most one question can cost (17,207 micro-USD with this allowance) still fits under it; before, one question could pass it. The count is per run and per door process.
- `make ai-dev`: stopping the local door while a question is out no longer cuts the answer off; the waiting client gets its reply before the door closes.
- The mock Anthropic repeats a key in its error replies only when it is a test canary key, never any other key.

### Changed (STEP4-BRAND, brand assets off by default and a gated public build)
- Every build now has the Neo4j and Relate brand assets off unless you turn them on: no file from `web/brand-neo4j/`, no Relate or Neo4j logo and no Archie; the credit stays in words. Before, they were on in every build, the README Quick start included. To see them on your own machine, set `VEIL_BRAND=on` for one command (for example `VEIL_BRAND=on npm run dev` in `web/`). Any other value than `on` or `off` stops the build.
- New: `make web-public` (`npm run build:public` in `web/`) builds the deployable site into `web/dist-public` with the brand assets always off, even when `VEIL_BRAND=on` is set, and then runs the bundle gate on it. The Quick start build (`npm run build:site`) is the same site in `web/dist-site`.
- The bundle gate (`npm run check:bundle`, and the last step of `build:public`) now fails a build that holds any brand file (found by its folder, its name or its bytes, base64 included), any reference to `web/brand-neo4j/`, the Archie persona, the Relate by Neo4j logo (its path data, raw or percent-encoded), the Neo4j logo, or the trademark line that ships only with the brand assets on. The credit in words stays allowed.
- README: a "Builds and the brand assets" section names the deploy command; docs/PRE-SUBMIT.md has the matching line.
- Tests only: the test runner keeps the brand switch on, as before; the off state is still stubbed in the tests, built for real in brandSwitch.test.ts, and now also gated, with planted brand files that must fail.
- A `VEIL_BRAND=on` build now writes its own folder, `web/dist-site-brand` (or `web/dist-local-brand`), so `web/dist-site` always holds the brand-off site.
- `vite build --mode test` outside the test runner is brand off unless `VEIL_BRAND=on` is set, like every other build.
- The bundle gate no longer looks for the word Archie in the register data under `data/` (a person or company may be called Archie); it still looks there for every other brand mark, and still looks for Archie in code, HTML and styles. It now also fails on any symlink in the build.
- Docs: web/THIRD-PARTY.md, web/brand-neo4j/NOTICE.md and docs/VOICE.md now say the brand assets are off by default, on only in a local `VEIL_BRAND=on` build, and always off in the deployable build. Before, they said the brand shipped by default.
- The public repo holds no brand marks: `web/brand-neo4j/` and the Neo4j logo of the Landing credits stay in the private working repo until Neo4j says yes in writing. New: `make public-tree OUT=<folder>` builds the public tree from the last commit (`git archive HEAD`) in a folder outside the repo, without those files, and runs the publish gate on it; `make publish-check DIR=<folder>` runs the gate alone. The gate fails a tree that holds a `brand-neo4j` folder, a symlink, or any mark file found by its bytes, its name, its base64 or its logo path data.
- README: the public README says only "Brand marks are not included." about the brand; the build and brand notes stay in a private section of this repo's README that the public tree does not get.
- The site still builds without the Neo4j logo file: with the brand switch on and the file missing, the Neo4j tile shows the name in type. Nothing changes with the file present.
- Docs: web/THIRD-PARTY.md, both logo notices, docs/VOICE.md, docs/PRE-SUBMIT.md and LICENSE now say the brand files are a private reference only, not in the public repo or any public build; PRE-SUBMIT has the publish gate step.
- The public tree's own test suites now pass: tests that read `web/brand-neo4j/`, the Neo4j logo or the README's private brand section skip there and say why. A guard test fails in the private repo if any of them goes missing, so a skip can never hide a deleted folder. A `VEIL_BRAND=on` build where the brand folder is missing now stops at once with "brand marks are not included in this tree", instead of a raw file error.
### Changed (HERO-FINAL, the hero chain as the owner picked it)
- Landing hero: the ownership chain now stands in the zig-zag from the owner's pick. Company A sits bottom left, Holding B up and to the right of it, Holding C out to the right, Holding D up and back to the left, and Person A at the top. The phone shows the same zig-zag in its narrow box, and the chain still shows on a phone's first screen.
- Landing hero: the chain's links are straight, rigid lines again, with no curve, sag or breathing rings. The five chain nodes no longer drift; the rest of the network still drifts slowly. With reduced motion the chain is shown lit and still.
- Landing hero: each chain company keeps a small cluster of 5 to 8 nodes close round it, never more than 32 box units away (about 43 px on a 1440 by 900 screen; up to 48 before). None of them sits along a link. No other edge crosses the chain or runs under its tags, and the rest of the network keeps a clear lane along the chain.
- Landing hero: dragging a node takes its own nodes with it, so no long stray edge is left behind (before, a dragged Holding C left its nodes up to about 186 px behind). A node tied to it still follows a little, as before.
- Landing hero in a narrow, tall window (for example half of a 1920 by 1080 screen): the picture moves left just enough to keep the chain's tags and the Person A capsule on screen, 12 px from the right edge. Before, up to 33 px of them were cut off at 960 by 1080. Wider windows and phones are unchanged.
- Landing hero: the chain lights with one light. It starts at Company A at the bottom and climbs link by link to Person A, which lights last, about 2.1 s in. The two lights that started at both ends and met at Holding C are gone. The "Drag a node" hint comes in after Person A is lit.

### Fixed (FX0-T3 and FX0-T5, where a handed-over question opens on Explore)
- Explore: a "Who controls <company>?" question handed over from the Landing no longer shows Without AI for a moment before it opens With AI. Before, a company the page does not hold showed Without AI for about 0.36 s on a desktop and 0.29 s on a phone, then switched to With AI (FX0-T3). Whenever the page still has to work out where the question goes (it waits for the graph, for example on a fresh load of a link), neither panel shows: no tab is picked, the page is marked busy, the phone button and the phone panel's title say "Your question", and the desktop panel button says "Hide the panel". Keyboard reach of the tabs stays.
- Explore: when the Landing has already loaded the graph, a company question handed over from it, such as the Landing hint, opens straight on its answer, with no empty panel first. The Landing stays on screen until the answer is ready: about 0.35 to 0.4 s after Enter on a desktop or a phone, and about 1.4 to 1.8 s with the CPU slowed 4 times. Since FX0-T6 its ask field shows at once that it took the question (see below). A worked example, a question that is not about a company and a plain visit open as quickly as before (about 0.1 s). The graph is loaded once and kept, and Explore asks for it before its first paint only while a handed-over question waits for it.
- Explore on a phone: a fresh page load of a worked example link, such as `#/explore?ask=Who controls Brindle Mill Foods Ltd?`, now opens With AI with the played answer, at 390 by 844 and 375 by 667. Before, it opened Without AI with an empty field, and the answer sat behind the With AI tab. The page now ignores the address it wrote itself when the router reads it back (FX0-T5).
- Landing: after Enter the ask field shows at once that it took the question. It stays pressed in, the question dims, and the send button is held pushed in, until Explore shows; screen readers hear it as busy. The look is painted with the next frame, before Explore starts drawing: 16 to 32 ms after the key at normal speed. With the CPU slowed 4 times it is 16 to 80 ms, or up to about 150 ms on a desktop when the key lands while the hero is drawing, the same as a key that only moves the cursor. Before, nothing changed on screen for 0.35 s, or about 1.8 s on a slow phone. Nothing moves, and a second Enter or click sends nothing (FX0-T6).
- Explore: a handed-over question no longer leaves the page waiting for good. If the graph fails to load, the question opens With AI. Before, neither panel showed, the page stayed busy and the tabs did nothing. A tab picked while the page is still working out where the question goes now wins: that panel opens at once and stays (FX0-T3 review).
- Explore: a worked example or a company the page does not hold, handed over from the Landing, no longer plays the panel switch animation as it opens (FX0-T3 review).
- Explore on a phone: after a worked example link or a question about a company the page does not hold, the address now says With AI (plain `#/explore`), so a reload or a shared link opens the same mode. Before, it kept `?mode=relate` (FX0-T3 review).
### Added (STEP3 S3, the local AI door, its mock and the question runner; built, not deployed, the site does not use it yet)
- A local copy of the AI door for step 3: `make ai-dev` runs the door Worker on 127.0.0.1:8787 with an in-memory ledger and the key from your own environment only (without one, health says no_key), `node web/worker/run.mjs web/worker/ask.ts <door> <graph.json> <questions.txt> <out.jsonl>` checks the door's health and then asks it a list of questions the way the page will, one JSON line per question, stopping at `--max-micro` (2 USD by default), and `make ai-mock` runs that whole path against a mock Anthropic with no key and no network.

### Changed (HERO-LOCKUP, the hero lockup)
- Landing hero: a lockup now sits above the headline. The VEIL logo and the official Relate by Neo4j logo stand side by side on one line, with a thin rule between them. On a desktop VEIL is 56 px tall and the Relate logo 36 px. On a phone the whole line scales down to fit the screen, so the two logos never stack or wrap (checked at 320, 360 and 390 px wide). (removed again, see Fewer Relate logos)
- Landing hero, brand switch off: the lockup shows the VEIL logo and the words "powered by Relate by Neo4j" on one line, never split.
- Landing hero: faint background nodes show again at the far left of the screen, and the ground under the lockup and the words stays quiet. On a desktop 657 px tall or more the headline, the sub line and the question field stay where they were; on a shorter window (600 px tall) the hero grows a little and they sit about 25 px lower.
- Landing, "How Relate answers", step 3: the Relate logo is about 1.3 times larger (203 by 26 px on a wide desktop, 1366 px and up; 244 px wide on a phone), centred in its column. The step 3 column is a little wider so the logo fits; the query in step 2 keeps its 7 lines. (removed again, see Fewer Relate logos)

### Fixed (HERO-LOCKUP fix: the pointer over the lockup, the phone first screen)
- Landing hero: the pointer no longer passes through the lockup. Hovering or dragging over the VEIL and Relate logos wakes no node and shows no name tag behind them; the graph beside the logos still reacts as before (HERO-LOCKUP fix, MUST-2).
- Landing hero on a phone: the lockup no longer pushes the ownership chain out of the first screen. The space under the lockup is 16 px (24 before; a little more on wider phones, so the Relate logo keeps clear space of its own height), the space above it is 12 px (24 before), and the phone chain sits higher in its picture. Holding C, where the two lights meet, and every company of the chain now stand at or above where they were before the lockup at 390x664, 375x667, 390x844 and 360x740; Company A and its tag fit in a 390x844 screen. The faint phone background was laid out again around the higher chain (HERO-LOCKUP fix, MUST-1).

### Changed (HOW-PACE, STEP3-LOGO and the headline)
- Landing, the hero headline now reads "Ask who controls a company. Relate the chain."
- Landing, "How Relate answers": the example plays a little slower, about 3.2 s instead of about 2.3 s, still as one smooth run. While steps 1 to 4 play, the card on the right shows a loading skeleton in the card's own shape (a title, a small chain of three nodes with their bars, a closing line) with a soft light running across it, then the real card builds in. With reduced motion or forced colours there is no shimmer: the finished diagram shows at once, as before.
- Landing, "How Relate answers", step 3 (The graph engine): the picture is now the official Relate logo alone, larger, with no box, tile or text round it. It sits dim while steps 1 and 2 play and settles to full when step 3 plays; with reduced motion it shows in full at once. With the brand switch off it is the word Relate, with the same motion. The sample-data counts (and, in the real build, the store fingerprint) moved from step 3 to a quiet line under the card. (removed again, see Fewer Relate logos)
### Fixed (FX0f, FX0 review2)
- Explore, With AI: a worked example's answer card no longer says "Backed by the register". Its claim chips read "Example data, not the register" (Orbit's words), "Example data, no record found for this" and "Example data, does not match the record". A real run keeps the register words. New contract keys `claims_recorded.*` (additive).
- Explore: a fresh page load of `#/explore?ask=Who controls <company>?` now answers the question, the same as the Landing hand-over, on a desktop and (since FX0-T5) on a phone. Before, the router re-read the rewritten address and the question was lost (Without AI opened with an empty field). Explore now reads the handed question once, at mount.
- Tests only: the band text wiring in the graph renderer is pinned (first view: no band text on lit links; answers: band text shown). The worked-examples guard also catches "played back", "replayed" and "answers of/from the AI", and reads every strings file in web/src (relate, graph and home-hero included).
- Explore, With AI: the header band now reads "Worked examples" and "The AI does not run here." (Orbit's ruling, option B), so it no longer repeats the empty thread's welcome sentence, which stays "Written by hand to show what an AI answer looks like. Nothing on this tab calls the AI." The shorter line gives the thread its room back on short phones. A new test pins that the band and the welcome never say the same sentence.
- Fresh-clone check: when the Landing hint goes to the chat instead of Without AI, the failure now says so instead of a bare timeout. One stale test comment fixed.

### Fixed (FX0e, the With AI header after the MODE-PANELS merge)
- Explore, With AI: the panel's header band now reads "Worked examples" and "Written by hand to show what an AI answer looks like. Nothing on this tab calls the AI." instead of "Recorded AI runs" and "Earlier runs of the AI, played back here.". Both example files were written by hand, so no AI produced them and the old words were not true. The header came in with MODE-PANELS after the FX0 worked-examples correction further down this list was written, so it missed that sweep; the worked-examples test now holds for it too.

### Changed (HERO-THREAD, the hero's chain as one thread)
- Landing hero: the ownership chain is one soft curved thread through Company A, Holding B, Holding C, Holding D and Person A, drawn in from both ends by the same two lights; the four company beads breathe gently (3.5 percent at most) with a soft halo, a drag pulls the thread up to three links and every node comes home without bouncing; reduced motion, hero=off and forced colours show the same thread at rest.
- Tests only: the hero thread tests (no bounce after a drag, the three-link tug) now draw onto a canvas that keeps nothing, instead of one that logs every call of every frame. The no-bounce test drops from about 2.5 s to about 0.8 s, and it no longer times out when the machine is busy. It checks exactly the same things (HERO-THREAD fix 1).

### Changed (HERO-CHAIN, the hero's ownership chain)
- Home hero: the example ownership chain now has five steps (Company A Ltd, Holding B Ltd, Holding C Ltd, Holding D Ltd, Person A). Two lights start together, one at each end, and meet at Holding C, which lights last. With reduced motion the whole chain shows lit at once. The faint background nodes were laid out again around the longer chain.

### Fixed (STEP3 S2d, the AI door Worker; built, not deployed, the site does not use it yet)
- Health no longer says ok while new questions fail. When a question fails inside the Budget object because a storage write or the settling of old turns throws, health now answers ok false with code door_locked for 5 minutes, or until the next question goes through, so the page can offer Without AI instead of an AI that fails. Health still only reads, apart from the day roll once a UTC day: it never settles old turns, holds or charges anything, and its answer holds no times or counts.

### Fixed (STEP3 S2c, the AI door Worker; built, not deployed, the site does not use it yet)
- When 127 or more follow-up turns die unsettled at once, new questions no longer fail with door_error until midnight UTC while health still says ok. Each new turn now settles at most 100 turns whose hold ran out, the rest on the next turns, so no storage write passes the Durable Object limit of 128 pairs. Each is still charged its worst case exactly once and its step freed. The test storage now refuses a write of more than 128 pairs, as the real one does.

### Fixed (STEP3 S2b, the AI door Worker; built, not deployed, the site does not use it yet)
- A visitor who leaves in the middle of an answer, or a settle the Budget object fails to take, no longer holds that turn's worst-case cost and its step until midnight UTC. The Worker keeps each turn running until it is settled, each turn has one 24 s deadline, and a turn the Worker cannot settle is charged its worst case (never released for free) with its step freed a minute later. A network error to Anthropic is now charged and no longer retried. Permanent gate tests: web/worker/src/leaks.test.ts.

### Fixed (STEP3 S2 fix round, the AI door Worker; built, not deployed, the site does not use it yet)
- Each signed step of a question can be used once. The signature now covers the UTC day and a question id, and the Budget object keeps each question's next step, spend, in-flight flag and tries (two per step). A resent, rewound, other-day or concurrent copy of a step is refused (403 bad_sig), and the per-question ceiling reads the door's own count, never the client's.
- The daily budget can no longer be overshot by turns in flight: each turn reserves its worst case before the call, the real cost settles after it, and a turn that does not fit is refused (503 budget_exhausted). Health says exhausted once even the smallest turn no longer fits.
- A billed answer whose body breaks mid-read is charged the worst case and not retried. A refused key (401/403) closes the door for 15 minutes, not for good. Bidi controls in graph names, U+061C included, are escaped in what the model reads.
- Permanent gate tests in the normal suite: web/worker/src/attacks.test.ts (replay and N-in-flight attacks).
### Fixed (MODE-PANELS review fixes)
- Explore, With AI on a short phone (360 x 740, 375 x 667): with the sheet at half and nothing asked yet, the first line of the welcome text was cut off above the top and could not be scrolled to. It now starts at the top and every line can be scrolled to. Where it fits, it stays in the middle as before.
- Explore, Without AI on laptop screens (1366 x 657, 1280 x 720, 1366 x 768): the hint "Pick a question and a company..." and the "N more" line now sit on the same soft patch of the panel's colour as the chat text, so no brand node touches a letter and the text keeps its full contrast in light and dark.

### Changed (MODE-PANELS phase 2d)
- Explore, With AI: the "Recorded example" label over an answer, the caption under it and the welcome line now sit on a soft patch of the panel's own colour, so no brand node touches a letter. The nodes still show around them, between messages and beside the panels. Desktop and phone, light and dark.

### Changed (MODE-PANELS phase 2c)
- Explore, Without AI: where the page works the answer out, the header says "No AI" once, with the line "Fixed queries, worked out on this page." under it (it used to say "No AI" twice).
- Explore, With AI on a desktop: the faint brand nodes behind the messages are now drawn at half strength, as they already were on a phone, so no node sits at full strength under a message. The nodes beside the panels keep their strength.

### Changed (MODE-PANELS phase 2b, the Without AI panel)
- Explore, Without AI: the questions (Owners, Link, Loops, Outside UK, Group) are now quiet tabs with a purple underline under the picked one, instead of a grey box. The With AI and Without AI switch is the only filled control left, so the mode and the question no longer look alike.
- Explore, Without AI: the question is one soft card, with "Show the answer" as a wide button across it on tall screens. On most laptop screens the button ends the question's last line, so the answer keeps its rows.
- Explore, Without AI: the answer gets the room. The black query box keeps its own height at the foot of the panel instead of stretching into a big empty box, and the space between shows the same faint brand nodes as the chat.
- Explore, Without AI: the parts of the panel are spaced in groups instead of one even gap, and the panel uses fewer text sizes and weights.
- Explore, Without AI: the question tabs, the layer buttons and the number between them are now at least 32 px tall on every screen.

### Fixed (MODE-PANELS phase 2b)
- Explore on a phone, With AI: after you tap a suggested question, the row of suggestions goes back to its start, so the first one is never left cut at the edge.
- Explore on a phone, Without AI: a new answer now scrolls into view just under the header band, so its first row is no longer hidden under it.

### Changed (MODE-PANELS phase 2a, one header for both Explore panels)
- Explore: each panel now says what it is at its top, in one header band: a mark, the mode's name and one plain line. The words follow the page's door and never claim more than is true. With AI says "Recorded AI runs" and "Earlier runs of the AI, played back here." on every build today, since no live AI is connected. Without AI says "No AI" and "Fixed queries, worked out on this page." where the page works the answer out, and "Relate only" and "No AI. Relate runs the fixed query you pick." only where Relate runs the query. On a phone the line wraps instead of being cut.
- Explore, With AI: the V and Archie now sit in the header band at the left, before the words, at one size in every state. The separate row for the two figures, and the big pair in the middle of the empty panel, are gone; the intro line stands alone in the middle of the empty panel.
- Explore, Without AI: the small "No AI in this mode" line with an info icon is replaced by the header band, with a small three-node mark. On a phone the band stays at the top of the panel while the rest scrolls under it.
- On short laptop screens (about 1366 by 657) the header band is a little shorter, so the Without AI answer still shows its three rows above the query.

### Fixed (MODE-PANELS phase 2a, the chat's scroll edges)
- Explore, With AI: messages no longer vanish oddly at the top of the chat while it scrolls. The header band is solid with a hairline under it, so a message passes cleanly under it.
- Explore, With AI: the bottom of the chat gets the same clean edge. The chips and the question field sit on a solid band with a hairline on top, so a message passes under it too, and nothing is drawn over a message any more: the "Recorded examples" label, the down arrow and the fade strip no longer cover the last lines. The down arrow that says more is below now sits in that band, just under its hairline, and scrolled to the end the last message shows in full. The brand's faint nodes stay behind the messages, between the two bands; in the phone sheet, where the chat is short, they are drawn at half strength so the words stay easy to read.
### Changed (FX0d, Orbit's FX0c rulings and the FX0 review)
- Correction: the With AI tab now says what its examples are. Both example files were written by hand (model "fixture", no tokens used), so no AI produced them, and the earlier lines "recorded runs of the AI", "Recorded examples" and "Live questions arrive with Relate in your tab" were not true. The tab now reads "Written by hand to show what an AI answer looks like. Nothing on this tab calls the AI.", its chips are "Worked examples", each example turn is labelled "Worked example", and a question the examples do not hold gets "That question is not one of the worked examples. Pick one below, or switch to Without AI." The README and the Landing's Relate credit say worked examples too. A test fails while an example file is hand-written and any page, contract or README line says recorded or AI runs.
- A worked example's card, in With AI and in the Landing's "How Relate answers", now says its data is an earlier small example set: "Ultimate beneficial owners, in an earlier small example set", and source lines that end "an earlier small example set". It said "in the demo data", which was false: Explore draws the 5,000-company demo world, and the examples name companies it does not hold. The diagram's label reads "Illustrated example, written by hand on an earlier small example set". Without AI cards keep "in the demo data", which is true for them.
- The Landing hint, "Who controls Eddy Park Health Ltd?", now opens Explore on Without AI with that company's Who controls it answer shown, instead of With AI with a notice. The rule: one of the worked examples opens With AI and plays it, as before; "Who controls X?" or "Who owns X?" about one company the page holds opens Without AI and answers it at once; anything else opens With AI, as before; where a live AI is connected every question goes to With AI. `make fresh-clone-check` now also types the hint the Landing ask field shows and needs Without AI rows, so it checks 9 questions.
- Explore's first view now marks the company it starts on with the ring an answer gives the company it is about, and lights its owners chain up to the top owner (on the demo world Eddy Park Health Ltd, up to Amara H.), drawn still. It is the same picture as that company's Who controls it answer; the first answer replaces it.
- In Without AI, a company picked for one question stays when you switch to another only if it answers that one. Otherwise the field empties and offers that question's own list. It used to stay, so How two companies are linked offered no second company and the other questions showed their empty message.

### Changed (FX0c, Orbit's FX0 rulings)
- Explore's first view now centres a company, worked out from the data: the company whose Who controls it answer has the deepest chain (on the demo world Eddy Park Health Ltd, 7 layers, drawn whole up to its top owner), instead of the most-connected node, which was an invented person with 120 holdings.
- In Without AI each question's company list offers only companies that give an answer for it, still in name order; in How two companies are linked the second list offers only the companies linked to the first pick. The fresh-clone check now picks from these lists and no longer types company names.
- The Landing ask box hint asks about a demo-world company: "Try: Who controls Eddy Park Health Ltd?". It is answered in Without AI; the With AI tab on the site still plays only its recorded examples.
- The With AI intro line now says the recorded runs were made on an earlier small example set, not on this demo data.
- Show as list says "First 500 rows of this view" when a view has more nodes or links than the list holds.

### Changed (FX0b, Explore offers Focus and 1k)
- Explore's size control offers Focus and 1k only. The 10k and All views drew one unreadable grey disc on the 9,600-node demo world and moved at about 4 frames a second without a graphics card, so they now appear only in a maintainer's own build (the switch in web/src/graph/largeSteps.ts, off in every committed build). The count still says how many of the whole store are shown, for example "1,000 of 9,600".

### Fixed (FX0, Explore on the demo world)
- Explore now draws the 5,000-company demo world on the site and the local build instead of the 6-company sample, and its store line and the Landing's counts line give the demo world's counts; the recorded With AI examples are unchanged, so the "Who controls Brindle Mill Foods Ltd?" recording still names companies the demo world does not hold.

### Added (STEP2, the fresh-clone setup)
- README, Quick start: you need Node.js 22.12 or newer (the version the site's build tool needs), then the real steps to run the site on your own machine, with no key: `cd web`, `npm ci`, `npm run build:site`, `node e2e/serve.mjs dist-site 4983`, then open http://127.0.0.1:4983/. The old line about `make demo` is gone (there is no committed demo store), and the Python steps now sit below, marked as separate.
- `make fresh-clone-check`: one script check that copies the committed code fresh with `git archive HEAD`, runs exactly the README's steps with no AI key and an empty home folder, then opens every page in headless Chromium and asks every demo question (the 2 recorded examples, one typed into the Landing ask box, and the 5 Without AI questions). It passes only with no console errors, page errors, failed requests or outside requests (WebSockets included) and an answer to every question; a Without AI question must show result rows that hold visible text (a table of blank rows does not count), not its empty message, for at least one of the first 10 companies offered. The question typed into the Landing ask box must show in the chat as the question asked; the gate does not read the address, which the page rewrites. Otherwise it prints one line per failure. A README block that differs from the gate's list stops it before anything runs, each command has a 10 minute limit and the whole gate 30 minutes. A stop by Ctrl+C, SIGTERM or SIGHUP also stops its server and browser. On a pass it removes its copy's installed packages and keeps only its newest 3 run folders (a run-named link is removed as a link, a broken one included; other kinds are left); on a fail it keeps everything. A test keeps its steps and the README block the same.

### Changed (owner review 3, brand: the hero's background nodes)
- Landing, "Your turn": the hero's faint grey nodes and links now lie on the panel background, in their own layout, every node faint and at its own strength. Round the title, the line and the "Talk to VEIL" button the field fades softly, with no straight edge, and a few faint nodes stay behind the words, as under the hero's headline. The small violet corner graph and its ping are gone. The picture is still, hidden from screen readers and takes no pointer; forced colours drop it (RV39, RV44).
- Landing, "Why it is easy to run": the grid behind each icon is gone. Each card now has the same faint grey nodes and links behind its icon, with a different layout on every card (RV39).
- Explore, With AI: the chat panel carries the same faint grey nodes and links in its background. They are strongest along its top edge and, a little fainter, along its bottom edge, and each band fades toward the middle over a long, uneven front, so answers read as before. Each node and link has its own strength. The picture is still; the high-contrast switch does not make it stronger (RV40, RV44).
- Explore: the page ground round the graph and the chat now carries the same faint grey nodes and links, in the bar row, in the side gutters and in the gap between the two boxes, as one network going on behind them. The graph box and the chat box each get a crisp 1 px rim (stronger with high contrast on). Inside the graph box nothing changed. The chat's own nodes are a little denser (RV40, RV44).
- Ownership bars read the right way now, everywhere they show (the home "How Relate answers" card, Explore with and without AI, Insights, the dossier): solid purple runs from 0 to the band's lower bound, the rest of the band is a lighter tint of the same purple, and the rest of the track is empty. "75 percent or more" is solid to 75 and light from 75 to 100; "more than 25 up to 50" is solid to 25 and light from 25 to 50. An exact figure is solid only. The words beside the bars are unchanged. With high contrast on, the lighter part gets an edge; forced colours show the solid part filled and the band outlined (RV43).
- Landing, "Why it is easy to run": the "Works offline" card now shows a Wi-Fi symbol with one strike through it, drawn in the same line weight, size and colours as the key and the server icons (RV45).
- Landing hero: the owner's tag reads "Person A" (the words ", name withheld" are gone; the lock and the chevron stay). The picture's accessible name ends "traced to Person A". The field of nodes is unchanged (RV42).
- Landing hero: the nodes behind the headline, the sub line and the question field are still drawn, but they no longer react to the mouse there: over that text block the pointer belongs to the text and the field. Everywhere else the graph can be hovered and dragged as before. This replaces the earlier rule that every node behind the words could be grabbed (RV42, replaces RV18).
- Explore on a phone: the chat sheet opened to full height sits over the header again, so its handle, its With AI / Without AI tabs and its close button show in full and the dimmed backdrop covers the header too, as before the new page background (RV27 kept).

### Fixed (owner review 3)
- Explore, With AI: the panel no longer says "No AI on this page". Its intro line now reads "These are recorded runs of the AI on the demo data. Live questions arrive with Relate in your tab." and the field reads "Pick a recorded example below." in full at desktop and phone sizes (the normal ask text once the tab runtime is wired), and the field has 8 px more room below it so its raised shadow clears the panel edge. A handed-over question that matches no recorded example now gets "That question is not one of the recorded runs. Pick an example below. Live answers arrive with Relate in your tab." instead of a "No AI" notice.
- The header stays at the top while the page scrolls, on every page and on the phone: a solid bar with a hairline under it, above the graph, and anchors and keyboard focus scroll clear of it. Nothing jumps, and the hero still starts right under the nav (RV27).
- The High contrast and Dark theme switches are icon buttons now: a half-filled circle and a moon (a sun in the dark theme), each named by its tooltip and for screen readers, with its on state shown, a 44 px target and a focus ring, in both themes and in forced colours (RV28).
- The "Fictional demo data" chip is gone from the header, and the phone band under the nav with it. The footer line on every page and the notices on the pages still say the data is fictional (RV29).
- A GitHub mark on the right of the header links to the project on GitHub in a new tab. Its address comes from one setting, for now the owner's GitHub account; the pre-submit checklist (docs/PRE-SUBMIT.md) says to set it to the public repo (RV30).
- The test that checks no other source file spells the GitHub address now walks the files under web/src instead of calling git grep, so it also runs in the release gate's git archive copy, which has no .git (RV27-T2).
- A refusal reply no longer uses a serif: it is set in the normal body font at the normal answer size, with muted text on the calm chip as its one cue. Instrument Serif is removed from the fonts, the bundle and the credits line.
- Ranked and other answer tables no longer crush their text in a narrow panel: below about 38 rem (22.5 rem in the Without AI panel) each row becomes a stack of rank and name, then "of company" and nationality, then the stake bar and the count, and wide panels keep the table.
- Explore: the chat input is now the hero's ask box. No tinted plate behind it, the round send button sits inside the field 8 px from the top, right and bottom, and it wears the same raised shadows in light and dark, also on the site where it only shows recorded examples.
- RV21: the "Why it is easy to run" cards no longer repeat the same small graph in every box; each card now shows only its own icon (no key, no server, clone, offline).
- RV26: the "Direct controllers" band chart in the With AI thread now fits its card at every width. In a narrow card the percent text sits on its own row under the bar, a company name is no longer a word per line, and the thread never gets a sideways scrollbar. Wide cards keep the one-line bars.

### Changed (owner review 3, RV22)
- Landing "How Relate answers" sits on the plain site background (the ground colour, light and dark) instead of the faint grid. Boxes, hairlines and spacing unchanged.
- On a 1280 x 720 laptop the Without AI answer stays a table and shows all three answer rows (it now stacks only below 22 rem, and just above that the name keeps two words a line while the stake wraps), and the sort buttons above stacked answer rows are one compact line that scrolls sideways when the card is too narrow.
- On a phone, Explore with the chat sheet at half: the one-row example chips no longer cut off silently. While a chip runs past the right edge a fade and a chevron sit on that edge, and they go once the row is scrolled to its end. When an answer arrives, the thread now scrolls to the question that asked it, so the question bubble stays whole below the mascot row instead of sliding up under it.

### Added (S2 W6a, hosting and bundle gate)
- Hosting headers (web/public/_headers): wasm served as application/wasm, hashed assets and store packs cached as immutable, tab-store.json never cached, nosniff on every page.
- Release gate: `npm run check:bundle` keeps wasm and the worker out of Landing (it also knows the nested Worker form Vite 7 emits), caps wasm at 7.5 MB and every file at 25 MiB, and fails on an unhashed top-level asset.
- Browser test: `npm run e2e` proves Landing fetches no wasm, no worker and no pack; its test server answers 400 on a malformed URL.
### Changed (PAGES P1, analytics build and the tab pack)
- Insights people count now counts each person once per company they control (3,333 on the demo).
- The analytics build checks the row limit on every query and no longer lets a slow query change any fact.
- The store no longer holds each person's reach key, so the store zip carries none.
- The freeze test now catches a hand edit of the demo facts and insights files in seconds.
- Tab pack: Person rows now keep a not_ranked flag, a key a row lacks is written as null, and nationality and country of residence are left out of the tab pack. The Meta line and the forbidden key names get the same checks as every row. `make tab-store DS=demo` builds it. The demo pack has a new hash.

### Added (PAGES P1, build-time analytics)
- Build-time analytics: `make web-analytics DS=demo` runs the Relate queries once at build time and writes the demo insights, facts and recorded runs files that the Insights, Company and Built on Relate pages read.

### Added (PAGES P2u, Run on Relate)
- Run on Relate: one element on every analytic block, in the same place. The rail shows the summary, the state and the whole Cypher with a copy button. Blocks get a dossier frame, a data notice and a corrections line.
- Run on Relate: the Checked line shows only when a run is recorded or live.
- Run on Relate: the repeated Rows line is gone.
- Run on Relate: a failed copy now shows its message in the button tooltip.
- Run on Relate: the capability, what was done and Checked move under the data as a "How Relate got this" footnote. It shows only when a run is recorded or live. A block that was not run or not built shows no footnote, because Relate returned nothing.
- Dossier blocks: a block can place its Run on Relate under the data (fit below) so short or tall data leaves no empty column. A block that was not run follows the same rule.
- Data notice: the company count must be the dataset's own whole number.

### Added (PAGES P2, analytics core)
- Analytics core for the Insights, Company and Built on Relate pages: the dossier, signals, recorded Relate runs, privacy rules and Insights read model, built on the Explore walkers.
- Dossier owner chains: a person who is not ranked or is protected gets no beneficial-owner label, and their companies never show in anyone else's also list. A runs file that fails to load is an error, not "not built".

### Changed (PAGES P2, one owner rule)
- One beneficial-owner rule in code, per chain: the low end over 25 percent, or direct significant influence. The owners chain cards carry their effective range.

### Added (S2 W2, Relate worker core)
- Groundwork for running Relate in your own browser tab: it downloads the site's small data file, checks its size and fingerprint, and loads it into a graph store. It is not switched on in the site yet.
- The store is kept in the browser's private storage, so a second visit opens it in moments instead of loading it again. It falls back to memory when storage is short or busy.
- The tab only runs the site's own fixed questions, with limits on answer size. It refuses any other text, and the stored graph is opened read-only.
- The data file is only fetched from the site itself, and a file larger than its description is refused while it is still unpacking.

### Added (S2 W1, tab pack)
- Tab pack builder (web/scripts/build-tab-store.mjs): one gated, byte-identical, size-capped store file per dataset for Relate in your tab. It runs the public-data check first and writes nothing if any check fails; the pack carries no Person reach, no k: id and no register path.
- Demo tab pack: tab-store.json plus store-<hash>.jsonl.gz (217 KB).
### Added (G1b-b M4, Without AI panel)
- The Without AI tab on Explore is now a working panel: pick one of five questions, fill the sentence (company field with a list, layers stepper), and see the answer rows. Hovering a row lights just that row's chain on the graph. Under it sits the fixed query, shown like a terminal.
- It says only what is true. On a page-only door it says "No AI" and that the page works out each answer, with no time and no "Relate ran it". The site door counts as Relate in the tab only once that runtime is wired.
- Fit and polish after review: the answer rows measure again once the layout settles, so a wide laptop screen (1366 by 657) shows all three owners with no "more" line; the stake column no longer wraps; the query breaks at clause edges and takes the free room under the answer; the open "Without AI" tab stays readable in forced-colours mode.
- Shrinking the window inside one screen size band (for example a tall laptop window made shorter) now trims the answer rows again, so the params line and the foot note are no longer cut off.

### Added (S2 W0, Relate in your tab contract)
- Contract for running Relate inside the browser tab: the store pack and descriptor schema with worked good and bad examples, the message protocol between the page and its worker with strict parsers, and typed seams for the pack, the runner and the page. It stays off for now (a guard test fails if it is switched on before the worker exists), and queries can only name a fixed, reviewed Relate query, never free text.
### Fixed (hero review fixes)
- Hero: every company can be grabbed, also behind the headline and the sub line (they no longer take the pointer; the ask field still does).
- Hero: the first moments are lighter. The soft edges of the live graph are baked once into the canvas instead of three CSS masks over it, which froze the first frames on a machine without a GPU. A stall of a second now counts in full, so the chain is lit about 1.5 s after the first frame.
- Hero: on a laptop screen the graph starts about 70 px down and ends about 15 px above the hero end, with soft fades top and bottom; no company or line runs through the sub line or the ask field; no lone company floats above the graph on a phone; the chain labels all sit 16 px from their company; in forced colours the owner capsule keeps system colours in the dark theme too.
- Hero: the empty bands above and below the graph are gone. The graph now fills the hero from the header to the hero end at every screen size (first and last row within 24 px of the edges, soft fades 20 px), and on a phone it starts right under the ask field.

### Added (PAGES P5a, Built on Relate data)
- Built on Relate data: a proof checker that turns every shipped feature claim into a test, a script that zips a store for download with its sha256 and a 25 MiB cap, and a test that exports a store with the Relate CLI 1.0.1 and compares counts.

### Added (PAGES P0, analytics contract)
- Pages contract for Insights, Company and Built on Relate: schema, worked examples and shared negative tests for the insights, facts and recorded Relate runs; the 15 read-only Relate queries and the feature list behind them; the one beneficial-owner rule pinned by 40 shared test cases; a dataset switch and one file reader. The three pages are stubs for now.
- Analytics copy: the data notice in short sentences, ending with how to ask for a correction or removal; one and many forms; no guessed address scope; the owner rule names direct significant influence. Readers refuse parameters and totals that do not add up.

### Added (G1b-b P1b, phone chat sheet)
- Phone: Explore is one full-screen graph; the chat is a bottom sheet that slides up from a Chat (or Questions) button, with drag handle, half and full heights, swipe or back to close, and it sits above the keyboard.
- Phone: the page behind the open sheet is locked (focus stays in the sheet, no page scroll) and the camera keeps the lit chain above it, also right after an answer.
- Phone: the answer at half has room, the chips scroll in one row, and the more-below arrow sits at the end of the row so the first answer line is never covered. The graph keeps its size when the sheet goes full.

### Changed (owner review 1, R4 How Relate answers)
- Landing: Your turn sits under the first steps of How Relate answers; the V cycles through its poses every 3 s and no longer shows the worried pose. It is hidden from screen readers.
- Landing: the diagram plays in about 2 s and fits one laptop screen. All five steps show the same dashed waiting outline with placeholder bars first, start on one line, and their small pictures fill their row.
- Landing: Why it is easy to run has icon cards, no bare numerals. The open-source stack has no Relate tile and centred rows. In Your turn the small drawing no longer touches the words.

### Changed (G1b-b M2, With AI on the demo site)
- Explore chat: where no AI is connected (the demo site) the chat now says so, offers the recorded examples as its chips, labels each one 'Recorded example', and no longer answers typed questions or typed Cypher with a canned answer. A question from the Landing that matches a recorded example plays it; any other gets a short notice.

### Added (G1b-b M3, Without-AI engine)
- Five fixed questions for Without AI (who controls a company, how two are linked, ownership loops, owners outside the UK, the company group), answered from the page's own graph with the exact query shown. The same queries return the same ids on Relate in our tests, on the demo world and on a second hard test world.
- The query card never says a query ran on the page. On a tie the link path is the one with the lowest edge ids, the same on the page and in the shown query. Answers cut at 200 loops or 20000 chains say they are cut.

### Changed (owner review 1, hero ask field and graph field)
- Landing: the ask field is the soft, raised field of the chat input with a round send button inside it and no panel behind it. A question that has been sent is cleared from the field. The caption over the hero graph is gone.
- Hero: the first screen is tight to the header and the fold again, and the graph reaches far to the left behind the headline, fading softly on all four sides so no box edge shows. Every company in the background graph can be dragged, the ones behind the headline and the sub line included; only the ask field itself takes the pointer. On a phone the long question in the ask box ends in an ellipsis, focused or not.

### Fixed (G1b-b F1, recorded examples)
- The recorded examples (landing and chat replays) now say Jane D. controls between 75 and 100 percent, the range the product's own rule gives. A rule test recomputes every recorded chain card against the demo graph.

### Changed (owner review 1, R1 logos)
- One Relate logo: the official lockup, as an image, in the footer, the diagram, Why it is easy to run and the credits (the pixel mark is gone). (removed again, see Fewer Relate logos)
- The stack wall shows each tool's official logo with source and licence recorded; Relate and Neo4j names line up in Credits.

### Changed (G1b-b P1a, graph on a phone)
- Phone: the graph's tools sit in one column on the right and the size control is a bottom bar. A tapped node's card docks under the graph instead of covering it, and a second node can be tapped with the card open.
- Phone: the graph picture is fitted to each node and its own label and centred in the space left of the tool column, so long names are never cut under the tools.
- The graph camera can keep the picture clear of a bottom sheet (ready for the phone chat sheet).

### Changed (owner review 1, R3 chat)
- Archie now sits in the chat with no box around it, the same as the V: both the same size, on the same line.
- The voice privacy line under the chat field is gone. Pressing the mic opens a small popover with the notice and a Turn on button; the mic only starts after you turn it on, and the choice lasts for the browser session.

### Added (G1b-b M1, Explore modes)
- Explore has two tabs, With AI and Without AI. Without AI is a placeholder until its question form lands. `?mode=relate` opens it; a question from the Landing always opens With AI. Switching keeps the graph, its zoom and the pinned card, and each mode keeps its own lit answer. In forced colours the selected tab uses the system highlight pair.

### Changed (G1b-v2-graph, Explore graph)
- Graph links are straight with small arrowheads. Dragging a node pulls its neighbours with a soft wobble, then rests. Edge labels on a highlighted path sit on a knockout in the stage colour. Graph labels use Figtree 500.
- The fit leaves room for the controls and the widest label, and lighting an answer no longer moves the picture.
- On a phone the graph controls sit in rows under the graph, and the list pages instead of scrolling. The readout says, for example, "7 of 10 companies and people shown, 6 links".

### Added (G1b-v2-graph)
- A hover popover and a click-pinned card for companies and people, and an accent ring on the company a question asked about.

### Fixed (G1b-v2-graph)
- Leaving Explore no longer throws "Sigma: Container has no width".
- On a phone the pinned card stays inside the graph picture instead of covering the controls under it. Closing a card opened from the list returns focus to its row.

### Tests (G1b-v2-graph, no user-visible change)
- A test fails if the graph library's version drifts from the patched 4.0.6, and the card's clamp box is found by one tested function with no silent fallback.

### Changed (G1b-v2-hero, Home hero)
- The Home hero is a network of about 700 invented companies in small clusters, with one ownership chain traced to Person A, name withheld. The still shows first, then the live canvas fades in over it in 200 ms, in light and dark. The chain lights one link at a time from Company A up, hovering a company dims the rest, a company can be dragged (with the mouse, or a finger that starts on it) and springs home on release, and "Drag a node" invites a first drag. Under reduced motion the chain is lit at once and nothing drifts or springs; in forced colours the still stays alone, in system colours.
- The faint grid sits under the right half of the field only, in light and dark.
- Courier Prime (OFL-1.1) added for the hero tags only.

### Tests (G1b-v2-hero, no user-visible change)
- Unmount stops the hero; every name in the hero is invented; no focusable element sits inside the hero picture.
### Changed (G1b-v2-shell, shell and Explore layout)
- The top banner is full width, continuous and square (S1), and shows the VEIL split lockup alone: the printed "powered by Relate" is gone (S2). The Relate credit lives in the nav "Built on Relate", the Landing section and the footer. The lockup stays visible in forced colours.
- On a phone (480 px and under) the header is one row: the lockup and a 44 px menu button. The nav, High contrast and Dark theme switches sit in the menu (a disclosure: Escape closes it and returns focus to the button, a press outside closes it). Wide screens keep the inline bar; between 481 and 900 px the bar grows instead of spilling.
- The "Fictional demo data" label is a flat tag (no border, shadow, hover, pointer or tooltip, not focusable) and stays visible on every page and size, as a small strip under the header row on a phone.
- Explore fits one screen on a wide display (1366 by 657, 1440 by 900): no page scroll and no scroll box of its own, light and dark, chat open and closed. The footer is a compact one-row line inside the screen on Explore (every line kept, 13 px); other pages keep the normal footer.
- Explore: the chat panel and the graph share their top and bottom edges (equal gaps). The chat toggle is an icon button with a tooltip, an accessible name and a 44 px target on a phone. The store line moved to a slim bar above the graph and reads "Demo data: N companies, N control links" on the demo door (the real door keeps "Relate store: ...").
- Explore: the "selected" strip under the graph is removed (E7); the graph's own node card replaces it. The chat is told to hide the daily allowance meter on every door for now (`showAllowance` false, ruling G16: no real count exists yet).

### Added (G1b-v2-perf-A, benchmark)
- An unlinked, noindex `/bench/` page: scripted pan, zoom and drag on Focus and 1k. It prints the refresh rate, p50, p95 and max frame time, dropped frames and the Q6 verdict as a block to paste. Each row is judged against 120 Hz and 144 Hz as well as the measured refresh, with 0.25 ms timestamp slack; a row that moved nothing prints n/a (INVALID) instead of a verdict.
- The `bench` input in the web build.

### Added (G1b-v2-chat)
- Chat shows the V (alive) on the left and Archie (still, official image) on the right, centred when the thread is empty. The V thinks and a calm skeleton row shows while an answer is on its way.
- A Cypher copy icon button. An allowance meter behind the `showAllowance` prop (hidden on every door until a real count exists, ruling G16).

### Changed (G1b-v2-chat)
- The Cypher is always shown, wraps, never scrolls and has no Show/Hide.
- "Try asking" folds to one row after the first answer. The voice note folds behind an info button only after the first mic press. The input focus ring appears at once.
- Cards on the demo door say "control bands" and "demo data" and name the query in plain words, with a fixed-query chip. On the Landing the chips read "Asked about" and "Top owner" and hops are plain text.

### Tests (G1b-v2-chat fixes 1 and 2, no user-visible change)
- A CSS pin (`web/src/chat/archieStill.test.ts`): no rule that can reach the still Archie image, its frame or its wrapper sets animation, transform, filter, transition or opacity, in any `@media` or `@supports` block, across `chat.css`, `mascot.css`, the theme files and `genui.css`. The V keeps its motion.
- The "no supervision" wording guard now covers every chat, card and landing string and every `ui_text.json` value: a sentence that names Relate, Neo4j or Archie may not contain supervis*, check*, verif*, approv*, validat*, review* or guarantee*.
- A CSS pin that a `.chat-chip` rule sets no `max-width`, `width`, `min-width` or `flex-basis`, so the "Try asking" rows keep filling the width.
### Added (G1b-v2-landing)
- Landing: "How Relate answers" is one animated five-step diagram of an illustrated example, with a Replay button and a calm final state under reduced motion.
- Landing: the ask sits beside the hero, above the fold, with an interim headline and sub per door. The fixture placeholder reads "Try: Who controls Brindle Mill Foods Ltd?".
- Landing: the V and Archie side by side before a new "Talk to VEIL" button.
- Landing: "Why it is easy to run" and "Credits and stack" are visual, with a two-tier credits wall and the trademark line.

### Added (G1b landing, fix 1)
- The official Relate by Neo4j lockup tops the credits wall (inline, currentColor, behind the brand switch, outside MIT).
- A test that bans scroll containers in the Landing styles.
### Added (G1b landing, fix 2)
- The official Neo4j logo, in full colour, tops the Neo4j tile of the credits wall. It is the file neo4j.com shows in its own header, kept byte for byte (`web/src/pages/landing/logos/neo4j-logo.svg`; URL, time, sha256 and the Neo4j Trademark Policy terms in `SOURCES.json` and `NOTICE.md`), behind the brand switch (off: the name in type, no bytes in either build), outside MIT. Both brand colours are under 3:1 on the dark card, so in dark mode it sits on a light plate and the file is not altered.
- `web/THIRD-PARTY.md` lists the Relate by Neo4j lockup, the Neo4j logo and the Python and TypeScript logos with source, terms and path.

### Changed (G1b landing, fix 3)
- The "How Relate answers" diagram is labelled "Illustrated example, fictional demo data" on every door. Its steps are titled The question, The query, The graph engine, The chain and The card. No step says an agent chose, picked or wrote the query or that Relate ran it, and no elapsed time is shown. No Landing text says "store file" any more.
- The Explore Cypher chip reads "fixed query" for every fixed query, never "agent".
- The diagram's chain card has no dead buttons: no hop buttons and no Show on graph button on the Landing.
- The Home hero spans the full width of the page at its own ratio and is no longer cropped. The first screen grows to the hero.
- The dark plate behind the Neo4j logo fits the logo.
- The LICENSE exception lists the Neo4j logo.

### Changed (G1b landing, fix 4)
- No Landing text says a query runs on a page any more: the local and site credits line, the offline point and the hero sub are reworded to what is true. The graph engine credit reads "In the repo, Python builds the ownership graph into a Relate store."
- The graph engine step has no pulse rings; its tile turns on like the other steps.
- One term for the diagram: "How an answer is put together, step by step." on every door, "Loading the example." while it loads, and "The example could not be loaded. Open Explore to ask." if it fails.

### Tests (G1b landing, fix 3, no user-visible change)
- The Landing truth test checks every door for no "agent picks/chose/writes", no "Relate runs/ran", no "N ms" in the diagram and no "store file". The no-glow test checks every plate rule; the plate joins the sized-only list.

### Added (S3f-1, Landing, Explore and the shared shell)
- Landing: headline and sub line (placeholder copy, marked TODO-COPY), the real hero (still first, live after load; `#/?hero=off` keeps the still), an ask box that opens Explore with the question, "How it is powered by Relate" (a recorded example query on the demo store, the store file card, the agent's Cypher), why it is easy to run, and credits with a static open-source stack list checked against `THIRD-PARTY.md` and `package.json`.
- Explore: graph and chat side by side with no overlap, a chat collapse button, the selected-node line and the store line under the graph, a hidden page heading that takes focus after a question is sent from the Landing. Escape or a click on the empty graph clears the highlight; Escape inside the chat field does not.
- Every page: a footer (source line, credit and trademark line, plus the OGL v3.0 licence line on the real store only), a "Fictional demo data" header label, and a theme and a High contrast switch. The corrections line and its private report link appear only once a repository address is set.
- Chat: a typed-only welcome line when the browser has no speech engine; optional `initialAsk`, `clearSignal` and `showTiming` props on `ChatPanel`.

### Changed (S3f-1)
- Chat cards: on the fictional demo world (site build, recorded demo door, or before Health arrives) the kickers read "Ultimate beneficial owners, in the demo data" and "Connected, in the demo data"; "as filed with Companies House" stays on the real store only (S3c-kickers, ruling TR3). New contract keys `genui.owners_kicker_demo` and `genui.connected_kicker_demo`.
- The footer licence line and the last sentence of the data notice ("Source: Companies House, Open Government Licence.") show only when the real store serves the page. The fictional demo world holds no public sector information, so it shows neither.
- The footer source line follows the data: on the fictional demo world it reads "Fictional demo data. The real build uses Companies House data under the OGL v3.0."; the plain "Source: Companies House." shows only in the local build on the local door (the real store), never before Health arrives.
- Landing and Explore wording follows the door: the recorded-demo door says "recorded demo" and shows no timing or "run just now" claim; the real store keeps both.
- A question sent from the Landing is asked once (the address drops `?ask=`). The header grows when its tools wrap between 481 and 900 px. The footer lines sit on the same 72rem column as the page, and the "Try asking" chips wrap instead of being cut off.
- `#/?hero=off` draws the hero as its still (live false) instead of removing it.

### Added (S3-hero, Landing hero)
- `web/src/home-hero/`: the Landing hero behind the hero contract: a still of an invented company network (light and dark, from tokens) that paints with the page, and after idle a 2D canvas that draws the same picture with a slow drift, a traced chain that lights link by link, and draggable nodes. No curtain, no overlay. The still is hidden only after the canvas has drawn a frame; forced colours and `live={false}` keep the still. It reads the page's tokens, so light, dark and the contrast switch need no second set of colours.

### Fixed (S3-hero-fix, review findings)
- Hero: `live={false}` and forced colours never start the engine, so the page keeps the still, in system colours. The accessible name stays without the product name (it has one source in the app, `titleSource.test.ts`).

### Changed (S1-country-web, web data build behind the public gate)
- `web/scripts/build-data.mjs` now runs `ubograph verify-public` on the snapshot first and builds `web/public/data/<name>/` only on ok. An off-list nationality or country of residence (or any other violation) stops the build with exit 1 and no file written; the message names the field, never the value. A missing Python or package also stops it (fails closed). Interpreter: `$UBOGRAPH_PYTHON`, else `.venv/bin/python`, else `python3`, with `PYTHONPATH=<repo>/src`. Demo and tiny output are byte-identical.

### Changed (S1-country, closed country vocabulary)
- A Person's `nationality` and `country_of_residence` now come from a closed list, not free text (security ruling: a name-like value used to
  pass). New `ubograph/countries.py` and `data/countries.json`: the FCDO "Geographical names and information" list on gov.uk (196 countries,
  3 Crown Dependencies, 14 Overseas Territories; last updated 15 Sep 2026; Open Government Licence v3.0), with its citizen names (225
  accepted nationality forms, 396 residence forms). Values are kept as the register publishes them, inside the closed list; nothing is
  rewritten into another name. Matching folds case, spacing and full stops to the listed spelling. FCDO official names are allowed
  residences kept as written (for example "Republic of Türkiye"); an official name without its leading "The" is written as the listed one.
- Both FCDO citizen names stay (Briton and British, Turk and Turkish); there are no aliases. Ten tested UK forms, each with a stated
  reason, are allowed as written, not mapped: English, Welsh, Scottish and Northern Irish (nationality); England, Scotland, Wales,
  Northern Ireland, UK and Great Britain (residence).
- `snapshot.write_snapshot` normalises each Person (`snapshot.normalise_person`): a listed value is written in its published form, anything
  else is dropped (never kept as written). `write_snapshot(..., dropped={})` fills the dict with the count of dropped values per field
  (counts only, never the value; not in the manifest, so snapshot bytes are unchanged). `snapshot.validate_row` (so `read_snapshot` and `ubograph verify-public`) refuses a value that is not
  the exact published form; the message never prints it. The demo's fictional words pass only in an invented snapshot (`invented=True`).
  The committed demo and tiny snapshots are unchanged (same bytes under two hash seeds).
- `contracts/snapshot.schema.json` and `docs/DATA.md` say so, and `docs/DATA.md` carries the FCDO source and licence line.
- `tools.Id` has a test under `regex_engine="python-re"` that fails without its `AfterValidator`; `privacy._KeptRow` and its subclasses use
  `__slots__ = ()` (no per-row dict). Both from the S1-harden3 check.
- Tests: `tests/test_countries.py` (new); `test_snapshot.py` and `test_privacy.py` keep "England" (an allowed form); the words-rule test
  checks the structure directly. `verify-public` reuses `is_invented` for the vocabulary check.
### Fixed (S3b-overlap, overlaps at rest and the frame loop guard)
- Graph: a settled 1k view of the demo world now holds 0 overlapping nodes and 0 overlapping labels (the bench showed 9): nodes that stay when the size step changes take the label width the new view gives them, and a label that grew is cleared again at rest. A frame that throws three times in a row now ends the frame loop and shows "This view could not be drawn here. Try a smaller size." instead of repeating; a new view clears it.

### Changed (S3-input, the picked chat input)
- Chat input is now round 2 option 2, true neumorphic (owner pick): field and strip one colour, soft raised shadows at rest, pressed in on focus with the theme ring, round 36 px knobs 8 px apart (smaller on the owner's 15 Nov request, see below), violet mic icon (not fill), tinted full-width strip. Light and dark tokens from the design (`--input-*`); round 1 (`data-input` b/c, the glow token) is removed. High contrast and `prefers-contrast` bring back a 1 px edge, forced colours get system-colour edges. Owner-accepted design choice, recorded in docs/ACCESSIBILITY.md and pinned by a test: the field edge against the strip at rest is shadow only (1.00 to 1 by colour, WCAG 1.4.11 asks 3 to 1); the high-contrast switch, `prefers-contrast` and forced colours give a 1 px edge. Everything else stays AA-gated.
- Chat input: the neon edge trace was dropped by the owner (15 Nov, it never shipped), no markup, CSS or switch left; input 2 with edge a (shadow only) stays. Mic and send knobs are 36 px (`--input-btn`, was 44), icons 18 px, gap 8 px, field 52 px high (`--input-height`, was 60) so the knob keeps an 8 px margin; the focus ring and every contrast gate are unchanged.
### Changed (S1-harden3, schema authority and guards)
- `contracts/replay.schema.json` `created_at` takes the digits 0-9 only (as the snapshot schema does). `contracts/snapshot.schema.json` now says
  that `snapshot.validate_row` is the authority: a search-style validator also accepts a trailing newline that `validate_row` refuses.

### Changed (S1-harden2, refused inputs and limits)
- A trailing newline is no longer accepted where a whole match is meant: the Companies House API allow-list (`ch_api.ALLOWED`), the env-file
  variable name (`config`), the query name and the store leftover-folder name (`store`). Each now ends in `\Z`, not `$`.
- Dates and the manifest `created_at` accept the digits 0-9 only (not full-width or other Unicode digits), in the Python check and in
  `contracts/snapshot.schema.json`.
- A Company row may hold at most 4 `sic` codes and 32 `statements` (`maxItems` in the schema, `SIC_MAX_ITEMS` and `STATEMENTS_MAX_ITEMS` in
  `snapshot.py`); a longer array is refused.
- `ubograph verify-public`: in an invented snapshot, an entity registration number shaped like a Companies House number (8 digits, or 2 letters
  and 6 digits, not starting with ZZ) is refused whatever its country class (S1w F2). Full-width digits, case and a trailing newline are folded first.
- `verify-public` keeps only the fields its later checks read, not every field of every row: peak memory on the demo snapshot went from about
  24 MB to about 10 MB, with the same messages in the same order.
- Tests: the read-side memory test now uses the real 2,000,000-row ceiling; the name-scan tests refuse duplicate JSON keys, scan a nested
  `node_modules` (only the two ignored paths are pruned), and fail on an empty file list.
### Changed (S0-rename, title and tool id)
- The title is now "VEIL", with "powered by Relate" as the credit line under it (owner order 15 Nov). `ubograph.config.PRODUCT_NAME` is
  "VEIL" and `contracts/product.json` mirrors it. The README opens with the title and the credit line. "Built on Relate" in the nav is unchanged.
- Both retired titles are banned in every scanned file (`tests/test_product_name.py`). The word VEIL alone is allowed, so the brand files and
  the header lockup are untouched. The only exemption is the older "S0 product name" history section of this file, by exact heading.
- The tool id `view_power` is now `view_ubo` in the UI contract examples, the web fixture and `tests/test_ui_schema.py`. A new
  `tests/test_naming_rules.py` fails if the old id is back, or if the word "powerful" appears in the README, `docs/*.md`, `contracts/` or
  `web/src` (`CHANGELOG.md` is not scanned). The feature is called "Ultimate beneficial owners".
### Changed (S0-rename-fix, wider name scans)
- `tests/test_naming_rules.py`: the "powerful" scan now reads every tracked or untracked-not-ignored text file and every file name (eval, `src/`,
  `tools/`, `web/` outside `src`, `.jsonl`, `.yaml`, `.js`, docs subfolders). It skips only `tests/*.py`, `web/src/**/*.test.*`,
  `CHANGELOG.md` and `src/ubograph/fixtures/world.py`. A visitor phrase ("who is the most powerful") is allowed only as the string value of the
  key `input` or `question` in an eval or grammar file; an answer or label with the word still fails. The scan for the bare word "power"
  (whole word, "powered by Relate" allowed) is built and tested with plants; its real-tree test waits for a ruling (see the S0-rename-fix report).
- The CHANGELOG exemption heading must occur exactly once (a second copy fails `tests/test_product_name.py`).
- `contracts/snapshot.schema.json`: "power weighting" is now "company size weighting" (description text only).
- Web: both HTML entries write `%BRAND_LINE%` as the title; a small Vite step fills it from `web/src/brand.ts`, which builds the line from
  `PRODUCT_NAME` (`contracts/product.json`). `web/src/titleSource.test.ts` fails if any code file under `web/src` or an HTML entry holds a copy.
- README: the stale "Status: skeleton (S0)" note is now one true line.
### Added (S3v, voice and copy guide)
- `docs/VOICE.md`: one short guide with five rules (answer first, short plain sentences, state the measure, say signals and never hype, keep the
  label true) and ten before and after pairs. It is persona-neutral ("the assistant"), with one line each for Archie and the V.
- `contracts/ui_text.json`: a new `genui` section takes in the labels the generated-UI cards kept in `web/src/genui/strings.ts` (Show proof,
  Show on graph, Show Cypher, Copied, the two owner kickers, source lines, sort and zoom labels, the origin names). Words are the same as in
  `strings.ts`, so nothing on screen changes. No existing key or value changed; the two-sentence threshold notice is untouched.
- `tests/test_voice.py`: every string in `ui_text.json` (and `explore_vocab.json` and `try_asking*.json` once they exist) has sentences of at
  most 20 words, no em dash, no exclamation mark, none of the banned words (naming list, retired titles, hype, accusing words, price and sales
  words); the UBO term follows the label rule; the guide holds five rules and ten pairs; every label of `strings.ts` is in the contract.
- Review fixes (S3v-fix): chip text under `question` or `input` is now scanned (the visitor-input exemption is only for grammar and eval
  files, leaf key only); a warmth rule and an 11th pair in `docs/VOICE.md`, contractions allowed; the checker keeps "Jane D." and "Ltd." in one
  sentence, counts a placeholder as three words, allows "No sign-up, no login, no key.", and bans pound and euro prices, fraud and laundering
  words, en dash or "--" used as a dash, and KYC, AML and compliance words; five more visible genui words are in `ui_text.json` `genui`.
### Added (S3e, chat panel and voice)
- `web/src/chat/`: the chat panel (`ChatPanel`). A sent text calls `backend.explore`, then shows the question, the caption, the generated cards and the
  "ran in Relate, N ms" line with the Cypher (folded to "Show Cypher" by default). The milliseconds are the sum of the envelopes' `elapsed_ms`. Try-asking
  chips send their text. Typed raw Cypher (a fenced block, a `cypher:` or `cql:` prefix, or a clause word with a node or relationship pattern) goes as
  `{op: "cypher", statement, why: "typed by you"}`; over 2,000 characters it is refused in the thread. A backend failure shows one calm notice and the
  mascot error state; the typed text stays. The small "N of 50 today" slot sits by the input on every answer (a fixture value until S3w).
- Voice: the Web Speech API only where the browser has it (`voice.ts`), no network call of our own, typing always works. No API or a blocked mic gives a
  plain note and the mascot never stays in `listening`. The V (or Archie, through `chatPersona()`) is driven through `send` only; a result that arrives
  inside the 400 ms wake is held until the wake ends; the end of speech inside the wake does not wait out the 15 s timeout; interim speech keeps a long
  question from folding the V; closing the panel stops the engine.
- Input: field, mic and send in the theme's `.ask-box`, with the five states (rest, focused, typing, sending with press, disabled at the cap) and ONE
  style hook `data-input-style` on the field root, so the owner's pick among the round-2 options is a CSS change only. Contrast and focus ring checked from
  the real token files in all four modes.
- One hub per graph (rebuilt when the graph changes), `applySync` true for the newest answer only, one stable payload and relate object per answer, and
  the hub's pending restore frame is guarded on unmount.

### Changed (S3e-fix, review and orbit rulings)
- Voice privacy: the exact line "Voice uses your browser's speech service, which sends your audio to its provider (Google in Chrome)." is visible text in
  the dock before the first mic press and while listening (not a tooltip); the mic is described by it. Where the browser has no speech API the mic is not
  drawn at all (no explain-on-press note). A final voice result only fills the field: nothing is sent until the visitor presses send or Enter.
- Listening has a steady ring (visible with reduced motion); the breathing ring is added only where motion is allowed.
- No double sends: the panel stays busy until the held result is delivered; chips are disabled while sending and at the cap; the mic is disabled while an
  answer is on its way.
- Text that was read as Cypher and failed says so ("I read that as Cypher and it did not run. Ask it in plain words, or fix the query."). The near-miss
  English questions that DN 17.2.3 routes as Cypher are documented in tests.
- A new answer scrolls to its own top (the caption stays in view). The thread is no longer a live region: a separate polite region says the caption (or
  "Answer ready."), and a failure is announced once. A chip or card action no longer clears typed text. The mic keeps one name with `aria-pressed`. Copy:
  "Ask about a company or its owners", "Keep it to 2,000 characters or fewer." New `open` prop stops voice and sends `close` when the panel is hidden.

### Added (S3-brand, the one brand switch)
- One switch for every Neo4j and Relate brand asset: `BRAND_ASSETS` in `web/src/brandSwitch.ts`, default on. Off removes every brand file and
  every reference from both builds (`build:site` and `build:local`); the chat persona falls back to the V and the credit to plain text.
  `vite.config.ts` reads it once (`makeConfig(mode, { brand })`, `__BRAND__`); `brandAssets.ts` is the only file that names an official file.
- `web/brand-neo4j/`: the official Relate logomark (black and white SVG) and Archie (webp), fetched unmodified from relatedb.ai on 15 Nov 2026,
  with `NOTICE.md` (Neo4j trademark notice), `SOURCES.json` (URL, time, sha256, size) and the upstream Apache-2.0 text. Outside the MIT licence:
  root `LICENSE` exception line, `web/THIRD-PARTY.md` entry. The build copies the folder byte for byte to `brand-neo4j/` in the output.
- Archie is the chat persona (`chatPersona()` in `mascot/registry.ts`): one still official image; the motion is a frame and soft glow around it
  (opacity only, `--cycle-calm`, still under reduced motion). The V state machine is untouched and is the persona with the switch off.
- The footer credit carries the Relate logomark (black on light, white on dark) beside "powered by Relate by Neo4j". The header lockup is unchanged.
- Tests: `brandSwitch.test.ts` (files pinned by sha256, notices, licence line, real builds of both targets in both switch states),
  plus frame and reduced-motion tests in `mascotComponent.test.tsx`.
- Review fixes (S3-brand-fix): the brand `NOTICE.md` no longer says every file is used only to credit (the logomark credits and identifies, Archie is
  the chat avatar, not endorsed by Neo4j); `SOURCES.json` records that relate-web has no NOTICE file; the footer carries "Relate and Neo4j are
  trademarks of Neo4j, Inc. Not endorsed by Neo4j." with the switch on (gone with it off); the logomark is 24 by 20 (whole device pixels) and
  decorative (`alt=""`); the Archie frame's reduced-motion rule is the global one in `theme/motion.css`; a test guards the chat persona entry point.
- Nav label for the Relate page is now "Built on Relate" (the old label is gone); the route id and path `/relate` are unchanged.

### Added (S3d, the V mascot: art and state machine)
- The V chat mascot, own art, asset `own-v1` under `web/public/assets/mascot/own-v1/` (one rig `v.svg`, `manifest.json`, `ART.md`):
  seven states plus the foot-tap variant, loops on the `--cycle-*` tokens (2400 and 6400 ms), a still frame per state for reduced
  motion, no guide lines. `contracts/examples/mascot/own-v1.manifest.json` now matches the art manifest (anchor 102, 626; aim 45; loop times; sizes 48, 64, 96, 128, and the contract test pins that list).
- `web/src/mascot/`: `machine.ts` (the 4.6 transition table as data, `setState`, timers, the 5 s rule for the sleeping breath),
  `aim.ts` (node position to `--vm-aim`, pivot at 297/431 permille, mirror for the right), `Mascot.tsx` (component, `useMascotMachine`,
  status line), `registry.ts` (persona seam: "v" now, a static image entry can plug in later, the V machine unchanged), `rig.ts`.
  Tests: `mascotMachine`, `mascotAim`, `mascotAsset`, `mascotComponent`.
- Machine inputs `speech` (speech activity restarts the 15 s listening timeout, so a long question never folds the V) and `cancel`
  (mic stopped or refused: waking or listening go back to asleep without an error).

### Fixed (S3d review)
- A direct `setState('waking')` after an earlier wake-by-send now ends in listening, not thinking.
### Added (S3c, generative UI components)
- `web/src/genui/*`: the seven chat component kinds (chain card, band chart, table, mini graph, Cypher block, answer, notice) render from a
  UI payload and stay in sync with the graph through `apply(sync)` and the four actions (zoom, highlight, run, copy; `actions.ts`).
  Hover and keyboard focus send a transient highlight and let go on leave; a click, "Show on graph" or "Show proof" keeps it.
- Zero-hallucination rule (Q6) on screen: every card names the tools it came from, every answer fact shows its query and record
  ids, and a fact with no source, or marked supported with no node or edge behind it, renders as unsupported. Each fact with proof ids
  has a "Show proof" control that sends exactly those ids to the graph; a fact without ids has none. A refusal renders as a plain answer
  (serif first line, calm surface, no alert role); only an error is an alert. An unknown kind or a broken part renders a notice.
- Owner naming: a person on top of an ownership chain is labelled "Ultimate beneficial owners, as filed with Companies House" only when
  the filed chain meets a PSC condition (more than 25 percent, or the right to appoint directors, or significant influence);
  otherwise "Connected, as filed with Companies House". No ranking wording that scores a person.
- Alive build-in from the theme tokens: staggered parts, counters that count (real value in the markup), chains that draw from the asked
  company with a comet and nodes that light, band ranges that grow, mini graphs whose nodes settle from the centre. Reduced motion shows
  the calm final state. Tables sort by each sortable column; the Cypher block copies `copy_text` and can fold behind "Show Cypher".

### Fixed (S3c re-check)
- A part with a value the contract does not know (table variant or column type, chain variant, band mode, mini graph layout, notice
  level) renders the calm notice, so an unknown table variant can no longer show a row with no source as backed. Table node cells,
  Cypher `params_cut` entries and mini graph `groups` are checked too, so they render the notice instead of throwing under server
  rendering. `EMPTY_SYNC` is exported from the genui entry. An unbacked source line is no longer drawn heavier than a backed one.

### Fixed (S3c review)
- A claim whose verdict is not one of the three contract verdicts (or is missing) renders as unsupported, with no backed-fact source line.
  Claim ids that are not lists count as empty. A band edge given as a string or a float never earns the "Ultimate beneficial owners"
  label. An answer with no claims shows one source line. A claim that is unsupported or does not match the record reads "Checked against",
  never "Source".
- One action hub per graph: only the newest answer sets the graph's standing highlight (`applySync` true for it, false for older ones),
  so leaving an older answer's row never brings back its own old highlight. Leaving a row restores the standing state one frame later,
  cancelled by the next hover, so moving row to row never flashes.
- A known part with missing or wrong fields renders the calm notice on the client and on the server (it no longer throws under
  server rendering). Optional `relate` prop (`{ ms, label? }`) prints "ran in Relate, N ms" in the Cypher block.
- Mini graph: node buttons are no longer inside `role="img"` (the svg is a labelled group), are keyboard reachable (lower-case
  `tabindex` on svg), and show a focus ring circle in the theme's focus colour and width. Hover lights the far ends of a node's links.
- Counters reserve their final width and use tabular numbers (no layout shift). "1 link" in the singular. Cypher toggle has
  `aria-controls`; the "Copied" word goes back on leave when no timer token can be read. Hop and query keys include the index.
  Forced colours keep the node dots and the verdict shapes drawn.
### Added (S3b, graph view)
- `web/src/graph/`: the graph as a WebGL view (sigma 4 and graphology), `GraphView { mount, setData, apply(sync), zoomTo, screenPos,
  destroy }` plus `setSize`, `zoomBy`, `fit`, `counts`. Soft curved arcs with small arrowheads (sigma's own `pathCurved` and arrow;
  `@sigma/edge-curve` 3.1.0 does not work with sigma 4 and is not used), company as a disc, person as an open ring, entity as a dashed
  ring, the traced chain in the violet token with a halo, glow lighting in the order of the ranked list. Colours, glow and motion come
  from `theme/tokens.css` and `motion.css`; reduced motion gives final positions and no simulation animation.
- Live force simulation (d3-force, ISC): nodes repel, links are soft longish springs, gentle gravity, drag a node and its neighbours
  follow then rest, growing the view holds every existing node exactly in place. Above 1,200 nodes the view uses the offline
  ForceAtlas2 layout and live physics returns for the neighbourhood of a clicked node.
- Size control Focus / 1k / 10k / All with an animated count, zoom and fit buttons (hover, press, focus, disabled states, spring
  motion), and a plain list view when WebGL 2 is missing (`GraphPanel.tsx`, `GraphControls.tsx`, `graph.css`).
- Graph logic, test first: share bands to PSC ranges, significant control above 25 percent, majority hops above 50 percent, chain
  tracing with loops and depth limit, effective control (majority passes, minority multiplies), UBOs, exact highlight set.
- `web/scripts/build-data.mjs [snapshotDir] [outDir]` (`npm run build:data`): snapshot folder to `web/public/data/<name>/graph.json`
  and `meta.json` (counts and a layout sha, byte-identical on every run). `web/public/data/demo/` is built from the invented demo
  snapshot (9,600 nodes; rebuilt from the S1w world after it merged: 5,980 links).
- Dependencies (exact pins, listed in `web/THIRD-PARTY.md`): sigma 4.0.6, graphology 0.26.0, graphology-layout-forceatlas2 0.10.1,
  d3-force 3.0.1 (MIT and ISC).

### Fixed (S3b-fix2: Q5 honesty, highlight regression, data rebuild)
- Shipped demo graph rebuilt from the merged S1w world (`manifest.json` sha256 21ef09d6..., layout e0ded82fdca0); the data-drift test is green again.
- A question whose answer lies outside the picture no longer animates the whole simulation on screen. The simulation still re-settles (about
  190 ticks), but in 8 ms slices with no drawing or writing per step, and the result is written once. The added nodes stay hidden while
  they settle, then fade in (about 200 ms) at their resting place, and their glow starts when they appear; no node is drawn at a
  temporary spot (unless the user grabs a node first, which shows them where they are), and with reduced motion they appear at the final spot with no fade. Nodes already on screen do not move. At Focus a
  highlight that adds nodes is as light as one inside the view (p95 16.8 ms in software rendering, was 233); that equality is a Focus
  result, not a claim for 1k (see the S3b report). A sync with a new focus node and size steps still spring into room.
- One flag, `AMBIENT_DRIFT.enabled` (physics.ts), is the seam for an optional slow sway of settled nodes. It is off, and with it off nothing moves.
- Measured pass or fail against the plan's 33 ms p95 is in the S3b report (software rendering, a floor). Not every cell passes; no smoothness is claimed for the graph.

### Fixed (S3b review: the graph view)
- Overseas-entity bands (`shares_more_than_25`, `votes_more_than_25`, 2501 to 10000) are in the band table, read "more than 25 percent",
  and a person behind one is a person with significant control. Edge text keeps the share band when a right is held too ("more than 50
  and under 75 percent; right to appoint directors"). A test reads the band enum of the snapshot contract and pins the 8 share and vote
  intervals to `BAND_BASIS_POINTS`.
- Live physics in a big view (above 1,200 nodes): a clicked or dragged neighbourhood is pulled toward its own place (not the middle of
  the picture), the nodes around it are fixed obstacles, it cannot be flung, and a second node dragged later gets physics too.
- The live simulation follows the view: nodes the view drops leave it with their links, regrown nodes come back with their links, no
  copies without springs (Focus to 1k to Focus, and overlapping Focus neighbourhoods across questions).
- A new question lights its chain in order in every step, and answer nodes outside the shown 1k or 10k are added to the picture.
- Settle polish is spread over frames and glides nodes at most 8 px a tick; reduced motion builds big steps off screen in slices and
  swaps once. Labels are thinned in screen space (0 overlapping pairs at five zoom levels, was 23 at the 1k fit).
- Forced colours: colour tokens are resolved to real values before sigma sees them; the chosen size step is marked with Highlight;
  the count-up is hidden from screen readers and the live region says the final count once; the canvas has a text alternative and a
  "Show as list" switch for keyboard and screen reader. All is disabled when the store has 10,000 nodes or fewer.
- No debug hooks in the shipped bundle: the measurement hooks live in `bench.ts` behind `VITE_GRAPH_BENCH` and a test builds a page
  with the graph panel and checks that none of the names are in it. Data drift guard: the shipped demo graph must name the manifest
  of `snapshots/demo` (when present) and hold only `ZZ` company numbers.
- `graphology-layout-forceatlas2` is a build tool (`devDependencies`); `THIRD-PARTY.md` records the d3-force and `@sigma/edge-curve` rulings.

### Added (S3t, theme from the picked direction)
- The shell now renders in the picked look, direction B "Night studio", in light (default) and dark: `web/src/theme/tokens.css`
  (colour, radius 8/10/12, spacing, shadow, graph, mascot, high-contrast and forced-colours overrides), `typography.css`
  (self-hosted Figtree, Bricolage Grotesque, JetBrains Mono, Instrument Serif; the serif is the refusal line only), `motion.css` (durations
  150 to 400 ms, loop periods 2000 ms or more, reduced-motion block), `PICK.md`. Fonts are woff2 under `web/public/fonts/` with
  each OFL text; the split VEIL lockups are under `web/public/brand/`. `web/src/brand.ts` holds the brand line. The header shows
  the lockup and "powered by Relate" (full line is the accessible name and page title); the footer carries the text credit
  "powered by Relate by Neo4j" with an empty logo slot. `theme.test.ts` checks tokens, contrast in four modes, motion, fonts, header.

### Fixed (S3t-fix3, review of the theme)
- Removed font pairs 2 and 3 after the owner's pick (Figtree with Bricolage Grotesque stays; the preload is unchanged).
- Phone header wraps instead of scrolling the page sideways (390 and 359 px). Forced colours: the brand bar and the ask box keep a real
  edge (a transparent outline), and the lockup follows the system palette. Reduced motion now makes moves instant but still ends them
  (final keyframe, `animationend` and `transitionend` fire) instead of `animation: none`.

### Changed (S3t-fix2, art-notes amendment and header)
- Font pair Figtree with Bricolage Grotesque, self-hosted SIL OFL 1.1 woff2 with licence texts; JetBrains
  Mono is for Cypher and code only (ligatures off); counts and timings use the UI font with tabular figures. Three chat input token
  sets (`data-input`, A default) and the `ask.css` field. Elevation scale `--elev-0..3`, shadow colours, `--sheen`, `--aura`.
  Alive-motion tokens (build, count, settle, light, pulse, ring, `--cycle-pulse`) with the 5 s cap checked by test.
- Header: the VEIL lockup alone with a small "powered by Relate" under it; the lockup image has empty alt and the link name is the full
  brand line, which is also the page title from the first paint (both HTML entries; `main.tsx` no longer sets the title). The default
  UI font is preloaded in both entries. Removed the dead S3a header rules and the legacy `--color-*` aliases.
### Changed (S1r, real-data rules in the privacy gate)
- A real snapshot shows a person as one forename token and one uppercase initial ("Jane D."), or exactly "Name not shown"
  (`snapshot.forename_initial_ok`). A full surname, a middle name, a title or the invented letter labels ("Person A") are a
  `person.display` violation in a real snapshot. Invented snapshots keep their letter labels and also accept the new form (R1 from S1w).
  `Protected person` is unchanged.
- `nationality` and `country_of_residence` move from forbidden to the Person allow-list (`snapshot.PERSON_ALLOW_LIST`, the one place
  the published person fields are named): absent or null, else a plain string of 1 to 64 printable characters, as the register
  publishes it. Any title, middle name, address or birth field (day, month or year) is still refused, with no switch.
- Reach (owner rulings 15 Nov, reach key B): a person may link to several companies only when it carries a `reach` id, the opaque
  salted form `k:` plus 26 base32 letters (individual PSCs only; one id is on one row and one kind). A person without it must still have
  exactly one relationship, and person to person links stay a violation. This replaces the earlier rule that no person is ever linked
  across companies. `not_ranked` is true exactly when a reach id spans more than 100 companies (`snapshot.REACH_CAP`);
  `snapshot.rankable_people` is the filter every ranking must use.
- `verify-public` has a new code `ch.identifier`: a Companies House key shape (27 characters) in any value, or a key name that names an
  officer id, PSC id, appointments, notifications or links, fails; `/persons-with-significant-control/` and `notifications` join the
  forbidden path words. A person id with a key shape is never printed in a message.
- `snapshot.ubo_label(rel_type, bands)`: "ubo" only where a filed band is one of the PSC conditions (more than 25 percent of shares or
  votes, appoints directors, significant influence), else "connected"; "officer" for OFFICER_OF. The label is never a data field.
- A real snapshot at exactly `snapshots/uk` may be tracked by git (the shipped snapshot); any other real snapshot must still be
  ignored. Every other rule still applies to it.
- `contracts/ui_text.json`: the data notice now carries the ranking line and the 100 company threshold line; new `features`, `labels`,
  `ranking_notice` and `reach_threshold_notice`. New `docs/DATA.md` (the data rule, notice, source, licence and corrections line).
- Tests: new `test_birth_fields_refused` (no switch); the forbidden-field test no longer lists
  nationality and residence; the real-kind git fixtures show people as "Jane D."; `test_data_notice_is_the_owners_wording` pins the longer notice.

### Fixed (S1r-fix, from the S1r review)
- `not_ranked` is one-way (B1): a person on more than 100 companies in the snapshot must carry it; a flag on a person who shows 100 or
  fewer is allowed, because the count over 100 is made over the whole register and a store is a sample. The `not_ranked_wrong` check is gone.
- `nationality` and `country_of_residence` are words only (S1): letters, marks, space, hyphen, apostrophe, full stop, comma and brackets;
  no digit, so a birth month or year cannot pass through them.
- The Companies House key scan (S2) also finds a key next to "-" or "_" ("psc-<key>", "<key>_x") and now covers `Entity.name`,
  `Entity.reg_number`, `Company.name` and `Company.number` (names token by token, so a real name such as "24-Hour-Plumbing-And-Heating
  Services" still passes).
- `snapshot.ubo_label(rel_type, bands, src_label, *, not_ranked=False)` (S3, N5): a company or entity is never called an ultimate
  beneficial owner, and a `not_ranked` person is "connected" on every company. A person on exactly 100 companies is ranked.
- The reach id must be a keyed hash with a secret key kept outside the repo, never a plain or public-salt hash, and a reach-less person
  id is never derived from the Companies House key (S4; words in `docs/DATA.md`, the schema and `snapshot.py`; the ingest does the work).
- The threshold sentence in `contracts/ui_text.json` (`reach_threshold_notice`, `data_notice`) and `docs/DATA.md` is the runner ruling's
  one line, word for word (S5). It is the one sentence allowed to pass the 20 word limit in `test_ui_text_wording_rules`.
- The `snapshots/uk` exemption needs this project at the top of the work tree (`contracts/snapshot.schema.json`), refuses a submodule and a
  work tree inside another work tree (N1). An invented snapshot whose company numbers are not all `ZZ`-prefixed fails `verify-public`
  with the new code `invented.numbers` (N2). `snapshot.integrity_problems` and `validate_row` never print an id shaped like a Companies
  House key (N3). The title list adds military and peerage titles (N4).

### Fixed (S1r-fix2, from the S1r re-check)
- The Companies House key scan (R1) no longer refuses a real lower-case slug with a number in it, such as the section 30 company categories
  (`private-limited-shares-section-30-exemption`). A run of 27 or more key characters is a key when it holds a capital letter or an
  underscore, or when one of its hyphen-separated parts mixes letters and digits. A key inside a company or entity name is now found after
  "/", ":", "." or "=" too (the name scan looks at each run of key characters, not only a whole token).
- Messages that can reach a log hide key-shaped data (R2): `validate_row` prints only the count of unknown keys, `write_snapshot` prints a
  duplicate id through `safe_ref`, and `verify-public` shows an unlisted file whose name looks like a key as "a file with an unusual name".
- A Person id without a reach id is "never a plain or public-salt hash of a Companies House key; a keyed hash that includes the company
  number when built from a record that holds one" (R3), so the contract matches DESIGN-S1S2 3.5. Changed in `docs/DATA.md`, the schema and `snapshot.py`.
- Orbit ruling: the threshold notice in `contracts/ui_text.json` (`reach_threshold_notice` and inside `data_notice`) and `docs/DATA.md` is two
  sentences (19 and 17 words): "People registered as a person with significant control (PSC) of more than 100 companies are shown on each
  company. They are not ranked as ultimate beneficial owners: such registrations are often a formation or nominee service." The 20 word
  exemption in the UI text tests is gone; every sentence in `ui_text.json` is 20 words or fewer.

### Fixed (S1-harden, from the S1a-sec re-check and the S1e review)
- Row ceiling: `snapshot.HARD_MAX_ROWS` (2,000,000, near 256 MiB / 128). A manifest that declares more rows for a file is refused
  (`read_snapshot`, `write_snapshot`, and `verify-public` as one `manifest:` line), and the capped `.gz` reader stops at the ceiling
  plus one newline even when the declared count is higher or missing. A `.gz` of tiny `{}` rows with a false row count can no longer
  use memory without bound (a test at a 4 MiB cap peaks at about 1.5 times the cap for `{}` rows). The ceiling keeps memory near
  the byte cap only for minimal rows. Rows dense with keys or long lists can peak around 11x the cap; a tighter bound is a
  follow-up (S1-harden2). `verify-public` lists at most 20 messages per code and file or relation and then one line that counts
  the rest, so a file of junk rows costs no message per row.
- A manifest or a row nested 100000 deep is now a violation line in `verify-public` and a `SnapshotError` in `read_snapshot`, not a
  `RecursionError` traceback.
- Every contract pattern (`id`, `number`, `status`, `category`, `origin`, `statements`, `sic`, `display`, `role`, manifest `created_at`
  and `sha256`, and in `verify-public` the display-for-kind pattern and the plain-file-name check) now uses a full match. Before, a
  trailing newline passed (`"active\n"`), and the browser loader would have rejected a row the Python side accepted. Dates were
  already safe. The committed tiny snapshot bytes and manifest sha do not move.
- `verify-public` knows `Company.district`: a bad district reads "bad value for district", and a row with a district and one unknown key
  reads "1 other".

### Added (S1w)
- The invented demo world: `src/ubograph/fixtures/world.py` builds, from a seed, 5,000 companies, 4,000 persons, 600 entities,
  4,860 CONTROLS, 1,120 OFFICER_OF and 45 MAYBE_SAME, and `snapshots/demo/` is its committed snapshot (`python -m ubograph.fixtures.world
  snapshots/demo` rewrites it; a test compares the bytes). The same seed gives the same bytes in every Python process. Invented word
  lists only, no name library.
- Demo persons follow the owner rules: display "Jane D." (forename and one initial), an invented nationality and an invented country
  of residence from two short lists, no birth field, and no person with more than one company except the reach persons below (a
  protected person shows as "Protected person" and carries nothing more). 20 persons have kind `beneficial_owner`.
- Mix: 70 percent single-owner companies, groups 2 to 4 deep, chains to 7, 10 loops, power shapes PW5 and PW6, undisclosed and
  no-PSC cases, near-duplicate names, MAYBE_SAME pairs, invented officers (2 secretary firms, nominee and unnamed corporate
  officers, half the corporate directors resolved to a group company), United States and offshore entities, an `accounts`
  category on every company, `district` null, and the band mix of design 17.7. Six named story scenarios (`STORIES`).
- The demo passes the real merged privacy rules (S1r): `verify-public snapshots/demo` exits 0 and `make store` builds it in about 3 s.
  Invented company numbers all start with ZZ, and nationality and residence are plain words. The in-memory contract stand-in in
  `tests/test_world.py` is gone and the CLI test runs for real.
- S1w-fix, B1: every invented entity registration number starts with ZZ (the officer firms with `ZZ9`), so none can be a real UK
  company's number. `verify-public` now also fails an invented snapshot that holds a UK-class entity number not starting with ZZ
  (`invented.numbers`). The tiny snapshot's one such number (`00999999`, Northgate Secretaries Limited) is now `ZZ999999`: the
  committed tiny entity file, its manifest and its manifest sha pin in `tests/test_store_build.py` and `tests/test_tiny_fixture.py` moved.
- S1w-fix, S1: each story company has 1 to 3 person officers (a plc at least 2) before the random fill; the persons total stays 4,000.
  S3: 20 demo persons have kind `beneficial_owner`. S2: the corporate-director test now checks that the director controls the company
  it directs.
- S1w2, demo reach: 8 invented persons (forenames coined in `REACH_FORENAMES`, none a real given name) carry reach ids drawn from the
  seed and control 2 to 6 demo companies each (two of them sit in four of the six stories: loop, officer-parent, power-view and
  foreign-owned chain). One made-up formation agent ("Zorvex Q.") controls 120 companies and is `not_ranked`. The demo is still
  fictional (manifest kind `invented`): the screen and README must say "fictional demo data".
- S1w-fix2, F1: in the demo world the lower bounds of one company's holders no longer add up to more than 100 percent, for shares and
  for votes (19 company/kind cases before, 0 now). A holding that would break it is written as `significant_influence`: that is the second
  person with reach on Brindle Property Ltd (Brindle Group keeps 75 percent or more) and 10 group and loop holdings. 11 CONTROLS rows
  changed, so the demo files and manifest shas moved. N1: "Arvonne" is out of `REACH_FORENAMES` (it is a real given name); eight reach
  persons got different coined forenames; three of them also got a different invented nationality and residence, and two a new
  reach id. A new world test sums the band lower bounds per company.

### Added (S1e)
- Snapshot contract: Company accepts one optional key `district` (postcode outward code such as `M1` or `SW1A`, or null; pattern
  `^[A-Z]{1,2}[0-9][0-9A-Z]?$`). Rows without it stay valid, so the tiny snapshot bytes and manifest sha do not move. The rule
  "set only when 10 or more companies of the preset share it" is for verify-public (S1m), not for the row check.
- The store now loads `accounts` and `district` on Company nodes (`cypher/load/Company.cypher`); an absent or null value reads as null.
### Added (S2u0, UI payload and mascot contract, examples first)
- `contracts/ui_payload.schema.json`: the `ubograph-ui/1` payload of design note 17.4.2 (seven component kinds, `NodeChip`, `EdgeChip`,
  `BandValue`, the four actions, sync and mascot gesture). Closed shapes, integers and strings only, ids with the 4.1 prefixes, caps
  of 8 components, 60 nodes and 120 edges. `Action.run.command` is an object with `op` until S2u tightens it.
- `contracts/ui_text.json`: fixed UI texts (titles, column labels, band phrases, notices), the data notice, the private-report
  corrections line (link filled at go-public) and the 50 questions a day line.
- `contracts/mascot.schema.json`: the swappable V asset manifest with the seven states of plan 4.6 (asleep, waking, listening,
  thinking, highlighting, done, error), an `alt` per state, and no id, name or file matching neo4j, hex or logo.
- `contracts/examples/ui/*.json` (one per component kind, a restored-view Cypher block and one full agent run) and
  `contracts/examples/mascot/own-v1.manifest.json`, all on an invented world with people as "Jane D.".
- `tests/test_ui_schema.py`, `tests/test_mascot_contract.py`.
- S2u0 review fixes: `cypher_block.none_reason` is `null`, `restored_view` or `no_rows` (owner G1 pick 7; example
  `cypher_block_no_rows.json`, text `cypher.none_no_rows`); `EdgeChip.dst` is a Company id only (`^c:`), and the examples no longer
  show a Person or Entity as a destination; ranked person rows read "Jane D. of Hollow Oak Group Ltd"; count-mode bar labels and
  texts come from `ui_text.json` (`classes`, `count_text`); chain steps carry no glow.
- S2u0 fix 2: the schema itself pairs `no_rows` with at least one query and `restored_view` with none (`allOf` if/then). Examples:
  controller bands into one company never total over 100 percent (Jane D. and the Hollow Oak to Brindle Mill link are "more than
  50 and under 75 percent"), and table controller counts match the edges. Guard tests for glow (only with `view_power`) and no
  em dash in any `.py` file.
- S2u0 fix 3: the fix 2 tests that forbade a company count or list on a person are removed, because the owner turned person reach
  back on (15 Nov); it comes later, matched only by a Companies House key and shown with an opaque id. New guard: no
  example, schema or `ui_text.json` string or key name holds a Companies House officer id or an "/officers/" or "appointments"
  path, and person ids stay opaque.
- S2u0 fix 4: the owners chain effective range follows design note 17.1.3 (a majority link passes control up the chain), so
  Jane D. to Hollow Oak to Brindle Mill reads "more than 50 and under 75 percent" (5001 to 7499) in `chain_card.json`,
  `agent_run.json` and `answer.json`; a test recomputes it from the links. The `person_across_companies` notice now covers only a
  person with no Companies House key. The ranked-row test checks the "Jane D." display, not an "of company" suffix.

### Fixed (S3a-fix2, from the S3a review)
- The web licence gate parses SPDX expressions properly (AND binds tighter than OR, parentheses respected, anything malformed fails
  closed): "GPL-3.0 AND (MIT OR ISC)" is refused, "(MIT OR GPL-3.0)" passes.
- The Vite dev server serves only `web/` and `contracts/` over `/@fs/`; README.md, pyproject.toml and the rest of the repo root are
  refused (a test starts the server and probes them).
- The fixture privacy test now covers every file in `web/src/fixtures/` and fails on any birth, title or `officer_id` key, any
  Companies House officer id shape, any `officers/` or `appointments` text and any non-opaque person id.
- Web contract tests run the merged S2u0 payload schema (ajv `strictTypes` off for the one `minItems` inside an if/then; the rest of
  strict mode stays on). `obj()` checks required keys with `Object.hasOwn`.
- Licence notices inside the shipped bundles move to S4h (recorded in `web/THIRD-PARTY.md`).

### Changed (S3a-fix)
- `web/`: Preact 11 replaces React (plan tech stack; JSX through esbuild, no plugin). The refused-question fixture now asks for a date of birth, which the data never holds, because person reach is back on. A test keeps react out of the dependency tree and another keeps the word "powerful" out of `web/src`.

### Added (S3a, web shell, contract types and fixture backend)
- `web/`: a Preact 11, Vite 7, TypeScript and Vitest app with five hash routes (landing, explore, company, insights, relate) in an empty
  shell, wired to one `Backend` seam (`web/src/backend/types.ts`, plan 4.1). Two build targets, `build:site` and `build:local`
  (mode `local-app`), two entry pages (`index.html`, `app/index.html`). Every package is pinned to an exact version and the lockfile is tracked.
- `web/src/contracts/*.ts`: TS types and edge parsers for the UI payload, the tool envelope, the replay file and the mascot manifest.
  The product name comes from `contracts/product.json` only.
- `web/src/backend/fixture.ts` and `web/src/fixtures/*.json`: a deterministic fixture backend on the invented world (tools, explore
  step, a curated answer, a refused date-of-birth question (a fact the data does not hold), replays, try-asking chips). `web/src/theme/tokens.css` is neutral.
- Tests: `contracts.test.ts` (every file of `contracts/examples/ui/` validates and parses), `fixture.test.ts` (every `Backend` method
  returns schema-valid data), `pins.test.ts` (Relate WASM exactly 1.0.1), `licences.test.ts` (every dependency MIT, Apache-2.0,
  BSD or ISC and listed in `web/THIRD-PARTY.md`), plus router, shell and build-target tests.
- `make web-test` (typecheck and tests) and `make web-build`; `.gitignore` covers `web/node_modules/` and `web/dist*/`.

### Fixed (S1a-sec, security review of S1a)
- `verify-public` git check now fails closed for a real snapshot: git missing, failing or timing out is a `git.check_failed`
  violation (outside any work tree is still fine). It checks the folder, manifest.json and every file it read, so a file added
  with `git add -f` inside an ignored folder is caught. A `.git` entry inside the snapshot folder is a `git.nested` violation.
- git now runs with `-c core.fsmonitor=false`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_CONFIG_GLOBAL=/dev/null` and no inherited `GIT_*`
  variable, so a repo config cannot run a hook (a test shows the old call did run one).
- `verify-public` reads `.gz` files with snapshot.py's capped reader (limit min(rows * 16 KB, 256 MB)), so a gzip bomb of padding or
  blank lines is a violation instead of an out-of-memory; a file of many tiny rows with a false row count can still use a lot of memory (tracked). The inflated bytes stay in the one capped buffer and are read line by line (no copy,
  no full decode, no list of lines), so a newline-heavy file with a false row count peaks near 1.5 times the cap, not 10 times.
  At most 20 bad-line messages are listed per file.
- The `string.forbidden` line prints the top-level key only when the contract knows it, else "a field the contract does not
  allow", and never a nested key.
- A real snapshot whose folder, or a file or subfolder in it, is a symlink pointing outside is a `files.symlink` violation.
- Only git's own "no repository found" error counts as outside a work tree. Any other exit 128 (a broken or planted `.git`
  file in a parent folder, anything else) is `git.check_failed`. "Dubious ownership" gets its own plain message
  (run the check as the folder's owner). A manifest path with a lone surrogate gives a violation line, never a traceback.
  manifest.json that is a link pointing outside is a `files.symlink` violation.
### Changed (S1a-sec)
- Overseas-entity "more than 25 percent" natures (9 strings) map to the contract bands `shares_more_than_25` /
  `votes_more_than_25` (strength 1); `natures.py` takes strength from `snapshot.strength_of` and keeps no band table.
- Statement code `at-least-one-beneficial-owner-unidentified-and-information-not-provided-for-at-least-one-beneficial-owner` is
  accepted, undisclosed and listed as unverified.
### Fixed (S1d-fix2)
- A build now restores a lost previous store even when the killed build had the same pid, and never deletes `.old-` folders while no store is in place. The nested-call test runs in a child process, so a regression fails instead of hanging. A leftover folder named `.tmp-`/`.old-` plus a number too large for a pid is skipped instead of crashing the build. STORE.md notes: one build per target per process, and build from one side of a bind mount only.
### Changed (S0 follow-up, contract)
- Snapshot contract: every Company row has a required `accounts` key, a slug from `snapshot.ACCOUNTS_SLUGS` (17 values: the 16
  `Accounts.AccountCategory` values counted in the real CH company CSV, plus "unknown" for a raw value outside the list) or
  null. It is the company-size proxy for power weighting (owner ruling, design section 18). `contracts/snapshot.schema.json`
  and `snapshot.py` agree (a test pins it). The size-weight table lives in `contracts/explore_vocab.json`, created later by
  S2h; staging, export, the invented demo and the store loader (`cypher/load/Company.cypher`) pick the field up in S1b, S1c,
  S1w and S1d.
- Snapshot contract: two new bands `shares_more_than_25` and `votes_more_than_25` for overseas-entity holders filed only as
  "more than 25 percent" (design section 18). `snapshot.BANDS` and the schema enum are pinned together by a test.
- Band meaning follows the Companies House wording (addendum D 17), in `snapshot.BAND_BASIS_POINTS` (basis points, both ends
  inclusive): `25_50` = 2501..5000, `50_75` = 5001..7499, `75_100` = 7500..10000, `more_than_25` = 2501..10000. S2h reads band
  intervals from `contracts/explore_vocab.json` `band_intervals`, and an S2h test pins it to this table. New
  `snapshot.strength_of(bands)` gives the two `more_than_25` bands strength 1, the same as the 25_50 bands.
- `snapshots/tiny` regenerated with the generator: `accounts` is null on all 34 Companies. Only `nodes/Company.jsonl` and the
  Company hash in `manifest.json` changed; `tests/expected/tiny_answers.json` is untouched (no answer reads the field).
- `tests/test_statements.py` (S1a): the three hand-built Company rows now carry `"accounts": None`, as the contract requires.
- README: "Try asking" section with the `<!-- try-asking:start -->` and `<!-- try-asking:end -->` markers and a link to
  `docs/TRY-ASKING.md` (written by S2p).
- `.gitignore`: `/store/.old-*/` (the `/store/.tmp-*/` line was already there).

### Added (S1d store and Relate 1.0.1 feature probe)
- `ubograph build-store SNAPSHOT STORE [--overwrite] [--batch N]` builds a Relate directory store from a snapshot: id
  indexes first, nodes and relationships in batches from `cypher/load/*.cypher`, full-text and vector indexes on the shared
  label `:Named`, a `:Meta` node, then a read-only reopen that checks the counts against the manifest before an atomic rename.
  A failed build leaves nothing, and a failed `--overwrite` leaves the old store untouched.
- `ubograph stats --store DIR [--json]` prints counts by label and relationship type and the `:Meta` node.
- `ubograph.store`: `Store.open` (read-only by default), `Store.from_snapshot_memory`, `query` (named file plus validated
  `$$DEPTH$$` / `$$LABEL_A$$` / `$$LABEL_B$$` tokens), `run_cypher` (row cap, plain JSON-able values), `meta`, `build_store`,
  `store_counts`. One worker thread owns the connection, so any thread may call a store.
- `cypher/schema.cypher` and `cypher/load/{Company,Entity,Person,CONTROLS,MAYBE_SAME,OFFICER_OF,Meta}.cypher`.
- `docs/STORE.md`: layout, build steps, files on disk, and the verdict for 21 Relate 1.0.1 probes (all work, no fallback needed).
- `tests/test_relate_features.py` (the probes) and `tests/test_store_build.py` (build, `:Meta`, search, failure paths, copy,
  threads, tokens, CLI).
### Added (S0 product name)
- `ubograph.config.PRODUCT_NAME = "VEIL on Relate"` is the single source of the product name (final name; it replaces the working
  name "Relate VEIL"), mirrored in `contracts/product.json` for the TS side. Tests keep the two equal and fail if either name
  appears in any other file outside `tests/*.py` (allow-list: `config.py`, `contracts/product.json`, this file). The scan is not
  case sensitive, accepts any separator or none between the words (space, hyphen, dash, underscore, no-break space, line break),
  ignores a match with a letter touching either end ("unveil on related work" is fine), and still catches the old working name.
  A tracked file the scan cannot read now fails the test instead of being skipped.

### Fixed (S0 security review)
- `tools/check_secrets.py` scans every index blob and every worktree file in chunks and never skips by size. Anything it cannot
  read is listed as UNSCANNED and the exit code is non-zero (1 key found, 3 unscanned, 2 not a git repo). A key held in a file
  name is detected and the path is withheld. Output labels are `staged:<path>` and `worktree:<path>`.
- The snapshot reader caps gzip inflation per file (manifest rows x 16 KiB, hard maximum now 256 MiB; the stream also stops past rows + 1 newlines, and lines are decoded one at a time), so a decompression bomb raises
  `SnapshotError` instead of exhausting memory. Corrupt or truncated gzip is also a `SnapshotError`.

### Fixed (S0-sec-fix, review findings)
- The product-name test lists files with `git ls-files --cached --others --exclude-standard`, so ignored paths such as `.factory/`
  and build output are no longer scanned (a tracked file holding the name still fails). It walks the tree only without git.
- `tools/check_secrets.py` refuses (exit 2) a `--root` that is not the repository top level, instead of scanning a subdirectory
  and printing clean. It also searches the UTF-16LE and UTF-16BE form of each key (a UTF-8 BOM already matches), runs every git
  call with `GIT_NO_REPLACE_OBJECTS=1` so `git replace` cannot hide a staged blob, and says "patterns only, no key values
  loaded" when no key value was available.
- The snapshot reader counts newlines while inflating a `.gz` and refuses more than rows + 1, returns the buffer without a copy,
  decodes line by line (invalid UTF-8 is a `SnapshotError`), and the hard maximum per file is 256 MiB.
### Added (S1a, data rules)
- `bulk/natures.py`: the 80 public PSC nature-of-control strings (and any new one) map to strength 0 to 3, bands and `held_via`.
  The base sets band and strength, suffixes only set `held_via`, matching is whole-string, unknown bases map to `other` and are counted.
- `bulk/registers.py` with `data/{uk_names,cd_ot,foreign_countries,uk_registers}.csv`: country class of a corporate owner
  (`uk`, `cd_ot`, `foreign`, `unknown`). Whole phrase only, country first, register place read only when the country is missing,
  placeholders count as missing, nothing is guessed.
- `bulk/statements.py`: the 18 public PSC statement codes, unknown codes to `other`, and the UNDISCLOSED set.
- `bulk/roles.py` with `data/officer_roles.csv`: Companies House `officer_role` to role class, corporate and nominee.
- `privacy.verify_public` and `ubograph verify-public <dir> [--no-strict]`: checks a snapshot for D-09 violations (extra Person key,
  Person with a number of relationships other than one, named Entity without a number, officer Entity without a number that has
  other than one relationship, strings pointing at `/officers/` or appointments, a real snapshot that git does not ignore,
  counts-mode leaks, dangling endpoints, hash mismatch). Messages never contain a row value.
- `data/pins.csv`: header only, the owner chooses the pinned companies.

### Fixed (S1a review)
- `verify-public` fails on any file in the snapshot folder that the manifest does not name (`files.unlisted`), so a stale
  `nodes/Person.jsonl` next to a gz build, or a debug file, can no longer ship unchecked.
- `registers.is_real_number()`: `N/A`, `NA`, `NONE`, `UNKNOWN`, `-`, `0`, all-zero and blank text are not registration numbers.
  `verify-public` uses it, so a filler number no longer lets a person-shaped name ship. S1c imports the same function.
- `verify-public` messages never repeat a row or manifest value: an id is printed only when it has the contract shape (else
  `line N`), manifest format and path values are not repeated, unknown key names are counted not named.
- An officer Entity with no number must hold exactly one OFFICER_OF and nothing else. Duplicate ids (in a file, or across files) are caught.
- PSC statements: a `-partnership` variant maps like its base and is UNDISCLOSED when its base is (the two partnership forms that were
  missing, `psc-exists-but-not-identified-partnership` and `psc-details-not-confirmed-partnership`, are now known). Codes not yet seen in
  real data are listed in `statements.UNVERIFIED`.
- LLP natures: right to share surplus assets of an LLP reads as owning shares in the same band, and right to appoint or remove members
  reads as appoint directors, so no LLP nature has strength 0 where its company twin has none.
- Officer roles: the EEIG manager roles are `manager-of-an-eeig` and `corporate-manager-of-an-eeig` (public Companies House
  enumerations); the two corporate partner roles are added.
- A bare string passed to `map_statements`, `is_undisclosed` or `edge_from_natures` is one value, not a list of characters.

### Fixed (S1a second fix)
- PSC statements: `information-not-provided-for-at-least-one-beneficial-owner` is accepted (outside the design's 18) and UNDISCLOSED;
  it is listed in `UNVERIFIED` until real data shows it. Overseas-entity `change-...` and `no-change-...` codes stay `other` and are counted.
- Natures: partnership `part-right-to-share-surplus-assets-<band>` is the shares band, `right-to-appoint-and-remove-person` is appoint
  directors (strength 1), and overseas-entity "more than 25 percent" holders are strength 1 (lowest share or vote band as the 25 percent
  floor). Only the four `registered-owner-as-nominee-*` bases stay at strength 0.
- `verify-public`: a Person's display must match its kind (`person.display`): controllers "Person A", protected "Protected person",
  officers "Director A", "Secretary A", "Member A", "Manager A" or "Officer A".

### Fixed (S1d review, should-fix items)
- `Store`: work is submitted to the worker thread under the lock, so `close` racing with a call can no longer produce a raw
  Relate or executor error (only `StoreError("the store is closed")`). A call or `close` from the worker thread itself raises
  `StoreError` instead of deadlocking.
- `build_store` now cleans up after killed builds: it removes `.tmp-<name>-*` and `.old-<name>-*` of any dead process (not only its
  own pid), and `recover_store` puts the previous store back when only `.old-<name>-<pid>` is left. `Store.open` on a missing store
  names a leftover `.old-` folder. Request to the S0 owner: add `/store/.old-*/` to `.gitignore`.
- The build compares `:Meta.manifest_sha256` with the snapshot's and fails if the manifest changes while it is read. A Relate error
  during the load is a `StoreError` (exit 1, one line) instead of a traceback.
- `tri` vectors are built per batch (Python peak for the node rows 5 MB instead of 148 MB on a synthetic 45k build; whole-build max RSS 520 MB).
- Tests: the two-process probe now runs on a built store with both search indexes, proves the overlap with a file handshake and fails
  without it; new probes `limit_param`, `cycle_same_var`, `null_order_last`; the read-only guarantee is pinned for every kind of write
  and for "no file changes"; the restore path, stale-leftover cleanup and the nested-call guard are covered; a source scan keeps writers
  out of `src/` outside `store.py`.
- `docs/STORE.md`: the load order the WASM loader must copy (relationships in the same order as Python), leftovers, and a note to close
  any process using the store before `build-store --overwrite`.

### Fixed (S0 second review)
- The stub test no longer lists functions: a source scan asserts that every function raising `NotImplementedError` carries
  `@stub` and every `@stub` function raises it. It stays true when zero stubs remain, and an empty stub registry is no longer an
  error. No lane edits an S0 test to implement a stub.
- `.gitattributes` pins `setup`, `Makefile`, `LICENSE` and `*.sh` to LF, so a Windows checkout cannot break `#!/bin/sh`.
- `contracts/replay.schema.json`: the `arm` enum gains `explore` (an unknown arm still fails).
- Tests pin the integer rule on the JSON Schema side too: a strict Python validator rejects `5.0` where an int is required,
  like pydantic strict mode. Plain JSON Schema (and JS) cannot tell `5.0` from `5`; a test pins that known one-way limit.

### Fixed (S0 review)
- Snapshot reader splits files on `\n` only (it split on U+0085, U+2028 and U+2029 too, so a name holding one was written as one
  line and read as two), requires the final newline and refuses a carriage return.
- `.gitattributes` marks `snapshots/`, `contracts/`, `runs/`, `eval/` and `tests/expected/` as `-text`, so a Windows checkout
  (`core.autocrlf=true`) cannot rewrite line endings and break the sha256 values and byte-exact goldens.
- Tool argument models are strict (no coercion: `"5"`, `5.0` and `true` are refused where an int is expected, so Python and the
  TS runner agree). `submit_answer` is bounded (`layers` 0 to 64, text and list size caps); `read_cypher.statement` is bounded.
- "Drop combining marks" is now pinned: every code point of Unicode category M, from `contracts/combining_marks.json`
  (generated by `tools/gen_combining_marks.py`, read by Python and by the TS port). Six new trigram vectors cover marks with
  combining class 0 (U+0903, U+20DD) and astral marks.
- Stubs carry `@stub` (`ubograph.stubs`); the stub tests and the CLI exit-3 test are table-driven from that registry, so a lane
  removes the decorator in its own file and no S0 test line changes.
- Uncaught exceptions on the main thread outside `cli.main` and in worker threads print through the redaction guard
  (`sys.excepthook` and `threading.excepthook`, installed and restored by `install_log_redaction`).
- MCP key rule (option A): `config.forbid_reveal()`, `config.reveal_calls()` and the `no_outbound_calls` test fixture let S2d prove
  that the server never reveals, returns or sends a key. The lazy guard is unchanged.
- README links the official site, https://relatedb.ai (docs https://relatedb.ai/docs/).
- `tiny_answers.json`: the `owners_of` no-rows case for C20 carries `statements`.
- `replay.schema.json`: `usage.cache_write_tokens` is allowed (optional).
- `ch_api.USER_AGENT = "Mozilla/5.0"` constant.
- Tests: `normalize_question` is idempotent (every code point).

### Added (S0: contracts and skeleton)
- Project skeleton: `pyproject.toml` (Python 3.11+, `relate-db==1.0.1` pinned, exact pins for the other direct dependencies),
  `requirements.lock`, `Makefile`, `setup` script, `LICENSE` (MIT), `README.md`, `.gitignore`, `.gitattributes`, `.env.example`.
- `ubograph.config`: data directory (`UBOGRAPH_DATA_DIR`, default `~/relate-data`, outside the repo), `.env` reader, key and
  setting resolution (environment, then `.env`, then for the Companies House key a key file), `SecretKey` wrapper that never
  shows its value, `redact`, `assert_clean`, `SecretLeak`, log redaction.
- `ubograph.canonical`: canonical JSON and digests, with `contracts/canonical_vectors.json` (20 cases plus refusals).
- `ubograph.names`: `norm`, `tri_vec` (signed hashed trigram vector), `normalize_question`, with
  `contracts/trigram_vectors.json` and `contracts/question_vectors.json`.
- `ubograph.snapshot`: snapshot directory writer, reader and validator (exact keys, sorted ids, sha256 and counts, officers
  block, `OFFICER_OF`), and the contract schemas `contracts/{snapshot,envelope,replay}.schema.json`.
- The invented `tiny` graph (34 companies, 5 entities, 6 persons, officers) as `snapshots/tiny/`, built by
  `ubograph.fixtures.tiny`, and the answers table `tests/expected/tiny_answers.json`.
- CLI dispatch table for all 15 commands (`fetch`, `stage`, `presets`, `fetch-officers`, `export`, `verify-public`, `build-store`,
  `stats`, `tool`, `ask`, `replay`, `eval`, `mcp`, `golden`, `setup`); handlers are stubs that exit 3 with "not implemented yet".
- Stubs with final signatures: `store`, `tools` (registry, argument models), `commands`, `bulk/commands`, `bulk/officers`,
  `privacy`, `ch_api`, `door`, `keys`, `setup_cmd`.
- `tools/check_secrets.py` and `make check-secrets`: scan what would be committed for key values (paths only, never values).
- Test suite with isolation (`tests/conftest.py`: tmp `HOME`, data directory and `.env`; canary keys planted in every test; a
  session-end scan fails the run if a canary form lands in a written file).

// Words on the cards. What the contract already words (verdicts, Cypher lines, list cut, bands) is read from
// contracts/ui_text.json. The few labels it does not hold yet live here, in one place, so they can move into the
// contract (and through the voice guide, S3v) without touching a component. Plain English, short sentences.
import uiText from '../../../contracts/ui_text.json';

export const T = {
  claims: uiText.claims,
  // a played worked example was written by hand on an earlier small example set: no register backs it, so its chips say so (FX0f)
  claimsRecorded: uiText.claims_recorded,
  cypher: uiText.cypher,
  badges: uiText.badges,
  bands: uiText.bands,
  // labels not in ui_text.json yet (request in the S3c report)
  source: 'Source',
  checkedAgainst: 'Checked against',
  noSource: 'No source recorded',
  noFacts: 'No fact in this answer was listed with a source.',
  cut: 'Part of the result is shown.',
  showOnGraph: 'Show on graph',
  showProof: 'Show proof',
  // No control uses these two any more (the Cypher is always shown, owner E8). They stay so tests/test_voice.py, which pins
  // "Show Cypher" in this file, keeps passing; the contract keeps both values (additive only).
  showCypher: 'Show Cypher',
  hideCypher: 'Hide Cypher',
  copied: 'Copied',
  copyFailed: 'Could not copy',
  // Every shipped card uses the fictional demo wording; no source-specific branch remains.
  uboKickerDemo: uiText.genui.owners_kicker_demo,
  connectedKickerDemo: uiText.genui.connected_kicker_demo,
  // a replay (a hand-written worked example) was made on an earlier small example set, not on the data the page draws (FX0d): its twins say so
  uboKickerRecorded: uiText.genui.owners_kicker_recorded,
  connectedKickerRecorded: uiText.genui.connected_kicker_recorded,
  // AI-T2c: the one reason line under a "connected" kicker, from the contract's register_test words (genui/psc.ts registerTest)
  registerReason: uiText.register_test.lines,
  effectiveDemo: 'Effective control, from the control bands',
  rangeNoteDemo: 'a range from the bands, not an exact figure',
  // the Landing shows an example, not the visitor's own question (ruling T7): its chips read differently
  badgeTargetLanding: 'Asked about',
  badgeTopOwner: 'Top owner',
  // plain names for the query behind a card, never a raw tool name (ruling T7); the fixture door adds "demo data"
  sourceOwnersQuery: 'the owners query',
  sourceOtherQuery: 'the query',
  sourceDemo: 'demo data',
  sourceRecorded: 'an earlier small example set',
  copyCypher: 'Copy Cypher',
  link: 'link',
  links: 'links',
  topFirst: 'top first',
  unknownPart: 'This part of the answer could not be shown.',
  sortBy: 'Sort by',
  zoomTo: 'Zoom to',
  noRows: 'No rows.',
  originNames: { typed: 'fixed query', agent: 'fixed query', translator: 'translated', user: 'yours' } as Record<string, string>,
} as const;

export const fill = (tpl: string, vars: Record<string, string | number>): string =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));

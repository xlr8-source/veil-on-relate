// OWNER-1041: the 12 model-composed gallery specs (types 01, 02, 03, 04, 06 and 11, on the demo file and on the uploaded file), then the two chart specs (type 13), as the model writes them (a JSON text).
// The page-built types (05, 07, 08, 09, 10, 12) write no spec. Imported by specCards.test.ts (size) and bind.cards.test.ts (they bind).
export const GALLERY_SPECS: string[] = [
  // 01 lookup
  JSON.stringify({ v: 1, lead: { t: 'Lark Labs Ltd was incorporated on {0}.', s: ['r2.profile.incorporated'] }, blocks: [{ k: 'facts', r: 'r2' }] }),
  JSON.stringify({ v: 1, lead: { t: 'Tarnholt Marine Group Plc was incorporated on {0}.', s: ['r2.profile.incorporated'] }, blocks: [{ k: 'facts', r: 'r2' }] }),
  // 02 who controls, and 11 French (the same card)
  JSON.stringify({ v: 1, lead: { t: 'Brindle Property Ltd is controlled by {0}.', s: ['r2.1.who'] }, saved: 'r2' }),
  JSON.stringify({ v: 1, lead: { t: 'Dunmarrow Freight Ltd is controlled by {0}.', s: ['r2.1.who'] }, saved: 'r2' }),
  JSON.stringify({ v: 1, lead: { t: 'Brindle Property Ltd is controlled by {0}.', s: ['r2.1.who'] }, saved: 'r2', graph: { do: 'highlight', r: 'r2' } }),
  JSON.stringify({ v: 1, lead: { t: 'Dunmarrow Freight Ltd is controlled by {0}.', s: ['r2.1.who'] }, saved: 'r2', graph: { do: 'highlight', r: 'r2' } }),
  // 03 compare
  JSON.stringify({ v: 1, lead: { t: 'Here is how Lark Labs Ltd and Pine Health Ltd compare.', s: [] }, blocks: [{ k: 'compare', a: 'r3', b: 'r4' }] }),
  JSON.stringify({ v: 1, lead: { t: 'Here is how Dunmarrow Freight Ltd and Harnsey Freight Ltd compare.', s: [] }, blocks: [{ k: 'compare', a: 'r3', b: 'r4' }] }),
  // 04 count and rank
  JSON.stringify({ v: 1, lead: { t: '{0} holds the most companies, with {1}.', s: ['r1.1.name', 'r1.1.held'] }, blocks: [{ k: 'stat', v: 'r1.total', label: 'owners ranked' }, { k: 'ranked', r: 'r1', name: 'name', value: 'held', top: 10 }] }),
  JSON.stringify({ v: 1, lead: { t: '{0} holds the most companies, with {1}.', s: ['r1.1.name', 'r1.1.held'] }, blocks: [{ k: 'stat', v: 'r1.total', label: 'owners ranked' }, { k: 'ranked', r: 'r1', name: 'name', value: 'held', top: 10 }] }),
  // 06 person end
  JSON.stringify({ v: 1, lead: { t: 'Ostrel B. holds {0} companies.', s: ['r2.total'] }, blocks: [{ k: 'owner', r: 'r2' }] }),
  JSON.stringify({ v: 1, lead: { t: 'Dunvarrow M. holds {0} companies.', s: ['r2.total'] }, blocks: [{ k: 'owner', r: 'r2' }] }),
  // 13 chart (OWNER-1041 ADD2 chart): C01 on the demo (counts, with Others) and C08 on the uploaded file (shares), the specs of the gallery fixture
  JSON.stringify({ v: 1, lead: { t: '{0} holds the most companies from outside the UK: {1}.', s: ['r1.1.group', 'r1.1.companies'] }, blocks: [{ k: 'bars', r: 'r1' }] }),
  JSON.stringify({ v: 1, lead: { t: '{0} is the most common filed status in this file, with {1} companies.', s: ['r1.1.group', 'r1.1.companies'] }, blocks: [{ k: 'bars', r: 'r1', as: 'share' }] }),
];


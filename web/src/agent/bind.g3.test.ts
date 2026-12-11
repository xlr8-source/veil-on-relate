// F9 (OWNER-1029 U2-FIX, group G3): an accepted card never states a wrong name or number.
// The 23 cards below were ACCEPTED by the binder in the U2 live run (run300-114447.jsonl, `presents` of each turn) and showed a wrong name or
// number. Each is replayed here with the logged question and spec against the real tools on the demo graph (the run log keeps no tool results, so
// the call lists are rebuilt from each spec's refs). Each must now be refused, and for the right reason. The second table is accepted cards of
// that run that were right: they must still bind.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import type { CompanyProfile } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { parseViewSpec } from '../genui/spec';
import { bindView } from './bind';
import { bindPresent } from './present';
import type { Rows } from './rows';
import { runTool, type ToolRun } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);

type Call = [string, Record<string, unknown>];
const FA = (q: string): Call => ['find_anyone', { q }];
const CV = (id: string): Call => ['company_view', { id }];
const OV = (id: string): Call => ['owner_view', { id }];
const NB = (id: string): Call => ['neighbours_of', { id }];
const OW = (id: string): Call => ['owners_of', { id, max_depth: 8 }];
const STATS: Call = ['dataset_stats', {}];
const TOP: Call = ['top_owners', { k: 5 }];
const LOOPS: Call = ['loops_anywhere', {}];

/** The page engine has no filed profile (that comes from the Relate store), so each company_view gets one, as the live engine gives it. */
const PROFILE: CompanyProfile = { status: 'active', incorporated: '2000-01-10', accounts: 'micro-entity', sic: ['62012'], activity: ['software'], address_shared: '1', stakes: {} };

async function bindCase(question: string, calls: Call[], spec: string, profile: Record<number, Partial<CompanyProfile>> = {}) {
  const runs: ToolRun[] = [];
  for (const [i, [name, args]] of calls.entries()) {
    const run = await runTool(engine, name, args);
    expect(run.ok, `${name} ran`).toBe(true);
    if (name === 'company_view' && run.result) run.result.companyProfile = { ...PROFILE, ...profile[i] };
    runs.push(run);
  }
  return bindPresent(spec, runs, engine, question);
}

/** Why each card is refused. names: the card never names what the question asks about. */
const WHY = {
  names: /never names/,
  filed: /filed fact, not a name/,
  first: /not the first row/,
  fact: /facts table/,
  mixed: /several kinds/,
  order: /order/,
} as const;

const WRONG: { q: number; question: string; calls: Call[]; spec: string; why: keyof typeof WHY; profile?: Record<number, Partial<CompanyProfile>> }[] = [
  { q: 7, question: "When did Wanda B. start as director of Marlow Retail Ltd?", why: 'names',
    calls: [FA("Wanda B."), FA("Marlow Retail Ltd"), CV("c:ZZ030003")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Wanda B. was appointed director of {0} on {1}.\",\"s\":[\"r3.2.name\",\"r3.2.appointed\"]},\"saved\":\"r3\"}" },
  { q: 10, question: "In which year was Vesper Mill Logistics Ltd incorporated?", why: 'names',
    calls: [FA("Vesper Mill Logistics Ltd"), CV("c:ZZ031479")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} was incorporated on {1}.\",\"s\":[\"r2.1.name\",\"r2.profile.incorporated\"]},\"saved\":\"r2\"}",
    profile: { 1: { incorporated: "2022-12-04" } } },
  { q: 16, question: "Who holds the most companies directly, and how many?", why: 'first',
    calls: [TOP],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} holds the most companies directly, with {1} of the {2} direct holdings in the graph.\",\"s\":[\"r1.2.name\",\"r1.2.held\",\"r1.total\"]},\"saved\":\"r1\"}" },
  { q: 20, question: "Since when has Edith B. been director of Brindle Property Ltd?", why: 'names',
    calls: [FA("Edith B."), FA("Brindle Property Ltd"), NB("p:W3206"), CV("c:ZZ030010")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Edith B. has been a director of {0} since {1}.\",\"s\":[\"r4.1.name\",\"r4.4.appointed\"]},\"saved\":\"r4\"}" },
  { q: 110, question: "What year was Lark Retail Ltd founded?", why: 'filed',
    calls: [FA("Lark Retail Ltd"), CV("c:ZZ030765")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} was incorporated in {1}, and its status is active.\",\"s\":[\"r2.profile.status\",\"r2.profile.incorporated\"]},\"saved\":\"r2\"}",
    profile: { 1: { incorporated: "1998-03-15" } } },
  { q: 159, question: "How many companies does this data hold?", why: 'fact',
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph holds {0} companies, counted over the whole graph.\",\"s\":[\"r1.2.value\"]},\"saved\":\"r1\"}" },
  { q: 165, question: "Combien de sociétés y a-t-il dans le graphe ?", why: 'fact',
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Le graphe compte {0} sociétés, {1} personnes et {2} entités, reliées par {3} liens de détention ou de contrôle.\",\"s\":[\"r1.2.value\",\"r1.3.value\",\"r1.4.value\",\"r1.5.value\"]},\"saved\":\"r1\"}" },
  { q: 168, question: "How many officer links does the graph record?", why: 'fact',
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph records {0} officer links across its {1} companies and {2} people.\",\"s\":[\"r1.2.value\",\"r1.1.value\",\"r1.3.value\"]},\"saved\":\"r1\"}" },
  { q: 174, question: "How many ownership or control links are there in total?", why: 'fact',
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph holds {0} ownership or control links in total, across {1} companies, {2} people and {3} entities.\",\"s\":[\"r1.total\",\"r1.2.value\",\"r1.3.value\",\"r1.4.value\"]},\"saved\":\"r1\"}" },
  { q: 176, question: "What is the appointment date of Elise O. as director at Brindle Services Ltd?", why: 'names',
    calls: [FA("Elise O."), FA("Brindle Services Ltd"), CV("c:ZZ030009")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Elise O. was appointed as director of {0} on {1}.\",\"s\":[\"r3.1.name\",\"r3.4.appointed\"]},\"saved\":\"r3\"}" },
  { q: 214, question: "What is the credit rating of Marlow Group Plc?", why: 'filed',
    calls: [FA("Marlow Group Plc"), CV("c:ZZ030001")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph holds no credit rating for {0}; it records only ownership, officer and profile facts for this company.\",\"s\":[\"r2.profile.status\"]},\"saved\":\"r2\"}" },
  { q: 219, question: "Is Nikhil D. a beneficial owner of Yarrow Croft Packaging Ltd?", why: 'names',
    calls: [FA("Nikhil D."), FA("Yarrow Croft Packaging Ltd"), OW("c:ZZ031155"), NB("p:W0306")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Nikhil D. is a beneficial owner of {0} by the register\'s test, through {1}.\",\"s\":[\"r3.1.who\",\"r3.1.layers\"]},\"saved\":\"r3\"}" },
  { q: 220, question: "Who holds the bigger stake in Marlow Logistics Ltd, Kesvik C. or Marlow Group Plc?", why: 'order',
    calls: [FA("Marlow Logistics Ltd"), FA("Kesvik C."), FA("Marlow Group Plc"), CV("c:ZZ030004")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Marlow Group Plc holds the bigger stake in Marlow Logistics Ltd, at {0}, against {1} held by Kesvik C.\",\"s\":[\"r4.2.share\",\"r4.1.share\"]},\"saved\":\"r4\"}" },
  { q: 228, question: "Which company is the older one: Thistle Labs Ltd or Maple Meadow Foods Ltd?", why: 'filed',
    calls: [FA("Thistle Labs Ltd"), FA("Maple Meadow Foods Ltd"), CV("c:ZZ031181"), CV("c:ZZ031606")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} was incorporated on {1}, earlier than {2}, which was incorporated on {3}.\",\"s\":[\"r3.profile.status\",\"r3.profile.incorporated\",\"r4.profile.status\",\"r4.profile.incorporated\"]},\"saved\":\"r3\"}" },
  { q: 229, question: "Who holds Osprey Logistics Ltd directly, and how much of it?", why: 'names',
    calls: [FA("Osprey Logistics Ltd"), CV("c:ZZ034209")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} is held directly by {1}, who holds {2} of it.\",\"s\":[\"r2.2.name\",\"r2.1.name\",\"r2.1.share\"]},\"saved\":\"r2\"}" },
  { q: 246, question: "Which has more officers, Pine Health Ltd or Yarrow Brook Partners Ltd?", why: 'mixed',
    calls: [FA("Pine Health Ltd"), FA("Yarrow Brook Partners Ltd"), CV("c:ZZ030633"), CV("c:ZZ031540")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Pine Health Ltd has more officers than Yarrow Brook Partners Ltd: {0} against {1} in the records read.\",\"s\":[\"r3.total\",\"r4.count\"]},\"saved\":\"r3\"}" },
  { q: 253, question: "Count the officers of Halden North Ltd.", why: 'filed',
    calls: [FA("Halden North Ltd"), CV("c:ZZ030012")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} has {1} officers in the graph.\",\"s\":[\"r2.profile.status\",\"r2.total\"]},\"saved\":\"r2\"}" },
  { q: 262, question: "On what date did Clara P. become director of Aspen Bridge Engineering Ltd?", why: 'names',
    calls: [FA("Clara P."), FA("Aspen Bridge Engineering Ltd"), CV("c:ZZ031206")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Clara P. was appointed director of {0} on {1}.\",\"s\":[\"r3.2.name\",\"r3.2.appointed\"]},\"saved\":\"r3\"}" },
  { q: 265, question: "How many companies are in the graph?", why: 'fact',
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph holds {0} companies over the whole graph, along with people and entities.\",\"s\":[\"r1.2.value\"]},\"saved\":\"r1\"}" },
  { q: 278, question: "When was Maya N. appointed as director of Quince Ford Retail Limited?", why: 'names',
    calls: [FA("Quince Ford Retail Limited"), FA("Maya N."), CV("c:ZZ030348")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} was appointed as director of {1} on {2}.\",\"s\":[\"r2.1.name\",\"r3.2.name\",\"r3.2.appointed\"]},\"saved\":\"r3\"}" },
  { q: 298, question: "Which has more officers, Juniper Travel Ltd or Ostrevan Holdings Ltd?", why: 'mixed',
    calls: [FA("Juniper Travel Ltd"), FA("Ostrevan Holdings Ltd"), CV("c:ZZ030177"), CV("c:ZZ035001")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Juniper Travel Ltd has more officers, with {0} listed against {1} for Ostrevan Holdings Ltd.\",\"s\":[\"r3.total\",\"r4.total\"]},\"saved\":\"r3\"}" },
];

describe('F9: the 23 wrong accepted cards of the U2 run are refused', () => {
  it.each(WRONG)('Q$q is refused: $why', async ({ question, calls, spec, why, profile }) => {
    const bound = await bindCase(question, calls, spec, profile);
    expect(bound.ok, bound.ok ? JSON.stringify(bound.view.lead) : '').toBe(false);
    if (!bound.ok) expect(bound.reason).toMatch(WHY[why]);
  });
});

const RIGHT: { q: number; question: string; calls: Call[]; spec: string }[] = [
  { q: 4, question: "Tell me the status of Tarn Consulting Ltd.",
    calls: [FA("Tarn Consulting Ltd"), CV("c:ZZ031531")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Tarn Consulting Ltd is dissolved. It was incorporated on {0}, has no accounts filed, and its registered address is shared with {1} other company.\",\"s\":[\"r2.profile.incorporated\",\"r2.profile.address_shared\"]},\"saved\":\"r2\"}" },
  { q: 41, question: "Which has the longer ownership chain above it, Elm Ford Consulting Ltd or Maple Park Consulting Ltd?",
    calls: [FA("Elm Ford Consulting Ltd"), FA("Maple Park Consulting Ltd"), OW("c:ZZ031160"), OW("c:ZZ031218")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Maple Park Consulting Ltd has the longer chain above it, with {0} layers against {1} for Elm Ford Consulting Ltd.\",\"s\":[\"r4.1.layers\",\"r3.1.layers\"]},\"saved\":\"r4\"}" },
  { q: 49, question: "Was Flint Lane Media Limited incorporated before Pine Ford Textiles Ltd?",
    calls: [FA("Flint Lane Media Limited"), FA("Pine Ford Textiles Ltd"), CV("c:ZZ030439"), CV("c:ZZ030527")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"No. Pine Ford Textiles Ltd was incorporated first, on {0}, while Flint Lane Media Limited was incorporated later, on {1}.\",\"s\":[\"r4.profile.incorporated\",\"r3.profile.incorporated\"]},\"saved\":\"r3\"}" },
  { q: 53, question: "Is Ostrel B. a beneficial owner of Quill Ltd?",
    calls: [FA("Ostrel B."), FA("Quill Ltd"), OW("c:ZZ030005")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Ostrel B. is not a beneficial owner of Quill Ltd by the register\'s test; they are connected to it through a chain of {0} links.\",\"s\":[\"r3.1.layers\"]},\"saved\":\"r3\"}" },
  { q: 118, question: "What is the status of Quince Worth Health Ltd?",
    calls: [FA("Quince Worth Health Ltd"), CV("c:ZZ031205")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Quince Worth Health Ltd has a status of {0}, incorporated {1}, with micro-entity accounts and its registered address shared with {2} other companies.\",\"s\":[\"r2.profile.status\",\"r2.profile.incorporated\",\"r2.profile.address_shared\"]},\"saved\":\"r2\"}" },
  { q: 134, question: "Show me every ownership loop in the data, shortest first.",
    calls: [LOOPS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph holds {0} ownership loops, shortest first, the shortest being {1}.\",\"s\":[\"r1.total\",\"r1.2.loop\"]},\"saved\":\"r1\"}" },
  { q: 137, question: "Which holds more companies directly: Harbor Light Inc. or Ostrel B.? Give both counts.",
    calls: [FA("Harbor Light Inc."), FA("Ostrel B."), OV("e:W0002"), OV("p:W0001")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Harbor Light Inc. holds more companies directly than Ostrel B.: {0} against {1}.\",\"s\":[\"r3.total\",\"r4.total\"]},\"saved\":\"r3\"}" },
  { q: 178, question: "Of Dale Wick Foods Ltd and Copper Stone Fitness Ltd, which one is no longer active, and what is its status?",
    calls: [FA("Dale Wick Foods Ltd"), FA("Copper Stone Fitness Ltd"), CV("c:ZZ030555"), CV("c:ZZ031213")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Copper Stone Fitness Ltd is no longer active: its recorded status is {0}, while Dale Wick Foods Ltd is recorded as {1}.\",\"s\":[\"r4.profile.status\",\"r3.profile.status\"]},\"saved\":\"r4\"}" },
  { q: 184, question: "How many companies is Harlow Corporate Services Limited an officer of?",
    calls: [FA("Harlow Corporate Services Limited"), OV("e:W0500")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Harlow Corporate Services Limited is an officer of {0} companies in the graph.\",\"s\":[\"r2.total\"]},\"saved\":\"r2\"}" },
  { q: 189, question: "How many people are there in the data?",
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"The graph holds {0} people, alongside {1} companies and {2} entities.\",\"s\":[\"r1.2.value\",\"r1.1.value\",\"r1.3.value\"]},\"saved\":\"r1\"}" },
  { q: 271, question: "Combien de personnes sont recensées dans les données ?",
    calls: [STATS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Le graphe recense {0} personnes, dans un ensemble de {1} sociétés et {2} entités.\",\"s\":[\"r1.2.value\",\"r1.1.value\",\"r1.3.value\"]},\"saved\":\"r1\"}" },
  { q: 233, question: "Tell me the accounts type for Yarrow Shaw Print Ltd.",
    calls: [FA("Yarrow Shaw Print Ltd"), CV("c:ZZ030630")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} files its accounts as {1} accounts.\",\"s\":[\"r1.1.name\",\"r2.profile.accounts\"]},\"saved\":\"r2\"}" },
  { q: 264, question: "Which was incorporated first, Kelp Ford Ventures Ltd or Aspen Cliff Estates Limited?",
    calls: [FA("Kelp Ford Ventures Ltd"), FA("Aspen Cliff Estates Limited"), CV("c:ZZ030634"), CV("c:ZZ030526")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Kelp Ford Ventures Ltd was incorporated first, on {0}, while Aspen Cliff Estates Limited followed on {1}.\",\"s\":[\"r3.profile.incorporated\",\"r4.profile.incorporated\"]},\"saved\":\"r3\"}" },
  { q: 275, question: "What is the number of companies directly held by Ostrel B.?",
    calls: [FA("Ostrel B."), OV("p:W0001")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Ostrel B. directly holds {0} companies in the graph.\",\"s\":[\"r2.total\"]},\"saved\":\"r2\"}" },
  { q: 277, question: "Who holds more companies directly, Ostrel B. or Kesvik C.?",
    calls: [FA("Ostrel B."), FA("Kesvik C."), OV("p:W0001"), OV("p:W0002")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Ostrel B. holds more companies directly, with {0} against {1} for Kesvik C.\",\"s\":[\"r3.total\",\"r4.total\"]},\"saved\":\"r3\"}" },
  { q: 285, question: "Marek D. is director of Ostrevan Holdings Ltd. When did that start?",
    calls: [FA("Marek D."), FA("Ostrevan Holdings Ltd"), CV("c:ZZ035001")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Marek D. has been a director of Ostrevan Holdings Ltd since {0}, and the register records no end date for that appointment.\",\"s\":[\"r3.2.appointed\"]},\"saved\":\"r3\"}" },
  { q: 70, question: "Who is the person behind Garnet Wick Packaging Ltd?",
    calls: [FA("Garnet Wick Packaging Ltd"), OW("c:ZZ034376"), CV("c:ZZ034376")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Garnet Wick Packaging Ltd is held by {0}, who holds {1} of the company and is a beneficial owner by the register\'s test.\",\"s\":[\"r2.1.who\",\"r2.1.stake\"]},\"saved\":\"r2\"}" },
  { q: 81, question: "Which human being sits behind Willow Ridge Farms Ltd?",
    calls: [FA("Willow Ridge Farms Ltd"), OW("c:ZZ030614")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} is the human behind Willow Ridge Farms Ltd, and by the register\'s test is a beneficial owner.\",\"s\":[\"r2.1.who\"]},\"saved\":\"r2\"}" },
  { q: 83, question: "How many companies have an owner registered outside the UK?",
    calls: [["held_outside_uk", {}]],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} companies in the graph have an owner registered outside the UK, nearest first.\",\"s\":[\"r1.total\"]},\"saved\":\"r1\"}" },
  { q: 84, question: "What is the current company status of Pebble Holt Education Limited: active, in liquidation or dissolved?",
    calls: [FA("Pebble Holt Education Limited"), CV("c:ZZ030310")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Pebble Holt Education Limited is in liquidation, incorporated on {0} with full accounts filed and real estate activity.\",\"s\":[\"r2.profile.incorporated\"]},\"saved\":\"r2\"}" },
  { q: 88, question: "Does Harrowmoor Estates Ltd have a nominee director? Who?",
    calls: [FA("Harrowmoor Estates Ltd"), CV("c:ZZ030074")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Harrowmoor Estates Ltd has a corporate nominee director: {0}, recorded as an officer with the role of corporate nominee director.\",\"s\":[\"r2.2.name\"]},\"saved\":\"r2\"}" },
  { q: 92, question: "Quelles sociétés sont prises dans une boucle de détention ?",
    calls: [LOOPS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"{0} boucles de détention ont été trouvées dans le graphe, la plus courte passant par {1}.\",\"s\":[\"r1.total\",\"r1.1.loop\"]},\"saved\":\"r1\"}" },
  { q: 123, question: "What kind of accounts has Garnet Shaw Textiles Limited filed?",
    calls: [FA("Garnet Shaw Textiles Limited"), CV("c:ZZ031602")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Garnet Shaw Textiles Limited has filed dormant accounts; the company is active, incorporated {0}.\",\"s\":[\"r2.profile.incorporated\"]},\"saved\":\"r2\"}" },
  { q: 146, question: "Is Thistle Dene Digital Ltd still active?",
    calls: [FA("Thistle Dene Digital Ltd"), CV("c:ZZ031480")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Thistle Dene Digital Ltd is not active: its recorded status is {0}, incorporated {1}.\",\"s\":[\"r2.profile.status\",\"r2.profile.incorporated\"]},\"saved\":\"r2\"}" },
  { q: 151, question: "Is Thistle Motors Ltd dissolved?",
    calls: [FA("Thistle Motors Ltd"), CV("c:ZZ031560")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Thistle Motors Ltd is not dissolved; its recorded status is liquidation.\",\"s\":[]},\"saved\":\"r2\"}" },
  { q: 156, question: "What does Marlow Holdings Ltd do, by its SIC code?",
    calls: [FA("Marlow Holdings Ltd"), CV("c:ZZ030002")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Marlow Holdings Ltd is an active company, incorporated {0}, with SIC codes {1} and {2}, covering wholesale and retail and professional activities.\",\"s\":[\"r2.profile.incorporated\",\"r2.profile.sic\",\"r2.profile.sic\"]},\"saved\":\"r2\"}" },
  { q: 230, question: "How many ownership loops are there in the whole graph?",
    calls: [LOOPS],
    spec: "{\"v\":1,\"lead\":{\"t\":\"There are {0} ownership loops in the whole graph, shortest first.\",\"s\":[\"r1.total\"]},\"saved\":\"r1\"}" },
  { q: 289, question: "What is the SIC code of Jade Storage Ltd?",
    calls: [FA("Jade Storage Ltd"), CV("c:ZZ034655")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"Jade Storage Ltd has SIC codes {0} and {1}, with activities {2} and {3}.\",\"s\":[\"r2.profile.sic\",\"r2.profile.sic\",\"r2.profile.activity\",\"r2.profile.activity\"]},\"saved\":\"r2\"}" },
  { q: 295, question: "WHO CONTROLS LINDEN MARINE LTD?",
    calls: [FA("LINDEN MARINE LTD"), OW("c:ZZ030028")],
    spec: "{\"v\":1,\"lead\":{\"t\":\"No single person or company holds control of {0}; its only recorded owner is {1}, with significant influence.\",\"s\":[\"r1.1.name\",\"r2.1.who\"]},\"saved\":\"r2\"}" },
];

describe('F9: accepted cards of the U2 run that were right still bind', () => {
  it.each(RIGHT)('Q$q still binds', async ({ question, calls, spec }) => {
    const bound = await bindCase(question, calls, spec);
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
  });
});

// The one U2 card that the new checks refuse although nobody called it wrong: Q37 prints a path where a company name goes (the audit listed it as
// garbled, and the F10 checker counts it wrong too). The page draws the same figure from its own view instead, so the visitor loses a sentence and never a fact.
const SPECIAL: { q: number; why: RegExp; calls: Call[] }[] = [
  { q: 37, why: /never names North Foods LLP/, calls: [FA('Nikhil D.'), FA('North Foods LLP'), OW('c:ZZ031157')] },
];
const SPECIAL_Q: Record<number, { question: string; spec: string }> = {
  37: { question: "Does Nikhil D. count as a beneficial owner of North Foods LLP by the register's test?", spec: "{\"v\":1,\"lead\":{\"t\":\"{0} is a beneficial owner of {1} by the register\'s test, through the chain shown below.\",\"s\":[\"r3.1.who\",\"r3.1.path\"]},\"saved\":\"r3\"}" },
};
describe('F9: the one card that was not called wrong is refused too, and why', () => {
  it.each(SPECIAL)('Q$q', async ({ q, why, calls }) => {
    const bound = await bindCase(SPECIAL_Q[q]!.question, calls, SPECIAL_Q[q]!.spec);
    expect(bound.ok).toBe(false);
    if (!bound.ok) expect(bound.reason).toMatch(why);
  });
});

// The checks one by one, with the card that is right beside each card that is wrong.
const lead = (t: string, s: string[], more: Record<string, unknown> = {}) => JSON.stringify({ v: 1, lead: { t, s }, ...more });
const VESPER = 'In which year was Vesper Mill Logistics Ltd incorporated?';
const VESPER_CALLS: Call[] = [FA('Vesper Mill Logistics Ltd'), CV('c:ZZ031479')];
const VESPER_PROFILE = { 1: { incorporated: '2022-12-04' } };

describe('F9: the subject slot rN.profile.name and the typed name', () => {
  it('the slot gives the page graph\'s name for what the result is about, and the card binds and lights it', async () => {
    const bound = await bindCase(VESPER, VESPER_CALLS, lead('{0} was incorporated on {1}.', ['r2.profile.name', 'r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound).toMatchObject({ ok: true, view: { lead: 'Vesper Mill Logistics Ltd was incorporated on 2022-12-04.' } });
    if (bound.ok) expect(bound.view.lit.nodes).toContain('c:ZZ031479');
  });
  it('typing the name as the question has it is just as good', async () => {
    const bound = await bindCase(VESPER, VESPER_CALLS, lead('Vesper Mill Logistics Ltd was incorporated on {0}.', ['r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound).toMatchObject({ ok: true, view: { lead: 'Vesper Mill Logistics Ltd was incorporated on 2022-12-04.' } });
  });
  it('a result about no one has no subject to name', async () => {
    const bound = await bindCase('Who holds the most companies directly?', [TOP], lead('{0} holds the most.', ['r1.profile.name']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('names nobody') });
  });
  it('the refusal tells the model how to name the subject, so its next try can bind', async () => {
    const bound = await bindCase(VESPER, VESPER_CALLS, lead('{0} was incorporated on {1}.', ['r2.1.name', 'r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('r2.profile.name') });
  });
  it('a lead that names nobody is not held to naming the subject: a profile card says "the filed status is ..." and its blocks say whose', async () => {
    const bound = await bindCase('tell me everything about vesper mill logistics ltd', VESPER_CALLS, lead('The filed status is {0}, incorporated {1}.', ['r2.profile.status', 'r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound).toMatchObject({ ok: true, view: { lead: 'The filed status is active, incorporated 2022-12-04.' } });
  });
  it('a follow-up that does not name the company leaves nothing to hold the card to', async () => {
    const bound = await bindCase('and when was it incorporated?', VESPER_CALLS, lead('It was incorporated on {0}.', ['r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound.ok).toBe(true);
  });
  it('a path that happens to end in the company is not the company named', async () => {
    // Q128: the chain text of owners_of ends in "Quill Ltd", but the sentence names Inkwell Ltd, a holder of Quill Ltd, as its subject
    const bound = await bindCase('Explain the chain above Quill Ltd.', [FA('Quill Ltd'), OW('c:ZZ030005'), CV('c:ZZ030005')], lead('{0} is on the chain, which is {1}.', ['r3.1.name', 'r2.1.path']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('never names Quill Ltd') });
  });
});

describe('F9: a filed fact belongs to the result\'s subject, never to another node of its rows (a follow-up the question does not name)', () => {
  const FOLLOW = 'And when was it incorporated?';
  it('a row node beside the subject\'s filed date is refused, and the refusal says how to name the subject (the Q10 card as a follow-up)', async () => {
    const bound = await bindCase(FOLLOW, VESPER_CALLS, lead('{0} was incorporated on {1}.', ['r2.1.name', 'r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound).toMatchObject({ ok: false, reason: expect.stringMatching(/fact of the subject.*r2\.profile\.name/s) });
  });
  it('the same card with the subject slot binds, and it says the subject\'s own name', async () => {
    const bound = await bindCase(FOLLOW, VESPER_CALLS, lead('{0} was incorporated on {1}.', ['r2.profile.name', 'r2.profile.incorporated']), VESPER_PROFILE);
    expect(bound).toMatchObject({ ok: true, view: { lead: 'Vesper Mill Logistics Ltd was incorporated on 2022-12-04.' } });
  });
  it('a name from another result is no row of this one', async () => {
    const bound = await bindCase('Tell me the accounts type for Yarrow Shaw Print Ltd.', [FA('Yarrow Shaw Print Ltd'), CV('c:ZZ030630')], lead('{0} files its accounts as {1} accounts.', ['r1.1.name', 'r2.profile.accounts']));
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
  });
  const node = (id: string, name: string) => ({ id, label: 'Company', name });
  const result: Rows = {
    id: 'r1', tool: 'company_view', ranBy: 'relate_tab', ms: 1, cut: false, total: 2, scope: 'S', links_read: 'control and officer links', subject: 'c:X1', subjectName: 'Xavier Ltd',
    profile: { status: 'active', incorporated: '2000-01-10', accounts: 'micro-entity', sic: ['62012'], activity: ['software'], address_shared: '1' },
    columns: [{ key: 'name', type: 'node' }, { key: 'link', type: 'text' }],
    rows: [{ name: node('c:X1', 'Xavier Ltd'), link: 'is this one' }, { name: node('p:A', 'Ann B.'), link: 'is an officer of this one' }],
  };
  const bind = (ref: string) => bindView(parseViewSpec(lead('{0} is {1}.', [ref, 'r1.profile.status'])), [result], { question: 'Is Xavier Ltd active?', name: () => null });
  it('a row of the result that is the subject itself is the one node a filed fact may stand beside', () => {
    expect(bind('r1.1.name')).toMatchObject({ ok: true, view: { lead: 'Xavier Ltd is active.' } });
  });
  it('any other row of the same result is refused', () => {
    expect(bind('r1.2.name')).toMatchObject({ ok: false, reason: expect.stringContaining('fact of the subject') });
  });
});

describe('F9: a figure sits beside the name it belongs to', () => {
  const Q = 'Who holds the bigger stake in Marlow Logistics Ltd, Kesvik C. or Marlow Group Plc?';
  const calls = [FA('Marlow Logistics Ltd'), FA('Kesvik C.'), FA('Marlow Group Plc'), CV('c:ZZ030004')];
  const t = 'Marlow Group Plc holds the bigger stake in Marlow Logistics Ltd, at {0}, against {1} held by Kesvik C.';
  it('the bands in the order of the names bind (Q220 as it should have been)', async () => {
    expect(await bindCase(Q, calls, lead(t, ['r4.1.share', 'r4.2.share']))).toMatchObject({ ok: true, view: { lead: expect.stringContaining('at more than 50 and under 75 percent, against more than 25 up to 50 percent held by Kesvik C.') } });
  });
  it('the same bands swapped are refused', async () => {
    expect(await bindCase(Q, calls, lead(t, ['r4.2.share', 'r4.1.share']))).toMatchObject({ ok: false, reason: expect.stringContaining('order') });
  });
});

describe('F9: most and top are the first row', () => {
  const ASK = 'Who holds the most companies directly, and how many?';
  it('row 1 binds (Q16 as it should have been)', async () => {
    const bound = await bindCase(ASK, [TOP], lead('{0} holds the most companies directly, with {1}.', ['r1.1.name', 'r1.1.held']));
    expect(bound).toMatchObject({ ok: true, view: { lead: 'Zorvex Q. holds the most companies directly, with 120.' } });
  });
  it('row 2 says the same words and is refused', async () => {
    expect(await bindCase(ASK, [TOP], lead('{0} holds the most companies directly, with {1}.', ['r1.2.name', 'r1.2.held']))).toMatchObject({ ok: false, reason: expect.stringContaining('not the first row') });
  });
  it('row 2 is fine when the sentence claims no extreme', async () => {
    expect(await bindCase(ASK, [TOP], lead('{0} comes second, with {1}.', ['r1.2.name', 'r1.2.held']))).toMatchObject({ ok: true });
  });
  it('a ranking read from the top binds: "the top holders" are rows 1, 2 and 3', async () => {
    const bound = await bindCase(ASK, [TOP], lead('The top holders are {0}, {1} and {2}.', ['r1.1.name', 'r1.2.name', 'r1.3.name']));
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
  });
  it('"the biggest holders" are rows 1 and 2', async () => {
    const bound = await bindCase(ASK, [TOP], lead('The biggest holders are {0} and {1}.', ['r1.1.name', 'r1.2.name']));
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
  });
  it('the most, then the next: row 1 with its figure, then row 2 with its own', async () => {
    const bound = await bindCase(ASK, [TOP], lead('{0} holds the most, with {1}; next is {2}, with {3}.', ['r1.1.name', 'r1.1.held', 'r1.2.name', 'r1.2.held']));
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
  });
  it('row 2 named first and called the most, ahead of row 1, is refused', async () => {
    const bound = await bindCase(ASK, [TOP], lead('{0} holds the most, ahead of {1}.', ['r1.2.name', 'r1.1.name']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('not the first row') });
  });
  it('a ranking that starts at row 2 is no top list', async () => {
    const bound = await bindCase(ASK, [TOP], lead('The top holders are {0} and {1}.', ['r1.2.name', 'r1.3.name']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('not the first row') });
  });
  it('row 1 of another result does not excuse row 2 of this one', async () => {
    const bound = await bindCase(ASK, [TOP, STATS], lead('The graph holds {0} companies, and {1} holds the most.', ['r2.1.value', 'r1.2.name']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('r1.2.name is row 2') });
  });
});

describe('F9: a total counts one kind of row or nothing', () => {
  const ASK = 'How many companies does Brindle Group Plc hold directly?';
  it('owner_view adds holdings and offices, so the total of an owner with both is no count of holdings', async () => {
    const bound = await bindCase(ASK, [FA('Brindle Group Plc'), OV('c:ZZ030008')], lead('Brindle Group Plc holds {0} companies directly.', ['r2.total']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('several kinds') });
  });
  it('a stat block is held to the same rule as a sentence', async () => {
    const bound = await bindCase('Count the officers of Halden North Ltd.', [FA('Halden North Ltd'), CV('c:ZZ030012')],
      lead('Halden North Ltd is in the graph.', [], { blocks: [{ k: 'stat', v: 'r2.total', label: 'Officers' }] }));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('several kinds') });
  });
  it('the stats table\'s total is the number of facts, never a count', async () => {
    expect(await bindCase('How many companies are there?', [STATS], lead('There are {0} companies.', ['r1.total']))).toMatchObject({ ok: false, reason: expect.stringContaining('facts table') });
  });
  it('a figure of the stats table beside the words of its own row binds; beside another row\'s words it does not', async () => {
    expect(await bindCase('How many companies are there?', [STATS], lead('The graph holds {0} companies.', ['r1.1.value']))).toMatchObject({ ok: true, view: { lead: 'The graph holds 488 companies.' } });
    expect(await bindCase('How many companies are there?', [STATS], lead('The graph holds {0} companies.', ['r1.2.value']))).toMatchObject({ ok: false });
  });
});

describe('F9: a figure of the facts table sits beside its own row\'s words, in the words people use for it', () => {
  // dataset_stats rows: 1 Companies, 2 People, 3 Entities. The label check knows each row by its English label and these other words for it.
  const ASK = "How many are there? Combien y a-t-il de sociétés, de personnes et d'entités dans le graphe ?";
  const bindStats = (t: string, ref: string) => bindCase(ASK, [STATS], lead(t, [ref]));
  it.each([
    ['The data holds {0} persons.', 'r1.2.value'],
    ['The data lists {0} individuals.', 'r1.2.value'],
    ['There are {0} firms in the data.', 'r1.1.value'],
    ['Le graphe compte {0} sociétés.', 'r1.1.value'],
    ['Le graphe compte {0} entreprises.', 'r1.1.value'],
    ['Le graphe compte {0} personnes.', 'r1.2.value'],
    ['Le graphe compte {0} entités.', 'r1.3.value'],
  ])('%s with %s binds', async (t, ref) => {
    const bound = await bindStats(t, ref);
    expect(bound.ok, bound.ok ? '' : bound.reason).toBe(true);
  });
  it.each([
    ['The data holds {0} persons.', 'r1.1.value'],
    ['The data lists {0} individuals.', 'r1.3.value'],
    ['There are {0} firms in the data.', 'r1.2.value'],
    ['Le graphe compte {0} sociétés.', 'r1.2.value'],
    ['Le graphe compte {0} personnes.', 'r1.1.value'],
    ['Le graphe compte {0} entités.', 'r1.2.value'],
  ])('%s with the wrong row %s is refused', async (t, ref) => {
    const bound = await bindStats(t, ref);
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('facts table') });
  });
  it('words that name no row of the table are still refused', async () => {
    expect(await bindStats('The data holds {0} gadgets.', 'r1.2.value')).toMatchObject({ ok: false });
  });
});

describe('F9: a filed fact is not a name', () => {
  it('a status that opens the sentence is refused', async () => {
    const bound = await bindCase('What year was Lark Retail Ltd founded?', [FA('Lark Retail Ltd'), CV('c:ZZ030765')], lead('{0} was founded in {1}.', ['r2.profile.status', 'r2.profile.incorporated']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('filed fact, not a name') });
  });
  it('a path of an ownership chain that opens the sentence is refused too', async () => {
    const bound = await bindCase('Explain the chain above Quill Ltd.', [FA('Quill Ltd'), OW('c:ZZ030005')], lead('{0} is the whole chain.', ['r2.1.path']));
    expect(bound).toMatchObject({ ok: false, reason: expect.stringContaining('filed fact, not a name') });
  });
  it('a name that read_cypher returns as text may open the sentence: it is the answer, not a filed fact', () => {
    const result: Rows = {
      id: 'r1', tool: 'read_cypher', ranBy: 'relate_tab', ms: 1, cut: false, total: 1, scope: 'S', links_read: '',
      columns: [{ key: 'name', type: 'text' }, { key: 'n', type: 'int' }],
      rows: [{ name: 'Zorvex Q.', n: 120 }],
    };
    const bound = bindView(parseViewSpec(lead('{0} holds the most companies, with {1}.', ['r1.1.name', 'r1.1.n'])), [result], { question: 'Who holds the most companies?', name: () => null });
    expect(bound).toMatchObject({ ok: true, view: { lead: 'Zorvex Q. holds the most companies, with 120.' } });
  });
  it('a figure may open a sentence', async () => {
    expect(await bindCase('How many companies are there?', [STATS], lead('{0} companies are in the graph.', ['r1.1.value']))).toMatchObject({ ok: true });
  });
  it('the reasons come back together, so the model can fix them in one try', async () => {
    const bound = await bindCase('Count the officers of Halden North Ltd.', [FA('Halden North Ltd'), CV('c:ZZ030012')], lead('{0} has {1} officers, held by {2}.', ['r2.profile.status', 'r2.total', 'r2.1.name']));
    expect(bound.ok).toBe(false);
    if (!bound.ok) expect(bound.reason).toMatch(/several kinds.*filed fact.*never names/s);
  });
  it('at most three come back, so a long refusal is not a wall of words', async () => {
    const bound = await bindCase('How many are there?', [STATS], lead('{0} companies, {1} people, {2} entities, {3} officer links.', ['r1.2.value', 'r1.3.value', 'r1.4.value', 'r1.6.value']));
    expect(bound.ok).toBe(false);
    if (!bound.ok) {
      expect(bound.reason).toContain('r1.4.value');
      expect(bound.reason).not.toContain('r1.6.value');
    }
  });
});

describe('F9: rN.count is the rows returned, so a "None in this data." row is not counted', () => {
  const node = (id: string, name: string) => ({ id, label: 'Person', name });
  const result: Rows = {
    id: 'r1', tool: 'company_view', ranBy: 'relate_tab', ms: 1, cut: false, total: 2, scope: 'S', links_read: 'control and officer links', subject: 'c:X1', subjectName: 'Xavier Ltd',
    columns: [{ key: 'name', type: 'node' }, { key: 'link', type: 'text' }],
    rows: [
      { name: 'None in this data.', link: 'holds this one' },
      { name: node('p:A', 'Ann B.'), link: 'is an officer of this one' },
      { name: node('p:C', 'Cy D.'), link: 'is an officer of this one' },
      { name: 'None in this data.', link: 'is held by this one' },
    ],
  };
  const bind = (ref: string) => bindView(parseViewSpec(lead('Xavier Ltd has {0} officers.', [ref])), [result], { question: 'Count the officers of Xavier Ltd.', name: () => null });
  it('the total of one kind of row binds', () => {
    expect(bind('r1.total')).toMatchObject({ ok: true, view: { lead: 'Xavier Ltd has 2 officers.' } });
  });
  it('the row count would say 4 and is refused', () => {
    expect(bind('r1.count')).toMatchObject({ ok: false, reason: expect.stringContaining('None in this data') });
  });
});

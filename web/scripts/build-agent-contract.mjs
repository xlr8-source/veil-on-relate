// Builds contracts/agent/chat.json (format ubograph-agent/1) from contracts/prompts/chat.md and the tool list below.
// The tab (web/src/agent) and the Worker (web/worker) both read chat.json, so the prompt and the tools cannot drift between them.
// Typed read-only graph tools (J1a, Orbit R3), plus read_cypher (AI-BRAIN tier 2): the model's own query, which the page gates and Relate runs on a
// read-only store. No file, fetch, code or shell tool.
//   node web/scripts/build-agent-contract.mjs           write chat.json
//   node web/scripts/build-agent-contract.mjs --check   exit 1 if the committed chat.json is not what this script writes
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AGENT_FORMAT = 'ubograph-agent/1';
export const ARM = 'chat';

/** A company id as the templates take it (web/src/relate/templates.ts COMPANY_ID). */
const companyId = (description) => ({ type: 'string', pattern: '^c:[A-Za-z0-9]{1,32}$', description });

/** A count a question takes: a whole number from 1 to `maximum`. */
const count = (maximum, def, description) => ({ type: 'integer', minimum: 1, maximum, default: def, description });

/**
 * The `present` tool's description: the one place the model reads the lead rules the binder (web/src/agent/bind.ts) enforces, with three worked
 * specs (the last words of the text, so a test can lift them: web/src/agent/promptRules.test.ts binds each one). OWNER-1029 F4: every figure in a
 * hole, no number word, a name typed only as the question spells it, a slot a plain string, a lead under 150 characters (the page allows 180),
 * and a refused spec is repaired and sent again.
 */
const PRESENT_DESCRIPTION = [
  'Finish with one JSON view spec as text. Use view.id, view.count and view.columns to choose references.',
  'Shape: {"v":1,"lead":{"t":"<one sentence, at most 150 characters>","s":[<refs>]},"saved":"r1"}.',
  'Optional "more" follows the lead rules. The page fills {0} from slot 0. Match every hole to a slot. A slot is a plain string, never an object. Each slot needs a matching hole. The first result row is row 1.',
  'Refs: r1.total (the full count), r1.count (rows returned), r1.2.<column> (a cell of row 2, rows count from 1) and, for a company_view result, a company fact: r2.profile.status, r2.profile.incorporated, r2.profile.accounts, r2.profile.sic, r2.profile.activity or r2.profile.address_shared. A result run on one company, person or entity also has r2.profile.name (the name of the company, person or entity the result is about); it holds a name, the other profile slots a fact. A bare result id such as r1 is only for saved or a block, never a slot.',
  'Every figure goes in a hole such as {0}, counts and percentages included: never a digit, never a percent sign, never a number word such as one, two, half or once.',
  'Type a company, person or entity name exactly as it appears in the question, with its Ltd, Limited or Plc as typed. A name the question does not give goes in a slot, from the cell of the row that answers, never from another row; never use a status or a date as a name.',
  'The sentence contains no markup, no word such as tool, row or output, and no words about how people know each other. Say what was found, finding first.',
  '{"v":1,"saved":"r1"} alone draws the page\'s view of r1 for the named subject. For multiple results use blocks such as [{"k":"table","r":"r2","cols":["name","link"]}], with keys from view.columns.',
  'On a refusal, repair the spec and call present again at once; do not stop at plain text.',
  'To show a company\'s facts (status, incorporated, accounts, activity, shared address) from a company_view result, add the block {"k":"facts","r":"r2"}; the page words every label and value.',
  'To compare two companies or two people, add the block {"k":"compare","a":"r3","b":"r4"} for two results of the same tool (company_view, owner_view or owners_of) about two different nodes; the page counts every figure, so the lead holds none.',
  'To draw a chart, call breakdown, then add the block {"k":"bars","r":"r1"} (optional "top" from 3 to 12 bars, and "as":"share" only when the result says shares are allowed); the page words every label and figure, so the lead holds no figure but a slot.',
  'Example, a company fact with one slot: {"v":1,"lead":{"t":"Example Holdings Ltd was incorporated on {0}.","s":["r2.profile.incorporated"]},"saved":"r2"}',
  'Example, a whole ownership chain from one cell of the path column: {"v":1,"lead":{"t":"The first chain runs {0}.","s":["r1.1.path"]},"saved":"r1"}',
  'Example, a name and a figure from the first row of a ranking: {"v":1,"lead":{"t":"{0} holds the most companies directly, with {1}.","s":["r1.1.name","r1.1.held"]},"saved":"r1"}',
].join(' ');

export const TOOLS = [
  {
    name: 'owners_of',
    description: 'Who owns or controls a company, through chains of up to max_depth links. Returns each owner with its ownership band and its whole chain: every company, entity and person from the owner down to the company, in order, with the band of each link, and control: who holds control of the company, in one fixed sentence.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['id'],
      properties: {
        id: companyId('The company id, from find_anyone.'),
        max_depth: { type: 'integer', minimum: 1, maximum: 8, default: 8, description: 'The longest chain to follow, in links.' },
      },
    },
  },
  {
    name: 'path_between',
    description: 'The shortest chain of ownership or control links between two companies, in either direction.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['a', 'b'],
      properties: { a: companyId('The first company id.'), b: companyId('The second company id.') },
    },
  },
  {
    name: 'cycles_of',
    description: 'Ownership loops through a company: chains of control that come back to where they started.',
    input_schema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: companyId('The company id, from find_anyone.') } },
  },
  {
    name: 'outside_uk',
    description: 'Owners of a company that sit outside the UK, with their country and the chain to them.',
    input_schema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: companyId('The company id, from find_anyone.') } },
  },
  {
    name: 'group_of',
    description: 'The companies in the same ownership group as a company, with how many links away each one is.',
    input_schema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: companyId('The company id, from find_anyone.') } },
  },
  // AI-REACH S2: questions about the whole graph (no company needed) and the three of Orbit #406 that also read officer links.
  {
    name: 'dataset_stats',
    description: 'How big the whole graph is: companies, people, entities, links by type, and the countries owners are registered in, grouped. Takes no input.',
    input_schema: { type: 'object', additionalProperties: false, required: [], properties: {} },
  },
  {
    name: 'top_owners',
    description: 'Who holds the most companies directly, over the whole graph. Reads control links only. Returns up to k owners with the count and the total.',
    input_schema: { type: 'object', additionalProperties: false, required: [], properties: { k: count(100, 10, 'How many owners to return.') } },
  },
  {
    name: 'loops_anywhere',
    description: 'Ownership loops anywhere in the graph, shortest first, with the total. Reads control links only.',
    input_schema: { type: 'object', additionalProperties: false, required: [], properties: { n: count(20, 5, 'How many loops to return.') } },
  },
  {
    name: 'held_outside_uk',
    description: 'Companies that have an owner registered outside the UK, nearest first, with the total. Reads control links only.',
    input_schema: { type: 'object', additionalProperties: false, required: [], properties: { n: count(50, 10, 'How many companies to return.') } },
  },
  {
    name: 'suggest_companies',
    description: 'A fixed mix of companies worth opening first, each with the reason it is here. Use it when asked to suggest companies. The intent picks which kind leads: loops, abroad (an owner outside the UK), deep (the longest chains of owners), board (a right to appoint directors), uk, or any. The same intent always gives the same companies.',
    input_schema: {
      type: 'object', additionalProperties: false, required: [],
      properties: {
        k: count(10, 5, 'How many companies to suggest.'),
        intent: { type: 'string', pattern: '^(any|loops|abroad|deep|board|uk)$', default: 'any', description: 'Which kind of company leads the list.' },
      },
    },
  },
  {
    name: 'find_anyone',
    description: 'Find a company, person or entity by name. Returns up to k matches with their ids and kinds. It forgives case, Ltd or Limited and small typos; if nothing matches, did_you_mean offers up to 5 names.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['q'],
      properties: {
        q: { type: 'string', minLength: 1, maxLength: 120, description: 'A name or part of one.' },
        k: count(10, 5, 'How many matches to return.'),
      },
    },
  },
  {
    name: 'neighbours_of',
    description: 'Every link that touches one company, person or entity, over both link types: ownership or control, and officer. Each row says how the other node is linked.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['id'],
      properties: {
        id: { type: 'string', pattern: '^[cpe]:[A-Za-z0-9]{1,32}$', description: 'The node id, from find_anyone or another tool.' },
        k: count(50, 20, 'How many links to return.'),
      },
    },
  },
  {
    name: 'top_officers',
    description: 'Who is an officer of the most companies, over officer links only. Returns up to k with the count and the total.',
    input_schema: { type: 'object', additionalProperties: false, required: [], properties: { k: count(100, 10, 'How many officers to return.') } },
  },
  // AI-BRAIN B3a (design sec 1): everything about one owner or one company in one call, and the earlier question of the session.
  {
    name: 'owner_view',
    description: 'Everything about one company, person or entity as an owner: the companies it holds with their bands (strongest first), the companies it is an officer of, who holds it, and who else holds or is an officer of the same companies. Returns the first k rows of each part and total, the full count of its holdings and offices. Say what each row says; never more.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['id'],
      properties: {
        id: { type: 'string', pattern: '^[cpe]:[A-Za-z0-9]{1,32}$', description: 'The node id, from find_anyone or another tool.' },
        k: count(50, 12, 'How many rows of each part to return.'),
      },
    },
  },
  {
    name: 'company_view',
    description: 'Company facts, including status, incorporation, accounts, SIC and shared-address band, plus its direct holders, direct holdings, sister companies via the shared holder, and officers with roles and dates. Link endpoints name who holds whom.',
    input_schema: { type: 'object', additionalProperties: false, required: ['id'], properties: { id: companyId('The company id, from find_anyone.') } },
  },
  {
    name: 'company_profile',
    description: 'Everything about one company in one card: its owners up the chain (8 layers), direct holders and holdings, sister companies, officers, status and incorporation, owners outside the UK, ownership loops and linked companies with Insights flags. The page runs the fixed queries and draws the card itself; this ends the answer. Use it for an overview or a KYB check (focus overview, the default) or for the red flags of one company (focus flags, which opens the card with them).',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['id'],
      properties: {
        id: companyId('The company id, from find_anyone.'),
        focus: { type: 'string', pattern: '^(overview|flags)$', default: 'overview', description: 'overview for everything about the company, flags for its red flags first.' },
      },
    },
  },
  {
    name: 'insight_flags',
    description: 'Rank companies directly linked to a company, person or entity by their count of the same flags shown in Insights. The first row ranks highest; ties are ordered by company ID. Returns the flag count, exact flag labels and direct link type for each company. With no id, it gives the Insights figures of the whole file instead: one row per finding with the number of companies that carry it, and as total the number of companies with at least one. A flag is a finding to inspect and is never a risk score.',
    input_schema: {
      type: 'object', additionalProperties: false, required: [],
      properties: {
        id: { type: 'string', pattern: '^[cpe]:[A-Za-z0-9]{1,32}$', description: 'The subject node id from recall_previous or find_anyone. Leave it out for the whole file.' },
        k: count(10, 10, 'How many ranked companies to return.'),
      },
    },
  },
  {
    name: 'breakdown',
    description: 'Count the companies of the whole file by one grouping: one row per group, every group returned, ready to draw as bars. by is country (owners outside the UK), sector, status, year (decade of incorporation), depth (longest chain of control) or address (companies sharing a registered address). Use it for a chart or a breakdown, then finish with present and a bars block.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['by'],
      properties: {
        by: { type: 'string', pattern: '^(country|sector|status|year|depth|address)$', description: 'The grouping.' },
      },
    },
  },
  {
    name: 'recall_previous',
    description: 'The earlier question of this session and the rows its tools read. Call it first when the question refers back to an earlier answer: "it", "that company", "be more general", "why". Takes no input.',
    input_schema: { type: 'object', additionalProperties: false, required: [], properties: {} },
  },
  // AI-BRAIN tier 2 (design sec 1, 3): used only when no fixed tool fits. The gate (core/relate/cypherGate.ts) refuses anything but a read.
  {
    name: 'read_cypher',
    description: 'Run your own read-only Cypher query when no other tool fits. Relate runs it in the visitor\'s tab and shows the query. Rules: MATCH, WHERE, WITH and RETURN only, ending in RETURN. Start every pattern from a labelled node, (c:Company), (p:Person) or (e:Entity), or from a variable matched before. Link types are CONTROLS (holder to held) and OFFICER_OF. A repeated link needs a bound of 8 or less, written from the labelled end, like MATCH p = (c:Company {id: \'c:ZZ000501\'})<-[:CONTROLS*1..8]-(h) RETURN p. Properties: Company id, name, number; Entity id, name, country, country_class; Person id, display; CONTROLS id, strength, bands; OFFICER_OF id, role. Whole numbers only. At most 200 rows come back; a whole node, link or path comes back as ids. Three queries per question; after two refusals this tool is off.',
    input_schema: {
      type: 'object', additionalProperties: false, required: ['query'],
      properties: { query: { type: 'string', minLength: 1, maxLength: 2000, description: 'One read-only Cypher query.' } },
    },
  },
  // AI-BRAIN composed views (design sec 1, 2): the last call of a question. The page binds the spec to the results and draws it.
  {
    name: 'present',
    description: PRESENT_DESCRIPTION,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['spec'],
      properties: { spec: { type: 'string', minLength: 1, maxLength: 3000, description: 'The view spec as JSON text.' } },
    },
  },
];

export const TOOL_NAMES = TOOLS.map((t) => t.name);

/** The contract object for a prompt text. */
export const agentContract = (prompt) => ({ format: AGENT_FORMAT, arm: ARM, prompt, tools: TOOLS });

/** The exact bytes of chat.json for a prompt text: one-space indent like the other contract files, one final newline. */
export const agentContractText = (prompt) => `${JSON.stringify(agentContract(prompt), null, 1)}\n`;

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const CHAT_MD = resolve(REPO, 'contracts', 'prompts', 'chat.md');
export const CHAT_JSON = resolve(REPO, 'contracts', 'agent', 'chat.json');

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const want = agentContractText(readFileSync(CHAT_MD, 'utf-8'));
  if (process.argv.includes('--check')) {
    let have = '';
    try { have = readFileSync(CHAT_JSON, 'utf-8'); } catch { /* missing reads as stale */ }
    if (have !== want) {
      console.error('contracts/agent/chat.json is stale: run node web/scripts/build-agent-contract.mjs');
      process.exit(1);
    }
    console.log('contracts/agent/chat.json is up to date');
  } else {
    writeFileSync(CHAT_JSON, want);
    console.log(`wrote contracts/agent/chat.json (${TOOLS.length} tools)`);
  }
}

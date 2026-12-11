// The agent contract: one prompt file, one tool list, one allowance, read by both the tab and (S2) the Worker, so they cannot drift.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
// @ts-expect-error the build script is plain .mjs with no declaration file
import { AGENT_FORMAT, TOOL_NAMES, agentContractText } from '../../scripts/build-agent-contract.mjs';
import allowanceRaw from '../../../contracts/allowance.json';
import chatRaw from '../../../contracts/agent/chat.json';
import { canonical, canonicalSha256 } from './canonical';
import {
  ALLOWANCE, ARM, CHAT, HARD_CODES, SOFT_CODES, TURN_FORMAT, agentErrorIsHard, hashes, type AgentErrorCode,
} from './contract';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHAT_MD = resolve(REPO, 'contracts', 'prompts', 'chat.md');
const CHAT_JSON = resolve(REPO, 'contracts', 'agent', 'chat.json');

describe('contracts/agent/chat.json', () => {
  it('holds the prompt of contracts/prompts/chat.md exactly', () => {
    expect(CHAT.prompt).toBe(readFileSync(CHAT_MD, 'utf-8'));
    expect(CHAT.prompt.length).toBeGreaterThan(200);
  });

  it('is what the build script writes, byte for byte (run node web/scripts/build-agent-contract.mjs after editing chat.md)', () => {
    expect(readFileSync(CHAT_JSON, 'utf-8')).toBe(agentContractText(readFileSync(CHAT_MD, 'utf-8')));
  });

  it('has the format, the chat arm and the twenty-one registered tools', () => {
    expect(chatRaw.format).toBe(AGENT_FORMAT);
    expect(AGENT_FORMAT).toBe('ubograph-agent/1');
    expect(chatRaw.arm).toBe('chat');
    expect(ARM).toBe('chat');
    expect(CHAT.tools.map((t) => t.name)).toEqual([
      'owners_of', 'path_between', 'cycles_of', 'outside_uk', 'group_of',
      'dataset_stats', 'top_owners', 'loops_anywhere', 'held_outside_uk', 'suggest_companies', 'find_anyone', 'neighbours_of', 'top_officers',
      'owner_view', 'company_view', 'company_profile', 'insight_flags', 'breakdown', 'recall_previous', 'read_cypher', 'present',
    ]);
    expect(TOOL_NAMES).toEqual(CHAT.tools.map((t) => t.name));
    expect(Object.keys(chatRaw).sort()).toEqual(['arm', 'format', 'prompt', 'tools']);
  });

  it('every tool schema is a closed object with a description', () => {
    for (const t of CHAT.tools) {
      expect(Object.keys(t).sort(), t.name).toEqual(['description', 'input_schema', 'name']);
      expect(t.description.length, t.name).toBeGreaterThan(20);
      expect(t.input_schema.type, t.name).toBe('object');
      expect(t.input_schema.additionalProperties, t.name).toBe(false);
      // a tool that needs an input names it required; a whole-graph question takes only optional numbers (or nothing)
      if (!['dataset_stats', 'top_owners', 'loops_anywhere', 'held_outside_uk', 'suggest_companies', 'top_officers', 'recall_previous', 'insight_flags'].includes(t.name)) expect(t.input_schema.required.length, t.name).toBeGreaterThan(0);
      for (const r of t.input_schema.required) expect(t.input_schema.properties, `${t.name}.${r}`).toHaveProperty(r);
    }
  });

  it('the input bounds are those of design sec 2', () => {
    const p = (name: string) => CHAT.tools.find((t) => t.name === name)!.input_schema;
    const id = { type: 'string', pattern: '^c:[A-Za-z0-9]{1,32}$' };
    expect(p('owners_of')).toEqual({
      type: 'object', additionalProperties: false, required: ['id'],
      properties: { id: { ...id, description: expect.any(String) }, max_depth: { type: 'integer', minimum: 1, maximum: 8, default: 8, description: expect.any(String) } },
    });
    expect(p('path_between')).toEqual({
      type: 'object', additionalProperties: false, required: ['a', 'b'],
      properties: { a: { ...id, description: expect.any(String) }, b: { ...id, description: expect.any(String) } },
    });
    for (const name of ['cycles_of', 'outside_uk', 'group_of']) {
      expect(p(name), name).toEqual({ type: 'object', additionalProperties: false, required: ['id'], properties: { id: { ...id, description: expect.any(String) } } });
    }
  });

  it('the whole-graph tools take no company: bounds as wholeGraph.ts WHOLE_BOUNDS, dataset_stats takes nothing, a node id is any of company, person, entity', () => {
    const p = (name: string) => CHAT.tools.find((t) => t.name === name)!.input_schema;
    const num = (maximum: number, def: number) => ({ type: 'integer', minimum: 1, maximum, default: def, description: expect.any(String) });
    expect(p('dataset_stats')).toEqual({ type: 'object', additionalProperties: false, required: [], properties: {} });
    expect(p('top_owners')).toEqual({ type: 'object', additionalProperties: false, required: [], properties: { k: num(100, 10) } });
    expect(p('loops_anywhere')).toEqual({ type: 'object', additionalProperties: false, required: [], properties: { n: num(20, 5) } });
    expect(p('held_outside_uk')).toEqual({ type: 'object', additionalProperties: false, required: [], properties: { n: num(50, 10) } });
    expect(p('suggest_companies')).toEqual({
      type: 'object', additionalProperties: false, required: [],
      properties: { k: num(10, 5), intent: { type: 'string', pattern: '^(any|loops|abroad|deep|board|uk)$', default: 'any', description: expect.any(String) } },
    });
    expect(p('insight_flags')).toEqual({   // OWNER-1039: no id is the whole file's Insights figures
      type: 'object', additionalProperties: false, required: [],
      properties: { id: { type: 'string', pattern: '^[cpe]:[A-Za-z0-9]{1,32}$', description: expect.any(String) }, k: num(10, 10) },
    });
    // OWNER-1039 chart: one required grouping, six of them, no k (every group is returned, so a result is never cut)
    expect(p('breakdown')).toEqual({
      type: 'object', additionalProperties: false, required: ['by'],
      properties: { by: { type: 'string', pattern: '^(country|sector|status|year|depth|address)$', description: expect.any(String) } },
    });
    expect(p('recall_previous')).toEqual({ type: 'object', additionalProperties: false, required: [], properties: {} });
    expect(p('owner_view')).toEqual({
      type: 'object', additionalProperties: false, required: ['id'],
      properties: { id: { type: 'string', pattern: '^[cpe]:[A-Za-z0-9]{1,32}$', description: expect.any(String) }, k: num(50, 12) },
    });
    const companyId = { type: 'string', pattern: '^c:[A-Za-z0-9]{1,32}$', description: expect.any(String) };
    expect(p('company_view')).toEqual({ type: 'object', additionalProperties: false, required: ['id'], properties: { id: companyId } });
    // OWNER-1041: the profile card takes an optional focus, the overview by default
    expect(p('company_profile')).toEqual({
      type: 'object', additionalProperties: false, required: ['id'],
      properties: { id: companyId, focus: { type: 'string', pattern: '^(overview|flags)$', default: 'overview', description: expect.any(String) } },
    });
    expect(p('top_officers')).toEqual({ type: 'object', additionalProperties: false, required: [], properties: { k: num(100, 10) } });
    expect(p('find_anyone')).toEqual({
      type: 'object', additionalProperties: false, required: ['q'],
      properties: { q: { type: 'string', minLength: 1, maxLength: 120, description: expect.any(String) }, k: num(10, 5) },
    });
    expect(p('neighbours_of')).toEqual({
      type: 'object', additionalProperties: false, required: ['id'],
      properties: { id: { type: 'string', pattern: '^[cpe]:[A-Za-z0-9]{1,32}$', description: expect.any(String) }, k: num(50, 20) },
    });
  });

  it('is canonical-safe (no float anywhere), so its hash is defined', () => {
    expect(() => canonical(chatRaw)).not.toThrow();
  });
});

describe('contracts/allowance.json', () => {
  it('chat holds exactly the limits of design sec 3 (R5, raised by Orbit #1044: max_tokens 768), integers only', () => {
    expect(allowanceRaw.chat).toEqual({
      model: 'claude-haiku-5-5', max_tokens: 768, max_turns: 6, question_ceiling_micro: 10000, questions_per_day: 50,
      daily_budget_micro: 1000000, prices_date: '2026-11-15',
      price_micro_per_mtok: { in: 100000, cache_write: 125000, cache_read: 10000, out: 500000 },
    });
    expect(() => canonical(allowanceRaw)).not.toThrow();
    expect(ALLOWANCE).toEqual(allowanceRaw.chat);
  });
});

describe('hashes()', () => {
  it('prompt_version and tool_schema are the first 16 hex of sha256(canonical(...))', async () => {
    const h = await hashes();
    expect(h.prompt_version).toBe((await canonicalSha256(CHAT.prompt)).slice(0, 16));
    expect(h.tool_schema).toBe((await canonicalSha256(CHAT.tools)).slice(0, 16));
    expect(h.prompt_version).toMatch(/^[0-9a-f]{16}$/);
    expect(h.tool_schema).toMatch(/^[0-9a-f]{16}$/);
    expect(await hashes()).toEqual(h);
  });
});

describe('error codes', () => {
  it('the turn format is pinned', () => {
    expect(TURN_FORMAT).toBe('ubograph-turn/1');
  });
  it('hard and soft follow design sec 4, and every code is one or the other', () => {
    const hard: AgentErrorCode[] = ['upstream_auth', 'budget_exhausted', 'daily_cap', 'unreachable', 'stale_client', 'bad_sig', 'bad_request', 'closed', 'no_key', 'bad_origin', 'not_found', 'relate_down'];
    const soft: AgentErrorCode[] = ['bad_response', 'rate_limited', 'upstream_timeout', 'upstream_error', 'turn_ceiling', 'question_ceiling', 'too_large', 'door_error', 'no_answer', 'turn_limit', 'bad_question', 'aborted', 'tab_not_ready', 'relate_required', 'verification_failed', 'unknown_tool', 'bad_args'];
    for (const c of hard) expect(agentErrorIsHard(c), c).toBe(true);
    for (const c of soft) expect(agentErrorIsHard(c), c).toBe(false);
    expect([...HARD_CODES].sort()).toEqual([...hard].sort());
    expect([...SOFT_CODES].sort()).toEqual([...soft].sort());
  });
});

describe('read_cypher description (OWNER-1039)', () => {
  // The gate (core/relate/cypherGate.ts PROPS) is the narrowest list of what a model-written query may name, and the same on the demo and on an uploaded file (every file
  // has the pack schema's rows, contracts/tab_store.schema.json); the description must name exactly those labels, links and properties.
  it('names the labels, links and properties the gate allows, on the demo and on an uploaded file alike', () => {
    const d = CHAT.tools.find((t) => t.name === 'read_cypher')!.description;
    for (const w of ['(c:Company)', '(p:Person)', '(e:Entity)', 'CONTROLS (holder to held)', 'OFFICER_OF']) expect(d).toContain(w);
    expect(d).toContain('Properties: Company id, name, number; Entity id, name, country, country_class; Person id, display; CONTROLS id, strength, bands; OFFICER_OF id, role.');
    expect(d).not.toContain('MAYBE_SAME');
  });
});

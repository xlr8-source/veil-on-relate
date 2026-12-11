import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { runQuestion } from '../../src/agent/loop';
import type { GraphData } from '../../src/backend/types';
import { createPageEngine } from '../../src/relate/pageEngine';
import { httpTurnClient } from '../turnClient';
import { handle } from './index';
import { deps, env, fakeUpstream, ORIGIN, toolUse, URL_TURN } from './testkit';

it('lets the model repair invalid arguments after the recorded Westmere owner lookup', async () => {
  const graph: GraphData = JSON.parse(readFileSync(new URL('../../public/data/demo/graph.json', import.meta.url), 'utf8'));
  const engine = createPageEngine(graph);
  const up = fakeUpstream([
    // RERECORD-1075 Westmere attempt 1, the two recorded tool calls.
    toolUse('t1', 'find_anyone', { q: 'Westmere Company Secretaries Limited', k: 5 }),
    toolUse('t2', 'owner_view', { id: 'e:W0499', k: 20 }),
    // The recording retains only 422 bad_args for this turn. Exercise the same gate with
    // an invalid multi-company argument using IDs from the recorded owner_view result.
    toolUse('t3', 'owners_of', { id: ['c:ZZ032128', 'c:ZZ034574'] }),
    toolUse('t4', 'owners_of', { id: 'c:ZZ032128', max_depth: 8 }),
    toolUse('t5', 'present', { spec: '{"v":1,"lead":{"t":"Westmere Company Secretaries Limited has appointments in this data.","s":[]},"saved":"r2"}' }),
  ]);
  const door = deps({ dev: true, fetch: up.fetch });
  const client = httpTurnClient(new URL(URL_TURN).origin, {
    fetch: async (url, init) => {
      const req = new Request(url, init);
      req.headers.set('origin', ORIGIN);
      return handle(req, env(), door);
    },
  });

  const out = await runQuestion('Which companies use Westmere Company Secretaries Limited, and who controls them?', { engine, client });

  expect(out, out.kind === 'failed' ? out.code : undefined).toMatchObject({
    kind: 'answered', turns: 5, text: expect.stringContaining('Westmere Company Secretaries Limited'),
  });
  expect(JSON.stringify(up.calls[3]?.body.messages)).toContain('bad_args');
  expect(JSON.stringify(up.calls[3]?.body.messages)).not.toContain('"id":["c:ZZ032128","c:ZZ034574"]');
  if (out.kind !== 'answered') return;
  expect(out.tools.slice(2)).toMatchObject([
    { name: 'owners_of', ok: false, result: null },
    { name: 'owners_of', ok: true },
  ]);
});

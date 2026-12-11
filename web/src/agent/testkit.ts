// Test helpers for the agent core (imported by *.test.ts only): the fixture graph, a spy engine and a scripted turn client.
import graphJson from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import type { RelateEngine, RelateResult, SearchHit, TemplateArgs, WholeId, WholeResult } from '../relate/engine';
import { createPageEngine, noticePayload } from '../relate/pageEngine';
import type { TurnClient, TurnReply, TurnRequest, TurnResponse, ContentBlock } from './contract';

export const FIXTURE: GraphData = graphJson as unknown as GraphData;

/** A contract double for a Relate engine, using the small fixture's rows. */
export function fixtureRelateEngine(onRun?: () => void): RelateEngine {
  const page = createPageEngine(FIXTURE);
  return {
    ...page, ranBy: 'relate_tab',
    async run(id, args) {
      onRun?.();
      const result = await page.run(id, args);
      const first = result.ui.components[0];
      if (first?.kind === 'notice' && first.level !== 'info') return result;
      return { ...result, ranBy: 'relate_tab', ms: 1 };
    },
  };
}

export interface SpyCall { fn: 'search' | 'run' | 'whole'; a: unknown; b: unknown }

/**
 * An engine that records every call and answers with a tiny fixed result. `fail` makes every call reject. `whole` gives it a whole() that
 * records its calls and answers a one-row result (total 1, scope 'S'); without it the engine has no whole, as a door with no graph has none.
 */
export function spyEngine(opts: { fail?: boolean; whole?: boolean } = {}): RelateEngine & { calls: SpyCall[] } {
  const calls: SpyCall[] = [];
  return {
    ranBy: 'page',
    calls,
    ...(opts.whole ? {
      async whole(id: WholeId, args: TemplateArgs): Promise<WholeResult> {
        calls.push({ fn: 'whole', a: id, b: args });
        if (opts.fail) throw new Error('boom');
        return { template: id, args, ui: noticePayload(id, 'info', 'no_rows', 'Nothing.'), ranBy: 'page', ms: null, total: 1, scope: 'S' };
      },
    } : {}),
    async search(q: string, k?: number): Promise<SearchHit[]> {
      calls.push({ fn: 'search', a: q, b: k });
      if (opts.fail) throw new Error('boom');
      return [{ id: 'c:X1', label: 'Company', text: 'X One Ltd', sub: 'X1' }];
    },
    async run(id: string, args: TemplateArgs): Promise<RelateResult> {
      calls.push({ fn: 'run', a: id, b: args });
      if (opts.fail) throw new Error('boom');
      return { template: id, args, ui: noticePayload('owners_of', 'info', 'no_rows', 'Nothing.'), ranBy: 'page', ms: null };
    },
  };
}

export const usage = { input_tokens: 10, output_tokens: 5, cache_read_tokens: 0, cache_write_tokens: 0 };

/** One 200 turn body as the Worker returns it. */
export function turn(content: ContentBlock[], stop_reason: string, spent_micro: number, sig: string): TurnResponse {
  return { content, stop_reason, usage, spent_micro, sig, quota: null };
}

/** A turn client that plays a script and records each request (deep-copied, so later pushes do not change it). */
export function scriptedClient(script: (TurnReply | ((req: TurnRequest, i: number) => TurnReply))[]): TurnClient & { requests: TurnRequest[] } {
  const requests: TurnRequest[] = [];
  return {
    requests,
    async turn(req: TurnRequest): Promise<TurnReply> {
      requests.push(JSON.parse(JSON.stringify(req)) as TurnRequest);
      const i = requests.length - 1;
      const step = script[Math.min(i, script.length - 1)];
      if (step === undefined) throw new Error('script is empty');
      return typeof step === 'function' ? step(req, i) : step;
    },
  };
}

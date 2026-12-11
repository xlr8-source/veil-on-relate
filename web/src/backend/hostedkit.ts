// Test helpers for the hosted door (imported by *.test.ts(x) only, never by the app): a scripted door client and the hosted backend over the
// hand fixture door and a Relate contract double. Tests exercising the page engine opt in to it explicitly.
import type { DoorClient, DoorReading } from '../agent/client';
import type { ContentBlock, TurnReply } from '../agent/contract';
import { FIXTURE, fixtureRelateEngine, scriptedClient, turn } from '../agent/testkit';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { createFixtureBackend } from './fixture';
import { createHostedBackend, type HostedOptions } from './hosted';
import type { Backend } from './types';

/** What an open, current door with a key says (client.ts health). */
export const OPEN: DoorReading = { ok: true, key: 'site' };
export const ANSWER_TEXT = 'Hollow Oak Group Ltd holds 75 percent or more of Brindle Mill Foods Ltd.';

export const text = (t: string): ContentBlock => ({ type: 'text', text: t });
export const use = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
export const ok = (content: ContentBlock[], stop: string, spent: number, sig: string): TurnReply => ({ ok: true, turn: turn(content, stop, spent, sig) });

/** Tool then answer: owners_of on Brindle Mill Foods Ltd, then the answer. */
export const answers = (): TurnReply[] => [
  ok([text('Looking.'), use('tu_1', 'owners_of', { id: 'c:ZZ000501' })], 'tool_use', 300, 's1'),
  ok([text(ANSWER_TEXT)], 'end_turn', 650, 's2'),
];

export type FakeDoor = DoorClient & { requests: ReturnType<typeof scriptedClient>['requests']; asked(): number };

/** health() says `reading` (or waits for it), turn() plays the script (the last step repeats) and records each request. */
export function fakeDoor(reading: DoorReading | (() => Promise<DoorReading>), script: TurnReply[] = []): FakeDoor {
  const turns = scriptedClient(script.length > 0 ? script : [{ ok: false, code: 'unreachable' }]);
  let asked = 0;
  return Object.assign(turns, {
    asked: () => asked,
    async health(): Promise<DoorReading> { asked += 1; return typeof reading === 'function' ? reading() : reading; },
  });
}

export const pageEngine = (): RelateEngine => createPageEngine(FIXTURE);

export function hostedOn(client: DoorClient, o: Partial<Omit<HostedOptions, 'client'>> & { base?: Backend } = {}): Backend {
  const { base, ...options } = o;
  return createHostedBackend(base ?? createFixtureBackend(), {
    firstProof: options.firstProof ?? (async () => 'fixture-verification'),
    client, engine: options.engine ?? (async () => fixtureRelateEngine()), allowPageTools: options.allowPageTools ?? true,
    ...(options.tab ? { tab: options.tab } : {}), ...(options.autoStartAllowed !== undefined ? { autoStartAllowed: options.autoStartAllowed } : {}),
  });
}

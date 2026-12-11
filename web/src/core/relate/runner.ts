// S2 W0: the page-side types of the tab runtime (design note S2-wiring-design sec 2.1). Types and one error class only; W3 builds the runtime.
// The one rule this file carries: a Cypher text reaches the tab by exactly two doors. `fixed()` takes a FixedRef (a name into bundled
// contracts, text resolved inside the runtime), `free()` takes a statement and goes through the guard (W4). The RelateRunner seam takes a query NAME.
import type { JsonObject } from '../../contracts/common';
import type { DatasetId } from '../../data/datasets';
import type { QueryId } from '../../analytics/types';
import type { TemplateArgs } from '../../relate/templates';
import type { HelperId } from './exec';
import type { ErrorCode, Phase, Lane, StoreInfo, ReadyMsg, TabRefusal } from './protocol';

export type TabState =
  | { s: 'off' }                                                  // not started (Home starts it only once its example is in view)
  | { s: 'loading'; phase: Phase; done: number; total: number }
  | { s: 'ready'; store: StoreInfo; ms: ReadyMsg['ms'] }
  | { s: 'restarting'; reason: 'timeout' | 'trap' | 'crash' }
  | { s: 'failed'; code: ErrorCode };

/** Every Cypher text the tab may run WITHOUT the free guard. The text is resolved from bundled contracts, never passed in by a caller. */
export type FixedRef =
  | { source: 'template'; id: string; values: TemplateArgs }      // contracts/relate_templates.json via renderCypher
  | { source: 'analytics'; id: QueryId }                          // QUERIES (PAGES P0), params from the caller
  | { source: 'helper'; id: HelperId }                             // exec.ts HELPER_TEXTS (R1 W3 +4, AI-BRAIN B1 +10)
  | { source: 'tool'; id: string };                               // cypher/tools/*.cypher, added by the tools port (S3h1); until then throws 'not built'

export interface RunResult {
  columns: string[]; rows: JsonObject[]; truncated: boolean;
  ms: number;          // engine elapsed_ms, as Relate measured it (Q5)
  wall_ms: number;     // round trip on the page, diagnostics only, never shown as a Relate time
  where: 'tab'; relate: string; dataset: DatasetId; mode: StoreInfo['mode']; text: string; params: JsonObject;
}
export class RelateTabError extends Error {
  constructor(readonly code: ErrorCode, readonly refusal: TabRefusal | null, message: string) { super(message); }
}
export interface TabRuntime {
  readonly dataset: DatasetId;
  state(): TabState;
  subscribe(fn: (s: TabState) => void): () => void;
  start(): void;                                                  // idempotent; lazy-loads the worker chunk
  fixed(ref: FixedRef, params: JsonObject, opts?: { lane?: Lane; signal?: AbortSignal }): Promise<RunResult>;
  free(statement: string, opts?: { signal?: AbortSignal }): Promise<RunResult>;   // tier 2 (AI-BRAIN sec 3): the gate on the page, then one `free` message to a read-only store
  runner(): RelateRunner | null;                                  // non-null only in state 'ready'
  close(): Promise<void>;
}
/** PAGES sec 9 seam, AMENDED: a query NAME, not free text, so no caller can slip text past the guard. */
export interface RelateRunner {
  readonly where: 'local' | 'tab';
  readonly relate: string;
  run(q: { name: QueryId; params: JsonObject }): Promise<{ rows: JsonObject[]; ms: number; text: string }>;
}
export type AutoStartRoute = 'explore' | 'company';

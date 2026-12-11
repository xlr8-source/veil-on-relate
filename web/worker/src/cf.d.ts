// The few Cloudflare Workers types the door uses (design sec 3 cf.d.ts), so there is no @cloudflare/workers-types dependency.
// Only what budget.ts and index.ts touch; the shapes follow the Workers runtime API.

export interface DurableObjectId { toString(): string }

export interface DurableObjectStub { fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> }

export interface DurableObjectNamespace {
  idFromName(name: string): DurableObjectId;
  get(id: DurableObjectId): DurableObjectStub;
}

/** The key-value storage API of a Durable Object (also offered by SQLite-backed objects). delete takes at most 128 keys a call. */
export interface DurableObjectStorage {
  get(key: string): Promise<unknown>;
  put(entries: Record<string, unknown>): Promise<void>;
  delete(keys: string[]): Promise<number>;
  list(options: { prefix: string }): Promise<Map<string, unknown>>;
}

export interface DurableObjectState { storage: DurableObjectStorage }

export interface ExecutionContext { waitUntil(promise: Promise<unknown>): void }

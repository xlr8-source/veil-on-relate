export const DEFAULT_PORT: number;
export interface StaticServer { port: number; close(): Promise<void> }
export function startServer(o?: { dist?: string; port?: number; headersFile?: string }): Promise<StaticServer>;

declare module 'virtual:site-facts' {
  export interface SiteFacts {
    demoFile: { url: '/data/demo/relate-demo.rl'; name: 'relate-demo.rl'; bytes: number; sha256: string };
    counts: { companies: number; people: number; entities: number; holdings: number };
    relate: string;
    makeTargets: string[];
    docs: { disclosure: boolean; aiUse: boolean };
  }

  export interface ByodData {
    schema: {
      format: 'veil-byod-schema/1';
      source_sha256: string;
      labels: Record<string, readonly string[]>;
      links: Record<string, { from: readonly string[]; to: readonly string[]; keys: readonly string[] }>;
      meta: { label: string; keys: readonly string[] };
    };
    starter: {
      format: 'veil-starter/1';
      schema_sha256: string;
      rl: { file: string; bytes: number; sha256: string };
      cypher: { file: string; sha256: string };
    };
  }

  export const SITE_FACTS: SiteFacts;
  export const BYOD_DATA: ByodData | null;
}

declare module '*scripts/site-facts.mjs' {
  export function readSiteFacts(webRoot: string): import('virtual:site-facts').SiteFacts;
  export function readByodData(webRoot: string): import('virtual:site-facts').ByodData | null;
}

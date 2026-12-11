// The Insights v2 reads (INSIGHTS-V2-BUILD-DESIGN sec 2.1 and 5.1; slice S0 contract stub, lane A owns the body from S1). One id per fixed read. The Cypher is NOT here:
// the texts live in HELPER_TEXTS (core/relate/exec.ts), the one reviewed list, and their params in HELPER_PARAMS (core/relate/fixed.ts). This file only names the reads and
// fixes the order they run in.
// Run order is cheapest first (measured on the real engine in S0, reports/INSIGHTS-V2-S0-1126.md), so tiles fill in while the heavy reads run. Each read is its own `fixed`
// call on the user lane. insight_jurisdictions is the one read the world map of the Offshore card needs (owner #621, D-55): every non-UK entity class with its place.
export const BASE_QUERIES = ['counts_nodes', 'counts_rels'] as const;

export const INSIGHT_QUERIES = [
  'insight_status', 'insight_address', 'insight_bands', 'insight_years', 'insight_gaps', 'insight_matches', 'insight_officers', 'insight_offshore', 'insight_jurisdictions',
  'insight_holdings', 'insight_loops', 'insight_companies', 'insight_chains', 'insight_groups',
] as const;
export type InsightQuery = (typeof INSIGHT_QUERIES)[number];

/** The two reads of the selected company's neighbourhood. They take one parameter, `company` (a company id), and are never recorded. */
export const COMPANY_GRAPH_QUERIES = ['insight_company_up', 'insight_company_down'] as const;
export type CompanyGraphQuery = (typeof COMPANY_GRAPH_QUERIES)[number];

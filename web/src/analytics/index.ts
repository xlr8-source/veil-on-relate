// The analytics module: contract parsers, the query and feature lists, and the dossier, signals, run records, privacy rules and Insights
// read model built from them. PAGES-P0 made the parsers and the two lists; PAGES-P2 built the rest (world, dossier, signals, runs, privacy, insights).
import featuresFile from '../../../contracts/relate_features.json';
import { parseFeatures } from './parse';
import type { RelateFeature } from './types';

export * from './types';
export { parseFacts, parseFeatures, parseInsights, parseQueries, parseRuns } from './parse';
/** contracts/relate_analytics.json, parsed, with every `ref` resolved to the template text byte for byte (QUERIES), and the run of one analytic. */
export { QUERIES, runFor } from './runs';
export { OWNER_CARDS, buildDossier, ownerLabelOf } from './dossier';
export { isUndisclosed, signalsOf, statementWords } from './signals';
export { PrivacyError, assertPublic, findLeaks, personText, verdictHits } from './privacy';
export { LOOPS_SHOWN, METHOD, companyNumber, insightsView } from './insights';
export type { BlockView, CompanyLink, InsightsView } from './insights';
export { companyIdOf, loadWorld, makeWorld, measurePage, useWorld } from './world';
export type { WorldState } from './world';

/** contracts/relate_features.json, parsed. A feature shows on Built on Relate only with status shipped. */
export const FEATURES: RelateFeature[] = parseFeatures(featuresFile);

// The words of tier 2 (AI-BRAIN-DESIGN sec 3.3 and 3.7): what the page and the model read when a model-written query is cut, refused or stopped.
// A leaf file with no imports, so tabEngine.ts (page side) and agent/render.ts can both read it without one importing the other.
export const TIER2_OFF_MEMORY = 'This browser holds Relate in memory, so written queries are off here. The fixed questions still work.';
export const TIER2_CUT = 'Relate found more than 200 rows; this answer uses the first 200.';
export const TIER2_TIMEOUT = 'This query ran longer than 5 seconds, so Relate was restarted in your tab. Nothing was changed.';
export const TIER2_TOO_LARGE = 'This answer was bigger than 1 MiB, so Relate did not return it. Ask for fewer rows or fewer columns.';
export const TIER2_NOT_READY = 'Relate is not ready in this tab, so this query did not run.';
export const TIER2_STOPPED = 'Relate stopped in this tab while it ran this query, so there is no answer from it.';
export const TIER2_NO_ROWS = 'The query ran and returned no rows.';
export const TIER2_TABLE_TITLE = 'Rows Relate returned';
export const TIER2_QUERY_NAME = 'read_cypher';

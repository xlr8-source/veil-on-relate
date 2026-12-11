import type { FixedRef } from '../core/relate/runner';
import type { JsonObject } from '../contracts/common';
import { QUEUE_READS } from './flags';
import { buildModel, type InsightsModel } from './model';
import { insightRead, runQuery } from './run';
import type { InsightRows } from './shape';

/** A fixed read of a door (a RelateEngine's `query`): null when the door cannot answer. */
export type FixedQuery = (ref: FixedRef, params: JsonObject) => Promise<{ rows: JsonObject[]; truncated: boolean; ms: number | null } | null>;

/**
 * The Insights flag ranking of a file, asked of a fixed-read door: the nine flags' reads, then the one calculation the Insights page runs (buildModel). Every caller that
 * ranks companies by their flags reads it here, so no second flag count exists. Null when any read could not be had in full; `ms` is the reads' engine time.
 */
export async function readQueue(query: FixedQuery): Promise<{ queue: NonNullable<InsightsModel['queue']>; ms: number } | null> {
  const read = insightRead('relate_tab', async (ref, params) => {
    const result = await query(ref, params);
    if (!result) throw new Error('Read unavailable');
    return result;
  });
  const raw: InsightRows = {};
  let ms = 0;
  for (const cohort of QUEUE_READS) {
    const result = await runQuery(cohort, read);
    if (result.data === null) return null;
    raw[cohort] = result.data;
    ms += result.ms ?? 0;
  }
  const queue = buildModel(raw).queue;
  return queue ? { queue, ms } : null;
}

import { blankRead, insightRead, runQuery, type InsightRead } from '../run';
import { validatePeopleRows } from './shape';
import type { PeopleQuery } from './texts';

export const blankPeopleRead = (id: PeopleQuery, status: 'waiting' | 'not_run') => blankRead(id, status);

const validatedRead = (id: PeopleQuery, read: InsightRead): InsightRead => insightRead(read.by, async (ref, params) => {
  const result = await read(ref, params);
  if (!result.truncated && Array.isArray(result.rows)) validatePeopleRows(id, result.rows);
  return result;
});

/** Run a fixed People query through the Insights read door. Only complete live reads carry rows. */
export const runPeopleQuery = (id: PeopleQuery, read: InsightRead) =>
  read.by === 'recorded' ? Promise.resolve(blankPeopleRead(id, 'not_run')) : runQuery(id, validatedRead(id, read));

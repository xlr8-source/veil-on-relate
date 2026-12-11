// What the People section runs, and when. The page hands it its read (the live door of this load): the six fixed People texts run one at a time in their run order (cheap first), each read
// kept as it lands. A recorded read runs nothing (the people cards are never recorded). A new read, or leaving the page, drops what an older run was still going to say.
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { JsonObject } from '../../../contracts/common';
import type { Read } from '../../../insights/model';
import { PEOPLE_QUERIES, type PeopleQuery } from '../../../insights/people/texts';
import { blankPeopleRead, runPeopleQuery } from '../../../insights/people/run';
import type { InsightRead } from '../../../insights/run';

export type PeopleReads = Record<PeopleQuery, Read<JsonObject[]>>;
const blank = (status: 'waiting' | 'not_run'): PeopleReads => Object.fromEntries(PEOPLE_QUERIES.map((id) => [id, blankPeopleRead(id, status)])) as PeopleReads;

export function usePeople(read: InsightRead): { reads: PeopleReads; retry: ((id: string) => void) | null } {
  const live = read.by !== 'recorded';
  const [reads, setReads] = useState<PeopleReads>(() => blank(live ? 'waiting' : 'not_run'));
  const turn = useRef(0);
  useEffect(() => {
    const mine = ++turn.current;
    setReads(blank(live ? 'waiting' : 'not_run'));
    if (!live) return () => { turn.current++; };
    void (async () => {
      for (const id of PEOPLE_QUERIES) {
        const run = await runPeopleQuery(id, read);
        if (mine !== turn.current) return;
        setReads((prev) => ({ ...prev, [id]: run }));
      }
    })();
    return () => { turn.current++; };
  }, [read, live]);
  const retry = useCallback((id: string) => {
    const mine = turn.current;
    void runPeopleQuery(id as PeopleQuery, read).then((run) => { if (mine === turn.current) setReads((prev) => ({ ...prev, [id]: run })); });
  }, [read]);
  return { reads, retry: live ? retry : null };
}

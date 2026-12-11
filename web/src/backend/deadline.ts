/** The most the paragraph of verified facts may take to compose (OWNER-1068): past this the answer goes without it. */
export const SUMMARY_DEADLINE_MS = 5_000;

/**
 * `work`, or `late` when `ms` runs out first (REVIEW-1205-G: one wait-with-a-limit for the question's deadline, the paragraph's cap and the page's paragraph hook). `onLate` runs when the
 * deadline wins, to tell the work to stop; the work is let go either way (a promise cannot be cancelled), and the timer is cleared whichever wins.
 */
export async function withDeadline<T>(work: Promise<T>, ms: number, late: T, onLate?: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<T>((resolve) => { timer = setTimeout(() => { onLate?.(); resolve(late); }, ms); })]);
  } finally { clearTimeout(timer); }
}

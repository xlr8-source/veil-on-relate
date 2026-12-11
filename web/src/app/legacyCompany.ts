// OWNER-1061 (owner #1061): the company page is gone. An address it once had (a bookmark, a saved link) still opens something: Trace in Explore, on that company, or on the
// Trace list when the number is no company number. It goes through the address Explore already reads (modes.ts modeHref: ?mode=relate&subject=<id>), so there is one way to open Trace.
import { companyIdOf } from '../analytics/world';
import { modeHref } from '../pages/explore/modes';
import { normalisePath } from './router';

/** The Trace address an old `#/company/<number>` stands for, or null for any other address. No store is named, so the subject is the demo's, as the old page's was. */
export function oldCompanyAddress(raw: string): string | null {
  const parts = normalisePath(raw).split('/'); // '/company/ZZ030005' -> ['', 'company', 'ZZ030005']
  if (parts.length !== 3 || parts[1] !== 'company' || parts[2] === '') return null;
  let number = '';
  try { number = decodeURIComponent(parts[2]!); } catch { /* not a number: the Trace list */ }
  return modeHref('relate', companyIdOf(number));
}

// OWNER-1061 (owner #1061): the company page is gone. An old address of it (a bookmark, a saved link) opens Trace in Explore, through the address Explore already reads
// (modes.ts modeHref: ?mode=relate&subject=<id>), on that company, or on the Trace list when the number is no company number. No page of its own, no 404.
import { describe, expect, it } from 'vitest';
import { modeHref } from '../pages/explore/modes';
import { matchRoute } from './router';
import { oldCompanyAddress } from './legacyCompany';

describe('an old company-page address opens Trace on that company', () => {
  it('is the Trace address Explore already reads, with the company id as the subject', () => {
    expect(oldCompanyAddress('#/company/ZZ030005')).toBe(modeHref('relate', 'c:ZZ030005'));
    expect(oldCompanyAddress('#/company/ZZ030005')).toBe('#/explore?mode=relate&subject=c%3AZZ030005');
  });
  it('reads the number as the old page did: either case, with or without the # or a trailing slash, and drops a query', () => {
    const want = '#/explore?mode=relate&subject=c%3AZZ030005';
    for (const raw of ['#/company/zz030005', '/company/ZZ030005', '#/company/ZZ030005/', '#/company/ZZ030005?case=abc']) expect(oldCompanyAddress(raw), raw).toBe(want);
  });
  it('names no store, so the subject is the demo\'s (an open file keeps its own Trace start)', () => {
    expect(oldCompanyAddress('#/company/ZZ030005')).not.toContain('store=');
  });
});

describe('an old company-page address with no company number in it opens the Trace list', () => {
  it('a number that is not 2 to 10 letters and digits, or does not decode', () => {
    for (const raw of ['#/company/a', '#/company/a%2Fb', '#/company/ZZ%200', '#/company/%E0%A4%A', '#/company/ABCDEFGHIJK']) expect(oldCompanyAddress(raw), raw).toBe(modeHref('relate'));
    expect(modeHref('relate')).toBe('#/explore?mode=relate');
  });
});

describe('any other address is not its business', () => {
  it('returns null, so the router answers as it always did', () => {
    for (const raw of ['', '#/', '#/explore', '#/explore?mode=relate&subject=c%3AZZ030005', '#/insights', '#/company', '#/company/', '#/company/ZZ030005/extra', '#/companies/ZZ030005', '#/x/company/ZZ030005']) {
      expect(oldCompanyAddress(raw), raw).toBeNull();
    }
  });
  it('the router itself has no company route any more: the old address matches nothing there', () => {
    expect(matchRoute('#/company/ZZ030005').route.id).toBe('notfound');
  });
});

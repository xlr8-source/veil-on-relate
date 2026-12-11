import { describe, expect, it } from 'vitest';
import { ROUTES, hrefFor, matchRoute, normalisePath } from './router';

describe('router: five routes', () => {
  it('has exactly landing, explore, insights, how and about (the company page is gone, owner #1061)', () => {
    expect(ROUTES.map((r) => r.id)).toEqual(['landing', 'explore', 'insights', 'how', 'about']);
  });

  it('matches each path to its route', () => {
    expect(matchRoute('/').route.id).toBe('landing');
    expect(matchRoute('/explore').route.id).toBe('explore');
    expect(matchRoute('/insights').route.id).toBe('insights');
    expect(matchRoute('/how-it-works').route.id).toBe('how');
    expect(matchRoute('/about').route.id).toBe('about');
  });

  it('has no company page: /company/<number> matches no route here (legacyCompany.ts sends an old address to Trace before the router is asked), and a bare /company never did', () => {
    expect(matchRoute('/company/ZZ000501').route.id).toBe('notfound');
    expect(matchRoute('/company').route.id).toBe('notfound');
  });

  it('an unknown path gives the notfound route, never a throw', () => {
    for (const p of ['/nope', '/relate', '/explore/extra', '/company/a/b', '/explore//', '/%E0%A4%A']) {
      expect(matchRoute(p).route.id, p).toBe('notfound');
    }
  });

  it('normalises hash input: leading hash, missing slash, query, trailing slash', () => {
    expect(normalisePath('#/explore')).toBe('/explore');
    expect(normalisePath('#explore')).toBe('/explore');
    expect(normalisePath('')).toBe('/');
    expect(normalisePath('#/explore/')).toBe('/explore');
    expect(normalisePath('#/explore?x=1')).toBe('/explore');
    expect(matchRoute('#/explore?x=1').route.id).toBe('explore');
  });

  it('builds links back from a route id, and refuses an id that is no route', () => {
    expect(hrefFor('landing')).toBe('#/');
    expect(hrefFor('explore')).toBe('#/explore');
    expect(hrefFor('how')).toBe('#/how-it-works');
    expect(hrefFor('about')).toBe('#/about');
    expect(() => hrefFor('company' as never)).toThrow(/no such route/);
  });
});

describe('router: nav labels', () => {
  it('lists the top pages in order', () => {
    const navLabels = ROUTES.filter((r) => r.nav).map((r) => r.label);
    expect(navLabels).toEqual(['Home', 'Explore', 'Insights', 'How it works', 'About']);
  });
});

describe('the query part of the hash (the Landing hands its question to Explore, and #/?hero=off is the timing seam)', () => {
  it('reads the parameters after the question mark, and none when there is no query', async () => {
    const { queryOf } = await import('./router');
    expect(queryOf('#/explore?ask=who%20owns%20it').get('ask')).toBe('who owns it');
    expect(queryOf('/?hero=off').get('hero')).toBe('off');
    expect(queryOf('#/explore').get('ask')).toBeNull();
    expect(queryOf('').toString()).toBe('');
  });
  it('the route still matches with a query on it', () => {
    expect(matchRoute('#/explore?ask=x').route.id).toBe('explore');
    expect(matchRoute('/?hero=off').route.id).toBe('landing');
  });
});

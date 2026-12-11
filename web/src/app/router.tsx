// Routes use the URL hash, so one static file server serves every page and a reload keeps the place.
// Pure matching functions first (tested without a DOM); the hook and Link at the bottom.
import type { AnchorHTMLAttributes } from 'preact';
import { useEffect, useState } from 'preact/hooks';

export type RouteId = 'landing' | 'explore' | 'insights' | 'how' | 'about';
export interface Route {
  id: RouteId;
  /** Path pattern; a `:name` segment is a parameter. */
  path: string;
  label: string;
  /** Shown in the top nav. */
  nav: boolean;
}

export const ROUTES: readonly Route[] = [
  { id: 'landing', path: '/', label: 'Home', nav: true },
  { id: 'explore', path: '/explore', label: 'Explore', nav: true },
  { id: 'insights', path: '/insights', label: 'Insights', nav: true },
  { id: 'how', path: '/how-it-works', label: 'How it works', nav: true },
  { id: 'about', path: '/about', label: 'About', nav: true },
];

export interface Match {
  route: Route | { id: 'notfound'; path: string; label: string; nav: false };
  params: Record<string, string>;
}
const NOT_FOUND: Match['route'] = { id: 'notfound', path: '*', label: 'Not found', nav: false };

/** '#/explore/?x=1' becomes '/explore'. Empty input is the landing path. */
export function normalisePath(raw: string): string {
  let p = raw.startsWith('#') ? raw.slice(1) : raw;
  const q = p.search(/[?]/);
  if (q >= 0) p = p.slice(0, q);
  if (!p.startsWith('/')) p = '/' + p;
  if (p.length > 1 && p.endsWith('/') && !p.endsWith('//')) p = p.slice(0, -1);
  return p;
}

/** The query part of the hash: '#/explore?ask=who' gives ask=who. Empty when there is none. */
export function queryOf(raw: string): URLSearchParams {
  const i = raw.indexOf('?');
  return new URLSearchParams(i >= 0 ? raw.slice(i + 1) : '');
}

export function matchRoute(raw: string): Match {
  const path = normalisePath(raw);
  const parts = path === '/' ? [] : path.slice(1).split('/');
  for (const route of ROUTES) {
    const pattern = route.path === '/' ? [] : route.path.slice(1).split('/');
    if (pattern.length !== parts.length) continue;
    const params: Record<string, string> = {};
    let ok = true;
    for (let i = 0; i < pattern.length && ok; i++) {
      const want = pattern[i]!;
      const got = parts[i]!;
      if (want.startsWith(':')) {
        try {
          if (got === '') ok = false;
          else params[want.slice(1)] = decodeURIComponent(got);
        } catch {
          ok = false;
        }
      } else ok = want === got;
    }
    if (ok) return { route, params };
  }
  return { route: NOT_FOUND, params: {} };
}

export function hrefFor(id: RouteId, params: Record<string, string> = {}): string {
  const route = ROUTES.find((r) => r.id === id);
  if (!route) throw new Error(`no such route: ${id}`);
  const path = route.path
    .split('/')
    .map((seg) => {
      if (!seg.startsWith(':')) return seg;
      const v = params[seg.slice(1)];
      if (v === undefined) throw new Error(`route ${id} needs the parameter ${seg.slice(1)}`);
      return encodeURIComponent(v);
    })
    .join('/');
  return '#' + path;
}

/** The current hash, live. On the server it is empty, which is the landing path. */
export function useHashPath(): string {
  const read = () => (typeof window === 'undefined' ? '' : window.location.hash);
  const [hash, setHash] = useState(read);
  useEffect(() => {
    const onChange = () => setHash(read());
    window.addEventListener('hashchange', onChange);
    onChange(); // the hash may have moved between the first render and this effect
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return hash;
}

export function Link({ to, params, ...rest }: { to: RouteId; params?: Record<string, string> } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'role'>) {
  return <a href={hrefFor(to, params)} {...rest} />;
}

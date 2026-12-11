import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Backend, Health } from '../backend/types';
import { BRAND_LINE, CREDIT_TEXT, CREDIT_URL, PARTNER_MARK, RELATE_LOGO_HEIGHT, TRADEMARK_LINE } from '../brand';
import { RelateLogo } from '../RelateLogo';
import { About } from '../pages/about';
import { Explore } from '../pages/explore';
import { How } from '../pages/how';
import { Insights } from '../pages/insights';
import { Landing } from '../pages/landing';
import { REPO_URL } from '../pages/shared/config';
import { SourceLines } from '../pages/shared/footer';
import { L } from '../pages/shared/layoutStrings';
import { P } from '../pages/shared/strings';
import { BackendContext, ThemeContext, useBackend, type Theme } from './context';
import { oldCompanyAddress } from './legacyCompany';
import { Link, ROUTES, matchRoute, normalisePath, queryOf, useHashPath, type Match } from './router';
import '../pages/shared/page.css';
import '../pages/about/about.css';
import './shell.css';
import '../theme/tokens.css';
import '../theme/typography.css';
import '../theme/motion.css';
import '../theme/ask.css';
import '../theme/header.css';

// Asset URLs go through the bundler so the landing page and the app page (one folder deeper) both find the files.
const LOCKUP_LIGHT = new URL('../../public/brand/lockup-light.svg', import.meta.url).href;
const LOCKUP_DARK = new URL('../../public/brand/lockup-dark.svg', import.meta.url).href;

export { useBackend };

function DoorLine() {
  const backend = useBackend();
  const [health, setHealth] = useState<Health | null>(null);
  useEffect(() => {
    let live = true;
    backend.health().then((h) => live && setHealth(h), () => live && setHealth(null));
    return () => {
      live = false;
    };
  }, [backend]);
  return (
    <p className="shell-door" data-door={health?.door ?? 'unknown'}>
      {health ? `Data door: ${health.door}. Relate ${health.relate}.` : 'Connecting to the data door.'}
    </p>
  );
}

function Page({ match, search }: { match: Match; search: URLSearchParams }) {
  const { route } = match;
  if (route.id === 'landing') return <Landing hero={search.get('hero') !== 'off'} />;
  if (route.id === 'explore') return <Explore ask={search.get('ask') ?? undefined} mode={search.get('mode')} subject={search.get('subject')} subjectStore={search.get('store')} />;
  if (route.id === 'insights') return <Insights />; // the page says its own door (live in the tab), not the shell's generic line
  if (route.id === 'how') return <How />;
  if (route.id === 'about') return <About />;
  return (
    <main className="shell-main" data-route={route.id}>
      <h1>{route.label}</h1>
      <p>There is no page at this address.</p>
      <DoorLine />
    </main>
  );
}

/** The footer credit (compact on Explore, where the footer sits inside the 100 dvh column; every line is kept). The credit is the Relate logo ALONE (#667: no "powered by", no words beside it), the link to relatedb.ai, named "Relate by Neo4j"; the one credit of every page, never in the header (D-62). With the brand switch off there is no logo, so the link is the name in words. With the switch on the trademark line follows, last; off: no line. */
function Credit({ compact }: { compact: boolean }) {
  return (
    <footer className="brand-footer" data-footer="" {...(compact ? { 'data-compact': '' } : {})}>
      <SourceLines />
      <a className="credit" href={CREDIT_URL} rel="noopener noreferrer">
        {PARTNER_MARK ? <RelateLogo mark={{ ...PARTNER_MARK, alt: CREDIT_TEXT }} height={RELATE_LOGO_HEIGHT.footer} /> : CREDIT_TEXT}
      </a>
      {TRADEMARK_LINE ? <p className="credit-trademark">{TRADEMARK_LINE}</p> : null}
    </footer>
  );
}

const rootData = (): DOMStringMap | null => (typeof document === 'undefined' ? null : document.documentElement?.dataset ?? null);
const readTheme = (): Theme => (rootData()?.['theme'] === 'dark' ? 'dark' : 'light');

/** The header icons (RV28, RV30): 20 px, drawn in the text colour only, so both themes and forced colours recolour them. */
type Icon = 'moon' | 'sun' | 'github';
const ICON_BOX: Record<Icon, string> = { moon: '0 0 20 20', sun: '0 0 20 20', github: '0 0 16 16' };
function HeaderIcon({ icon }: { icon: Icon }) {
  return (
    <svg className="shell-icon" data-icon={icon} viewBox={ICON_BOX[icon]} width="20" height="20" aria-hidden="true" focusable="false">
      {icon === 'moon' ? (
        <path d="M16.25 12.4A6.75 6.75 0 0 1 7.6 3.75a6.75 6.75 0 1 0 8.65 8.65z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" />
      ) : icon === 'sun' ? (
        <>
          <circle cx="10" cy="10" r="3.25" fill="none" stroke="currentColor" stroke-width="1.5" />
          <path d="M10 2.5v1.75M10 15.75v1.75M2.5 10h1.75M15.75 10h1.75M4.7 4.7l1.24 1.24M14.06 14.06l1.24 1.24M4.7 15.3l1.24-1.24M14.06 5.94l1.24-1.24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
        </>
      ) : (
        // The GitHub mark (Primer Octicons mark-github, 16 px), unchanged, one colour: see web/THIRD-PARTY.md.
        <path fill="currentColor" fill-rule="evenodd" d={GITHUB_MARK} />
      )}
    </svg>
  );
}
const GITHUB_MARK =
  'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z';

/**
 * The theme switch: an icon button whose full name is the accessible name and tooltip.
 */
function Switch({ control, label, icon, on, toggle }: { control: string; label: string; icon: Icon; on: boolean; toggle: () => void }) {
  return (
    <button type="button" className="shell-switch" data-control={control} aria-label={label} title={label} aria-pressed={on ? 'true' : 'false'} onClick={toggle}>
      <HeaderIcon icon={icon} />
    </button>
  );
}

function Shell({ path, children }: { path: string; children: (m: Match, search: URLSearchParams) => ComponentChildren }) {
  const match = matchRoute(path);
  // A page switch opens the new page at its top (#921). The address is the hash route, so the browser does not scroll on a switch and the document keeps the place of the page it left.
  // Keyed on the path alone: a query that changes on the same page (Explore writes its own) keeps the place, and the first draw keeps the browser's own restore. Before paint, so no frame shows the old place.
  const here = normalisePath(path);
  const shown = useRef(here);
  useLayoutEffect(() => {
    if (shown.current === here) return;
    shown.current = here;
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function') window.scrollTo(0, 0);
  }, [here]);
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    document.title = BRAND_LINE;
  }, []);
  useEffect(() => {
    const d = rootData();
    if (d) d['theme'] = theme;
  }, [theme]);
  // The phone menu: a disclosure. Escape closes it and gives focus back to its button; a press outside the header closes it (the listener
  // exists only while it is open); choosing a page closes it.
  const [menu, setMenu] = useState(false);
  const bar = useRef<HTMLElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    if (!menu || typeof document === 'undefined' || typeof document.addEventListener !== 'function') return;
    const away = (e: Event) => {
      let n = e.target as Node | null;
      while (n) {
        if (n === (bar.current as unknown as Node)) return;
        n = n.parentNode;
      }
      setMenu(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [menu]);
  const page = match.route.id;
  return (
    <ThemeContext.Provider value={theme}>
      <div className="shell" data-page={page}>
        <header
          className="brand-bar" ref={bar}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || !menu) return;
            setMenu(false);
            menuBtn.current?.focus();
          }}
        >
          <Link to="landing" className="brand-home" aria-label={BRAND_LINE}>
            <img className="lockup lockup-light" src={LOCKUP_LIGHT} alt="" width="78" height="22" />
            <img className="lockup lockup-dark" src={LOCKUP_DARK} alt="" width="78" height="22" />
          </Link>
          <span className="brand-divider" aria-hidden="true" />
          <div className="brand-menu" id="brand-menu" data-open={menu ? 'true' : 'false'}>
            <nav className="brand-nav" aria-label="Main" onClick={() => setMenu(false)}>
              {ROUTES.filter((r) => r.nav).map((r) => (
                <Link key={r.id} to={r.id} aria-current={page === r.id ? 'page' : undefined}>{r.label}</Link>
              ))}
            </nav>
            <span className="brand-tools">
              <Switch control="theme" label={P.switches.theme} icon={theme === 'dark' ? 'sun' : 'moon'} on={theme === 'dark'} toggle={() => setTheme(theme === 'dark' ? 'light' : 'dark')} />
              <a className="shell-gh" data-link="github" href={REPO_URL} target="_blank" rel="noopener" aria-label={P.switches.github} title={P.switches.github}>
                <HeaderIcon icon="github" />
              </a>
            </span>
          </div>
          <button
            type="button" className="brand-menu-btn" data-control="menu" ref={menuBtn}
            aria-label={L.menu.label} title={L.menu.label} aria-expanded={menu ? 'true' : 'false'} aria-controls="brand-menu"
            onClick={() => setMenu(!menu)}
          >
            <svg className="brand-menu-icon" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" focusable="false">
              <path d={menu ? 'M5 5l10 10M15 5L5 15' : 'M3.5 6h13M3.5 10h13M3.5 14h13'} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
          </button>
        </header>
        {children(match, queryOf(path))}
        <Credit compact={page === 'explore'} />
      </div>
    </ThemeContext.Provider>
  );
}

/** The whole app. `path` is for tests and server rendering; in the browser it follows the URL hash. */
export function App({ backend, path }: { backend: Backend; path?: string }) {
  const live = useHashPath();
  const asked = path ?? live;
  // OWNER-1061: an old company-page address is drawn as the Trace address it stands for (no frame of a not-found page), and in the browser the address itself is replaced by it.
  const trace = oldCompanyAddress(asked);
  useEffect(() => {
    if (trace !== null && path === undefined) window.location.replace(trace);
  }, [trace, path]);
  return (
    <BackendContext.Provider value={backend}>
      <Shell path={trace ?? asked}>{(m, search) => <Page match={m} search={search} />}</Shell>
    </BackendContext.Provider>
  );
}

// The Landing's hero: a decorative network of invented companies with one ownership chain traced to an owner whose name is withheld.
// It takes no data and no children and draws no headline and no ask field (the Landing places those). The root is one element,
// data-hero="still" first and "live" once the engine has drawn a frame. Inside it, one image with one accessible name; everything in it
// is decoration and nothing in it takes focus. It does not size itself to the viewport: it fills its parent's width at a fixed aspect
// ratio (the wide box, or the phone box under 700 px), and the still and the canvases fill it.
//
// The still (two small SVG layers per box) paints with the page. The engine (canvas, tags, pointer) is a separate chunk, fetched by
// dynamic import once the page has loaded, painted and gone idle, and never started in forced colours or when live is false.
import type { JSX } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import './home-hero.css';
import { buildGraph } from './graph';
import { BOXES } from './layout';
import { whenSettled } from './settle';
import { stillBackground, stillChain } from './still';
import { HERO_NAME } from './strings';

export interface HomeHeroProps {
  /** Which palette to use. Default: the page's. An explicit theme is written on the root. */
  theme?: 'light' | 'dark';
  /** False keeps the still alone, with the chain lit (the page's hero=off seam). Default true. */
  live?: boolean;
  /** Extra class on the root, so the page can size and place it. */
  className?: string;
}

/** The one decision the effect uses. */
export const shouldStartLive = (live: boolean, forcedColours: boolean): boolean => live && !forcedColours;

const FORCED = '(forced-colors: active)';

export function HomeHero(props: HomeHeroProps): JSX.Element {
  const { theme, live = true, className } = props;
  const [state, setState] = useState<'still' | 'live'>('still');
  const stage = useRef<HTMLDivElement>(null);
  // four small strings, built once: the network and the chain of each box
  const stills = useMemo(() => {
    const wide = buildGraph('wide');
    const tall = buildGraph('tall');
    return stillBackground(wide) + stillBackground(tall) + stillChain(wide) + stillChain(tall);
  }, []);

  useEffect(() => {
    const host = stage.current;
    if (!host || typeof window.matchMedia !== 'function' || !shouldStartLive(live, window.matchMedia(FORCED).matches)) return undefined;
    let stop: () => void = () => undefined;
    let gone = false;
    const cancel = whenSettled(() => {
      import('./start').then((m) => {
        if (gone) return;
        stop = m.mountHero({ host, onLive: () => setState('live') });
      }, () => undefined);
    });
    return () => { gone = true; cancel(); stop(); setState('still'); };
  }, [live]);

  return (
    <div
      data-hero={state}
      data-live={live ? 'on' : 'off'}
      data-theme={theme}
      class={['home-hero', className ?? ''].filter(Boolean).join(' ')}
      style={{ aspectRatio: `${BOXES.wide.w} / ${BOXES.wide.h}`, width: '100%' }}
    >
      <div class="hh-pic" role="img" aria-label={HERO_NAME}>
        <div class="hh-grid" aria-hidden="true" />
        <div class="hh-still" aria-hidden="true" dangerouslySetInnerHTML={{ __html: stills }} />
        <div class="hh-stage" ref={stage} />
      </div>
    </div>
  );
}

// The icons of the Insights page, on one 24 grid. The names are the page's sections and tiles.
// Lucide (ISC licence) paths, copied inline: flag, chains, address, dormant (holdings), nocontrol, dataset, status, years, sectors, bands, ranked (queue). "loops" and "offshore" are drawn
// here on the same grid and stroke, because no Lucide icon carries the meaning. "copy" and "check" (the selected company's copy button and its Copied state) are Lucide too. The stroke is set in CSS (insights.css `.ins-ico`, non-scaling), so every size has one thin weight.
import type { JSX } from 'preact';

export type IconName = 'dataset' | 'loops' | 'chains' | 'offshore' | 'address' | 'phoenix' | 'holdings' | 'people' | 'queue' | 'flag' | 'nocontrol' | 'status' | 'years' | 'sectors' | 'bands' | 'copy' | 'check';

const GLYPHS: Record<IconName, JSX.Element> = {
  flag: <path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528" />,
  // custom: a company ring whose control line leaves it, goes round and comes back into it
  loops: <><circle cx="12" cy="18" r="2.75" /><path d="M7.97 16.83A7.5 7.5 0 1 1 16.03 16.83" /><path d="M19.4 17 16.03 16.83 17.3 13.7" /></>,
  chains: <><path d="m10.586 5.414-5.172 5.172" /><path d="m18.586 13.414-5.172 5.172" /><path d="M6 12h12" /><circle cx="12" cy="20" r="2" /><circle cx="12" cy="4" r="2" /><circle cx="20" cy="12" r="2" /><circle cx="4" cy="12" r="2" /></>,
  // custom: an island over water (the two wave strokes are Lucide "waves")
  offshore: <><path d="M4.5 13.5C6.5 8 9 5 11.5 5c3 0 5.5 4 8 8.5" /><path d="M2 17q2.5 2 5 0t5 0 5 0 5 0" /><path d="M2 21q2.5 2 5 0t5 0 5 0 5 0" /></>,
  address: <><path d="M10 12h4" /><path d="M10 8h4" /><path d="M14 21v-3a2 2 0 0 0-4 0v3" /><path d="M6 10H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2" /><path d="M6 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" /></>,
  phoenix: <path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4" />,
  holdings: <path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401" />,
  nocontrol: <><path d="M2 21a8 8 0 0 1 13.292-6" /><circle cx="10" cy="8" r="5" /><path d="M22 19h-6" /></>,
  dataset: <><ellipse cx="12" cy="5" rx="9" ry="3" /><path d="M3 5V19A9 3 0 0 0 21 19V5" /><path d="M3 12A9 3 0 0 0 21 12" /></>,
  status: <path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2" />,
  years: <><path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" /><path d="M8 13h.01" /><path d="M12 13h.01" /><path d="M16 13h.01" /><path d="M8 17h.01" /><path d="M12 17h.01" /><path d="M16 17h.01" /></>,
  sectors: <><path d="M12 16h.01" /><path d="M16 16h.01" /><path d="M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5a.5.5 0 0 0-.769-.422l-4.462 2.844A.5.5 0 0 1 15 10.5v-2a.5.5 0 0 0-.769-.422L9.77 10.922A.5.5 0 0 1 9 10.5V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2z" /><path d="M8 16h.01" /></>,
  bands: <><line x1="19" x2="5" y1="5" y2="19" /><circle cx="6.5" cy="6.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /></>,
  people: <><circle cx="9" cy="8" r="3.5" /><path d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 4.5a3.5 3.5 0 0 1 0 7M22 21v-2a4 4 0 0 0-3-3.9" /></>,
  copy: <><rect width="14" height="14" x="8" y="8" rx="2" ry="2" /><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  queue: <><path d="M11 5h10" /><path d="M11 12h10" /><path d="M11 19h10" /><path d="M4 4h1v5" /><path d="M4 9h2" /><path d="M6.5 20H3.4c0-1 2.6-1.925 2.6-3.5a1.5 1.5 0 0 0-2.6-1.02" /></>,
};

export const ICON_NAMES = Object.keys(GLYPHS) as readonly IconName[];

/** One icon: a decoration (the word next to it carries the meaning), 16 px unless `size` says otherwise. */
export function Icon({ name, size = 16 }: { name: IconName; size?: number }): JSX.Element {
  return <svg class="ins-ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" focusable="false">{GLYPHS[name]}</svg>;
}

// The graph's colours, read from the theme tokens (theme/tokens.css) so light, dark, high contrast and forced colours all work
// with no colour written here. `read` takes a getter so the parsing is testable without a DOM.

export interface GraphTheme {
  /** A person's colour (a solid disc). */
  node: string;
  /** A company's colour (a ring with an empty centre) and a holding's (a ring with a centre dot): kinds.ts. */
  nodeCompany: string;
  nodeHolding: string;
  nodeDim: string;
  link: string;
  linkDim: string;
  linkHover: string;
  linkWidth: number;
  chain: string;
  text: string;
  liveText: string;
  muted: string;
  ground: string;
  /** The stage colour: what an edge label is knocked out to. */
  well: string;
}

export const FALLBACK_THEME: GraphTheme = {
  node: '#57546a', nodeCompany: '#16508f', nodeHolding: '#a85400', nodeDim: '#858296', link: '#77748a', linkDim: '#807c8d', linkHover: '#251825', linkWidth: 2, chain: '#852783',
  text: '#16141b', liveText: '#7a2fb0', muted: '#4f4c59', ground: '#f4f3f7', well: '#eae8ef',
};

const num = (s: string, d: number): number => {
  const v = parseFloat(s);
  return Number.isFinite(v) ? v : d;
};

/** A colour as a resolver returns it: a value sigma can parse (see sigmaCanParse). */
export type ColourResolver = (value: string) => string;

const SIGMA_HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const SIGMA_RGB = /^\s*rgba?\s*\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[0-9.]+\s*)?\)\s*$/i;

/**
 * True for the colour forms sigma's parser reads correctly: hex (3, 6 or 8 digits), rgb() or rgba() with whole numbers and commas,
 * and `transparent`. Anything else (a system colour such as CanvasText, var(), color(), oklch(), a named colour) it reads as opaque
 * black, so it must be resolved first.
 */
export function sigmaCanParse(value: string): boolean {
  const v = value.trim();
  return v.toLowerCase() === 'transparent' || SIGMA_HEX.test(v) || SIGMA_RGB.test(v);
}

/**
 * `get` reads one custom property. `resolve` turns whatever it holds (a hex, a system colour in forced-colours mode, a named colour)
 * into a colour sigma can parse; without one the value must already parse. A value that does not parse falls back to the default
 * colour, so no colour that reaches sigma is ever one it would paint black by mistake.
 */
export function readTheme(get: (name: string) => string, resolve: ColourResolver = (v) => v): GraphTheme {
  const f = FALLBACK_THEME;
  const colour = (name: string, d: string): string => {
    const raw = get(name).trim();
    if (raw === '') return d;
    const out = resolve(raw).trim();
    return sigmaCanParse(out) ? out : d;
  };
  return {
    node: colour('--node', f.node), nodeCompany: colour('--node-company', f.nodeCompany), nodeHolding: colour('--node-holding', f.nodeHolding), nodeDim: colour('--node-dim', f.nodeDim),
    link: colour('--link', f.link), linkDim: colour('--link-dim', f.linkDim), linkHover: colour('--link-hover', f.linkHover),
    linkWidth: num(get('--link-width'), f.linkWidth), chain: colour('--chain', f.chain), text: colour('--text', f.text),
    liveText: colour('--live-text', f.liveText), muted: colour('--muted', f.muted), ground: colour('--ground', f.ground), well: colour('--well', f.well),
  };
}

/** `#rrggbb`, `#rgb`, `rgb()` or `rgba()` plus an alpha to `rgba(r, g, b, a)`. Anything else is returned unchanged. */
export function withAlpha(colour: string, alpha: number): string {
  const c = colour.trim();
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*[0-9.]+\s*)?\)$/i.exec(c);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${alpha})`;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (!m) return colour;
  const h = m[1]!.length === 3 ? m[1]!.split('').map((ch) => ch + ch).join('') : m[1]!;
  const n = parseInt(h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * Resolve a CSS colour in this document to `rgb()` or `rgba()`: the computed colour of a hidden probe element, which turns system
 * colours (forced colours), named colours and var() into real values. A colour function the browser keeps as it is (color-mix,
 * oklch) goes through a 1 px canvas, which gives its bytes.
 */
export function domColourResolver(doc: Document): ColourResolver {
  return (value) => {
    const host = doc.body ?? doc.documentElement;
    const probe = doc.createElement('span');
    probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;width:0;height:0';
    probe.style.color = value;
    if (probe.style.color === '') return value; // the browser refused it: leave it to fail the parse check
    host.appendChild(probe);
    try {
      const computed = doc.defaultView!.getComputedStyle(probe).color;
      if (sigmaCanParse(computed)) return computed;
      const ctx = doc.createElement('canvas').getContext('2d');
      if (!ctx) return computed;
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = computed;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Math.round(((a ?? 0) / 255) * 1000) / 1000})`;
    } finally {
      probe.remove();
    }
  };
}

/** The theme of a live document: computed custom properties of the root element. */
export function readDocumentTheme(doc: Document = document, stage?: HTMLElement): GraphTheme {
  const view = doc.defaultView!;
  const cs = view.getComputedStyle(doc.documentElement);
  const stageGround = stage && view.getComputedStyle(stage).getPropertyValue('--graph-stage-ground').trim();
  const theme = readTheme((name) => name === '--well' && stageGround ? stageGround : cs.getPropertyValue(name), domColourResolver(doc));
  // forced colours repaint every background with the system canvas, whatever --well holds
  const forced = typeof doc.defaultView!.matchMedia === 'function' && doc.defaultView!.matchMedia('(forced-colors: active)').matches;
  return forced ? { ...theme, well: theme.ground } : theme;
}

/** The motion tokens of motion.css in milliseconds, so scripted motion (camera, pulse, count) uses the same numbers as the CSS. */
export interface GraphMotion { fast: number; move: number; slow: number; light: number; count: number; stagger: number }
export const FALLBACK_MOTION: GraphMotion = { fast: 150, move: 240, slow: 400, light: 240, count: 400, stagger: 240 };

export function readMotion(get: (name: string) => string): GraphMotion {
  const ms = (name: string, d: number) => {
    const v = parseFloat(get(name));
    return Number.isFinite(v) ? v : d;
  };
  const f = FALLBACK_MOTION;
  return {
    fast: ms('--dur-fast', f.fast), move: ms('--dur-move', f.move), slow: ms('--dur-slow', f.slow), light: ms('--dur-light', f.light),
    count: ms('--dur-count', f.count), stagger: ms('--stagger-hop', f.stagger),
  };
}

export function readDocumentMotion(doc: Document = document): GraphMotion {
  const cs = doc.defaultView!.getComputedStyle(doc.documentElement);
  return readMotion((name) => cs.getPropertyValue(name));
}

// The own-v1 art in the form the component needs: the manifest (parsed, so a bad file fails loudly) and the svg split
// into root attributes and inner markup (ART.md section 1, "inline"). The files stay where the art lives.
import manifestJson from '../../public/assets/mascot/own-v1/manifest.json';
import svgSource from '../../public/assets/mascot/own-v1/v.svg?raw';
import { parseMascotManifest } from '../contracts/mascot';

export const V_MANIFEST = parseMascotManifest(manifestJson);

const ROOT = /^\s*<svg\b([^>]*)>([\s\S]*)<\/svg>\s*$/.exec(svgSource);
if (!ROOT) throw new Error('mascot: v.svg is not a single svg element');

/** Root attributes worth keeping when inlining: the class and the view box. The title link and the xmlns are dropped. */
export const V_SVG_ROOT_ATTRS: { class: string; viewBox: string } = (() => {
  const attrs = ROOT[1]!;
  const get = (name: string) => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attrs)?.[1];
  const cls = get('class');
  const viewBox = get('viewBox');
  if (!cls || !viewBox) throw new Error('mascot: v.svg root has no class or viewBox');
  return { class: cls, viewBox };
})();

/** Everything inside the svg, without the <title> and the eight empty fragment groups (their ids would repeat in a page). */
export const V_SVG_INNER: string = ROOT[2]!
  .replace(/<title\b[^>]*>[\s\S]*?<\/title>\s*/, '')
  .replace(/<g id="[\w-]+" class="vm-mark"\/>/g, '')
  .replace(/<!--[\s\S]*?-->\s*/g, '')
  .replace(/^\s+/, '');

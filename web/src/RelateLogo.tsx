import { logoSize, type PartnerMark } from './brand';

/**
 * Render the official artwork at its intrinsic aspect ratio in both themes (owner #710). The file's fill is `currentColor`, which an <img> cannot inherit
 * (it stays black), so the unmodified file is the MASK of a box that is painted in the theme's text colour (header.css, `[data-relate-logo]`). No plate, no
 * filter, no second copy of the file. The box carries the file's address and its size as custom properties; the name is the credit's (an empty one is decorative).
 */
export function RelateLogo({ mark, height, cls = '' }: { mark: PartnerMark; height: number; cls?: string }) {
  const { width } = logoSize(height);
  const style = `--relate-src:url("${mark.src}");--relate-w:${width}px;--relate-h:${height}px`;
  const klass = cls ? `relate-logo ${cls}` : 'relate-logo';
  return mark.alt ? (
    <span class={klass} style={style} data-relate-logo="" role="img" aria-label={mark.alt} />
  ) : (
    <span class={klass} style={style} data-relate-logo="" aria-hidden="true" />
  );
}

// The font of every label the graph draws: the UI sans (Figtree, weight 500). Sigma draws labels from a glyph atlas it builds on a
// canvas, so the face must be LOADED before the first glyph is made (a canvas does not wait for a web font: it paints the fallback
// instead, and the atlas keeps that for good). One module holds the names, so the atlas, the width estimate and the load agree.
export const LABEL_FAMILY = 'Figtree, system-ui, sans-serif';
export const LABEL_WEIGHT = '500';
export const LABEL_SIZE = 12;
/** What sigma's `labelFont` takes: weight, then family (its parser splits them). */
export const LABEL_FONT_SIGMA = `${LABEL_WEIGHT} ${LABEL_FAMILY}`;
/** The same face as a canvas font string, for measuring text. */
export const LABEL_FONT_CANVAS = `${LABEL_WEIGHT} ${LABEL_SIZE}px ${LABEL_FAMILY}`;
/** What `document.fonts.load` takes: it names the face to fetch, not the fallback list. */
export const LABEL_FONT_LOAD = `${LABEL_WEIGHT} ${LABEL_SIZE}px Figtree`;

export interface FontsLike { load(font: string, text?: string): Promise<unknown> }

/**
 * Resolves once the label face is loaded, or after `waitMs` (a slow network must not hold the graph back: the labels then use the
 * fallback sans, still a sans). Never rejects, and resolves at once when the page has no font API.
 */
export function ensureLabelFont(fonts: FontsLike | undefined = typeof document === 'undefined' ? undefined : document.fonts, waitMs = 2000): Promise<void> {
  if (!fonts || typeof fonts.load !== 'function') return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, waitMs);
    fonts.load(LABEL_FONT_LOAD, 'Aa').then(() => { clearTimeout(timer); resolve(); }, () => { clearTimeout(timer); resolve(); });
  });
}

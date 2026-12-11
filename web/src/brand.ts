// The brand line has one home: this file. The header's home-link name and the page title read these constants; the footer credit reads CREDIT_TEXT and CREDIT_URL.
// It is not the product name (contracts/product.json keeps that); it is the line the owner chose for the screen.
import { BRAND_ASSETS } from './brandSwitch';
import { PRODUCT_NAME } from './contracts/product';
import { LOGO_ALT, LOGO_LIGHT_FILE, LOGO_RATIO, brandFileUrl } from './brandAssets';

/** The words of the brand line before "Relate": only the home link's accessible name and the page title carry them, no screen draws them. */
export const BRAND_BY = 'powered by';
/** The words of the brand line after the product name: the accessible name of the home link and the page title. */
export const BRAND_TAIL = `${BRAND_BY} Relate`;
/** The full line: the accessible name of the home link and the page title. The name comes from contracts/product.json, never typed here. */
export const BRAND_LINE = `${PRODUCT_NAME}, ${BRAND_TAIL}`;
/** The name of the footer credit (#667): the accessible name of the logo link. It is drawn as words only with the brand switch off, where there is no logo. Never "powered by". */
export const CREDIT_TEXT = 'Relate by Neo4j';
export const CREDIT_URL = 'https://relatedb.ai';
/** The company behind Relate, for the Landing's credits. */
export const NEO4J_URL = 'https://neo4j.com';

/** The brand switch as the build sees it: `vite.config.ts` defines `__BRAND__` (brandFor). Under vitest it is true, not the constant. */
declare const __BRAND__: boolean;
export const BRAND_ON: boolean = typeof __BRAND__ === 'undefined' ? BRAND_ASSETS : __BRAND__;

/** The trademark line under the footer credit: it says plainly that Neo4j does not back this project. Null with the switch off, with the logo. */
export const TRADEMARK_LINE: string | null = BRAND_ON ? 'Relate and Neo4j are trademarks of Neo4j, Inc. Not endorsed by Neo4j.' : null;

/** An official logo image (files in web/brand-neo4j/). Scale only: no recolour, no filter, no shadow. */
export interface PartnerMark {
  src: string;
  alt: string;
  width: number;
  height: number;
}
/** A size of the Relate lockup from its height: the width follows the file's own ratio, whole pixels. */
export function logoSize(height: number): { width: number; height: number } {
  return { width: Math.round(height * LOGO_RATIO), height };
}
/**
 * The heights of the Relate logo by place (F4: the logo is drawn in three places only: footer, hero strip, credits tile). `footer` is the credit of every page (#667: the logo alone,
 * no "powered by"): 16 px, 125 wide. (The Landing's credits tile sets its own 41 px.)
 */
export const RELATE_LOGO_HEIGHT = { footer: 16 } as const;
/** The Relate logo, as the places that draw it receive it. Null with the switch off: each slot then renders nothing (no box, no gap, no placeholder art). */
export const PARTNER_MARK: PartnerMark | null = BRAND_ON
  ? { src: brandFileUrl(LOGO_LIGHT_FILE), alt: LOGO_ALT, ...logoSize(RELATE_LOGO_HEIGHT.footer) }
  : null;

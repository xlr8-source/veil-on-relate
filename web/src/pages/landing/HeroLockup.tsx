// The hero lockup (HERO-LOCKUP direction A): the VEIL logo alone on ONE line above all hero text. Never stacked, never wrapped (owner): narrower
// columns scale it down (landing.css). The VEIL logo is an image file shown unmodified, sized by height only. #667: the credit that stood beside it
// (the "powered by" credit text and its hairline) is gone; the footer logo is the one credit of the page. The logo's alt is the product name, from its one source.
import { PRODUCT_NAME } from '../../contracts/product';

const OWN_LIGHT = new URL('../../../public/brand/lockup-light.svg', import.meta.url).href;
const OWN_DARK = new URL('../../../public/brand/lockup-dark.svg', import.meta.url).href;
/** Our logo file's own ratio (its viewBox is 353.21 by 100). */
const OWN_RATIO = 353.21 / 100;

/** The desktop VEIL height in px (Orbit: VEIL stays 56). It is the size written on the image; the stylesheet shows it at this height on a
 * wide column and scales the row down in a narrow one. */
export const LOCKUP = { veil: 56 } as const;

export function HeroLockup() {
  const vw = Math.round(LOCKUP.veil * OWN_RATIO);
  return (
    <div class="landing-lockup" data-hero-lockup="">
      <div class="landing-lockup-row">
        <img class="landing-lockup-veil landing-lockup-veil-light" src={OWN_LIGHT} alt={PRODUCT_NAME} width={vw} height={LOCKUP.veil} />
        <img class="landing-lockup-veil landing-lockup-veil-dark" src={OWN_DARK} alt={PRODUCT_NAME} width={vw} height={LOCKUP.veil} />
      </div>
    </div>
  );
}

// Which build this is. Set by vite.config.ts (`build:site` or `build:local`); the dev server and the tests are "site".
// Local-only code (the Settings page, S3f) is imported behind `IS_LOCAL`, so the site bundle never holds it.
declare const __TARGET__: 'site' | 'local';

export const TARGET: 'site' | 'local' = typeof __TARGET__ === 'undefined' ? 'site' : __TARGET__;
export const IS_LOCAL = TARGET === 'local';

/** PAGES-1095: true only in `vite build --mode pages` (the Cloudflare Pages site, no key slot). The build folds it, so the key button, the key dialog and the byok chunk are not in that bundle. */
declare const __PAGES__: boolean;
export const isPagesBuild = (): boolean => typeof __PAGES__ !== 'undefined' && __PAGES__;

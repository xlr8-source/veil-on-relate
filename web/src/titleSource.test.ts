// The product name has one home on the web side. Every title and heading that carries it reads it from brand.ts (which reads
// contracts/product.json through contracts/product.ts). No second hard-coded copy: not in an HTML entry, not in a component.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BRAND_LINE } from './brand';
import { PRODUCT_NAME } from './contracts/product';
import { brandTitle } from '../vite.config';

const SRC = dirname(fileURLToPath(import.meta.url));
const WEB = join(SRC, '..');
const SELF = join(SRC, 'titleSource.test.ts');
const PLACEHOLDER = '%BRAND_LINE%';

function walk(dir: string, skip: (name: string, full: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (skip(name, full)) return [];
    return statSync(full).isDirectory() ? walk(full, skip) : [full];
  });
}

/** The code or markup with its comments cut out, so a comment may mention the name and a string or tag may not. */
function withoutComments(file: string, text: string): string {
  return file.endsWith('.html') ? text.replace(/<!--[\s\S]*?-->/g, '') : text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

/** The words "VEIL on" as code can build them: the name from its one source or typed, then "on". */
const BUILDS_VEIL_ON = new RegExp(`\\$\\{PRODUCT_NAME\\}\\s+on\\b|PRODUCT_NAME\\s*\\+\\s*['"\`]\\s+on\\b|\\b${PRODUCT_NAME}\\s+on\\b`, 'i');

const HTML_ENTRIES = [join(WEB, 'index.html'), join(WEB, 'app', 'index.html')];
const SOURCES = walk(SRC, (name, full) => name === 'fixtures' || name === 'node_modules' || /\.test\.(ts|tsx)$/.test(name) || full === SELF).filter((f) => /\.(ts|tsx)$/.test(f));

describe('the product name in web titles and headings has one source', () => {
  it('the scan sees the entries and the sources (it is not scanning nothing)', () => {
    expect(SOURCES.length).toBeGreaterThan(20);
    expect(SOURCES.some((f) => f.endsWith('brand.ts'))).toBe(true);
    expect(SOURCES.some((f) => f.endsWith('shell.tsx'))).toBe(true);
  });

  it('brand.ts builds the brand line from PRODUCT_NAME: no literal copy of the name in it', () => {
    const brand = withoutComments('brand.ts', readFileSync(join(SRC, 'brand.ts'), 'utf-8'));
    expect(brand).toMatch(/import \{ PRODUCT_NAME \} from '\.\/contracts\/product'/);
    expect(brand).toMatch(/BRAND_LINE\s*=\s*`\$\{PRODUCT_NAME\}/);
    expect(brand).not.toContain(PRODUCT_NAME);
    expect(BRAND_LINE.startsWith(PRODUCT_NAME)).toBe(true);
  });

  it('no other code file under web/src writes the name (titles, headings, labels, document.title)', () => {
    const hits = SOURCES.filter((f) => withoutComments(f, readFileSync(f, 'utf-8')).includes(PRODUCT_NAME)).map((f) => relative(SRC, f));
    expect(hits).toEqual([]);
  });

  it('no code file builds the words "VEIL on" (the credit reads "powered by", never "VEIL on"): not as a literal, not from the name', () => {
    const hits = SOURCES.filter((f) => BUILDS_VEIL_ON.test(withoutComments(f, readFileSync(f, 'utf-8')))).map((f) => relative(SRC, f));
    expect(hits).toEqual([]);
    // the scan is live: each way of building the words is caught, ordinary words are not
    for (const code of [`const b = '${PRODUCT_NAME} on';`, 'const b = `${PRODUCT_NAME} on`;', "const b = PRODUCT_NAME + ' on';", `const b = "${PRODUCT_NAME.toLowerCase()}  on";`, 'const b = `${PRODUCT_NAME} on Relate`;']) {
      expect(BUILDS_VEIL_ON.test(code), code).toBe(true);
    }
    for (const code of ['const b = `${PRODUCT_NAME}, powered by Relate`;', "const b = 'turn on';", `const b = '${PRODUCT_NAME}';`, 'const c = `${PRODUCT_NAME}\'s own code`;']) {
      expect(BUILDS_VEIL_ON.test(code), code).toBe(false);
    }
  });

  it('both HTML entries carry the placeholder as their title and no copy of the name; the build step fills it from BRAND_LINE', () => {
    for (const f of HTML_ENTRIES) {
      const html = readFileSync(f, 'utf-8');
      expect(html, f).toContain(`<title>${PLACEHOLDER}</title>`);
      expect(withoutComments(f, html), f).not.toContain(PRODUCT_NAME);
      const plugin = brandTitle();
      const handler = (plugin.transformIndexHtml as { handler: (h: string) => string }).handler;
      expect(handler(html), f).toContain(`<title>${BRAND_LINE}</title>`);
      expect(handler(html), f).not.toContain(PLACEHOLDER);
    }
  });

  it('a hard-coded copy would be caught (the scan is live)', () => {
    expect(withoutComments('x.tsx', `const t = 'Welcome to ${PRODUCT_NAME}'; // ${PRODUCT_NAME} in a comment`)).toContain(PRODUCT_NAME);
    expect(withoutComments('x.tsx', `const t = 'a'; // ${PRODUCT_NAME} in a comment\n/* ${PRODUCT_NAME} */`)).not.toContain(PRODUCT_NAME);
    expect(withoutComments('x.html', `<h1>${PRODUCT_NAME}</h1>`)).toContain(PRODUCT_NAME);
    expect(withoutComments('x.html', `<!-- ${PRODUCT_NAME} --><title>%BRAND_LINE%</title>`)).not.toContain(PRODUCT_NAME);
  });
});

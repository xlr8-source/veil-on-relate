// RV27 kept through RV40b (RV39 fix, MUST-1): on a phone the bottom sheet (z 30) and its scrim (z 29) paint ABOVE the sticky header (z 25).
// Both are fixed boxes inside <main class="explore">, so that only holds while no ancestor of theirs is a stacking context: one that is
// (isolation, a z-index, a transform, a filter, ...) traps the sheet and the scrim under the header, which then covers the sheet's head and
// is not dimmed by the scrim. This reads every style sheet of the app and checks every rule that can apply at a phone width (390 and 560 px)
// against each ancestor of the sheet. The page's own stacking context lives only above 900 px (it once held the page-ground deco layers, gone with D-58).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../../testing/contracts';

interface Rule { at: string | null; selector: string; decls: Map<string, string>; file: string }
interface El { tag: string; id?: string; classes: string[] }

const read = (f: string): string => readFileSync(join(WEB, f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
function cssFiles(dir: string): string[] {
  return readdirSync(join(WEB, dir)).flatMap((n) => {
    const rel = `${dir}/${n}`;
    return statSync(join(WEB, rel)).isDirectory() ? cssFiles(rel) : n.endsWith('.css') ? [rel] : [];
  });
}
function rulesOf(file: string): Rule[] {
  const out: Rule[] = [];
  const walk = (body: string, at: string | null): void => {
    let i = 0;
    while (i < body.length) {
      const open = body.indexOf('{', i);
      if (open < 0) break;
      let depth = 1;
      let j = open + 1;
      while (j < body.length && depth > 0) { if (body[j] === '{') depth++; else if (body[j] === '}') depth--; j++; }
      const head = body.slice(i, open).trim().replace(/\s+/g, ' ');
      const inner = body.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(inner, at ? `${at} and ${head}` : head);
      else if (head.startsWith('@supports') || head.startsWith('@layer')) walk(inner, at);
      else if (!head.startsWith('@')) {
        const decls = new Map<string, string>();
        for (const d of inner.split(';')) { const k = d.indexOf(':'); if (k > 0) decls.set(d.slice(0, k).trim(), d.slice(k + 1).trim()); }
        out.push({ at, selector: head, decls, file });
      }
      i = j;
    }
  };
  walk(read(file), null);
  return out;
}

const px = (v: string): number => (v.endsWith('rem') ? parseFloat(v) * 16 : parseFloat(v));
/** Can this @media apply at this viewport width? Width features are decided; every other feature (contrast, motion, hover, forced colours)
 *  may be true on some phone, so it counts as "can apply". Only `print` is ruled out. */
function canApply(at: string | null, width: number): boolean {
  if (!at) return true;
  return at.split(/\s+and\s+(?=@media)/).every((part) => part.replace(/^@media\s*/, '').split(',').some((q) => {
    let s = q.trim();
    const not = /^not\s+/.test(s);
    s = s.replace(/^(not|only)\s+/, '');
    if (/^print\b/.test(s)) return not;
    s = s.replace(/^(all|screen)\s+and\s+/, '').replace(/^(all|screen)$/, '');
    let decided = true;
    const all = (s ? s.split(/\s+and\s+/) : []).every((f) => {
      const m = /^\((min|max)-width:\s*([\d.]+(?:px|rem))\)$/.exec(f.trim());
      if (!m) { decided = false; return true; }
      return m[1] === 'max' ? width <= px(m[2]!) : width >= px(m[2]!);
    });
    return not ? (decided ? !all : true) : all;
  }));
}

/** The comma-separated selectors of a rule, split at the top level only (not inside :is(), :has(), :not()). */
function selectorsOf(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] === '(') depth++;
    else if (list[i] === ')') depth--;
    else if (list[i] === ',' && depth === 0) { out.push(list.slice(from, i).trim()); from = i + 1; }
  }
  out.push(list.slice(from).trim());
  return out;
}
/** The subject compound of a selector (the part after its last combinator), with its arguments of :not() / :has() / :is() removed. */
function subject(sel: string): string {
  let flat = sel;
  while (/\([^()]*\)/.test(flat)) flat = flat.replace(/\([^()]*\)/g, '');
  const parts = flat.replace(/\[[^\]]*\]/g, '').split(/\s*[>+~]\s*|\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}
/** Does the subject compound match this element? Attribute and pseudo-class conditions are taken as met (the strict reading); a
 *  pseudo-element styles a box of its own, never the element, so it does not match. */
function matches(compound: string, el: El): boolean {
  if (compound.includes('::')) return false;
  const root = /:root\b/.test(compound);
  const plain = compound.replace(/:[a-z-]+/g, '');
  const tag = /^[a-z][a-z0-9]*/.exec(plain)?.[0];
  if (root && el.tag !== 'html') return false;
  if (tag && tag !== el.tag) return false;
  const id = /#([\w-]+)/.exec(plain)?.[1];
  if (id && id !== el.id) return false;
  return [...plain.matchAll(/\.([\w-]+)/g)].every((m) => el.classes.includes(m[1]!));
}
/** The declarations that make an element a stacking context (CSS 2.1 and the later specs). */
function stacking(decls: Map<string, string>): string[] {
  const hits: string[] = [];
  const v = (k: string): string | undefined => decls.get(k)?.replace(/\s*!important$/, '').trim();
  const not = (k: string, ...none: string[]): void => { const x = v(k); if (x !== undefined && !none.includes(x)) hits.push(`${k}: ${x}`); };
  not('isolation', 'auto');
  not('z-index', 'auto');
  for (const k of ['transform', 'translate', 'rotate', 'scale', 'filter', 'backdrop-filter', 'perspective', 'clip-path', 'mask', 'mask-image']) not(k, 'none');
  not('mix-blend-mode', 'normal');
  not('will-change', 'auto');
  not('container-type', 'normal');
  const op = v('opacity');
  if (op !== undefined && !(op === '1' || op === '100%')) hits.push(`opacity: ${op}`);
  const contain = v('contain');
  if (contain && /\b(paint|layout|strict|content)\b/.test(contain)) hits.push(`contain: ${contain}`);
  const pos = v('position');
  if (pos === 'fixed' || pos === 'sticky') hits.push(`position: ${pos}`);
  return hits;
}

// The sheet's ancestors, outermost first: index.html gives html, body and #root; app/shell.tsx the shell; Explore.tsx the page.
const ANCESTORS: El[] = [
  { tag: 'html', classes: [] },
  { tag: 'body', classes: [] },
  { tag: 'div', id: 'root', classes: [] },
  { tag: 'div', classes: ['shell'] },
  { tag: 'main', classes: ['explore'] },
];
const RULES = cssFiles('src').flatMap(rulesOf);

describe('RV27 kept: on a phone the bottom sheet and its scrim paint above the sticky header (RV39 fix MUST-1)', () => {
  it('the page is mounted inside the shell and the document root', () => {
    const shell = readFileSync(join(WEB, 'src/app/shell.tsx'), 'utf-8');
    expect(shell).toMatch(/<div className="shell" data-page=\{page\}>[\s\S]*<\/header>\s*\{children\(match, queryOf\(path\)\)\}/);
    expect(readFileSync(join(WEB, 'index.html'), 'utf-8')).toMatch(/<body[^>]*>\s*<div id="root"><\/div>/);
  });
  it('the sheet and the scrim sit over the header: 30 and 29 against 25', () => {
    const z = (file: string, sel: string): number => Number(RULES.find((r) => r.file === file && r.selector === sel)?.decls.get('z-index'));
    expect(z('src/pages/explore/sheet/sheet.css', '.explore-sheet')).toBe(30);
    expect(z('src/pages/explore/sheet/sheet.css', '.sheet-scrim')).toBe(29);
    expect(z('src/theme/header.css', '.brand-bar')).toBe(25);
  });
  for (const width of [390, 560]) {
    it(`at ${width} px no rule makes an ancestor of the sheet a stacking context, so nothing traps it under the header`, () => {
      const found: string[] = [];
      for (const r of RULES) {
        if (!canApply(r.at, width)) continue;
        const hits = stacking(r.decls);
        if (!hits.length) continue;
        for (const sel of selectorsOf(r.selector)) {
          const el = ANCESTORS.find((a) => matches(subject(sel), a));
          if (el) found.push(`${r.file}: ${r.at ? `${r.at} ` : ''}${sel} { ${hits.join('; ')} } (on ${el.tag}${el.classes.map((c) => `.${c}`).join('')})`);
        }
      }
      expect(found).toEqual([]);
    });
  }
  // R2 item 3 and D-58: the ground layers it once held (the side gutters) are gone; the page stays its own stacking context above 900 px, and only there
  it('the page is still its own stacking context above 900 px, and only there', () => {
    const wide = RULES.filter((r) => r.file === 'src/pages/explore/explore.css' && r.selector === '.explore' && r.decls.get('isolation') === 'isolate');
    expect(wide.map((r) => r.at)).toEqual(['@media not all and (max-width: 900px)']);
    expect(wide[0]!.decls.get('position')).toBe('relative');
    expect(canApply(wide[0]!.at, 901)).toBe(true);
    expect(canApply(wide[0]!.at, 900)).toBe(false);
  });
});

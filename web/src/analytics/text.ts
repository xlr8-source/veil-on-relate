// The words of the analytics pages. Every fixed string is in contracts/ui_text.json under `analytics`; pages never hold a literal.
// These helpers fill the {tokens} and format the two numbers the Run on Relate element prints. No string here holds a number of its own.
import uiText from '../../../contracts/ui_text.json';

export const A = uiText.analytics;

/** Puts values into `{name}` tokens. A token with no value is a bug in the caller, so it throws instead of printing the braces. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{([a-z_]+)\}/g, (_m, name: string) => {
    const v = values[name];
    if (v === undefined) throw new Error(`no value for {${name}} in "${template}"`);
    return String(v);
  });
}

/** 1234567 gives "1,234,567". Integers only, no locale. */
export function withCommas(n: number): string {
  return String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** "no rows" for 0, "1 row", else "{n} rows" with thousands commas. */
export function rowsText(n: number): string {
  if (n === 0) return A.run_on_relate.rows.none;
  if (n === 1) return A.run_on_relate.rows.one;
  return fill(A.run_on_relate.rows.many, { n: withCommas(n) });
}

/** A counted phrase: the `one` form for 1, else the `many` form with {n} filled (thousands commas). Other tokens come from `values`. */
export function plural(forms: { one: string; many: string }, n: number, values: Record<string, string | number> = {}): string {
  return n === 1 ? fill(forms.one, values) : fill(forms.many, { ...values, n: withCommas(n) });
}

/** Milliseconds with one decimal and thousands commas, for example "412.3". Tabular figures are the page's job. */
export function msText(ms: number): string {
  const tenths = Math.round(ms * 10);
  return `${withCommas(Math.floor(tenths / 10))}.${tenths % 10}`;
}

/** Recorded times are whole microseconds in runs.json; the element shows milliseconds. */
export const usToMs = (us: number): number => us / 1000;

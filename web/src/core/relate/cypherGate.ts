// The tier 2 Cypher gate (AI-BRAIN-DESIGN sec 3.1 walls 2-4, sec 3.2, sec 3.3; B0-4 properties, B0-5 cap 8). Pure: text in, verdict out.
// A model-written query is read by a hand-written lexer and recursive-descent parser for an ALLOW-listed read-only subset of Cypher.
// Anything not written below does not exist: there is no "strip and retry". What runs is never the model's string but print(ast), and
// the worker runs this same gate again and refuses a text that is not its own print (worker.ts freeQuery). The golden vectors in
// contracts/golden/cypher_gate_vectors.json are the contract.
//
// Grammar (EBNF; keywords are case-insensitive and printed upper case; labels, link types, properties and variables are case-sensitive):
//   query      = match_clause , { match_clause | with_clause } , return_clause ;      (the first clause is a MATCH, the last a RETURN)
//   match_clause  = [ "OPTIONAL" ] , "MATCH" , pattern , { "," , pattern } , [ "WHERE" , expr ] ;
//   with_clause   = "WITH" , body , [ "WHERE" , expr ] ;
//   return_clause = "RETURN" , body ;
//   body       = [ "DISTINCT" ] , item , { "," , item } , [ "ORDER" , "BY" , sort , { "," , sort } ] , [ "SKIP" , int ] , [ "LIMIT" , int ] ;
//   item       = expr , [ "AS" , var ] ;  (in WITH, AS unless the item is a variable)          sort = expr , [ "ASC" | "DESC" ] ;
//   pattern    = [ var , "=" ] , node , { link , node } ;
//   node       = "(" , [ var ] , [ ":" , label ] , [ map ] , ")" ;
//   link       = ( "<-" | "-" ) , "[" , [ var ] , ":" , type , { "|" , type } , [ "*" , int , ".." , int ] , [ map ] , "]" , ( "->" | "-" ) ;
//   map        = "{" , prop , ":" , expr , { "," , prop , ":" , expr } , "}" ;
//   expr       = xor , { "OR" , xor } ;     xor = and , { "XOR" , and } ;     and = not , { "AND" , not } ;
//   not        = "NOT" , not | cmp ;
//   cmp        = add , [ ( "=" | "<>" | "<" | ">" | "<=" | ">=" | "IN" | "STARTS" "WITH" | "ENDS" "WITH" | "CONTAINS" ) , add
//                        | "IS" , [ "NOT" ] , "NULL" ] ;
//   add        = mul , { ( "+" | "-" ) , mul } ;     mul = unary , { ( "*" | "/" | "%" ) , unary } ;     unary = "-" , unary | postfix ;
//   postfix    = atom , { "." , prop } , [ ":" , label ] ;                                       (the label test only on a variable)
//   atom       = string | int | "$scope" | "[" , [ expr , { "," , expr } ] , "]" | "(" , expr , ")"
//                (F1: the parenthesised expr is never a bare variable or label test, because Relate reads (c)--(h) as a link pattern)
//              | ( "any" | "all" | "none" ) , "(" , var , "IN" , expr , "WHERE" , expr , ")"
//              | function , "(" , ( "*" | [ "DISTINCT" ] , [ expr , { "," , expr } ] ) , ")" | var ;   ("*" only in count; count needs an argument)
// Lexer: ASCII letters, digits and _ in words; whole numbers (at most 15 digits); strings in single quotes with \' and \\ only (any
// character but a control character inside); $scope is the only parameter; space, tab and line breaks between tokens. Refused at the
// lexer: comments, ";", backticks, double quotes, floats, other escapes, any other character, any non-ASCII outside a string.
// Lists: label Company, Person, Entity; link type CONTROLS, OFFICER_OF (every link names its type); properties per label (PROPS);
// functions FUNCTIONS. Checks: one var-length segment per query, written *a..b with 1 <= a <= b <= 8; every pattern after the first
// shares a variable with what came before (no cartesian product); the first node of every pattern has a label from the list or is a
// variable bound before (L1, D-42: an unlabelled anchor would scan every label, Meta included); no literal or list inside a WITH or RETURN item (a figure cannot be typed
// into a result); nesting depth 32; text 2,000 characters. The run text forces the final LIMIT to min(model LIMIT, 201): 201 fetched,
// 200 kept, so the caller knows the answer was cut. Params are {} or exactly {scope: [node ids]} when the text uses $scope.
// Arithmetic on values the data holds stays allowed, so a constant can still be built without a literal (count(*) / count(*)), and
// a LIMIT k or SKIP k puts k straight into a count (WITH c LIMIT 7 RETURN count(c) returns 7): a tier 2 number is never proof on its own.
import { LIMITS } from './protocol';

export const GATE_CODES = [
  'gate_lex', 'gate_parse', 'gate_param', 'gate_unbounded', 'gate_cartesian', 'gate_label', 'gate_property', 'gate_function',
  'gate_literal_projection', 'gate_depth', 'gate_too_long', 'gate_canonical',
] as const;
export type GateCode = (typeof GATE_CODES)[number];

export const MAX_TEXT = 2000;
export const MAX_DEPTH = 32;
export const MAX_HOPS = 8;
export const MAX_SCOPE = 2000;
const FETCH = LIMITS.freeMaxRows + 1;

export const LABELS = ['Company', 'Person', 'Entity'] as const;
export const TYPES = ['CONTROLS', 'OFFICER_OF'] as const;
/** B0-4: what the tab store really holds, per label and link type. */
const PROPS: Record<string, readonly string[]> = {
  Company: ['id', 'name', 'number'], Entity: ['id', 'name', 'country', 'country_class'], Person: ['id', 'display'],
  CONTROLS: ['id', 'strength', 'bands'], OFFICER_OF: ['id', 'role'],
};
const ANY_PROP = [...new Set(Object.values(PROPS).flat())];
const FUNCTIONS = new Map(['count', 'sum', 'avg', 'min', 'max', 'collect', 'size', 'length', 'nodes', 'relationships', 'labels', 'type',
  'toLower', 'toUpper', 'coalesce', 'abs', 'round', 'toString', 'startNode', 'endNode'].map((f) => [f.toLowerCase(), f]));
const QUANTIFIERS = ['any', 'all', 'none'];
const WRITES = new Set(['CREATE', 'MERGE', 'SET', 'DELETE', 'DETACH', 'REMOVE', 'CALL', 'LOAD', 'FOREACH', 'DROP']);
const RESERVED = new Set([...WRITES, 'MATCH', 'OPTIONAL', 'WHERE', 'WITH', 'RETURN', 'DISTINCT', 'ORDER', 'BY', 'SKIP', 'LIMIT', 'ASC', 'DESC',
  'ASCENDING', 'DESCENDING', 'AS', 'AND', 'OR', 'XOR', 'NOT', 'IS', 'NULL', 'IN', 'STARTS', 'ENDS', 'CONTAINS', 'TRUE', 'FALSE', 'NAN', 'INF',
  'INFINITY', 'UNWIND', 'UNION', 'ALL', 'USE', 'SHOW', 'EXPLAIN', 'PROFILE', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'EXISTS', 'YIELD', 'ON', 'CSV']);
const NODE_ID = /^[cep]:[A-Za-z0-9_-]{1,64}$/;

// ---- AST ----
export type Expr =
  | { t: 'str'; v: string } | { t: 'int'; v: number } | { t: 'param' } | { t: 'var'; n: string } | { t: 'list'; items: Expr[] }
  | { t: 'paren'; e: Expr } | { t: 'prop'; e: Expr; k: string } | { t: 'label'; e: Expr; l: string } | { t: 'not'; e: Expr } | { t: 'neg'; e: Expr }
  | { t: 'fn'; n: string; distinct: boolean; star: boolean; args: Expr[] } | { t: 'quant'; q: string; v: string; list: Expr; where: Expr }
  | { t: 'bin'; op: string; l: Expr; r: Expr } | { t: 'isnull'; e: Expr; not: boolean };
export interface NodePat { v: string | null; label: string | null; props: [string, Expr][] | null }
export interface LinkPat { dir: 'left' | 'right' | 'none'; v: string | null; types: string[]; range: [number, number] | null; props: [string, Expr][] | null }
export interface Pattern { path: string | null; nodes: NodePat[]; links: LinkPat[] }
export interface Body { distinct: boolean; items: { e: Expr; as: string | null }[]; order: { e: Expr; dir: 'ASC' | 'DESC' | null }[]; skip: number | null; limit: number | null }
export type Clause =
  | { t: 'match'; optional: boolean; patterns: Pattern[]; where: Expr | null } | { t: 'with'; body: Body; where: Expr | null } | { t: 'return'; body: Body };
export interface Query { clauses: Clause[] }

export class GateError extends Error {
  constructor(readonly code: GateCode, message: string) { super(message); this.name = 'GateError'; }
}
const fail = (code: GateCode, message: string): never => { throw new GateError(code, message.length > 300 ? `${message.slice(0, 297)}...` : message); };
const clip = (s: string, n = 40): string => (s.length > n ? `${s.slice(0, n - 3)}...` : s);

// ---- lexer ----
type Tok = { k: 'word'; v: string } | { k: 'int'; v: number } | { k: 'str'; v: string } | { k: 'param' } | { k: 'punct'; v: string } | { k: 'end' }
  | { k: 'bad'; code: GateCode; message: string };
const PUNCT2 = ['..', '<=', '>=', '<>'];
const PUNCT1 = '()[]{},:.|=<>+-*/%';
const isWordStart = (c: string): boolean => /^[A-Za-z_]$/.test(c);
const isWord = (c: string): boolean => /^[A-Za-z0-9_]$/.test(c);
const isDigit = (c: string): boolean => c >= '0' && c <= '9';

/** Tokens up to the first character the subset does not have; that one becomes a `bad` token, so the parser reports whichever comes first. */
function lex(s: string): Tok[] {
  const out: Tok[] = [];
  const bad = (code: GateCode, message: string): Tok[] => { out.push({ k: 'bad', code, message }); return out; };
  let i = 0;
  while (i < s.length) {
    const c = s[i]!;
    const cp = c.charCodeAt(0);
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i++; continue; }
    if (cp > 127) return bad('gate_lex', `The query has a character that is not plain ASCII outside a quoted string (U+${cp.toString(16).toUpperCase().padStart(4, '0')}); write keywords and names in ASCII.`);
    if (cp < 32 || cp === 127) return bad('gate_lex', 'The query has a control character; use plain spaces and line breaks.');
    if (isWordStart(c)) {
      let j = i + 1;
      while (j < s.length && isWord(s[j]!)) j++;
      out.push({ k: 'word', v: s.slice(i, j) });
      i = j;
    } else if (isDigit(c)) {
      let j = i + 1;
      while (j < s.length && isDigit(s[j]!)) j++;
      if (s[j] === '.' && isDigit(s[j + 1] ?? '')) return bad('gate_lex', 'Only whole numbers are allowed in a query.');
      if (j - i > 15) return bad('gate_lex', 'That number is too long; numbers have at most 15 digits.');
      out.push({ k: 'int', v: Number(s.slice(i, j)) });
      i = j;
    } else if (c === "'") {
      let v = '';
      let j = i + 1;
      for (;;) {
        if (j >= s.length) return bad('gate_lex', 'A quoted string is not closed.');
        const d = s[j]!;
        if (d === "'") break;
        if (d.charCodeAt(0) < 32 || d.charCodeAt(0) === 127) return bad('gate_lex', 'A quoted string cannot hold a line break or a control character.');
        if (d === '\\') {
          const e = s[j + 1];
          if (e !== "'" && e !== '\\') return bad('gate_lex', "Inside a string only \\' and \\\\ may follow a backslash.");
          v += e;
          j += 2;
        } else { v += d; j++; }
      }
      out.push({ k: 'str', v });
      i = j + 1;
    } else if (c === '$') {
      let j = i + 1;
      while (j < s.length && isWord(s[j]!)) j++;
      const name = s.slice(i, j);
      if (name !== '$scope') return bad('gate_param', `${clip(name)} is not a parameter this query can use; write the value in the query, or use $scope for the chosen ids.`);
      out.push({ k: 'param' });
      i = j;
    } else if (c === '"') return bad('gate_lex', "Strings use single quotes ('like this'), not double quotes.");
    else if (c === '`') return bad('gate_lex', 'Backticks are not allowed; write labels and names as plain words.');
    else if (c === ';') return bad('gate_lex', "A query is one statement; remove the ';'.");
    else if (c === '/' && (s[i + 1] === '*' || s[i + 1] === '/')) return bad('gate_lex', 'Comments are not allowed in a query.');
    else if (PUNCT2.includes(s.slice(i, i + 2))) { out.push({ k: 'punct', v: s.slice(i, i + 2) }); i += 2; }
    else if (PUNCT1.includes(c)) { out.push({ k: 'punct', v: c }); i++; }
    else return bad('gate_lex', `The character '${c}' is not allowed in a query.`);
  }
  out.push({ k: 'end' });
  return out;
}

// ---- parser ----
interface Parsed { ast: Query; relTypes: string[]; usesScope: boolean }

function parseAll(text: string): Parsed {
  if (text.length > MAX_TEXT) fail('gate_too_long', `The query is over ${MAX_TEXT} characters; write a shorter one.`);
  const toks = lex(text);
  let pos = 0;
  let depth = 0;
  let varLength = 0;
  let usesScope = false;
  const relTypes = new Set<string>();
  const kinds = new Map<string, string>();       // variable -> its label or link type, when the pattern names one (for the property list)

  const peek = (): Tok => {
    const t = toks[pos]!;
    if (t.k === 'bad') fail(t.code, t.message);
    return t;
  };
  const show = (t: Tok): string => (t.k === 'word' ? clip(t.v) : t.k === 'int' ? String(t.v) : t.k === 'str' ? `'${clip(t.v)}'` : t.k === 'param' ? '$scope' : t.k === 'punct' ? `'${t.v}'` : 'The end of the query');
  /** `hint` says what may stand here: 'expected X' or a whole rule. */
  const unexpected = (expected: string, hint = `expected ${expected}`): never => {
    const t = peek();
    if (t.k === 'word' && WRITES.has(t.v.toUpperCase())) return fail('gate_parse', `${t.v.toUpperCase()} is not allowed; queries only read.`);
    if (t.k === 'end') return fail('gate_parse', `The query stops early; ${hint}.`);
    return fail('gate_parse', `${show(t)} is not allowed here; ${hint}.`);
  };
  const isKw = (kw: string): boolean => { const t = peek(); return t.k === 'word' && t.v.toUpperCase() === kw; };
  const isP = (p: string): boolean => { const t = peek(); return t.k === 'punct' && t.v === p; };
  const eatKw = (kw: string): boolean => (isKw(kw) ? (pos++, true) : false);
  const eatP = (p: string): boolean => (isP(p) ? (pos++, true) : false);
  const kw = (k: string): void => { if (!eatKw(k)) unexpected(k); };
  const punct = (p: string): void => { if (!eatP(p)) unexpected(`'${p}'`); };
  const word = (what: string): string => { const t = peek(); if (t.k !== 'word') return unexpected(what); pos++; return t.v; };
  const variable = (): string => {
    const t = peek();
    if (t.k !== 'word' || RESERVED.has(t.v.toUpperCase())) return unexpected('a variable name');
    pos++;
    return t.v;
  };
  const isVarNext = (): boolean => { const t = peek(); return t.k === 'word' && !RESERVED.has(t.v.toUpperCase()); };
  const int = (): number => { const t = peek(); if (t.k !== 'int') return unexpected('a whole number'); pos++; return t.v; };
  const nest = <T>(f: () => T): T => {
    if (++depth > MAX_DEPTH) fail('gate_depth', `The query is nested more than ${MAX_DEPTH} levels deep; write it flatter.`);
    try { return f(); } finally { depth--; }
  };
  const label = (): string => {
    const l = word('a label');
    if (!(LABELS as readonly string[]).includes(l)) fail('gate_label', `${clip(l)} is not a label a query may use; use Company, Person or Entity.`);
    return l;
  };
  const property = (base: Expr | string | null, k: string): string => {
    const kind = typeof base === 'string' ? base : base?.t === 'var' ? kinds.get(base.n) : undefined;
    const allowed = kind ? PROPS[kind]! : ANY_PROP;
    if (!allowed.includes(k)) fail('gate_property', `${clip(k)} is not a property a query may read${kind ? ` on ${kind}` : ''}; use ${allowed.join(', ')}.`);
    return k;
  };

  // expressions
  const expr = (): Expr => binary(['OR'], () => binary(['XOR'], () => binary(['AND'], not)));
  function binary(ops: string[], next: () => Expr): Expr {
    let l = next();
    for (;;) {
      const op = ops.find((o) => isKw(o));
      if (!op) return l;
      pos++;
      l = { t: 'bin', op, l, r: next() };
    }
  }
  function not(): Expr {
    if (eatKw('NOT')) return nest(() => ({ t: 'not', e: not() }));
    return cmp();
  }
  function cmp(): Expr {
    const l = add();
    const t = peek();
    if (t.k === 'punct' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) { pos++; return { t: 'bin', op: t.v, l, r: add() }; }
    if (eatKw('IN')) return { t: 'bin', op: 'IN', l, r: add() };
    if (eatKw('CONTAINS')) return { t: 'bin', op: 'CONTAINS', l, r: add() };
    if (eatKw('STARTS')) { kw('WITH'); return { t: 'bin', op: 'STARTS WITH', l, r: add() }; }
    if (eatKw('ENDS')) { kw('WITH'); return { t: 'bin', op: 'ENDS WITH', l, r: add() }; }
    if (eatKw('IS')) { const n = eatKw('NOT'); kw('NULL'); return { t: 'isnull', e: l, not: n }; }
    return l;
  }
  function arith(ops: string[], next: () => Expr): Expr {
    let l = next();
    for (;;) {
      const t = peek();
      if (t.k !== 'punct' || !ops.includes(t.v)) return l;
      pos++;
      l = { t: 'bin', op: t.v, l, r: next() };
    }
  }
  const add = (): Expr => arith(['+', '-'], () => arith(['*', '/', '%'], unary));
  function unary(): Expr {
    if (eatP('-')) return nest(() => ({ t: 'neg', e: unary() }));
    let e = atom();
    while (eatP('.')) e = { t: 'prop', e, k: property(e, word('a property name')) };
    if (e.t === 'var' && eatP(':')) e = { t: 'label', e, l: label() };
    return e;
  }
  function list(close: string): Expr[] {
    const items: Expr[] = [];
    if (eatP(close)) return items;
    do items.push(expr()); while (eatP(','));
    punct(close);
    return items;
  }
  function atom(): Expr {
    const t = peek();
    if (t.k === 'str') { pos++; return { t: 'str', v: t.v }; }
    if (t.k === 'int') { pos++; return { t: 'int', v: t.v }; }
    if (t.k === 'param') { pos++; usesScope = true; return { t: 'param' }; }
    if (eatP('[')) return nest(() => ({ t: 'list', items: list(']') }));
    if (eatP('(')) return nest(() => {
      const e = expr();
      punct(')');
      // F1: Relate reads (c)--(h) as an untyped link pattern, not as arithmetic. An inner group is checked before its outer one.
      if (e.t === 'var' || e.t === 'label') fail('gate_parse', 'A variable in parentheses reads as a pattern here; write it without the parentheses.');
      return { t: 'paren', e };
    });
    if (t.k === 'word' && toks[pos + 1]?.k === 'punct' && (toks[pos + 1] as { v: string }).v === '(') {
      const name = t.v;
      pos += 2;
      return nest((): Expr => {
        const q = name.toLowerCase();
        if (QUANTIFIERS.includes(q)) {
          const v = variable();
          kw('IN');
          const over = expr();
          kw('WHERE');
          const shadowed = kinds.get(v);
          kinds.delete(v);                        // the quantifier's own variable is not the pattern variable of the same name
          const where = expr();
          if (shadowed !== undefined) kinds.set(v, shadowed);
          punct(')');
          return { t: 'quant', q, v, list: over, where };
        }
        const fn = FUNCTIONS.get(q);
        if (!fn) return fail('gate_function', `${clip(name)} is not one of the functions a query may use: ${[...FUNCTIONS.values()].join(', ')}, any, all, none.`);
        if (fn === 'count' && eatP('*')) { punct(')'); return { t: 'fn', n: fn, distinct: false, star: true, args: [] }; }
        if (fn === 'count' && eatP(')')) fail('gate_parse', 'count() needs an argument; write count(*) or count(c).');
        const distinct = eatKw('DISTINCT');
        return { t: 'fn', n: fn, distinct, star: false, args: list(')') };
      });
    }
    if (isVarNext()) return { t: 'var', n: variable() };
    return unexpected('a value, a variable or a function');
  }

  // patterns
  function map(kind: string | null): [string, Expr][] {
    punct('{');
    const out: [string, Expr][] = [];
    do {
      const k = property(kind, word('a property name'));
      punct(':');
      out.push([k, expr()]);
    } while (eatP(','));
    punct('}');
    return out;
  }
  function node(): NodePat {
    punct('(');
    const v = isVarNext() ? variable() : null;
    const l = eatP(':') ? label() : null;
    if (v && l && !kinds.has(v)) kinds.set(v, l);
    const props = isP('{') ? map(l) : null;
    punct(')');
    return { v, label: l, props };
  }
  const NAME_LINK = 'Name the link type, like -[:CONTROLS]-> or -[:OFFICER_OF]->.';
  function link(): LinkPat {
    const left = eatP('<');
    punct('-');
    if (!eatP('[')) return fail('gate_label', NAME_LINK);
    const v = isVarNext() ? variable() : null;
    if (!eatP(':')) fail('gate_label', NAME_LINK);
    const types: string[] = [];
    do {
      const ty = word('a link type');
      if (!(TYPES as readonly string[]).includes(ty)) fail('gate_label', `${clip(ty)} is not a link type a query may follow; use CONTROLS or OFFICER_OF.`);
      types.push(ty);
      relTypes.add(ty);
    } while (eatP('|'));
    let range: [number, number] | null = null;
    if (eatP('*')) {
      const BOUND = `Paths need an upper bound of ${MAX_HOPS} or less, like -[:CONTROLS*1..4]->.`;
      const a = peek().k === 'int' ? int() : fail('gate_unbounded', BOUND);
      if (!eatP('..') || peek().k !== 'int') fail('gate_unbounded', BOUND);
      const b = int();
      if (a < 1 || a > b || b > MAX_HOPS) fail('gate_unbounded', BOUND);
      if (++varLength > 1) fail('gate_unbounded', 'A query may hold only one variable-length segment; split the walk or bound it in one segment.');
      range = [a, b];
    }
    if (v && types.length === 1 && !range && !kinds.has(v)) kinds.set(v, types[0]!);
    const props = isP('{') ? map(types.length === 1 ? types[0]! : null) : null;
    punct(']');
    punct('-');
    const right = eatP('>');
    if (left && right) fail('gate_parse', 'A link points one way (<-[...]- or -[...]->) or none (-[...]-), not both.');
    return { dir: left ? 'left' : right ? 'right' : 'none', v, types, range, props };
  }
  function pattern(): Pattern {
    let path: string | null = null;
    if (isVarNext() && toks[pos + 1]?.k === 'punct' && (toks[pos + 1] as { v: string }).v === '=') { path = variable(); pos++; }
    const nodes = [node()];
    const links: LinkPat[] = [];
    while (isP('-') || isP('<')) { links.push(link()); nodes.push(node()); }
    return { path, nodes, links };
  }
  const patternVars = (p: Pattern): string[] => [p.path, ...p.nodes.map((n) => n.v), ...p.links.map((l) => l.v)].filter((v): v is string => v !== null);

  // clauses
  let bound = new Set<string>();
  let started = false;
  function match(optional: boolean): Clause {
    const patterns: Pattern[] = [];
    do {
      const p = pattern();
      const vars = patternVars(p);
      const a = p.nodes[0]!;
      const n = clip(a.v ?? '');
      if (!a.label && !(a.v && bound.has(a.v))) fail('gate_label', `(${n}) starts a pattern without a label; write (${n}:Company), (${n}:Person) or (${n}:Entity), or start from a variable matched before.`);
      if (started && !vars.some((v) => bound.has(v))) fail('gate_cartesian', 'Each pattern must share a variable with what came before it, so the query does not pair every row with every row.');
      started = true;
      for (const v of vars) bound.add(v);
      patterns.push(p);
    } while (eatP(','));
    return { t: 'match', optional, patterns, where: eatKw('WHERE') ? expr() : null };
  }
  /** The first literal inside a projection item, if any: a figure typed by the model must not come back as a result. */
  const literalIn = (e: Expr): Expr | undefined => {
    switch (e.t) {
      case 'str': case 'int': return e;
      case 'param': case 'var': return undefined;
      case 'list': return e;                     // F7: a typed list is a literal too, so size([c, c, c]) cannot make a figure
      case 'fn': return e.args.map(literalIn).find(Boolean);
      case 'quant': return literalIn(e.list) ?? literalIn(e.where);
      case 'bin': return literalIn(e.l) ?? literalIn(e.r);
      default: return literalIn(e.e);
    }
  };
  function body(withClause = false): Body {
    const distinct = eatKw('DISTINCT');
    const items: Body['items'] = [];
    do {
      const e = expr();
      const lit = literalIn(e);
      if (lit) fail('gate_literal_projection', `A query cannot return a value it typed (${clip(pe(lit))}); return what the data holds, like c.name or count(c).`);
      const as = eatKw('AS') ? variable() : null;
      if (withClause && !as && e.t !== 'var') fail('gate_parse', `A WITH item that is not a plain variable needs a name: write ${clip(pe(e))} AS name.`);
      items.push({ e, as });
    } while (eatP(','));
    const order: Body['order'] = [];
    if (eatKw('ORDER')) {
      kw('BY');
      do order.push({ e: expr(), dir: eatKw('ASC') ? 'ASC' : eatKw('DESC') ? 'DESC' : null }); while (eatP(','));
    }
    const skip = eatKw('SKIP') ? int() : null;
    const limit = eatKw('LIMIT') ? int() : null;
    return { distinct, items, order, skip, limit };
  }

  const clauses: Clause[] = [];
  if (!isKw('MATCH') && !isKw('OPTIONAL')) unexpected('', 'a query must start with MATCH or OPTIONAL MATCH');
  for (;;) {
    if (eatKw('MATCH')) clauses.push(match(false));
    else if (eatKw('OPTIONAL')) { kw('MATCH'); clauses.push(match(true)); }
    else if (eatKw('WITH')) {
      const b = body(true);
      bound = new Set(b.items.map((i) => i.as ?? (i.e.t === 'var' ? i.e.n : null)).filter((v): v is string => v !== null));
      clauses.push({ t: 'with', body: b, where: eatKw('WHERE') ? expr() : null });
    } else if (eatKw('RETURN')) {
      clauses.push({ t: 'return', body: body() });
      if (peek().k !== 'end') unexpected('', 'a query ends with its RETURN');
      break;
    } else if (peek().k === 'end') fail('gate_parse', 'The query must end with RETURN.');
    else unexpected('MATCH, OPTIONAL MATCH, WITH or RETURN');
  }
  return { ast: { clauses }, relTypes: TYPES.filter((t) => relTypes.has(t)), usesScope };
}

/** The AST of an allow-listed query. Throws GateError with the code and the words the model reads. */
export function parse(text: string): Query { return parseAll(text).ast; }

// ---- printer ----
const quote = (s: string): string => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
function pe(e: Expr): string {
  switch (e.t) {
    case 'str': return quote(e.v);
    case 'int': return String(e.v);
    case 'param': return '$scope';
    case 'var': return e.n;
    case 'list': return `[${e.items.map(pe).join(', ')}]`;
    case 'paren': return `(${pe(e.e)})`;
    case 'prop': return `${pe(e.e)}.${e.k}`;
    case 'label': return `${pe(e.e)}:${e.l}`;
    case 'not': return `NOT ${pe(e.e)}`;
    case 'neg': { const s = pe(e.e); return s.startsWith('-') ? `- ${s}` : `-${s}`; }
    case 'fn': return `${e.n}(${e.star ? '*' : `${e.distinct ? 'DISTINCT ' : ''}${e.args.map(pe).join(', ')}`})`;
    case 'quant': return `${e.q}(${e.v} IN ${pe(e.list)} WHERE ${pe(e.where)})`;
    case 'bin': return `${pe(e.l)} ${e.op} ${pe(e.r)}`;
    case 'isnull': return `${pe(e.e)} IS ${e.not ? 'NOT ' : ''}NULL`;
  }
}
const pmap = (m: [string, Expr][]): string => `{${m.map(([k, e]) => `${k}: ${pe(e)}`).join(', ')}}`;
const pnode = (n: NodePat): string => {
  const head = `${n.v ?? ''}${n.label ? `:${n.label}` : ''}`;
  return `(${head}${n.props ? `${head ? ' ' : ''}${pmap(n.props)}` : ''})`;
};
const plink = (l: LinkPat): string =>
  `${l.dir === 'left' ? '<-' : '-'}[${l.v ?? ''}:${l.types.join('|')}${l.range ? `*${l.range[0]}..${l.range[1]}` : ''}${l.props ? ` ${pmap(l.props)}` : ''}]${l.dir === 'right' ? '->' : '-'}`;
const ppattern = (p: Pattern): string => `${p.path ? `${p.path} = ` : ''}${pnode(p.nodes[0]!)}${p.links.map((l, i) => plink(l) + pnode(p.nodes[i + 1]!)).join('')}`;
const pbody = (b: Body): string =>
  `${b.distinct ? 'DISTINCT ' : ''}${b.items.map((i) => pe(i.e) + (i.as ? ` AS ${i.as}` : '')).join(', ')}`
  + (b.order.length ? ` ORDER BY ${b.order.map((o) => pe(o.e) + (o.dir ? ` ${o.dir}` : '')).join(', ')}` : '')
  + (b.skip !== null ? ` SKIP ${b.skip}` : '') + (b.limit !== null ? ` LIMIT ${b.limit}` : '');
const pwhere = (w: Expr | null): string => (w ? ` WHERE ${pe(w)}` : '');

/** The one canonical text of a query: single spaces, keywords upper case, functions in their listed case. */
export function print(q: Query): string {
  return q.clauses.map((c) => (c.t === 'match' ? `${c.optional ? 'OPTIONAL ' : ''}MATCH ${c.patterns.map(ppattern).join(', ')}${pwhere(c.where)}`
    : c.t === 'with' ? `WITH ${pbody(c.body)}${pwhere(c.where)}` : `RETURN ${pbody(c.body)}`)).join(' ');
}

function checkParams(params: unknown, usesScope: boolean): void {
  const BAD = 'Parameters must be {} or {scope: [node ids]} when the query uses $scope.';
  if (typeof params !== 'object' || params === null || Array.isArray(params)) fail('gate_param', BAD);
  const keys = Object.keys(params as object);
  if (!usesScope) { if (keys.length) fail('gate_param', BAD); return; }
  if (keys.length !== 1 || keys[0] !== 'scope') fail('gate_param', BAD);
  const ids = (params as { scope: unknown }).scope;
  if (!Array.isArray(ids) || ids.length > MAX_SCOPE || ![...ids].every((id) => typeof id === 'string' && NODE_ID.test(id))) {
    fail('gate_param', `$scope must be a list of at most ${MAX_SCOPE} node ids like c:ZZ031182.`);
  }
}

export type GateResult =
  | { ok: true; canonical: string; run: string; relTypes: string[] }
  | { ok: false; code: GateCode; message: string };

/**
 * The gate. `canonical` is print(parse(text)); `run` is what goes to Relate: the canonical text with the final LIMIT forced to
 * min(model LIMIT, 201). `relTypes` are the link types the query reads (for links_read).
 */
export function gate(text: string, params: unknown = {}): GateResult {
  try {
    const { ast, relTypes, usesScope } = parseAll(text);
    checkParams(params, usesScope);
    const last = ast.clauses.at(-1) as Extract<Clause, { t: 'return' }>;
    const forced: Query = { clauses: [...ast.clauses.slice(0, -1), { t: 'return', body: { ...last.body, limit: Math.min(last.body.limit ?? FETCH, FETCH) } }] };
    return { ok: true, canonical: print(ast), run: print(forced), relTypes };
  } catch (e) {
    if (e instanceof GateError) return { ok: false, code: e.code, message: e.message };
    throw e;
  }
}

// The shared schema check for bring your own data (17c). `make pack` (node) and the Upload your .rl file button (browser) both import THIS file,
// so the table and the words cannot drift. Pure: no node module, no DOM. A test keeps the table in step with the load templates.
//
// "Facts" are what a database or a pack holds: for each label (and link type) the number of rows and the property names seen on them.
// `make pack` reads the facts from the .rl with the Relate CLI; the page reads them from the pack lines (factsFromPackLines).

/** What Explore needs. Nodes: every property the tab pack carries except SCHEMA_OPTIONAL. Links: the same without the two ends (src and dst). */
export const SCHEMA_TABLE = Object.freeze({
  nodes: Object.freeze({
    Company: Object.freeze(['address_shared', 'category', 'exempt', 'id', 'incorporated', 'name', 'number', 'officers_status', 'origin', 'sic', 'statements', 'status']),
    Entity: Object.freeze(['country', 'country_class', 'id', 'kind', 'name', 'source']),
    Person: Object.freeze(['display', 'id', 'kind']),
    Meta: Object.freeze(['built_at', 'format', 'manifest_sha256', 'officers_source', 'preset', 'relate_version', 'snapshot_kind', 'snapshot_name']),
  }),
  links: Object.freeze({
    CONTROLS: Object.freeze(['bands', 'held_via', 'id', 'strength']),
    OFFICER_OF: Object.freeze(['appointed_on', 'id', 'nominee', 'role', 'role_class']),
  }),
});

/** Properties the pack carries that a file may leave out (Relate does not store a null): the pack writes them as null. Not checked. */
export const SCHEMA_OPTIONAL = Object.freeze({ Company: Object.freeze(['accounts']), Person: Object.freeze(['country_of_residence', 'nationality', 'not_ranked']) });

/** Size limits of a pack: the same numbers as the pack builder's caps (a test keeps them equal). */
export const PACK_LIMITS = Object.freeze({ rawBytes: 8 * 1024 * 1024, gzBytes: 2 * 1024 * 1024 });

/** Size limit of a `.rl` file (17c .rl): the protocol's cap on a file the tab holds (25 MiB; the 0.88 MB demo database is well under it). */
export const RL_LIMITS = Object.freeze({ bytes: 25 * 1024 * 1024 });

/** The plain words. One place. */
export const SCHEMA_WORDS = Object.freeze({
  noNodes: (label) => `The data has no ${label} nodes. Explore needs the label ${label}.`,
  noLinks: (type) => `The data has no ${type} links. Explore needs the link type ${type}.`,
  noProperty: (what, kind, key) => `${what} ${kind} have no property ${key}. Explore needs it.`,
  more: (n) => `And ${n} more differences.`,
});
const MAX_MESSAGES = 8;

/**
 * The differences between the facts and the table, as plain sentences (empty list: the schema fits).
 * @param {{ nodes: Record<string, { count: number, keys: string[] }>, links: Record<string, { count: number, keys: string[] }> }} facts
 * @returns {string[]}
 */
export function checkSchema(facts) {
  const out = [];
  const part = (table, seen, none, kind) => {
    for (const [name, keys] of Object.entries(table)) {
      const f = seen[name];
      if (!f || f.count < 1) { out.push(none(name)); continue; }
      for (const k of keys) if (!f.keys.includes(k)) out.push(SCHEMA_WORDS.noProperty(name, kind, k));
    }
  };
  part(SCHEMA_TABLE.nodes, facts.nodes ?? {}, SCHEMA_WORDS.noNodes, 'nodes');
  part(SCHEMA_TABLE.links, facts.links ?? {}, SCHEMA_WORDS.noLinks, 'links');
  return out.length > MAX_MESSAGES ? [...out.slice(0, MAX_MESSAGES), SCHEMA_WORDS.more(out.length - MAX_MESSAGES)] : out;
}

/** Facts from pack lines `[label, row]`. The Meta line counts as the Meta node. Link ends (src, dst) are not properties. */
export function factsFromPackLines(lines) {
  const facts = { nodes: {}, links: {} };
  for (const [label, row] of lines) {
    const isLink = Object.hasOwn(SCHEMA_TABLE.links, label) || label === 'MAYBE_SAME';
    const bag = isLink ? facts.links : facts.nodes;
    const f = (bag[label] ??= { count: 0, keys: [] });
    f.count++;
    for (const k of Object.keys(row)) if (!(isLink && (k === 'src' || k === 'dst')) && !f.keys.includes(k)) f.keys.push(k);
  }
  for (const f of [...Object.values(facts.nodes), ...Object.values(facts.links)]) f.keys.sort();
  return facts;
}

/**
 * The same check on the counts the worker read from an opened `.rl` store (17c .rl): the labels and link types the tab counts and Explore needs.
 * Properties are not known here (the worker counts, it does not list keys), and Meta is not counted, so neither is asked for. Same words as above.
 * @param {{ nodes: Record<string, number>, rels: Record<string, number> }} counts
 * @returns {string[]}
 */
export function checkCounts(counts) {
  const out = [];
  for (const name of Object.keys(SCHEMA_TABLE.nodes)) if (name in counts.nodes && !(counts.nodes[name] >= 1)) out.push(SCHEMA_WORDS.noNodes(name));
  for (const name of Object.keys(SCHEMA_TABLE.links)) if (name in counts.rels && !(counts.rels[name] >= 1)) out.push(SCHEMA_WORDS.noLinks(name));
  return out;
}

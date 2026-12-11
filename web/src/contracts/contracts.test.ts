import { describe, expect, it } from 'vitest';
import { assertValid, contractJson, exampleFiles, validator } from '../testing/contracts';
import {
  CHAIN_VARIANTS,
  COMPONENT_KINDS,
  ContractError,
  EDGE_TYPES,
  MINI_GRAPH_LAYOUTS,
  NODE_LABELS,
  NONE_REASONS,
  NOTICE_LEVELS,
  SOURCE_KINDS,
  TABLE_COLUMN_TYPES,
  TABLE_VARIANTS,
  VERDICTS,
  parseUiPayload,
  type UiPayload,
} from './ui';
import { parseMascotManifest, type MascotManifest } from './mascot';
import { PRODUCT_NAME } from './product';

type Json = Record<string, any>;
const defs = (contractJson('ui_payload.schema.json') as Json)['$defs'] as Json;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('every UI example', () => {
  const examples = exampleFiles('ui');

  it('covers the example folder (at least the ten files of S2u0)', () => {
    expect(examples.length).toBeGreaterThanOrEqual(10);
  });

  for (const { name, data } of examples) {
    it(`${name} validates against the schema and parses into the TS types`, () => {
      assertValid(validator('ui_payload.schema.json'), data, name);
      const parsed: UiPayload = parseUiPayload(data);
      expect(parsed).toEqual(data);
    });
  }

  it('together use every component kind', () => {
    const seen = new Set(examples.flatMap((e) => parseUiPayload(e.data).components.map((c) => c.kind)));
    expect([...seen].sort()).toEqual([...COMPONENT_KINDS].sort());
  });
});

describe('the TS vocabularies equal the schema enums', () => {
  const enumOf = (def: string, ...path: string[]): string[] => {
    let node: Json = defs[def];
    for (const p of path) node = node[p];
    return node['enum'];
  };
  const sorted = (a: readonly (string | null)[]) => [...a].sort();

  it('component kinds', () => {
    const kinds = (defs['Component'].oneOf as Json[]).map((r) => (defs[r['$ref'].split('/').pop()] as Json).properties.kind.const);
    expect(sorted(COMPONENT_KINDS)).toEqual(sorted(kinds));
  });
  it('variants, layouts, levels, verdicts, labels, edge types, sources, none reasons', () => {
    expect(sorted(CHAIN_VARIANTS)).toEqual(sorted(enumOf('ChainCard', 'properties', 'variant')));
    expect(sorted(TABLE_VARIANTS)).toEqual(sorted(enumOf('Table', 'properties', 'variant')));
    expect(sorted(TABLE_COLUMN_TYPES)).toEqual(sorted(defs['Table'].properties.columns.items.properties.type.enum));
    expect(sorted(MINI_GRAPH_LAYOUTS)).toEqual(sorted(enumOf('MiniGraph', 'properties', 'layout')));
    expect(sorted(NOTICE_LEVELS)).toEqual(sorted(enumOf('Notice', 'properties', 'level')));
    expect(sorted(VERDICTS)).toEqual(sorted(defs['Answer'].properties.claims.items.properties.verdict.enum));
    expect(sorted(NODE_LABELS)).toEqual(sorted(enumOf('NodeChip', 'properties', 'label')));
    expect(sorted(EDGE_TYPES)).toEqual(sorted(enumOf('EdgeChip', 'properties', 'type')));
    const schema = contractJson('ui_payload.schema.json') as Json;
    expect(sorted(SOURCE_KINDS)).toEqual(sorted(schema.properties.source.properties.kind.enum));
    expect(sorted(NONE_REASONS)).toEqual(sorted(enumOf('CypherBlock', 'properties', 'none_reason')));
  });
});

describe('parseUiPayload refuses what the schema refuses', () => {
  const base = (): Json => clone(exampleFiles('ui').find((e) => e.name === 'agent_run.json')!.data as Json);
  const bad = (mutate: (p: Json) => void) => {
    const p = base();
    mutate(p);
    return () => parseUiPayload(p);
  };

  it('a wrong format string', () => {
    expect(bad((p) => (p.format = 'ubograph-ui/2'))).toThrow(ContractError);
  });
  it('an unknown component kind', () => {
    expect(bad((p) => (p.components[0].kind = 'carousel'))).toThrow(/kind/);
  });
  it('a missing required key, named in the error path', () => {
    expect(bad((p) => delete p.components[1].hops)).toThrow(/components\[1\]\.hops/);
  });
  it('a float where an integer is required', () => {
    expect(bad((p) => (p.components[2].total = 1.5))).toThrow(/integer/);
  });
  it('more than eight components', () => {
    expect(bad((p) => (p.components = Array.from({ length: 9 }, () => p.components[0])))).toThrow(/8/);
  });
  it('an id with the wrong prefix', () => {
    expect(bad((p) => (p.sync.focus = 'x:1'))).toThrow(/id/);
  });
  it('an unknown enum value', () => {
    expect(bad((p) => (p.components[1].variant = 'sideways'))).toThrow(/variant/);
  });
  it('a non-object', () => {
    expect(() => parseUiPayload(null)).toThrow(ContractError);
    expect(() => parseUiPayload('x')).toThrow(ContractError);
  });
});

describe('the mascot manifest example', () => {
  const data = exampleFiles('mascot')[0]!.data;
  it('validates against the schema and parses into the TS type', () => {
    assertValid(validator('mascot.schema.json'), data, 'own-v1.manifest.json');
    const m: MascotManifest = parseMascotManifest(data);
    expect(m).toEqual(data);
  });
  it('refuses a manifest with a state missing', () => {
    const m = clone(data as Json);
    delete m.states.done;
    expect(() => parseMascotManifest(m)).toThrow(/done/);
  });
});

describe('product name', () => {
  it('comes from contracts/product.json only', () => {
    expect((contractJson('product.json') as Json).product_name).toBe(PRODUCT_NAME);
  });
});

// Test helper (never imported by the app): the repo's contract files and one strict validator over them.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
import type { ValidateFunction } from 'ajv/dist/2020.js';

const here = dirname(fileURLToPath(import.meta.url));
export const REPO = join(here, '..', '..', '..');
export const CONTRACTS = join(REPO, 'contracts');
export const WEB = join(REPO, 'web');

export function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf-8'));
}

export function contractJson(...parts: string[]): unknown {
  return readJson(join(CONTRACTS, ...parts));
}

/** Example files of one folder under contracts/examples, sorted by name. */
export function exampleFiles(folder: string): { name: string; data: unknown }[] {
  const dir = join(CONTRACTS, 'examples', folder);
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((name) => ({ name, data: readJson(join(dir, name)) }));
}

// strictTypes is off on purpose: the merged ui_payload schema narrows `queries` with `{ minItems: 1 }` inside an if/then,
// and the type is declared in the parent schema (valid JSON Schema; ajv's strictTypes wants it repeated). The rest stays strict.
const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false });

/** A validator for a whole schema file, or for one of its $defs. */
export function validator(schemaFile: string, def?: string): ValidateFunction {
  const schema = contractJson(schemaFile) as { $id: string };
  const key = def ? `${schema.$id}#/$defs/${def}` : schema.$id;
  const known = ajv.getSchema(schema.$id) ?? (ajv.addSchema(schema), ajv.getSchema(schema.$id));
  if (!known) throw new Error(`schema not loaded: ${schemaFile}`);
  const v = def ? ajv.getSchema(key) : known;
  if (!v) throw new Error(`no such definition: ${schemaFile}#/$defs/${def}`);
  return v;
}

export function assertValid(v: ValidateFunction, data: unknown, what: string): void {
  if (!v(data)) {
    throw new Error(`${what} is not schema-valid: ${JSON.stringify(v.errors?.slice(0, 3))}`);
  }
}

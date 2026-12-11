import { checkArgs, TOOL_DEFS } from '../../../src/agent/toolSchema';

export function toolError(name: unknown, input: unknown): 'unknown_tool' | 'bad_args' | null {
  const def = typeof name === 'string' ? TOOL_DEFS.get(name) : undefined;
  if (!def) return 'unknown_tool';
  return typeof checkArgs(def, input) === 'string' ? 'bad_args' : null;
}

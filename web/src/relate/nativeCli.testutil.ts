import { accessSync, constants, statSync } from 'node:fs';
import { isAbsolute } from 'node:path';

/**
 * RELATE_CLI for the native parity rows. Strict mode (the caller passes it, from the parity gate switch) needs an absolute path to an
 * executable file: a relative path would resolve from web/, and an unset one would fall back to the in-process store. The switch is read by
 * the caller so that this code file does not spell the product name (titleSource.test.ts).
 */
export function nativeCli(env: NodeJS.ProcessEnv, strict: boolean): string | undefined {
  const cli = env.RELATE_CLI;
  if (strict) {
    if (!cli || !isAbsolute(cli)) throw new Error('Native parity requires RELATE_CLI set to the absolute path of the Relate executable.');
    try {
      if (!statSync(cli).isFile()) throw new Error('Expected an executable file.');
      accessSync(cli, constants.X_OK);
    } catch (cause) {
      throw new Error(`Native parity cannot execute RELATE_CLI at ${cli}.`, { cause });
    }
  }
  return cli;
}

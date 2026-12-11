"""`ubograph <command>`: the dispatch table is fixed here (design 2.4). Each handler is `run(argv) -> int`.

Handlers live in their own modules (S0 ships stubs that raise NotImplementedError and carry `@stub`; a lane implements
one by deleting that line, see `ubograph.stubs`). Handlers parse their own
arguments; every bulk command also takes `--data-dir PATH` (see config.data_dir). `--debug` is global and goes
before the command.
"""
from __future__ import annotations

import importlib
import logging
import sys
import traceback

from . import config

EXIT_OK = 0
EXIT_ERROR = 1
EXIT_USAGE = 2  # also: could not write safely, secret leak refused
EXIT_NOT_IMPLEMENTED = 3

# command -> "module:function"
COMMANDS: dict[str, str] = {
    "verify-public": "ubograph.privacy:cmd_verify_public",
    # lane 2: store, tools, agent
    "build-store": "ubograph.commands:cmd_build_store",
    "stats": "ubograph.commands:cmd_stats",
    "tool": "ubograph.commands:cmd_tool",
    "ask": "ubograph.commands:cmd_ask",
    "replay": "ubograph.commands:cmd_replay",
    "eval": "ubograph.commands:cmd_eval",
    "mcp": "ubograph.commands:cmd_mcp",
    "golden": "ubograph.commands:cmd_golden",
    # build-time Relate analytics for the Insights, Company and Built on Relate pages (PAGES P1)
    "web-analytics": "ubograph.analytics:cmd_web_analytics",
    # keys (S2f)
    "setup": "ubograph.setup_cmd:run",
}


def _usage() -> str:
    lines = ["usage: ubograph [--debug] <command> [args]", "", "commands:"]
    lines += ["  %s" % name for name in COMMANDS]
    lines += ["", "Run `ubograph <command> --help` for a command's options."]
    return "\n".join(lines) + "\n"


def _load(spec: str):
    module_name, func_name = spec.split(":")
    return getattr(importlib.import_module(module_name), func_name)


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    config.install_log_redaction()
    try:
        debug = False
        if args and args[0] == "--debug":
            debug = True
            args = args[1:]
        if not args:
            sys.stderr.write(_usage())
            return EXIT_USAGE
        if args[0] in ("-h", "--help"):
            sys.stdout.write(_usage())
            return EXIT_OK
        cmd = args[0]
        if cmd not in COMMANDS:
            sys.stderr.write("ubograph: unknown command %r\n\n%s" % (cmd, _usage()))
            return EXIT_USAGE
        if debug:
            logging.basicConfig(level=logging.DEBUG, stream=sys.stderr)
        try:
            return int(_load(COMMANDS[cmd])(args[1:]) or 0)
        except NotImplementedError:
            sys.stderr.write("ubograph %s: not implemented yet\n" % cmd)
            return EXIT_NOT_IMPLEMENTED
        except config.SecretLeak as e:
            sys.stderr.write("ubograph %s: refused: %s\n" % (cmd, config.redact(str(e))))
            return EXIT_USAGE
        except KeyboardInterrupt:
            sys.stderr.write("interrupted\n")
            return 130
        except Exception as e:  # noqa: BLE001 - the last line of defence: print redacted, never a raw traceback
            if debug:
                sys.stderr.write(config.redact(traceback.format_exc()))
            else:
                sys.stderr.write("ubograph %s: error: %s\n" % (cmd, config.redact(str(e))))
            return EXIT_ERROR
    finally:
        config.uninstall_log_redaction()


if __name__ == "__main__":
    raise SystemExit(main())

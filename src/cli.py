"""Operational commands, run once per deploy before the web server starts.

python -m src.cli seed         # index sample_data/ into the demo template workspace
python -m src.cli maintenance  # purge expired guests, tokens, caches, counters
"""

import argparse
import logging

from src.observability import configure_logging


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m src.cli")
    parser.add_argument("command", choices=["seed", "maintenance"])
    args = parser.parse_args(argv)
    configure_logging()
    log = logging.getLogger("ara.cli")

    if args.command == "seed":
        from src.workspace import ensure_template_workspace

        ensure_template_workspace()
        log.info("Seed complete")
    else:
        from src.workspace import run_maintenance

        run_maintenance()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

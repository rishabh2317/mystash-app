#!/usr/bin/env python3
"""Phase 1 + Phase 2 checks in a self-owned, disposable local PostgreSQL cluster."""
import argparse
from findFoundationsSqlScratch import main
if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument("--history-plans", action="store_true")
    main(verify_queries=True, verify_history_plans=parser.parse_args().history_plans)

#!/usr/bin/env python3
"""Phase 1 + Phase 2 checks in a self-owned, disposable local PostgreSQL cluster."""
import argparse
from findFoundationsSqlScratch import main
if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument("--history-plans", action="store_true")
    parser.add_argument("--release-schema", action="store_true")
    parser.add_argument("--count-scale", action="store_true")
    args=parser.parse_args()
    if args.count_scale and not args.release_schema:
        parser.error("--count-scale requires --release-schema")
    main(verify_queries=True,verify_images=args.release_schema,verify_delivery=args.release_schema,
         verify_observations=args.release_schema,verify_history_plans=args.history_plans,verify_count_scale=args.count_scale)

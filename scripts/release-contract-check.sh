#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run typecheck:client
npm --prefix backend run typecheck
node --import ./backend/node_modules/tsx/dist/loader.mjs --test src/services/{cartApi,findClient,sharePaths}.test.ts src/state/{findControllers,findIntegration}.test.ts
(
 cd backend
 node --import tsx --test src/public-stash/*.test.ts src/workers/*.test.ts src/finops/*.test.ts src/tokens/*.test.ts src/user-import/find/{readiness,routes}.test.ts
)
python3 backend/scripts/finopsSqlScratch.py --with-create-redis --with-pool-burst

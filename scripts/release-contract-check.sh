#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm run typecheck:client
npm --prefix backend run typecheck
node --import ./backend/node_modules/tsx/dist/loader.mjs --test plugins/withNativeShare.test.cjs src/services/{cartApi,findClient,sharePaths}.test.ts src/state/{findControllers,findIntegration,cartMembershipReader}.test.ts src/ui/notificationsInbox.test.ts scripts/{notificationOwner,findQaConfig,check-public-launch-content,crashDiagnostics}.test.cjs
(
 cd backend
 node --import tsx --test src/public-stash/*.test.ts src/workers/*.test.ts src/diagnostics/*.test.ts src/finops/*.test.ts src/tokens/*.test.ts src/user-import/find/{readiness,routes,schema}.test.ts src/auth/accountSession.test.ts
)
python3 backend/scripts/finopsSqlScratch.py --with-create-redis --with-pool-burst
bash backend/scripts/profileModerationSqlScratch.sh

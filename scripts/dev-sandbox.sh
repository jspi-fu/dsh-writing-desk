#!/bin/sh
set -e
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SANDBOX="${DSH_SANDBOX:-$ROOT/../.dsh-sandbox}"
PORT="${1:-4311}"
mkdir -p "$SANDBOX"
SANDBOX="$(cd "$SANDBOX" && pwd)"
cd "$ROOT"
npm run --silent build
unset DSH_SESSION_ID DSH_SHELL DSH_WEB_URL DSH_PROFILE DSH_PROFILE_DIR
export DSH_HOME="$SANDBOX"
command -v cygpath >/dev/null 2>&1 && DSH_HOME="$(cygpath -m "$SANDBOX")"
SPEC="$ROOT/dsh-plugin"
command -v cygpath >/dev/null 2>&1 && SPEC="$(cygpath -m "$SPEC")"
dsh plugin --profile web remove dsh-writing-desk >/dev/null 2>&1 || true
dsh plugin --profile web add "file:$SPEC" >/dev/null
exec dsh --profile web --no-open --port "$PORT"

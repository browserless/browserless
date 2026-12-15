#!/bin/bash
# Run one browser image's @smoke tests. No c8 and no source-map compile.
# Usage: run-smoke-tests.sh IMAGE
# Writes Mocha timings under $RUNNER_TEMP/coverage for the pull-request comment.
set -euo pipefail

image="${1:?image ref required}"
out="${RUNNER_TEMP}/coverage"
rm -rf "$out"
mkdir -p "$out"
chmod 777 "$out"

# blessuser (uid 999) writes the timing file into the mount.
start=$(date +%s)
status=0
docker run --ipc=host \
  -e CI=true \
  -e MOCHA_TIMING_FILE=/timing/mocha-timing.json \
  -v "$out:/timing" \
  --entrypoint ./scripts/test.sh \
  "$image" \
  --reporter ./scripts/ci/mocha-timing-reporter.js \
  --grep '@smoke' \
  --fail-zero || status=$?
echo $(( $(date +%s) - start )) > "$out/elapsed-seconds.txt" || true
chmod -R a+rX "$out" || true
exit "$status"

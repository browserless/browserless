#!/bin/bash
# Run one browser image's test suite with report-only c8 coverage.
# Usage: run-covered-tests.sh IMAGE
# Writes reports under $RUNNER_TEMP/coverage. Does not change the image.
set -euo pipefail

image="${1:?image ref required}"
coverage_dir="${RUNNER_TEMP}/coverage"
rm -rf "$coverage_dir"
mkdir -p "$coverage_dir"
chmod 777 "$coverage_dir"

# blessuser (uid 999) writes the report. Source maps are overlaid onto
# JavaScript the image already shipped; see scripts/test.sh.
start=$(date +%s)
status=0
docker run --ipc=host \
  -e CI=true \
  -e COVERAGE=1 \
  -e COVERAGE_DIR=/coverage \
  -v "$coverage_dir:/coverage" \
  -v "$GITHUB_WORKSPACE/src:/usr/src/app/src:ro" \
  -v "$GITHUB_WORKSPACE/tsconfig.coverage.json:/usr/src/app/tsconfig.coverage.json:ro" \
  --entrypoint ./scripts/test.sh \
  "$image" || status=$?
echo $(( $(date +%s) - start )) > "$coverage_dir/elapsed-seconds.txt" || true
rm -rf "$coverage_dir/tmp"
chmod -R a+rX "$coverage_dir" || true
exit "$status"

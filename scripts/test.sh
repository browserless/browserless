#!/bin/bash
set -e

# Install all dependencies for tests from the lockfile. --include=dev forces
# devDependencies in even when the runtime image sets NODE_ENV=production.
npm ci --include=dev

# Setup Env Variables
export DEBUG=-*
export PUPPETEER_DISABLE_HEADLESS_WARNING=true

if [ -z "$DISPLAY" ]
then
  Xvfb :99 -noreset -screen 0 1024x768x16 -nolisten tcp -nolisten unix >/dev/null &
  xvfb=$!
  export DISPLAY=:99
fi

# Run the tests. COVERAGE=1 is opt-in. With it unset, the command is unchanged.
if [ "${COVERAGE:-}" = "1" ]; then
  # tsconfig.json does not emit source maps, so the published package and the
  # image stay free of them. Emit maps for this run only. The runtime image
  # does not contain src/ or tsconfig.coverage.json; mount both.
  if [ ! -d src ] || [ ! -f tsconfig.coverage.json ]; then
    echo "COVERAGE=1 requires ./src and ./tsconfig.coverage.json. Mount them into the runtime image; they are not baked into it." >&2
    exit 1
  fi
  # Report files are written into a bind mount owned by another user.
  umask 000
  ./node_modules/.bin/tsc -p tsconfig.coverage.json --pretty false
  node scripts/build-bql.js
  # Excludes are in package.json "c8". An exclude flag would replace c8's
  # defaults. There is no coverage threshold.
  # V8 dumps go to /tmp so the reports directory only contains the report.
  ./node_modules/.bin/c8 \
    --reporter=lcov \
    --reporter=json-summary \
    --reporter=text-summary \
    --reports-dir="${COVERAGE_DIR:-coverage}" \
    --temp-directory /tmp/c8-coverage \
    ./node_modules/.bin/mocha --timeout 45000 --slow 10000 --exit "$@" && kill -TERM $xvfb
else
  ./node_modules/.bin/mocha --timeout 45000 --slow 10000 --exit $@ && kill -TERM $xvfb
fi

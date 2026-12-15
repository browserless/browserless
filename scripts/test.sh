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

# The timing reporter writes a file the runner must be able to read.
if [ -n "${MOCHA_TIMING_FILE:-}" ]; then
  umask 000
  mkdir -p "$(dirname "$MOCHA_TIMING_FILE")"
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
  # Emit maps beside a temporary tree, then copy them onto JavaScript the
  # image already shipped. Replacing build/ outright would add route files
  # for browsers this image did not install, and startup rejects those.
  # Same depth as build/ so each map's relative sources stay ../src/... after the copy.
  mapped="$(mktemp -d ./.coverage-map.XXXXXX)"
  ./node_modules/.bin/tsc -p tsconfig.coverage.json --pretty false --outDir "$mapped"
  while IFS= read -r -d '' js; do
    rel="${js#build/}"
    mapped_js="$mapped/$rel"
    if [ -f "$mapped_js" ]; then
      cp "$mapped_js" "$js"
      if [ -f "${mapped_js}.map" ]; then
        cp "${mapped_js}.map" "${js}.map"
      fi
    fi
  done < <(find build -name '*.js' -type f -print0)
  rm -rf "$mapped"
  node scripts/build-bql.js
  # Excludes are in package.json "c8". An exclude flag would replace c8's
  # defaults. There is no coverage threshold.
  # V8 dumps go to /tmp so the reports directory only contains the report.
  # The timing reporter still prints Mocha's spec output.
  export MOCHA_TIMING_FILE="${COVERAGE_DIR:-coverage}/mocha-timing.json"
  ./node_modules/.bin/c8 \
    --reporter=lcov \
    --reporter=json-summary \
    --reporter=text-summary \
    --reports-dir="${COVERAGE_DIR:-coverage}" \
    --temp-directory /tmp/c8-coverage \
    ./node_modules/.bin/mocha \
    --reporter ./scripts/ci/mocha-timing-reporter.js \
    --timeout 45000 --slow 10000 --exit "$@" && kill -TERM $xvfb
else
  ./node_modules/.bin/mocha --timeout 45000 --slow 10000 --exit $@ && kill -TERM $xvfb
fi

ARG VERSION=v2.64.4@sha256:dac51006ee13a567b466056a5222a48e1284133f72d01ffc5838b1c93e918db4

# ============================================================
# Builder stage: compile TypeScript and generate assets.
# Firefox doesn't ship the function runner or the debugger payload,
# so neither build:function nor install:debugger run here.
# ============================================================
FROM ghcr.io/browserless/base:$VERSION AS builder
LABEL org.opencontainers.image.source=https://github.com/browserless/browserless

COPY src src/

RUN npm run build

# ============================================================
# Runtime stage: production-only deps + Firefox + built artifacts.
# ============================================================
FROM ghcr.io/browserless/base:$VERSION
LABEL org.opencontainers.image.source=https://github.com/browserless/browserless

RUN npm prune --omit=dev

# NOTE it's important to not use npx playwright-core here since it'll likely install
# a more recent version than we potentially have in our own package.json
RUN ./node_modules/playwright-core/cli.js install --with-deps firefox && \
    apt-get clean && rm -rf /var/lib/apt/lists/* /tmp/* /var/tmp/*

COPY --from=builder $APP_DIR/build ./build
COPY --from=builder $APP_DIR/static ./static
COPY --from=builder $APP_DIR/extensions ./extensions

RUN chown -R blessuser:blessuser $APP_DIR

USER blessuser

ENV BROWSERLESS_IMAGE=firefox
CMD ["./scripts/start.sh"]

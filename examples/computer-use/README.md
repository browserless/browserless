# Computer use examples

Use Node.js 22 or later and an open-source Chromium image that advertises
`computerAction` at `/chromium/agent/capabilities`. Build the image from this
checkout or use a published version that includes the feature.

```sh
docker run --rm --shm-size=2g -p 127.0.0.1:3000:3000 \
  -e TOKEN="$TOKEN" -e TIMEOUT=600000 "$BROWSERLESS_IMAGE"
```

Set `TOKEN` to the same value used by the image and set the key for the script
you want to run:

| Command                                 | Required key        | Optional API base override |
| --------------------------------------- | ------------------- | -------------------------- |
| `node examples/computer-use/claude.mjs` | `ANTHROPIC_API_KEY` | `ANTHROPIC_BASE_URL`       |
| `node examples/computer-use/openai.mjs` | `OPENAI_API_KEY`    | `OPENAI_BASE_URL`          |
| `node examples/computer-use/gemini.mjs` | `GEMINI_API_KEY`    | `GEMINI_BASE_URL`          |

`BROWSERLESS_URL` defaults to `ws://127.0.0.1:3000/chromium/agent`. `MODEL`
overrides the provider's model, `START_URL` overrides the Wikipedia start page,
and `TASK` overrides the task. Only point the base URLs at endpoints you trust
with the corresponding key.

Each example sends screenshots to the selected provider and stops after 20
turns or when the provider requests approval. Run these in an isolated browser
session with a narrow network allowlist. Page content can try to give the model
instructions; don't use a session with sensitive data or authenticated accounts.

<!-- markdownlint-disable commands-show-output first-line-h1 no-emphasis-as-heading no-inline-html -->

<div align="center">
  <a href="https://browserless.io?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=top-banner" align="center">
    <center align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="./assets/logo-white.svg" width="600">
        <source media="(prefers-color-scheme: light)" srcset="./assets/logo.svg" width="600">
        <img src="./assets/logo.svg" alt="Browserless logo" width="600">
      </picture>
    </center>
  </a>

  <h3>You write the script. We run the browsers, on your servers.</h3>

  <p>Real browsers for AI agents and automation, in our cloud or yours.</p>

  <p>
    <a href="https://www.browserless.io/signup/email?plan=free&utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=cta-api-key">
      <img src="https://img.shields.io/badge/🔑_Get_a_free_API_key-4A90E2?style=for-the-badge" alt="Get a free API key" />
    </a>
    &nbsp;&nbsp;
    <a href="#-get-started-in-seconds">
      <img src="https://img.shields.io/badge/📦_Run_Locally-34A853?style=for-the-badge" alt="Run Locally" />
    </a>
    &nbsp;&nbsp;
    <a href="https://docs.browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=dev-docs">
      <img src="https://img.shields.io/badge/📘_Dev_Docs-5C6AC4?style=for-the-badge" alt="Developer Docs" />
    </a>
  </p>

  <p>
    <a href="https://trendshift.io/repositories/4378" target="_blank"><img src="https://trendshift.io/api/badge/repositories/4378" alt="browserless%2Fbrowserless | Trendshift" style="width: 250px; height: 55px;" width="250" height="55"/></a>
  </p>

  <p>
    <!--
      Docker pulls badge.
      `browserless-docker-pulls.netlify.app/pulls` is browserless's own in-house
      aggregator (see commit "Add a new in-house docker pull aggregator"),
      maintained by the browserless team and hosted on Netlify. It sums the pull
      counts of the browserless Docker Hub repositories and returns them as a
      shields.io endpoint payload. If the endpoint is unavailable the badge simply
      renders shields.io's default error state; to drop the dependency entirely,
      swap this for shields.io's native `https://img.shields.io/docker/pulls/browserless/chrome`
      badge (single repo) instead.
    -->
    <a href="https://github.com/orgs/browserless/packages?repo_name=browserless">
      <img src="https://img.shields.io/endpoint?url=https://browserless-docker-pulls.netlify.app/pulls&style=flat-square" alt="Docker pulls" />
    </a>
    <a href="https://github.com/browserless/browserless">
      <img src="https://img.shields.io/github/stars/browserless/browserless?style=flat-square" alt="GitHub stars" />
    </a>
    <a href="https://github.com/browserless/browserless/tags">
      <img src="https://img.shields.io/github/package-json/v/browserless/chrome?style=flat-square" alt="Version" />
    </a>
  </p>
</div>

<br>

## 📋 Table of Contents

- [Get Started in Seconds](#-get-started-in-seconds)
- [BrowserQL](#browserql)
- [Agent WebSocket](#agent-websocket)
- [Live URLs](#live-urls)
- [Features](#-features)
- [Customisable Deployment Options](#-customisable-deployment-options)
- [Why Browserless?](#-why-browserless)
- [More from Browserless](#-more-from-browserless)
- [Licensing](#-licensing)

## 🚀 Get Started in Seconds!

Get up and running in three simple steps:

### Step 1: Run the Docker image

```bash
export TOKEN="$(openssl rand -hex 32)"
docker run -d -p 127.0.0.1:3000:3000 -e TOKEN ghcr.io/browserless/chromium
```

Run your client from the same shell so it has the same `TOKEN`. Without `TOKEN`, Browserless still starts
and warns that routes, including `/function`, are unauthenticated by default.
Use tokenless mode only on a trusted network or behind an authenticating proxy.
Set `ALLOW_UNAUTHENTICATED=true` to silence the warning for intentional tokenless
operation. The flag does not disable a configured `TOKEN` or bypass `STRICT_TOKEN_USE`.

### Step 2: Open the docs in your browser

Visit http://localhost:3000/docs

**✅ Success!** Your browser service is live at `ws://localhost:3000`

### Step 3: Connect your script with Puppeteer or Playwright

<details open>
<summary><b>📘 Puppeteer Example</b></summary>

```js
import puppeteer from 'puppeteer-core';

const browser = await puppeteer.connect({
  browserWSEndpoint: `ws://localhost:3000?token=${encodeURIComponent(process.env.TOKEN)}`,
});

const page = await browser.newPage();
await page.goto('https://example.com');
console.log(await page.title());
await browser.close();
```

</details>

<details>
<summary><b>🎭 Playwright Example</b></summary>

```js
import pw from 'playwright-core';

const browser = await pw.chromium.connect(
  `ws://localhost:3000/chromium/playwright?token=${encodeURIComponent(process.env.TOKEN)}`,
);

const page = await browser.newPage();
await page.goto('https://example.com');
console.log(await page.title());
await browser.close();
```

**Note:** For Firefox or WebKit, run `ghcr.io/browserless/firefox`, `ghcr.io/browserless/webkit` or `ghcr.io/browserless/multi` and connect with `pw.firefox` or `pw.webkit` to `/firefox/playwright` or `/webkit/playwright`.

</details>

<br>

### Output:

```
Example Domain
```

## BrowserQL

The open-source image includes primitive browser actions through BrowserQL
over HTTP or WebSocket. Detector avoidance and captcha solving are premium
capabilities, not part of this API.

```sh
curl 'http://localhost:3000/chromium/bql?token=YOUR_TOKEN' \
  -H 'Content-Type: application/json' \
  --data '{"query":"mutation { goto(url: \"https://example.com\") { status } title { title } }"}'
```

For a persistent session, connect to the same path over WebSocket with the
`graphql-transport-ws` subprotocol, send `connection_init`, then send a
`subscribe` operation after receiving `connection_ack`. The acknowledgement
includes the server's capabilities. Chrome and Edge use `/chrome/bql` and
`/edge/bql` when installed.

See [BrowserQL usage](docs/bql.md) for both WebSocket modes, subscriptions,
export chaining and errors, and [module extensions](docs/bql-extensions.md) for
adding fields through standard GraphQL SDL and dependency injection.

## Agent WebSocket

`/chromium/agent` (v2.67.0 and later) drives a Chromium browser with one JSON
command per message: `goto`, `snapshot`, `click`, `type`, `screenshot`, tabs,
uploads, downloads and the other BrowserQL actions. Each connection gets its
own browser, and commands run in the order you send them. It's the endpoint
the [Browserless MCP server](https://github.com/browserless/browserless-mcp)
uses to give AI clients a browser, and you can call it directly.

```sh
docker run -d --name browserless --shm-size=2g -p 127.0.0.1:3940:3000 \
  -e TOKEN=local-token -e CONCURRENT=5 -e TIMEOUT=900000 \
  ghcr.io/browserless/chromium:v2.67.0
```

`TIMEOUT` caps each connection's lifetime and defaults to 30 seconds, so raise
it for agent sessions. Then send `goto` and `snapshot` (Node.js 22 or later):

```js
// Node.js 22+ has a built-in WebSocket client.
const ws = new WebSocket(
  'ws://127.0.0.1:3940/chromium/agent?token=local-token',
);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = () => reject(new Error('Could not connect to Browserless'));
});

// Commands run one at a time, so the next message answers the last command.
const send = (id, method, params = {}) =>
  new Promise((resolve, reject) => {
    const onClose = ({ code, reason }) =>
      reject(new Error(`Connection closed: ${code} ${reason}`));
    ws.addEventListener('close', onClose, { once: true });
    ws.addEventListener(
      'message',
      ({ data }) => {
        ws.removeEventListener('close', onClose);
        const { result, error } = JSON.parse(data);
        error
          ? reject(new Error(`${error.code}: ${error.message}`))
          : resolve(result);
      },
      { once: true },
    );
    ws.send(JSON.stringify({ id, method, params }));
  });

const { status } = await send(1, 'goto', { url: 'https://example.com' });
const { title, elements } = await send(2, 'snapshot');
console.log(status, title, elements);
ws.close();
```

Each message is `{ id, method, params }`, and each reply is `{ id, result }` or
`{ id, error: { code, message, retryable } }`. A message that isn't valid JSON,
or has no `id` or `method`, gets `{ id, error: { message } }` with no `code` or
`retryable`, and `id` is `null` when it can't be read.
`GET /chromium/agent/capabilities?token=local-token` reports what the endpoint
supports without starting a browser.

- [Agent WebSocket reference](https://docs.browserless.io/enterprise/open-source/agent-websocket?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=agent):
  every method, parameter, default, error code and limit
- [Self-host the MCP server with open-source Browserless](https://docs.browserless.io/mcp/browserless-mcp-server/self-host-open-source?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=agent):
  connect Claude Code, Cursor, VS Code or Codex to this endpoint

## Live URLs

A live URL shows a running browser to a person and, if you allow it, lets them click,
type and scroll in it. Use it when a script reaches a step that only a person can do,
such as a one-time code. The script goes on in the same page afterwards.

Live URLs are off by default. Set `ENABLE_LIVE_URL=true` to turn them on:

```bash
docker run -d -p 127.0.0.1:3000:3000 -e TOKEN \
  -e ENABLE_LIVE_URL=true \
  -e EXTERNAL=http://localhost:3000 \
  -e TIMEOUT=600000 \
  ghcr.io/browserless/chromium
```

- `EXTERNAL` is the address that people use to reach the server. Every link starts with it.
- `TIMEOUT` is the longest time in milliseconds that a session can run, 30 seconds by default.
  A link ends with its session, so give the person enough time.
- `STRICT_TOKEN_USE=true` cannot be combined with live URLs, because the person has no token.
  The server refuses to start when both are set.

Take the `browserId` of the running browser from `GET /sessions`, then create a link:

```bash
curl -X POST "http://localhost:3000/browser/$BROWSER_ID/live?token=$TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"interactable": true, "instructions": "Type the code from your phone, then click Done."}'
```

| Request                                        | What it does                                                     |
| ---------------------------------------------- | ---------------------------------------------------------------- |
| `GET /browser/{browserId}/pages`               | Lists the open tabs. Pass a `targetId` to choose the tab to show |
| `POST /browser/{browserId}/live`               | Creates a link and ends the open one of the same browser         |
| `GET /browser/{browserId}/live/{liveURLId}`    | Tells whether the link is open, and why it ended                 |
| `DELETE /browser/{browserId}/live/{liveURLId}` | Closes the link. The browser keeps running                       |

| Option         | Default  | Meaning                                                              |
| -------------- | -------- | -------------------------------------------------------------------- |
| `interactable` | `false`  | Allow the person to click and type                                   |
| `instructions` | none     | Plain text for the person. Links with control also get a Done button |
| `timeout`      | `900000` | Lifetime of the link in milliseconds. 15 minutes is also the maximum |
| `targetId`     | open tab | The tab to show. The link stays on it                                |
| `type`         | `jpeg`   | `jpeg` or `png`                                                      |
| `quality`      | `70`     | Image quality from 1 to 100, for `jpeg`                              |

Anyone who has a link can use it until it ends, so share it with care. One person can
use a link at a time. Drop-down lists work with the keyboard only: focus the list, press
the arrow keys, then Enter. On a touch screen, a swipe up or down scrolls. To drag, move
sideways, or hold for half a second first. The person can answer JavaScript dialogs that
open while the link exists. One that was open before needs an answer from your script.
In BrowserQL and agent sessions Browserless answers dialogs itself. Live URLs need a
Chromium, Chrome or Edge browser that was not started through Playwright's own protocol.
[BrowserQL](docs/bql.md#live-urls) and the agent WebSocket can create links too, with
`liveURL`.

## ✨ Features

### General Features

- **Parallelism and queueing** — Handle multiple sessions with configurable concurrency limits
- **Debug Viewer** — Actively view and debug running browser sessions in real-time
- **[Live URLs](#live-urls)** — Send a person a link to watch and control a running browser, so they can finish a step for your script
- **Unforked libraries** — Works seamlessly with standard Puppeteer and Playwright
- **[Agent WebSocket](#agent-websocket)** — Drive Chromium with JSON commands and page snapshots, directly or through a self-hosted MCP server
- **Fonts & emoji** — All system fonts and emoji support out-of-the-box
- **Configurable timeouts** — Set session timers and health-checks to keep things running smoothly
- **Error tolerant** — If Chrome crashes, Browserless won't
- **ARM64 architecture support** — Full support for ARM64 platforms including Apple Silicon; Edge is the one exception and remains amd64-only

### Premium Features

Our [Self-serve cloud and Enterprise offerings](https://www.browserless.io/pricing/?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features) include all the general features plus extras, such as:

- **[BrowserQL](https://www.browserless.io/feature/browserql?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for avoiding detectors and solving captchas
- **[Advanced live view](https://docs.browserless.io/baas/interactive-browser-sessions/hybrid-automation?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for live URLs with a mobile keyboard, native pickers, file upload and several viewers
- **[Persistent Sessions](https://docs.browserless.io/baas/session-management/persisting-state?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for persisting browser state (cookies, cache, localStorage) across multiple sessions with configurable data retention up to 90 days
- **[Session Replay](https://docs.browserless.io/baas/interactive-browser-sessions/session-replay?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for recording and debugging browser sessions with event capture and video playback
- **[Chrome Extensions Support](https://docs.browserless.io/baas/features/browser-extensions?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for loading custom extensions including ad blockers, captcha solvers, etc.
- **[Advanced Captcha/Stealth Routes](https://docs.browserless.io/browserql/bot-detection/overview?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for enhanced anti-detection with Captcha solving, fingerprint randomization, and residential proxy rotation
- **[REST APIs](https://www.browserless.io/feature/rest-apis?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for tasks such as retrieving HTML, PDFs or Screenshot etc.
- **[Inbuilt residential proxy](https://www.browserless.io/blog/residential-proxying/?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for automatic IP rotation and geo-targeting with residential proxy networks
- **[/smart-scrape API](https://docs.browserless.io/rest-apis/smart-scrape?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for intelligently scraping any URL using cascading strategies (HTTP fetch, proxy, headless browser, captcha solving)
- **[/crawl API](https://docs.browserless.io/rest-apis/crawl?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for asynchronously crawling entire websites and scraping every discovered page into structured, LLM-ready data
- **[/map API](https://docs.browserless.io/rest-apis/map?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for discovering all URLs on a website via sitemaps and link extraction, with search-based relevance ranking
- **[/search API](https://docs.browserless.io/rest-apis/search?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for searching the web and optionally scraping each result page into structured formats (markdown, HTML, links, or screenshots)
- **[MCP Server](https://docs.browserless.io/mcp/browserless-mcp-server?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for connecting AI assistants (Claude Desktop, Cursor, VS Code, Windsurf) directly to Browserless browser automation
- **[Webhook Integrations](https://docs.browserless.io/enterprise/docker/webhooks?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=features)** for queue alerts, rejections, timeouts, errors, and health failures

## 🚢 Customisable Deployment Options

Select the deployment model that best fits your needs:

<table>
<tr>
<td width="50%" valign="top">

### 🔓 Open Source (Self-Hosted)

Free, self-hosted solution with core browser automation capabilities.

Set `ENABLE_DEBUGGER=true` to enable the built-in debugger UI on images that include it.
Set `ENABLE_LIVE_URL=true` to enable [live URLs](#live-urls).

**Best for:** Testing, development, and small projects

[↓ Quickstart above](#-get-started-in-seconds) · [Docs](https://docs.browserless.io/enterprise/open-source?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=open-source)

</td>
<td width="50%" valign="top">

### 🏢 Enterprise Docker (Self-Hosted)

Full Enterprise features in a self-hosted container.

**Best for:** Production workloads requiring data sovereignty

[→ Learn More](https://www.browserless.io/pricing?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=enterprise-docker) · [Docs](https://docs.browserless.io/enterprise/docker/overview?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=enterprise-docker)

</td>
</tr>
<tr>
<td width="50%" valign="top">

### ☁️ Cloud (Self-Serve)

Fully managed, pay-as-you-go service with automatic scaling.

**Best for:** Quick starts and rapid prototyping

[→ Start Free](https://browserless.io/?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=cloud-self-serve) · [Docs](https://docs.browserless.io/baas/quick-start?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=cloud-self-serve)

</td>
<td width="50%" valign="top">

### 🔒 Private Deployment

Custom Enterprise infrastructure across major cloud providers.

**Best for:** Large-scale enterprise deployments

[→ Contact Sales](https://www.browserless.io/contact?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=private-deployment) · [Docs](https://docs.browserless.io/enterprise/private-deployment/overview?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=private-deployment)

</td>
</tr>
<tr>
<td colspan="2" valign="top">

### 🚀 One-Click Deploy

Deploy the open source image to your own server with a hosting provider template.

[![Deploy on Hostinger](https://assets.hostinger.com/vps/deploy.svg)](https://www.hostg.xyz/aff_c?offer_id=815&aff_id=249489&url_id=7167)
[![Deploy on Dokploy](./assets/deploy-dokploy.svg)](https://dokploy.com/templates/browserless)

</td>
</tr>
</table>

> **Want to dive deeper?** Check out this [detailed guide](./LEARN_MORE.md) for advanced stuff including Docker configuration, hosting providers, SDK extensions, and more.
>
> Moving from our cloud to self-hosting? See [cloud to self-hosted](https://docs.browserless.io/enterprise/docker/cloud-to-self-hosted?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=deploy-options). Still running `browserless/chrome` (v1)? See the [v1 migration guide](https://docs.browserless.io/enterprise/migrate-from-v1?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=deploy-options).

### Protected browser egress (Linux)

Protected egress is opt-in. With `BROWSER_EGRESS_NAMESPACE` unset, browser
launches do not require network isolation, including for SDK configurations
that already configure URL-level network ranges.

1. Provision a dedicated Linux network namespace and apply your destination
   policy before starting Browserless. Enforce the configured IPv4 and IPv6
   ranges on outbound connections. Allow only the required local services,
   including the Browserless self-origin on its configured port. If you allow
   an upstream proxy, enforce the same policy at that proxy and disallow
   traffic through untrusted forwarders.
2. Start the Browserless service in that namespace as an unprivileged user.
   Keep namespace handles and firewall management outside the control of
   browser sessions. The launch check is opt-in: it only runs when
   `BROWSER_EGRESS_NAMESPACE` is set. Set `BROWSER_EGRESS_NAMESPACE` to the absolute path of
   the operator-pinned namespace handle as seen by the service (for example,
   `/run/netns/browserless`). Do not use `/proc/self/ns/net` as the handle.
3. In that namespace, review and test the policy, including allowed and denied
   connections. Set `BROWSER_EGRESS_RULESET_SHA256` to the SHA-256 digest of
   `/usr/sbin/nft --stateless list ruleset` output for that approved policy.
   Grant the service user passwordless sudo for that exact read-only command
   only, with no extra arguments. Do not grant firewall write access. At each
   protected launch Browserless checks the namespace and compares the live
   ruleset to the pinned digest. Update the pin only after reviewing and testing
   a policy change. Browserless does not install rules or validate policy on
   an external proxy.

### Page creation with `/json/new`

With `TOKEN` set, opening a new page through the Chrome or Edge page
WebSocket requires either the token or the `webSocketDebuggerUrl` returned by
`PUT /json/new`. That URL is signed and works for one minute, so clients that
call `/json/new` with the token and then connect to the returned URL keep
working unchanged. Connecting to an existing page, explicitly tokenless installs,
and `STRICT_TOKEN_USE` behave as before.

The signing key is derived from `TOKEN`, so every worker that shares the token
accepts URLs issued by any of them. For a key that does not depend on the
token's strength, set the optional `BROWSER_PAGE_SIGNING_KEY` to the same
random value on every worker. Nothing needs to be set to upgrade.

## 💡 Why Browserless?

**Running Chrome in the cloud or CI sucks.**

Missing fonts. Random crashes. Dependency hell. Lambda limits. You know the drill.

**Browserless solves this** by handling browsers as a managed service — locally or in our cloud — so you can focus on automation, not infrastructure. We've taken care of the hard parts: system packages, font libraries, security patches, scaling strategies, and CVEs.

You still own your script. You still control your code. We just make sure the Browser runs smoothly, every time.

## 🧭 More from Browserless

- [`browserless-mcp`](https://github.com/browserless/browserless-mcp): give any AI agent a real browser through the Model Context Protocol.
- [`browserless-cli`](https://github.com/browserless/browserless-cli): turn logins from your local browser into reusable cloud profiles, from your terminal.
- [`bap-py`](https://github.com/browserless/bap-py): Python client for the Browser Automation Protocol (BAP).
- Plugins: [Claude Code](https://github.com/browserless/claude-plugin), [Cursor](https://github.com/browserless/cursor-mcp-plugin), [Gemini CLI](https://github.com/browserless/gemini-extension), [n8n](https://github.com/browserless/n8n-nodes-browserless-api), [Dify](https://github.com/browserless/dify-plugin).
- Framework examples: [LangChain](https://github.com/browserless/browserless-langchain), [LlamaIndex](https://github.com/browserless/browserless-llamaindex), [Agno](https://github.com/browserless/browserless-agno), [Mastra](https://github.com/browserless/mastra-cookbook).
- [All repositories](https://github.com/browserless)

[YouTube](https://www.youtube.com/@browserless) · [Blog](https://www.browserless.io/blog?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=footer) · [Changelog](https://www.browserless.io/changelog?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=footer) · [Status](https://status.browserless.io/) · [X](https://x.com/browserless) · [LinkedIn](https://www.linkedin.com/company/browserless)

## 📜 Licensing

SPDX-License-Identifier: SSPL-1.0 OR Browserless Commercial License.

If you want to use Browserless to build commercial sites, applications, or in a continuous-integration system that's closed-source then you'll need to purchase a commercial license. This allows you to keep your software proprietary whilst still using browserless. [You can purchase a commercial license here](https://www.browserless.io/contact?utm_source=github&utm_medium=referral&utm_campaign=oss-readme&utm_content=licensing).

<details>
<summary><b>What a commercial license grants you</b></summary>

- Priority support on issues and features.
- On-premise running as well as running on public cloud providers for commercial/CI purposes for proprietary systems.
- Ability to modify the source (forking) for your own purposes.
- A new admin user-interface.

Not only does it grant you a license to run such a critical piece of infrastructure, but you are also supporting further innovation in this space and our ability to contribute to it.

</details>

If you are creating an open source application under a license compatible with the Server Side License 1.0, you may use Browserless under those terms.

<div align="center">

Need help? Reach out to us at **support@browserless.io**

</div>

# Learn More

## How it works

Browserless listens for both incoming websocket requests, generally issued by most libraries, as well as pre-build REST APIs to do common functions (PDF generation, images and so on). When a websocket connects to Browserless it starts Chrome and proxies your request into it. Once the session is done then it closes and awaits for more connections. Some libraries use Chrome's HTTP endpoints, like `/json` to inspect debug-able targets, which Browserless also supports.

You still execute the script itself which gives you total control over what library you want to choose and when to do upgrades. This also comes with the benefit of keep your code proprietary and able to run on numerous platforms. We simply take care of all the browser-aspects and offer a management layer on top of the browser.

### Docker

> [!TIP]
> See more options on our [full documentation site](https://docs.browserless.io/baas/docker/quickstart).

1. Set `TOKEN` to a private random value and export it. Run `docker run -p 127.0.0.1:3000:3000 -e TOKEN ghcr.io/browserless/chromium`.
2. Visit `http://localhost:3000/docs` to see the documentation site.
3. See more at our [docker package](https://github.com/browserless/browserless/pkgs/container/base).

Set `CHROME_SANDBOX=true` to run Chromium-based browsers with Chrome's sandbox.
In a container, this requires a seccomp profile that allows `unshare`, `setns`,
and `clone` for user namespaces. Chrome will fail to start if the host does not
support its sandbox. The SDK defaults to off when the variable is unset. If set,
only the exact value `false` keeps it off; values like `0` or an empty string
enable it. When off, Playwright callers can still opt in with
`chromiumSandbox: true`.

This setting configures browser launch defaults. It does not make untrusted
browser launch options safe; only accept launch options from trusted callers.

#### Hardware acceleration on Linux

The Chromium image includes Mesa Vulkan drivers. To use a compatible GPU,
pass its render node to the container and grant access to the node's group:

```sh
render=/dev/dri/renderD128
docker run -p 127.0.0.1:3000:3000 --device "$render" \
  --group-add "$(stat -c %g "$render")" ghcr.io/browserless/chromium
```

Connect with `ws://localhost:3000?--enable-gpu&--use-angle=vulkan` to use
Vulkan for that browser session.

### Hosting Providers

We offer a first-class hosted product located [here](https://browserless.io). Alternatively you can host this image on just about any major platform that offers hosting for docker. Our hosted service takes care of all the machine provisioning, notifications, dashboards and monitoring plus more:

- Easily upgrade and toggle between versions at the press of a button. No managing repositories and other code artifacts.
- Never need to update or pull anything from docker. There's literally zero software to install to get started.
- Scale your consumption up or down with different plans. We support up to thousands of concurrent sessions at a given time.

If you're interested in using this image for commercial aspects, then please read the below section on licensing.

### Puppeteer

Puppeteer allows you to specify a remote location for chrome via the `browserWSEndpoint` option. Setting this for Browserless is a single line of code change.

**Before**

```js
const browser = await puppeteer.launch();
```

**After**

```js
const browser = await puppeteer.connect({
  browserWSEndpoint: `ws://localhost:3000?token=${encodeURIComponent(process.env.TOKEN)}`,
});
```

### Playwright

We support running with playwright via their browser's remote connection protocols interface out of the box. Just make sure that your Docker image, playwright browser type _and_ endpoint match:

**Before**

```js
import pw from 'playwright';
const browser = await pw.firefox.launch();
```

**After**

```sh
docker run -p 127.0.0.1:3000:3000 -e TOKEN ghcr.io/browserless/firefox
# or ghcr.io/browserless/multi for all the browsers
```

```js
import pw from 'playwright-core';

const browser = await pw.firefox.connect(
  `ws://localhost:3000/firefox/playwright?token=${encodeURIComponent(process.env.TOKEN)}`,
);
```

After that, the rest of your code remains the same with no other changes required.

## Extending (NodeJS SDK)

Browserless comes with built-in extension capabilities, and allows for extending nearly any aspect of the system (for Version 2+). For more details on how to write your own routes, build docker images, and more, [see our SDK README.md](/bin/scaffold/README.md) or simply run "npx @browserless.io/browserless create" in a terminal and follow the onscreen prompts.

### CDP admission transport limits

When a custom `Config.getCDPContextPolicy()` enables the CDP admission bridge,
caller-to-browser WebSocket messages default to 100 MiB (104857600 bytes).
Operators can set `CDP_MAX_INBOUND_PAYLOAD`, for example `134217728` for 128 MiB, or
override `Config.getCdpMaxInboundPayload()`. This is server configuration, not a request
parameter. Unset or empty environment values leave the transport default in
place; other values must be integer byte counts from 1 through 2147483647.
Invalid environment values fail configuration construction without echoing the
value. Getter overrides are also validated when the bridge opens.

Denied flat CDP commands return an error without closing the connection.
A denied command inside deprecated `Target.sendMessageToTarget` nesting closes
only that connection with code 1008, so callers waiting for inner responses
observe disconnection rather than waiting indefinitely. Other connections remain
unaffected; use flat sessions to preserve a connection after a rejected command.

The limit covers the complete message, including fragmented messages and JSON
or base64 expansion, on both browser-target and page-target CDP connections.
Queued transport data shares a budget of the limit plus 128 bytes, charging
128 bytes per queued message. One exact-limit message fits; concurrent queued
messages can exceed the budget and close the connection. Raising the limit
raises this per-connection allowance. It is not an RSS bound: WebSocket receive
buffers, parsed JSON and browser allocations consume additional memory.

Browser-to-caller responses remain unlimited by this bridge. Raw forwarding
without a context policy and native Playwright transport limits are unchanged.
This setting does not read or change any separate `WS_MAX_PAYLOAD` configuration
provided by applications built on the SDK.
`MAX_PAYLOAD_SIZE` separately limits HTTP request bodies (10 MiB by default);
it does not cap streamed PDF/download responses.

## Debugger

You can install a first-party interactive debugger for Browserless, that makes writing scripts faster and interactive. You can take advantage of things like `debugger;` calls and the page's console output to see what's happening on the page while your script is running. All of the Chrome devtools are there at your disposal.

![browserless.io logo](/assets/debugger.png)

A small list of features includes:

- Running `debugger;` and `console.log` calls
- Errors in the script are caught and show up in the console tab
- DOM inspection, watch network requests, and even see how the page is rendering
- Exporting you debugging script as a Node project
- Everything included in Chrome DevTools

### Install debugger

Installing the debugger is as simple as running the `install:debugger` script _after_ the project has been built. This way:

```sh
$ npm run build
$ npm run install:debugger #or npm install:dev
```

You will then see the debugger url during the startup process.

```log
---------------------------------------------------------
| browserless.io
| To read documentation and more, load in your browser:
|
| OpenAPI: http://localhost:3000/docs
| Full Documentation: https://docs.browserless.io/
| Debbuger: http://localhost:3000/debugger/?token=6R0W53R135510
---------------------------------------------------------
```

## Usage with other libraries

Most libraries allow you to specify a remote instance of Chrome to interact with. They are either looking for a websocket endpoint, a host and port, or some address. Browserless supports these by default, however if you're having issues please make an issue in this project and we'll try and work with the library authors to get them integrated with browserless. Please note that in V2 we no longer support selenium or webdriver integrations.

You can find a much larger list of supported libraries [on our documentation site](https://docs.browserless.io/libraries/puppeteer).

<p>
  <a href="https://browserless.io/">
    <img src="https://img.shields.io/badge/🧪_Try_on_Cloud-4A90E2?style=for-the-badge" alt="Try on Cloud" />
  </a>
  &nbsp;&nbsp;
  <a href="#-1-minute-quickstart">
    <img src="https://img.shields.io/badge/📦_Run_Locally-34A853?style=for-the-badge" alt="Run Locally" />
  </a>
  &nbsp;&nbsp;
  <a href="https://docs.browserless.io/">
    <img src="https://img.shields.io/badge/📘_Dev_Docs-5C6AC4?style=for-the-badge" alt="Developer Docs" />
  </a>
</p>

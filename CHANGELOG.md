# Changelog

## [2.69.0](https://github.com/browserless/browserless/compare/v2.68.0...v2.69.0) (2026-12-31)


### Features

* add opt-in live URLs for running browsers ([#5804](https://github.com/browserless/browserless/issues/5804)) ([80cc0fb](https://github.com/browserless/browserless/commit/80cc0fb34df1062ab6a76205ea9ca2c4a340190b))


### Bug Fixes

* answer page dialogs so the agent and BrowserQL don't freeze ([#5790](https://github.com/browserless/browserless/issues/5790)) ([e97dfd7](https://github.com/browserless/browserless/commit/e97dfd70e961c1c34426c58eb2f6da3c60b47df3))


### Build System & Runtime

* bump systeminformation from 6.4.1 to 6.5.1 in the minor-and-patch group ([#5810](https://github.com/browserless/browserless/issues/5810)) ([e7553b5](https://github.com/browserless/browserless/commit/e7553b517d0f9282dcccd592023595dd2b903e8d))
* bump the github-actions group with 2 updates ([#5802](https://github.com/browserless/browserless/issues/5802)) ([7f676c0](https://github.com/browserless/browserless/commit/7f676c00b66c3d9da6bcd8a4e0e7fb75dfdd330b))
* bump the minor-and-patch group with 2 updates ([#5803](https://github.com/browserless/browserless/issues/5803)) ([efd89ee](https://github.com/browserless/browserless/commit/efd89eee6ca555dffc9ca31e253b67c07eff4acb))
* bump the minor-and-patch group with 2 updates ([#5806](https://github.com/browserless/browserless/issues/5806)) ([72d02aa](https://github.com/browserless/browserless/commit/72d02aa93e53e0bfe5d0a8c3f373859071947deb))
* bump the minor-and-patch group with 4 updates ([#5801](https://github.com/browserless/browserless/issues/5801)) ([bf39142](https://github.com/browserless/browserless/commit/bf391428de94193f0d523fa1f19f68a1e34e5c0c))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.3.0`
- playwright-core: `1.66.1`, `1.65.2`, `1.64.1`, `1.63.0`, and `1.62.1`.
- Chromium: `161.0.8219.4`
- Chrome: `159.0.8154.112` (amd64 only)
- Firefox: `162.0.1`
- Webkit: `27.2`
- Edge: `159.0.4402.72` (amd64 only)

<!-- browser-versions:end -->

## [2.68.0](https://github.com/browserless/browserless/compare/v2.67.0...v2.68.0) (2026-12-25)


### Features

* allow a snapshot text transform before length limits ([#5798](https://github.com/browserless/browserless/issues/5798)) ([d5895ff](https://github.com/browserless/browserless/commit/d5895ff14690cef12ec867586cd819083b0b6306))
* let extensions choose the address function pages connect through ([#5783](https://github.com/browserless/browserless/issues/5783)) ([a09c09b](https://github.com/browserless/browserless/commit/a09c09b4f7ba03f5916d11c2a8ac0f9a76b1844e))


### Bug Fixes

* authenticate encrypted file writes ([#5784](https://github.com/browserless/browserless/issues/5784)) ([91091ca](https://github.com/browserless/browserless/commit/91091ca24aeec33cdc5c8ed0843ece55faa8f3ce))
* check resolved addresses against navigation policy ([#5788](https://github.com/browserless/browserless/issues/5788)) ([2287b4f](https://github.com/browserless/browserless/commit/2287b4f6b69ddfc8d9d362a2ace9949f46f32f6e))
* make the built-in debugger opt-in ([#5779](https://github.com/browserless/browserless/issues/5779)) ([dd5a082](https://github.com/browserless/browserless/commit/dd5a082257d5ae667d22d9ef0724019b9aedffea))
* suggest BrowserQL alternatives in waitForEvent timeouts ([#5789](https://github.com/browserless/browserless/issues/5789)) ([2a37e26](https://github.com/browserless/browserless/commit/2a37e2678c1fe3cbdbbaa7afda9d44f874a4958d))
* validate Chromium launch arguments ([#5787](https://github.com/browserless/browserless/issues/5787)) ([ba9db34](https://github.com/browserless/browserless/commit/ba9db34f4c32806e5f5c19ce57dbf0f5ae2604d9))
* warn when no authentication token is configured ([#5780](https://github.com/browserless/browserless/issues/5780)) ([9b09d91](https://github.com/browserless/browserless/commit/9b09d91b54250fe4c36d527744683a7b71880adf))


### Build System & Runtime

* bump systeminformation from 6.0.4 to 6.0.5 in the minor-and-patch group ([#5786](https://github.com/browserless/browserless/issues/5786)) ([47dc277](https://github.com/browserless/browserless/commit/47dc277e423aaf066bb03c4756dd592b8e29c45b))
* bump the minor-and-patch group with 2 updates ([#5796](https://github.com/browserless/browserless/issues/5796)) ([648167d](https://github.com/browserless/browserless/commit/648167dd32bde6412dfb23c9472d33233d7e524b))
* bump the minor-and-patch group with 3 updates ([#5781](https://github.com/browserless/browserless/issues/5781)) ([f55d5ad](https://github.com/browserless/browserless/commit/f55d5ad050925a12dc3550fe1d3c2259d46fd8d4))
* bump the minor-and-patch group with 4 updates ([#5799](https://github.com/browserless/browserless/issues/5799)) ([1fcbd60](https://github.com/browserless/browserless/commit/1fcbd601e2b71a3337316351858478acb0a321f5))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.3.0`
- playwright-core: `1.66.1`, `1.65.2`, `1.64.1`, `1.63.0`, and `1.62.1`.
- Chromium: `161.0.8219.4`
- Chrome: `159.0.8154.112` (amd64 only)
- Firefox: `162.0.1`
- Webkit: `27.2`
- Edge: `159.0.4402.72` (amd64 only)

<!-- browser-versions:end -->

## [2.67.0](https://github.com/browserless/browserless/compare/v2.66.1...v2.67.0) (2026-12-21)


### Features

* add Chromium agent WebSocket ([#5762](https://github.com/browserless/browserless/issues/5762)) ([8b9bb87](https://github.com/browserless/browserless/commit/8b9bb8701a5c7443782f19c6b14204343d894e42))


### Build System & Runtime

* bump the github-actions group with 3 updates ([#5775](https://github.com/browserless/browserless/issues/5775)) ([8617d2b](https://github.com/browserless/browserless/commit/8617d2ba2a8c00ee0ffcaa04d90fbdf2da596de3))
* bump the minor-and-patch group with 6 updates ([#5774](https://github.com/browserless/browserless/issues/5774)) ([dc3e801](https://github.com/browserless/browserless/commit/dc3e8016ac16b133a1593268a542aee610220b97))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.3.0`
- playwright-core: `1.66.1`, `1.65.2`, `1.64.1`, `1.63.0`, and `1.62.1`.
- Chromium: `161.0.8219.4`
- Chrome: `159.0.8154.112` (amd64 only)
- Firefox: `162.0.1`
- Webkit: `27.2`
- Edge: `159.0.4402.72` (amd64 only)

<!-- browser-versions:end -->

## [2.66.1](https://github.com/browserless/browserless/compare/v2.66.0...v2.66.1) (2026-12-18)


### Bug Fixes

* aggregate metric durations in linear time ([#5761](https://github.com/browserless/browserless/issues/5761)) ([963f8b9](https://github.com/browserless/browserless/commit/963f8b9eaa17761d6d41a0b5949eb0a6f7736438))
* clear a stale SingletonLock before launching Chrome ([#5689](https://github.com/browserless/browserless/issues/5689)) ([a9137b5](https://github.com/browserless/browserless/commit/a9137b5186c52a82de27015ba4a288abf1e5cee8))
* confine static file resolution to public roots ([#5765](https://github.com/browserless/browserless/issues/5765)) ([24ff2e8](https://github.com/browserless/browserless/commit/24ff2e86ab7fbb29b0471ea30ee9193ca9ebb67f))
* fall back to the Authorization header when ?token= is empty ([#5740](https://github.com/browserless/browserless/issues/5740)) ([fa7f904](https://github.com/browserless/browserless/commit/fa7f904f8e290cfb60fd587df01e738cbbc34155))
* harden request matching, encrypted writes and protected launches ([#5767](https://github.com/browserless/browserless/issues/5767)) ([689ee34](https://github.com/browserless/browserless/commit/689ee34438ee01dd591b57775d46a1fb6a9d17a6))
* isolate debugger installer staging ([#5766](https://github.com/browserless/browserless/issues/5766)) ([d31dc03](https://github.com/browserless/browserless/commit/d31dc036d2058cdbfd9027cd9410c0eb9394f393))
* require a signed page URL to create pages without a token ([#5768](https://github.com/browserless/browserless/issues/5768)) ([db695d4](https://github.com/browserless/browserless/commit/db695d46fa6a502fba875f6819db0871ea0cdae2))


### Build System & Runtime

* bump lint-staged from 17.6.3 to 17.7.0 in the minor-and-patch group ([#5754](https://github.com/browserless/browserless/issues/5754)) ([0dfe31b](https://github.com/browserless/browserless/commit/0dfe31b9ee0981965c88fb6cbc39bc9011c7bbfb))
* bump Node to v26.15.1 ([#5772](https://github.com/browserless/browserless/issues/5772)) ([ea6a189](https://github.com/browserless/browserless/commit/ea6a189fd16cdd236c5a20816e3314b1ff144b65))
* bump systeminformation from 5.33.34 to 6.0.0 ([#5764](https://github.com/browserless/browserless/issues/5764)) ([f422a04](https://github.com/browserless/browserless/commit/f422a04febd6677f5fe0236df09972eb1a2cc2b2))
* bump the github-actions group with 2 updates ([#5760](https://github.com/browserless/browserless/issues/5760)) ([122ff38](https://github.com/browserless/browserless/commit/122ff38e152599685695aa1e82f15636c3100961))
* bump the minor-and-patch group with 2 updates ([#5769](https://github.com/browserless/browserless/issues/5769)) ([3fe75f5](https://github.com/browserless/browserless/commit/3fe75f5a969e8905f1ac18f9fda7e07472017ac0))
* bump the minor-and-patch group with 3 updates ([#5758](https://github.com/browserless/browserless/issues/5758)) ([7139917](https://github.com/browserless/browserless/commit/7139917b737db3f5cda80c3b4c144122becac5b5))
* bump the minor-and-patch group with 3 updates ([#5763](https://github.com/browserless/browserless/issues/5763)) ([03003e0](https://github.com/browserless/browserless/commit/03003e0bf9dc304c0a1c2e169e56e5210a77163f))
* bump the minor-and-patch group with 3 updates ([#5771](https://github.com/browserless/browserless/issues/5771)) ([3d6484d](https://github.com/browserless/browserless/commit/3d6484ddb5eeb830a1349b18ba266706a5ba8ab4))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.1.0`
- playwright-core: `1.66.0`, `1.65.2`, `1.64.1`, `1.63.0`, and `1.62.1`.
- Chromium: `160.0.8195.19`
- Chrome: `159.0.8154.112` (amd64 only)
- Firefox: `162.0`
- Webkit: `27.2`
- Edge: `159.0.4402.70` (amd64 only)

<!-- browser-versions:end -->

## [2.66.0](https://github.com/browserless/browserless/compare/v2.65.2...v2.66.0) (2026-12-09)


### Features

* let the browser manager choose the function page's connect credential ([#5739](https://github.com/browserless/browserless/issues/5739)) ([dd3b319](https://github.com/browserless/browserless/commit/dd3b319ee29cdbe997f22f29f3366171cb53818c))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.0.0`
- playwright-core: `1.65.2`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `159.0.8154.58` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.61` (amd64 only)

<!-- browser-versions:end -->

## [2.65.2](https://github.com/browserless/browserless/compare/v2.65.1...v2.65.2) (2026-12-09)


### Build System & Runtime

* bump Node to v26.15.0 and align CI npm ([#5750](https://github.com/browserless/browserless/issues/5750)) ([0a0a03c](https://github.com/browserless/browserless/commit/0a0a03cdcfba54a9214ae57a23cd6fed925cdb0c))
* bump systeminformation from 5.33.31 to 5.33.32 in the minor-and-patch group ([#5748](https://github.com/browserless/browserless/issues/5748)) ([ecab9de](https://github.com/browserless/browserless/commit/ecab9de6e3973c97817f0f033dfabe8b6340c162))
* pin browser base image digests ([#5732](https://github.com/browserless/browserless/issues/5732)) ([5d3607c](https://github.com/browserless/browserless/commit/5d3607c2cbddc7745746842346e7385108dfc3d1))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.0.0`
- playwright-core: `1.65.2`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `159.0.8154.58` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.61` (amd64 only)

<!-- browser-versions:end -->

## [2.65.1](https://github.com/browserless/browserless/compare/v2.65.0...v2.65.1) (2026-12-07)


### Bug Fixes

* import routes one at a time when building the OpenAPI docs ([#5734](https://github.com/browserless/browserless/issues/5734)) ([edb1953](https://github.com/browserless/browserless/commit/edb19531e22a0298b377e403e2ae2c696265d441))


### Build System & Runtime

* bump actions/setup-node from 7.1.0 to 7.2.0 in the github-actions group ([#5745](https://github.com/browserless/browserless/issues/5745)) ([314744b](https://github.com/browserless/browserless/commit/314744b34ce8676460572cb46ccf303ef1a100ec))
* bump puppeteer-core from 25.19.0 to 26.0.0 ([#5744](https://github.com/browserless/browserless/issues/5744)) ([24bd9ab](https://github.com/browserless/browserless/commit/24bd9ab7625a95da43f27e66daaa177b32d2bb1a))
* bump systeminformation from 5.33.28 to 5.33.30 in the minor-and-patch group ([#5735](https://github.com/browserless/browserless/issues/5735)) ([d78fca0](https://github.com/browserless/browserless/commit/d78fca0a9f9f1bcdee020e01ad957709077b5793))
* bump the minor-and-patch group with 2 updates ([#5737](https://github.com/browserless/browserless/issues/5737)) ([94827f2](https://github.com/browserless/browserless/commit/94827f246f93f8315a73a0c5f9dcd7b81839057d))
* bump ubuntu from `2431ef4` to `a8417de` in /docker/base ([#5738](https://github.com/browserless/browserless/issues/5738)) ([18aae96](https://github.com/browserless/browserless/commit/18aae9632a96e8a1c1da7c3eb4cbb0454e4af746))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `26.0.0`
- playwright-core: `1.65.2`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.107` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.61` (amd64 only)

<!-- browser-versions:end -->

## [2.65.0](https://github.com/browserless/browserless/compare/v2.64.4...v2.65.0) (2026-12-02)


### Features

* **bql:** add a response body policy hook ([#5717](https://github.com/browserless/browserless/issues/5717)) ([6f7ee1b](https://github.com/browserless/browserless/commit/6f7ee1bb17096d2c181ff5d166c2c5892c9eb495))
* expose BrowserQL Fetch transport binding hook ([#5714](https://github.com/browserless/browserless/issues/5714)) ([1fa83ff](https://github.com/browserless/browserless/commit/1fa83ffccc3a76d7c945a30792688c949b219555))
* make Chrome sandboxing configurable ([#5711](https://github.com/browserless/browserless/issues/5711)) ([d0e82df](https://github.com/browserless/browserless/commit/d0e82df6e43557b94da62f4f5739c17b080f02d4))
* support opt-in subscription frame budgets ([#5712](https://github.com/browserless/browserless/issues/5712)) ([a43b95c](https://github.com/browserless/browserless/commit/a43b95c7f45167c0831085fc7a66ff26bbb00c84))


### Bug Fixes

* **bql:** run root fragments in legacy mutation mode ([#5726](https://github.com/browserless/browserless/issues/5726)) ([28ea528](https://github.com/browserless/browserless/commit/28ea528935a6ea4e86a19a0c2798c925cd69c83a))
* honor disabled JavaScript in rendering and subclass policy ([#5713](https://github.com/browserless/browserless/issues/5713)) ([2a5d26b](https://github.com/browserless/browserless/commit/2a5d26b97072d7fb733c19db30006d7ca98f099d))
* read the Authorization scheme case-insensitively ([#5723](https://github.com/browserless/browserless/issues/5723)) ([48c5f52](https://github.com/browserless/browserless/commit/48c5f528221049b6696abe61673be8847b26f826))


### Build System & Runtime

* bump cross-spawn from 7.0.6 to 7.1.2 ([#5729](https://github.com/browserless/browserless/issues/5729)) ([40ae7f6](https://github.com/browserless/browserless/commit/40ae7f63f9c26debffc86eb09c511557c7c873bb))
* bump lint-staged from 17.6.1 to 17.6.2 in the minor-and-patch group ([#5720](https://github.com/browserless/browserless/issues/5720)) ([92b6e31](https://github.com/browserless/browserless/commit/92b6e315174162d84b344f070b029818dc07019c))
* bump Node to v26.14.0 ([#5728](https://github.com/browserless/browserless/issues/5728)) ([1978e91](https://github.com/browserless/browserless/commit/1978e911a72bc1fb1da132c33fdb1da019b0b167))
* bump the github-actions group with 2 updates ([#5725](https://github.com/browserless/browserless/issues/5725)) ([064d7f5](https://github.com/browserless/browserless/commit/064d7f5191f0859b545dac92ba19c1ced804cb2b))
* bump the minor-and-patch group with 2 updates ([#5727](https://github.com/browserless/browserless/issues/5727)) ([21321e3](https://github.com/browserless/browserless/commit/21321e3e8a0c57fb81f22be3e27065869fe4a2bd))
* bump the minor-and-patch group with 2 updates ([#5730](https://github.com/browserless/browserless/issues/5730)) ([2cee632](https://github.com/browserless/browserless/commit/2cee632be44153779cc4198a428cfa4824470ff1))
* bump the minor-and-patch group with 3 updates ([#5724](https://github.com/browserless/browserless/issues/5724)) ([9f7656a](https://github.com/browserless/browserless/commit/9f7656a8e3ce8ef3936ed29d5ccb68d5476a0c39))
* bump the minor-and-patch group with 5 updates ([#5722](https://github.com/browserless/browserless/issues/5722)) ([fdbeaf6](https://github.com/browserless/browserless/commit/fdbeaf65d76c6b1cab300800c1f02952f2876fd2))
* bump ubuntu from `d66b366` to `2431ef4` in /docker/base ([#5731](https://github.com/browserless/browserless/issues/5731)) ([5dc4286](https://github.com/browserless/browserless/commit/5dc4286aa8dbae36f98760987228bccd7b2e0850))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.19.0`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.107` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.45` (amd64 only)

<!-- browser-versions:end -->

## [2.64.4](https://github.com/browserless/browserless/compare/v2.64.3...v2.64.4) (2026-11-25)


### Bug Fixes

* restore JavaScript regex compatibility for BrowserQL network filters ([#5718](https://github.com/browserless/browserless/issues/5718)) ([5a12f6d](https://github.com/browserless/browserless/commit/5a12f6d973730ea8f420392aa93b73e26604d33d))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.18.1`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.88` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.33` (amd64 only)

<!-- browser-versions:end -->

## [2.64.3](https://github.com/browserless/browserless/compare/v2.64.2...v2.64.3) (2026-11-23)


### Bug Fixes

* support leading and trailing URL globstars ([#5710](https://github.com/browserless/browserless/issues/5710)) ([a7a1844](https://github.com/browserless/browserless/commit/a7a18448e7c62c7c0165b44f8eb9105c4cbf5c39))


### Build System & Runtime

* bump actions/create-github-app-token from 3.3.0 to 3.4.0 in the github-actions group ([#5707](https://github.com/browserless/browserless/issues/5707)) ([fd9ba21](https://github.com/browserless/browserless/commit/fd9ba21716bf71d9782e01244f1a66e20115e622))
* bump base image npm to 11.21.3 ([#5709](https://github.com/browserless/browserless/issues/5709)) ([2cf852a](https://github.com/browserless/browserless/commit/2cf852a5a0a7bd8b4f07267dbc14c82d23005261))
* bump puppeteer-core from 25.17.0 to 25.18.1 in the minor-and-patch group ([#5706](https://github.com/browserless/browserless/issues/5706)) ([10ed26b](https://github.com/browserless/browserless/commit/10ed26b797211ba9f3b68e6fe3f735cffca961bb))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.18.1`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.36` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.33` (amd64 only)

<!-- browser-versions:end -->

## [2.64.2](https://github.com/browserless/browserless/compare/v2.64.1...v2.64.2) (2026-11-20)


### Bug Fixes

* honor cancellation of queued BrowserQL subscriptions ([#5704](https://github.com/browserless/browserless/issues/5704)) ([d361a45](https://github.com/browserless/browserless/commit/d361a451458755af767e4475db3610961245b370))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.17.0`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.36` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.33` (amd64 only)

<!-- browser-versions:end -->

## [2.64.1](https://github.com/browserless/browserless/compare/v2.64.0...v2.64.1) (2026-11-20)


### Bug Fixes

* preserve nested BrowserQL ordering and stream large responses ([#5700](https://github.com/browserless/browserless/issues/5700)) ([2cacdcf](https://github.com/browserless/browserless/commit/2cacdcfb497a22acf15878e1ca90ff1f6b781353))


### Build System & Runtime

* bump the minor-and-patch group with 4 updates ([#5701](https://github.com/browserless/browserless/issues/5701)) ([b0368fe](https://github.com/browserless/browserless/commit/b0368fedffe2b50dbbd86eed221a273edfb3d399))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.17.0`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.36` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `158.0.4370.33` (amd64 only)

<!-- browser-versions:end -->

## [2.64.0](https://github.com/browserless/browserless/compare/v2.63.2...v2.64.0) (2026-11-19)


### Features

* add extensible BrowserQL HTTP and WebSocket APIs ([#5622](https://github.com/browserless/browserless/issues/5622)) ([5a0c7aa](https://github.com/browserless/browserless/commit/5a0c7aa789be4eff3b32b050d2e2258fca53de2b))
* support arm64 chrome ([#5677](https://github.com/browserless/browserless/issues/5677)) ([a4efa55](https://github.com/browserless/browserless/commit/a4efa554f5aeff40eeb84c41fe5c0333b0dbac8a))


### Bug Fixes

* close request-owned browsers after HTTP timeouts ([#5698](https://github.com/browserless/browserless/issues/5698)) ([aa7044f](https://github.com/browserless/browserless/commit/aa7044f7e9dc19b8bfba4e582096ab23352a8bfc))


### Build System & Runtime

* bump the minor-and-patch group with 2 updates ([#5699](https://github.com/browserless/browserless/issues/5699)) ([1ee7c6a](https://github.com/browserless/browserless/commit/1ee7c6aa57a98fdf98db47361529db73497483b5))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.17.0`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `158.0.8127.36` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `157.0.4341.60` (amd64 only)

<!-- browser-versions:end -->

## [2.63.2](https://github.com/browserless/browserless/compare/v2.63.1...v2.63.2) (2026-11-17)


### Bug Fixes

* **ci:** preserve publish triggers after Dependabot merges ([#5687](https://github.com/browserless/browserless/issues/5687)) ([5ee5a9e](https://github.com/browserless/browserless/commit/5ee5a9e589ae52a5cd52676cf37a4791a56d30af))
* honor disabled JavaScript in PDF requests ([#5688](https://github.com/browserless/browserless/issues/5688)) ([83acacf](https://github.com/browserless/browserless/commit/83acacfc2761edba242b2dc388599f9c3a611c42))
* prevent Xvfb resets between browser sessions ([#5694](https://github.com/browserless/browserless/issues/5694)) ([be4628c](https://github.com/browserless/browserless/commit/be4628c6488ca111d5fdd2e063af6080456597fc))
* stop /download from hanging when the browser cancels a download ([#5690](https://github.com/browserless/browserless/issues/5690)) ([30d59c9](https://github.com/browserless/browserless/commit/30d59c9679af6bdc79ecb503ab6a69e5d5eecc4f))


### Build System & Runtime

* bump ubuntu from `065aa86` to `d66b366` in /docker/base ([#5692](https://github.com/browserless/browserless/issues/5692)) ([d1ddba0](https://github.com/browserless/browserless/commit/d1ddba02232304fcc3b2b13a0e087168d2da0244))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.17.0`
- playwright-core: `1.65.1`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `159.0.8154.6`
- Chrome: `157.0.8103.78` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `157.0.4341.60` (amd64 only)

<!-- browser-versions:end -->

## [2.63.1](https://github.com/browserless/browserless/compare/v2.63.0...v2.63.1) (2026-11-13)


### Build System & Runtime

* exempt ubuntu from Dependabot cooldown ([#5682](https://github.com/browserless/browserless/issues/5682)) ([f96a9ae](https://github.com/browserless/browserless/commit/f96a9aeb4b7c2405cf7afdbe5440a9e571e8d371))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.17.0`
- playwright-core: `1.65.0`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `158.0.8127.18`
- Chrome: `157.0.8103.78` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `157.0.4341.46` (amd64 only)

<!-- browser-versions:end -->

## [2.63.0](https://github.com/browserless/browserless/compare/v2.62.0...v2.63.0) (2026-11-12)


### Features

* add TOKEN_HEADER and keep ?token= across debugger redirects ([#5674](https://github.com/browserless/browserless/issues/5674)) ([37f1b0a](https://github.com/browserless/browserless/commit/37f1b0ac6b98683934c70cb1b09d6f91d294977a))
* make strict route auth policies opt-in ([#5676](https://github.com/browserless/browserless/issues/5676)) ([3ce2dc2](https://github.com/browserless/browserless/commit/3ce2dc2e46b4e55ea27d0092df85c1252b405bc9))


### Bug Fixes

* enforce route authentication policies ([#5670](https://github.com/browserless/browserless/issues/5670)) ([c6cd2d9](https://github.com/browserless/browserless/commit/c6cd2d9fda6ff843a9211d8c38ea6d006e839685))
* expose per-session CPU and memory in /sessions ([#5615](https://github.com/browserless/browserless/issues/5615)) ([#5616](https://github.com/browserless/browserless/issues/5616)) ([9695440](https://github.com/browserless/browserless/commit/96954409de4f60f9abf394d39d31a25bfeebb55c))


### Build System & Runtime

* bump Node to v26.13.1 ([#5675](https://github.com/browserless/browserless/issues/5675)) ([77e5068](https://github.com/browserless/browserless/commit/77e50680bd2592da5729ad4a905cb50c82cf6e22))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.65.0`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `158.0.8127.18`
- Chrome: `157.0.8103.50` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `157.0.4341.46` (amd64 only)

<!-- browser-versions:end -->

## [2.62.0](https://github.com/browserless/browserless/compare/v2.61.0...v2.62.0) (2026-11-10)


### Features

* let routes declare whether they target an existing browser ([#5671](https://github.com/browserless/browserless/issues/5671)) ([2cc98ef](https://github.com/browserless/browserless/commit/2cc98ef47795ceef65533e5d81a6cc51cdc6ad2a))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.65.0`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `158.0.8127.18`
- Chrome: `157.0.8103.38` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `157.0.4341.42` (amd64 only)

<!-- browser-versions:end -->

## [2.61.0](https://github.com/browserless/browserless/compare/v2.60.0...v2.61.0) (2026-11-09)


### Features

* add worker admission and ordered shutdown ([#5667](https://github.com/browserless/browserless/issues/5667)) ([873ed5d](https://github.com/browserless/browserless/commit/873ed5d0a4c046d50ae4584f5457860ada83e829))


### Build System & Runtime

* verify pinned nvm installer before execution ([#5662](https://github.com/browserless/browserless/issues/5662)) ([1364289](https://github.com/browserless/browserless/commit/13642891ca2da5841154f76777e01d669486249e))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.65.0`, `1.64.1`, `1.63.0`, `1.62.1`, and `1.61.1`.
- Chromium: `158.0.8127.18`
- Chrome: `157.0.8103.38` (amd64 only)
- Firefox: `159.0`
- Webkit: `27.2`
- Edge: `157.0.4341.42` (amd64 only)

<!-- browser-versions:end -->

## [2.60.0](https://github.com/browserless/browserless/compare/v2.59.0...v2.60.0) (2026-11-06)


### Features

* support Playwright 1.65 and npm 11.21.2 ([#5664](https://github.com/browserless/browserless/issues/5664)) ([2621416](https://github.com/browserless/browserless/commit/2621416f53200ae01619d4d4d0e78148ceefa68a))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `157.0.8103.38` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `156.0.4314.58` (amd64 only)

<!-- browser-versions:end -->

## [2.59.0](https://github.com/browserless/browserless/compare/v2.58.3...v2.59.0) (2026-11-04)


### Features

* pass connection requests to context admission policies ([#5657](https://github.com/browserless/browserless/issues/5657)) ([087373b](https://github.com/browserless/browserless/commit/087373b5cbfd42e60b77d4fb839ac008ec25bc5c))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `156.0.8078.79` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `156.0.4314.58` (amd64 only)

<!-- browser-versions:end -->

## [2.58.3](https://github.com/browserless/browserless/compare/v2.58.2...v2.58.3) (2026-11-03)


### Bug Fixes

* reset stale debugger localStorage settings when a valid token is provided ([#5585](https://github.com/browserless/browserless/issues/5585)) ([a517801](https://github.com/browserless/browserless/commit/a517801414fd30f2573ea9cbdc730696ab4f2f7a))


### Build System & Runtime

* bump Node to 26.13.0 ([#5653](https://github.com/browserless/browserless/issues/5653)) ([d554620](https://github.com/browserless/browserless/commit/d5546206a0a25393eb16df1c1317ff0e8b08c2c9))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `156.0.8078.79` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `156.0.4314.58` (amd64 only)

<!-- browser-versions:end -->

## [2.58.2](https://github.com/browserless/browserless/compare/v2.58.1...v2.58.2) (2026-11-02)


### Performance Improvements

* reuse inspected Playwright frames for immediate forwarding ([#5649](https://github.com/browserless/browserless/issues/5649)) ([d2b0d97](https://github.com/browserless/browserless/commit/d2b0d97a5a72683d7bb1e3c6ed67deb0974757d2))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `156.0.8078.79` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `156.0.4314.56` (amd64 only)

<!-- browser-versions:end -->

## [2.58.1](https://github.com/browserless/browserless/compare/v2.58.0...v2.58.1) (2026-10-30)


### Bug Fixes

* preserve profiles during browser shutdown ([#5647](https://github.com/browserless/browserless/issues/5647)) ([2e47066](https://github.com/browserless/browserless/commit/2e470666a9ba17255e103d68e0e949df85d13d4e))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `156.0.8078.73` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `156.0.4314.50` (amd64 only)

<!-- browser-versions:end -->

## [2.58.0](https://github.com/browserless/browserless/compare/v2.57.3...v2.58.0) (2026-10-29)


### Features

* support opt-in browser context admission policies ([#5635](https://github.com/browserless/browserless/issues/5635)) ([25540a6](https://github.com/browserless/browserless/commit/25540a601e414124f61649ad77fcebaf31cb425f))


### Bug Fixes

* default headless Chromium screens to desktop dimensions ([#5638](https://github.com/browserless/browserless/issues/5638)) ([41bc3ff](https://github.com/browserless/browserless/commit/41bc3fff75918a2dddd4a2ce43705d1cbddc81f9))


### Build System & Runtime

* bump Node to 24.22.2 and refresh Ubuntu images ([#5645](https://github.com/browserless/browserless/issues/5645)) ([a5393a9](https://github.com/browserless/browserless/commit/a5393a9ab776d1ff294a627444f2c25810b88e50))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.16.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `156.0.8078.73` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `156.0.4314.50` (amd64 only)

<!-- browser-versions:end -->

## [2.57.3](https://github.com/browserless/browserless/compare/v2.57.2...v2.57.3) (2026-10-22)


### Bug Fixes

* install FFmpeg for supported Playwright versions ([#5632](https://github.com/browserless/browserless/issues/5632)) ([0f345c7](https://github.com/browserless/browserless/commit/0f345c7e376b79df5e01dc234b9e052723659721))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.14.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `156.0.8078.47` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `155.0.4283.62` (amd64 only)

<!-- browser-versions:end -->

## [2.57.2](https://github.com/browserless/browserless/compare/v2.57.1...v2.57.2) (2026-10-21)


### Bug Fixes

* make CDP browser shutdown reentrant ([#5626](https://github.com/browserless/browserless/issues/5626)) ([19841b6](https://github.com/browserless/browserless/commit/19841b689c6a2bc06f96239cbcf2ca4417a901a4))
* preserve launch arguments alongside legacy switches ([#5630](https://github.com/browserless/browserless/issues/5630)) ([eff44d1](https://github.com/browserless/browserless/commit/eff44d16394d5d9abf8b4b014556d3423c61a638))


### Build System & Runtime

* bump Node to 24.22.1 ([#5631](https://github.com/browserless/browserless/issues/5631)) ([d2e948c](https://github.com/browserless/browserless/commit/d2e948ca541a72d503d04a1e152c6b69d62a4e26))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.14.0`
- playwright-core: `1.64.1`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `155.0.8059.84` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `155.0.4283.62` (amd64 only)

<!-- browser-versions:end -->

## [2.57.1](https://github.com/browserless/browserless/compare/v2.57.0...v2.57.1) (2026-10-16)


### Bug Fixes

* make adblock release discovery resilient and update dependencies ([#5611](https://github.com/browserless/browserless/issues/5611)) ([cddddc5](https://github.com/browserless/browserless/commit/cddddc5780f6d3a939f37f9c06b5a7a33dceac6e))
* upgrade browser libraries with Playwright 1.64 compatibility ([#5620](https://github.com/browserless/browserless/issues/5620)) ([1e142fa](https://github.com/browserless/browserless/commit/1e142fa8adcee1d0db3ab9c0214c36ac86137c96))
* **websocket:** send RFC 6455 close frame on mid-session timeout ([#5594](https://github.com/browserless/browserless/issues/5594)) ([f7edf0f](https://github.com/browserless/browserless/commit/f7edf0f526e5fefa2db8abca22f47b32ac165c89))


### Build System & Runtime

* bump Node to 24.22.0 and npm to 11.21.1 ([#5624](https://github.com/browserless/browserless/issues/5624)) ([692f2d7](https://github.com/browserless/browserless/commit/692f2d778f322ecd095dbb6bc17da919544fc145))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.13.0`
- playwright-core: `1.64.0`, `1.63.0`, `1.62.1`, `1.61.1`, and `1.60.0`.
- Chromium: `156.0.8078.4`
- Chrome: `155.0.8059.39` (amd64 only)
- Firefox: `157.0`
- Webkit: `27.2`
- Edge: `155.0.4283.45` (amd64 only)

<!-- browser-versions:end -->

## [2.57.0](https://github.com/browserless/browserless/compare/v2.56.7...v2.57.0) (2026-09-30)


### Features

* add STRICT_TOKEN_USE to enforce TOKEN on every route ([#5595](https://github.com/browserless/browserless/issues/5595)) ([ed1819c](https://github.com/browserless/browserless/commit/ed1819ca5e594918db0fc92341e54a5d022c624e))


### Build System & Runtime

* move browser images to Ubuntu 26.04 ([#5601](https://github.com/browserless/browserless/issues/5601)) ([5621f3c](https://github.com/browserless/browserless/commit/5621f3cabedf8ab5919c348e9f53bec519c9d739))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.12.0`
- playwright-core: `1.63.0`, `1.62.1`, `1.61.1`, `1.60.0`, and `1.59.1`.
- Chromium: `153.0.8010.12`
- Chrome: `154.0.8037.57` (amd64 only)
- Firefox: `155.0`
- Webkit: `26.6`
- Edge: `154.0.4258.37` (amd64 only)

<!-- browser-versions:end -->

## [2.56.7](https://github.com/browserless/browserless/compare/v2.56.6...v2.56.7) (2026-09-10)


### Build System & Runtime

* bump Node to 24.21.0 and NVM to 0.40.7 ([#5581](https://github.com/browserless/browserless/issues/5581)) ([7b83722](https://github.com/browserless/browserless/commit/7b83722906fb4ad77252c216f848ecb19e52f271))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.10.0`
- playwright-core: `1.63.0`, `1.62.1`, `1.61.1`, `1.60.0`, and `1.59.1`.
- Chromium: `153.0.8010.12`
- Chrome: `153.0.8010.36` (amd64 only)
- Firefox: `155.0`
- Webkit: `26.6`
- Edge: `152.0.4191.66` (amd64 only)

<!-- browser-versions:end -->

## [2.56.6](https://github.com/browserless/browserless/compare/v2.56.5...v2.56.6) (2026-09-09)


### Bug Fixes

* allow numeric DNS names through IPv4 URL guards ([#5579](https://github.com/browserless/browserless/issues/5579)) ([499dba1](https://github.com/browserless/browserless/commit/499dba1b1a6846a33f6df7589d304aab44093aad))
* block IPv4 prefixes without a trailing dot ([#5577](https://github.com/browserless/browserless/issues/5577)) ([e81e99c](https://github.com/browserless/browserless/commit/e81e99c451abfe5e234cb41b4ed3848509cf7754))
* update Playwright to 1.63 with versioned compatibility ([#5573](https://github.com/browserless/browserless/issues/5573)) ([5c80510](https://github.com/browserless/browserless/commit/5c8051094a5687035f151b5f747e26a11d4f8844))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.10.0`
- playwright-core: `1.63.0`, `1.62.1`, `1.61.1`, `1.60.0`, and `1.59.1`.
- Chromium: `153.0.8010.12`
- Chrome: `153.0.8010.36` (amd64 only)
- Firefox: `155.0`
- Webkit: `26.6`
- Edge: `152.0.4191.66` (amd64 only)

<!-- browser-versions:end -->

## [2.56.5](https://github.com/browserless/browserless/compare/v2.56.4...v2.56.5) (2026-09-09)


### Bug Fixes

* block URLs with Network.setBlockedURLs, not Fetch (PLT-1596) ([#5574](https://github.com/browserless/browserless/issues/5574)) ([c1f3509](https://github.com/browserless/browserless/commit/c1f3509ad195135975dbb5312761d6b39547b4f7))

## [2.56.4](https://github.com/browserless/browserless/compare/v2.56.3...v2.56.4) (2026-09-07)


### Bug Fixes

* correct the built-in docs favicon URL ([#5570](https://github.com/browserless/browserless/issues/5570)) ([81941bf](https://github.com/browserless/browserless/commit/81941bf885d4cc8df2215efdd48f3fe4238be4fd))
* serve the images the API docs page references ([#5568](https://github.com/browserless/browserless/issues/5568)) ([ba7b504](https://github.com/browserless/browserless/commit/ba7b5046666e997b6f05e241e8c19f7a06a3e820))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.9.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `152.0.7977.82` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `152.0.4191.62` (amd64 only)

<!-- browser-versions:end -->

## [2.56.3](https://github.com/browserless/browserless/compare/v2.56.2...v2.56.3) (2026-09-04)


### Bug Fixes

* block URLs the guard rejects instead of killing the session ([#5562](https://github.com/browserless/browserless/issues/5562)) ([a4a2c19](https://github.com/browserless/browserless/commit/a4a2c1937edb2814060c02e6407ca64af66c76d6))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.9.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `152.0.7977.75` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `152.0.4191.53` (amd64 only)

<!-- browser-versions:end -->

## [2.56.2](https://github.com/browserless/browserless/compare/v2.56.1...v2.56.2) (2026-09-02)


### Bug Fixes

* match */* routes against any Accept header ([#5558](https://github.com/browserless/browserless/issues/5558)) ([f1f4e05](https://github.com/browserless/browserless/commit/f1f4e05c61d201126c41672e2e753818bdc1d489))
* remediate CodeQL alerts ([#5557](https://github.com/browserless/browserless/issues/5557)) ([3c0a6a3](https://github.com/browserless/browserless/commit/3c0a6a3b2476bc93f2fedcdb7f5d9ab3fa805339))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.9.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `152.0.7977.75` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `152.0.4191.53` (amd64 only)

<!-- browser-versions:end -->

## [2.56.1](https://github.com/browserless/browserless/compare/v2.56.0...v2.56.1) (2026-09-01)


### Bug Fixes

* **AUTO-288:** preserve raw profile paths during token shimming ([#5547](https://github.com/browserless/browserless/issues/5547)) ([2222d9f](https://github.com/browserless/browserless/commit/2222d9f5c3e758f782dc066e5505ddad198ec2ee))
* close function pages when user code fails ([#5554](https://github.com/browserless/browserless/issues/5554)) ([a36bb85](https://github.com/browserless/browserless/commit/a36bb850956af8eb217764a729266e9df2ab398f))


### Build System & Runtime

* bump Node to 24.20.0 and npm to 11.19.1 ([#5553](https://github.com/browserless/browserless/issues/5553)) ([f1e5077](https://github.com/browserless/browserless/commit/f1e507766ed04e81c61d1d4f1621ef9f22bfc318))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.8.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `152.0.7977.64` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `152.0.4191.53` (amd64 only)

<!-- browser-versions:end -->

## [2.56.0](https://github.com/browserless/browserless/compare/v2.55.4...v2.56.0) (2026-08-17)


### Features

* **PLT-1402:** accept blockAdsInclude in REST schemas ([#5541](https://github.com/browserless/browserless/issues/5541)) ([1f29e19](https://github.com/browserless/browserless/commit/1f29e1997b40a30bfdca4d12df17cfa33082a263))


### Bug Fixes

* **deps:** bump puppeteer-core to 25.7.0 ([#5545](https://github.com/browserless/browserless/issues/5545)) ([888bf45](https://github.com/browserless/browserless/commit/888bf452e0401af5a1dca8aefe5c61224550fc95))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.5.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `151.0.7922.137` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `151.0.4129.86` (amd64 only)

<!-- browser-versions:end -->

## [2.55.4](https://github.com/browserless/browserless/compare/v2.55.3...v2.55.4) (2026-08-12)


### Bug Fixes

* **fonts:** use metric-compatible clones so PDFs render correctly ([#5537](https://github.com/browserless/browserless/issues/5537)) ([7ff5582](https://github.com/browserless/browserless/commit/7ff5582e942c10368564ba4e2c72479748c16d91))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.4.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `151.0.7922.71` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `151.0.4129.59` (amd64 only)

<!-- browser-versions:end -->

## [2.55.3](https://github.com/browserless/browserless/compare/v2.55.2...v2.55.3) (2026-08-04)


### Bug Fixes

* contain browser scratch in a per-session TMPDIR ([#5525](https://github.com/browserless/browserless/issues/5525)) ([b4e8210](https://github.com/browserless/browserless/commit/b4e821071710cbe8040d69eb617ec4ae6108173f))


### Build System & Runtime

* bump Node to 24.19.0 ([#5530](https://github.com/browserless/browserless/issues/5530)) ([e898a48](https://github.com/browserless/browserless/commit/e898a4850c19eeb549313a75b1f8c9f1b507755a))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.4.0`
- playwright-core: `1.62.1`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `151.0.7922.71` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `151.0.4129.59` (amd64 only)

<!-- browser-versions:end -->

## [2.55.2](https://github.com/browserless/browserless/compare/v2.55.1...v2.55.2) (2026-07-30)


### Build System & Runtime

* bump Node to 24.18.1 and npm to 11.19.0 ([f99151e](https://github.com/browserless/browserless/commit/f99151e18af36c1c40d6f7a5753935bd6a4effb5))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.3.0`
- playwright-core: `1.62.0`, `1.61.1`, `1.60.0`, `1.59.1`, and `1.58.2`.
- Chromium: `151.0.7922.34`
- Chrome: `151.0.7922.71` (amd64 only)
- Firefox: `153.0`
- Webkit: `26.5`
- Edge: `150.0.4078.105` (amd64 only)

<!-- browser-versions:end -->

## [2.55.1](https://github.com/browserless/browserless/compare/v2.55.0...v2.55.1) (2026-07-27)


### Bug Fixes

* record HTTP client disconnects as errors ([#5518](https://github.com/browserless/browserless/issues/5518)) ([ff32364](https://github.com/browserless/browserless/commit/ff32364c98b91ee6880b46477783c5e261f76323))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.3.0`
- playwright-core: `1.61.1`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `150.0.7871.114` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `150.0.4078.65` (amd64 only)

<!-- browser-versions:end -->

## [2.55.0](https://github.com/browserless/browserless/compare/v2.54.2...v2.55.0) (2026-07-14)


### Features

* support per-route error codes in Swagger build pipeline ([#5480](https://github.com/browserless/browserless/issues/5480)) ([5c12843](https://github.com/browserless/browserless/commit/5c12843535cec650aee7478a34341cca7b0193bc))
* **types:** make route handler arg types generic for SDK extension ([#5491](https://github.com/browserless/browserless/issues/5491)) ([674d221](https://github.com/browserless/browserless/commit/674d221fa7bf5e42d82713c9e05dbb7a87a1cb79))


### Bug Fixes

* replace unmaintained puppeteer-extra stealth chain with [@zorilla](https://github.com/zorilla) forks ([#5501](https://github.com/browserless/browserless/issues/5501)) ([3792f07](https://github.com/browserless/browserless/commit/3792f070bf8fe4ecc73acbeef6a4a767709768b2))
* retry page.content() on navigation teardown in content API (SCRAP-604) ([#5499](https://github.com/browserless/browserless/issues/5499)) ([d2388de](https://github.com/browserless/browserless/commit/d2388de968bc80be517eb16c012e300d405170b0))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.3.0`
- playwright-core: `1.61.1`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `150.0.7871.114` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `150.0.4078.65` (amd64 only)

<!-- browser-versions:end -->

## [2.54.2](https://github.com/browserless/browserless/compare/v2.54.1...v2.54.2) (2026-06-26)


### Bug Fixes

* log expected request/response conditions at debug, not warn ([#5474](https://github.com/browserless/browserless/issues/5474)) ([f2ab247](https://github.com/browserless/browserless/commit/f2ab247a3bf0e44eafe849656f56a1b96b652bbf))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.2.0`
- playwright-core: `1.61.1`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `149.0.7827.196` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `149.0.4022.80` (amd64 only)

<!-- browser-versions:end -->

## [2.54.1](https://github.com/browserless/browserless/compare/v2.54.0...v2.54.1) (2026-06-22)


### Bug Fixes

* **ci:** isolate per-image manifest merges so one image can't block latest ([#5462](https://github.com/browserless/browserless/issues/5462)) ([d976361](https://github.com/browserless/browserless/commit/d9763618a12cfc9608ca27c09244b1c4124a2458))


### Build System & Runtime

* bump Node to 24.17.0 and npm to 11.17.0 ([#5464](https://github.com/browserless/browserless/issues/5464)) ([05abdae](https://github.com/browserless/browserless/commit/05abdaebd2cbe5b4a43cadacd5358d00a8904c14))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.61.0`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `149.0.7827.155` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `149.0.4022.69` (amd64 only)

<!-- browser-versions:end -->

## [2.54.0](https://github.com/browserless/browserless/compare/v2.53.1...v2.54.0) (2026-06-18)


### Features

* expose browserless Chromium disabled-features as an overridable Config seam ([#5455](https://github.com/browserless/browserless/issues/5455)) ([5f7b536](https://github.com/browserless/browserless/commit/5f7b5363fe3034017147daadaf7db4ad7928b121))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.61.0`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `149.0.7827.155` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `149.0.4022.69` (amd64 only)

<!-- browser-versions:end -->

## [2.53.1](https://github.com/browserless/browserless/compare/v2.53.0...v2.53.1) (2026-06-18)


### Bug Fixes

* allow the server's own origin through the opt-in navigation guard ([#5453](https://github.com/browserless/browserless/issues/5453)) ([e541012](https://github.com/browserless/browserless/commit/e541012707cfbec5634cf5a8352a2406c72d4fde))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.61.0`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `149.0.7827.155` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `149.0.4022.69` (amd64 only)

<!-- browser-versions:end -->

## [2.53.0](https://github.com/browserless/browserless/compare/v2.52.2...v2.53.0) (2026-06-17)


### Features

* Add a new in-house docker pull aggregator ([#5444](https://github.com/browserless/browserless/issues/5444)) ([d3ec928](https://github.com/browserless/browserless/commit/d3ec928600d3d75a7bc26ca3cf182aaf2368fb50))
* opt-in private-network navigation guard with 403 for blocked navigations ([#5451](https://github.com/browserless/browserless/issues/5451)) ([678f221](https://github.com/browserless/browserless/commit/678f22193dda18474069e277f986ab944a9e4ee0))


### Bug Fixes

* merge --disable-features instead of clobbering Playwright's list ([#5450](https://github.com/browserless/browserless/issues/5450)) ([#5452](https://github.com/browserless/browserless/issues/5452)) ([b791f06](https://github.com/browserless/browserless/commit/b791f06e6c263ab888e9b06c4c90b5803d073168))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.61.0`, `1.60.0`, `1.59.1`, `1.58.2`, and `1.57.0`.
- Chromium: `149.0.7827.55`
- Chrome: `149.0.7827.155` (amd64 only)
- Firefox: `151.0`
- Webkit: `26.5`
- Edge: `149.0.4022.69` (amd64 only)

<!-- browser-versions:end -->

## [2.52.2](https://github.com/browserless/browserless/compare/v2.52.1...v2.52.2) (2026-06-15)


### Bug Fixes

* allow launch options outside the documented subset ([#5443](https://github.com/browserless/browserless/issues/5443)) ([46a5bdc](https://github.com/browserless/browserless/commit/46a5bdc0cfd4d05f1d020b13506e32bcae127471))
* **ci:** use squash strategy for dependabot auto-merge ([#5441](https://github.com/browserless/browserless/issues/5441)) ([c88bb0b](https://github.com/browserless/browserless/commit/c88bb0bba06771b798b4260c47b4a71951b58ff4))
* harden reliability, memory, and performance hot paths ([#5439](https://github.com/browserless/browserless/issues/5439)) ([d6f137f](https://github.com/browserless/browserless/commit/d6f137fc398cd69cc24a9a28a364dc97c5f9394e))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
- Chromium: `148.0.7778.96`
- Chrome: `149.0.7827.114` (amd64 only)
- Firefox: `150.0.2`
- Webkit: `26.4`
- Edge: `149.0.4022.69` (amd64 only)

<!-- browser-versions:end -->

## [2.52.1](https://github.com/browserless/browserless/compare/v2.52.0...v2.52.1) (2026-06-12)


### Bug Fixes

* move remaining per-request route logs to debug ([b89b94e](https://github.com/browserless/browserless/commit/b89b94e24a55ae8fe56389a009e010a1d2f0271a))
* redact credential-bearing fields from request-body debug logs ([b606f8a](https://github.com/browserless/browserless/commit/b606f8a912700bdfdfd51933ebb030bb2d774711))
* set job start time at execution start, not queue time ([#5436](https://github.com/browserless/browserless/issues/5436)) ([a121257](https://github.com/browserless/browserless/commit/a1212578dc513f6bb3d0bfbad83dc998d3c3941b))
* right-size log levels for per-request and page-relayed logs ([90711d6](https://github.com/browserless/browserless/commit/90711d6b89702191c276ac1fbdb3ad13a1cc61e3), [5d432f1](https://github.com/browserless/browserless/commit/5d432f1c6293d470b6c76216a62e3f13a5772516))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
- Chromium: `148.0.7778.96`
- Chrome: `149.0.7827.114` (amd64 only)
- Firefox: `150.0.2`
- Webkit: `26.4`
- Edge: `149.0.4022.62` (amd64 only)

<!-- browser-versions:end -->

## [2.52.0](https://github.com/browserless/browserless/compare/v2.51.2...v2.52.0) (2026-06-11)


### Features

* bypass limiter for /devtools/browser/* reconnect route ([#5431](https://github.com/browserless/browserless/issues/5431)) ([f209655](https://github.com/browserless/browserless/commit/f209655336532639522782537a1c8fb20fd60708))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
- Chromium: `148.0.7778.96`
- Chrome: `149.0.7827.53` (amd64 only)
- Firefox: `150.0.2`
- Webkit: `26.4`
- Edge: `149.0.4022.52` (amd64 only)

<!-- browser-versions:end -->

## [2.51.2](https://github.com/browserless/browserless/compare/v2.51.1...v2.51.2) (2026-06-08)


### Bug Fixes

* add repository field to package.json for npm provenance ([#5423](https://github.com/browserless/browserless/issues/5423)) ([be3af3a](https://github.com/browserless/browserless/commit/be3af3abc134333de7d2e56f21384b84ebfffd12))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
- Chromium: `148.0.7778.96`
- Chrome: `149.0.7827.53` (amd64 only)
- Firefox: `150.0.2`
- Webkit: `26.4`
- Edge: `149.0.4022.52` (amd64 only)

<!-- browser-versions:end -->

## [2.51.1](https://github.com/browserless/browserless/compare/v2.51.0...v2.51.1) (2026-06-08)


### Bug Fixes

* resolve npm publish/build warnings ([#5411](https://github.com/browserless/browserless/issues/5411)) ([ede6c25](https://github.com/browserless/browserless/commit/ede6c253cb72ca4ef16b50854b47cdfa99c37d84))

<!-- browser-versions:start -->

### Supported Libraries & Browsers

- puppeteer-core: `25.1.0`
- playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
- Chromium: `148.0.7778.96`
- Chrome: `149.0.7827.53` (amd64 only)
- Firefox: `150.0.2`
- Webkit: `26.4`
- Edge: `149.0.4022.52` (amd64 only)

<!-- browser-versions:end -->

## [v2.51.0](https://github.com/browserless/browserless/compare/v2.50.1...v2.51.0)
- Dependency updates.
- Feat: expose `route` on the `after()` AfterResponse hook.
- Feat: add a new `watch` command with live reload for development.
- Fix: block `file://` URLs in Playwright WebSocket routes.
- Fix: extract devtools and adblock with the system `unzip`.
- Fix: speed up `build:schemas` call.
- Supports the following libraries and browsers:
  - puppeteer-core: `25.1.0`
  - playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
  - Chromium: `148.0.7778.0`
  - Chrome: `149.0.7827.53` (amd64 only)
  - Firefox: `150.0.2`
  - Webkit: `26.4`
  - Edge: `148.0.3967.96` (amd64 only)

## [v2.50.1](https://github.com/browserless/browserless/compare/v2.50.0...v2.50.1)
- Dependency updates.
- Fix: make the ajv validator and schema generation safe for NodeNext consumers.
- Supports the following libraries and browsers:
  - puppeteer-core: `25.1.0`
  - playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
  - Chromium: `148.0.7778.0`
  - Chrome: `148.0.7778.215` (amd64 only)
  - Firefox: `150.0.2`
  - Webkit: `26.4`
  - Edge: `148.0.3967.83` (amd64 only)

## [v2.50.0](https://github.com/browserless/browserless/compare/v2.49.0...v2.50.0)
- Dependency updates.
- Updates NodeJS to `24.16.0`.
- Updates NPM to `11.16.0`.
- Updates puppeteer-core to `25.1.0`.
- Feat: add per-request `bypassLimits` predicate to Route.
- Feat: add `EXPOSE 3000` to base Dockerfile.
- Refactor: replace enjoi with ajv-backed schema validator.
- Fix: install `ttf-mscorefonts-installer` for Times New Roman and MS core fonts.
- Fix: fire `after()` hook for routes with `concurrency=false`.
- Fix: serve `/function` and `/download` page via local server address to avoid mixed-content block on HTTPS deployments.
- Supports the following libraries and browsers:
  - puppeteer-core: `25.1.0`
  - playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
  - Chromium: `148.0.7778.0`
  - Chrome: `148.0.7778.215` (amd64 only)
  - Firefox: `150.0.2`
  - Webkit: `26.4`
  - Edge: `148.0.3967.83` (amd64 only)

## [v2.49.0](https://github.com/browserless/browserless/compare/v2.48.3...v2.49.0)
- Dependency updates.
- Adds support for Playwright 1.60; drops Playwright 1.55.
- Updates NPM to `11.14.0`.
- Build: multi-stage Dockerfiles strip dev tooling from runtime images.
- Fix: route `/function` and `/download` internal WebSocket via local address.
- Fix: consolidate user-data-dir cleanup across session-end paths.
- Fix: adapt `setContent` for puppeteer-core 24.43.1.
- Fix: fall back to bundled `playwrightVersions` when the consumer's `package.json` lacks it.
- Fix: `start.sh` waits for node to exit so shutdown handlers complete.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.43.1`
  - playwright-core: `1.60.0`, `1.59.1`, `1.58.2`, `1.57.0`, and `1.56.1`.
  - Chromium: `148.0.7778.0`
  - Chrome: `148.0.7778.167` (amd64 only)
  - Firefox: `150.0.2`
  - Webkit: `26.4`
  - Edge: `148.0.3967.54` (amd64 only)

## [v2.48.3](https://github.com/browserless/browserless/compare/v2.48.2...v2.48.3)
- Dependency updates.
- Fix: smooth CPU overload detection with EMA and hysteresis to eliminate spurious 429s.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.42.0`
  - playwright-core: `1.59.1`, `1.58.2`, `1.57.0`, `1.56.1`, and `1.55.1`.
  - Chromium: `147.0.7727.0`
  - Chrome: `147.0.7727.116` (amd64 only)
  - Firefox: `148.0.2`
  - Webkit: `26.0`
  - Edge: `147.0.3912.86` (amd64 only)

## [v2.48.2](https://github.com/browserless/browserless/compare/v2.48.1...v2.48.2)
- Expose `profile` system query parameter so SDK routes can hydrate authenticated profiles.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.42.0`
  - playwright-core: `1.59.1`, `1.58.2`, `1.57.0`, `1.56.1`, and `1.55.1`.
  - Chromium: `147.0.7727.0`
  - Chrome: `147.0.7727.116` (amd64 only)
  - Firefox: `148.0.2`
  - Webkit: `26.0`
  - Edge: `147.0.3912.86` (amd64 only)

## [v2.48.1](https://github.com/browserless/browserless/compare/v2.48.0...v2.48.1)
- Dependency updates.
- Fix: cgroup-aware `MAX_CPU_PERCENT` and `MAX_MEMORY_PERCENT` in Docker.
- Fix: stabilize performance tests.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.42.0`
  - playwright-core: `1.59.1`, `1.58.2`, `1.57.0`, `1.56.1`, and `1.55.1`.
  - Chromium: `147.0.7727.0`
  - Chrome: `147.0.7727.116` (amd64 only)
  - Firefox: `148.0.2`
  - Webkit: `26.0`
  - Edge: `147.0.3912.86` (amd64 only)

## [v2.48.0](https://github.com/browserless/browserless/compare/v2.47.0...v2.48.0)
- Dependency updates.
- Updates NodeJS to `24.15.0`.
- Updates NPM to `11.13.0`.
- CI: route apt through the Azure mirror to avoid `archive.ubuntu.com` timeouts.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.42.0`
  - playwright-core: `1.59.1`, `1.58.2`, `1.57.0`, `1.56.1`, and `1.55.1`.
  - Chromium: `147.0.7727.0`
  - Chrome: `147.0.7727.116` (amd64 only)
  - Firefox: `148.0.2`
  - Webkit: `26.0`
  - Edge: `147.0.3912.86` (amd64 only)

## [v2.47.0](https://github.com/browserless/browserless/compare/v2.46.0...v2.47.0)
- Dependency updates.
- Updates NPM to `11.12.1`.
- Adds support for Playwright 1.59.
- Fix: include content type in generic error handling.
- Fix: remove dbus autolaunch to stop orphaned dbus-daemon processes.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.40.0`
  - playwright-core: `1.59.1`, `1.58.2`, `1.57.0`, `1.56.1`, and `1.55.1`.
  - Chromium: `145.0.7632.0`
  - Chrome: `147.0.7727.55` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `147.0.3912.60` (amd64 only)

## [v2.46.0](https://github.com/browserless/browserless/compare/v2.45.0...v2.46.0)
- Dependency updates.
- Updates NodeJS to `24.14.1`.
- Fix: replace Record and Parameters utility types with index signatures to fix schema validation.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.40.0`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.0`
  - Chrome: `146.0.7680.153` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `146.0.3856.62` (amd64 only)

## [v2.45.0](https://github.com/browserless/browserless/compare/v2.44.0...v2.45.0)
- Dependency updates.
- Fix: include required array in OpenAPI request body schema.
- Chore: remove unnecessary ts-node dependency.
- Chore: upgrade GitHub Actions to Node.js 24 compatible versions.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.40.0`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.0`
  - Chrome: `146.0.7680.153` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `146.0.3856.62` (amd64 only)

## [v2.44.0](https://github.com/browserless/browserless/compare/v2.43.0...v2.44.0)
- Dependency updates.
- Updates NPM to `11.12.0`.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.39.1`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.0`
  - Chrome: `146.0.7680.153` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `146.0.3856.62` (amd64 only)

## [v2.43.0](https://github.com/browserless/browserless/compare/v2.42.0...v2.43.0)
- Dependency updates.
- Updates NPM to `11.11.1`.
- Fix: allow multiple Playwright binaries for WebKit.
- Fix: handle h2c upgrade requests as normal HTTP.
- Fix: preserve external `webSocketDebuggerUrl` for CDP clients in JSON version endpoint.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.39.0`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.0`
  - Chrome: `146.0.7680.71` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `145.0.3800.97` (amd64 only)


## [v2.42.0](https://github.com/browserless/browserless/compare/v2.41.0...v2.42.0)
- Dependency updates.
- Updates NodeJS to `24.14.0`.
- Updates NPM to `11.10.1`.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.37.5`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.6`
  - Chrome: `145.0.7632.45` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `144.0.3719.115` (amd64 only)

## [v2.41.0](https://github.com/browserless/browserless/compare/v2.40.0...v2.41.0)
- Dependency updates.
- Updates NPM to `11.10.0`.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.37.4`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.6`
  - Chrome: `145.0.7632.45` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `144.0.3719.115` (amd64 only)

## [v2.40.0](https://github.com/browserless/browserless/compare/v2.39.0...v2.40.0)
- Dependency updates.
- Updates NodeJS to `24.13.1`.
- Updates NPM to `11.9.0`.
- Updates NVM to `0.40.4`.
- Fix debugger url.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.37.2`
  - playwright-core: `1.58.2`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.6`
  - Chrome: `145.0.7632.45` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `144.0.3719.115` (amd64 only)

## [v2.39.0](https://github.com/browserless/browserless/compare/v2.38.4...v2.39.0)
- Dependency updates.
- Adds support for Playwright 1.58.
- Docker image optimisations.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.36.1`
  - playwright-core: `1.58.1`, `1.57.0`, `1.56.1`, `1.55.1`, and `1.54.2`.
  - Chromium: `145.0.7632.6`
  - Chrome: `144.0.7559.109` (amd64 only)
  - Firefox: `146.0.1`
  - Webkit: `26.0`
  - Edge: `144.0.3719.104` (amd64 only)

## [v2.38.4](https://github.com/browserless/browserless/compare/v2.38.3...v2.38.4)
- Dependency updates.
- Updates NodeJS to `24.13.0`.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.36.0`
  - playwright-core: `1.57.0`, `1.56.1`, `1.55.1`, `1.54.2`, and `1.53.2`.
  - Chromium: `143.0.7499.4`
  - Chrome: `143.0.7499.193` (amd64 only)
  - Firefox: `144.0.2`
  - Webkit: `26.0`
  - Edge: `143.0.3650.139` (amd64 only)

## [v2.38.3](https://github.com/browserless/browserless/compare/v2.38.2...v2.38.3)
- Adds support for Playwright 1.57
- Supports the following libraries and browsers:
  - puppeteer-core: `24.35.0`
  - playwright-core: `1.57.0`, `1.56.1`, `1.55.1`, `1.54.2`, and `1.53.2`.
  - Chromium: `143.0.7499.4`
  - Chrome: `143.0.7499.193` (amd64 only)
  - Firefox: `144.0.2`
  - Webkit: `26.0`
  - Edge: `143.0.3650.139` (amd64 only)

## [v2.38.2](https://github.com/browserless/browserless/compare/v2.38.1...v2.38.2)

- Standardizes on how path parsing works internally, exports the utility as well.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.26.1`
  - playwright-core: `1.56.1`, `1.55.1`, `1.54.2`, `1.53.2`, and `1.52.0`.
  - Chromium: `141.0.7390.37`
  - Chrome: `141.0.7390.123` (amd64 only)
  - Firefox: `142.0.1`
  - Webkit: `26.0`
  - Edge: `141.0.3537.99` (amd64 only)

## [v2.38.1](https://github.com/browserless/browserless/compare/v2.38.0...v2.38.1)

- Dependency updates.
- Bugfix when a trailing slash is present in /function API call.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.26.1`
  - playwright-core: `1.56.1`, `1.55.1`, `1.54.2`, `1.53.2`, and `1.52.0`.
  - Chromium: `141.0.7390.37`
  - Chrome: `141.0.7390.123` (amd64 only)
  - Firefox: `142.0.1`
  - Webkit: `26.0`
  - Edge: `141.0.3537.99` (amd64 only)

## [v2.38.0](https://github.com/browserless/chrome/compare/v2.37.1...v2.38.0)

- Dependency updates.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.26.1`
  - playwright-core: `1.56.1`, `1.55.1`, `1.54.2`, `1.53.2`, and `1.52.0`.
  - Chromium: `141.0.7390.37`
  - Chrome: `141.0.7390.123` (amd64 only)
  - Firefox: `142.0.1`
  - Webkit: `26.0`
  - Edge: `141.0.3537.99` (amd64 only)

## [v2.37.1](https://github.com/browserless/chrome/compare/v2.37.1...v2.37.0)

- Dependency updates.
- Handling of `ignoreHTTPSErrors` to `acceptInsecureCerts`.
- Smaller fixes, testing updates, and graceful shutdown handling.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.23.0`
  - playwright-core: `1.55.1`, `1.54.2`, `1.53.2`, `1.52.0`, and `1.51.1`.
  - Chromium: `140.0.7339.16`
  - Chrome: `141.0.7390.66` (amd64 only)
  - Firefox: `141.0`
  - Webkit: `26.0`
  - Edge: `141.0.3537.57` (amd64 only)

## [v2.37.0](https://github.com/browserless/chrome/compare/v2.36.0...v2.37.0)

- Dependency updates.
- Adds a new `/function/connect` route to distinguish function API calls and not have them add to concurrency.
- Fix installs in SDK projects not working.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.22.3`
  - playwright-core: `1.55.1`, `1.54.2`, `1.53.2`, `1.52.0`, and `1.51.1`.
  - Chromium: `140.0.7339.16`
  - Chrome: `140.0.7339.214` (amd64 only)
  - Firefox: `141.0`
  - Webkit: `26.0`
  - Edge: `140.0.3485.94` (amd64 only)

## [v2.36.0](https://github.com/browserless/chrome/compare/v2.34.1...v2.36.0)

- Dependency updates.
- Updates base image to Ubuntu `24.04`.
- Updates NodeJS to `24.8.0`.
- Move to `npm ci` for automated tests and release processes.
- Small cleanup in dockerfiles for consistency.
- Added a `npm run coverage` command for determining areas of code needing coverage.
- `bestAttempt` fixes in the `/scrape` API.
- Fixes a few OpenAPI issues in the swagger.json manifests.
- Fixes issues where install-adblock can fail.
- Updated messaging around concurrency limits being reached.
- Few more unit-tests.
- Supports the following libraries and browsers:
  - puppeteer-core: `24.22.0`
  - playwright-core: `1.55.0`, `1.54.2`, `1.53.2`, `1.52.0`, and `1.51.1`.
  - Chromium: `140.0.7339.16`
  - Chrome: `140.0.7339.186` (amd64 only)
  - Firefox: `141.0`
  - Webkit: `26.0`
  - Edge: `140.0.3485.81` (amd64 only)

## [v2.34.1](https://github.com/browserless/chrome/compare/v2.34.0...v2.34.1)

- Dependency updates.
- Fixes an issue with absolute path in swagger.json docs.

## [v2.34.0](https://github.com/browserless/chrome/compare/v2.33.0...v2.34.0)

- Dependency updates.
- README spelling fixes.
- Bumps `puppeteer-core` to `24.16.0`.
- Bumps `playwright-core` to `1.54.2`.
- Updates the /pressure API to return a `503` error when under load and the `Accept` header is `text/plain`. All other headers for "Accept" are treated similarly.
- Internally, when Authorization is sent via the `token` query-parameter, browserless now migrates it to a more secure `Authorization` header before processing the request. This prevents accidental logging in source as well as SDK projects.
- Supports a `before` hook in routes so that pre-route logic can be applied before the request is handled by the route.
- Fixes an issue in API's where a `requestInterceptor` has a `body` with base64 encoded content. This is now properly handled and fulfills the request.
- Minor internal changes and spec file updates.

## [v2.33.0](https://github.com/browserless/chrome/compare/v2.32.1...v2.33.0)

- Dependency updates.
- Fix `page`'s created by playwright's `context` object hanging.
- Bumps `puppeteer-core` to `24.12.1`.
- Bumps `playwright-core` to `1.54.1`.
- Drops support for `playwright-core` at `1.49`.
- Supports:
  - puppeteer-core: 24.12.1
  - playwright-core: 1.54.1, 1.53.1, 1.52.0, and 1.50.1
  - Chromium: 139.0.7258.5
  - Chrome: 138.0.7204.101 (amd64 only)
  - Firefox: 140.0.2
  - Webkit: 26.0
  - Edge: 138.0.3351.83 (amd64 only)

## [v2.32.1](https://github.com/browserless/chrome/compare/v2.32.0...v2.32.1)

- Dependency updates.
- Fixes an in request shimming when no params are sent.
- Fixes an issue in OpenAPI JSON schema parsing on routes with `.d` in their name.

## [v2.32.0](https://github.com/browserless/chrome/compare/v2.31.1...v2.32.0)

- Dependency updates.
- Bump nodeJS to 24.2.0.
- Bumps `puppeteer-core` to `24.10.2`.
- Bumps `playwright-core` to `1.53.1`.
- Drops support for `playwright-core` at `1.48`.
- Supports:
  - puppeteer-core: 24.10.2
  - playwright-core: 1.53.1, 1.52.0, 1.50.1, and 1.49.1
  - Chromium: 138.0.7204.23
  - Chrome: 137.0.7151.120 (amd64 only)
  - Firefox: 139.0
  - Webkit: 18.5
  - Edge: 137.0.3296.93 (amd64 only)

## [v2.31.1](https://github.com/browserless/chrome/compare/v2.31.0...v2.31.1)

- Dependency updates.
- Fixes an issue where ARM64 Platforms attempt to load non-compatible routes.

## [v2.31.0](https://github.com/browserless/chrome/compare/v2.30.1...v2.31.0)

- Dependency updates -- including fix for tar-fs.
- Bumps `puppeteer-core` to `24.10.0`.
- Remove stray console.log's in route building.
- Fixes for duplicative user-data-dir flags (fixes CI issues).

## [v2.30.1](https://github.com/browserless/chrome/compare/v2.30.0...v2.30.1)

- Dependency updates.
- Cleans up the embedded Open API docs.
- Prettier

## [v2.30.0](https://github.com/browserless/chrome/compare/v2.29.0...v2.30.0)

- Dependency updates.
- Bumps `puppeteer-core` to `24.8.2`.
- Fixes a small issue in SDK OpenAPI docgen when overwriting an existing route.

## [v2.29.0](https://github.com/browserless/chrome/compare/v2.28.0...v2.29.0)

- Dependency updates.
- The `build` command for SDK projects will no longer run `clean` prior.
- On startup, browserless will check dependencies and log if a browser isn't available for that platform. This only effects non-macOS arm64 platform Chrome and Edge routes. Prior to this an error would cause the application to quit at startup.
- Fixes for running Chrome and Chromium "non-headless" in playwright.
- Formatting, and stray console message cleanup.
- Logo fixes in README.md file.

## [v2.28.0](https://github.com/browserless/chrome/compare/v2.27.0...v2.28.0)

- Dependency updates.
- Propagate library process exit codes through for SDK project commands.
- Better error messaging when queuing and concurrency are full.
- No browser binary changes.

## [v2.27.0](https://github.com/browserless/chrome/compare/v2.26.1...v2.27.0)

- Dependency updates.
- New `MAX_PAYLOAD_SIZE` env variable for specifying a max-payload size in HTTP-based APIs. Value is a number specified in bytes, so `10485760` = 10MB.
- Consolidation of HTTP and Websocket Error handling into a singular method.

## [v2.26.1](https://github.com/browserless/chrome/compare/v2.26.0...v2.26.1)

- Dependency updates.
- Fix http routes being ignored in SDK projects.

## [v2.26.0](https://github.com/browserless/chrome/compare/v2.25.2...v2.26.0)

- Dependency updates.
- Moves relevant ad-blocking infrastructure over to uBlock Lite.
- You can now supply a glob-pattern for the `CORS_ALLOW_ORIGIN` parameter in order to support multiple domains and URLs. When a domain doesn't match, browserless will return a 404.
- Support for IPv6 when running on `::`.
- SDK projects will now ignore files found in `node_modules`, `dist`, `.next`, `.cache`, or `coverage`.
- New `isMatch` utility to do glob pattern matching in SDK and other projects.
- Supports:
  - puppeteer-core: 24.4.0
  - playwright-core: 1.51.1, 1.50.1, 1.49.1, 1.48.2, and 1.47.2
  - Chromium: 134.0.6998.35
  - Chrome: 134.0.6998.166
  - Firefox: 135.0
  - Webkit: 18.4

## [v2.25.2](https://github.com/browserless/chrome/compare/v2.25.1...v2.25.2)

- Dependency updates.
- Fixes to the `/session` API to include proper host and port.
- Bumping timeout for certain unit-tests.
- Supports:
  - puppeteer-core: 24.3.0
  - playwright-core: 1.50.1, 1.49.1, 1.48.2, 1.47.2, and 1.46.1.
  - Chromium: 133.0.6943.16
  - Chrome: 133.0.6943.127
  - Firefox: 134.0
  - Webkit: 18.2

## [v2.25.1](https://github.com/browserless/chrome/compare/v2.25.0...v2.25.1)

- Removes edge from `arm64` builds due to lack of support.

## [v2.25.0](https://github.com/browserless/chrome/compare/v2.24.3...v2.25.0)

- Dependency updates.
- Supports:
  - puppeteer-core: 24.2.1
  - playwright-core: 1.50.1, 1.49.1, 1.48.2, 1.47.2, and 1.46.1.
  - Chromium: 133.0.6943.16
  - Chrome: 133.0.6943.127
  - Firefox: 134.0
  - Webkit: 18.2
- Pins playwright and puppeteer deps in package.json for browser-version consistency in SDK projects
- Added support for Edge browser! [Check out available packages here.](https://github.com/orgs/browserless/packages)
- Fixes headers object in the /scrape API
- Code formatting fixes
- Link fixes in certain READMEs

## [v2.24.3](https://github.com/browserless/chrome/compare/v2.24.2...v2.24.3)

- Dependency updates.
- Pins Ubuntu@22.04 in Github Actions.
- Fixes `headless` types to use `--headless=new` when prior libraries attempt to do `--headless=old` (older playwright).
- Typing fixes.

## [v2.24.2](https://github.com/browserless/chrome/compare/v2.24.1...v2.24.2)

- Dependency updates.
- Fix issues with Firefox when using a proxy.
- Fixes for the `/meta` API in SDK projects.
- Lint fixes.
- Link fixes in this CHANGELOG.md file.

## [v2.24.1](https://github.com/browserless/chrome/compare/v2.24.0...v2.24.1)

- Dependency updates.
- Fixes for /performance API in SDK projects.

## [v2.24.0](https://github.com/browserless/chrome/compare/v2.23.0...v2.24.0)

- Dependency updates.
- Supports:
  - puppeteer-core: 23.10.1.
  - playwright-core: 1.49.0, 1.48.2, 1.47.2, 1.46.1, 1.45.3 and 1.44.1.
  - Chromium: 131.0.6778.33.
  - Chrome: 131.0.6778.109.
  - Firefox: 132.0.
  - Webkit: 18.2.
- New `/meta` API route for getting details about the container (versions, etc).
- Bump NodeJS to `v22.11.0`.
- Add `libwebp-dev` for Webkit.
- Add support for `trackingId` and `/kill/{id}` and `/kill/all`.
- Prettier, internal fixes and improvements.

## [v2.23.0](https://github.com/browserless/chrome/compare/v2.22.0...v2.23.0)

- Dependency updates.
- Fixes `--proxy-bypass-list` CLI arguments not being passed through with function API.
- Addition of `fonts-open-sans` to image.

## [v2.22.0](https://github.com/browserless/chrome/compare/v2.21.1...v2.22.0)

- Dependency updates.
- New SDK project command of `npm run install:browsers` to help with browser management.
- SDK projects now appropriately handle routes when only certain browsers are available.

## [v2.21.1](https://github.com/browserless/chrome/compare/v2.21.0...v2.21.1)

- Dependency updates.
- Ensure we don't load Chrome routes for SDK projects running linux/arm64.

## [v2.21.0](https://github.com/browserless/chrome/compare/v2.20.2...v2.21.0)

- Dependency updates.
- Supports:
  - puppeteer-core: 23.4.1
  - playwright-core: 1.47.2, 1.46.1, 1.45.3, 1.44, and 1.43.
- Stream PDF using createPDFStream() in the PDF APIs.
- Inject file-system managers in browser-manager.

## [v2.20.2](https://github.com/browserless/chrome/compare/v2.20.1...v2.20.2)

- Dependency updates.
- Adds a fix to SDK routes that might not require a browser but browserless will still make one.

## [v2.20.1](https://github.com/browserless/chrome/compare/v2.20.0...v2.20.1)

- Dependency updates.
- Fix issues where connecting to a bad /devtools/page route can cause 500's.

## [v2.20.0](https://github.com/browserless/chrome/compare/v2.19.0...v2.20.)

- Dependency updates.
- Supports `puppeteer@23.3.0`.
- Support `playwright@1.47.0`.
- Use installed playwright-core for downloading browser binaries instead of `npx`, ensuring the appropriate browsers are installed.
- Fix JSON routes 404-ing when charset is specified in the content-type header.
- Disable the built-in debugger by setting `ENABLE_DEBUGGER=false`.
- Automatically run prettier on file save in VS Code.
- Windows fixes for SDK projects.
- README link fixes.

## [v2.19.0](https://github.com/browserless/chrome/compare/v2.18.0...v2.19.0)

- Dependency updates.
- Drop `sort-keys` for eslint integrations.
- Fix devtools URLs when `PROXY` is set and contains a path.
- Disable `auth` when using Chrome's internal `/page` APIs.
- Small fixes for new eslint rules.

## [v2.18.0](https://github.com/browserless/chrome/compare/v2.17.0...v2.18.0)

- Dependency updates.
- Supports `puppeteer-core@23.1.1`.
- Supports `playwright-core@1.46.1, 1.44.1, 1.43.1, 1.42.1, 1.41.2`.
- Trailing slashes on routes now won't 404, so `/chrome` and `/chrome/` are treated as the same and will route properly.
- `/function` API now works properly when applying a 3rd-party proxy.

## [v2.17.0](https://github.com/browserless/chrome/compare/v2.16.1...v2.17.0)

- Dependency updates.
- Hide token in logs on startup.
- Fixes an issue where using `--proxy-server` now works with /function-API calls.
- Adds support for the following CORS headers via env variables (headers and their corresponding config names are below). _Please note that these are very permissive by default, but only set when `ENABLE_CORS` is `true`!_
  - 'Access-Control-Allow-Credentials': CORS_ALLOW_CREDENTIALS (default '\*')
  - 'Access-Control-Allow-Headers': CORS_ALLOW_HEADERS (default: '\*')
  - 'Access-Control-Allow-Methods': CORS_ALLOW_METHODS (default: 'OPTIONS, POST, GET')
  - 'Access-Control-Allow-Origin': CORS_ALLOW_ORIGIN (default: '\*')
  - 'Access-Control-Expose-Headers': CORS_EXPOSE_HEADERS (default: '\*')
  - 'Access-Control-Max-Age': CORS_MAX_AGE (default: '2592000')

## [v2.16.1](https://github.com/browserless/chrome/compare/v2.16.0...v2.16.1)

- Dependency updates.
- Fixes numerous SDK issues when creating and building new projects.

## [v2.16.0](https://github.com/browserless/chrome/compare/v2.15.0...v2.16.0)

- Dependency updates.
- Better extension handling and merging when passing in custom extensions.
- Fixes a bug where a failed job (error thrown) causes the internal queue to drain.
- Prettier and other source improvements.

## [v2.15.0](https://github.com/browserless/chrome/compare/v2.14.0...v2.15.0)

- Bug fix to avoid removing healthy jobs from limiter when a job fails
- Dependency updates.

## [v2.14.0](https://github.com/browserless/chrome/compare/v2.13.0...v2.14.0)

**Potentially Breaking**

- Merged duplicate code in browsers and fixed name `WebkitPlaywright` to `WebKitPlaywright` (capitalized "K").
- Devtools now bundled into the repository at build-time for the `/debugger` route.
- Dependency updates.

## [v2.13.0](https://github.com/browserless/chrome/compare/v2.12.0...v2.13.0)

**Potentially Breaking**

- The `browser` hook now gets the `req` property for the full request instead of `meta`.
- Now embeds the debugger located at `/debugger`.
- Preliminary support for `trackingId`.
- Bug fixes when dealing with ignoreHTTPSError parameters.
- Bug fixes to the /function API when it throws errors.
- Prettier fixes.
- Dependency updates.

## [v2.12.0](https://github.com/browserless/chrome/compare/v2.11.0...v2.12.0)

**Potentially Breaking**

- SDK projects should now use conventional class method properties versus the "fat-arrow" style instance methods.

**Updates**

- Support for multi-version playwright (puppeteer coming soon). Browserless now checks the version in the User-Agent header and loads the appropriate playwright server for it.
- Dependency updates.

## [v2.11.0](https://github.com/browserless/chrome/compare/v2.10.0...v2.11.0)

- Wrap the pressure response in a pressure key.
- New `keepAlive` property on browser objects for downstream SDK projects to flag.
- Dependency updates.

## [v2.10.0](https://github.com/browserless/chrome/compare/v2.9.0...v2.10.0)

- Adds back in the `/pressure` API from V1.
- Dependency updates.

## [v2.9.0](https://github.com/browserless/chrome/compare/v2.8.0...v2.9.0)

- Dependency updates.
- Debugger is now included and mounted under the `/debugger` path.
- Browserless now uses the `Logger` utility internally. Better logs for certain classes as well.
- Fix number of connected clients when using the Page websocket route.
- Allows "HEAD" requests for most "GET"-based APIs.
-

## [v2.8.0](https://github.com/browserless/chrome/compare/v2.7.1...v2.8.0)

**April 12, 2024**
**Potentially Breaking**

- New `Logger` class and SDK primitives in support of that.
- Routes now get an instance of `Logger`, before the `browser` argument or as the last argument for HTTP routes.

**Updates**

- Numerous SDK fixes and updates in the CLI.
- Dependency updates.

## [v2.7.1](https://github.com/browserless/chrome/compare/v2.7.0...v2.7.1)

**April 11, 2024**

- Fixes a boot-looping issue due to bad startup script. Adds tests for this as well.
- Dependency updates.

## [v2.7.0](https://github.com/browserless/chrome/compare/v2.6.1...v2.7.0)

- Support for Running GPUs
- Dependency updates.

## [v2.6.1](https://github.com/browserless/chrome/compare/v2.6.0...v2.6.1)

- Fixes for function API calls when behind an external URL.
- Dependency updates.

## [v2.6.0](https://github.com/browserless/chrome/compare/v2.5.0...v2.6.0)

- Adds a `GET /active` route that responds with no message and a `204` http code.
- Move to NodeJS 20.12.0.
- README, CHANGELOG, Migration and spelling fixes.
- New `/active` route for determining if server is able to handle requests.
- Better logging around 404'd HTTP requests.
- Dependency updates.

## [v2.5.0](https://github.com/browserless/chrome/compare/v2.4.0...v2.5.0)

- `Config` now allows for programmatic getting and setting of the external address.
- Support for a new `Hooks` module for setting up hooks in a more SDK-friendly manner.
- Adds new exports for building downstream SDK projects more easily, versus using our CLI:
  - `getArgSwitches`
  - `getSourceFiles`
  - `installDependencies`
  - `buildDockerImage`
  - `buildTypeScript`
- `README.md` updates.
- Dependency updates.

## [v2.4.0](https://github.com/browserless/chrome/compare/v2.3.0...v2.4.0)

**Potentially Breaking**

- Drops support for recording and screencasting in favor of library-based approaches.
- `playwright@1.42.1` and `puppeteer@22.4.0`.

**Other Changes**

- SDK routes now take precedence over core routes when a path-collision occurs.
- Support SDK projects with their own `static` directories.
- Adds support for user-specified `stop` methods in SDK Module extensions.
- Core modules now extend `EventEmitter`, making them able to publish events.
- Fixes issues with `addStyleTag` happening before `goto` calls in REST APIs.
- Dependency updates.

## [v2.3.0](https://github.com/browserless/chrome/compare/v2.2.0...v2.3.0)

**Potentially Breaking**

- Routes must define a unique `name` property in order to remove them in SDK projects.
- A new `browserless` object in the SDK `package.json` file can specify module overrides, in camelCase, instead of using a path-based semantic.
- Fixes issues with `npx playwright-core install...` potentially installing other browser versions than what is a dependency of Browserless.
- Fixes and other general improvements.
- Dependency updates.

## [v2.2.0](https://github.com/browserless/chrome/compare/v2.1.0...v2.2.0)

**Potentially Breaking**

- `ghcr.io/browserless/chrome` now runs actual Chrome and not Chromium! If you were using this tag please update to use `ghcr.io/browserless/chromium`!
  - This Chrome tag uses the new routing convention below. If you get random 404's, please add `/chrome` to the start of the route. EG, `/pdf` becomes `/chrome/pdf`.
  - Websocket connections follow a similar breakage in that the URL will go from something like `ws://localhost:3000` to `ws://localhost:3000/chrome`.
- Adds a new `ghcr.io/browserless/chromium`, and updates `ghcr.io/browserless/chrome` to use actual Chrome.
- New and current APIs now follow a routing convention of `/$BROWSER/$ACTION`. In our Chrome image, you'll see `/chrome/pdf` for the PDF route as opposed to `/pdf`.
  - To keep things backwards compatible, all our prior REST APIs still have the same path as well as the new semantic, but only in the `multi` and `chromium` tags.
  - These backwards compatible routes are ONLY available in `ghcr.io/browserless/chromium` and `ghcr.io/browserless/multi`.
- Refer to the embedded documentation site for any and all updates on API differences.

**Other Changes**

- HTTPRoutes and WebSocket routes can now have multiple paths to listen on.
- Add `clean` command to `@browserless.io/browserless` CLI.
- Adds support for `/json/list`, `/json/new`, `/json/version` and `json/protocol` APIs (Chrome and Chromium only).
  - When both Chrome and Chromium are present (in the case of the multi image), browserless opts for Chromium for these requests.
- Removes legacy `browser.json` files since browserless now generates those and caches when requested.
- Stable docker images are coming! Please be sure to see our packages page for stable tags.
- Only verify that internally managed browsers are installed when starting.
- Preliminary support for `--headless=shell`.
- More unit-tests for the Chrome /json APIs.
- Dependency updates.

## [v2.1.0](https://github.com/browserless/browserless/compare/v2.0.0-beta-1...v2.1.0)

- Dependency updates.
- Name is now `@browserless.io/browserless` to reflect our npm package.
- NEW: SDK is now live here: https://www.npmjs.com/package/@browserless.io/browserless.
- Drops gulp and other gulp utilities in favor of our own. Move to modules in `scripts` dir.
- Many private class properties now use `protected` so they can be referenced in SDK extensions.
- Adds a `/json/version` route for older libraries that use it.
- Merge startup/test scripts into `scripts` dir.
- Moves installed browsers to `/usr/local/bin/playwright-browsers`.
- Merge root files into package.json where possible.
- README updates and fixes.
- Numerous link and copyright fixes.

## [v2.0.0](https://github.com/browserless/chrome/compare/master...feat/browserless-2.0)

browserless 2.0.0 represents the best body of work after running browserless for over 5 years. It contains mostly the same functionality and more, and is rebuilt to be more modular and offer a NodeJS SDK. It's also much lighter and faster than prior versions and includes a lot of semantic changes.

## Features

- ECMAScript style module loading and dependencies.
- New routing system using purely NodeJS's HTTP module.
- Better logs and concurrency/queueing parameters.
- Support for running the other major browser vendors in the same format and package.
- The service now compiles TypeScript to runtime JOI validation for our routes.
- Soon: upcoming support for extensions, long-running sessions and more.

## Breaking Changes

- Remove support for Selenium.
- The `/function` API now runs inside the context of the browser and not in Node.
- Drop support for keep-alive and pre-booting.
- Support for a single `launch` query-string parameter for launching a browser versus many individual parameters.

## Minor Changes

- Many docker parameters have been renamed, but are backwards compatible. See config.ts for details.

## [v1.61.0](https://github.com/browserless/chrome/compare/v1.60.2...v1.61.0)

- **FINAL of V1 for browserless/chrome. [See notes on V2 here](https://github.com/browserless/chrome/pull/3345)**
- Dependency updates.
- Added `fonts-urw-base35`.
- Supports puppeteer `1.20`, `10.4.0`, `13.1.3`, `14.4.1`, `16.2.0`, `19.7.5` and `21.4.1`.
- Supports playwright `1.39`, `1.38`, `1.37`, `1.36`, `1.35`, `1.34`, and `1.33`.
- Fixes an issue where keep-alive chrome instances aren't properly tracked when `browser.close` is called.
- Fix improper handling of HTTP writing on bare sockets with 500 errors.

## [v1.60.2](https://github.com/browserless/chrome/compare/v1.60.1...v1.60.2)

- Dependency updates.
- Fixes an issue where calls to GET /sessions sometimes return blank results.
- Drop puppeteer `21.3.1` in favor of `21.3.6`.

## [v1.60.1](https://github.com/browserless/chrome/compare/v1.60.0...v1.60.1)

- Dependency updates.
- Drop the `partner` repo from builds as we no longer use it for installing `flash`.
- Bump to `Ubuntu` lunar.
- Bump to NodeJS 18.17.0
- Package.json `engines.node` now reflects what node version we run on the docker image.
- Drops support for playwright@`1.33` and default playwright to `1.38`.
- Drops support for puppeteer@`21.1.1` in favor of `21.3.1`.
- Replaces legacy `request` module with Node's native `fetch` for webhooks.
- Drops `node-fetch` across the board in favor of `fetch` native.

## [v1.60.0](https://github.com/browserless/chrome/compare/v1.59.0...v1.60.0)

- Dependency updates.
- New build arguments in our Dockerfile to apply different named base repo.
- New `CHROME_STABLE_VERSION` build arg for specifying a particular chrome stable version.
- Fixes in postinstall hooks for various platforms and chrome-stable.
- NEW: `waitFor` properties in our APIs now supports an object with selector + timeouts for more fine tuning.
- Bump puppeteer `20.x.x` to `21.1.1` (116.0.5845.96).
- Supports playwright versions `1.37`, `1.36`, `1.35`, `1.34`, and `1.33`.
- Fixes in deploy script to handle versions, platforms and architectures.
- Fixes an issue where headless defaults to `DEFAULT_STEALTH`.
- New `PREBOOT_QUANTITY` for overriding the amount of pre-booted instances of Chrome.
- Allow using a host's display by setting `DISPLAY` env variable.
- Link fixes in README.md.

## [v1.59.0](https://github.com/browserless/chrome/compare/v1.58.0...v1.59.0)

- Dependency updates.
- Bump to Ubuntu Kinetic release + updates to use relevant packages.
- In support of puppeteer 20+, updates to `env.js` for finding/symlinking Chrome.
- Supports playwright `1.33`, `1.32`, `1.31`, and `1.29.`. Drops support for earlier versions.
- Ad-blocking and other request-interception in browserless is graceful using the `isInterceptResolutionHandled` method.

## [v1.58.0](https://github.com/browserless/chrome/compare/v1.57.0...v1.58.0)

- Dependency updates.
- Documentation link fixes.
- Add new required lib `libu2f-udev`.
- Support for puppeteer@19.7.5.
- Supports playwright versions: `1.27`, `1.28`, `1.29`, `1.30` and `1.31`.
- Better internal TypeScript definitions.
- Print's a few extra log-lines at startup for links to various resources.
- `/kill/all` now supports rebooting when PREBOOT is turned on.
- Fixes an issue with chromedriver boot-looping in modern versions.
- Adds support for `--headless=new`.
- Fixes an issue where user-data-dirs aren't deleted due to a crashed container.

## [v1.57.0](https://github.com/browserless/chrome/compare/v1.56.0...v1.57.0)

- Dependency updates.
- Add back in `puppeteer@13.1.3` for PDF/Screenshot performance.
- Replace `puppeteer@18.0.5` in favor of `puppeteer@19.2.2`.
- Better puppeteer install/binary path lookups.
- Support for the following playwright versions via the /playwright path:
  - 1.23.3
  - 1.24.2
  - 1.25.2
  - 1.26.1
  - 1.27.1

## [v1.56.0](https://github.com/browserless/chrome/compare/v1.55.0...v1.56.0)

- Dependency updates.
- Fixes various puppeteer issues with regards to revision information and browser-fetching.
- Fixes a Selenium issue where failed browsers can cause session to zombie.
- Small fix for route error handling.
- Better selenium W3C support.

## [v1.55.0](https://github.com/browserless/chrome/compare/v1.55.0...v1.54.1)

**Potentially Breaking**

- Update base OS from Ubuntu 20.04 to Ubuntu 22.04.
- Drops `path` support for both `addScriptTag` and `addStyleTag`. Use `url` or inject content directly.

---

- Dependency updates.
- We now support multiple versions of playwright via `playwright-core`. browserless checks the User-Agent string and tries to load a compatible playwright server at runtime in order to avoid breakages between versions.
- New `scrollPage` boolean parameter for the screenshot and other relevant APIs.
- browserless now writes appropriately formatted HTTP and WebSocket messages for non-2xx responses.
- Better CI coverage with prior puppeteer versions.
- Adds back a `browser.json` file in our docker images for easier CDP-related queries.
- A new `PORT` arg is available at build time in order to specify a PORT to listen onto.
- Updated links for browserless documentation in docs.

## [v1.54.1](https://github.com/browserless/chrome/compare/v1.54.1...v1.54.0)

- Dependency updates.
- Add `browser.json` file to git tags.
- Prettier fixes on source.
- deploy.js file fixes for creating production tags.
- Fix: add the `userDataDir` option so that we don't fill disks when using `stealth`.
- Fix: allow `disconnect` listeners to fire before closing.

## [v1.54.0](https://github.com/browserless/chrome/compare/v1.53.0...v1.54.0)

- Dependency updates.
- Move to using `mocha` for better esm support.
- Drop puppeteer `13.6.0` in favor of `14.4.1`.
- Utilize puppeteer `14.4.1` for `chrome-stable`.
- New internal `getCDPClient` for loading a page's CPD connection.

## [v1.53.0](https://github.com/browserless/chrome/compare/v1.52.1...v1.53.0)

- Dependency updates.
- Bump `browserless:base` to `1.16.0`.
- Drop `--quiet` from deploy scripts.
- `arm64` support for latest as well as puppeteer at versions 9,10 and 13.
- Update puppeteer 13 from `13.5.2` to `13.6.0` (revision `982053`).
- README updates.

## [v1.52.1](https://github.com/browserless/chrome/compare/v1.52.0...v1.52.1)

- Dependency updates.
- Playwright example correction in README.md.
- Use revision `970485` for puppeteer 13.x.x, `latest`, chrome-stable and `arm64`.
- When using `KEEPALIVE` and `PREBOOT`, don't create new blank pages, and use the existing one instead.

## [v1.52.0](https://github.com/browserless/chrome/compare/v1.51.1...v1.52.0)

- Dependency updates.
- Added in new fonts: `fonts-gfs-neohellenic`.
- Minor code formatting changes.
- Drop puppeteer@13.1.3 in favor of 13.5.2.
- Make `heapdump` an optional dependency as it's not always used, and add it back in.
- Utilize `fs/promise` vs home-rolled promisified utils.
- Fix an issue where PREBOOT and KEEPALIVE might return an `undefined` browser.
- Logging when file-protocol requests happen and terminate a session.
- Move the browser process exit listener into the puppeteer-provider for better session cleanup.
- Allow "headfull" playwright sessions.
- Don't `await` chrome-helper's closing of the browser as it's not truly async.
- Remove `body-parser` in favor of `express`'s JSON and other parsers.
- Fixes an issue where using a user-data-dir that doesn't exist causes chrome to crash.
- Add in more unit and integration tests.

## [v1.52.0](https://github.com/browserless/chrome/compare/v1.51.1...v1.52.0)

- Dependency updates.
- Added in new fonts: `fonts-gfs-neohellenic`.
- Minor code formatting changes.
- Drop puppeteer@13.1.3 in favor of 13.5.2.
- Make `heapdump` an optional dependency as it's not always used, and add it back in.
- Utilize `fs/promise` vs home-rolled promisified utils.
- Fix an issue where PREBOOT and KEEPALIVE might return an `undefined` browser.
- Logging when file-protocol requests happen and terminate a session.
- Move the browser process exit listener into the puppeteer-provider for better session cleanup.
- Allow "headfull" playwright sessions.
- Don't `await` chrome-helper's closing of the browser as it's not truly async.
- Remove `body-parser` in favor of `express`'s JSON and other parsers.
- Fixes an issue where using a user-data-dir that doesn't exist causes chrome to crash.
- Add in more unit and integration tests.

## [v1.51.1](https://github.com/browserless/chrome/compare/v1.51.0...v1.51.1)

- Dependency updates.
- Updates the `vm2` module to `3.9.7`.

## [v1.51.0](https://github.com/browserless/chrome/compare/v1.50.0...v1.51.0)

- Dependency updates.
- New `viewport` option inside of the content API.
- New `encoding` option in the screenshot API.
- Drop puppeteer@12.x.x in favor of 13.x.x.
- Fixes in our deploy scripts.
- Fixes for windows binaries in our postinstall hook.
- Fixes an issue where playwright tries to use a pre-booted chrome instance.
- Small type updates.

## [v1.50.0](https://github.com/browserless/chrome/compare/v1.49.1...v1.50.0)

- Dependency updates.
- Drops support for `puppeteer-4.0.1` in favor of `puppeteer-12.0.1`.
- Chrome-stable now utilizes puppeteer @ `12.0.1`.
- Support for `arm64` via production tags (`1-arm64`) as well as in `latest`.
- Static JSON files (`protocol.json`, `version.json`) are built at runtime on their first request and then cached in memory.
- Bumps `browserless/base` to `1.14.0`.
- New `selector` property for screenshot-ing a single DOM node in the screenshot API.
- `puppeteerVersions` in the package.json file has been rename do `chromeVersions`.
- Internal changes for deploying production tag scripts.
- Consolidate scripts for `postinstall`.
- Drop support for `heapdump` due to its age and lack of platform varieties.
- New `/metrics/total` route for summing up all statistics in a single JSON payload.

## [v1.49.1](https://github.com/browserless/chrome/compare/v1.49.0...v1.49.1)

- Dependency updates.
- Fix webhook not using timeout URL.

## [v1.49.0](https://github.com/browserless/chrome/compare/v1.48.0...v1.49.0)

- Dependency updates.
- Support for ARM64 builds by dropping flash for it.
- Bump puppeteer 10.2.0 for 10.4.0.
- New puppeteer-hook for injecting a puppeteer-compatible library, eg. puppeteer-extra.

## [v1.48.0](https://github.com/browserless/chrome/compare/v1.47.0...v1.48.0)

**Potentially Breaking**

- API calls with `html` in their payloads now use the `page.setContent` API versus a prior hack using one-time network-request interception ([example here](https://github.com/browserless/chrome/compare/v1.47.0...master#diff-67b699af1b24472604e21081d0509620d4ab3d986fcd4f8aa0b04d5ee5e4c63fL88)). Old versions of puppeteer might not work properly with this (<= 5.x.x). This effects the following APIS: `/content`, `/pdf` and `/screenshot`.

---

- Dependency updates.
- Bump `browserless/base` to `1.12.0` (add user-id to `blessuser` of `BLESS_USER_ID=999`).
- Bumps puppeteer @10.x.x to `10.2.0` with revision `901912`.
- Makes API calls use `setContent` properly now (no more one-time network interception). This fixes certain issues with images not loading in PDFs and screenshots.
- Fix some typings in tests.

## [v1.47.0](https://github.com/browserless/chrome/compare/v1.46.0...v1.47.0)

- Dependency updates.
- Bump `browserless/base` to `1.11.0`.
- Add new lint task and rename GitHub actions tasks, remove `tslint`.
- Lint and prettier fixes.
- Delay url parsing until after `before` hook runs.
- New `meta` object param for page hooks (passing through arbitrary meta data set by prior hooks).
- New `FUNCTION_ENV_VARS` environment variable pass through an allow-list of environment variables for functions to access.
- Fix `someObject.hasOwnProperty` to `Object.prototype.hasOwnProperty.call`.
-

## [v1.46.0](https://github.com/browserless/chrome/compare/v1.45.0...v1.46.0)

- Dependency updates.
- Move to Node 16.x.x.
- Bump browserless/base to 1.10.0.
- Limit `x-response-url` to 100 characters.
- Add support for puppeteer@10.x.x.
- Add `maxConcurrent` stat for metrics API + log stats every 5 minutes to stdout.
- Some performance improvements to how pages/browsers are setup and torn down.
- Add `API_DOCS_ENDPOINT` as a filterable API to deny access to.
- Minor code reformatting from prettier.
- Better page setup and logging.
- Fixes `DEFAULT_STEALTH` for self-hosted deployments.
- Improvements on how chrome is closed.

## [1.45.0](https://github.com/browserless/chrome/compare/v1.44.0...v1.45.0)

- Dependency Updates.
- Support for [playwright proxies](https://github.com/browserless/chrome/commit/0903795e936b93a511ec04f7ae35c03397682905).
- Fixes an issue with larger headers potentially causing load-balancers to crash and fail.

## [v1.44.0](https://github.com/browserless/chrome/compare/v1.43.0...v1.44.0)

**Potentially Breaking**

- `PROXY_HOST` and `PROXY_PORT` are now replaced with a single `PROXY_URL` param, eg: `https://www.mybrowserless.com/optional/paths`. When set, browserless uses this fully-qualified URL to build out links _back_ to its internal debugger and sessions. Useful when you're instance is behind a proxy or load-balancer of some kind.

---

- Dependency Updates.
- Use recent Node 14 (browserless-base 1.7.0).
- New `rejectResourceTypes` property on most APIs (content, screenshot, pdf, etc.).
- Allow serving of `file://` protocols when explicitly enabled (default is off due to security concerns). Set `ALLOW_FILE_PROTOCOL=true` in your env params.
- The `/pressure` API now takes into account CPU/Memory consumption, and adds a "reason" property for why the machine might be not available.
- Fixes an issue where playwright couldn't download files.
- You can now filter /sessions calls with a `trackingId` parameter.
- `detached` functions now return a `trackingId` when present.
- More types, tests, and utility consolidation.

## [v1.43.0](https://github.com/browserless/chrome/compare/v1.42.0...v1.43.0)

- Dependency Updates.
- Fixes an issue where --user-data-dirs aren't deleted properly, potentially filling disks.
- Changes CPU/Memory checks to be user-based and not the entire OS.
- Adds tests for the user-data-dir issue.

## [v1.42.0](https://github.com/browserless/chrome/compare/v1.41.0...v1.42.0)

- Dependency Updates.
- Move to Node 14!
- Use `esModuleInterop` for imports.
- Remove `page.waitFor` in favor of downstream methods.
- Adds new `?stealth` parameter for API calls (see puppeteer-extra-stealth-plugin).
- New `DEFAULT_STEALTH` param for making stealth calls by default.
- Fixes `ignoreDefaultArgs` in chrome stable.
- Ensure temp user-data-dirs are always cleaned up.

## [v1.41.0](https://github.com/browserless/chrome/compare/v1.40.2...v1.41.0)

- Dependency Updates.
- New `SESSION_CHECK_FAIL_URL` webhook for when pre-session checks fail.
- Health checks now take the last two CPU/Memory samples to determine if a failure (5 minutes).

## [v1.40.2](https://github.com/browserless/chrome/compare/v1.40.1...v1.40.2)

- Dependency Updates.
- Fix potentially unhandled stream error events when closing chrome.
- Bump puppeteer to 5.4.1 for major 5.

## [v1.40.1](https://github.com/browserless/chrome/compare/v1.40.0...v1.40.1)

- Dependency Updates
- New `SOCKET_CLOSE_METHOD` for better load-balancing behavior when under load.

## [v1.40.0](https://github.com/browserless/chrome/compare/v1.39.0...v1.40.0)

- Dependency Updates
- Support for playwright 1.4.0 and greater. [See more here](https://github.com/microsoft/playwright/issues/4054).
- New `PRE_REQUEST_HEALTH_CHECK` env variable to check CPU/Memory prior to running a session. Set `MAX_CPU_PERCENT` or `MAX_MEMORY_PERCENT` for setting these thresholds. Responds with a `503` HTTP code if CPU/Memory are high on any inbound session (API, puppeteer or webdriver).

## [v1.39.0](https://github.com/browserless/chrome/compare/v1.38.0...v1.39.0)

- Dependency Updates
- Fixes a crash due to `browser.close` streams not completing properly.
- Adds a `dumpio` query-string parameter for launching with puppeteer.

## [v1.38.0](https://github.com/browserless/chrome/compare/v1.37.2...v1.38.0)

- Dependency Updates
- Fixes a memory leak when browsers don't close properly.
- Adds a `/heapdump` route for capturing heap dumps. Turn on by setting `ENABLE_HEAP_DUMP=true` in your docker env.
- `emulateMedia` fixes on the pdf route.
- CodeQL implemented.
- README fixes.

## [v1.37.2](https://github.com/browserless/chrome/compare/v1.37.1...v1.37.2)

- Dependency Updates
- Fixes an issue where the webserver can crash after rejecting a request.
- Fixes deployment script not waiting for zip files to be finished unzipped.

## [1.37.1](https://github.com/browserless/chrome/compare/v1.37.0...v1.37.1)

- Dependency Updates
- Fixes an issue in webdriver not starting properly.

## [1.37.0](https://github.com/browserless/chrome/compare/v1.36.0...v1.37.0)

**Potentially Breaking**

- Due to stability issues, puppeteer version 3.x.x and 4.x.x now use chromium revision `782078`. See our `package.json` for details.

---

- Dependency Updates
- README Updates
- Fixes an issue for secured containers using prometheus (plus tests).
- Support for puppeteer `5.2.1`

## [1.36.0](https://github.com/browserless/chrome/compare/v1.35.0...v1.36.0)

- Dependency Updates
- Drops support for puppeteer `2.0.0` and `3.0.4`, please use `2.1.1` and `3.3.0` for those revisions.
- Adds support for puppeteer `5.0.0`.
- Bug-fix with the server randomly closing with an uncaught error event thrown from inside underlying socket connection.
- Adds back in `--disable-dev-shm-usage` to default arguments for better SHM performance.

## [1.35.0](https://github.com/browserless/chrome/compare/v1.34.0...v1.35.0)

- Dependency Updates
- New `maxTime`, `minTime`, `meanTime` and `totalTime` of all sessions for a given period in /stats.
- Bugfix on CPU/Memory triggering health failure webhooks.
- Fix issues in websocket errors by awaiting browser.close (or 5 seconds, whichever is quickest).

## [v1.34.0](https://github.com/browserless/chrome/compare/v1.33.1...v1.34.0)

**Potentially Breaking**

- screencast API no longer supports `audio` or the `setPreferences` function in order to offer a better video experience. In order to set the width/height, simply set a page width height to what you'd like.
- `chrome-stable` will now use `puppeteer@3.1.0` for better compatibility.

---

- Dependency updates.
- Drops puppeteer version `1.20.0` and below.
- Move `browserless/base` to `v1.5.0`.
- Puppeteer support for `3.3.0` (3.2.x and 3.1.x have the same chromium revision).
- Fixes `trackingId` on pre-booted sessions.
- `about:blank` pages now are returned in the `/sessions` API for transparency of open sessions/browsers.

## [1.33.1](https://github.com/browserless/chrome/compare/v1.33.0...v1.33.1)

- Dependency updates.
- Fix socket errors from accidentally firing error webhooks.

## [1.33.0](https://github.com/browserless/chrome/compare/v1.32.0...v1.33.0)

- Drops support for puppeteer 1.17.x and 1.18.x
- Support for puppeteer 3.0.x
- Dependency updates
- Fix reject stat firing on debugger pages not being found
- Consolidates more types.

## [1.32.0](https://github.com/browserless/chrome/compare/v1.31.1...v1.32.0)

- Dependency Updates.
- Adds roboto fonts.
- Updates `pressure` API to take account of running browsers in the `running` count.
- Adds `maxConcurrent`, `maxQueued`, `cpu` and `memory` to pressure.

## [1.31.1](https://github.com/browserless/chrome/compare/v1.31.0...v1.31.1)

- Dependency Updates.
- Fixes a small issue where XVFB doesn't start properly during an automated restart.

## [1.31.0](https://github.com/browserless/chrome/compare/v1.30.0...v1.31.0)

- Dependency Updates.
- Allows `trackingId` on uploaded files to save in the appropriate tracking-ID folder.
- New `userAgent` param for setting user-agent in API requests.
- Fixes an issue where chrome wasn't being closed in rare cases.

## [1.30.0](https://github.com/browserless/chrome/compare/v1.29.1...v1.30.0)

- Dependency Updates.
- Updates to Node 13 for speed and memory improvements.
- browserless/base@1.4.0

## [1.29.1](https://github.com/browserless/chrome/compare/v1.29.0...v1.29.1)

- Dependency Updates.
- Fixes how deploy script determines errors when running child commands.
- Fixes issues when many selenium sessions can potentially fill up disk space.

## [1.29.0](https://github.com/browserless/chrome/compare/v1.28.0...v1.29.0)

- Dependency updates.
- Uses `pipe`'s for most API calls and other internal endpoints for faster/better throughput. Works only for `headless` API/puppeteer calls.
- Allows custom lighthouse configs via POST `config` property.
- Patches vm2.
- Before hooks no longer end requests forcefully -- external hooks must manually end the request/sockets themselves.
- Properly passes socket errors to the error handler/webhook

## [1.28.0](https://github.com/browserless/chrome/compare/v1.27.0...v1.28.0)

- Dependency updates.
- Sets a system-default font of Ubuntu for most sites that use `system-ui` in their font declarations.
- Fixes health-check failure webhooks.
- New `PROXY_HOST`, `PROXY_PORT` and `PROXY_SSL` for external load-balancers. [See docsite for more info](https://www.browserless.io/docs/docker.html#using-a-proxy).
- Moves over to GH actions over Travis for CI.

## [1.27.0](https://github.com/browserless/chrome/compare/v1.26.1...v1.27.0)

- Dependency updates.
- New `manipulate` params for screenshots, allowing for resizing, flipping and more.
- Better tracking of chrome-process for cleanup of zombied sessions.

## [1.26.1](https://github.com/browserless/chrome/compare/v1.26.0...v1.26.1)

- Dependency updates.
- Added `git` as a dependency in dockerfile for git-based npm dependencies to work.
- Fixed an issue in `start.sh` so that errors bubble up properly and close the process.
- Bumps `browserless/base` to `1.2.0`.

## [1.26.0](https://github.com/browserless/chrome/compare/v1.25.0...v1.26.0)

- Dependency updates.
- Dropping pre-push hooks for speed.
- Consolidate all interfaces/types to a types.d.ts file.
- Fixes an issue where numerous chrome instances launch when prebooting.
- Fixes an issue where incoming requests don't use the pre-booted chrome instance.
- Uses `page.setViewport` when `--window-size` is set in params to help with screenshots not appearing properly (chromedriver only).
-

## [1.25.0](https://github.com/browserless/chrome/compare/v1.24.0...v1.25.0)

- Dependency updates.
- Stricter build-time arguments for chromium and chromedriver assets.
- Better XVFB functionality.
- New parameters for most API's, `addScriptTag` and `addStyleTag`, accepting an array of scripts/styles respectively.
- Drop support for `puppeteer@1.17.0`.
- Proper support for parsing `ignoreDefaultArgs` query-parameters.

## [1.24.0](https://github.com/browserless/chrome/compare/v1.23.1...v1.24.0)

- Dependency updates.
- Bugfix on our debugger's play button being off-center.
- Fixes driver.close() calls not cleaning the browser.
- New `/GET` option for most our APIs. Stringify your JSON and add a ?body=YOUR-JSON with a /GET call to most of our functions! Requires `ENABLE_API_GET=true` in you docker env variables.
- WebSocket (Socket) exception handling and logging.
- More integration and unit tests added.

## [1.23.1](https://github.com/browserless/chrome/compare/v1.23.0...v1.23.1)

- Fixes an issue in chromedriver where commands would hang.
- Fixes an issue in chromedriver sessions not being removed properly.
- Fixes and pins the base image so that headful sessions work again.

## [1.23.0](https://github.com/browserless/chrome/compare/v1.22.0...v1.23.0)

- Dependency updates.
- Use `apt-get` to install `dumb-init`.
- Add a LANG arg in docker.
- New `setJavaScriptEnabled` property for REST APIs.
- Fixes an issue with `waitFor` functions in REST API calls.
- Fixes issues when PREBOOT_CHROME and KEEPALIVE are true.
- Updates protocol and host information in ad-blocking.

## [1.22.0](https://github.com/browserless/chrome/compare/v1.21.0...v1.22.0)

- Dependency updates.
- Removal of unnecessary '--disable-dev-shm-usage'
- Squelching of chromedriver's verbose args unless `DEBUG=*` is set.
- New `/kill/${id}` route for remotely killing a certain browser.
- Allowing of sub-child routes in workspaces.

## [1.21.0](https://github.com/browserless/chrome/compare/v1.20.0...v1.21.0)

- Dependency updates.
- New `viewport` property option for PDF endpoint.
- The `/stats` endpoint now runs in a separate process meaning it can be parallelized.
- Fixed a bug where hardware monitoring can cause the container to restart/crash.
- Fixes an issue with the file-chooser API not working in puppeteer.

## [1.20.0](https://github.com/browserless/chrome/compare/v1.19.0...v1.20.0)

- Dependency updates.
- New `/scrape` API!

## [1.19.0](https://github.com/browserless/chrome/compare/v1.18.0...v1.19.0)

- Dependency updates.
- Fixes chrome-stable's binary chromedriver.
- Move over to Node 12.
- Bugfix on width/height in the screencast API.
- Support for puppeteer@2.0.0.
- Fixed issues with the devtools JS files missing.
- Adds support for blacklisting routes in Docker.
- Consolidates hooks into a hooks module.
- Allows Selenium to specify download-paths and pausing via preferences.
- Fixes an issue in certain JSON-based CDP libraries.
- Function API's can now run incognito mode with a new Docker param.
-

## [1.18.0](https://github.com/browserless/chrome/compare/v1.17.0...v1.18.0)

- Dependency updates
- Better `IS_DOCKER` check for kubernetes.
- Updates to README.md, spelling fixes and Slack link.
- Fixes to debugger and larger code bodies.
- Removal of analytics in debugger.
- Screencast improvements and adding ability to set new options.
- New `waitFor` property in our APIs (content, pdf and screenshot).
- Don't allow file requests on the debugger for security reasons.
- Better metrics monitoring.
- `singleRun` mode in docker.
- New prometheus support!
- Fixing issues with keeping chrome alive (only closing once TTL is met).

## [1.17.0](https://github.com/browserless/chrome/compare/v1.16.0...v1.17.0)

- Dependency updates
- Splitting docker images into two repositories for faster builds and pulls
- Adding in external routing capabilities
- New error hook
- More/better types
- Updating `deviceScaleFactor` in API's for more granular control.
- Better chromedriver failure messages.

## [1.16.0](https://github.com/browserless/chrome/compare/v1.15.0...v1.16.0)

- Adding `ffmpeg` to the docker dependency list.
- Add `timecut` as a dependency for recording.
- Better logs on chrome PID's and closing forcefully.
- Fixed `DEFAULT_CHROME` => `DEFAULT_HEADLESS`.
- Fixed a bug where `xvfb` doesn't start in time.
- Use `SIGKILL` for killing chromedriver.
- `/json/version` now returns a `webSocketDebuggerUrl`.

## [1.15.0](https://github.com/browserless/chrome/compare/v1.14.1...v1.15.0)

- New `page` and `browser` hooks for docker images that `FROM` browserless.
- `bluebird` added as a module for `function` and other endpoints.
- More dependency updates.

## [1.14.1](https://github.com/browserless/chrome/compare/v1.14.0...v1.14.1)

- Bugfix when running multiple "headfull" sessions.
- Dependency updates.

## [1.14.0](https://github.com/browserless/chrome/compare/v1.13.0...v1.14.0)

- New `WORKSPACE_DELETE_EXPIRED` and `WORKSPACE_EXPIRE_DAYS` to auto-cleanup workspace dirs.
- README.md cleanup now that HTTPS is no longer required.
- Support for `~` in docker env parameters.
- More alignment with how chromedriver and puppeteer sessions get cleaned up.
- `/session` API now returns `browserWSEndpoint` and `browserId` properties for having multiple debuggers connected.
- Support for reconnecting(!!). When a `?keepalive=KEEP-ALIVE-IN-MS` is seen in the `puppeteer.connect` call we keep the browser active for that many ms after the debugger disconnects.
- New `/kill/all` route which closes _all_ actively running sessions.
- New internal scheduler module, making future things like cron-based jobs a possibility.
- Better internal types.

## [1.13.0](https://github.com/browserless/chrome/compare/v1.12.0...v1.13.0)

- A minor refactor to consolidate calls to `url.parse` for performance gains.
- Introduces a per-session based timeout that overrides the global timeout.
- Consolidates authorization checks to remove duplication.
- Moves more types into their backing modules in order to better consolidate files.

## [1.12.0](https://github.com/browserless/chrome/compare/v1.11.0...v1.12.0)

- Set's a non-conflicting `WORKSPACE_DIR` and `DEFAULT_USER_DATA_DIR` in docker by default.
- Drops support for puppeteer `1.15.0` and adds `1.19.0`.
- Web-based debugger now sends cookies for docker deployments that are secure.

## [1.11.0](https://github.com/browserless/chrome/compare/v1.10.0...v1.11.0)

- Live debugger is now self-hosted, no more enforced https though it's still recommended.
- Consolidated build steps.
- Using the same chromedriver binary that matches the puppeteer's bundled chromium.
- Introducing `trackingId` workflows.
- Fixing unused export's, removing extraneous internal methods.
- `/workspace` API now returns sub-files and scopes sessions by `trackingId` when present.
- Support for `/json/new` protocol.
- Dependency updates.

## [1.10.0](https://github.com/browserless/chrome/compare/v1.9.0...v1.10.0)

- Dropped support for puppeteer `1.9.0 => 1.14.0`.
- Added support for puppeteer `1.16.0 => 1.18.0`.
- A version of chromedriver is now installed to perfectly match the version of puppeteer's chromium.
- In dev, chromedriver now uses the puppeteer version of chromium.
- Defaulted most ENV-variables in docker to sensible defaults.
- New `rotate` feature for PDF endpoint: `{ rotate: 90 }` => rotate left 90 degrees.
- Support for `browserless.token` in the docker image.
- puppeteer integration now returns semantic HTTP codes for certain errors (`400`, `403` and `429`).
- Support for chromedriver's move to the W3C spec 'goog:chromeOptions'.
- The debugger now filters out `about:blank` pages, and includes sessions by Selenium.
- Workspace support for selenium-based integrations.

## [1.9.0](https://github.com/browserless/chrome/compare/v1.8.0...v1.9.0)

- Better handling of browser/socket closing in puppeteer integrations.
- Numerous screencast fixes.
- Moved all GH links to new repo location.
- Dep updates.

## [1.8.0](https://github.com/browserless/chrome/compare/v1.7.0...v1.8.0)

- Better windows dev experience.
- Indian font support.
- Video capture now supports audio and browser width/height.
- Dependency updates.
- DEFAULT env variables for launching pre-booted Chrome.

## 1.7.0

- Dep updates
- New `?blockAds` query-parameter for disabling 3rd-party ad calls.

## 1.6.0

- New `authenticate` and `setExtraHTTPHeaders` params for the `content`, `pdf`, and `screenshot` APIs. Useful for using proxies in our REST APIs.
- Fixed a bunch of bugs inside of the webdriver integration, making it more REST-ful.
- Updated dependencies inside of Chromedriver.
- New `DISABLE_AUTO_SET_DOWNLOAD_BEHAVIOR` for mitigating errors in puppeteer < 1.15.0.
- Bumped Puppeteer to 1.15.0.

## 1.5.0

- New `/session` API (and accompanying routes) for display/viewing active sesions in a remote debugger(!).
- New `?pause` query-param for pausing sessions prior to running them (useful for the live debug viewer).
- The browserless debugger now exposes links to these debug pages via the sidebar.
- New Debugger page can be disabled via the `ENABLE_DEBUG_VIEWER=false` environment variable flag.
- Move to use `node@10`.
- No more `no-implicit-any`'s inside the codebase.

## 1.4.0

- During connection, we now set the download dir of REST and puppeteer sessions. Cloud users and docker users no longer have to manually set this field, and the `/workspace` API references it as well!

## 1.3.1

## Fixes

- New deploy.js file to do deployments "on-prem"
- Updated new builds for puppeteer 1.12.2 and 1.13.0
- Fixes an issues in CORS handling

## 1.3.0

## Minor changes

- The `screenshot`, `function`, `pdf`, and `content` API's now accept new content-types for easier POSTing of small payloads (see docsite).
- The `screencast` API can now start/stop recording programmatically via a `startScreencast` and `stopScreencast` params (see docsite).
- New `external` dir for injecting custom `before` and `after` hooks in external docker builds.
- A new `timeout` query-option for session-based timeouts vs using the global one.
- New `requestInterceptors` for injection custom request behavior.

## Fixes

- Numerous default fixes in the APIs.
- Stray consoles removed :)
- Consolidated download behavior in `screencast` and `download` APIs

## 1.2.0

## Minor Changes

- New `requestInterceptors` for the /screenshot API, [allowing you to mock data in response to a request](https://github.com/browserless/chrome/pull/119).
- Code debugger now transmits code over-the-wire via cookies to avoid URL max-length issues.
- Now supports cookie-based authentication via a `browserless_token=TOKEN;` cookie.

## Fixes

- [Comments in the debugger won't break it.](https://github.com/browserless/chrome/issues/118)
- Requests that are rejected due to auth reasons aren't logged in stats.

## 1.1.0

With 1.1.0 we offer a refined way of dealing with both downloads and uploads. Both use-cases are tightly coupled to the file-system, and can leave you scratching your head as to what's going one. For more information and detailed documentation, please refer to our doc-site at https://www.browserless.io/

## Minor Changes

- New `WORKSPACE_DIR` variable for controlling where browserless stores files and uploads.
- New `/workspace` API for doing RESTful operations on the downloads/uploads file-system.
- New `/download` API for running a puppeteer-script, and responding with the resulting downloaded file.

## Internal Changes

- Moved routes out of the browserless module and into their own file/module.
- Renamed the `browserless-web-service` module to just `browserless` for simplicity.
- Moved the `DOWNLOAD_DIR` to `WORKSPACE_DIR` since it handles both uploads and downloads.

## 1.0.0

🥁 -- Stable version 1.0 is here! While this doesn't include major functionality changes, it _does_ change how the docker builds are generated going forward. The versioning will now contain two pieces of crucial information: the version of the _browserless_ service + the version of Chrome under-the-hood. For instance `1.2.3-puppeteer-1.10.0` is browserless at `1.2.3`, exposing puppeteer at `1.10.0`.

Similar to how NodeJS itself does docker releases, we'll now provide releases in 3 distinct ways:

- An _immutable_, pinned version release: `1.0.0-puppeteer-1.11.0`
- A mutable minor version release: `1.1-puppeteer-1.12.0`
- A mutable major version release: `1-puppeteer-1.9.0`

For production deployments, we recommend using _pinned_ version releases as they won't change once released. The mutable minor/major releases will receive on-going updates whenever we do changes that are bug-fixes or feature release. Even with the best intentions it's possible that instability can be introduced with these mutable images, hence why recommend the pinned version releases.

Finally, we'll continue to ship support for the last 5 minor versions of Puppeteer + the Google Chrome (stable). Old images will remain, but newer versions of browserless won't be included.

We'll continue to keep this changelog up-to-date anytime we do docker releases.

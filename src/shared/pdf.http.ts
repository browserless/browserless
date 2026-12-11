import {
  APITags,
  BadRequest,
  BrowserHTTPRoute,
  BrowserInstance,
  BrowserlessRoutes,
  CDPLaunchOptions,
  ChromiumCDP,
  HTTPRoutes,
  Logger,
  Methods,
  Request,
  SystemQueryParameters,
  UnwrapPromise,
  WaitForEventOptions,
  WaitForFunctionOptions,
  WaitForSelectorOptions,
  assertNavigationAllowed,
  bestAttempt,
  bestAttemptCatch,
  contentTypes,
  dedent,
  isBase64Encoded,
  noop,
  redactSensitiveBodyFields,
  rejectRequestPattern,
  rejectResourceTypes,
  requestInterceptors,
  sleep,
  toSetContentOptions,
  waitForEvent as waitForEvt,
  waitForFunction as waitForFn,
} from '@browserless.io/browserless';
import { Page } from 'puppeteer-core';
import { ServerResponse } from 'http';
import { validateJavaScriptOptions } from './javascript-options.js';

export interface BodySchema {
  addScriptTag?: Array<Parameters<Page['addScriptTag']>[0]>;
  addStyleTag?: Array<Parameters<Page['addStyleTag']>[0]>;
  authenticate?: Parameters<Page['authenticate']>[0];
  bestAttempt?: bestAttempt;
  cookies?: Array<Parameters<Page['setCookie']>[0]>;
  emulateMediaType?: Parameters<Page['emulateMediaType']>[0];
  gotoOptions?: Parameters<Page['goto']>[1];
  html?: Parameters<Page['setContent']>[0];
  options?: Parameters<Page['pdf']>[0] & {
    fullPage?: boolean;
  };
  rejectRequestPattern?: rejectRequestPattern[];
  rejectResourceTypes?: rejectResourceTypes[];
  requestInterceptors?: Array<requestInterceptors>;
  setExtraHTTPHeaders?: { [key: string]: string };
  setJavaScriptEnabled?: boolean;
  url?: Parameters<Page['goto']>[0];
  userAgent?: Parameters<Page['setUserAgent']>[0];
  viewport?: Parameters<Page['setViewport']>[0];
  waitForEvent?: WaitForEventOptions;
  waitForFunction?: WaitForFunctionOptions;
  waitForSelector?: WaitForSelectorOptions;
  waitForTimeout?: number;
}

export interface QuerySchema extends SystemQueryParameters {
  launch?: CDPLaunchOptions | string;
}

/**
 * Responds with an application/pdf content-type and a binary PDF
 */
export type ResponseSchema = string;

export default class ChromiumPDFPostRoute extends BrowserHTTPRoute {
  name = BrowserlessRoutes.ChromiumPDFPostRoute;
  accepts = [contentTypes.json];
  auth = true;
  browser = ChromiumCDP;
  concurrency = true;
  contentTypes = [contentTypes.pdf];
  description = dedent(`
    A JSON-based API for getting a PDF binary from either a supplied
    "url" or "html" payload in your request. Many options exist for
    injecting cookies, request interceptors, user-agents and waiting for
    selectors, timers and more.
  `);
  method = Methods.post;
  path = [HTTPRoutes.chromiumPdf, HTTPRoutes.pdf];
  tags = [APITags.browserAPI];
  async handler(
    req: Request,
    res: ServerResponse,
    logger: Logger,
    browser: BrowserInstance,
  ): Promise<void> {
    logger.debug(
      'PDF API invoked with body:',
      redactSensitiveBodyFields(req.body),
    );
    const contentType =
      !req.headers.accept || req.headers.accept?.includes('*')
        ? 'application/pdf'
        : req.headers.accept;

    if (!req.body) {
      throw new BadRequest(`Couldn't parse JSON body`);
    }

    validateJavaScriptOptions(req.body as BodySchema);
    res.setHeader('Content-Type', contentType);

    const {
      url,
      gotoOptions,
      authenticate,
      html,
      addScriptTag = [],
      addStyleTag = [],
      cookies = [],
      emulateMediaType,
      rejectRequestPattern = [],
      requestInterceptors = [],
      rejectResourceTypes = [],
      options,
      setExtraHTTPHeaders,
      setJavaScriptEnabled,
      userAgent,
      viewport,
      waitForEvent,
      waitForFunction,
      waitForSelector,
      waitForTimeout,
      bestAttempt = false,
    } = req.body as BodySchema;

    const content = url || html;

    if (!content) {
      throw new BadRequest(`One of "url" or "html" properties are required.`);
    }

    if (options?.fullPage && (options?.height || options?.format)) {
      throw new BadRequest(
        `"fullPage" option cannot be used with "height" or "format" options.`,
      );
    }

    const config = browser.getConfig();
    assertNavigationAllowed(
      url,
      config.getBlockedURLPatterns(),
      config.getBlockedNetworkRanges(),
    );

    const page = (await browser.newPage()) as UnwrapPromise<
      ReturnType<ChromiumCDP['newPage']>
    >;

    // Close the page on every exit path — a throw below (bad selector,
    // navigation failure, timeout) must not leak the page into a
    // keep-alive browser.
    try {
      if (emulateMediaType) {
        await page.emulateMediaType(emulateMediaType);
      }

      if (cookies.length) {
        await page.setCookie(...cookies);
      }

      if (viewport) {
        await page.setViewport(viewport);
      }

      if (userAgent) {
        await page.setUserAgent(userAgent);
      }

      if (authenticate) {
        await page.authenticate(authenticate);
      }

      if (setExtraHTTPHeaders) {
        await page.setExtraHTTPHeaders(setExtraHTTPHeaders);
      }

      if (typeof setJavaScriptEnabled === 'boolean') {
        await page.setJavaScriptEnabled(setJavaScriptEnabled);
      }

      if (
        rejectRequestPattern.length ||
        requestInterceptors.length ||
        rejectResourceTypes.length
      ) {
        await page.setRequestInterception(true);

        page.on('request', (req) => {
          if (
            !!rejectRequestPattern.find((pattern) =>
              req.url().match(pattern),
            ) ||
            rejectResourceTypes.includes(req.resourceType())
          ) {
            logger.debug(`Aborting request ${req.method()}: ${req.url()}`);
            return req.abort();
          }
          const interceptor = requestInterceptors.find((r) =>
            req.url().match(r.pattern),
          );
          if (interceptor) {
            return req.respond({
              ...interceptor.response,
              body: interceptor.response.body
                ? isBase64Encoded(interceptor.response.body as string)
                  ? Buffer.from(interceptor.response.body, 'base64')
                  : interceptor.response.body
                : undefined,
            });
          }
          return req.continue();
        });
      }

      const gotoResponse = url
        ? await page
            .goto(content, gotoOptions)
            .catch(bestAttemptCatch(bestAttempt))
        : await page
            .setContent(content, toSetContentOptions(gotoOptions))
            .catch(bestAttemptCatch(bestAttempt));

      if (addStyleTag.length) {
        for (const tag in addStyleTag) {
          await page.addStyleTag(addStyleTag[tag]);
        }
      }

      if (addScriptTag.length) {
        for (const tag in addScriptTag) {
          await page.addScriptTag(addScriptTag[tag]);
        }
      }

      if (waitForTimeout) {
        await sleep(waitForTimeout).catch(bestAttemptCatch(bestAttempt));
      }

      if (waitForFunction) {
        await waitForFn(page, waitForFunction).catch(
          bestAttemptCatch(bestAttempt),
        );
      }

      if (waitForSelector) {
        const { selector, hidden, timeout, visible } = waitForSelector;
        await page
          .waitForSelector(selector, { hidden, timeout, visible })
          .catch(bestAttemptCatch(bestAttempt));
      }

      if (waitForEvent) {
        await waitForEvt(page, waitForEvent).catch(
          bestAttemptCatch(bestAttempt),
        );
      }

      const headers = {
        'X-Response-Code': gotoResponse?.status(),
        'X-Response-IP': gotoResponse?.remoteAddress().ip,
        'X-Response-Port': gotoResponse?.remoteAddress().port,
        'X-Response-Status': gotoResponse?.statusText(),
        'X-Response-URL': gotoResponse?.url().substring(0, 1000),
      };

      for (const [key, value] of Object.entries(headers)) {
        if (value !== undefined) {
          res.setHeader(key, value);
        }
      }

      if (options?.fullPage) {
        const height = await page
          .evaluate(() => {
            const body = document.body;
            const html = document.documentElement;

            return Math.max(
              body.scrollHeight,
              body.offsetHeight,
              html.clientHeight,
              html.scrollHeight,
              html.offsetHeight,
            );
          })
          .catch((e) => {
            logger.warn('Failed to evaluate page height:', e);
            return 480; // default Puppeteer viewport height
          });
        options.height = height;
      }

      const pdfStream = await page.createPDFStream(options);
      const writableStream = new WritableStream({
        write(chunk) {
          res.write(chunk);
        },
        close() {
          if (!res.writableEnded) {
            res.end();
          }
        },
      });
      await pdfStream.pipeTo(writableStream);

      logger.debug('PDF API request completed');
    } finally {
      page.removeAllListeners();
      // Await teardown: returning while Target.closeTarget is still in
      // flight races the browser shutdown in BrowserManager.complete(),
      // stranding targets and forcing SIGKILL escalation on every request.
      // Under sequential load (e.g. repeated /chromium/pdf calls) the
      // overlapping teardowns compound into the progressive slowdown
      // reported in #5386.
      await page.close().catch(noop);
    }
  }
}

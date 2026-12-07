import {
  APITags,
  BadRequest,
  BrowserHTTPRoute,
  BrowserInstance,
  BrowserlessRoutes,
  CDPLaunchOptions,
  ChromiumCDP,
  HTTPRoutes,
  InBoundRequest,
  Logger,
  Methods,
  OutBoundRequest,
  Request,
  ScrapeDebugOptions,
  ScrapeElementSelector,
  SystemQueryParameters,
  Timeout,
  UnwrapPromise,
  WaitForEventOptions,
  WaitForFunctionOptions,
  WaitForSelectorOptions,
  assertNavigationAllowed,
  bestAttempt,
  bestAttemptCatch,
  contentTypes,
  debugScreenshotOpts,
  dedent,
  isBase64Encoded,
  jsonResponse,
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
import { Cookie, Page } from 'puppeteer-core';
import { ServerResponse } from 'http';
import { validateJavaScriptOptions } from './javascript-options.js';
import { validateTagOptions } from './tag-options.js';

export interface BodySchema {
  addScriptTag?: Array<Omit<Parameters<Page['addScriptTag']>[0], 'path'>>;
  addStyleTag?: Array<Omit<Parameters<Page['addStyleTag']>[0], 'path'>>;
  authenticate?: Parameters<Page['authenticate']>[0];
  bestAttempt?: bestAttempt;
  cookies?: Array<Parameters<Page['setCookie']>[0]>;
  debugOpts?: ScrapeDebugOptions;
  elements: Array<ScrapeElementSelector>;
  emulateMediaType?: Parameters<Page['emulateMediaType']>[0];
  gotoOptions?: Parameters<Page['goto']>[1];
  html?: Parameters<Page['setContent']>[0];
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

export type QuerySchema = SystemQueryParameters & {
  launch?: CDPLaunchOptions | string;
};

/**
 * The JSON response body
 */
export interface ResponseSchema {
  data:
    | {
        results: {
          /**
           * A list of HTML attributes of the element
           */
          attributes: {
            /**
             * The name of the HTML attribute for the element
             */
            name: string;

            /**
             * The value of the HTML attribute for the element
             */
            value: string;
          }[];

          /**
           * The height the element
           */
          height: number;

          /**
           * The HTML the element
           */
          html: string;

          /**
           * The amount of pixels from the left of the page
           */
          left: number;

          /**
           * The text the element
           */
          text: string;

          /**
           * The amount of pixels from the top of the page
           */
          top: number;

          /**
           * The width the element
           */
          width: number;
        }[];

        /**
         * The DOM selector of the element
         */
        selector: string;
      }[]
    | null;

  /**
   * When debugOpts options are present, results are here
   */
  debug: {
    /**
     * A list of console messages from the browser
     */
    console: string[];

    /**
     * List of cookies for the site or null
     */
    cookies: Cookie[] | null;

    /**
     * The HTML string of the website or null
     */
    html: string | null;

    network: {
      inbound: InBoundRequest[];
      outbound: OutBoundRequest[];
    };
    /**
     * A base64-encoded string of the site or null
     */
    screenshot: string | null;
  } | null;
}

const scrape = (elements: ScrapeElementSelector[]) => {
  return elements.map(({ selector }) => {
    const $els = [...document.querySelectorAll(selector)] as HTMLElement[];
    return {
      results: $els.map(($el) => {
        const rect = $el.getBoundingClientRect();
        return {
          attributes: [...$el.attributes].map((attr) => ({
            name: attr.name,
            value: attr.value,
          })),
          height: $el.offsetHeight,
          html: $el.innerHTML,
          left: rect.left,
          text: $el.innerText,
          top: rect.top,
          width: $el.offsetWidth,
        };
      }),
      selector,
    };
  });
};

export default class ChromiumScrapePostRoute extends BrowserHTTPRoute {
  name = BrowserlessRoutes.ChromiumScrapePostRoute;
  accepts = [contentTypes.json];
  auth = true;
  browser = ChromiumCDP;
  concurrency = true;
  contentTypes = [contentTypes.json];
  description = dedent(`
    A JSON-based API that returns text, html, and meta-data from a given list of selectors.
    Debugging information is available by sending in the appropriate flags in the "debugOpts"
    property. Responds with an array of JSON objects.
  `);
  method = Methods.post;
  path = [HTTPRoutes.chromiumScrape, HTTPRoutes.scrape];
  tags = [APITags.browserAPI];
  async handler(
    req: Request,
    res: ServerResponse,
    logger: Logger,
    browser: BrowserInstance,
  ) {
    logger.debug(
      'Scrape API invoked with body:',
      redactSensitiveBodyFields(req.body),
    );
    const contentType =
      !req.headers.accept || req.headers.accept?.includes('*')
        ? contentTypes.html
        : req.headers.accept;

    if (!req.body) {
      throw new BadRequest(`Couldn't parse JSON body`);
    }

    validateJavaScriptOptions(req.body as BodySchema);
    res.setHeader('Content-Type', contentType);

    const {
      bestAttempt = false,
      url,
      gotoOptions,
      authenticate,
      addScriptTag = [],
      addStyleTag = [],
      cookies = [],
      debugOpts,
      elements,
      emulateMediaType,
      html,
      rejectRequestPattern = [],
      requestInterceptors = [],
      rejectResourceTypes = [],
      setExtraHTTPHeaders,
      setJavaScriptEnabled,
      userAgent,
      viewport,
      waitForTimeout,
      waitForFunction,
      waitForSelector,
      waitForEvent,
    } = req.body as BodySchema;

    const content = url || html;

    if (!content) {
      throw new BadRequest(`One of "url" or "html" properties are required.`);
    }

    const config = browser.getConfig();
    assertNavigationAllowed(
      url,
      config.getBlockedURLPatterns(),
      config.getBlockedNetworkRanges(),
    );
    validateTagOptions({ addScriptTag, addStyleTag, html, url }, config);

    const page = (await browser.newPage()) as UnwrapPromise<
      ReturnType<ChromiumCDP['newPage']>
    >;
    const messages: string[] = [];
    const outbound: OutBoundRequest[] = [];
    const inbound: InBoundRequest[] = [];

    // Close the page on every exit path — a throw below (evaluate timeout,
    // navigation failure) must not leak the page into a keep-alive browser.
    try {
      if (debugOpts?.console) {
        page.on('console', (msg) => messages.push(msg.text()));
      }

      if (debugOpts?.network) {
        page.setRequestInterception(true);

        page.on('request', (req) => {
          outbound.push({
            headers: req.headers(),
            method: req.method(),
            url: req.url(),
          });
          if (!(
            rejectRequestPattern.length ||
            requestInterceptors.length ||
            rejectResourceTypes.length
          )) {
            req.continue();
          }
        });

        page.on('response', (res) => {
          inbound.push({
            headers: res.headers(),
            status: res.status(),
            url: res.url(),
          });
        });
      }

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
            rejectResourceTypes.includes(req.resourceType()) ||
            !!rejectRequestPattern.find((pattern) => req.url().match(pattern))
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

      // Scrape treats zero as an immediate deadline, not Puppeteer's unlimited wait.
      const selectors = elements.map(({ selector, timeout = 30000 }) =>
        page
          .waitForSelector(selector, { timeout: Math.max(1, timeout) })
          .catch((error) => {
            if (error.name === 'TimeoutError') {
              throw new Timeout(`Timed out waiting for selector "${selector}"`);
            }
            throw error;
          }),
      );
      if (bestAttempt) {
        const results = await Promise.allSettled(selectors);
        for (const [index, result] of results.entries()) {
          if (result.status === 'rejected') {
            await page.evaluate(
              (message) => console.warn(message),
              `Selector "${elements[index].selector}" failed: ${result.reason.message}`,
            );
          }
        }
      } else {
        await Promise.all(selectors);
      }
      const data = await page.evaluate(scrape, elements);

      const [debugHTML, screenshot, pageCookies] = await Promise.all([
        debugOpts?.html ? (page.content() as Promise<string>) : null,
        debugOpts?.screenshot
          ? (page.screenshot(debugScreenshotOpts) as unknown as Promise<string>)
          : null,
        debugOpts?.cookies ? page.cookies() : null,
      ]);

      const debugData = debugOpts
        ? {
            console: messages,
            cookies: pageCookies,
            html: debugHTML,
            network: {
              inbound,
              outbound,
            },
            screenshot,
          }
        : null;

      const response: ResponseSchema = {
        data,
        debug: debugData,
      };

      logger.debug('Scrape API request completed');

      return jsonResponse(res, 200, response, false);
    } finally {
      page.removeAllListeners();
      page.close().catch(noop);
    }
  }
}

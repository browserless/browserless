import {
  type Logger,
  isBase64Encoded,
  type rejectResourceTypes,
  type requestInterceptors,
} from '@browserless.io/browserless';
import {
  compileRegex,
  interceptionBudget,
  validateRegexInput,
} from '../bql/patterns.js';
import type { HTTPRequest } from 'puppeteer-core';

export function createRequestHandler(
  logger: Logger,
  rejectPatterns: string[],
  interceptors: requestInterceptors[],
  rejectTypes: rejectResourceTypes[],
) {
  if (!rejectPatterns.length && !interceptors.length && !rejectTypes.length)
    return;

  // An empty pattern ends matching, but the input limit still applies after it.
  const empty = rejectPatterns.indexOf('');
  if (empty !== -1) rejectPatterns.slice(empty + 1).forEach(validateRegexInput);
  const rejected = rejectPatterns
    .slice(0, empty === -1 ? undefined : empty)
    .map((pattern) => compileRegex(pattern, 'javascript'));
  const responses = interceptors.map(({ pattern, response }) => ({
    pattern: compileRegex(pattern, 'javascript'),
    response,
  }));
  const session = Symbol();

  return async (req: HTTPRequest): Promise<void> => {
    if (req.isInterceptResolutionHandled()) return;
    const url = req.url();
    const budget = interceptionBudget(session, true);
    const abort = () => {
      if (req.isInterceptResolutionHandled()) return;
      logger.debug(`Aborting request ${req.method()}: ${url}`);
      return req.abort();
    };

    if (rejectTypes.includes(req.resourceType())) return abort();
    for (const pattern of rejected) {
      const matched = await pattern.test(url, budget);
      if (matched === true || matched === 'timed-out') return abort();
    }
    for (const { pattern, response } of responses) {
      const matched = await pattern.test(url, budget);
      if (matched === 'timed-out') return abort();
      if (matched === true) {
        if (req.isInterceptResolutionHandled()) return;
        const body = response.body || undefined;
        return req.respond({
          ...response,
          body:
            body && isBase64Encoded(body) ? Buffer.from(body, 'base64') : body,
        });
      }
    }
    if (!req.isInterceptResolutionHandled()) return req.continue();
  };
}

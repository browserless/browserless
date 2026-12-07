import {
  BadRequest,
  Config,
  assertNavigationAllowed,
} from '@browserless.io/browserless';

export interface TagOptionInput {
  content?: string;
  id?: string;
  path?: unknown;
  type?: string;
  url?: string;
}

const resolveTagUrl = (rawUrl: string, baseUrl?: string): string => {
  const cleaned = rawUrl.trim().replace(/[\x00-\x1f]/g, '');
  if (!baseUrl) return cleaned;

  try {
    return new URL(cleaned, baseUrl).href;
  } catch {
    return cleaned;
  }
};

const validateTagList = (
  tags: readonly TagOptionInput[] | undefined,
  fieldName: 'addScriptTag' | 'addStyleTag',
  config: Config,
  baseUrl?: string,
): void => {
  if (!tags?.length) return;

  const patterns = config.getBlockedURLPatterns();
  const ranges = config.getBlockedNetworkRanges();
  const selfHosts = config.getSelfNavigationHosts();

  for (const tag of tags) {
    if (!tag || typeof tag !== 'object') continue;

    if (Object.hasOwn(tag, 'path') && tag.path !== undefined) {
      throw new BadRequest(`"path" option is not allowed in "${fieldName}".`);
    }

    if (typeof tag.url === 'string') {
      const targetUrl = resolveTagUrl(tag.url, baseUrl);
      assertNavigationAllowed(targetUrl, patterns, ranges, selfHosts);
    }
  }
};

/**
 * Rejects server-local `path` options (which Puppeteer reads directly from the
 * server filesystem via `fs.readFile`) and enforces URL/network blocklists on
 * `url` entries in `addScriptTag` and `addStyleTag` (resolving relative URLs
 * against the document `url` when present).
 */
export const validateTagOptions = (
  body: {
    addScriptTag?: readonly TagOptionInput[];
    addStyleTag?: readonly TagOptionInput[];
    url?: string;
  },
  config: Config,
): void => {
  validateTagList(body.addStyleTag, 'addStyleTag', config, body.url);
  validateTagList(body.addScriptTag, 'addScriptTag', config, body.url);
};

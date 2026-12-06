import {
  BadRequest,
  Config,
  assertNavigationAllowed,
} from '@browserless.io/browserless';

export interface TagOptionInput {
  path?: unknown;
  url?: string;
}

const validateTagList = (
  tags: readonly TagOptionInput[] | undefined,
  fieldName: 'addScriptTag' | 'addStyleTag',
  config: Config,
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
      assertNavigationAllowed(tag.url, patterns, ranges, selfHosts);
    }
  }
};

/**
 * Rejects server-local `path` options (which Puppeteer reads directly from the
 * server filesystem via `fs.readFile`) and enforces URL/network blocklists on
 * `url` entries in `addScriptTag` and `addStyleTag`.
 */
export const validateTagOptions = (
  body: {
    addScriptTag?: readonly TagOptionInput[];
    addStyleTag?: readonly TagOptionInput[];
  },
  config: Config,
): void => {
  validateTagList(body.addStyleTag, 'addStyleTag', config);
  validateTagList(body.addScriptTag, 'addScriptTag', config);
};

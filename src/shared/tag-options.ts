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

const ASCII_NAMED_ENTITIES: Readonly<Record<string, string>> = {
  Tab: '\t',
  NewLine: '\n',
  excl: '!',
  quot: '"',
  QUOT: '"',
  num: '#',
  dollar: '$',
  percnt: '%',
  amp: '&',
  AMP: '&',
  apos: "'",
  lpar: '(',
  rpar: ')',
  ast: '*',
  plus: '+',
  comma: ',',
  period: '.',
  sol: '/',
  colon: ':',
  semi: ';',
  lt: '<',
  LT: '<',
  equals: '=',
  gt: '>',
  GT: '>',
  quest: '?',
  commat: '@',
  lsqb: '[',
  lbrack: '[',
  bsol: '\\',
  rsqb: ']',
  rbrack: ']',
  Hat: '^',
  lowbar: '_',
  UnderBar: '_',
  grave: '`',
  DiacriticalGrave: '`',
  lcub: '{',
  lbrace: '{',
  verbar: '|',
  vert: '|',
  VerticalLine: '|',
  rcub: '}',
  rbrace: '}',
};

const LEGACY_NO_SEMI_ENTITIES = new Set(['amp', 'AMP', 'lt', 'LT', 'gt', 'GT', 'quot', 'QUOT']);

const safeCodePoint = (raw: string, code: number): string =>
  Number.isSafeInteger(code) && code >= 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : raw;

/**
 * Decodes HTML5 attribute character references (numeric hex/dec and all
 * ASCII-mapped named references such as `&period;`, `&sol;`, `&colon;`, etc.).
 */
const decodeHtmlAttributeEntities = (value: string): string =>
  value.replace(
    /&(?:#x([0-9a-f]+);?|#([0-9]+);?|([A-Za-z]+)(;?))(?=([^]|$))/g,
    (
      match,
      hex: string | undefined,
      dec: string | undefined,
      name: string | undefined,
      semi: string | undefined,
      nextChar: string,
    ) => {
      if (hex !== undefined) {
        return safeCodePoint(match, parseInt(hex, 16));
      }
      if (dec !== undefined) {
        return safeCodePoint(match, parseInt(dec, 10));
      }
      if (name !== undefined && Object.hasOwn(ASCII_NAMED_ENTITIES, name)) {
        if (semi === ';') {
          return ASCII_NAMED_ENTITIES[name];
        }
        // Per HTML5 attribute rules, legacy entities without `;` are only
        // decoded when not followed by ASCII alphanumeric or `=`.
        if (
          LEGACY_NO_SEMI_ENTITIES.has(name) &&
          !/^[A-Za-z0-9=]$/.test(nextChar)
        ) {
          return ASCII_NAMED_ENTITIES[name];
        }
      }
      return match;
    },
  );

const RAW_TEXT_ELEMENTS = new Set([
  'script',
  'style',
  'textarea',
  'title',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
]);

const isWhitespace = (ch: string): boolean =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';

const isAsciiAlpha = (ch: string): boolean =>
  (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');

const isTagNameChar = (ch: string): boolean =>
  isAsciiAlpha(ch) || (ch >= '0' && ch <= '9') || ch === '-' || ch === ':';

/**
 * Parses HTML with an HTML5-aware tokenizer to find the `href` of the first
 * applicable `<base>` element in tree order, ignoring comments, quoted
 * attribute text, `<template>` contents, and raw-text/RCDATA elements such as
 * `<textarea>`, `<title>`, `<script>`, `<style>`, `<iframe>`, `<xmp>`,
 * `<noembed>`, `<noframes>`, and `<plaintext>`.
 */
const extractBaseHref = (html: string): string | undefined => {
  const len = html.length;
  let i = 0;
  let templateDepth = 0;

  while (i < len) {
    const lt = html.indexOf('<', i);
    if (lt === -1) break;
    i = lt;

    // Comment: <!-- ... -->
    if (html.startsWith('<!--', i)) {
      const end = html.indexOf('-->', i + 4);
      if (end === -1) break;
      i = end + 3;
      continue;
    }

    // Doctype, CDATA, or processing instruction: <! ... > or <? ... >
    if (html[i + 1] === '!' || html[i + 1] === '?') {
      const end = html.indexOf('>', i + 2);
      if (end === -1) break;
      i = end + 1;
      continue;
    }

    // End tag: </tagName ... >
    if (html[i + 1] === '/') {
      let j = i + 2;
      while (j < len && isTagNameChar(html[j])) j++;
      const endTagName = html.slice(i + 2, j).toLowerCase();
      const close = html.indexOf('>', j);
      if (close === -1) break;
      if (endTagName === 'template' && templateDepth > 0) {
        templateDepth--;
      }
      i = close + 1;
      continue;
    }

    // Start tag: <tagName ... >
    if (i + 1 >= len || !isAsciiAlpha(html[i + 1])) {
      i++;
      continue;
    }

    let j = i + 1;
    while (j < len && isTagNameChar(html[j])) j++;
    const tagName = html.slice(i + 1, j).toLowerCase();

    let hrefValue: string | undefined;
    let selfClosing = false;

    // Parse attributes respecting quoted strings so `>` inside quotes does not
    // prematurely terminate the tag.
    while (j < len) {
      while (j < len && isWhitespace(html[j])) j++;
      if (j >= len) break;
      if (html[j] === '>') {
        j++;
        break;
      }
      if (html[j] === '/' && html[j + 1] === '>') {
        selfClosing = true;
        j += 2;
        break;
      }
      if (html[j] === '/') {
        j++;
        continue;
      }

      const nameStart = j;
      while (
        j < len &&
        !isWhitespace(html[j]) &&
        html[j] !== '=' &&
        html[j] !== '>' &&
        html[j] !== '/'
      ) {
        j++;
      }
      const attrName = html.slice(nameStart, j).toLowerCase();

      while (j < len && isWhitespace(html[j])) j++;
      let attrVal: string | undefined;
      if (j < len && html[j] === '=') {
        j++;
        while (j < len && isWhitespace(html[j])) j++;
        if (j < len && (html[j] === '"' || html[j] === "'")) {
          const quote = html[j++];
          const valStart = j;
          while (j < len && html[j] !== quote) j++;
          attrVal = html.slice(valStart, j);
          if (j < len) j++;
        } else {
          const valStart = j;
          while (j < len && !isWhitespace(html[j]) && html[j] !== '>') j++;
          attrVal = html.slice(valStart, j);
        }
      }

      if (
        tagName === 'base' &&
        attrName === 'href' &&
        hrefValue === undefined &&
        attrVal !== undefined
      ) {
        hrefValue = attrVal;
      }
    }

    i = j;

    if (tagName === 'plaintext') {
      break;
    }

    if (tagName === 'template' && !selfClosing) {
      templateDepth++;
      continue;
    }

    if (RAW_TEXT_ELEMENTS.has(tagName) && !selfClosing) {
      const closeRe = new RegExp(`</${tagName}(?:[\\s/>]|$)`, 'i');
      const match = closeRe.exec(html.slice(i));
      if (!match) break;
      const closeGt = html.indexOf('>', i + match.index + tagName.length + 2);
      if (closeGt === -1) break;
      i = closeGt + 1;
      continue;
    }

    if (tagName === 'base' && templateDepth === 0 && hrefValue !== undefined) {
      const decoded = decodeHtmlAttributeEntities(hrefValue).trim();
      if (decoded) return decoded;
    }
  }

  return undefined;
};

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
 * against `body.url` or the first applicable `<base href>` in `body.html`).
 */
export const validateTagOptions = (
  body: {
    addScriptTag?: readonly TagOptionInput[];
    addStyleTag?: readonly TagOptionInput[];
    html?: string;
    url?: string;
  },
  config: Config,
): void => {
  const baseUrl =
    body.url ||
    (typeof body.html === 'string' ? extractBaseHref(body.html) : undefined);
  validateTagList(body.addStyleTag, 'addStyleTag', config, baseUrl);
  validateTagList(body.addScriptTag, 'addScriptTag', config, baseUrl);
};

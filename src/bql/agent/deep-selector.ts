import { Protocol } from 'puppeteer-core';
import micromatch from 'micromatch';

import { isMatch } from '../../utils.js';

const isDeepSelector = (s: string) => s.startsWith('< ');

const attributePattern = /\[([\^\*\$a-zA-Z0-9_-]+)(?:="([^"]*)")?\]/gi;

// Walk each span once, including malformed input. Quoted closing brackets and
// escaped characters are literal; an unfinished span remains visible to validation.
function replaceAttributeSpans(
  selector: string,
  replace: (attribute: string) => string,
): string {
  const parts: string[] = [];
  let end = 0;
  let start = selector.indexOf('[');
  while (start !== -1) {
    let quote = '';
    let i = start + 1;
    for (; i < selector.length; i++) {
      const char = selector[i];
      if (char === '\\') {
        i++;
      } else if (quote) {
        if (char === quote) quote = '';
      } else if (char === '"' || char === "'" || char === '`') {
        quote = char;
      } else if (char === ']') {
        break;
      }
    }
    if (i >= selector.length) break;
    parts.push(
      selector.slice(end, start),
      replace(selector.slice(start, i + 1)),
    );
    end = i + 1;
    start = selector.indexOf('[', end);
  }
  parts.push(selector.slice(end));
  return parts.join('');
}

const escapeAttributePipes = (value: string) =>
  value.replace(/(\\*)\|/g, (pipe, backslashes: string) =>
    backslashes.length % 2 ? pipe : `${backslashes}\\|`,
  );

// Helper function to convert attribute array to object
export function dupleToObject(arr: string[]): Record<string, string | true>;
export function dupleToObject<T>(
  arr: string[],
  normalize: (val: string | undefined) => T,
): Record<string, T>;
export function dupleToObject<T>(
  arr: string[],
  normalize: (val: string | undefined) => T | string | true = (val) =>
    val === '' ? true : (val as string),
) {
  return arr.reduce<Record<string, T | string | true>>((acc, key, idx, src) => {
    if (idx % 2 === 0) {
      acc[key] = normalize(src[idx + 1]);
    }
    return acc;
  }, {});
}

type ParseResult = {
  urlPattern: string | null;
  selectors: Array<{
    tag: string | null;
    id: string | null;
    classes: string[];
    attributes: Record<string, string | boolean>;
  }>;
};

// Helper function to parse a single selector part
function parseSelectorPart(selector: string) {
  const syntax = replaceAttributeSpans(selector, () => ' ');
  selector = selector.replace(/\`|\'/gi, '"');
  const result = {
    tag: null as string | null,
    id: null as string | null,
    classes: [] as string[],
    attributes: {} as Record<string, string | boolean>,
  };

  // Match the tag name (e.g., "input", "button")
  const tagMatch = selector.match(/^[a-zA-Z][a-zA-Z0-9-]*/);
  result.tag = tagMatch ? tagMatch[0] : null;

  // Match the ID (e.g., "#foo")
  const idMatch = syntax.match(/#([a-zA-Z0-9_-]+)/);
  result.id = idMatch ? idMatch[1] : null;

  // Match classes (e.g., ".active.bar")
  const classMatches = [...syntax.matchAll(/\.([a-zA-Z0-9_-]+)/g)];
  result.classes = classMatches.map((match) => match[1]);

  // Match attributes (e.g., `[data-test-id="wow"]`)
  const attributeMatches = [...selector.matchAll(attributePattern)];

  for (const match of attributeMatches) {
    const attrName = match[1];
    const attrValue = match[2] || true;
    result.attributes[attrName.replace(/\^|\$|\*/gi, '')] = attrName.includes(
      '$',
    )
      ? `*${attrValue}`
      : attrName.includes('^')
        ? `${attrValue}*`
        : attrName.includes('*')
          ? `*${attrValue}*`
          : attrValue;
  }

  return result;
}

export function parse(selector: string): ParseResult {
  // Allow more CSS combinators and pseudo-classes while maintaining security
  const allowedCombinators = [' ', '>', '+', '~'];
  // Only disallow potentially dangerous characters that could lead to XSS or injection
  const disallowedCharacters = ['!', '@', '&', '|', 'javascript:', 'vbscript:'];

  if (!isDeepSelector(selector)) {
    throw new Error('Deep selectors must start with a "<" symbol');
  }

  // Find combinators outside attribute values, then slice the original text.
  const source = selector.slice(2);
  const syntax = replaceAttributeSpans(source, (value) =>
    '_'.repeat(value.length),
  );
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < syntax.length; i++) {
    if (!allowedCombinators.includes(syntax[i])) continue;
    if (start < i) parts.push(source.slice(start, i));
    start = i + 1;
  }
  if (start < source.length || parts.length === 0) {
    parts.push(source.slice(start));
  }

  // Extract URL pattern if present (first part should be a URL pattern, not a CSS selector)
  let urlPattern: string | null = null;
  let selectorParts: string[] = parts;

  // A URL pattern should contain typical URL characters like protocol, domain patterns, etc.
  // Only treat the first part as a URL pattern if it looks like a URL (contains :// or domain-like patterns)
  // and there are additional parts that would be the actual selectors
  if (
    parts.length > 1 &&
    (parts[0].includes('://') ||
      (parts[0].includes('*') && !parts[0].startsWith('.')))
  ) {
    urlPattern = parts[0];
    selectorParts = parts.slice(1);
  }

  // Validate each selector part for security
  for (const part of selectorParts) {
    const pseudoParts: string[] = [];
    // Attribute values are data, not pipe combinators or pseudo-classes.
    // Honor quoted closing brackets and escaped quotes when removing them.
    const syntax = replaceAttributeSpans(part, (attribute) => {
      // Only hide pseudo-class syntax if extraction retains the attribute.
      if (
        attribute.replace(/\`|\'/gi, '"').replace(attributePattern, '') !== ''
      ) {
        pseudoParts.push(...attribute.split(/(?=::?[a-zA-Z-])/).slice(1));
      }
      return '';
    });
    pseudoParts.push(...(syntax.match(/::?[^:]+/g) ?? []));

    // Keep the existing character checks on attribute values, except for pipes.
    const components = part.split(/(?=[.#])/);

    // Validate each component
    for (const component of components) {
      // Skip empty components
      if (!component) continue;

      // Check if it's a valid tag name, class, or ID
      const isValidComponent =
        /^[a-zA-Z][a-zA-Z0-9-]*$|^\.[a-zA-Z0-9_-]+$|^#[a-zA-Z0-9_-]+$/.test(
          component,
        );

      if (!isValidComponent) {
        // Check for disallowed characters only if the component isn't a valid selector part
        if (
          disallowedCharacters.some((char) =>
            (char === '|' ? syntax : component).toLowerCase().includes(char),
          )
        ) {
          throw new Error(
            `Un-allowed character found in selector part "${component}". Cannot use potentially dangerous characters: ${disallowedCharacters.join(', ')}`,
          );
        }
      }
    }

    // Then validate each pseudo-class
    for (const pseudo of pseudoParts) {
      // Allow common pseudo-classes and pseudo-elements, including those with parameters
      const allowedPseudo =
        /^::?(?:active|after|before|checked|disabled|empty|enabled|first-child|first-of-type|focus|hover|last-child|last-of-type|link|not|nth-child\(\d+\)|nth-last-child\(\d+\)|nth-last-of-type\(\d+\)|nth-of-type\(\d+\)|only-child|only-of-type|root|target|visited)$/;

      // Special case for nth-child and similar with parameters
      const pseudoName = pseudo.split('(')[0];
      const allowedPseudoNames = [
        'nth-child',
        'nth-last-child',
        'nth-last-of-type',
        'nth-of-type',
        'not',
      ];

      if (allowedPseudoNames.includes(pseudoName)) {
        // Validate the parameter is a simple number
        const end = pseudo.lastIndexOf(')');
        const param = pseudo.slice(pseudoName.length + 1, end);
        if (end > pseudoName.length && /^\d+$/.test(param.trim())) {
          continue; // Valid nth-child with number parameter
        }
      }

      if (!allowedPseudo.test(pseudo)) {
        throw new Error(
          `Un-allowed pseudo-class/element found in selector: "${pseudo}"`,
        );
      }
    }
  }

  const selectors = selectorParts.map(parseSelectorPart);

  return {
    urlPattern,
    selectors,
  };
}

export function match(query: ParseResult, nodes: Protocol.DOM.Node[]) {
  const isIframeContext =
    query.urlPattern && query.urlPattern.includes('iframe');

  // Helper function to match a single node against a selector
  function matchNode(
    node: Protocol.DOM.Node,
    selector: ParseResult['selectors'][0],
  ): boolean {
    if (selector.tag && selector.tag !== node.nodeName.toLocaleLowerCase()) {
      return false;
    }

    if (
      !node.attributes &&
      (selector.id ||
        selector.classes.length ||
        Object.keys(selector.attributes).length)
    ) {
      return false;
    }

    const attributeHash = dupleToObject(node.attributes ?? []);

    if (selector.id && attributeHash.id !== selector.id) {
      return false;
    }

    if (
      selector.classes.length &&
      typeof attributeHash.class === 'string' &&
      !selector.classes.every((c) =>
        (attributeHash.class as string).includes(c),
      )
    ) {
      return false;
    }

    if (
      Object.keys(selector.attributes).length &&
      !Object.entries(selector.attributes).every(([key, value]) => {
        const val = attributeHash[key];
        if (val === undefined) {
          return false;
        }

        if (typeof val === 'boolean' || typeof value === 'boolean') {
          return val === value;
        }

        return (
          val === value ||
          micromatch.isMatch(val, escapeAttributePipes(value), {
            bash: true,
          })
        );
      })
    ) {
      return false;
    }

    return true;
  }

  // Helper function to get all child nodes of a given node, including children inside shadow roots
  // and document fragment nodes.
  // Shadow DOM children can have a parentId pointing to a shadow root node, or a document fragment node
  // instead of the host node, which we need to traverse to get the correct child node with
  // certain shadow DOM configurations.
  function getAllChildNodes(node: Protocol.DOM.Node): Protocol.DOM.Node[] {
    const children: Protocol.DOM.Node[] = [];

    const directChildren = nodes.filter((n) => n.parentId === node.nodeId);
    children.push(...directChildren);

    // Check if this node has shadow roots
    if (node.shadowRoots && node.shadowRoots.length > 0) {
      for (const shadowRoot of node.shadowRoots) {
        const shadowChildren = nodes.filter(
          (n) => n.parentId === shadowRoot.nodeId,
        );
        children.push(...shadowChildren);
      }
    }

    // Additionally, check for document fragment nodes that could be children of this node.
    if (node.shadowRoots && node.shadowRoots.length > 0) {
      // Build a Set of shadow root nodeIds for O(1) lookup, instead of O(n)
      const shadowRootIds = new Set(node.shadowRoots.map((sr) => sr.nodeId));

      const docFragments = nodes.filter(
        (n) =>
          n.nodeName === '#document-fragment' &&
          n.shadowRootType &&
          shadowRootIds.has(n.nodeId),
      );

      for (const shadowRootNode of docFragments) {
        const shadowChildren = nodes.filter(
          (n) => n.parentId === shadowRootNode.nodeId,
        );
        children.push(...shadowChildren);
      }
    }

    return children;
  }

  // Helper function to find a node that matches all selectors in sequence
  function findMatchingNode(
    currentNodes: Protocol.DOM.Node[],
    selectorIndex: number,
  ): Protocol.DOM.Node | null {
    if (selectorIndex >= query.selectors.length) {
      return null;
    }

    const currentSelector = query.selectors[selectorIndex];

    for (const node of currentNodes) {
      if (matchNode(node, currentSelector)) {
        if (selectorIndex === query.selectors.length - 1) {
          // This is the last selector, check iframe context if needed
          if (isIframeContext && query.urlPattern) {
            const parentFrame = findParentFrame(node, nodes);
            if (parentFrame) {
              const srcAttr = parentFrame.attributes?.find((attr) => {
                const [name] = attr.split('=');
                return name === 'src';
              });
              if (srcAttr) {
                const [, value] = srcAttr.split('=');
                if (!isMatch(value || '', query.urlPattern)) {
                  continue;
                }
              }
            }
          }
          return node;
        }

        const childNodes = getAllChildNodes(node);
        const nextMatch = findMatchingNode(childNodes, selectorIndex + 1);
        if (nextMatch) {
          return nextMatch;
        }
      }
    }

    return null;
  }

  return findMatchingNode(nodes, 0);
}

export function countMatches(
  query: ParseResult,
  nodes: Protocol.DOM.Node[],
): number {
  const isIframeContext =
    query.urlPattern && query.urlPattern.includes('iframe');

  const matchNode = (
    node: Protocol.DOM.Node,
    selector: ParseResult['selectors'][0],
  ): boolean => {
    if (selector.tag && selector.tag !== node.nodeName.toLocaleLowerCase()) {
      return false;
    }
    if (
      !node.attributes &&
      (selector.id ||
        selector.classes.length ||
        Object.keys(selector.attributes).length)
    ) {
      return false;
    }
    const attributeHash = dupleToObject(node.attributes ?? []);
    if (selector.id && attributeHash.id !== selector.id) return false;
    if (
      selector.classes.length &&
      typeof attributeHash.class === 'string' &&
      !selector.classes.every((c) =>
        (attributeHash.class as string).includes(c),
      )
    ) {
      return false;
    }
    return (
      !Object.keys(selector.attributes).length ||
      Object.entries(selector.attributes).every(([key, value]) => {
        const val = attributeHash[key];
        if (val === undefined) return false;
        if (typeof val === 'boolean' || typeof value === 'boolean') {
          return val === value;
        }
        return (
          val === value ||
          micromatch.isMatch(val, escapeAttributePipes(value), {
            bash: true,
          })
        );
      })
    );
  };

  const getAllChildNodes = (node: Protocol.DOM.Node): Protocol.DOM.Node[] => {
    const children = [...nodes.filter((n) => n.parentId === node.nodeId)];
    if (node.shadowRoots && node.shadowRoots.length > 0) {
      for (const shadowRoot of node.shadowRoots) {
        children.push(...nodes.filter((n) => n.parentId === shadowRoot.nodeId));
      }
      const shadowRootIds = new Set(node.shadowRoots.map((sr) => sr.nodeId));
      const docFragments = nodes.filter(
        (n) =>
          n.nodeName === '#document-fragment' &&
          n.shadowRootType &&
          shadowRootIds.has(n.nodeId),
      );
      for (const frag of docFragments) {
        children.push(...nodes.filter((n) => n.parentId === frag.nodeId));
      }
    }
    return children;
  };

  let count = 0;
  const walk = (
    currentNodes: Protocol.DOM.Node[],
    selectorIndex: number,
  ): void => {
    const currentSelector = query.selectors[selectorIndex];
    for (const node of currentNodes) {
      if (!matchNode(node, currentSelector)) continue;
      if (selectorIndex === query.selectors.length - 1) {
        if (isIframeContext && query.urlPattern) {
          // attributes is a flat [name, value, …] array — pair it, don't split
          // individual entries on '=' (they aren't "name=value" strings).
          const parentFrame = findParentFrame(node, nodes);
          const frameSrc = dupleToObject(parentFrame?.attributes ?? []).src;
          if (
            typeof frameSrc === 'string' &&
            !isMatch(frameSrc, query.urlPattern)
          )
            continue;
        }
        count++;
      } else {
        walk(getAllChildNodes(node), selectorIndex + 1);
      }
    }
  };
  walk(nodes, 0);
  return count;
}

// Helper function to find parent iframe of a node
function findParentFrame(
  node: Protocol.DOM.Node,
  nodes: Protocol.DOM.Node[],
): Protocol.DOM.Node | null {
  let current = node;
  while (current.parentId) {
    const parent = nodes.find((n) => n.nodeId === current.parentId);
    if (!parent) break;
    if (parent.nodeName.toLowerCase() === 'iframe') {
      return parent;
    }
    current = parent;
  }
  return null;
}

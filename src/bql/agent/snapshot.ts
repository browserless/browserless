/* eslint-disable @typescript-eslint/no-explicit-any -- The shared snapshot reader accepts both raw and flattened CDP node shapes. */
import { countMatches, dupleToObject, match, parse } from './deep-selector.js';
import { Connection } from 'puppeteer-core';

/** Attribute stamped on an element that has no unique CSS selector, so the
 *  click/hover path can target the exact node via `[data-bls-ref="<n>"]`. */
const REF_ATTRIBUTE = 'data-bls-ref';

// Framework-generated ids change on re-render.
const FRAMEWORK_ID = /(radix-|headlessui-|mui-[a-z]|«r|:r[0-9a-z]|_r_)/i;

/** A process-lifetime monotonic sequence for stamp values. The per-snapshot
 *  `ref` recycles from 0, and a stamp stays in the DOM until navigation, so a
 *  ref-valued stamp left by an earlier snapshot could collide with a new one on
 *  re-snapshot and resolve a click to the wrong node; a never-reused value cannot. */
let refStampSequence = 0;

export interface SnapshotElement {
  ref: number;
  role: string;
  name: string;
  selector: string;
  tag: string;
  autocomplete?: string;
  description?: string;
  value?: string;
  type?: string;
  placeholder?: string;
  id?: string;
  href?: string;
  formAction?: string;
  formMethod?: string;
  intentHint?: SnapshotIntentHint;
  disabled?: boolean;
  checked?: boolean;
  focused?: boolean;
  required?: boolean;
  ariaLabel?: string;
  frameId?: string;
  options?: string[];
}

export type SnapshotIntentHint = 'destructive' | 'signout' | 'signin' | 'reset';

export interface FrameInfo {
  frameId: string;
  url: string;
  crossOrigin: boolean;
}

export interface SnapshotResult {
  url: string;
  title: string;
  elements: SnapshotElement[];
  time: number;
  frames?: FrameInfo[];
}

export interface SnapshotParams {
  includeInformational?: boolean;
  maxElements?: number;
  deepSelectors?: boolean;
  /** Server-side transform for sanitized display text, before length limits. */
  transformText?: (text: string) => string;
}

const INTERACTIVE_ROLES = new Set([
  'button',
  'link',
  'textbox',
  'searchbox',
  'combobox',
  'listbox',
  'option',
  'checkbox',
  'radio',
  'switch',
  'tab',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'spinbutton',
  'slider',
  'treeitem',
]);

const INFORMATIONAL_ROLES = new Set([
  'heading',
  'img',
  'navigation',
  'main',
  'complementary',
  'banner',
  'contentinfo',
  'form',
  'region',
  'alert',
  'status',
  'dialog',
]);

const SKIP_ROLES = new Set([
  'generic',
  'none',
  'presentation',
  'StaticText',
  'InlineTextBox',
  'LineBreak',
  'paragraph',
  'Section',
  'Divider',
]);

export const escapeCSS = (value: unknown): string => {
  if (typeof value !== 'string') return '';
  return value.replace(/['\\]/g, '\\$&').replace(/\n/g, '\\n');
};

const normalizeString = (val: string | undefined): string => val ?? '';

function* selectorAttributes(
  tag: string,
  attrs: Record<string, string>,
  includeRefinementAttributes = false,
): Generator<string> {
  if (attrs['data-testid']) {
    yield `[data-testid='${escapeCSS(attrs['data-testid'])}']`;
  }
  if (attrs['data-test-id']) {
    yield `[data-test-id='${escapeCSS(attrs['data-test-id'])}']`;
  }

  if (
    attrs['name'] &&
    (includeRefinementAttributes ||
      ['input', 'select', 'textarea', 'button'].includes(tag))
  ) {
    yield `[name='${escapeCSS(attrs['name'])}']`;
  }

  // aria elements tend to be unique and stable
  if (attrs['aria-label']) {
    yield `[aria-label='${escapeCSS(attrs['aria-label'])}']`;
  }

  if ((includeRefinementAttributes || tag === 'a') && attrs['href']) {
    const full = attrs['href'];
    yield full.length > 80
      ? `[href^='${escapeCSS(full.substring(0, 80))}']`
      : `[href='${escapeCSS(full)}']`;
  }

  if (
    attrs['type'] &&
    (includeRefinementAttributes || ['input', 'button'].includes(tag))
  ) {
    yield `[type='${escapeCSS(attrs['type'])}']`;
  }

  if (attrs['role']) {
    yield `[role='${escapeCSS(attrs['role'])}']`;
  }

  if (includeRefinementAttributes) {
    for (const key of ['placeholder', 'value']) {
      if (attrs[key]) yield `[${key}='${escapeCSS(attrs[key])}']`;
    }
  }
}

// Build a selector for a Node, preferring handwritten unique ids.
export const buildSelector = (
  domNode: { localName?: string; nodeName?: string; attributes?: string[] },
  attrs: Record<string, string>,
  allIdCounts: Map<string, number>,
): string => {
  const tag = (domNode.localName || domNode.nodeName || '').toLowerCase();
  const id = attrs.id;
  if (id && (allIdCounts.get(id) ?? 0) <= 1 && !FRAMEWORK_ID.test(id)) {
    if (/^-?[a-z_][\w-]*$/i.test(id)) return `${tag}#${id}`;
    const escaped = id.replace(
      /['\\\n\r\f]/g,
      (c) => `\\${c.charCodeAt(0).toString(16)} `,
    );
    return `${tag}[id='${escaped}']`;
  }
  return tag + (selectorAttributes(tag, attrs).next().value ?? '');
};

const getNodeProperty = (
  node: any,
  field: 'name' | 'value' | 'description',
): string => {
  const prop = node[field];
  if (!prop) return '';
  // Handle both AXValue (number, boolean, string) and plain values (only string)
  const raw = typeof prop === 'object' ? prop.value : prop;
  if (raw === null || raw === undefined) return '';
  return typeof raw === 'string' ? raw : String(raw);
};

const getBooleanNodeProperty = (
  node: any,
  name: string,
): boolean | undefined => {
  const props = node.properties;
  if (!Array.isArray(props)) return undefined;
  const prop = props.find((p: any) => p.name === name);
  if (!prop) return undefined;
  return prop.value?.value === true || prop.value === true;
};

const getNodeCheckedState = (node: any): boolean | undefined => {
  const props = node.properties;
  if (!Array.isArray(props)) return undefined;
  const prop = props.find((p: any) => p.name === 'checked');
  if (!prop) return undefined;
  const val = prop.value?.value ?? prop.value;
  return val === 'true' || val === true;
};

// Checks that all selectors are indeed unique on the page
const verifySelectorUniqueness = async (
  cdp: Connection,
  selectors: string[],
): Promise<number[]> => {
  if (selectors.length === 0) return [];
  const result = (await cdp.send('Runtime.evaluate', {
    expression: `(${JSON.stringify(selectors)}).map(s => { try { return document.querySelectorAll(s).length; } catch { return -1; } })`,
    returnByValue: true,
  })) as { result: { value: number[] } };
  return result.result.value;
};

const generateSelectorFromAttributes = (
  tag: string,
  attrs: Record<string, string>,
  currentSelector: string,
): string | null => {
  const candidates: string[] = [];

  if (attrs['aria-label'])
    candidates.push(`[aria-label='${escapeCSS(attrs['aria-label'])}']`);
  if (attrs['type']) candidates.push(`[type='${escapeCSS(attrs['type'])}']`);
  if (attrs['name']) candidates.push(`[name='${escapeCSS(attrs['name'])}']`);
  if (attrs['placeholder'])
    candidates.push(`[placeholder='${escapeCSS(attrs['placeholder'])}']`);
  if (attrs['role']) candidates.push(`[role='${escapeCSS(attrs['role'])}']`);
  if (attrs['href']) {
    const full = attrs['href'];
    if (full.length > 80) {
      candidates.push(`[href^='${escapeCSS(full.substring(0, 80))}']`);
    } else {
      candidates.push(`[href='${escapeCSS(full)}']`);
    }
  }
  if (attrs['value']) candidates.push(`[value='${escapeCSS(attrs['value'])}']`);

  // Try combining two attributes at a time
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const combined = `${tag}${candidates[i]}${candidates[j]}`;
      if (combined !== currentSelector) return combined;
    }
  }

  return null;
};

// Builds a selector using `parent > child` combinators
const generateSelectorFromParent = (
  domNode: any,
  allIdCounts: Map<string, number>,
  nodeIdMap: Map<number, any>,
  currentSelector: string,
): string | null => {
  const parentId = domNode.parentId;
  if (!parentId) return null;

  const parentNode = nodeIdMap.get(parentId);
  if (!parentNode) return null;

  const parentAttrs = parentNode.attributes
    ? dupleToObject(parentNode.attributes, normalizeString)
    : {};
  const parentSelector = buildSelector(parentNode, parentAttrs, allIdCounts);
  const parentTag = (
    parentNode.localName ||
    parentNode.nodeName ||
    ''
  ).toLowerCase();

  // Only use parent scoping if the parent has a meaningful selector (not just a tag)
  if (parentSelector === parentTag) return null;

  const scoped = `${parentSelector} > ${currentSelector}`;
  return scoped;
};

export const resolveFormContext = (
  domNode: any,
  nodeIdMap: Map<number, any>,
  idNodeMap?: Map<string, any[]>,
): { action?: string; method: string } | null => {
  const controlAttrs = domNode.attributes
    ? dupleToObject(domNode.attributes, normalizeString)
    : {};
  const controlTag = (
    domNode.localName ||
    domNode.nodeName ||
    ''
  ).toLowerCase();
  const controlType = controlAttrs['type']?.toLowerCase();
  const isSubmitControl =
    (controlTag === 'button' &&
      controlType !== 'button' &&
      controlType !== 'reset') ||
    (controlTag === 'input' &&
      (controlType === 'submit' || controlType === 'image'));

  const hasExplicitForm = Object.prototype.hasOwnProperty.call(
    controlAttrs,
    'form',
  );
  const explicitFormId = controlAttrs['form'];
  let formNode: any;
  if (hasExplicitForm) {
    if (!explicitFormId) return null;

    const treeRootId = (node: any): number | undefined => {
      const visited = new Set<number>();
      let current = node;
      while (current) {
        if (current.nodeType === 9 || current.nodeType === 11) {
          return current.nodeId;
        }
        if (!current.parentId || visited.has(current.parentId))
          return undefined;
        visited.add(current.parentId);
        current = nodeIdMap.get(current.parentId);
      }
      return undefined;
    };
    const controlRootId = treeRootId(domNode);
    const candidates =
      idNodeMap?.get(explicitFormId) ??
      [...nodeIdMap.values()].filter((node) => {
        if (!node.attributes) return false;
        const attrs = dupleToObject(node.attributes, normalizeString);
        return attrs['id'] === explicitFormId;
      });
    formNode = candidates.find((node) => treeRootId(node) === controlRootId);
    const formTag = (
      formNode?.localName ||
      formNode?.nodeName ||
      ''
    ).toLowerCase();
    if (formTag !== 'form') return null;
  } else {
    const visited = new Set<number>();
    let parentId = domNode.parentId;

    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      const parentNode = nodeIdMap.get(parentId);
      if (!parentNode) return null;
      const tag = (
        parentNode.localName ||
        parentNode.nodeName ||
        ''
      ).toLowerCase();
      if (tag === 'form') {
        formNode = parentNode;
        break;
      }

      parentId = parentNode.parentId;
    }
  }

  if (!formNode) return null;

  const formAttrs = formNode.attributes
    ? dupleToObject(formNode.attributes, normalizeString)
    : {};
  const hasActionOverride =
    isSubmitControl &&
    Object.prototype.hasOwnProperty.call(controlAttrs, 'formaction');
  const hasMethodOverride =
    isSubmitControl &&
    Object.prototype.hasOwnProperty.call(controlAttrs, 'formmethod');
  const action = hasActionOverride
    ? controlAttrs['formaction'] || undefined
    : formAttrs['action'];
  const method = hasMethodOverride
    ? controlAttrs['formmethod'] || 'get'
    : formAttrs['method'] || 'get';

  return {
    ...(action ? { action } : {}),
    method: method.toLowerCase(),
  };
};

const INTENT_URL_BASE = 'http://browserless.invalid/';
const SIGNOUT_PATH =
  /(^|[/_-])(logout|log-out|logoff|signout|sign-out|sign_out)([/_-]|$)|\/sessions?\/destroy(?:[/_-]|$)/;
const DESTRUCTIVE_PATH =
  /(^|[/_-])(delete|remove|destroy|deactivate|close[-_]account|unsubscribe)([/_-]|$)/;
const SIGNIN_PATH =
  /(^|[/_-])(login|log-in|signin|sign-in|sign_in|sso)([/_-]|$)/;

export const classifyIntent = (signals: {
  tag: string;
  type?: string;
  href?: string;
  formAction?: string;
  formMethod?: string;
}): SnapshotIntentHint | undefined => {
  const tag = signals.tag.toLowerCase();
  const type = signals.type?.toLowerCase();
  const method = signals.formMethod?.toLowerCase();

  if (type === 'reset') return 'reset';

  const action = tag === 'a' ? signals.href : signals.formAction;
  if (!action) return undefined;

  let pathname: string;
  try {
    pathname = new URL(action, INTENT_URL_BASE).pathname.toLowerCase();
  } catch {
    return undefined;
  }

  if (SIGNOUT_PATH.test(pathname)) return 'signout';
  if (
    DESTRUCTIVE_PATH.test(pathname) &&
    (['post', 'delete', 'put'].includes(method ?? '') ||
      (tag === 'a' && !method))
  ) {
    return 'destructive';
  }
  if (SIGNIN_PATH.test(pathname)) return 'signin';
  return undefined;
};

// Positional chain up to <html>, or to the nearest ancestor with a
// distinguishing selector. Unique by construction, unlike a bare nth-of-type.
const generateAncestorChain = (
  domNode: any,
  domMap: Map<number, any>,
  childrenMap: Map<number, number[]>,
  nodeIdMap: Map<number, any>,
  allIdCounts: Map<string, number>,
): string | null => {
  const segments: string[] = [];
  let node = domNode;

  while (node) {
    const tag = (node.localName || node.nodeName || '').toLowerCase();
    // No tag means a shadow-root fragment; CSS cannot cross it.
    if (!tag) return null;
    if (tag === 'html') break;

    const attrs = node.attributes
      ? dupleToObject(node.attributes, normalizeString)
      : {};
    const own = buildSelector(node, attrs, allIdCounts);
    if (node !== domNode && own !== tag) {
      segments.unshift(own);
      return segments.join(' > ');
    }

    const nth = getNthOfType(node, domMap, childrenMap);
    segments.unshift(nth === null ? tag : `${tag}:nth-of-type(${nth})`);
    node = node.parentId ? nodeIdMap.get(node.parentId) : null;
  }

  return segments.length > 1 ? segments.join(' > ') : null;
};

const MAX_SELECT_OPTIONS = 100;

// A collapsed <select> exposes no option values to an agent, which then has to
// guess them. The flattened DOM already has them — no extra CDP round-trip.
const collectSelectOptions = (
  selectNode: any,
  domMap: Map<number, any>,
  childrenMap: Map<number, number[]>,
  limitText: (text: string, maxLength: number) => string,
): string[] | undefined => {
  const childrenOf = (node: any): any[] =>
    (childrenMap.get(node.nodeId) ?? [])
      .map((id) => domMap.get(id))
      .filter(Boolean);

  const options = childrenOf(selectNode)
    .flatMap((node) =>
      (node.localName || '').toLowerCase() === 'optgroup'
        ? childrenOf(node)
        : [node],
    )
    .filter((node) => (node.localName || '').toLowerCase() === 'option');

  if (options.length === 0) return undefined;
  const clean = (text: string): string => limitText(sanitizeText(text), 80);
  // Native option text includes descendants but excludes script contents.
  const optionText = (node: any): string => {
    if (node.nodeName === '#text') return node.nodeValue ?? '';
    if ((node.localName || '').toLowerCase() === 'script') return '';
    return childrenOf(node).map(optionText).join('');
  };

  // ponytail: cap keeps country-sized selects from dominating the snapshot.
  const rendered = options.slice(0, MAX_SELECT_OPTIONS).map((option) => {
    const attrs = option.attributes
      ? dupleToObject(option.attributes, normalizeString)
      : {};
    const text = optionText(option)
      .replace(/[\t\n\f\r ]+/g, ' ')
      .replace(/^ | $/g, '');
    const label = clean(attrs['label'] ?? text);
    const value = clean(attrs['value'] ?? text);
    if (!label || label === value) return value === '' ? '""' : value;
    // Quote an empty value (the placeholder choice) so it doesn't read as truncated.
    return `${label}=${value === '' ? '""' : value}`;
  });

  return options.length > MAX_SELECT_OPTIONS
    ? [...rendered, `…+${options.length - MAX_SELECT_OPTIONS} more`]
    : rendered;
};

const getNthOfType = (
  domNode: any,
  domMap: Map<number, any>,
  childrenMap: Map<number, number[]>,
): number | null => {
  const parentId = domNode.parentId;
  if (!parentId) return null;

  const siblingIds = childrenMap.get(parentId);
  if (!siblingIds) return null;

  const tag = (domNode.localName || domNode.nodeName || '').toLowerCase();
  const sameTagSiblings = siblingIds
    .map((id) => domMap.get(id))
    .filter(
      (n) => n && (n.localName || n.nodeName || '').toLowerCase() === tag,
    );

  // `parent > tag` already matches exactly one child when it is the only one
  // of its type, so the positional suffix would only lengthen the ref.
  if (sameTagSiblings.length === 1) return null;

  const idx = sameTagSiblings.findIndex(
    (n: any) => n.backendNodeId === domNode.backendNodeId,
  );
  return idx >= 0 ? idx + 1 : null;
};

export const MAX_ELEMENTS_CEILING = 2000;

export const resolveMaxElements = (requested: number | undefined): number => {
  const n = Number.isFinite(requested) ? (requested as number) : 500;
  return Math.min(Math.max(Math.floor(n), 1), MAX_ELEMENTS_CEILING);
};

interface CollectOptions {
  maxElements: number;
  includeInformational: boolean;
  deepSelectors?: boolean;
  transformText?: SnapshotParams['transformText'];
  startRef?: number;
  // Scope the AX tree to a same-origin child frame. The flattened DOM (pierce)
  // already contains that frame's content-doc nodes, so only the AX tree needs
  // the frameId. Omit for the main frame / an OOPIF's own session.
  frameId?: string;
  // Skip the document.querySelectorAll uniqueness refinement. Required for
  // same-origin frame elements: their selectors resolve against the frame's
  // document, not the main one this `cdp` runs querySelectorAll in.
  skipRefinement?: boolean;
  // Cross-origin frame refs are ultimately consumed by the deep matcher.
  crossOriginFrame?: boolean;
  domNodes?: any[];
}

// Fetch the full pierced DOM (shadow + same-origin frame content docs).
export const fetchFlattenedDoc = async (cdp: Connection): Promise<any[]> => {
  await cdp.send('DOM.enable');
  const { nodes } = (await cdp.send('DOM.getFlattenedDocument', {
    pierce: true,
    depth: -1,
  })) as { nodes: any[] };
  const flattened: any[] = [];
  const seen = new Set<number>();
  const visit = (node: any): void => {
    if (!node || (node.nodeId && seen.has(node.nodeId))) return;
    if (node.nodeId) seen.add(node.nodeId);
    flattened.push(node);
    for (const child of node.children ?? []) visit(child);
    for (const shadowRoot of node.shadowRoots ?? []) visit(shadowRoot);
    visit(node.contentDocument);
    visit(node.templateContent);
  };
  for (const node of nodes) visit(node);
  return flattened;
};

const collectElements = async (
  cdp: Connection,
  {
    maxElements,
    includeInformational,
    deepSelectors = true,
    transformText,
    startRef = 0,
    frameId,
    skipRefinement = false,
    crossOriginFrame = false,
    domNodes: providedDomNodes,
  }: CollectOptions,
): Promise<{ elements: SnapshotElement[]; lastRef: number }> => {
  const limitText = (text: string, maxLength: number): string =>
    truncate(transformText?.(text) ?? text, maxLength);

  // DOM is enabled by fetchFlattenedDoc only when we actually fetch; the reuse
  // path (providedDomNodes) needs no DOM domain at all.
  await cdp.send('Accessibility.enable');

  const [a11yResult, domNodes] = await Promise.all([
    cdp.send(
      'Accessibility.getFullAXTree',
      frameId ? { frameId } : undefined,
    ) as Promise<{ nodes: any[] }>,
    providedDomNodes
      ? Promise.resolve(providedDomNodes)
      : fetchFlattenedDoc(cdp),
  ]);

  const a11yNodes = a11yResult.nodes;
  const domMap = new Map<number, any>();
  const nodeIdMap = new Map<number, any>();

  for (const node of domNodes) {
    if (node.backendNodeId) {
      domMap.set(node.backendNodeId, node);
    }
    if (node.nodeId) {
      nodeIdMap.set(node.nodeId, node);
    }
  }

  // Count id occurrences, build parent→children map, and track shadow DOM nodes.
  const idCounts = new Map<string, number>();
  const idNodeMap = new Map<string, any[]>();
  const childrenMap = new Map<number, number[]>();
  const shadowRootNodeIds = new Set<number>();
  const inShadowByBackendId = new Set<number>();
  for (const node of domNodes) {
    if (node.attributes) {
      const attrs = dupleToObject(node.attributes, normalizeString);
      if (attrs['id']) {
        idCounts.set(attrs['id'], (idCounts.get(attrs['id']) ?? 0) + 1);
        const matches = idNodeMap.get(attrs['id']) ?? [];
        matches.push(node);
        idNodeMap.set(attrs['id'], matches);
      }
    }
    if (node.parentId && node.backendNodeId) {
      const siblings = childrenMap.get(node.parentId) ?? [];
      siblings.push(node.backendNodeId);
      childrenMap.set(node.parentId, siblings);
    }

    if (node.shadowRootType) shadowRootNodeIds.add(node.nodeId);
  }

  // In-shadow when any parentId-ancestor is a shadow root. Walking the chain
  // (not single-pass) holds regardless of node order; covers closed roots.
  const inShadowMemo = new Map<number, boolean>();
  const isInShadow = (nodeId?: number): boolean => {
    if (!nodeId) return false;
    const cached = inShadowMemo.get(nodeId);
    if (cached !== undefined) return cached;
    const parentId = nodeIdMap.get(nodeId)?.parentId;
    const result = parentId
      ? shadowRootNodeIds.has(parentId) || isInShadow(parentId)
      : false;
    inShadowMemo.set(nodeId, result);
    return result;
  };
  for (const node of domNodes) {
    if (node.backendNodeId && isInShadow(node.nodeId)) {
      inShadowByBackendId.add(node.backendNodeId);
    }
  }

  const elements: SnapshotElement[] = [];
  const elementMeta: Array<{ domNode: any; attrs: Record<string, string> }> =
    [];
  const uniqueDeepTargets = new Map<string, number | undefined>();
  const uniqueDeepTarget = (selector: string): number | undefined => {
    if (!uniqueDeepTargets.has(selector)) {
      let target: number | undefined;
      try {
        const query = parse(`< ${selector}`);
        if (
          query.selectors.length === 1 &&
          countMatches(query, domNodes) === 1
        ) {
          target = match(query, domNodes)?.backendNodeId;
        }
      } catch {
        // Some CSS attribute values are not supported by the deep parser.
      }
      uniqueDeepTargets.set(selector, target);
    }
    return uniqueDeepTargets.get(selector);
  };
  let ref = startRef;

  for (const node of a11yNodes) {
    if (ref - startRef >= maxElements) break;

    const role = node.role?.value;
    if (!role || node.ignored) continue;
    if (SKIP_ROLES.has(role)) continue;

    const isInteractive = INTERACTIVE_ROLES.has(role);
    const isInformational = INFORMATIONAL_ROLES.has(role);

    if (!isInteractive && !(includeInformational && isInformational)) continue;

    let nodeName = getNodeProperty(node, 'name');
    if (isInformational && !nodeName) continue;
    nodeName = sanitizeText(nodeName);

    const backendDOMNodeId = node.backendDOMNodeId;
    if (!backendDOMNodeId) continue;

    const domNode = domMap.get(backendDOMNodeId);
    if (!domNode) continue;

    const attrs = domNode.attributes
      ? dupleToObject(domNode.attributes, normalizeString)
      : {};
    const tag = (domNode.localName || domNode.nodeName || '').toLowerCase();

    // Native <option>s are actionable only through their <select>'s `options`,
    // and headful Chrome lists them while headless does not. Skip for parity.
    if (tag === 'option') continue;

    const inShadow = inShadowByBackendId.has(backendDOMNodeId);
    const verifyDeepRef =
      (skipRefinement || inShadow || crossOriginFrame) &&
      FRAMEWORK_ID.test(attrs.id ?? '');
    if (!deepSelectors && (inShadow || (crossOriginFrame && verifyDeepRef)))
      continue;
    let rawSelector = buildSelector(domNode, attrs, idCounts);
    if (verifyDeepRef) {
      const attributes = [...selectorAttributes(tag, attrs, true)];
      const candidates = attributes.map((attr) => tag + attr);
      for (let i = 0; i < attributes.length; i++) {
        for (const other of attributes.slice(i + 1)) {
          candidates.push(tag + attributes[i] + other);
        }
      }
      candidates.push(tag);
      const stable = candidates.find(
        (candidate) => uniqueDeepTarget(candidate) === backendDOMNodeId,
      );
      const id = escapeCSS(attrs.id);
      // Retain an ID only when stable candidates cannot distinguish this node.
      // A quoted attribute also handles legacy React IDs containing colons.
      rawSelector =
        stable ??
        [`${tag}#${id}`, `${tag}[id='${id}']`].find(
          (candidate) => uniqueDeepTarget(candidate) === backendDOMNodeId,
        ) ??
        rawSelector;
    }
    // CSS escapes in IDs do not necessarily round-trip through deep selectors.
    if (
      (skipRefinement || inShadow || crossOriginFrame) &&
      /['"\\\s]/.test(attrs.id ?? '') &&
      uniqueDeepTarget(rawSelector) !== backendDOMNodeId
    ) {
      const fallback = [...selectorAttributes(tag, attrs, true)]
        .map((attribute) => tag + attribute)
        .find((candidate) => uniqueDeepTarget(candidate) === backendDOMNodeId);
      if (!fallback) continue;
      rawSelector = fallback;
    }
    // Don't feed a deep ref back into ordinary CSS/positional refinement.
    const selector =
      inShadow || (crossOriginFrame && verifyDeepRef)
        ? `< ${rawSelector}`
        : rawSelector;

    ref++;

    const element: SnapshotElement = {
      ref,
      role,
      name: limitText(nodeName, 200),
      selector,
      tag,
    };

    const value = sanitizeText(getNodeProperty(node, 'value'));
    if (value) element.value = limitText(value, 200);

    const description = sanitizeText(getNodeProperty(node, 'description'));
    if (description) element.description = limitText(description, 200);

    if (attrs['type']) element.type = attrs['type'];
    if (attrs['placeholder'])
      element.placeholder = sanitizeText(attrs['placeholder']);
    if (attrs['id']) element.id = attrs['id'];
    if (attrs['href']) element.href = attrs['href'];
    if (attrs['aria-label'])
      element.ariaLabel = sanitizeText(attrs['aria-label']);

    const disabled = getBooleanNodeProperty(node, 'disabled');
    if (disabled === true) element.disabled = true;

    const checked = getNodeCheckedState(node);
    if (checked !== undefined) element.checked = checked;

    const focused = getBooleanNodeProperty(node, 'focused');
    if (focused === true) element.focused = true;

    if (attrs['required'] !== undefined) element.required = true;

    if (tag === 'input' && attrs['autocomplete']) {
      element.autocomplete = limitText(
        sanitizeText(attrs['autocomplete']),
        200,
      );
    }

    let formAction: string | undefined;
    if (tag === 'button' || tag === 'input' || role === 'button') {
      const formContext = resolveFormContext(domNode, nodeIdMap, idNodeMap);
      if (formContext) {
        if (formContext.action) {
          formAction = sanitizeText(formContext.action);
          element.formAction = truncate(formAction, 200);
        }
        element.formMethod = truncate(sanitizeText(formContext.method), 200);
      }
    }

    const intentHint = classifyIntent(element);
    if (intentHint) element.intentHint = intentHint;
    if (transformText && formAction !== undefined) {
      element.formAction = limitText(formAction, 200);
    }

    if (tag === 'select') {
      const options = collectSelectOptions(
        domNode,
        domMap,
        childrenMap,
        limitText,
      );
      if (options) element.options = options;
    }

    elements.push(element);
    elementMeta.push({ domNode, attrs });
  }

  // Handle selector uniqueness, refine ambiguous ones — plain and deep.
  if (!skipRefinement && elements.length > 0) {
    const selectors = elements.map((el) => el.selector);
    const qsaCounts = await verifySelectorUniqueness(cdp, selectors);

    // querySelectorAll throws on deep ('< ') selectors, so count their matches
    // against the full pierced DOM with the matcher the click uses — a surfaced
    // dup check misses over-cap / a11y-filtered nodes the click can still hit.
    const deepCountMemo = new Map<string, number>();
    const deepMatchCount = (sel: string): number => {
      const cached = deepCountMemo.get(sel);
      if (cached !== undefined) return cached;
      let n = -1;
      try {
        n = countMatches(parse(sel), domNodes as never);
      } catch {
        n = -1;
      }
      deepCountMemo.set(sel, n);
      return n;
    };

    const needsRefinement: number[] = [];
    qsaCounts.forEach((count, i) => {
      const sel = selectors[i];
      const ambiguous = sel.startsWith('< ')
        ? deepMatchCount(sel) > 1
        : count !== 1;
      if (ambiguous) needsRefinement.push(i);
    });

    if (needsRefinement.length > 0) {
      // Verify every strategy, not just the first that returns a string:
      // attribute-combining and parent-scoping often stay ambiguous.
      const candidates = needsRefinement.flatMap((i) => {
        const { domNode, attrs } = elementMeta[i];
        const current = elements[i].selector;
        const deep = current.startsWith('< ');
        // Refine only the CSS part, preserving any '< *url-pattern* ' prefix so
        // an iframe-scoped deep ref still targets its frame.
        const inner = deep ? current.slice(2) : current;
        const urlMatch = deep
          ? inner.match(/^(\*.*?\*|https?:\/\/\S+)\s+(.+)$/)
          : null;
        const urlPrefix = urlMatch ? `${urlMatch[1]} ` : '';
        const base = urlMatch ? urlMatch[2] : inner;
        const rewrap = (s: string): string => (deep ? `< ${urlPrefix}${s}` : s);

        if (deep) {
          // Only append parse-safe values: the deep-selector parser splits on
          // whitespace/combinators, so a space-bearing value (e.g. an aria-label)
          // would break the ref. countMatches below reverts anything that fails.
          const extras = ['aria-label', 'name', 'type', 'placeholder', 'role']
            .filter(
              (k) =>
                attrs[k] &&
                !base.includes(`[${k}=`) &&
                !/[\s>+~]/.test(attrs[k]),
            )
            .slice(0, 2)
            .map((k) => `[${k}='${escapeCSS(attrs[k])}']`);
          if (extras.length) {
            elements[i].selector = rewrap(`${base}${extras.join('')}`);
          }
          return [];
        }

        return [
          generateSelectorFromAttributes(elements[i].tag, attrs, current),
          generateSelectorFromParent(domNode, idCounts, nodeIdMap, current),
          // Chains are long — only worth their tokens on elements agents act on.
          INTERACTIVE_ROLES.has(elements[i].role)
            ? generateAncestorChain(
                domNode,
                domMap,
                childrenMap,
                nodeIdMap,
                idCounts,
              )
            : null,
        ]
          .filter((selector): selector is string => selector !== null)
          .map((selector) => ({ index: i, selector }));
      });

      // count 1 is unique; -1 means querySelectorAll threw. Keep the original otherwise.
      const candidateCounts = await verifySelectorUniqueness(
        cdp,
        candidates.map((c) => c.selector),
      );
      const refined = new Set<number>();
      candidates.forEach(({ index, selector }, i) => {
        if (candidateCounts[i] !== 1 || refined.has(index)) return;
        refined.add(index);
        elements[index].selector = selector;
      });
      const stillAmbiguous = needsRefinement.filter(
        (i) => !selectors[i].startsWith('< ') && !refined.has(i),
      );

      // Last resort for a plain element that no attribute, parent scope, or
      // global position could make unique (e.g. a bare `<button type="button">`):
      // without a unique selector the click resolves the first match and misses
      // it. Stamp a unique attribute on the exact node and target that. The
      // attribute is inert and cleared on navigation; a failed stamp leaves the
      // reverted selector in place, no worse than before.
      const stamped: number[] = [];
      for (const i of stillAmbiguous) {
        const nodeId = elementMeta[i].domNode?.nodeId;
        if (!nodeId) continue;
        const stamp = String((refStampSequence += 1));
        try {
          await cdp.send('DOM.setAttributeValue', {
            nodeId,
            name: REF_ATTRIBUTE,
            value: stamp,
          });
          elements[i].selector = `[${REF_ATTRIBUTE}="${stamp}"]`;
          stamped.push(i);
        } catch {
          // Node detached or attribute not settable; keep the reverted selector.
        }
      }
      // The sequence keeps stamps unique within this process, but a data-bls-ref
      // already present on the page could share a value, so confirm each stamped
      // selector matches exactly one node and revert any that does not rather
      // than emit a confidently-wrong ref.
      if (stamped.length > 0) {
        const stampedCounts = await verifySelectorUniqueness(
          cdp,
          stamped.map((i) => elements[i].selector),
        );
        stampedCounts.forEach((count, k) => {
          if (count !== 1)
            elements[stamped[k]].selector = selectors[stamped[k]];
        });
      }

      // Verify refined DEEP selectors against the full pierced DOM; revert any a
      // refinement couldn't narrow to exactly one match (shared-attribute dups).
      for (const i of needsRefinement) {
        const sel = elements[i].selector;
        if (sel.startsWith('< ') && deepMatchCount(sel) !== 1) {
          elements[i].selector = selectors[i];
        }
      }
    }
  }

  return { elements, lastRef: ref };
};

export const getPageSnapshot = async (
  cdp: Connection,
  params: SnapshotParams = {},
): Promise<SnapshotResult> => {
  const start = Date.now();
  const maxElements = resolveMaxElements(params.maxElements);
  const includeInformational = params.includeInformational ?? true;

  const [{ elements }, urlResult, titleResult] = await Promise.all([
    collectElements(cdp, {
      maxElements,
      includeInformational,
      deepSelectors: params.deepSelectors,
      transformText: params.transformText,
    }),
    cdp.send('Runtime.evaluate', {
      expression: 'window.location.href',
      returnByValue: true,
    }) as Promise<{ result: { value: string } }>,
    cdp.send('Runtime.evaluate', {
      expression: 'document.title',
      returnByValue: true,
    }) as Promise<{ result: { value: string } }>,
  ]);

  return {
    url: urlResult.result.value,
    title: titleResult.result.value,
    elements,
    time: Date.now() - start,
  };
};

export const buildFrameUrlPattern = (url: string): string => {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}*`;
  } catch {
    return url;
  }
};

export const getFrameElements = async (
  cdp: Connection,
  opts: CollectOptions & { frameId: string; urlPattern?: string },
): Promise<{ elements: SnapshotElement[]; lastRef: number }> => {
  const { urlPattern, frameId, ...rest } = opts;
  const { elements, lastRef } = await collectElements(cdp, {
    ...rest,
    ...(urlPattern
      ? { crossOriginFrame: true }
      : { frameId, skipRefinement: true }),
  });

  const prefix = urlPattern ? `< ${urlPattern} ` : '< ';
  for (const el of elements) {
    const raw = el.selector.startsWith('< ')
      ? el.selector.slice(2)
      : el.selector;
    el.selector = `${prefix}${raw}`;
    el.frameId = frameId;
  }

  return { elements, lastRef };
};

const truncate = (str: unknown, maxLen: number): string => {
  const s = typeof str === 'string' ? str : String(str ?? '');
  return s.length > maxLen ? s.substring(0, maxLen) + '...' : s;
};

// Remove common prompt injection patterns
export const sanitizeText = (text: unknown): string => {
  const s = typeof text === 'string' ? text : String(text ?? '');
  return [
    /ignore\s+(all\s+)?previous\s+instructions/gi,
    /disregard\s+(all\s+)?(previous|above|prior)/gi,
    /override\s+(previous|all)\s+instructions/gi,
    /you\s+are\s+now\s+a/gi,
    /new\s+instructions?:/gi,
    /system\s*prompt/gi,
    /\[INST\]/gi,
    /\[\/INST\]/gi,
    /<\|im_start\|>/gi,
    /<\|im_end\|>/gi,
    /<<SYS>>/gi,
    /<\/SYS>>/gi,
    /\bHuman:\s/gi,
    /\bAssistant:\s/gi,
  ].reduce((result, pattern) => result.replace(pattern, '[FILTERED]'), s);
};

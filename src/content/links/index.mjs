/**
 * Internal link parsing and broken-path detection for the article corpus.
 *
 * Supports Markdown inline links/images and HTML `href`/`src` attributes.
 * Internal targets are resolved relative to the source article and checked
 * against the set of existing article paths; unsafe schemes and traversal
 * attempts are reported explicitly rather than ignored.
 */
import path from 'node:path';
import {
  CONTENT_ERROR_CODES,
  ContentError,
  ContentWarning,
} from '../../errors/content-errors.mjs';
import { parseFrontmatter } from '../../../scripts/normalize-frontmatter/schema.mjs';
import { decodeUtf8, validateRelativePath } from '../validate/index.mjs';

export const LINK_KINDS = Object.freeze({
  INTERNAL: 'internal',
  EXTERNAL: 'external',
  FRAGMENT: 'fragment',
  INVALID: 'invalid',
});

const UNSAFE_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const ALLOWED_PROTOCOLS = /^(?:https?|ftp):/i;
const MARKDOWN_LINK = /(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
const HTML_ATTR = /\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const FENCE = /^\s*(?:```|~~~)/;

/**
 * Return the Markdown body for an article record, tolerating both raw body
 * strings and raw file bytes.
 * @param {{ relativePath: string, body?: string, bytes?: Buffer }} article
 * @returns {string}
 */
export function articleBody(article) {
  if (article && typeof article.body === 'string') return article.body;
  if (article && (Buffer.isBuffer(article.bytes) || article.bytes instanceof Uint8Array)) {
    const text = decodeUtf8(article.bytes, article.relativePath ?? null, 1);
    const parsed = parseFrontmatter(text);
    return parsed ? parsed.body : text;
  }
  return '';
}

/**
 * Resolve a single link target against a source article path.
 * @param {string} rawHref
 * @param {string} sourcePath POSIX relative article path
 * @returns {{ kind: string, targetPath: string|null, reason: string|null, anchor: string, query: string }}
 */
export function resolveInternalLink(rawHref, sourcePath) {
  if (typeof rawHref !== 'string') {
    return {
      kind: LINK_KINDS.INVALID, targetPath: null, reason: 'Link target must be a string',
      anchor: '', query: '',
    };
  }
  const href = rawHref.trim().replace(/^<|>$/g, '');
  if (href === '') {
    return {
      kind: LINK_KINDS.INVALID, targetPath: null, reason: 'Empty link target',
      anchor: '', query: '',
    };
  }
  const hashIndex = href.indexOf('#');
  const anchor = hashIndex === -1 ? '' : href.slice(hashIndex + 1);
  const withoutHash = hashIndex === -1 ? href : href.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf('?');
  const query = queryIndex === -1 ? '' : withoutHash.slice(queryIndex + 1);
  const pathPart = queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);

  if (pathPart === '') {
    return { kind: LINK_KINDS.FRAGMENT, targetPath: null, reason: null, anchor, query };
  }
  if (ALLOWED_PROTOCOLS.test(pathPart) || pathPart.startsWith('//')) {
    return { kind: LINK_KINDS.EXTERNAL, targetPath: null, reason: null, anchor, query };
  }
  if (UNSAFE_SCHEME.test(pathPart)) {
    return {
      kind: LINK_KINDS.INVALID,
      targetPath: null,
      reason: `Unsafe link scheme: ${pathPart.slice(0, pathPart.indexOf(':'))}`,
      anchor,
      query,
    };
  }

  let candidate;
  if (pathPart.startsWith('/')) {
    candidate = pathPart.replace(/^\/+/, '');
  } else {
    const dir = path.posix.dirname(sourcePath);
    candidate = path.posix.normalize(path.posix.join(dir, pathPart));
  }
  try {
    const targetPath = validateRelativePath(candidate);
    return { kind: LINK_KINDS.INTERNAL, targetPath, reason: null, anchor, query };
  } catch (error) {
    return {
      kind: LINK_KINDS.INVALID,
      targetPath: null,
      reason: error.rawMessage ?? error.message,
      anchor,
      query,
    };
  }
}

/**
 * Extract all links from a Markdown body with 1-based line numbers.
 * Fenced code blocks are ignored so example snippets do not create false alarms.
 * @param {string} body
 * @param {string} sourcePath
 * @returns {Array<object>}
 */
export function extractLinks(body, sourcePath) {
  if (typeof body !== 'string') {
    throw new TypeError('Article body must be a string');
  }
  if (typeof sourcePath !== 'string' || sourcePath.trim() === '') {
    throw new TypeError('Source path must be a non-empty string');
  }
  const lines = body.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  const found = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const lineNumber = i + 1;

    for (const match of line.matchAll(MARKDOWN_LINK)) {
      const [, isImage, text, href] = match;
      found.push({
        sourcePath,
        line: lineNumber,
        raw: match[0],
        href,
        text,
        isImage: isImage === '!',
        ...resolveInternalLink(href, sourcePath),
      });
    }
    for (const match of line.matchAll(HTML_ATTR)) {
      const href = match[1] ?? match[2] ?? match[3] ?? '';
      found.push({
        sourcePath,
        line: lineNumber,
        raw: match[0],
        href,
        text: '',
        isImage: /^src=/i.test(match[0]),
        ...resolveInternalLink(href, sourcePath),
      });
    }
  }
  return found;
}

/**
 * Check internal links across a corpus of articles.
 * @param {Array<{ relativePath: string, body?: string, bytes?: Buffer }>} articles
 * @param {{ targets?: string[], strict?: boolean }} [options]
 * @returns {{
 *   links: object[],
 *   broken: ContentError[],
 *   invalid: ContentError[],
 *   external: object[],
 *   summary: { total: number, internal: number, external: number, fragment: number, validInternal: number, broken: number, invalid: number },
 *   targetCount: number,
 * }}
 */
export function checkInternalLinks(articles, options = {}) {
  if (!Array.isArray(articles)) {
    throw new TypeError('Articles must be an array');
  }
  const knownTargets = new Set(options.targets ?? articles.map((article) => (
    validateRelativePath(article.relativePath)
  )));
  const links = [];
  const broken = [];
  const invalid = [];
  const external = [];
  let validInternal = 0;
  let fragment = 0;

  for (const article of articles) {
    const sourcePath = validateRelativePath(article.relativePath);
    for (const link of extractLinks(articleBody(article), sourcePath)) {
      links.push(link);
      if (link.kind === LINK_KINDS.EXTERNAL) {
        external.push(link);
        continue;
      }
      if (link.kind === LINK_KINDS.FRAGMENT) {
        fragment += 1;
        continue;
      }
      if (link.kind === LINK_KINDS.INVALID) {
        invalid.push(new ContentError(link.reason, {
          code: CONTENT_ERROR_CODES.INVALID_LINK_TARGET,
          filePath: sourcePath,
          line: link.line,
          field: 'href',
        }));
        continue;
      }
      if (!knownTargets.has(link.targetPath)) {
        broken.push(new ContentError(
          `Broken internal link to "${link.targetPath}" (href: "${link.href}")`,
          {
            code: CONTENT_ERROR_CODES.BROKEN_INTERNAL_LINK,
            filePath: sourcePath,
            line: link.line,
            field: 'href',
          },
        ));
        continue;
      }
      validInternal += 1;
    }
  }

  return {
    links,
    broken,
    invalid,
    external,
    summary: {
      total: links.length,
      internal: validInternal + broken.length,
      external: external.length,
      fragment,
      validInternal,
      broken: broken.length,
      invalid: invalid.length,
    },
    targetCount: knownTargets.size,
  };
}

export { ContentError, ContentWarning };

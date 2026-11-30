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

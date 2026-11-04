import { createHash } from 'node:crypto';
import path from 'node:path';
import {
  MAX_YEAR,
  MIN_YEAR,
  decodeUtf8,
  validateRelativePath,
  validateYear,
} from '../../src/content/validate/index.mjs';
import { CONTENT_ERROR_CODES, ContentError } from '../../src/errors/content-errors.mjs';

export { MAX_YEAR, MIN_YEAR };

/** Markdown file extension used by the article corpus. */
export const MARKDOWN_EXT = '.md';

/** Unified content error specialized for manifest/metadata operations. */
export class ArticleMetadataError extends ContentError {
  constructor(message, options = {}) {
    super(message, {
      code: CONTENT_ERROR_CODES.INVALID_INPUT,
      ...options,
    });
    this.name = 'ArticleMetadataError';
  }
}

/** Preserve code/path/line diagnostics when rethrowing a strict validation error. */
function asMetadataError(error, fallbackPath = null, fallbackLine = 1) {
  if (error instanceof ArticleMetadataError) return error;
  return new ArticleMetadataError(error.rawMessage ?? error.message, {
    code: error.code ?? CONTENT_ERROR_CODES.INVALID_INPUT,
    filePath: error.filePath ?? fallbackPath,
    line: error.line ?? fallbackLine,
    field: error.field ?? null,
    cause: error,
  });
}

/**
 * Return true if the given string is a plausible 4-digit year.
 * @param {string} value
 * @returns {boolean}
 */
export function isPlausibleYear(value) {
  if (typeof value !== 'string' || !/^\d{4}$/.test(value)) return false;
  const number = Number(value);
  return number >= MIN_YEAR && number <= MAX_YEAR;
}

/**
 * Infer the publication year from a filename and, as a fallback, the file content.
 * Priority:
 *   1. Leading year prefix (`2024...`, `2026 抖音...`)
 *   2. Any standalone 4-digit year in the filename (`官方 2026科普百强榜...`)
 *   3. `更新时间：YYYY` marker in the article body
 * @param {string} filename
 * @param {string} [content]
 * @returns {string} four-digit year
 */
export function inferYear(filename, content = '') {
  if (typeof filename !== 'string' || filename.trim() === '') {
    throw new ArticleMetadataError('Filename must be a non-empty string');
  }
  const base = path.basename(filename);

  const leading = base.match(/^(\d{4})/);
  if (leading && isPlausibleYear(leading[1])) return leading[1];
  if (leading) {
    throw new ArticleMetadataError(`Leading year in "${base}" is out of range: ${leading[1]}`);
  }

  const embedded = base.match(/(?<!\d)(19\d{2}|20\d{2})(?!\d)/);
  if (embedded && isPlausibleYear(embedded[1])) return embedded[1];

  const updated = /更新时间[：:]\s*(\d{4})/u.exec(content);
  if (updated && isPlausibleYear(updated[1])) return updated[1];

  throw new ArticleMetadataError(
    `Cannot infer year for "${base}": no leading/embedded year and no valid 更新时间 marker`,
  );
}

/**
 * Split an article filename into its title and source.
 * Convention: `<title>--<source>.md` (last `--` is the separator).
 * @param {string} filename
 * @returns {{ title: string, source: string }}
 */
export function parseTitleAndSource(filename) {
  if (typeof filename !== 'string' || !filename.endsWith(MARKDOWN_EXT)) {
    throw new ArticleMetadataError(`Expected a ${MARKDOWN_EXT} filename, received: ${String(filename)}`);
  }
  const stem = path.basename(filename, MARKDOWN_EXT);
  const separator = stem.lastIndexOf('--');
  if (separator <= 0 || separator === stem.length - 2) {
    throw new ArticleMetadataError(`Filename must follow "<title>--<source>.md": ${filename}`);
  }

  const title = stem.slice(0, separator).replace(/^\d{4}\s*/, '').trim();
  const source = stem.slice(separator + 2).trim();
  if (!title) {
    throw new ArticleMetadataError(`Empty title in filename: ${filename}`);
  }
  if (!source) {
    throw new ArticleMetadataError(`Empty source in filename: ${filename}`);
  }
  return { title, source };
}

/**
 * Count Unicode code points (what a human would call characters).
 * @param {string} text
 * @returns {number}
 */
export function countCharacters(text) {
  if (typeof text !== 'string') {
    throw new ArticleMetadataError('Content must be a string');
  }
  return Array.from(text).length;
}

/**
 * Compute the lowercase SHA-256 hex digest of the raw file bytes.
 * @param {Buffer | Uint8Array | string} bytes
 * @returns {string}
 */
export function computeSha256(bytes) {
  if (bytes === null || bytes === undefined) {
    throw new ArticleMetadataError('Cannot hash missing content');
  }
  return createHash('sha256').update(bytes).digest('hex');
}

/**
 * Build a manifest entry from a file's relative path and raw bytes.
 * The original bytes are hashed verbatim; decoding is strict UTF-8.
 * @param {string} relativePath path relative to the repository root, using `/`
 * @param {Buffer} bytes
 * @returns {object}
 */
export function buildEntry(relativePath, bytes) {
  let normalized;
  try {
    normalized = validateRelativePath(relativePath);
  } catch (error) {
    throw asMetadataError(error, typeof relativePath === 'string' ? relativePath : null, 1);
  }
  if (!Buffer.isBuffer(bytes) || bytes.length === 0) {
    throw new ArticleMetadataError('Article file is empty or unreadable', {
      code: CONTENT_ERROR_CODES.UNREADABLE_FILE,
      filePath: normalized,
      line: 1,
    });
  }

  const normalized = relativePath.split(path.sep).join('/');
  const filename = path.posix.basename(normalized);
  const expectedDir = path.posix.join('content/articles', '');
  if (!normalized.startsWith(expectedDir)) {
    throw new ArticleMetadataError(`Article is outside ${expectedDir}: ${normalized}`);
  }

  let content;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw new ArticleMetadataError(`Article is not valid UTF-8: ${normalized}`, { cause });
  }

  const year = inferYear(filename, content);
  const directoryYear = normalized.split('/')[2];
  if (directoryYear !== year) {
    throw new ArticleMetadataError(
      `Year mismatch for ${normalized}: directory says ${directoryYear}, inferred ${year}`,
    );
  }

  const { title, source } = parseTitleAndSource(filename);
  return {
    filename,
    path: normalized,
    year,
    title,
    source,
    charCount: countCharacters(content),
    byteCount: bytes.length,
    sha256: computeSha256(bytes),
  };
}

import fs from 'node:fs';
import path from 'node:path';
import {
  CATEGORIES,
  CHANNELS,
  FRONTMATTER_DELIMITER,
  REQUIRED_FIELDS,
  RISK_LEVELS,
  STATUSES,
} from '../../../scripts/normalize-frontmatter/schema.mjs';
import {
  CONTENT_ERROR_CODES,
  CONTENT_EXIT_CODES,
  ContentError,
  ContentErrorList,
  ContentValidationError,
} from '../../errors/content-errors.mjs';

export const ARTICLES_DIR = 'content/articles';
export const MIN_YEAR = 1900;
export const MAX_YEAR = 2100;
export const MARKDOWN_EXT = '.md';

const ENUM_BY_FIELD = Object.freeze({
  channel: CHANNELS,
  category: CATEGORIES,
  status: STATUSES,
  riskLevel: RISK_LEVELS,
});

const FRONTMATTER_LINE = /^([A-Za-z][A-Za-z0-9_]*)\s*:\s*(.*)$/;

function fail(code, message, options = {}) {
  return new ContentValidationError(message, { code, ...options });
}

/**
 * Validate a path relative to the repository root against path traversal,
 * absolute paths, Windows drive prefixes, and the `content/articles/<year>/`
 * layout. Returns the normalized POSIX relative path.
 * @param {string} relativePath
 * @param {{ filePath?: string, line?: number }} [location]
 * @returns {string}
 */
export function validateRelativePath(relativePath, location = {}) {
  if (typeof relativePath !== 'string' || relativePath.trim() === '') {
    throw fail(CONTENT_ERROR_CODES.PATH_TRAVERSAL, 'Relative path must be a non-empty string', {
      filePath: location.filePath ?? null,
      line: location.line ?? 1,
    });
  }
  if (relativePath.includes('\0')) {
    throw fail(CONTENT_ERROR_CODES.PATH_TRAVERSAL, 'Path contains a NUL byte', {
      filePath: relativePath,
      line: 1,
    });
  }
  const normalizedInput = relativePath.replace(/\\/g, '/');
  if (/^[A-Za-z]:/.test(normalizedInput) || normalizedInput.startsWith('/')
      || /^\.\.(?:\/|$)/.test(normalizedInput)) {
    throw fail(
      CONTENT_ERROR_CODES.PATH_TRAVERSAL,
      `Path escapes the articles root: ${relativePath}`,
      { filePath: relativePath, line: 1 },
    );
  }
  const segments = normalizedInput.split('/');
  if (segments.some((segment) => segment === '..' || segment === '.')) {
    throw fail(
      CONTENT_ERROR_CODES.PATH_TRAVERSAL,
      `Path contains traversal or dot segments: ${relativePath}`,
      { filePath: relativePath, line: 1 },
    );
  }
  const normalized = segments.join('/');
  if (!normalized.startsWith(`${ARTICLES_DIR}/`) || normalized.split('/').length !== 4
      || !normalized.endsWith(MARKDOWN_EXT)) {
    throw fail(
      CONTENT_ERROR_CODES.PATH_TRAVERSAL,
      `Article path must match ${ARTICLES_DIR}/<year>/<title>.md: ${relativePath}`,
      { filePath: relativePath, line: 1 },
    );
  }
  return normalized;
}

/** Strictly decode raw bytes as UTF-8, reporting file path and line 1 on failure. */
export function decodeUtf8(bytes, filePath, line = 1) {
  if (!Buffer.isBuffer(bytes) && !(bytes instanceof Uint8Array)) {
    throw fail(CONTENT_ERROR_CODES.INVALID_INPUT, 'Article bytes must be a Buffer', {
      filePath,
      line,
    });
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (cause) {
    throw fail(CONTENT_ERROR_CODES.INVALID_UTF8, 'Article is not valid UTF-8', {
      filePath,
      line,
      cause,
    });
  }
}

/**
 * Parse frontmatter with exact 1-based line tracking for each diagnostic.
 * @param {string} text
 * @param {string} filePath
 * @returns {{ fields: Record<string, string>, fieldLines: Record<string, number>, body: string, bodyLine: number }}
 */
export function parseFrontmatterWithLines(text, filePath) {
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0] !== FRONTMATTER_DELIMITER) {
    throw fail(
      CONTENT_ERROR_CODES.MISSING_FRONTMATTER,
      `Missing leading "${FRONTMATTER_DELIMITER}" frontmatter delimiter`,
      { filePath, line: 1 },
    );
  }
  const closing = lines.indexOf(FRONTMATTER_DELIMITER, 1);
  if (closing === -1) {
    throw fail(
      CONTENT_ERROR_CODES.UNCLOSED_FRONTMATTER,
      `Unclosed "${FRONTMATTER_DELIMITER}" frontmatter delimiter`,
      { filePath, line: lines.length },
    );
  }

  const fields = {};
  const fieldLines = {};
  for (let i = 1; i < closing; i += 1) {
    const lineNumber = i + 1;
    const raw = lines[i];
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    const match = FRONTMATTER_LINE.exec(raw);
    if (!match) {
      throw fail(
        CONTENT_ERROR_CODES.INVALID_FRONTMATTER_LINE,
        `Malformed frontmatter line: ${raw}`,
        { filePath, line: lineNumber },
      );
    }
    const [, key, rawValue] = match;
    if (Object.hasOwn(fields, key)) {
      throw fail(
        CONTENT_ERROR_CODES.DUPLICATE_FRONTMATTER_KEY,
        `Duplicate frontmatter key: ${key}`,
        { filePath, line: lineNumber, field: key },
      );
    }
    fields[key] = rawValue.startsWith('"') && rawValue.endsWith('"') && rawValue.length >= 2
      ? rawValue.slice(1, -1)
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\')
      : rawValue;
    fieldLines[key] = lineNumber;
  }

  return {
    fields,
    fieldLines,
    body: lines.slice(closing + 1).join('\n'),
    bodyLine: closing + 2,
  };
}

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

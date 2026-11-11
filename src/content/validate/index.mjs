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

/** Validate the year field against the accepted numeric range and directory year. */
export function validateYear(year, filePath, line, directoryYear = null) {
  if (typeof year !== 'string' || !/^\d{4}$/.test(year)) {
    throw fail(CONTENT_ERROR_CODES.INVALID_YEAR, `Invalid year "${String(year)}"; expected 4 digits`, {
      filePath, line, field: 'year',
    });
  }
  const value = Number(year);
  if (value < MIN_YEAR || value > MAX_YEAR) {
    throw fail(
      CONTENT_ERROR_CODES.INVALID_YEAR,
      `Year ${year} is outside the accepted range ${MIN_YEAR}-${MAX_YEAR}`,
      { filePath, line, field: 'year' },
    );
  }
  if (directoryYear !== null && directoryYear !== year) {
    throw fail(
      CONTENT_ERROR_CODES.INVALID_YEAR,
      `Year ${year} does not match directory year ${directoryYear}`,
      { filePath, line, field: 'year' },
    );
  }
  return year;
}

/**
 * Validate a single article's raw bytes against the full content contract.
 * Collects all field-level errors instead of stopping at the first one.
 *
 * @param {{ relativePath: string, bytes: Buffer }} article
 * @returns {{ relativePath: string, fields: Record<string, string>, body: string, lineCount: number }}
 * @throws {ContentValidationError}
 */
export function validateArticle(article) {
  if (!article || typeof article !== 'object') {
    throw fail(CONTENT_ERROR_CODES.INVALID_INPUT, 'Article must be an object');
  }
  const relativePath = validateRelativePath(article.relativePath);
  const directoryYear = relativePath.split('/')[2];
  const text = decodeUtf8(article.bytes, relativePath, 1);
  const { fields, fieldLines, body, bodyLine } = parseFrontmatterWithLines(text, relativePath);
  const errors = [];

  for (const key of REQUIRED_FIELDS) {
    const value = fields[key];
    if (typeof value !== 'string' || value.trim() === '') {
      errors.push(fail(
        CONTENT_ERROR_CODES.MISSING_REQUIRED_FIELD,
        `Missing or empty required field: ${key}`,
        { filePath: relativePath, line: fieldLines[key] ?? bodyLine, field: key },
      ));
    }
  }

  if (typeof fields.year === 'string' && fields.year.trim() !== '') {
    try {
      validateYear(fields.year.trim(), relativePath, fieldLines.year ?? bodyLine, directoryYear);
    } catch (error) {
      errors.push(error);
    }
  }

  for (const [key, allowed] of Object.entries(ENUM_BY_FIELD)) {
    if (typeof fields[key] === 'string' && fields[key] !== '' && !allowed.includes(fields[key])) {
      errors.push(fail(
        CONTENT_ERROR_CODES.INVALID_ENUM_VALUE,
        `Invalid ${key} "${fields[key]}"; allowed: ${allowed.join(', ')}`,
        { filePath: relativePath, line: fieldLines[key] ?? bodyLine, field: key },
      ));
    }
  }

  if (typeof fields.canonicalSlug === 'string' && fields.canonicalSlug !== '') {
    if (!/^[a-z0-9][a-z0-9-]*$/.test(fields.canonicalSlug)) {
      errors.push(fail(
        CONTENT_ERROR_CODES.INVALID_CANONICAL_SLUG,
        `Invalid canonicalSlug: ${fields.canonicalSlug}`,
        { filePath: relativePath, line: fieldLines.canonicalSlug ?? bodyLine, field: 'canonicalSlug' },
      ));
    }
  }

  if (body.trim() === '') {
    errors.push(fail(
      CONTENT_ERROR_CODES.EMPTY_BODY,
      'Article body is empty',
      { filePath: relativePath, line: bodyLine },
    ));
  }

  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) throw new ContentErrorList(errors);

  return {
    relativePath,
    fields,
    fieldLines,
    body,
    lineCount: text.replace(/\r\n?/g, '\n').split('\n').length,
  };
}

/**
 * Validate a corpus of articles, including corpus-level duplicate canonicalSlug
 * detection. Always returns a full report; never silently skips bad files.
 * @param {Array<{ relativePath: string, bytes: Buffer }>} articles
 * @returns {{ total: number, valid: number, errors: ContentValidationError[], slugs: Map<string, string> }}
 */
export function validateArticles(articles) {
  if (!Array.isArray(articles)) {
    throw fail(CONTENT_ERROR_CODES.INVALID_INPUT, 'Articles must be an array');
  }
  const errors = [];
  const slugs = new Map();
  let passed = 0;
  let duplicates = 0;

  for (const article of articles) {
    const relativePath = article?.relativePath ?? null;
    try {
      const result = validateArticle(article);
      passed += 1;
      const slug = result.fields.canonicalSlug;
      const previous = slugs.get(slug);
      if (previous !== undefined) {
        duplicates += 1;
        errors.push(fail(
          CONTENT_ERROR_CODES.DUPLICATE_CANONICAL_SLUG,
          `Duplicate canonicalSlug "${slug}" (first seen in ${previous})`,
          {
            filePath: result.relativePath,
            line: result.fieldLines.canonicalSlug ?? 1,
            field: 'canonicalSlug',
          },
        ));
      } else {
        slugs.set(slug, result.relativePath);
      }
    } catch (error) {
      const list = error instanceof ContentErrorList ? error.errors : [error];
      errors.push(...list.map((item) => item instanceof ContentError
        ? item
        : new ContentValidationError(item.message, {
          code: CONTENT_ERROR_CODES.INVALID_INPUT,
          filePath: relativePath,
          line: 1,
          cause: item,
        })));
    }
  }

  return { total: articles.length, valid: passed - duplicates, errors, slugs };
}

/**
 * Read article files from `<root>/content/articles/<year>/*.md` strictly.
 * Path traversal attempts inside the directory are recorded as errors rather
 * than silently ignored; invalid UTF-8 bytes are read raw and validated later.
 * @param {string} root
 * @returns {{ articles: Array<{ relativePath: string, bytes: Buffer }>, pathErrors: ContentValidationError[] }}
 */
export function readArticleFiles(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    throw fail(CONTENT_ERROR_CODES.INVALID_ROOT, 'Repository root must be a non-empty string');
  }
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw fail(CONTENT_ERROR_CODES.INVALID_ROOT, `Repository root does not exist: ${root}`);
  }
  const articlesRoot = path.join(root, ARTICLES_DIR);
  if (!fs.existsSync(articlesRoot) || !fs.statSync(articlesRoot).isDirectory()) {
    throw fail(CONTENT_ERROR_CODES.MISSING_ARTICLES_DIR, `Missing articles directory: ${ARTICLES_DIR}`);
  }

  const articles = [];
  const pathErrors = [];
  const years = fs.readdirSync(articlesRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();

  for (const year of years) {
    const dir = path.join(articlesRoot, year);
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => (
      a.name.localeCompare(b.name, 'zh-Hans-CN')
    ))) {
      const relativePath = `${ARTICLES_DIR}/${year}/${entry.name}`;
      try {
        validateRelativePath(relativePath);
      } catch (error) {
        pathErrors.push(error);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(MARKDOWN_EXT)) continue;
      const absolutePath = path.join(dir, entry.name);
      let bytes;
      try {
        bytes = fs.readFileSync(absolutePath);
      } catch (cause) {
        pathErrors.push(new ContentError(
          cause instanceof Error ? cause.message : String(cause),
          {
            code: CONTENT_ERROR_CODES.UNREADABLE_FILE,
            filePath: relativePath,
            line: 1,
            cause,
          },
        ));
        continue;
      }
      articles.push({ relativePath, bytes });
    }
  }
  return { articles, pathErrors };
}

/**
 * Validate the entire corpus under `<root>` without mutating any file.
 * @param {string} root
 * @returns {{ total: number, valid: number, errors: ContentValidationError[], slugs: Map<string, string> }}
 */
export function validateCorpus(root) {
  const { articles, pathErrors } = readArticleFiles(root);
  const report = validateArticles(articles);
  const errors = [...pathErrors, ...report.errors];
  if (articles.length === 0 && pathErrors.length === 0) {
    errors.push(fail(CONTENT_ERROR_CODES.EMPTY_CORPUS, 'No articles found', { filePath: ARTICLES_DIR }));
  }
  return {
    total: articles.length + pathErrors.length,
    valid: report.valid,
    errors,
    slugs: report.slugs,
  };
}

/**
 * Validate the corpus and throw a single aggregate error when any failure exists.
 * @param {string} root
 * @returns {{ total: number, valid: number, slugs: Map<string, string> }}
 */
export function assertValidCorpus(root) {
  const report = validateCorpus(root);
  if (report.errors.length > 0) throw new ContentErrorList(report.errors);
  return report;
}

export {
  CONTENT_ERROR_CODES,
  CONTENT_EXIT_CODES,
  ContentError,
  ContentErrorList,
  ContentValidationError,
};

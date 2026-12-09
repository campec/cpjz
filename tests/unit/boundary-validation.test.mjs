import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONTENT_ERROR_CODES,
  CONTENT_EXIT_CODES,
  ContentError,
  ContentErrorList,
  exitCodeForError,
  toContentError,
} from '../../src/errors/content-errors.mjs';
import {
  MAX_YEAR,
  MIN_YEAR,
  buildEntry,
  inferYear,
} from '../../scripts/generate-manifest/article-meta.mjs';
import {
  decodeUtf8,
  parseFrontmatterWithLines,
  validateArticle,
  validateArticles,
  validateRelativePath,
  validateYear,
} from '../../src/content/validate/index.mjs';
import {
  makeArticle,
  readArticleFixture,
} from '../fixtures/helpers.mjs';

test('validateRelativePath allows canonical layout and rejects traversal variants', () => {
  const valid = 'content/articles/2026/2026 抖音内容手册--经济观察.md';
  assert.equal(validateRelativePath(valid), valid);
  assert.equal(validateRelativePath(valid.replace(/\//g, '\\')), valid);

  const invalid = [
    '', null, 42,
    `${valid}\0`,
    `/${valid}`,
    'C:/workspace/' + valid,
    '../' + valid,
    'content/articles/2026/../2026/a.md',
    'content/articles/2026/./a.md',
    'content/articles/a.md',
    'content/articles/2026/a.md/b.md',
    'content/articles/2026/a.txt',
  ];
  for (const input of invalid) {
    assert.throws(() => validateRelativePath(input), (error) => (
      error.code === CONTENT_ERROR_CODES.PATH_TRAVERSAL
    ), `expected PATH_TRAVERSAL for ${String(input)}`);
  }
});

test('decodeUtf8 strictly rejects truncated multi-byte sequences', () => {
  const bad = readArticleFixture('invalid-utf8-truncated.md');
  assert.throws(() => decodeUtf8(bad, 'content/articles/2026/a.md', 7), (error) => (
    error.code === CONTENT_ERROR_CODES.INVALID_UTF8
    && error.filePath === 'content/articles/2026/a.md'
    && error.line === 7
    && error.exitCode === CONTENT_EXIT_CODES.VALIDATION_FAILED
  ));
  assert.equal(decodeUtf8(Buffer.from('中文 📢', 'utf8'), 'a.md'), '中文 📢');
  assert.throws(() => decodeUtf8('string', 'a.md'), /Buffer/);
});

test('validateYear enforces range and directory agreement', () => {
  assert.equal(validateYear(String(MIN_YEAR), 'p', 1, String(MIN_YEAR)), String(MIN_YEAR));
  assert.equal(validateYear(String(MAX_YEAR), 'p', 1, String(MAX_YEAR)), String(MAX_YEAR));
  assert.throws(() => validateYear('1899', 'p', 1, '2026'), (error) => error.code === CONTENT_ERROR_CODES.INVALID_YEAR);
  assert.throws(() => validateYear('2101', 'p', 1, '2026'), (error) => error.code === CONTENT_ERROR_CODES.INVALID_YEAR);
  assert.throws(() => validateYear('26', 'p', 1), (error) => error.code === CONTENT_ERROR_CODES.INVALID_YEAR);
  assert.throws(() => validateYear('2026', 'p', 1, '2024'), (error) => error.code === CONTENT_ERROR_CODES.INVALID_YEAR);
});

test('parseFrontmatterWithLines reports duplicate keys and malformed lines accurately', () => {
  const duplicate = '---\ntitle: A\ntitle: B\n---\n正文';
  assert.throws(() => parseFrontmatterWithLines(duplicate, 'p'), (error) => (
    error.code === CONTENT_ERROR_CODES.DUPLICATE_FRONTMATTER_KEY
    && error.line === 3
    && error.field === 'title'
  ));
  const malformed = '---\ntitle: A\nbad line\n---\n正文';
  assert.throws(() => parseFrontmatterWithLines(malformed, 'p'), (error) => (
    error.code === CONTENT_ERROR_CODES.INVALID_FRONTMATTER_LINE && error.line === 3
  ));
});

test('validateArticle collects multiple field errors in a ContentErrorList', () => {
  const doc = [
    '---',
    'year: 1800',
    'channel: unknown-channel',
    'canonicalSlug: Invalid_Slug!',
    '---',
    '',
  ].join('\n');
  const article = {
    relativePath: 'content/articles/2026/2026 测试--来源.md',
    bytes: Buffer.from(doc, 'utf8'),
  };
  assert.throws(() => validateArticle(article), (error) => (
    error instanceof ContentErrorList
    && error.errors.some((e) => e.code === CONTENT_ERROR_CODES.MISSING_REQUIRED_FIELD)
    && error.errors.some((e) => e.code === CONTENT_ERROR_CODES.INVALID_YEAR)
    && error.errors.some((e) => e.code === CONTENT_ERROR_CODES.INVALID_ENUM_VALUE)
    && error.errors.some((e) => e.code === CONTENT_ERROR_CODES.INVALID_CANONICAL_SLUG)
    && error.errors.some((e) => e.code === CONTENT_ERROR_CODES.EMPTY_BODY)
  ));
});

test('validateArticles never silently skips invalid files', () => {
  const good = makeArticle('content/articles/2026/2026 指南--来源.md', '正文');
  const report = validateArticles([good, { relativePath: 'bad.txt', bytes: Buffer.from('x') }, null]);
  assert.equal(report.total, 3);
  assert.equal(report.valid, 1);
  assert.equal(report.errors.length, 2);
});

test('buildEntry validates path, UTF-8, directory year and hashes raw bytes', () => {
  const bytes = Buffer.from('内容', 'utf8');
  const entry = buildEntry('content/articles/2026/2026 测试--来源.md', bytes);
  assert.equal(entry.charCount, 2);
  assert.equal(entry.byteCount, bytes.length);
  assert.equal(entry.sha256.length, 64);
  assert.equal(inferYear('2026 测试--来源.md'), '2026');

  assert.throws(() => buildEntry('../outside.md', bytes), (error) => error.code === CONTENT_ERROR_CODES.PATH_TRAVERSAL);
  assert.throws(
    () => buildEntry('content/articles/2026/2026 测试--来源.md', Buffer.alloc(0)),
    (error) => error.code === CONTENT_ERROR_CODES.UNREADABLE_FILE,
  );
  assert.throws(
    () => buildEntry('content/articles/2026/2026 测试--来源.md', readArticleFixture('invalid-utf8-truncated.md')),
    (error) => error.code === CONTENT_ERROR_CODES.INVALID_UTF8,
  );
  assert.throws(
    () => buildEntry('content/articles/2024/2026 测试--来源.md', bytes),
    (error) => error.code === CONTENT_ERROR_CODES.INVALID_YEAR,
  );
});

test('ContentError formatting, JSON conversion, exit codes and wrapping are stable', () => {
  const error = new ContentError('bad payload', {
    code: CONTENT_ERROR_CODES.INVALID_YEAR,
    filePath: 'content/articles/2026/a.md',
    line: 4,
    field: 'year',
  });
  assert.equal(error.location, 'content/articles/2026/a.md:4');
  assert.equal(error.format(), 'content/articles/2026/a.md:4: [INVALID_YEAR] bad payload');
  assert.deepEqual(error.toJSON(), {
    code: 'INVALID_YEAR',
    filePath: 'content/articles/2026/a.md',
    line: 4,
    field: 'year',
    message: 'bad payload',
    formatted: error.format(),
    exitCode: CONTENT_EXIT_CODES.VALIDATION_FAILED,
  });
  assert.equal(exitCodeForError(error), CONTENT_EXIT_CODES.VALIDATION_FAILED);
  assert.equal(exitCodeForError(new Error('boom')), CONTENT_EXIT_CODES.INPUT_ERROR);
  const wrapped = toContentError(Object.assign(new Error('missing'), { code: 'ENOENT' }), { filePath: 'p' });
  assert.equal(wrapped.code, CONTENT_ERROR_CODES.UNREADABLE_FILE);
  assert.equal(wrapped.exitCode, CONTENT_EXIT_CODES.IO_ERROR);
  assert.equal(toContentError(error), error);
});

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

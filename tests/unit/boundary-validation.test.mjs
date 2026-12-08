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

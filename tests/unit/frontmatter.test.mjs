import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FRONTMATTER_VERSION,
  FrontmatterError,
  assertValidFrontmatter,
  parseFrontmatter,
  serializeFrontmatter,
  validateFrontmatter,
} from '../../scripts/normalize-frontmatter/schema.mjs';
import {
  buildFrontmatter,
  inferCategory,
  inferRiskLevel,
  isSameNormalizedTitle,
  normalizeArticle,
  planNormalization,
} from '../../scripts/normalize-frontmatter/metadata.mjs';
import {
  decodeUtf8,
  parseFrontmatterWithLines,
  validateArticle,
} from '../../src/content/validate/index.mjs';
import {
  CONTENT_ERROR_CODES,
  CONTENT_EXIT_CODES,
} from '../../src/errors/content-errors.mjs';
import {
  makeArticle,
  readArticleFixture,
} from '../fixtures/helpers.mjs';

const PATH_A = 'content/articles/2026/2026 抖音内容手册快3大小倍投计划--经济观察.md';
const PATH_B = 'content/articles/2026/2026 抖音内容手册幸运快3导师一对一计划--浠水财经.md';
const PATH_C = 'content/articles/2024/2024全面说明：极速快3大小单双计划导师--广通财经.md';

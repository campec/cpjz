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

test('buildFrontmatter backfills all required and traceability fields', () => {
  const body = '导师带赚，两期必中，点击注册即可';
  const bytes = Buffer.from(body, 'utf8');
  const fields = buildFrontmatter({ relativePath: PATH_A, bytes });
  assert.equal(fields.title, '抖音内容手册快3大小倍投计划');
  assert.equal(fields.year, '2026');
  assert.equal(fields.source, '经济观察');
  assert.equal(fields.channel, 'douyin');
  assert.equal(fields.category, 'guide');
  assert.equal(fields.status, 'reviewed');
  assert.equal(fields.riskLevel, 'high');
  assert.equal(fields.frontmatterVersion, FRONTMATTER_VERSION);
  assert.equal(fields.originalPath, PATH_A);
  assert.match(fields.canonicalSlug, /^[a-z0-9][a-z0-9-]*$/);
  assert.equal(fields.sourceHash.length, 64);
  assert.deepEqual(validateFrontmatter(fields), []);
  assert.doesNotThrow(() => assertValidFrontmatter(fields));
});

test('buildFrontmatter preserves traceability fields when re-normalizing existing frontmatter', () => {
  const original = makeArticle(PATH_A, '点击注册即可', {
    originalPath: 'legacy/old-name.md',
    originalTitle: '旧标题',
    originalSource: '旧来源',
    sourceHash: 'a'.repeat(64),
  });
  const fields = buildFrontmatter({ relativePath: PATH_A, bytes: original.bytes });
  assert.equal(fields.originalPath, 'legacy/old-name.md');
  assert.equal(fields.originalTitle, '旧标题');
  assert.equal(fields.originalSource, '旧来源');
  assert.equal(fields.sourceHash, 'a'.repeat(64));
});

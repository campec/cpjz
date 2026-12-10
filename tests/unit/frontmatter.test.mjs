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

test('normalizeArticle round-trips the body without mutating content', () => {
  const body = '正文含空格、中文标点：与 emoji 📢\n第二行';
  const bytes = Buffer.from(body, 'utf8');
  const result = normalizeArticle({ relativePath: PATH_C, bytes });
  assert.equal(result.body, body);
  const parsed = parseFrontmatter(result.document);
  assert.ok(parsed);
  assert.equal(parsed.body, body);
  assert.equal(parsed.fields.title, '全面说明：极速快3大小单双计划导师');
});

test('planNormalization keeps identical slugs unique for repeated title prefixes', () => {
  const plan = planNormalization([
    { relativePath: PATH_A, bytes: Buffer.from('正文A', 'utf8') },
    { relativePath: PATH_B, bytes: Buffer.from('正文B', 'utf8') },
  ]);
  assert.equal(plan.length, 2);
  assert.ok(isSameNormalizedTitle(plan[0].fields.title, plan[1].fields.title));
  assert.notEqual(plan[0].fields.canonicalSlug, plan[1].fields.canonicalSlug);
  assert.ok(plan[0].collisionGroup !== null);
  assert.equal(plan[0].collisionGroup, plan[1].collisionGroup);
  for (const item of plan) assert.doesNotThrow(() => assertValidFrontmatter(item.fields));
});

test('inferRiskLevel and inferCategory cover high, medium and low signals', () => {
  assert.equal(inferRiskLevel('导师带赚必中包赔'), 'high');
  assert.equal(inferRiskLevel('点击注册即可'), 'medium');
  assert.equal(inferRiskLevel('普通科普内容'), 'low');
  assert.throws(() => inferRiskLevel(null), FrontmatterError);
  assert.equal(inferCategory('抖音创作指南', ''), 'guide');
  assert.equal(inferCategory('抖音热点通报', ''), 'news');
  assert.equal(inferCategory('抖音趋势展望', '普通正文'), 'analysis');
  assert.equal(inferCategory('抖音权威简报app下载', ''), 'promotion');
  assert.equal(inferCategory('普通标题', '普通正文'), 'general');
  assert.throws(() => inferCategory(null, ''), FrontmatterError);
});

test('buildFrontmatter rejects directory/year mismatch, bad UTF-8 and empty bytes', () => {
  assert.throws(
    () => buildFrontmatter({ relativePath: 'content/articles/2026/2024旧文--来源.md', bytes: Buffer.from('正文') }),
    /Year mismatch/,
  );
  assert.throws(
    () => buildFrontmatter({ relativePath: PATH_A, bytes: readArticleFixture('invalid-utf8-truncated.md') }),
    FrontmatterError,
  );
  assert.throws(() => buildFrontmatter({ relativePath: PATH_A, bytes: Buffer.alloc(0) }), FrontmatterError);
});

test('serializeFrontmatter and parseFrontmatter round-trip CJK punctuation and escapes', () => {
  const fields = {
    title: '含 "引号" 与：中文标点',
    year: '2026',
    source: '测试来源',
    canonicalSlug: '2026-test',
  };
  const document = serializeFrontmatter(fields, '正文 📢\n第二行');
  const parsed = parseFrontmatter(document);
  assert.equal(parsed.fields.title, fields.title);
  assert.equal(parsed.body, '正文 📢\n第二行');
  assert.equal(serializeFrontmatter({ 'bad-key': 'x' }, ''), serializeFrontmatter({ 'bad-key': 'x' }, ''));
  assert.throws(() => serializeFrontmatter({ 'bad-key': 'x' }, ''), FrontmatterError);
});

test('parseFrontmatterWithLines handles BOM and CRLF with exact line numbers', () => {
  const bytes = readArticleFixture('bom-frontmatter.md');
  const text = decodeUtf8(bytes, PATH_A, 1);
  const parsed = parseFrontmatterWithLines(text, PATH_A);
  assert.equal(parsed.fields.title, '含空格 与：中文标点');
  assert.equal(parsed.fieldLines.title, 2);
  assert.equal(parsed.body, '正文📢');
  assert.equal(parsed.bodyLine, 4);
});

test('parseFrontmatterWithLines reports unclosed frontmatter at the last line', () => {
  const text = decodeUtf8(readArticleFixture('unclosed-frontmatter.md'), PATH_A, 1);
  assert.throws(() => parseFrontmatterWithLines(text, PATH_A), (error) => (
    error.code === CONTENT_ERROR_CODES.UNCLOSED_FRONTMATTER && error.line === 3
  ));
});

test('validateArticle accepts a generated article and reports exact diagnostics for bad ones', () => {
  const valid = validateArticle(makeArticle(PATH_A, '正文'));
  assert.equal(valid.relativePath, PATH_A);
  assert.equal(valid.fields.year, '2026');

  const noFrontmatter = { relativePath: PATH_A, bytes: Buffer.from('正文') };
  assert.throws(() => validateArticle(noFrontmatter), (error) => (
    error.code === CONTENT_ERROR_CODES.MISSING_FRONTMATTER && error.line === 1
      && error.exitCode === CONTENT_EXIT_CODES.VALIDATION_FAILED
  ));

  const badUtf8 = { relativePath: PATH_A, bytes: readArticleFixture('invalid-utf8-truncated.md') };
  assert.throws(() => validateArticle(badUtf8), (error) => (
    error.code === CONTENT_ERROR_CODES.INVALID_UTF8 && error.line === 1
  ));
});

test('validateArticles detects duplicate canonicalSlug across articles', () => {
  const first = makeArticle(PATH_A, '正文A');
  const second = makeArticle(PATH_A, '正文B', { canonicalSlug: '2026-dup-slug' });
  const third = makeArticle(PATH_B, '正文C', { canonicalSlug: '2026-dup-slug' });
  const report = validateArticles([first, second, third]);
  assert.equal(report.total, 3);
  assert.ok(report.errors.some((error) => error.code === CONTENT_ERROR_CODES.DUPLICATE_CANONICAL_SLUG));
});

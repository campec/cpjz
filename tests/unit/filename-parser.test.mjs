import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FrontmatterError,
} from '../../scripts/normalize-frontmatter/schema.mjs';
import {
  buildCanonicalSlug,
  detectTitleCollisions,
  inferChannel,
  normalizeTitle,
  parseArticleFilename,
  shortHash,
  titleComparisonKey,
} from '../../scripts/normalize-frontmatter/filename-parser.mjs';
import {
  ArticleMetadataError,
  inferYear,
  parseTitleAndSource,
} from '../../scripts/generate-manifest/article-meta.mjs';
import {
  FIXTURE_ROOT,
  readFilenameFixture,
} from '../fixtures/helpers.mjs';

const fixtures = {
  spaces: readFilenameFixture('spaces-and-ascii.md'),
  cjk: readFilenameFixture('cjk-punctuation.md'),
  prefixA: readFilenameFixture('repeated-title-prefix-a.md'),
  prefixB: readFilenameFixture('repeated-title-prefix-b.md'),
  collisionA: readFilenameFixture('exact-collision-a.md'),
  collisionB: readFilenameFixture('exact-collision-b.md'),
  fullWidth: readFilenameFixture('full-width-alnum.md'),
  multiSep: readFilenameFixture('multiple-separators.md'),
  bom: readFilenameFixture('bom-prefix.md'),
};

test('parseArticleFilename handles spaces in year-prefixed titles', () => {
  const parsed = parseArticleFilename(fixtures.spaces);
  assert.equal(parsed.year, '2026');
  assert.equal(parsed.title, '抖音成效综述分分快3助赢计划');
  assert.equal(parsed.originalTitle, '抖音成效综述分分快3助赢计划');
  assert.equal(parsed.source, '独家财经');
  assert.equal(parsed.channel, 'douyin');
});

test('parseArticleFilename handles CJK punctuation without a space after the year', () => {
  const parsed = parseArticleFilename(fixtures.cjk);
  assert.equal(parsed.year, '2024');
  assert.equal(parsed.title, '全面说明：极速快3大小单双计划导师');
  assert.equal(parsed.source, '广通财经');
});

test('parseArticleFilename splits on the last "--" separator', () => {
  const parsed = parseArticleFilename(fixtures.multiSep);
  assert.equal(parsed.title, '深度解析--快3计划');
  assert.equal(parsed.source, '华夏财经');
});

test('parseArticleFilename strips BOM before reading the year', () => {
  const parsed = parseArticleFilename(fixtures.bom);
  assert.equal(parsed.year, '2026');
  assert.equal(parsed.channel, 'baidu');
  assert.equal(parsed.source, '阆中财经');
});

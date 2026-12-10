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

test('normalizeTitle collapses whitespace, full-width ASCII and decorative brackets', () => {
  assert.equal(normalizeTitle(fixtures.fullWidth), '抖音权威简报LUCKY快3');
  assert.equal(normalizeTitle('【2026　抖音　指南】'), '抖音 指南');
  assert.equal(normalizeTitle('2024全面说明：极速快3'), '全面说明：极速快3');
  assert.throws(() => normalizeTitle(null), FrontmatterError);
  assert.throws(() => normalizeTitle('2026'), FrontmatterError);
  assert.throws(() => normalizeTitle('【】'), FrontmatterError);
});

test('titleComparisonKey ignores all separators, casing and punctuation', () => {
  assert.equal(titleComparisonKey('2026 抖音内容手册：快3 计划'), titleComparisonKey('抖音内容手册快3计划'));
  assert.equal(
    titleComparisonKey('2024全面说明：极速快3大小单双计划导师'),
    titleComparisonKey('全面说明，极速快3大小单双计划导师'),
  );
  assert.notEqual(titleComparisonKey('抖音内容手册快3大小倍投计划'), titleComparisonKey('抖音热点通报幸运快3平台入口'));
});

test('inferChannel applies ordered channel rules and falls back to web', () => {
  assert.equal(inferChannel('2026 抖音创作指南'), 'douyin');
  assert.equal(inferChannel('2026 百度锁定：快3'), 'baidu');
  assert.equal(inferChannel('2026 百家号专刊'), 'baijiahao');
  assert.equal(inferChannel('2026 抖音与百度联名'), 'douyin');
  assert.equal(inferChannel('2026 年度科普榜单'), 'web');
  assert.throws(() => inferChannel(123), FrontmatterError);
});

test('parseArticleFilename rejects malformed fixtures with stable errors', () => {
  const cases = [
    [readFilenameFixture('missing-year.md'), /missing a leading year/],
    [readFilenameFixture('empty-source.md'), /Empty source/],
    [readFilenameFixture('empty-title.md'), /Empty title/],
    [readFilenameFixture('no-separator.md'), /must follow/],
    [readFilenameFixture('wrong-extension.txt'), /\.md filename/],
    ['', /\.md filename/],
    [null, /\.md filename/],
  ];
  for (const [input, pattern] of cases) {
    assert.throws(() => parseArticleFilename(input), (error) => (
      error instanceof FrontmatterError && pattern.test(error.rawMessage)
    ));
  }
});

test('parseTitleAndSource and inferYear agree with the filename parser on valid fixtures', () => {
  for (const [key, filename] of Object.entries(fixtures)) {
    if (key === 'collisionB') continue;
    const fromParser = parseArticleFilename(filename);
    assert.equal(parseTitleAndSource(filename).title, fromParser.title);
    assert.equal(parseTitleAndSource(filename).source, fromParser.source);
    assert.equal(inferYear(filename), fromParser.year);
  }
  assert.throws(() => parseTitleAndSource(fixtures.bom), ArticleMetadataError);
});

test('shortHash is deterministic and distinguishes distinct paths', () => {
  assert.equal(shortHash(fixtures.collisionA), shortHash(fixtures.collisionA));
  assert.match(shortHash(fixtures.collisionA), /^[0-9a-f]{8}$/);
  assert.notEqual(shortHash(fixtures.collisionA), shortHash(fixtures.collisionB));
});

test('buildCanonicalSlug is ASCII-only, bounded, and disambiguates collisions', () => {
  const metaA = parseArticleFilename(fixtures.collisionA);
  const metaB = parseArticleFilename(fixtures.collisionB);
  const base = buildCanonicalSlug(metaA);
  assert.equal(base, buildCanonicalSlug(metaB));
  assert.match(base, /^[a-z0-9][a-z0-9-]*$/);
  assert.ok(base.length <= 96);
  assert.notEqual(buildCanonicalSlug(metaA, fixtures.collisionA), buildCanonicalSlug(metaB, fixtures.collisionB));
  assert.equal(
    buildCanonicalSlug(metaA, fixtures.collisionA),
    `${base}-${shortHash(fixtures.collisionA)}`,
  );
  assert.throws(() => buildCanonicalSlug({ year: '26', title: 'a', source: 'b' }), FrontmatterError);
});

test('detectTitleCollisions groups repeated title prefixes and exact duplicates', () => {
  const metas = [
    parseArticleFilename(fixtures.prefixA),
    parseArticleFilename(fixtures.prefixB),
    parseArticleFilename(fixtures.collisionA),
    parseArticleFilename(fixtures.collisionB),
    parseArticleFilename(fixtures.cjk),
  ];
  const groups = detectTitleCollisions(metas);
  assert.equal(groups.get(0), groups.get(1));
  assert.equal(groups.get(2), groups.get(3));
  assert.notEqual(groups.get(1), groups.get(2));
  assert.equal(groups.has(4), false);
});

test('fixture directory contains the documented regression cases', () => {
  const files = ['spaces-and-ascii.md', 'cjk-punctuation.md', 'repeated-title-prefix-a.md',
    'repeated-title-prefix-b.md', 'exact-collision-a.md', 'exact-collision-b.md',
    'full-width-alnum.md', 'multiple-separators.md', 'missing-year.md', 'empty-source.md',
    'empty-title.md', 'no-separator.md', 'wrong-extension.txt', 'bom-prefix.md'];
  for (const name of files) {
    assert.ok(FIXTURE_ROOT.endsWith('fixtures'));
    assert.ok(readFilenameFixture(name).length > 0, `fixture ${name} is empty`);
  }
});

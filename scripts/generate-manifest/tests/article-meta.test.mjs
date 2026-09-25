import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ArticleMetadataError,
  buildEntry,
  computeSha256,
  countCharacters,
  inferYear,
  isPlausibleYear,
  parseTitleAndSource,
} from '../article-meta.mjs';

test('isPlausibleYear accepts 4-digit years in range and rejects garbage', () => {
  assert.equal(isPlausibleYear('2024'), true);
  assert.equal(isPlausibleYear('2100'), true);
  assert.equal(isPlausibleYear('1899'), false);
  assert.equal(isPlausibleYear('2101'), false);
  assert.equal(isPlausibleYear('26'), false);
  assert.equal(isPlausibleYear(null), false);
});

test('inferYear resolves leading, embedded, and update-marker years', () => {
  assert.equal(inferYear('2024全面说明：导师--广通财经.md'), '2024');
  assert.equal(inferYear('2026 抖音成效综述分分快3--独家财经.md'), '2026');
  assert.equal(inferYear('官方 2026科普百强榜幸运快3--区域纵横.md'), '2026');
  assert.equal(
    inferYear('一分钟的总结篇：1分快3带赚老师--中原财经.md', '正文\n更新时间：2026年09月06日15时28分20秒'),
    '2026',
  );
});

test('inferYear rejects missing or out-of-range years', () => {
  assert.throws(() => inferYear(''), ArticleMetadataError);
  assert.throws(() => inferYear('无年份文章--来源.md', '没有任何时间标记'), ArticleMetadataError);
  assert.throws(() => inferYear('1800老文章--来源.md'), ArticleMetadataError);
  assert.throws(
    () => inferYear('一分钟读懂：1分快3--运城财经.md', '更新时间：2200年01月01日'),
    ArticleMetadataError,
  );
});

test('parseTitleAndSource strips year prefix and splits on the last separator', () => {
  assert.deepEqual(
    parseTitleAndSource('2024全面说明：极速快3--广通财经.md'),
    { title: '全面说明：极速快3', source: '广通财经' },
  );
  assert.deepEqual(
    parseTitleAndSource('2026 抖音内容手册--经济观察.md'),
    { title: '抖音内容手册', source: '经济观察' },
  );
});

test('parseTitleAndSource rejects malformed filenames', () => {
  assert.throws(() => parseTitleAndSource('article.txt'), ArticleMetadataError);
  assert.throws(() => parseTitleAndSource('无分隔符.md'), ArticleMetadataError);
  assert.throws(() => parseTitleAndSource('标题--.md'), ArticleMetadataError);
  assert.throws(() => parseTitleAndSource('--来源.md'), ArticleMetadataError);
});

test('countCharacters counts Unicode code points, not UTF-16 units', () => {
  assert.equal(countCharacters('abc'), 3);
  assert.equal(countCharacters('𝟗𝟓𝐇𝐅'), 4);
  assert.equal(countCharacters('📢✅'), 2);
  assert.throws(() => countCharacters(undefined), ArticleMetadataError);
});

test('computeSha256 matches the known SHA-256 of UTF-8 text', () => {
  assert.equal(
    computeSha256(Buffer.from('hello', 'utf8')),
    '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
  );
  assert.throws(() => computeSha256(null), ArticleMetadataError);
});

test('buildEntry returns complete metadata for a valid article', () => {
  const content = '标题行：测试内容 📢\r\n更新时间：2026年09月06日15时28分20秒\r\n';
  const bytes = Buffer.from(content, 'utf8');
  const entry = buildEntry('content/articles/2026/2026 测试文章--测试财经.md', bytes);
  assert.equal(entry.filename, '2026 测试文章--测试财经.md');
  assert.equal(entry.path, 'content/articles/2026/2026 测试文章--测试财经.md');
  assert.equal(entry.year, '2026');
  assert.equal(entry.title, '测试文章');
  assert.equal(entry.source, '测试财经');
  assert.equal(entry.charCount, countCharacters(content));
  assert.equal(entry.byteCount, bytes.length);
  assert.equal(entry.sha256, computeSha256(bytes));
});

test('buildEntry rejects wrong directory, mismatched year, empty file, invalid UTF-8', () => {
  const bytes = Buffer.from('2026 测试文章--测试财经.md 内容', 'utf8');
  assert.throws(
    () => buildEntry('articles/2026/2026 测试文章--测试财经.md', bytes),
    ArticleMetadataError,
  );
  assert.throws(
    () => buildEntry('content/articles/2024/2026 测试文章--测试财经.md', bytes),
    ArticleMetadataError,
  );
  assert.throws(
    () => buildEntry('content/articles/2026/2026 空文章--测试财经.md', Buffer.alloc(0)),
    ArticleMetadataError,
  );
  assert.throws(
    () => buildEntry('content/articles/2026/2026 坏编码--测试财经.md', Buffer.from([0xff, 0xfe])),
    ArticleMetadataError,
  );
});
